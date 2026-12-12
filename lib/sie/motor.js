// Punto único de entrada: valida rol, idempotencia y disponibilidad de sistemas; ejecuta de forma atómica y registra.
import {ReglaError,exigir,registrar,pedirAprobacion,anularAprobaciones,siguienteId,sumarDias,soles,fd,caso,casoVigente,texto,textoLineas,ROLES} from './base.js';
import {liberarReservas} from './planeamiento.js';
import * as com from './comercial.js';
import * as fin from './finanzas.js';
import * as log from './logistica.js';
import * as planta from './planta.js';
import * as aps from './aps.js';
import * as compras from './compras.js';
import * as cambios from './cambios.js';
import * as cont from './contingencias.js';
import {crearCaso,avanzar,automatizar,validarFechaEntrega,avanzarMinutos,avanzarAHora,ponerReloj,avanzarAlProximoEvento,avanzarHastaEntrega} from './orquestador.js';
import {simular} from './simulador.js';
import {activarActividad,pausarActividad} from './actividad.js';
import {simularCombinada} from './torre.js';
import {simularIncidencia} from './tms_inc.js';
import {fijarFuente} from './tms_ext.js';
import {escribirChat} from './conversaciones.js';
import {siguienteHitoPedido} from './recorrido_pedido.js';

const COMERCIAL=['cliente','ejecutivo'];
const casoAbierto=(s,id)=>{const c=id?caso(s,id):casoVigente(s);exigir(c,'No hay un caso abierto.');exigir(c.estado==='ABIERTO',`El caso ${c.id} ya está ${c.estado.toLowerCase()}.`);return c;};

