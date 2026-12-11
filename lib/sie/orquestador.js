// A0 Orquestador: es el motor que lleva cada pedido de principio a fin. Abre el caso, pasa el trabajo al agente que sigue,
// deja en espera lo que falta (y dice quién lo debe), vigila plazos y hace avanzar el reloj. No aprueba nada ni calcula precios, stock o fechas.
import {sumarDias,siguienteHabil,esHabil,esDomingo,FERIADOS,esFecha,suma,soles,fd,producto,cliente,registrar,siguienteId,exigir,entero,textoLineas,ReglaError,ROLES,esControl,activoDe} from './base.js';
import './aps.js';
import {estadoInicial} from './maestro.js';
import {cotizar,consultarDisponibilidad,descuentoMaximo,pedirDescuento} from './comercial.js';
import {refrescarCartera,anticipoPendiente,conciliarCasoCompleto,abonoPendiente,finanzasAutomaticas} from './finanzas.js';
export {abonoPendiente};
import {motivosNoPreparable,reservasDeEntrega,almacenAutomatico,transporteAutomatico,llegadasAutomaticas} from './logistica.js';
import {mrp,ajustarCantidades,ganchosPlan} from './planeamiento.js';
import {cambioAbierto} from './cambios.js';
import {registrarIoT,evaluacionSemanal} from './mantenimiento.js';
import {otPendiente,motivoOT,mantenimientoAutomatico,producirOrdenes,controlesDeLote,fechaResultados} from './planta.js';
import {abastecimientoAutomatico} from './compras.js';
import {sincronizarWMS} from './wms.js';
import {calidadAutomatica} from './calidad.js';
import {asegurarConteos} from './conteos.js';
import {acopioAutomatico,revisarCoberturaLeche} from './acopio.js';
import {avanzarHasta,ganchoReglas,proximoEvento,wes} from './wes.js';
import {activarActividad,cierreDiaActividad} from './actividad.js';
import {actualizarIncidencias} from './torre.js';
import {absDe,absDeFecha,ahoraSim,fijarAbs,MIN_DIA,VELOCIDADES,estadoReloj} from './reloj.js';

export function validarFechaEntrega(s,fecha){
  exigir(esFecha(fecha),'Indica la fecha de entrega (AAAA-MM-DD).');
  const sugerida=siguienteHabil(fecha>s.hoy?fecha:sumarDias(s.hoy,1));
  exigir(fecha>s.hoy,`La entrega más próxima es a partir del ${fd(s,siguienteHabil(sumarDias(s.hoy,1)))}: no hay entregas el mismo día ni en fechas pasadas.`,{regla:'Plazo mínimo de un día'});
  exigir(!esDomingo(fecha),`El ${fd(s,fecha)} es domingo. La fecha hábil siguiente es el ${fd(s,sugerida)}.`,{regla:'No se entrega domingos'});
  exigir(!FERIADOS[fecha],`El ${fd(s,fecha)} es feriado (${FERIADOS[fecha]}). La fecha hábil siguiente es el ${fd(s,sugerida)}.`,{regla:'No se entrega en feriados'});
  exigir(fecha<=sumarDias(s.hoy,60),'La fecha supera el horizonte de planificación de 60 días.');
  return fecha;
}