// ---------- Decisiones humanas (bandeja de aprobaciones) ----------
const DECISIONES={
  DESCUENTO:(s,a,d,x)=>com.decidirDescuento(s,caso(s,a.caso),a,d,x),
  DESCUENTO_OFERTA:(s,a,d,x)=>com.decidirOferta(s,caso(s,a.caso),a,d,x),
  CREDITO:(s,a,d,{motivo,actor})=>{
    const c=caso(s,a.caso);
    if(d==='LIBERAR'){
      c.credito={excepcion:{motivo,fecha:s.hoy,por:ROLES.creditos}};
      registrar(s,{caso:c.id,agente:'A6',nivel:'autoriza',actor,titulo:'Créditos liberó el exceso por excepción',detalle:motivo,regla:'La excepción queda con motivo y responsable.'});
    }else if(d==='PEDIR_ABONO'){
      const exposicion=fin.exposicion(s,c.cliente,c.id),minimo=Math.max(0,Math.round((c.cotizacion.total-exposicion.disponible)*100)/100);
      const sobreDeuda=exposicion.deuda>=minimo;
      c.credito=sobreDeuda?{abonoMinimo:minimo,fecha:s.hoy}:{anticipo:minimo,fecha:s.hoy};
      registrar(s,{caso:c.id,agente:'A6',nivel:'autoriza',actor,titulo:sobreDeuda?`Créditos pide un abono de al menos ${soles(minimo)}`:`Créditos pide un anticipo de ${soles(minimo)} sobre este pedido`,
        detalle:`${motivo}. ${sobreDeuda?'Al registrarse el pago se vuelve a enviar la solicitud.':'El pedido puede registrarse; no se prepara hasta cobrar el anticipo.'}`,regla:'Liberar, pedir abono o garantía, o rechazar.'});
    }else{
      c.estado='ANULADO';liberarReservas(s,c.id,'Crédito rechazado');anularAprobaciones(s,c.id,['DESCUENTO'],'Caso anulado');
      registrar(s,{caso:c.id,agente:'A6',nivel:'rechaza',actor,titulo:'Créditos rechazó el pedido',detalle:`${motivo}. Se libera la reserva.`,regla:'Sin crédito no hay pedido.'});
    }
  },
  RESOLVER_CAMBIO:(s,a,d,x)=>cambios.resolverCambio(s,caso(s,a.caso),a,d,x),
  SALDO:(s,a,d,x)=>log.decidirSaldo(s,caso(s,a.caso),a,d,x),
  AJUSTE:(s,a,d,x)=>log.decidirAjuste(s,a,d,x),
  PAGO:(s,a,d,x)=>fin.decidirPago(s,a,d,x),
  EXCESO:(s,a,d,x)=>a.ref.startsWith('P:')?fin.decidirPagoExceso(s,a,d,x):compras.decidirCompra(s,a,d,x),
  ABONO:(s,a,d,{motivo,actor,factura})=>{
    if(d==='APLICAR'){exigir(factura,'Elige la factura a la que corresponde el abono.');fin.aplicarAbono(s,a.ref,factura,{actor});}
    else registrar(s,{agente:'A6',nivel:'autoriza',actor,titulo:'El depósito queda en suspenso',detalle:motivo,regla:'No se aplica sin identificar.'});
  },
  ATENCION:(s,a,d,{motivo,actor})=>{
    const c=a.caso?caso(s,a.caso):null,r=c?.reclamos.find(x=>x.id===a.ref);
    if(r){r.estado='ATENDIDO';r.respuesta=motivo;}
    registrar(s,{caso:a.caso,agente:'A1',nivel:'autoriza',actor,titulo:`Atención resuelta: ${a.titulo}`,detalle:motivo,regla:'La respuesta al cliente la da una persona responsable.'});
    escribirChat(s,c?.cliente).push({rol:'agente',texto:`Respuesta de ${ROLES[a.rol]} sobre tu solicitud: ${motivo}`,fecha:s.hoy,persona:true});
  },
  ANULACION:(s,a,d,{motivo,actor})=>{
    const c=caso(s,a.caso);
    if(d!=='APROBAR'){registrar(s,{caso:c.id,agente:'A1',nivel:'rechaza',actor,titulo:'No se acepta la anulación',detalle:motivo,regla:'Anular un pedido es decisión de Jefatura Comercial.'});return;}
    exigir(!c.entregas.some(e=>['EN_RUTA','ENTREGADA','ENTREGA_PARCIAL','RECHAZADA'].includes(e.estado)),'Ya salió mercadería: corresponde una devolución, no una anulación.');
    c.estado='ANULADO';liberarReservas(s,c.id,'Pedido anulado');anularAprobaciones(s,c.id,['DESCUENTO','CREDITO','RESOLVER_CAMBIO'],'Pedido anulado');
    for(const e of c.entregas)e.estado='ANULADA';
    registrar(s,{caso:c.id,agente:'A1',nivel:'autoriza',actor,titulo:`${c.id} anulado`,detalle:motivo,regla:'La anulación libera reservas y queda registrada.'});
  }
};

function decidir(s,{aprobacion,decision,motivo,factura,porcentaje},{rol,actor}){
  const a=s.aprobaciones.find(x=>x.id===aprobacion);
  exigir(a,'Esa decisión no existe.',{status:404});
  exigir(a.estado==='PENDIENTE',`${a.id} ya fue ${a.estado.toLowerCase()}.`);
  exigir(rol===a.rol,`Solo ${ROLES[a.rol]} puede decidir esto. ${ROLES[rol]||'Ese rol'} no tiene permiso.`,{status:403,regla:'Matriz de autoridad'});
  exigir(a.opciones.some(o=>o.id===decision),'Opción no válida.');
  // En la contraoferta de descuento el motivo es opcional; en las demás decisiones sigue siendo obligatorio.
  const libre=a.tipo==='DESCUENTO'&&!String(motivo||'').trim();
  const sustento=libre?'Sin motivo adicional':texto(motivo,'El motivo de la decisión',300);
  exigir(sustento.length>=4,'Escribe un motivo claro (mínimo 4 caracteres).',{regla:'Toda decisión se justifica'});
  a.estado='RESUELTA';a.decision={opcion:decision,texto:a.opciones.find(o=>o.id===decision).texto,motivo:sustento,por:actor,fecha:s.hoy};
  DECISIONES[a.tipo](s,a,decision,{motivo:sustento,actor,factura,porcentaje});
}

function reclamo(s,{caso:idCaso,tema,detalle},{actor}){
  const c=idCaso?caso(s,idCaso):casoVigente(s);
  const temas={RECLAMO:['ejecutivo','Reclamo del cliente'],PERSONA:['ejecutivo','El cliente pide hablar con una persona'],PLAZO:['creditos','Pide condiciones de pago especiales'],DEVOLUCION:['ejecutivo','Solicitud de devolución'],ANULAR:['jefatura','Solicitud de anulación'],OTRO:['ejecutivo','Consulta que requiere una persona']};
  const [rolDestino,titulo]=temas[tema]||temas.OTRO;
  const id=siguienteId(s,'ATN'),causa=texto(detalle,'Detalle',300);
  if(c){c.reclamos.push({id,tema:tema||'OTRO',detalle:causa,estado:'ABIERTO',creado:s.hoy,responsable:ROLES[rolDestino]});}
  pedirAprobacion(s,{caso:c?.id||null,agente:'A1',tipo:tema==='ANULAR'&&c?'ANULACION':'ATENCION',rol:rolDestino,ref:id,titulo,detalle:causa,regla:'Lo que el agente no puede decidir se escala con responsable y plazo.',prioridad:'alta',
    opciones:tema==='ANULAR'&&c?[{id:'APROBAR',texto:'Aprobar anulación'},{id:'RECHAZAR',texto:'No anular'}]:[{id:'RESPONDER',texto:'Responder al cliente'}]});
  return {id,responsable:ROLES[rolDestino],plazo:sumarDias(s.hoy,1)};
}