export function crearCaso(s,{cliente:idCliente='CLI-LA-001',lineas,fecha,pago='CREDITO',descuento=0,canal='Ejecutivo',modo='persona'}){
  const cl=cliente(s,idCliente);
  exigir(cl.estado==='HABILITADO','El cliente no está habilitado: Administración del CRM debe completar el alta.',{regla:'Cliente nuevo o ambiguo no se atiende sin alta'});
  exigir(Array.isArray(lineas)&&lineas.length,'Indica al menos un producto y su cantidad.');
  const juntas={};
  for(const l of lineas){producto(s,l.producto);juntas[l.producto]=(juntas[l.producto]||0)+entero(l.cajas,'Cantidad de cajas',{min:1,max:20000});}
  const limpias=Object.entries(juntas).map(([p,cajas])=>({producto:p,cajas}));
  validarFechaEntrega(s,fecha);
  exigir(['CREDITO','CONTADO','ANTICIPO'].includes(pago),'Forma de pago inválida.');
  const c={id:siguienteId(s,'CASO'),cliente:cl.id,canal,creado:s.hoy,lineas:limpias,lineasSolicitadas:structuredClone(limpias),fechaSolicitada:fecha,
    pago:pago==='CREDITO'&&!cl.linea?'CONTADO':pago,oportunidad:siguienteId(s,'OPP'),estado:'ABIERTO',entregas:[],promesas:[],cambios:[],reclamos:[]};
  s.casos.push(c);
  registrar(s,{caso:c.id,agente:'A0',para:'A1',nivel:'ejecuta',titulo:`${c.id} abierto: ${cl.nombre}`,detalle:`${textoLineas(s,limpias)} para el ${fd(s,fecha)}. Pasa el trabajo a Comercial.`,regla:'ORQ-01 Cada solicitud abre un caso con identificador estable hasta el cobro.',
    datos:[['Oportunidad',c.oportunidad,'CRM'],['Canal',canal],['Pago',c.pago,c.pago!==pago?'Sin línea de crédito':'Cliente']]});
  // Por el chat el agente nunca fija un descuento: cotiza sin descuento y, si el cliente pidió uno, lo pasa a quien corresponde (Ejecutivo o Jefatura).
  if(canal==='Chat'&&modo!=='sistema'){
    cotizar(s,c,0);consultarDisponibilidad(s,c);
    if(Number(descuento)>0)pedirDescuento(s,c,{porcentaje:Number(descuento)});
    return {caso:c,aviso:null};
  }
  let aviso=null;
  try{cotizar(s,c,descuento,{contraoferta:canal==='Chat'});if(c.cotizacion.contraoferta)aviso=`Pediste ${descuento} %; con este pedido puedo ofrecerte ${c.cotizacion.descuento} %.`;}
  catch(e){
    if(!(e instanceof ReglaError))throw e;
    const alterno=Math.min(s.politicas.descuentoAgente,descuentoMaximo(s,c));
    aviso=`${e.message} Coticé con ${alterno} %.`;
    registrar(s,{caso:c.id,agente:'A1',nivel:'rechaza',titulo:`Descuento de ${descuento} % no aplicable`,detalle:e.message,regla:e.regla||'Política comercial'});
    cotizar(s,c,alterno);
  }
  consultarDisponibilidad(s,c);
  return {caso:c,aviso};
}

export function revisarCierre(s){
  for(const c of s.casos.filter(x=>x.estado==='ABIERTO'&&x.pedido)){
    const vivas=c.entregas.filter(e=>e.estado!=='ANULADA');
    const entregadas=vivas.every(e=>['ENTREGADA','ENTREGA_PARCIAL','RECHAZADA'].includes(e.estado)&&(!e.faltante||e.saldoResuelto)&&(e.factura||!e.pod?.lineas.some(l=>l.recibidas>0)));
    if(vivas.length&&entregadas&&conciliarCasoCompleto(s,c)){
      c.estado='CERRADO';c.cerrado=s.hoy;
      registrar(s,{caso:c.id,agente:'A0',nivel:'ejecuta',titulo:`${c.id} cerrado`,detalle:'Entregado, facturado, cobrado y conciliado.',regla:'ORQ-05 Un caso se cierra cuando está entregado, facturado, cobrado y conciliado.'});
    }
  }
}

// De quién depende que el trabajo siga: se dice en palabras que una persona entiende.
const dueno=m=>/producir|orden OP/i.test(m)?'Planeamiento y producción':/liberado|inspección/i.test(m)?'Calidad':/anticipo/i.test(m)?'Tesorería':/traslado/i.test(m)?'Almacén (traslado)':/Se prepara desde/i.test(m)?'Almacén (programado)':'Almacén';

export function esperaDe(s,c,idEtapa){
  const pend=tipo=>s.aprobaciones.find(a=>a.estado==='PENDIENTE'&&a.caso===c.id&&a.tipo===tipo);
  const vivas=(c.entregas||[]).filter(e=>e.estado!=='ANULADA');
  switch(idEtapa){
    case 'cotizacion':{const o=pend('DESCUENTO_OFERTA');if(o)return {quien:ROLES[o.rol],que:'responder la solicitud de descuento del cliente',control:o.id};const a=pend('DESCUENTO');return a?{quien:ROLES.jefatura,que:`decidir el descuento de ${c.cotizacion.descuento} %`,control:a.id}:null;}
    case 'promesa':
      if(c.atencion&&!c.pedido)return {quien:'Planeamiento y producción',que:'resolver la parte sin cobertura (atención personal)'};
      if(c.opciones?.length&&!c.aceptacion)return {quien:'Cliente',que:'elegir una de las alternativas de entrega'};
      return null;
    case 'credito':{const a=pend('CREDITO');if(a)return {quien:ROLES.creditos,que:'decidir el exceso de la línea de crédito',control:a.id};const f=abonoPendiente(s,c);return f?{quien:'Cliente',que:`abonar ${soles(f)} que pidió Créditos`}:null;}
    case 'pedido':return c.aceptacion&&!c.pedido?{quien:ROLES.ejecutivo,que:'confirmar el pedido (enviar la solicitud al ERP)'}:null;
    case 'preparacion':{
      const e=vivas.find(x=>x.estado==='PENDIENTE');if(!e)return null;
      const cb=cambioAbierto(c,e.n);if(cb)return {quien:cb.estado==='POR_CLIENTE'?'Cliente':'Planeamiento y producción',que:`resolver el cambio de la entrega ${e.n}`};
      const m=motivosNoPreparable(s,c,e)[0];return m?{quien:dueno(m),que:m}:null;}
    case 'despacho':{
      const e=vivas.find(x=>['PREPARADA','GUIA'].includes(x.estado));if(!e)return null;
      const k=s.auto?.errores?.[`tms:${c.id}:${e.n}`];if(k)return {quien:ROLES.logistica,que:k};
      return e.estado==='GUIA'&&s.hoy<e.fecha?{quien:'Transporte',que:`salir el ${fd(s,e.fecha)}, día comprometido`}:null;}
    case 'entrega':{
      const e=vivas.find(x=>x.estado==='EN_RUTA');if(!e)return null;
      return {quien:'Transporte',que:`llegar a destino y recoger la firma (llegada estimada ${e.guia.ruta.llegada})`};}
    case 'cobro':{
      const f=s.cxc.filter(x=>x.caso===c.id&&x.saldo>0&&!x.anticipo);return f.length?{quien:'Cliente y Tesorería',que:`pagar ${f.map(x=>x.id).join(', ')} (se registra el depósito)`}:null;}
    default:return null;
  }
}

export function etapas(s,c){
  const pend=tipo=>s.aprobaciones.some(a=>a.estado==='PENDIENTE'&&a.caso===c.id&&a.tipo===tipo);
  const vivas=(c.entregas||[]).filter(e=>e.estado!=='ANULADA');
  const todas=f=>vivas.length>0&&vivas.every(f);
  const alguna=f=>vivas.some(f);
  const orden=['PENDIENTE','PREPARADA','GUIA','EN_RUTA','ENTREGADA'];
  const nivel=e=>['ENTREGA_PARCIAL','RECHAZADA'].includes(e.estado)?4:orden.indexOf(e.estado);
  const facturas=s.cxc.filter(f=>f.caso===c.id);
  const bloqueada=alguna(e=>e.bloqueada)||c.cambios.some(x=>['POR_PLANEAMIENTO','POR_CLIENTE'].includes(x.estado));
  const e=(id,nombre,agente,hecho,alerta,detalle)=>({id,nombre,agente,estado:alerta?'alerta':hecho?'listo':'pendiente',detalle});
  const lista=[
    e('solicitud','Solicitud','A1',true,false,`${textoLineas(s,c.lineasSolicitadas)} para el ${fd(s,c.fechaSolicitada)}`),
    e('cotizacion','Cotización','A1',['VIGENTE','ACEPTADA'].includes(c.cotizacion?.estado),pend('DESCUENTO')||pend('DESCUENTO_OFERTA'),c.cotizacion?`${c.cotizacion.id} v${c.cotizacion.version}, ${soles(c.cotizacion.total)}, ${c.cotizacion.descuento} %`:'Sin cotización'),
    e('promesa','Promesa','A2',!!c.aceptacion,!!c.atencion&&!c.pedido,c.aceptacion?`Alternativa ${c.aceptacion.opcion} aceptada`:c.opciones?.length?`${c.opciones.length} alternativa(s) validadas`:'Sin cobertura'),
    e('credito','Crédito','A6',!!c.pedido,pend('CREDITO'),c.pago==='CREDITO'?(c.credito?.excepcion?'Liberado por excepción':c.pedido?(c.credito?.anticipo?'Aprobado con anticipo del exceso':'Aprobado dentro de línea'):c.credito?.anticipo?'Con anticipo del exceso':'Se controla al pedir'):`Pago ${c.pago.toLowerCase()}`),
    e('pedido','Pedido','A0',!!c.pedido,false,c.pedido?c.pedido.id:'Aún no existe'),
    e('preparacion','Preparación','A4',todas(x=>nivel(x)>=1),bloqueada,vivas.length?`${vivas.filter(x=>nivel(x)>=1).length} de ${vivas.length} entregas`:'—'),
    e('despacho','Despacho','A5',todas(x=>nivel(x)>=3),alguna(x=>x.despacho?.tarde),vivas.length?`${vivas.filter(x=>nivel(x)>=3).length} de ${vivas.length} salieron`:'—'),
    e('entrega','Entrega','A5',todas(x=>nivel(x)===4),alguna(x=>x.faltante&&!x.saldoResuelto),vivas.length?`${vivas.filter(x=>nivel(x)===4).length} de ${vivas.length} recibidas`:'—'),
    e('factura','Factura','A6',todas(x=>x.factura),false,facturas.length?facturas.map(f=>f.id).join(', '):'Se emite al entregar'),
    e('cobro','Cobro','A6',facturas.length>0&&todas(x=>x.factura)&&facturas.every(f=>f.saldo<=0),facturas.some(f=>f.estado==='VENCIDA'),facturas.length?`Saldo ${soles(suma(facturas,f=>f.saldo))}`:'—'),
    e('conciliacion','Conciliación','A6',c.estado==='CERRADO',false,c.estado==='CERRADO'?'Conciliado':'Pendiente')
  ];
  const actual=lista.find(x=>x.estado==='pendiente'||x.estado==='alerta');
  if(actual&&c.estado==='ABIERTO'){
    if(actual.estado==='pendiente')actual.estado='actual';
    actual.espera=esperaDe(s,c,actual.id);
  }
  return lista;
}