export const ACCIONES={
  nuevo_pedido:{roles:COMERCIAL,sistemas:['ERP'],fn:(s,p,x)=>crearCaso(s,{...p,modo:'persona',canal:p.canal||(x.rol==='cliente'?'Chat':'Ejecutivo')})},
  // El cliente pide un descuento (con porcentaje o sin él): el agente calcula el tope y lo pasa al Ejecutivo o a Jefatura; no se aplica nada solo.
  pedir_descuento:{roles:COMERCIAL,sistemas:['ERP'],fn:(s,p)=>{const c=casoAbierto(s,p.caso);return com.pedirDescuento(s,c,{porcentaje:p.porcentaje??null});}},
  recotizar:{roles:COMERCIAL,sistemas:['ERP'],fn:(s,p,x)=>{
    const c=casoAbierto(s,p.caso);exigir(!c.pedido,'El pedido ya está confirmado: el precio no cambia.',{regla:'Precio y pago quedan fijos al confirmar'});
    if(x.rol==='cliente'&&p.descuento!=null&&Number(p.descuento)!==c.cotizacion.descuento)return com.pedirDescuento(s,c,{porcentaje:p.descuento});
    const q=com.cotizar(s,c,p.descuento??c.cotizacion.descuento,{contraoferta:x.rol==='cliente'});if(c.confirmado)c.confirmado.precio=false;com.consultarDisponibilidad(s,c);return q;}},
  cambiar_cantidad:{roles:COMERCIAL,sistemas:['ERP'],fn:(s,p)=>{
    const c=casoAbierto(s,p.caso);exigir(!c.pedido,'El pedido ya está confirmado: usa una solicitud de cambio.',{regla:'Pedido confirmado no se edita'});
    exigir(Array.isArray(p.lineas)&&p.lineas.length,'Indica las líneas.');
    if(p.fecha){validarFechaEntrega(s,p.fecha);c.fechaSolicitada=p.fecha;}
    c.lineas=p.lineas.map(l=>({producto:l.producto,cajas:Number(l.cajas)}));
    exigir(c.lineas.every(l=>Number.isInteger(l.cajas)&&l.cajas>0),'Las cantidades deben ser enteros positivos.');
    c.lineasSolicitadas=structuredClone(c.lineas);c.credito=null;anularAprobaciones(s,c.id,['CREDITO'],'Cambió el pedido');
    if(c.confirmado)c.confirmado.precio=false;
    com.cotizar(s,c,c.cotizacion.descuento,{contraoferta:true});com.consultarDisponibilidad(s,c);}},
  // Incidente externo: el cliente acepta la alternativa vigente o la rechaza y A1 le propone otra; también puede pedir una fecha propia.
  responder_propuesta:{roles:COMERCIAL,fn:(s,p,x)=>{
    const c=casoAbierto(s,p.caso);
    if(p.fecha)return cont.proponerFechaCliente(s,c,p.incidente,{fecha:p.fecha,primeraHora:p.primeraHora===true});
    return cont.responderPropuesta(s,c,{incidente:p.incidente,acepta:p.acepta===true||p.acepta==='si'},x);}},
  cambiar_ventana:{roles:COMERCIAL,fn:(s,p,x)=>cont.cambiarVentana(s,casoAbierto(s,p.caso),{ambito:p.ambito,entrega:p.entrega,desde:p.desde,hasta:p.hasta},x)},
  // El cliente confirma un punto de su pedido (horario, forma de pago, precio). El pedido solo se registra con todo confirmado.
  confirmar_item:{roles:COMERCIAL,fn:(s,p,x)=>{
    const c=casoAbierto(s,p.caso);exigir(!c.pedido,'El pedido ya está registrado.');
    const items=p.item==='todo'?['ventana','direccion','pago','precio']:[p.item];
    exigir(items.every(i=>['ventana','direccion','pago','precio'].includes(i)),'No reconozco qué quieres confirmar.');
    c.confirmado=c.confirmado||{};for(const i of items)if(i==='direccion'){if(!c.destino?.confirmada)com.cambiarDestino(s,c,{confirma:true},x);c.confirmado.direccion=true;}else c.confirmado[i]=true;
    if(items.includes('precio')&&c.negDescuento?.estado==='OFERTADO')c.negDescuento.estado='ACEPTADO';
    registrar(s,{caso:c.id,agente:'A1',nivel:'autoriza',actor:x.actor,titulo:`El cliente confirmó: ${items.map(i=>({ventana:'horario de recepción',direccion:'lugar de entrega',pago:'forma de pago',precio:'precio y descuento'}[i])).join(', ')}`,regla:'COM-08 Antes de registrar el pedido el cliente confirma cada punto.'});}},
  cambiar_destino:{roles:COMERCIAL,fn:(s,p,x)=>com.cambiarDestino(s,casoAbierto(s,p.caso),{direccion:p.direccion,referencia:p.referencia,confirma:p.confirma===true,punto:p.punto??null},x)},
  // El cliente paga el abono que Finanzas pidió antes del pedido; al registrarse, la solicitud sigue sola.
  pagar_abono:{roles:COMERCIAL,sistemas:['ERP'],fn:(s,p)=>{
    const c=casoAbierto(s,p.caso);exigir(!c.pedido,'El pedido ya está confirmado.');
    const monto=Number(p.monto)||fin.abonoPendiente(s,c);exigir(monto>0,'No hay un abono pendiente.');
    fin.pagarAbono(s,c,{monto});
    return com.enviarSolicitud(s,c);}},
  // Abono del cliente a sus facturas a crédito (desde el chat): se aplica de la más antigua a la más nueva hasta pagar todo.
  abonar:{roles:COMERCIAL,sistemas:['ERP','BANCO'],fn:(s,p)=>fin.pagarAbono(s,{cliente:String(p.cliente||''),id:'CHAT'},{monto:Number(p.monto)})},
  cambiar_pago:{roles:COMERCIAL,fn:(s,p)=>{
    const c=casoAbierto(s,p.caso);exigir(!c.pedido,'El pedido ya está confirmado: la forma de pago no se cambia desde el chat.',{regla:'Precio y pago quedan fijos al confirmar'});
    exigir(['CREDITO','CONTADO','ANTICIPO'].includes(p.pago),'Forma de pago inválida.');
    exigir(p.pago!=='CREDITO'||s.clientes.find(x=>x.id===c.cliente).linea>0,'El cliente no tiene línea de crédito.');
    c.pago=p.pago;c.credito=null;if(c.confirmado)c.confirmado.pago=false;anularAprobaciones(s,c.id,['CREDITO'],'Cambió la forma de pago');
    registrar(s,{caso:c.id,agente:'A1',nivel:'ejecuta',titulo:`Forma de pago: ${p.pago.toLowerCase()}`,detalle:'Se aplicará el control correspondiente al pedir.',regla:'Antes de confirmar el cliente puede cambiarla.'});}},
  aceptar_alternativa:{roles:COMERCIAL,fn:(s,p,x)=>com.aceptarAlternativa(s,casoAbierto(s,p.caso),p.opcion,x)},
  // Presentar el resumen y aceptarlo son pasos distintos: el servidor exige ambos antes de crear el pedido.
  confirmar_final:{roles:COMERCIAL,fn:(s,p,x)=>{const c=casoAbierto(s,p.caso);return com.confirmarFinal(s,c,{por:x.rol==='cliente'?'cliente (chat)':`${x.rol} en nombre del cliente`});}},
  enviar_solicitud:{roles:COMERCIAL,sistemas:['ERP'],fn:(s,p,x)=>{
    const c=casoAbierto(s,p.caso);
    // Una persona interna que registra por el cliente deja constancia propia; el cliente solo puede registrar con su aceptación en el chat.
    if(x.rol!=='cliente'&&c.cotizacion&&!c.pedido)com.confirmarFinalDelegado(s,c,`${x.rol} en nombre del cliente`);
    return com.enviarSolicitud(s,c);}},
  decidir:{roles:Object.keys(ROLES).filter(r=>r!=='sistema'),fn:decidir},
  solicitar_cambio:{roles:COMERCIAL,fn:(s,p)=>{const c=casoAbierto(s,p.caso);exigir(c.pedido,'Antes de confirmar, simplemente cambia la cotización.');validarFechaEntrega(s,p.fecha);
    cambios.proponerCambio(s,c,Number(p.entrega),{causa:p.causa||'El cliente pide otra fecha',fecha:p.fecha,origen:'CLIENTE'});}},
  responder_cambio:{roles:COMERCIAL,fn:(s,p,x)=>cambios.responderCambio(s,casoAbierto(s,p.caso),{cambio:p.cambio,acepta:p.acepta===true||p.acepta==='si'},x)},
  reclamo:{roles:COMERCIAL,fn:reclamo},
  preparar:{roles:['almacen'],sistemas:['WMS'],fn:(s,p,x)=>log.preparar(s,casoAbierto(s,p.caso),p,x)},
  recibir_traslado:{roles:['almacen'],sistemas:['WMS'],fn:(s,p,x)=>log.recibirTraslado(s,casoAbierto(s,p.caso),p,x)},
  conteo:{roles:['almacen'],sistemas:['WMS'],fn:log.conteo},
  emitir_guia:{roles:['despacho','logistica'],sistemas:['TMS','ERP'],fn:(s,p,x)=>log.emitirGuia(s,casoAbierto(s,p.caso),p,x)},
  despachar:{roles:['despacho','logistica'],sistemas:['TMS','WMS'],fn:(s,p,x)=>log.despachar(s,casoAbierto(s,p.caso),p,x)},
  confirmar_entrega:{roles:['despacho','logistica','cliente'],sistemas:['TMS'],fn:(s,p,x)=>{
    const recibidas=p.recibidas||Object.fromEntries(Object.entries(p).filter(([k])=>k.startsWith('rec:')).map(([k,v])=>[k.slice(4),v]));
    log.confirmarEntrega(s,casoAbierto(s,p.caso),{...p,recibidas},x);}},
  facturar:{roles:['facturacion'],sistemas:['ERP'],fn:(s,p)=>fin.facturar(s,casoAbierto(s,p.caso),Number(p.entrega))},
  cobrar:{roles:['tesoreria'],sistemas:['ERP'],fn:fin.cobrar},
  abono_sin_identificar:{roles:['tesoreria','sistema'],fn:(s,p)=>fin.abonoSinIdentificar(s,p)},
  conciliar:{roles:['tesoreria'],sistemas:['BANCO','ERP'],fn:(s,p,x)=>fin.conciliar(s,x)},
  registrar_produccion:{roles:['produccion'],sistemas:['ERP'],fn:planta.registrarProduccion},
  registrar_falla:{roles:['mantenimiento','produccion'],sistemas:['ERP'],fn:planta.registrarParada},
  parada:{roles:['mantenimiento','produccion'],sistemas:['ERP'],fn:planta.registrarParada},
  incidente_ruta:{roles:['despacho','logistica','sistema'],sistemas:['TMS'],fn:(s,p,x)=>log.incidenteRuta(s,casoAbierto(s,p.caso),p,x)},
  simular_conexion:{roles:Object.keys(ROLES).filter(r=>r!=='cliente'),sistemas:['TMS'],fn:(s,p,x)=>fijarFuente(s,{fuente:String(p.fuente||'').toUpperCase(),caida:p.caida!==false&&p.caida!=='0'&&p.caida!==0,actor:x.actor})},
  simular_incidencia:{roles:Object.keys(ROLES).filter(r=>r!=='cliente'),sistemas:['TMS'],fn:(s,p,x)=>{const inc=simularIncidencia(s,{tipo:p.tipo||null,viajeId:p.viaje||null,actor:x.actor});return {incidencia:inc.id,tipo:inc.tipo,nombre:inc.nombre,decision:inc.decision,ubicacion:inc.ubicacion?.texto||null,viaje:inc.viaje||null};}},
  cerrar_ot:{roles:['mantenimiento'],fn:planta.cerrarOT},
  ampliar_horario:{roles:['planeamiento','produccion'],sistemas:['ERP'],fn:aps.ampliarHorario},
  aps_habitual:{roles:['planeamiento'],sistemas:['ERP'],fn:aps.activarHabitual},
  planificar:{roles:['planeamiento'],sistemas:['ERP'],fn:aps.planificarAhora},
  proponer_compra:{roles:['compras','planeamiento','almacen'],sistemas:['ERP'],fn:compras.proponerCompra},
  recibir_compra:{roles:['almacen'],sistemas:['WMS'],fn:compras.recibirCompra},
  factura_proveedor:{roles:['cxp'],sistemas:['ERP'],fn:(s,p,x)=>{const o=s.compras.find(c=>c.id===p.compra);exigir(o,'Orden no encontrada.');return fin.registrarFacturaProveedor(s,o,p,x);}},
  pagar_proveedor:{roles:['tesoreria'],sistemas:['BANCO','ERP'],fn:(s,p,x)=>{const o=s.compras.find(c=>c.id===p.compra);exigir(o,'Orden no encontrada.');return fin.pagarProveedor(s,o,x);}},
  punto_guardar:{roles:Object.keys(ROLES).filter(r=>r!=='cliente'),fn:guardarPunto},
  punto_volver:{roles:Object.keys(ROLES).filter(r=>r!=='cliente'),fn:volverAPunto},
  simular:{roles:Object.keys(ROLES).filter(r=>r!=='cliente'),fn:(s,p,x)=>simular(s,p,x)},
  avanzar:{roles:Object.keys(ROLES),fn:(s,p)=>avanzar(s,p)},
  reloj_avanzar:{roles:Object.keys(ROLES),fn:(s,p)=>avanzarMinutos(s,p)},
  // «Siguiente hito» del pedido de La Alameda: avanza el reloj al próximo paso de su pedido y dice a qué pantalla ir.
  hito_pedido:{roles:Object.keys(ROLES),fn:(s,p)=>siguienteHitoPedido(s,{caso:p.caso||null})},
  reloj_hasta:{roles:Object.keys(ROLES),fn:(s,p)=>avanzarAHora(s,p)},
  reloj_estado:{roles:Object.keys(ROLES),fn:(s,p)=>ponerReloj(s,{corriendo:p.corriendo,vel:p.vel})},
  reloj_evento:{roles:Object.keys(ROLES).filter(r=>r!=='cliente'),fn:(s,p)=>p.hasta==='entrega'?avanzarHastaEntrega(s,{caso:p.caso||null}):avanzarAlProximoEvento(s)},
  simular_combinado:{roles:Object.keys(ROLES).filter(r=>r!=='cliente'),fn:(s,p,x)=>simularCombinada(s,p,x)},
  actividad:{roles:['gerencia','sistema'],fn:(s,p)=>s.actividad?pausarActividad(s,p.activa!==false):activarActividad(s,{semilla:p.semilla})},
  sistema:{roles:['sistema'],fn:(s,p)=>cambiarSistema(s,p)}
};