// Lo que solo una persona (o el cliente, o el banco) puede aportar. Lo demás lo hacen los agentes solos.
export function tareas(s){
  const t=[];
  const add=(x)=>t.push({prioridad:'media',bloqueo:null,campos:[],params:{},caso:null,...x,id:`${x.accion}:${x.caso||''}:${x.ref||''}`});
  // Los clientes automáticos (todos menos La Alameda) se atienden solos: sus pasos no son tareas de nadie.
  for(const c of s.casos.filter(x=>x.estado==='ABIERTO'&&!(x.origenSim&&s.base?.guion))){
    if(!c.pedido){
      if(c.cotizacion&&c.cotizacion.vigencia<s.hoy)add({caso:c.id,ref:'vencida',agente:'A1',rol:'ejecutivo',titulo:'Cotización vencida: emitir nueva versión',detalle:`${c.cotizacion.id} venció el ${fd(s,c.cotizacion.vigencia)}.`,accion:'recotizar',params:{caso:c.id,descuento:c.cotizacion.descuento}});
      else if(c.opciones?.length&&!c.aceptacion){
        add({caso:c.id,ref:'elegir',agente:'A1',rol:'cliente',titulo:'El cliente elige cómo recibir',detalle:c.opciones.map(o=>`${o.id}) ${o.titulo}`).join(' · '),accion:'aceptar_alternativa',params:{caso:c.id},
          campos:[{id:'opcion',etiqueta:'Alternativa',tipo:'lista',opciones:c.opciones.map(o=>({v:o.id,t:`${o.id}) ${o.titulo}`}))}]});
      }
      else if(c.aceptacion){
        const falta=abonoPendiente(s,c);
        add({caso:c.id,ref:'solicitud',agente:'A1',rol:'ejecutivo',titulo:'Confirmar el pedido: enviar la solicitud al ERP',detalle:'El ERP aplica los 4 controles y responde.',accion:'enviar_solicitud',params:{caso:c.id},prioridad:'alta',
          bloqueo:s.aprobaciones.some(a=>a.estado==='PENDIENTE'&&a.caso===c.id&&a.tipo==='CREDITO')?'Créditos aún no decide el exceso.':falta?`Créditos pidió un abono de ${soles(falta)} que todavía no se registra.`:null});
      }
      continue;
    }
    const anticipo=anticipoPendiente(s,c);
    if(anticipo)add({caso:c.id,ref:anticipo.id,agente:'A6',rol:'tesoreria',titulo:`Registrar el depósito del anticipo ${anticipo.id}`,detalle:`Saldo ${soles(anticipo.saldo)}. Sin este cobro no se prepara.`,accion:'cobrar',params:{factura:anticipo.id},prioridad:'alta',
      campos:[{id:'monto',etiqueta:'Importe recibido (S/)',tipo:'numero',valor:anticipo.saldo},{id:'referencia',etiqueta:'Referencia bancaria (opcional)',tipo:'texto'}]});
    for(const e of c.entregas){
      const cambio=cambioAbierto(c,e.n);
      if(cambio?.estado==='POR_CLIENTE')add({caso:c.id,ref:cambio.id,params:{caso:c.id,cambio:cambio.id},agente:'A1',rol:'cliente',titulo:`El cliente responde la nueva fecha de la entrega ${e.n}`,detalle:`Del ${fd(s,cambio.fechaActual)} al ${fd(s,cambio.fechaNueva)}. ${cambio.causa}.`,accion:'responder_cambio',prioridad:'alta',
        campos:[{id:'acepta',etiqueta:'Respuesta',tipo:'lista',opciones:[{v:'si',t:'Acepta la nueva fecha'},{v:'no',t:'No acepta'}]}]});
    }
    for(const f of s.cxc.filter(f=>f.caso===c.id&&f.saldo>0&&!f.anticipo))add({caso:c.id,ref:f.id,agente:'A6',rol:'tesoreria',titulo:`Registrar el depósito de ${f.id}`,detalle:`Saldo ${soles(f.saldo)}, vence ${fd(s,f.vence)}.`,accion:'cobrar',params:{factura:f.id},prioridad:f.vence<=s.hoy?'alta':'baja',
      campos:[{id:'monto',etiqueta:'Importe recibido (S/)',tipo:'numero',valor:f.saldo},{id:'referencia',etiqueta:'Referencia bancaria (opcional)',tipo:'texto'}]});
  }
  for(const c of s.casos.filter(x=>x.estado==='ABIERTO'&&!x.pedido&&x.credito?.abonoMinimo&&!(x.origenSim&&s.base?.guion))){
    const abierta=s.cxc.find(f=>f.cliente===c.cliente&&f.saldo>0);
    if(abierta&&abonoPendiente(s,c))add({caso:c.id,ref:'abono',agente:'A6',rol:'tesoreria',titulo:`Registrar el abono del cliente sobre ${abierta.id}`,detalle:`Créditos pidió al menos ${soles(c.credito.abonoMinimo)}.`,accion:'cobrar',params:{factura:abierta.id},prioridad:'alta',
      campos:[{id:'monto',etiqueta:'Importe recibido (S/)',tipo:'numero',valor:Math.min(abierta.saldo,Math.ceil(c.credito.abonoMinimo/500)*500)},{id:'referencia',etiqueta:'Referencia bancaria (opcional)',tipo:'texto'}]});
  }
  // Mantenimiento correctivo: solo el técnico sabe cuándo la máquina quedó reparada.
  for(const ot of s.ordenesTrabajo.filter(o=>o.estado==='PROGRAMADA'&&o.tipo==='CORRECTIVA'&&!o.auto)){
    const a=activoDe(s,ot.activo);
    add({ref:ot.id,agente:'PM',rol:'mantenimiento',titulo:`Cerrar la orden correctiva ${ot.id}`,detalle:`${a.nombre}: ${ot.horas} h el ${fd(s,ot.fecha)}. El técnico confirma que quedó reparada.`,accion:'cerrar_ot',params:{ot:ot.id},prioridad:'alta',bloqueo:s.hoy<ot.fecha?`Programada para el ${fd(s,ot.fecha)}.`:null});
  }
  // Una factura de proveedor devuelta espera la versión corregida.
  for(const o of s.compras)if(o.aceptada>0&&o.factura?.estado==='BLOQUEADA'&&!s.aprobaciones.some(a=>a.estado==='PENDIENTE'&&a.tipo==='PAGO'&&a.ref===o.id))
    add({ref:`F${o.id}`,agente:'A6',rol:'cxp',titulo:`Registrar la factura corregida de ${o.id}`,detalle:`${o.factura.id} fue devuelta. Aceptado: ${o.aceptada}.`,accion:'factura_proveedor',params:{compra:o.id},prioridad:'alta',
      campos:[{id:'cantidad',etiqueta:'Cantidad facturada',tipo:'numero',valor:o.aceptada},{id:'precio',etiqueta:'Precio unitario sin IGV',tipo:'numero',valor:o.precio}]});
  return t;
}

// Próxima fecha en la que ocurre algo útil (para avanzar el reloj sin clics vacíos).
export function proximoHito(s){
  const fechas=[];
  for(const p of s.plan.filter(x=>x.estado==='PROGRAMADO'&&s.reservas.some(r=>r.estado==='ACTIVA'&&r.plan===x.id)))fechas.push(p.fecha);
  for(const l of s.lotes.filter(x=>x.estado==='EN_INSPECCION'&&s.reservas.some(r=>r.estado==='ACTIVA'&&r.lote===x.id&&r.caso!=='PEDIDOS-PREVIOS')))fechas.push(fechaResultados(s,l));
  for(const c of s.casos.filter(x=>x.estado==='ABIERTO'&&x.pedido))for(const e of c.entregas.filter(e=>['PENDIENTE','PREPARADA','GUIA','EN_RUTA'].includes(e.estado)))fechas.push(e.estado==='EN_RUTA'?sumarDias(e.fecha,1):e.fecha);
  for(const o of s.compras.filter(x=>['ENVIADA','PARCIAL'].includes(x.estado)))fechas.push(o.eta);
  for(const o of s.compras.filter(x=>x.factura?.estado==='APROBADA'))fechas.push(o.factura.vence);
  for(const o of s.ordenesTrabajo.filter(x=>x.estado==='PROGRAMADA'))fechas.push(o.fecha);
  for(const f of s.cxc.filter(x=>x.saldo>0&&x.caso))fechas.push(f.vence,sumarDias(f.vence,1));
  return fechas.filter(f=>f>s.hoy).sort()[0]||null;
}