const ALTERNATIVA_MANUAL={ERP:'Registrar la solicitud en formato manual numerado y cargarla al volver.',WMS:'Preparar con lista impresa firmada por el Jefe de Almacén.',TMS:'Coordinar ruta por teléfono y anotar horas en la hoja de despacho.',BANCO:'Revisar el extracto en la banca por internet y conciliar al restablecer.'};

// Puntos de control del reloj: una copia del estado para repetir una demostración desde ahí. Se conservan los tres últimos.
function guardarPunto(s,{nombre}){
  const id=siguienteId(s,'PTO'),n=texto(nombre||`Punto del ${fd(s,s.hoy)}`,'Nombre',60);
  registrar(s,{agente:'A0',nivel:'consulta',actor:ROLES.sistema,titulo:`Punto guardado: ${n}`,detalle:`Estado completo al ${fd(s,s.hoy)}. Se puede volver a él cuando se quiera.`,regla:'Los puntos permiten repetir una demostración sin empezar de cero.'});
  const {puntos,...resto}=s;
  s.puntos=[...(puntos||[]),{id,nombre:n,hoy:s.hoy,eventos:s.eventos.length,estado:structuredClone(resto)}].slice(-3);
}
function volverAPunto(s,{punto}){
  const p=(s.puntos||[]).find(x=>x.id===punto);
  exigir(p,'Ese punto ya no existe.',{status:404});
  const puntos=s.puntos,copia=structuredClone(p.estado);
  for(const k of Object.keys(s))delete s[k];
  Object.assign(s,copia,{puntos});
  registrar(s,{agente:'A0',nivel:'alerta',actor:ROLES.sistema,titulo:`Se volvió al punto «${p.nombre}»`,detalle:`El reloj regresa al ${fd(s,s.hoy)}; lo posterior a ese momento se descarta.`,regla:'Volver a un punto reemplaza el estado actual por el guardado.'});
}