// ---------- Automatización: el motor de reglas que corre después de cada acción y cada día ----------
// Cada paso es de un agente y solo actúa cuando su regla se cumple. Si algo no se puede, lo deja en espera y lo dice una sola vez.
export function automatizar(s,{ahora=null,forzarLlegadas=false,forzarPiso=false}={}){
  s.auto=s.auto||{errores:{},conc:''};
  s.auto.info=s.auto.info||{};
  const vivo=new Set();
  // «reportar» deja una sola constancia de lo que está en espera; si deja de ocurrir, la espera desaparece sola.
  const reportar=(clave,titulo,detalle,agente='A0')=>{
    vivo.add(clave);
    s.auto.info[clave]={titulo,detalle,agente,fecha:s.hoy};
    if(s.auto.errores[clave]===detalle)return;
    s.auto.errores[clave]=detalle;
    registrar(s,{agente,para:'A0',nivel:'alerta',titulo,detalle,regla:'ORQ-02 Un agente solo recibe trabajo cuando se cumplió lo que necesita: el orquestador lo deja en espera y avisa.'});
  };
  const paso=(nombre,agente,fn)=>{try{return fn();}catch(e){if(!(e instanceof ReglaError))throw e;reportar(`paso:${nombre}`,`${nombre}: no puede continuar`,e.message,agente);return false;}};
  const sis=s.sistemas;
  for(const [k,txt] of [['ERP','El ERP no responde: producción, compras, facturas y pedidos quedan en espera.'],['WMS','El WMS no responde: preparación y recepción quedan en espera.'],['TMS','El TMS no responde: guías, despacho y seguimiento quedan en espera.'],['BANCO','El banco no responde: pagos y conciliación quedan en espera.']]){
    if(!sis[k])reportar(`sis:${k}`,`${k} no disponible`,txt,'A0');else{delete s.auto.errores[`sis:${k}`];delete s.auto.info[`sis:${k}`];}
  }
  for(let i=0;i<10;i++){
    let cambio=false;
    if(sis.ERP){
      cambio=paso('Mantenimiento','PM',()=>mantenimientoAutomatico(s))||cambio;
      cambio=paso('Planeamiento','A2',()=>ajustarCantidades(s))||cambio;
      cambio=paso('Acopio de leche','A3',()=>acopioAutomatico(s))||cambio;
      cambio=paso('Abastecimiento','A2',()=>abastecimientoAutomatico(s,reportar))||cambio;
      cambio=paso('Cobertura de leche','A3',()=>revisarCoberturaLeche(s))||cambio;
      cambio=paso('Producción','A2',()=>producirOrdenes(s,reportar))||cambio;
      cambio=paso('Calidad','QM',()=>calidadAutomatica(s))||cambio;
      cambio=paso('Conteos','A4',()=>asegurarConteos(s))||cambio;
    }
    if(sis.ERP&&sis.WMS)cambio=paso('Almacén','A4',()=>almacenAutomatico(s,reportar,{ahora:ahora??ahoraSim(s),forzar:forzarLlegadas||forzarPiso}))||cambio;
    if(sis.ERP&&sis.WMS&&sis.TMS){
      cambio=paso('Transporte','A5',()=>transporteAutomatico(s,reportar))||cambio;
      cambio=paso('Llegadas','A5',()=>llegadasAutomaticas(s,{ahora:ahora??ahoraSim(s),forzar:forzarLlegadas}))||cambio;
    }
    if(sis.ERP)cambio=paso('Finanzas','A6',()=>finanzasAutomaticas(s,reportar))||cambio;
    if(!cambio)break;
  }
  for(const k of Object.keys(s.auto.errores))if(!vivo.has(k)){delete s.auto.errores[k];delete s.auto.info[k];}
  revisarCierre(s);
  sincronizarWMS(s);
  actualizarIncidencias(s);
}

// ---------- Reloj operativo ----------
// Cierre de día: lo que se revisa cuando cambia la fecha (vigencias, cartera, escalamientos, entregas que no salieron).
function cambioDeDia(s){
  for(const c of s.casos.filter(x=>x.estado==='ABIERTO'&&!x.pedido)){
    const vencidas=s.reservas.filter(r=>r.estado==='ACTIVA'&&r.caso===c.id&&r.tipo==='TEMPORAL'&&r.vence<s.hoy);
    if(vencidas.length){
      for(const r of vencidas){r.estado='LIBERADA';r.motivo='Venció la reserva temporal';}
      registrar(s,{caso:c.id,agente:'A2',nivel:'alerta',titulo:'Venció la reserva temporal',detalle:`Se liberaron ${suma(vencidas,r=>r.cajas)} cajas. Se revalida al enviar el pedido.`,regla:'Una reserva temporal no bloquea stock más allá de su plazo.'});
    }
    if(c.cotizacion&&c.cotizacion.vigencia<s.hoy&&c.cotizacion.estado!=='VENCIDA'){
      c.cotizacion.estado='VENCIDA';c.aceptacion=null;
      registrar(s,{caso:c.id,agente:'A1',nivel:'alerta',titulo:`${c.cotizacion.id} venció`,detalle:'No genera pedido; hay que emitir una nueva versión.',regla:'COM-05 La cotización vence a los 7 días y no genera pedido.'});
    }
  }
  refrescarCartera(s);
  registrarIoT(s);evaluacionSemanal(s);
  cierreDiaActividad(s);
  ganchosPlan.cambioDeDia?.(s);
  automatizar(s);
  for(const a of s.aprobaciones.filter(x=>x.estado==='PENDIENTE'&&x.plazo===sumarDias(s.hoy,-1)))
    registrar(s,{caso:a.caso,agente:'A0',nivel:'alerta',titulo:`Escalamiento: «${a.titulo}» pasó su plazo`,detalle:`Responsable: ${ROLES[a.rol]}.`,regla:'ORQ-04 Todo control pendiente tiene responsable y plazo; si vence, se escala.'});
  for(const c of s.casos.filter(x=>x.estado==='ABIERTO'&&x.pedido))for(const e of c.entregas){
    if(['PENDIENTE','PREPARADA','GUIA'].includes(e.estado)&&e.fecha===sumarDias(s.hoy,-1))
      registrar(s,{caso:c.id,agente:'A0',nivel:'alerta',titulo:`La entrega ${e.n} no salió en su fecha`,detalle:`Comprometida el ${fd(s,e.fecha)}. Cuenta como incumplimiento.`,regla:'OTIF con tolerancia de 0 días.'});
  }
}

// Avanza el reloj `minutos` de simulación, en orden cronológico y sin perder ningún evento (recepciones, inspecciones, movimientos, picking,
// mantenimiento, despacho). Cada vez que cruza la medianoche corre el cierre de día.
export function avanzarReloj(s,minutos){
  exigir(Number.isFinite(minutos)&&minutos>0,'Indica cuánto avanzar el reloj.');
  let resta=minutos;
  while(resta>1e-9){
    const ahora=absDe(s),finDia=(Math.floor(ahora/MIN_DIA+1e-9)+1)*MIN_DIA,paso=Math.min(resta,finDia-ahora);
    avanzarHasta(s,ahora+paso);resta-=paso;
    if(absDe(s)>=finDia-1e-6){fijarAbs(s,finDia);cambioDeDia(s);}
  }
}
export function ponerReloj(s,{corriendo,vel},ahoraReal=Date.now()){
  s.reloj=s.reloj||{corriendo:false,vel:60,ultimaReal:null};
  if(s.reloj.corriendo)tick(s,ahoraReal);             // lo transcurrido hasta ahora se salda con la velocidad anterior
  if(vel!==undefined){exigir(VELOCIDADES.some(v=>v.id===Number(vel)),'Velocidad no válida.');s.reloj.vel=Number(vel);}
  if(corriendo!==undefined)s.reloj.corriendo=!!corriendo;
  s.reloj.ultimaReal=ahoraReal;
  return estadoReloj(s);
}

// Cada consulta de pantalla es también el pulso del reloj: si está en marcha, la simulación avanza lo que corresponde al tiempo real transcurrido.
// El avance es una función pura del estado guardado, así que un pulso que no se guarda se recalcula igual en el siguiente.
export function tick(s,ahoraReal=Date.now()){
  const r=s.reloj;
  if(!r||!r.corriendo)return false;
  const dt=Math.max(0,Math.min(20,(ahoraReal-(r.ultimaReal??ahoraReal))/1000));
  const antes=s.eventos.length,vel=VELOCIDADES.find(v=>v.id===r.vel)||VELOCIDADES[2];
  r.ultimaReal=ahoraReal;
  if(dt>0)avanzarReloj(s,dt*vel.minPorSeg);
  const guardar=s.eventos.length>antes||ahoraReal-(r.guardado||0)>=10000;
  if(guardar)r.guardado=ahoraReal;
  return guardar;
}

// Nueva sesión: estado inicial con las reglas ya aplicadas (por ejemplo, la reposición que el plan inicial ya pide).
export function nuevaSesion(escenario='faltante',{auto=false,semilla,config,hoy,sinDeudaInicial=false}={}){
  const s=estadoInicial(escenario,{hoy,sinDeudaInicial});
  automatizar(s);
  if(auto)activarActividad(s,{semilla,config});     // la empresa evoluciona sola: demanda, respuestas de clientes y cobros
  return s;
}