function cambiarSistema(s,{sistema,activo}){
  exigir(sistema in s.sistemas,'Sistema desconocido.');
  const valor=activo===true||activo==='true';
  s.sistemas[sistema]=valor;
  registrar(s,{agente:'A0',nivel:valor?'ejecuta':'alerta',actor:ROLES.sistema,titulo:`${sistema} ${valor?'restablecido':'fuera de servicio (aviso)'}`,
    detalle:valor?'Se reintentan las operaciones pendientes con su mismo identificador.':`Alternativa manual: ${ALTERNATIVA_MANUAL[sistema]}`,regla:'Si un sistema cae, la operación queda pendiente; nada se da por hecho.'});
}

function reintentarPendientes(s){
  let estado=s;
  const resultados=[];
  for(const item of [...estado.cola]){
    if(item.sistemas.some(x=>!estado.sistemas[x]))continue;
    estado.cola=estado.cola.filter(x=>x.id!==item.id);
    registrar(estado,{agente:'A0',nivel:'ejecuta',titulo:`Reintento de ${item.id}: ${item.accion.replaceAll('_',' ')}`,detalle:'Mismo identificador: no se duplica.',regla:'Reintentos con el mismo ID.'});
    const r=ejecutar(estado,{accion:item.accion,params:item.params,rol:item.rol,idem:item.idem});
    estado=r.estado;resultados.push({id:item.id,ok:r.ok,error:r.error});
  }
  return {estado,resultados};
}