// Avance por días (para pruebas y para «siguiente hito»): corre el reloj hasta el cierre del día de destino, con todos sus eventos.
export function avanzar(s,{dias,hasta}){
  let destino=hasta;
  if(!destino&&dias===undefined)destino=proximoHito(s);
  if(!destino)destino=sumarDias(s.hoy,dias===undefined?1:entero(dias,'Días',{min:1,max:60}));
  exigir(esFecha(destino)&&destino>s.hoy,'El reloj solo avanza hacia adelante.');
  exigir(destino<=sumarDias(s.hoy,90),'Avanza como máximo 90 días.');
  while(s.hoy<destino)avanzarReloj(s,MIN_DIA-(s.min??0));
  avanzarReloj(s,Math.max(0.001,1439-(s.min??0)));
  registrar(s,{agente:'A0',nivel:'consulta',titulo:`Reloj de simulación: ${fd(s,s.hoy)}${esHabil(s.hoy)?'':' (no hábil)'}`,detalle:'Cada día se revisaron mantenimiento, abastecimiento, producción, calidad, almacén, transporte y finanzas.',regla:'ORQ-03 El reloj avanza hacia adelante y cada día corre las reglas de todos los agentes.'});
}
// Reloj fino: avanza minutos, o hasta una fecha y hora exactas (el reloj nunca retrocede).
export function avanzarMinutos(s,{minutos}){
  const m=Number(minutos);exigir(Number.isFinite(m)&&m>0&&m<=60*24*30,'Indica cuántos minutos avanzar (hasta 30 días).');
  avanzarReloj(s,m);return estadoReloj(s);
}
export function avanzarAHora(s,{fecha,hora}){
  exigir(esFecha(fecha),'Indica la fecha.');
  const [h,m]=String(hora||'00:00').split(':').map(Number);
  exigir(Number.isFinite(h)&&Number.isFinite(m),'Indica la hora como HH:MM.');
  const destino=absDeFecha(s,fecha,h*60+(m||0)),ahora=absDe(s);
  exigir(destino>ahora+1e-9,'El reloj solo avanza hacia adelante.');
  exigir(destino-ahora<=MIN_DIA*90,'Avanza como máximo 90 días.');
  avanzarReloj(s,destino-ahora);return estadoReloj(s);
}
// ---------- Reloj por eventos ----------
// «Ir al próximo evento»: el reloj salta de golpe al siguiente instante en que ocurre algo (una tarea de piso que termina, un camión que sale,
// una orden de producción que empieza, un mantenimiento, una inspección, un cambio de día con vencimientos). Nada se salta: se procesa en orden.
export function proximoEventoSim(s){
  const ahora=absDe(s),c=[];
  const w=proximoEvento(s,{soloMayores:true});if(w!==null&&w!==undefined)c.push({abs:w,origen:'AGENTES'});
  const h=proximoHito(s);if(h)c.push({abs:absDeFecha(s,h,0),origen:'FECHA'});
  const t=c.sort((a,b)=>a.abs-b.abs)[0];
  return t?{...t,abs:Math.max(t.abs,ahora),pasado:t.abs<=ahora+1e-6}:null;
}
export function avanzarAlProximoEvento(s){
  const ev=proximoEventoSim(s);
  exigir(ev,'No hay nada programado: el reloj no tiene un próximo evento.');
  exigir(ev.abs-absDe(s)<=MIN_DIA*90,'El próximo evento está a más de 90 días.');
  const antes=s.eventos.length;
  avanzarReloj(s,Math.max(0.001,ev.abs-absDe(s)));
  return {...estadoReloj(s),origen:ev.origen,eventos:s.eventos.length-antes};
}
// Corre evento tras evento hasta que el caso queda entregado (o, sin caso, hasta que no queda nada por hacer). No se detiene en días vacíos.
export function avanzarHastaEntrega(s,{caso=null,max=3000}={}){
  const c=caso?s.casos.find(x=>x.id===caso):[...s.casos].reverse().find(x=>x.estado==='ABIERTO'&&x.pedido);
  exigir(c&&c.pedido,'Primero hay que confirmar un pedido.');
  const hecho=()=>(c.entregas||[]).filter(e=>e.estado!=='ANULADA').every(e=>['ENTREGADA','ENTREGA_PARCIAL','RECHAZADA'].includes(e.estado));
  let pasos=0;
  const inicio=absDe(s);
  while(!hecho()&&pasos<max){
    if(!proximoEventoSim(s))break;
    const abs=proximoEventoSim(s).abs;
    exigir(abs-inicio<=MIN_DIA*90,'La entrega queda a más de 90 días.');
    avanzarAlProximoEvento(s);pasos++;
  }
  return {...estadoReloj(s),caso:c.id,pasos,entregado:hecho()};
}
ganchoReglas(s=>automatizar(s));
export {textoLineas};