export function ejecutar(estado,{accion,params={},rol,idem=null}){
  const def=ACCIONES[accion];
  if(!def)return {estado,ok:false,error:`Acción desconocida: ${accion}`,status:400};
  if(!ROLES[rol])return {estado,ok:false,error:'Rol no reconocido.',status:400};
  if(idem&&estado.idem[idem]){
    const s=structuredClone(estado);
    registrar(s,{agente:'A0',nivel:'consulta',titulo:`Evento repetido ignorado (${accion.replaceAll('_',' ')})`,detalle:`Ya se procesó como ${estado.idem[idem]}.`,regla:'Un mismo identificador no se procesa dos veces.'});
    return {estado:s,ok:true,duplicado:true,mensaje:'Ese evento ya se había procesado: no se repitió.'};
  }
  const s=structuredClone(estado);
  try{
    exigir(def.roles.includes(rol),`${ROLES[rol]} no puede «${accion.replaceAll('_',' ')}». Corresponde a: ${def.roles.map(r=>ROLES[r]).join(', ')}.`,{status:403,regla:'Permisos por rol'});
    const caidos=(def.sistemas||[]).filter(x=>!s.sistemas[x]);
    if(caidos.length){
      const id=siguienteId(s,'PEND');
      s.cola.push({id,accion,params,rol,idem:idem||id,sistemas:def.sistemas,creado:s.hoy});
      registrar(s,{agente:'A0',nivel:'alerta',titulo:`${id}: «${accion.replaceAll('_',' ')}» queda pendiente`,detalle:`${caidos.join(', ')} no responde. ${caidos.map(x=>ALTERNATIVA_MANUAL[x]).join(' ')}`,regla:'Sin respuesta del sistema no se asume éxito.'});
      return {estado:s,ok:true,pendiente:true,mensaje:`${caidos.join(', ')} no disponible: la operación quedó pendiente (${id}).`};
    }
    const actor=ROLES[rol];
    const resultado=def.fn(s,params,{rol,actor});
    if(idem)s.idem[idem]=s.eventos.at(-1)?.id||accion;
    automatizar(s);
    let final=s,reintentos=null;
    if(accion==='sistema'&&s.sistemas[params.sistema]&&s.cola.length){const r=reintentarPendientes(s);final=r.estado;reintentos=r.resultados;}
    return {estado:final,ok:true,resultado,reintentos};
  }catch(e){
    if(!(e instanceof ReglaError))throw e;
    // La operación no se aplica; solo queda constancia del intento bloqueado.
    const original=structuredClone(estado);
    registrar(original,{caso:params.caso||null,agente:'A0',nivel:'bloquea',titulo:`Bloqueado: ${accion.replaceAll('_',' ')}`,detalle:e.message,regla:e.regla||'Control del proceso',actor:ROLES[rol]});
    return {estado:original,ok:false,error:e.message,regla:e.regla,status:e.status};
  }
}
export {fd,textoLineas};
