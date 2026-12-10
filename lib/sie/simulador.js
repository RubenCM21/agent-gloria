// Simulación con semilla: cada agente puede recibir un hecho aleatorio pero reproducible (misma semilla y mismo estado, mismo hecho).
// El hecho entra por las mismas funciones que usa el negocio, así que las reglas, los controles y la bitácora lo tratan como cualquier otro.
import {registrar,pedirAprobacion,siguienteId,exigir,sumarDias,siguienteHabil,esHabil,soles,fd,dinero,AGENTES} from './base.js';
import {registrarParada} from './planta.js';
import {mant,provocarAnomalia,marcarObsolescencia,bloquearPorSeguridad,candidatasRepetitiva} from './mantenimiento.js';
import {SEVERIDADES,ACOPIO} from './planta_cfg.js';
import {candidatosVeh,abrirFallaVeh,provocarCondicionVeh,otAbierta,otDe} from './mantenimiento_veh.js';
import {bloqueoDirecto,lotesElegiblesParaBloqueo} from './calidad.js';
import {CATALOGO,abrirIncidente} from './incidentes_wms.js';
import {wes} from './wes.js';
import {recibirCompra,proponerCompra} from './compras.js';
import {acopio,revisarCoberturaLeche} from './acopio.js';
import {bloquearStock,ajustarStock,evaluarProveedores,disponibleProv,LECHE} from './insumos.js';
import {revisarCompromisos} from './cambios.js';
import {conteo,incidenteRuta} from './logistica.js';
import {reemplazarChofer} from './contingencias.js';
import {abonoSinIdentificar,registrarFacturaProveedor,cobrar,revertirCobro} from './finanzas.js';
import {crearObligacion,restringirCredito,emitirNotaCredito,simularRechazoMasReciente} from './fin_ops.js';
import {crearCaso} from './orquestador.js';
import {atrasarPagos} from './actividad.js';
import {horaAbs,absDe} from './reloj.js';
import {SIMULACIONES_APS} from './aps.js';

const ACTOR='Simulación';
const mulberry=a=>()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};
const semillaBase=(s,n)=>{let h=2166136261;for(const c of `${s.escenario}|${s.d0}|${n}`)h=Math.imul(h^c.charCodeAt(0),16777619);return h>>>0;};
const azar=r=>({r,entre:(a,b)=>a+Math.floor(r()*(b-a+1)),elige:l=>l[Math.floor(r()*l.length)]});

// ---------- Hechos por agente ----------
// Cada hecho dice qué le falta al estado actual para poder ocurrir (null = es posible) y, si ocurre, entra por las reglas normales.
const abiertoReal=s=>[...s.casos].reverse().find(k=>!k.simulado&&k.estado==='ABIERTO');
const proximas=s=>s.plan.filter(p=>p.estado==='PROGRAMADO'&&p.fecha>=s.hoy&&p.fecha<=sumarDias(s.hoy,4));
const llegan=s=>s.compras.filter(c=>['ENVIADA','PARCIAL'].includes(c.estado)&&c.eta<=s.hoy);
const enCamino=s=>s.compras.filter(c=>c.estado==='ENVIADA'&&c.eta>s.hoy);
const contables=s=>s.lotes.filter(k=>k.estado==='LIBERADO'&&k.cajas>6);
const conGuia=s=>s.casos.flatMap(c=>(c.entregas||[]).filter(e=>e.estado==='GUIA'&&e.guia).map(e=>({c,e})));
const viajando=s=>s.casos.flatMap(c=>(c.entregas||[]).filter(e=>e.estado==='EN_RUTA'&&e.viaje).map(e=>({c,e})));
const sinFactura=s=>s.compras.filter(c=>c.aceptada>0&&!c.factura);
const sanas=s=>s.activos.filter(k=>!s.ordenesTrabajo.some(o=>o.activo===k.id&&o.tipo==='CORRECTIVA'&&['PROGRAMADA','EN_CURSO'].includes(o.estado)));
const sev=(alta,media=true)=>alta?'alta':media?'media':'baja';

function pedidoNuevo(s,x){
  const cl=x.elige(s.clientes.filter(c=>c.estado==='HABILITADO')),p=x.elige(s.productos),cajas=x.entre(4,20)*10;
  const fecha=siguienteHabil(sumarDias(s.hoy,x.entre(4,9)));
  const {caso}=crearCaso(s,{cliente:cl.id,lineas:[{producto:p.id,cajas}],fecha,pago:cl.linea?'CREDITO':'CONTADO',descuento:x.elige([0,0,3,5,7]),canal:'Simulación'});
  caso.simulado=true;
  return {titulo:`${cl.nombre.replace(/ (S\.A\.C\.|E\.I\.R\.L\.|S\.R\.L\.)$/,'')} pide ${cajas} cajas de ${p.corto}`,detalle:`Para el ${fd(s,fecha)}. Comercial cotiza y consulta disponibilidad. Es una solicitud de prueba: no hay aceptación ni pago.`,ref:{tipo:'caso',id:caso.id},incidente:false,severidad:'baja',magnitud:`${cajas} cajas`};
}
function reclamo(s,x){
  const c=abiertoReal(s);
  const detalle=x.elige(['Dos cajas llegaron con el empaque golpeado','La factura no consigna la orden de compra del cliente','Pide confirmar la hora de llegada del camión','Solicita ampliar el plazo de pago de la próxima entrega']);
  const id=siguienteId(s,'ATN');
  c.reclamos.push({id,tema:'RECLAMO',detalle,estado:'ABIERTO',creado:s.hoy,responsable:'Ejecutivo comercial'});
  const a=pedirAprobacion(s,{caso:c.id,agente:'A1',tipo:'ATENCION',rol:'ejecutivo',ref:id,titulo:'Reclamo del cliente',detalle,regla:'Lo que el agente no puede decidir se escala con responsable y plazo.',prioridad:'alta',opciones:[{id:'RESPONDER',texto:'Responder al cliente'}]});
  return {titulo:`Reclamo en ${c.id}: ${detalle.toLowerCase()}`,detalle:'Escalado al ejecutivo comercial.',ref:{tipo:'aprobacion',id:a.id},incidente:true,severidad:'media',magnitud:'1 reclamo'};
}
function ajusteDeLinea(s,x){
  const orden=x.elige(proximas(s));
  const l=s.lineas.find(k=>k.id===orden.linea),fecha=orden.fecha;
  const horas=x.elige([0.5,1,1.5,2]),motivo=x.elige(['Cambio de formato más largo de lo previsto','Atasco de envases en la entrada de la línea','Ajuste de temperatura de esterilización']);
  s.paradas.push({id:siguienteId(s,'PAR'),linea:l.id,activo:null,fecha,horas,tipo:'NO_PLANIFICADA',estado:'REAL',motivo,ot:null});
  registrar(s,{agente:'A2',para:'A0',nivel:'alerta',actor:ACTOR,titulo:`${l.nombre} pierde ${horas} h el ${fd(s,fecha)}: ${motivo.toLowerCase()}`,detalle:'Planeamiento descuenta la parada de la capacidad y revisa lo ya prometido.',regla:'PLA-02 La capacidad descuenta las horas de parada y lo que limitan los materiales.',datos:[['Línea',l.nombre,'PP'],['Horas',horas,'Planta']]});
  return {titulo:`${l.nombre} pierde ${horas} h`,detalle:`${motivo}. Orden ${orden.id}.`,ref:null,incidente:true,severidad:sev(horas>=2,horas>1),magnitud:`${horas} h`};
}
function entregaDeProveedor(s,x){
  const o=x.elige(llegan(s));
  const pendiente=o.cantidad-o.aceptada,m=s.materiales.find(k=>k.id===o.material);
  const recibido=Math.max(1,Math.round(pendiente*x.elige([0.6,0.75,0.9,1]))),aceptado=Math.max(0,Math.round(recibido*x.elige([0.92,0.97,1])));
  recibirCompra(s,{compra:o.id,recibido,aceptado},{actor:ACTOR});
  return {titulo:`${o.proveedorNombre.replace(/ \(ficticio\)/,'')} entrega ${recibido} de ${pendiente} ${m.unidad} de ${m.nombre.toLowerCase()}`,detalle:`Se aceptan ${aceptado}.`,ref:{tipo:'compra',id:o.id},incidente:recibido<pendiente||aceptado<recibido,severidad:recibido<pendiente?'media':'baja',magnitud:`${aceptado}/${pendiente} ${m.unidad}`};
}
function retrasoProveedor(s,x){
  const o=x.elige(enCamino(s));
  const dias=x.entre(1,3);o.eta=sumarDias(o.eta,dias);
  const m=s.materiales.find(k=>k.id===o.material);
  registrar(s,{agente:'A3',para:'A2',nivel:'alerta',actor:ACTOR,titulo:`${o.proveedorNombre.replace(/ \(ficticio\)/,'')} atrasa ${o.id} ${dias} día${dias>1?'s':''}`,detalle:`${m.nombre}: nueva llegada ${fd(s,o.eta)}. Planeamiento revisa la capacidad de las órdenes que lo usan.`,regla:'ABA-02 Se sigue cada orden hasta su llegada; un atraso se informa a Planeamiento.',datos:[['Orden',o.id,'MM'],['Nueva llegada',fd(s,o.eta),'Proveedor']]});
  return {titulo:`${o.id} se atrasa ${dias} día${dias>1?'s':''}`,detalle:`${m.nombre}, llegada ${fd(s,o.eta)}.`,ref:{tipo:'compra',id:o.id},incidente:true,severidad:sev(dias>=3),magnitud:`${dias} día${dias>1?'s':''}`};
}
function conteoCiclico(s,x){
  const l=x.elige(contables(s));
  const dif=x.elige([-1,-2,-2,-3,-5,1,2]),contado=l.cajas+dif;
  const antes=s.aprobaciones.length;
  conteo(s,{lote:l.id,contado},{actor:ACTOR});
  const ap=s.aprobaciones.length>antes?s.aprobaciones.at(-1):null;
  return {titulo:`Conteo de ${l.id}: ${dif>0?(dif===1?'sobra':'sobran'):(dif===-1?'falta':'faltan')} ${Math.abs(dif)} caja${Math.abs(dif)===1?'':'s'}`,detalle:ap?'Fuera de tolerancia: lo decide el Jefe de Almacén.':'Dentro de tolerancia: se ajusta solo y queda registrado.',ref:ap?{tipo:'aprobacion',id:ap.id}:null,incidente:true,severidad:sev(false,Math.abs(dif)>2),magnitud:`${Math.abs(dif)} caja${Math.abs(dif)===1?'':'s'}`};
}
function incidenteEnRuta(s,x){
  const t=x.elige(viajando(s)),tipo=x.elige(['TRAFICO','BLOQUEO','ACCIDENTE','AVERIA','TRAFICO']);
  incidenteRuta(s,t.c,{entrega:t.e.n,tipo},{actor:ACTOR});
  const inc=(t.c.incidentes||[]).find(i=>i.entrega===t.e.n&&i.estado==='POR_CLIENTE');
  const nombres={TRAFICO:['Tráfico','tránsito lento'],BLOQUEO:['Vía bloqueada','vía cerrada'],ACCIDENTE:['Accidente del vehículo','vehículo detenido'],AVERIA:['Avería del vehículo','vehículo detenido']};
  return {titulo:`${nombres[tipo][0]} en la entrega ${t.e.n} de ${t.c.id}`,detalle:inc?'El atraso llega al cliente: Comercial le propone una salida y él decide.':'Transporte ajustó la ruta o el vehículo y la entrega sigue dentro de lo prometido.',ref:null,incidente:true,severidad:sev(tipo!=='TRAFICO'),magnitud:nombres[tipo][1]};
}
function choferAusente(s,x){
  const t=x.elige(conGuia(s));
  const r=reemplazarChofer(s,t.c,t.e);
  return {titulo:`El chofer de la entrega ${t.e.n} de ${t.c.id} no se presentó`,detalle:r.origen==='PROPIO'?'Transporte asignó a otro chofer de la flota; la salida no cambia.':'Transporte contrató un chofer externo; el gasto quedó en Finanzas. La salida no cambia.',ref:null,incidente:true,severidad:'baja',magnitud:r.origen==='PROPIO'?'chofer propio':'chofer externo'};
}
function depositoSinIdentificar(s,x){
  const monto=x.entre(5,80)*100;
  const mov=abonoSinIdentificar(s,{monto,glosa:'Depósito en ventanilla sin voucher'});
  const a=s.aprobaciones.at(-1);
  return {titulo:`Depósito de ${soles(monto)} sin identificar`,detalle:`Referencia ${mov.ref}. No se aplica hasta que Tesorería lo identifique.`,ref:{tipo:'aprobacion',id:a.id},incidente:true,severidad:'media',magnitud:soles(monto)};
}
const abiertasCliente=s=>s.cxc.filter(f=>f.saldo>0.004&&!f.anticipo);
// Morosidad extraordinaria: un cliente deja de pagar a tiempo. Créditos y Comercial reaccionan con sus reglas habituales (mora, bloqueo de crédito, abono).
function clienteMoroso(s,x){
  const abiertas=abiertasCliente(s),ids=[...new Set(abiertas.map(f=>f.cliente))];
  const id=x.elige(ids),cl=s.clientes.find(c=>c.id===id),dias=x.entre(10,25),hasta=sumarDias(s.hoy,dias+10);
  const movidos=atrasarPagos(s,{cliente:id,dias,hasta});
  const deuda=dinero(abiertas.filter(f=>f.cliente===id).reduce((t,f)=>t+f.saldo,0));
  return {titulo:`${cl.nombre} se atrasa ${dias} días en sus pagos`,detalle:`Debe ${soles(deuda)} en ${abiertas.filter(f=>f.cliente===id).length} factura(s). ${movidos} cobro(s) programado(s) se corrieron ${dias} días; si vencen, Finanzas informa la mora y Créditos limita nuevos pedidos a crédito.`,
    ref:{tipo:'cliente',id},incidente:true,severidad:'media',magnitud:soles(deuda)};
}
// Crisis de liquidez: los cobros de todos los clientes se difieren unos días; Finanzas Gerenciales lo ve en la proyección de caja.
function crisisDeLiquidez(s,x){
  const dias=x.entre(7,14),hasta=sumarDias(s.hoy,dias+7),total=dinero(abiertasCliente(s).reduce((t,f)=>t+f.saldo,0));
  const movidos=atrasarPagos(s,{cliente:'*',dias,hasta});
  return {titulo:`Cobros diferidos ${dias} días: tensión de liquidez`,detalle:`${movidos} cobro(s) programado(s) se corren ${dias} días (${soles(total)} por cobrar). Los pagos a proveedores siguen en su fecha; la proyección de caja muestra el efecto.`,
    ref:{tipo:'liquidez',id:`${s.hoy}`},incidente:true,severidad:'alta',magnitud:soles(total)};
}
function facturaDeProveedorDistinta(s,x){
  const o=x.elige(sinFactura(s));
  const cantidad=x.elige([o.aceptada,o.aceptada,o.aceptada+Math.ceil(o.aceptada*0.05)]),precio=dinero(o.precio*x.elige([1,1.03,1.08]));
  const f=registrarFacturaProveedor(s,o,{cantidad,precio},{actor:ACTOR});
  const bloqueada=f.estado==='BLOQUEADA';
  return {titulo:`Llega la factura ${f.id} de ${o.proveedorNombre.replace(/ \(ficticio\)/,'')}`,detalle:bloqueada?'No coincide con la orden y la recepción: queda bloqueada.':'Coincide con la orden y la recepción.',ref:{tipo:'compra',id:o.id},incidente:bloqueada,severidad:bloqueada?'media':'baja',magnitud:soles(f.total)};
}

// ---------- Finanzas: hechos extraordinarios de cobros, pagos y liquidez ----------
const cobrosRecientes=s=>s.movimientos.filter(m=>m.tipo==='INGRESO'&&!m.revertido&&!m.sinIdentificar&&m.fecha>=sumarDias(s.hoy,-5)&&s.cxc.some(f=>f.id===m.doc&&!f.anticipo&&f.caso));
function abonoIncompleto(s,x){
  const f=x.elige(abiertasCliente(s).filter(k=>k.saldo>200));
  const m=dinero(Math.max(1,f.saldo*x.elige([0.3,0.4,0.5,0.6])));
  cobrar(s,{factura:f.id,monto:m,referencia:`SIM-INC-${f.id}-${s.sim.n}`},{actor:'Cliente (abono incompleto)'});
  return {titulo:`El cliente abona solo ${soles(m)} de ${f.id}`,detalle:`Quedan ${soles(f.saldo)} pendientes. La factura pasa a pago parcial y su saldo se sigue cobrando.`,ref:{tipo:'factura',id:f.id},incidente:true,severidad:'media',magnitud:soles(m)};
}
function transferenciaRechazada(s,x){
  const m=x.elige(cobrosRecientes(s));
  const f=revertirCobro(s,m,{motivo:'El banco devolvió la transferencia (cuenta de origen sin fondos)'});
  return {titulo:`El banco rechaza la transferencia ${m.ref}`,detalle:`Se revierte el cobro de ${soles(m.importe)}; la factura ${f.id} vuelve a tener saldo ${soles(f.saldo)} y se reanuda la cobranza.`,ref:{tipo:'factura',id:f.id},incidente:true,severidad:'alta',magnitud:soles(m.importe)};
}
function obligacionesSimultaneas(s,x){
  const lista=[['Reparación urgente de la cámara de frío','MAN','Frío Industrial del Perú (ficticio)'],['Regularización de licencia municipal','ADM','Municipalidad (ficticio)'],['Reposición de repuestos críticos','MAN','Repuestos Andinos (ficticio)']];
  const xs=lista.map(([c,centro,ac])=>crearObligacion(s,{concepto:c,centro,base:x.entre(15,35)*1000,acreedor:ac,diasPlazo:2}));
  const total=dinero(xs.reduce((t,o)=>t+o.total,0));
  return {titulo:`Tres obligaciones vencen juntas: ${soles(total)}`,detalle:'Tesorería traslada fondos de la cuenta recaudadora a la de pagos y usa la reserva solo si hace falta. Se paga todo en su fecha.',ref:{tipo:'obligaciones',ids:xs.map(o=>o.id)},incidente:true,severidad:'alta',magnitud:soles(total)};
}
function restriccionCrediticia(s,x){
  const cl=x.elige(s.clientes.filter(c=>c.linea>0&&!(s.fin?.restricciones||[]).some(r=>r.cliente===c.id&&!r.levantada)));
  const r=restringirCredito(s,{cliente:cl.id,dias:x.entre(10,20),factor:0.5});
  registrar(s,{agente:'A6',nivel:'alerta',titulo:`Crédito de ${cl.nombre} restringido a la mitad`,detalle:`Su línea baja de ${soles(r.lineaAntes)} a ${soles(r.lineaNueva)} hasta el ${r.hasta}. Los pedidos que excedan lo disponible piden abono o anticipo.`,regla:'FIN-06 Con crédito insuficiente, Finanzas pide abono o anticipo; no se frena a mano.'});
  return {titulo:`Restricción de crédito a ${cl.nombre}`,detalle:`Línea de ${soles(r.lineaAntes)} a ${soles(r.lineaNueva)} hasta el ${r.hasta}.`,ref:{tipo:'restriccion',id:r.id},incidente:true,severidad:'media',magnitud:soles(r.lineaNueva)};
}
function devolucionDeCliente(s,x){
  const f=x.elige(abiertasCliente(s).filter(k=>k.caso&&k.saldo>500));
  const base=dinero(f.subtotal*x.elige([0.05,0.08,0.12])),n=emitirNotaCredito(s,{factura:f.id,base,motivo:'Devolución parcial: producto rechazado por el cliente',devolucion:true});
  return {titulo:`Devolución del cliente: nota de crédito ${n.id}`,detalle:`Se reduce ${soles(n.total)} de ${f.id}; la mercadería vuelve al inventario y baja ventas, IGV y deuda.`,ref:{tipo:'factura',id:f.id},incidente:true,severidad:'media',magnitud:soles(n.total)};
}
// ---------- Producción y Mantenimiento ----------
// La simulación solo provoca el hecho; la orden, los técnicos, los repuestos, las pruebas y la liberación sanitaria los resuelve Mantenimiento.
const esServicio=a=>a.modo==='SERVICIO';
const enIntervencion=(s,a)=>!!a.intervencion&&absDe(s)<a.intervencion.hasta;
const sinFalla=s=>sanas(s).filter(a=>!a.bloqueoSeguridad&&!enIntervencion(s,a));
const maquinasDeLinea=s=>sinFalla(s).filter(a=>!esServicio(a));
const serviciosSanos=s=>sinFalla(s).filter(esServicio);
const sinAnomalia=s=>sinFalla(s).filter(a=>!mant(s).anom[a.id]);
const pesado=(x,items)=>{const total=items.reduce((t,i)=>t+i.peso,0);let r=x.r()*total;for(const i of items){r-=i.peso;if(r<0)return i;}return items.at(-1);};
const duracion=(x,sev)=>Math.max(0.25,Math.round((sev.horas[0]+x.r()*(sev.horas[1]-sev.horas[0]))*4)/4);
const GRAV={LEVE:'leve',MODERADA:'moderada',GRAVE:'grave',CRITICA:'crítica'};
const CAUSAS=['Vibración anormal en el motor','Fuga en el sello','Sensor de temperatura fuera de rango','Rodamiento recalentado','Desgaste de una pieza móvil','Fallo en el tablero eléctrico'];
function averia(s,x,{gravedad=null,lista,etiqueta='Falla'}){
  const a=x.elige(lista(s)),idSev=gravedad||pesado(x,SEVERIDADES.map(k=>({id:k.id,peso:k.prob}))).id,sev=SEVERIDADES.find(k=>k.id===idSev);
  const horas=duracion(x,sev),motivo=x.elige(CAUSAS),fecha=esHabil(s.hoy)?s.hoy:siguienteHabil(s.hoy);
  const ot=registrarParada(s,{activo:a.id,horas,fecha,motivo,gravedad:sev.id},{actor:ACTOR});
  return {titulo:`${etiqueta} en ${a.nombre.toLowerCase()}: ${GRAV[sev.id]}, ${horas} h de reparación`,detalle:`${motivo}. ${ot.id} lleva diagnóstico, recursos, reparación, pruebas${ot.sanitariaMin?' y liberación sanitaria':''}.`,ref:{tipo:'ot',id:ot.id},incidente:true,severidad:sev.id==='LEVE'?'baja':sev.id==='MODERADA'?'media':'alta',magnitud:`${horas} h`};
}
const fallaDeEquipo=(s,x)=>averia(s,x,{lista:maquinasDeLinea});
const fallaConGravedad=g=>(s,x)=>averia(s,x,{gravedad:g,lista:maquinasDeLinea});
const fallaDeServicio=(s,x)=>averia(s,x,{lista:serviciosSanos,etiqueta:'Falla de servicios compartidos'});
function anomaliaDeSensor(nivel){
  return (s,x)=>{
    const a=x.elige(sinAnomalia(s)),i=x.entre(0,a.sensores.length-1);
    const r=provocarAnomalia(s,{activo:a.id,sensor:i,nivel},{actor:ACTOR});
    const ot=nivel==='CRITICO'?s.ordenesTrabajo.filter(o=>o.activo===a.id&&o.tipo==='CORRECTIVA'&&o.estado==='PROGRAMADA').at(-1):null;
    return {titulo:`${nivel==='CRITICO'?'Sensor crítico':'Sensor en advertencia'} en ${a.nombre.toLowerCase()}: ${r.sensor.toLowerCase()}`,
      detalle:nivel==='CRITICO'?'Mantenimiento detiene el recurso y abre una orden por condición.':'Mantenimiento evalúa y programa una intervención; la máquina sigue produciendo.',
      ref:ot?{tipo:'ot',id:ot.id}:{tipo:'anomalia',id:a.id},incidente:true,severidad:nivel==='CRITICO'?'alta':'media',magnitud:r.sensor};
  };
}
function fallaRepetitiva(s,x){
  const c=x.elige(candidatasRepetitiva(s)),a=c.a;
  const sev=SEVERIDADES.find(k=>k.id==='MODERADA'),horas=duracion(x,sev),fecha=esHabil(s.hoy)?s.hoy:siguienteHabil(s.hoy);
  const ot=registrarParada(s,{activo:a.id,horas,fecha,motivo:`Nueva falla de ${c.componente.toLowerCase()}`,gravedad:sev.id,componente:c.componente},{actor:ACTOR});
  return {titulo:`Falla repetitiva de ${c.componente.toLowerCase()} en ${a.nombre.toLowerCase()} (${c.previas+1}.ª en 200 h)`,detalle:`${ot.id}. A la tercera falla del mismo componente dentro de 200 h de funcionamiento se evalúa el reemplazo.`,ref:{tipo:'ot',id:ot.id},incidente:true,severidad:c.previas>=2?'alta':'media',magnitud:`${c.previas+1}.ª falla`};
}
function sinRepuestos(s,x){
  const a=x.elige(sinFalla(s).filter(k=>!k.obsoleto&&!esServicio(k))),ev=marcarObsolescencia(s,a,{actor:ACTOR});
  return {titulo:`${a.nombre} queda sin repuestos indispensables`,detalle:ev?.decision||'Mantenimiento compara conservar y reemplazar; no es una compra automática.',ref:ev?{tipo:'reemplazo',id:ev.id}:null,incidente:true,severidad:'media',magnitud:ev?ev.estado.replace('_',' ').toLowerCase():'en evaluación'};
}
function condicionInsegura(s,x){
  const a=x.elige(sinFalla(s).filter(k=>!esServicio(k))),r=bloquearPorSeguridad(s,a,{actor:ACTOR});
  return {titulo:`${a.nombre} se bloquea por seguridad`,detalle:`Condición irreparable: no vuelve a servicio sin reemplazo. Evaluación de reemplazo: ${r.evaluacion?.estado.replace('_',' ').toLowerCase()||'en curso'}.`,ref:{tipo:'ot',id:r.ot.id},incidente:true,severidad:'alta',magnitud:'bloqueo'};
}

// ---------- Vehículos: TMS (camiones) y Abastecimiento (cisternas y recolectores) ----------
const CAUSAS_VEH=['Fallo en el motor','Pérdida de presión en frenos','Neumático reventado','Falla eléctrica','Recalentamiento del radiador','Fuga de aceite'];
function averiaVeh(filtro,{frio=false,etiqueta='Avería'}={}){
  return (s,x,gravedad=null)=>{
    const u=x.elige(candidatosVeh(s,filtro)),idSev=gravedad||pesado(x,SEVERIDADES.map(k=>({id:k.id,peso:k.prob}))).id;
    const causa=frio?'Falla del sistema frigorífico':x.elige(CAUSAS_VEH);
    const ot=abrirFallaVeh(s,u.id,{gravedad:idSev,causa,componente:frio?'Sistema frigorífico':null,origen:'SIMULACION'});
    return {titulo:`${etiqueta} de ${u.id}: ${GRAV[idSev]}, ${ot.horas} h de reparación`,detalle:`${causa}. ${ot.id}: diagnóstico, recursos, reparación y pruebas${ot.sanitariaMin?', más liberación sanitaria':''}. Se avisa a ${u.tipo==='CAMION'?'Transporte':'Abastecimiento'} y a Planeamiento para reorganizar los viajes.`,ref:{tipo:'otv',id:ot.id},incidente:true,severidad:idSev==='LEVE'?'baja':idSev==='MODERADA'?'media':'alta',magnitud:`${ot.horas} h`};
  };
}
const condicionVeh=(filtro,nivel,componente=null)=>(s,x)=>{
  const u=x.elige(candidatosVeh(s,filtro));
  const c=provocarCondicionVeh(s,{unidad:u.id,componente:componente||(u.frio&&x.r()<0.4?'frio':x.elige(['frenos','neumaticos'])),nivel},{actor:ACTOR});
  const ot=nivel==='CRITICO'?otAbierta(s,u.id,'CORRECTIVA'):null;
  return {titulo:`${nivel==='CRITICO'?'Condición crítica':'Condición en advertencia'} de ${c.etiqueta.toLowerCase()} en ${u.id}`,detalle:nivel==='CRITICO'?'Mantenimiento retira la unidad y abre una orden por condición.':'Mantenimiento evalúa y adelanta el preventivo; el vehículo sigue operando.',ref:ot?{tipo:'otv',id:ot.id}:{tipo:'condicion_veh',id:u.id},incidente:true,severidad:nivel==='CRITICO'?'alta':'media',magnitud:`${c.pct} % del límite`};
};
const hayVeh=(filtro)=>s=>candidatosVeh(s,filtro).length?null:'Todos los vehículos ya están detenidos o con una falla abierta';
const averiaCamion=averiaVeh({tipo:'CAMION'}),averiaFrio=averiaVeh({tipo:'CAMION',frio:true},{frio:true,etiqueta:'Falla frigorífica'}),averiaCisterna=averiaVeh({tipo:'CISTERNA'},{etiqueta:'Cisterna indisponible:'}),averiaRecolector=averiaVeh({tipo:'RECOLECTOR'},{etiqueta:'Avería del recolector'});

// ---------- Abastecimiento: leche, insumos y proveedores ----------
// Cada problema se comunica de inmediato a Planeamiento; Abastecimiento evalúa sus opciones con los datos del momento (no hay una respuesta escrita de antemano).
const nom=p=>p.nombre.replace(/ \(ficticio[^)]*\)/,'');
const recojosFuturos=s=>{const A=acopio(s),ahora=absDe(s),m=new Map();for(const [fecha,pl] of Object.entries(A.plan||{}))for(const r of pl.recojos||[])if(r.t>ahora&&(!m.has(r.ganadero)||fecha<m.get(r.ganadero)))m.set(r.ganadero,fecha);return m;};
const FALTA_RECOJOS='No quedan recojos programados de ganaderos';
function avisarPlaneamiento(s,{titulo,detalle,regla='ABA-13 Un problema de suministro se comunica de inmediato a Planeamiento.',datos=[]}){
  registrar(s,{agente:'A3',para:'A2',nivel:'alerta',actor:ACTOR,titulo,detalle,regla,datos});
}
function respuestaLeche(s,cabecera){
  const antes=acopio(s).externas.length;
  revisarCoberturaLeche(s);
  const nueva=acopio(s).externas.length>antes?acopio(s).viajes.find(v=>v.id===acopio(s).externas.at(-1)):null;
  return nueva?`Abastecimiento compró ${nueva.litros.toLocaleString('es-PE')} L externos para el ${fd(s,nueva.fecha)} (S/ ${nueva.costo?.toLocaleString('es-PE')||'—'}).`:`${cabecera} Por ahora la leche prevista alcanza; Abastecimiento sigue evaluando.`;
}
function ganaderoInsuficiente(s,x){
  const prox=recojosFuturos(s),g=x.elige(ACOPIO.ganaderos.filter(k=>prox.has(k.id))),factor=x.elige([0.3,0.5,0.6]),dias=x.entre(1,2);
  const desde=prox.get(g.id),hasta=sumarDias(desde,dias-1),A=acopio(s);(A.reducciones||(A.reducciones=[])).push({id:siguienteId(s,'RED'),ganadero:g.id,desde,hasta,factor,motivo:'Suministro insuficiente'});
  avisarPlaneamiento(s,{titulo:`${g.nombre} entregará solo el ${Math.round(factor*100)} % de lo pedido`,detalle:`Suministro insuficiente del ${fd(s,desde)} al ${fd(s,hasta)}. Planeamiento revisa las órdenes que usan leche.`,datos:[['Ganadero',g.id,'Acopio'],['Capacidad diaria',`${g.capacidadDiariaL.toLocaleString('es-PE')} L`,'Contrato']]});
  const r=respuestaLeche(s,'Los otros ganaderos cubren parte del faltante.');revisarCompromisos(s,`${g.nombre} entrega menos leche`);
  return {titulo:`${g.nombre}: suministro insuficiente (${Math.round(factor*100)} %)`,detalle:r,ref:{tipo:'reduccion',id:A.reducciones.at(-1).id},incidente:true,severidad:factor<0.4?'alta':'media',magnitud:`${Math.round(factor*100)} % de lo pedido`};
}
function faltaDeLeche(s,x){
  const prox=recojosFuturos(s),centros=ACOPIO.centros.filter(c=>ACOPIO.ganaderos.some(g=>g.centro===c.id&&prox.has(g.id))),c=x.elige(centros),factor=x.elige([0.1,0.25,0.4]),dias=x.entre(1,2);
  const desde=[...prox.entries()].filter(([id])=>ACOPIO.ganaderos.find(g=>g.id===id).centro===c.id).map(([,f])=>f).sort()[0],hasta=sumarDias(desde,dias-1),A=acopio(s);
  (A.reducciones||(A.reducciones=[])).push({id:siguienteId(s,'RED'),centro:c.id,desde,hasta,factor,motivo:'Falta de leche cruda'});
  avisarPlaneamiento(s,{titulo:`Falta de leche cruda: ${c.nombre} recibirá el ${Math.round(factor*100)} % de lo habitual`,detalle:`Del ${fd(s,desde)} al ${fd(s,hasta)} los ganaderos de ese centro casi no entregan. Planeamiento recalcula las órdenes de ${dias>1?'esos días':'ese día'}.`,datos:[['Centro',c.id,'Acopio']]});
  const r=respuestaLeche(s,'La otra zona de acopio cubre parte.');revisarCompromisos(s,`Falta de leche cruda en ${c.nombre}`);
  return {titulo:`Falta de leche cruda en ${c.nombre}`,detalle:r,ref:{tipo:'reduccion',id:A.reducciones.at(-1).id},incidente:true,severidad:'alta',magnitud:`${Math.round(factor*100)} % de la oferta del centro`};
}
const conStock=(s,cats)=>s.materiales.filter(m=>m.id!==LECHE&&m.stock>0&&(!cats||cats.includes(m.categoria)));
function faltanteDeEnvases(s,x){
  const m=x.elige(conStock(s,['Envase','Lata','Plástico','Tapa y sello'])),pct=x.elige([0.35,0.5,0.7]);
  const n=ajustarStock(s,m,{cantidad:m.stock*pct,motivo:'Conteo físico: faltante de material'});
  avisarPlaneamiento(s,{titulo:`Faltan ${n.toLocaleString('es-PE')} ${m.unidad} de ${m.nombre.toLowerCase()}`,detalle:'El conteo físico encontró menos material del registrado. Planeamiento recalcula las órdenes y Abastecimiento repone con el proveedor que cumpla.',datos:[['Material',m.id,'Maestro'],['Stock apto ahora',`${m.stock.toLocaleString('es-PE')} ${m.unidad}`,'Inventario']]});
  revisarCompromisos(s,`Faltante de ${m.nombre.toLowerCase()}`);
  return {titulo:`Faltante de ${m.nombre.toLowerCase()}: ${n.toLocaleString('es-PE')} ${m.unidad}`,detalle:`Queda ${m.stock.toLocaleString('es-PE')} ${m.unidad} apto. Abastecimiento repone según el punto de reorden con el mejor proveedor disponible.`,ref:null,incidente:true,severidad:pct>=0.7?'alta':'media',magnitud:`${n.toLocaleString('es-PE')} ${m.unidad}`};
}
function materialNoConforme(s,x){
  const enIns=s.materiales.flatMap(m=>(m.lotes||[]).filter(l=>l.estado==='EN_EVALUACION'&&!l.noConforme).map(l=>({m,l})));
  const pct=x.elige([0.2,0.4,0.6]);
  if(enIns.length){
    const {m,l}=x.elige(enIns);l.noConforme=Math.round(l.cantidad*pct);
    return {titulo:`Calidad detecta ${l.noConforme.toLocaleString('es-PE')} ${m.unidad} no conformes en ${l.compra||l.id}`,detalle:'La inspección de recepción lo bloqueará al terminar; se reclama al proveedor y se repone.',ref:{tipo:'lote_insumo',id:l.id,material:m.id},incidente:true,severidad:pct>=0.6?'alta':'media',magnitud:`${l.noConforme.toLocaleString('es-PE')} ${m.unidad}`};
  }
  const m=x.elige(conStock(s)),r=bloquearStock(s,m,{cantidad:m.stock*pct,motivo:'Material no conforme detectado en muestreo de Calidad'});
  registrar(s,{agente:'QM',para:'A3',nivel:'alerta',actor:ACTOR,titulo:`${m.nombre}: ${r.cantidad.toLocaleString('es-PE')} ${m.unidad} no conformes`,detalle:'Calidad bloquea el material; Abastecimiento reclama al proveedor y repone.',regla:'CAL-10 El material no conforme se bloquea y se informa a Abastecimiento y a Planeamiento.'});
  avisarPlaneamiento(s,{titulo:`${m.nombre}: menos material apto del previsto`,detalle:`Se bloquean ${r.cantidad.toLocaleString('es-PE')} ${m.unidad}. Planeamiento recalcula las órdenes que lo usan.`});
  revisarCompromisos(s,`${m.nombre}: material no conforme`);
  return {titulo:`Material no conforme: ${r.cantidad.toLocaleString('es-PE')} ${m.unidad} de ${m.nombre.toLowerCase()}`,detalle:`Queda ${m.stock.toLocaleString('es-PE')} ${m.unidad} apto.`,ref:{tipo:'lote_insumo',id:r.lote.id,material:m.id},incidente:true,severidad:pct>=0.6?'alta':'media',magnitud:`${r.cantidad.toLocaleString('es-PE')} ${m.unidad}`};
}
const proveedoresDeInsumos=s=>s.proveedores.filter(p=>p.estado==='HABILITADO'&&p.tipo!=='Leche'&&s.materiales.some(m=>(m.proveedores||[]).includes(p.id)));
function incrementoDePrecio(s,x){
  const p=x.elige(proveedoresDeInsumos(s).filter(k=>(k.precioFactor||1)<1.4)),inc=x.elige([0.08,0.12,0.2]);
  p.precioFactor=Math.round((p.precioFactor||1)*(1+inc)*1000)/1000;
  const afectados=s.materiales.filter(m=>(m.proveedores||[]).includes(p.id));
  const cambios=afectados.map(m=>{const ev=evaluarProveedores(s,{material:m.id,cantidad:m.loteCompra||m.minimoCompra||1});const mejor=ev.reparto[0];return {m,mejor,sigue:mejor?.proveedor===p.id};});
  const cambian=cambios.filter(c=>!c.sigue&&c.mejor);
  avisarPlaneamiento(s,{titulo:`${nom(p)} sube sus precios ${Math.round(inc*100)} %`,detalle:`Afecta a ${afectados.map(m=>m.nombre.toLowerCase()).join(', ')}. ${cambian.length?`En ${cambian.map(c=>c.m.nombre.toLowerCase()).join(', ')} ya conviene otro proveedor.`:'Sigue siendo la mejor opción en todos los materiales.'} Finanzas recalcula el costo de los productos.`,regla:'ABA-13 Un cambio de precio se comunica a Planeamiento y a Finanzas.',datos:[['Proveedor',p.id,'Proveedores'],['Aumento',`${Math.round(inc*100)} %`,'Simulación']]});
  return {titulo:`${nom(p)} sube sus precios ${Math.round(inc*100)} %`,detalle:cambian.length?`Las próximas compras de ${cambian.map(c=>c.m.nombre.toLowerCase()).join(', ')} van a ${nom(s.proveedores.find(k=>k.id===cambian[0].mejor.proveedor))}.`:'Las próximas compras siguen con él al nuevo precio.',ref:null,incidente:true,severidad:inc>=0.2?'alta':'media',magnitud:`+${Math.round(inc*100)} %`};
}
function proveedorIndisponible(s,x){
  const p=x.elige(proveedoresDeInsumos(s).filter(k=>disponibleProv(s,k))),dias=x.entre(2,5),hasta=sumarDias(s.hoy,dias);
  p.indisponibleHasta=hasta;
  const resp=[];
  for(const c of s.compras.filter(k=>k.proveedor===p.id&&k.estado==='ENVIADA'&&!k.aceptada&&k.eta<=hasta)){
    const m=s.materiales.find(k=>k.id===c.material),ev=evaluarProveedores(s,{material:c.material,cantidad:c.cantidad,limite:c.eta<=s.hoy?null:sumarDias(c.eta,1),urgencia:'ALTA'});
    if(ev.reparto.length&&ev.cubierto){
      c.estado='ANULADA';c.motivoAnulacion=`${nom(p)} no disponible hasta el ${fd(s,hasta)}`;
      const n=proponerCompra(s,{material:c.material,cantidad:c.cantidad,limite:null,urgencia:'ALTA',complemento:true},{actor:ACTOR});
      resp.push(`${c.id} pasa a ${n.proveedorNombre.replace(/ \(ficticio[^)]*\)/,'')} (${n.id})`);
    }else{
      c.eta=sumarDias(hasta,c.plazoDias??m.plazoDias);resp.push(`${c.id} sin alternativa: llega el ${fd(s,c.eta)}`);
    }
  }
  avisarPlaneamiento(s,{titulo:`${nom(p)} no está disponible hasta el ${fd(s,hasta)}`,detalle:resp.length?`Abastecimiento reorganiza: ${resp.join('; ')}.`:'No tiene órdenes abiertas; las compras nuevas buscan otro proveedor.',datos:[['Proveedor',p.id,'Proveedores'],['Días',dias,'Simulación']]});
  revisarCompromisos(s,`${nom(p)} no disponible`);
  return {titulo:`${nom(p)} no disponible por ${dias} días`,detalle:resp.length?resp.join('; ')+'.':'Sin órdenes abiertas con él: las compras nuevas eligen otro proveedor.',ref:{tipo:'proveedor',id:p.id},incidente:true,severidad:resp.some(r=>/sin alternativa/.test(r))?'alta':'media',magnitud:`${dias} días`};
}
const hayInsumos=cats=>s=>conStock(s,cats).length?null:'No hay insumos con existencias';
function bloqueoDeLote(s){
  const r=bloqueoDirecto(s);
  return {titulo:`Bloqueo de lote ${r.lote}: inspección extraordinaria`,detalle:`${r.mensaje} Máquinas con problema: ${r.maquinasConProblema}.`,ref:{tipo:'lote',id:r.lote},incidente:true,severidad:'alta',magnitud:`${s.lotes.find(l=>l.id===r.lote)?.cajas||0} cajas`};
}

// Los incidentes del almacén se abren desde el catálogo del WMS: cada uno se resuelve solo en diez pasos.
const hechoWMS=t=>({id:t.id,nombre:t.nombre,falta:s=>t.falta(s),fn:(s)=>{
  const r=abrirIncidente(s,t.id);
  if(!r.ok)throw new Error(r.mensaje);
  return {titulo:r.titulo,detalle:`${t.nombre}: se resuelve solo en 10 pasos (cierra a las ${horaAbs(s,r.fin)}).`,ref:{tipo:'incidente',id:r.id},incidente:true,severidad:t.gravedad==='alta'?'alta':t.gravedad==='media'?'media':'baja',magnitud:'10 pasos'};
}});
const HECHOS={
  A1:[{id:'pedido',nombre:'Solicitud de cotización de un cliente',falta:()=>null,fn:pedidoNuevo},{id:'reclamo',nombre:'Reclamo de un cliente',falta:s=>abiertoReal(s)?null:'No hay un pedido abierto',fn:reclamo}],
  A2:[{id:'linea',nombre:'Variación de capacidad: la línea pierde horas (con causa)',falta:s=>proximas(s).length?null:'No hay órdenes de producción en los próximos 4 días',fn:ajusteDeLinea},...SIMULACIONES_APS],
  A3:[{id:'entrega',nombre:'Entrega parcial o con rechazo',falta:s=>llegan(s).length?null:'Ninguna compra debe llegar hoy',fn:entregaDeProveedor},{id:'retraso',nombre:'Un proveedor atrasa su entrega',falta:s=>enCamino(s).length?null:'No hay compras en camino',fn:retrasoProveedor},
    {soloElegido:true,id:'ganadero',nombre:'Ganadero con suministro insuficiente',falta:s=>recojosFuturos(s).size?null:FALTA_RECOJOS,fn:ganaderoInsuficiente},
    {soloElegido:true,id:'falta_leche',nombre:'Falta de leche cruda en un centro de acopio',falta:s=>recojosFuturos(s).size?null:FALTA_RECOJOS,fn:faltaDeLeche},
    {soloElegido:true,id:'faltante_envases',nombre:'Faltante de envases, latas o plásticos',falta:hayInsumos(['Envase','Lata','Plástico','Tapa y sello']),fn:faltanteDeEnvases},
    {soloElegido:true,id:'no_conforme',nombre:'Material no conforme',falta:hayInsumos(),fn:materialNoConforme},
    {soloElegido:true,id:'incremento_precio',nombre:'Incremento de precio de un proveedor',falta:s=>proveedoresDeInsumos(s).some(k=>(k.precioFactor||1)<1.4)?null:'Todos los proveedores ya subieron su precio al máximo',fn:incrementoDePrecio},
    {soloElegido:true,id:'proveedor_indisponible',nombre:'Proveedor externo indisponible',falta:s=>proveedoresDeInsumos(s).some(k=>disponibleProv(s,k))?null:'Todos los proveedores ya están indisponibles',fn:proveedorIndisponible},
    {soloElegido:true,id:'rec_averia',nombre:'Avería de un vehículo recolector',falta:hayVeh({tipo:'RECOLECTOR'}),fn:averiaRecolector},
    {soloElegido:true,id:'cis_indisponible',nombre:'Cisterna indisponible (avería)',falta:hayVeh({tipo:'CISTERNA'}),fn:averiaCisterna}],
  A4:CATALOGO.filter(t=>!['MAQ_FALLA'].includes(t.id)).map(hechoWMS),
  A5:[{id:'ruta',nombre:'Tráfico, vía bloqueada, accidente o avería en ruta',falta:s=>viajando(s).length?null:'No hay camiones en ruta',fn:incidenteEnRuta},{id:'chofer',nombre:'El chofer no se presenta',falta:s=>conGuia(s).length?null:'No hay entregas con guía por salir',fn:choferAusente},
    {soloElegido:true,id:'veh_averia',nombre:'Avería de un camión (taller propio)',falta:hayVeh({tipo:'CAMION'}),fn:averiaCamion},
    {soloElegido:true,id:'veh_frio',nombre:'Falla frigorífica de un camión',falta:hayVeh({tipo:'CAMION',frio:true}),fn:averiaFrio},
    {soloElegido:true,id:'veh_cond_adv',nombre:'Componente de un camión en advertencia',falta:hayVeh({tipo:'CAMION'}),fn:condicionVeh({tipo:'CAMION'},'ADVERTENCIA')},
    {soloElegido:true,id:'veh_cond_crit',nombre:'Componente de un camión en nivel crítico',falta:hayVeh({tipo:'CAMION'}),fn:condicionVeh({tipo:'CAMION'},'CRITICO')}],
  A6:[{id:'deposito',nombre:'Depósito sin identificar',falta:()=>null,fn:depositoSinIdentificar},{id:'factura',nombre:'Factura de proveedor con diferencia',falta:s=>sinFactura(s).length?null:'No hay recepciones sin factura de proveedor',fn:facturaDeProveedorDistinta},
    {soloElegido:true,id:'moroso',nombre:'Cliente moroso (se atrasa en sus pagos)',falta:s=>abiertasCliente(s).length?null:'No hay facturas abiertas de clientes',fn:clienteMoroso},
    {soloElegido:true,id:'liquidez',nombre:'Crisis de liquidez (cobros diferidos)',falta:s=>abiertasCliente(s).length?null:'No hay facturas abiertas de clientes',fn:crisisDeLiquidez},
    {soloElegido:true,id:'abono_incompleto',nombre:'Abono incompleto de un cliente',falta:s=>abiertasCliente(s).some(f=>f.saldo>200)?null:'No hay facturas abiertas con saldo suficiente',fn:abonoIncompleto},
    {soloElegido:true,id:'transferencia_rechazada',nombre:'Transferencia rechazada por el banco',falta:s=>cobrosRecientes(s).length?null:'No hay cobros de los últimos 5 días para revertir',fn:transferenciaRechazada},
    {soloElegido:true,id:'incremento_costos',nombre:'Incremento de costos de materiales (proveedor sube precios)',falta:s=>proveedoresDeInsumos(s).some(k=>(k.precioFactor||1)<1.4)?null:'Todos los proveedores ya subieron su precio al máximo',fn:incrementoDePrecio},
    {soloElegido:true,id:'obligaciones',nombre:'Obligaciones simultáneas (liquidez ajustada)',falta:s=>s.fin?null:'Finanzas completa se activa con la actividad automática',fn:obligacionesSimultaneas},
    {soloElegido:true,id:'restriccion',nombre:'Restricción crediticia a un cliente',falta:s=>s.fin&&s.clientes.some(c=>c.linea>0&&!(s.fin.restricciones||[]).some(r=>r.cliente===c.id&&!r.levantada))?null:'No hay un cliente con línea de crédito sin restricción',fn:restriccionCrediticia},
    {soloElegido:true,id:'devolucion',nombre:'Devolución de un cliente (nota de crédito)',falta:s=>s.fin&&abiertasCliente(s).some(f=>f.caso&&f.saldo>500)?null:'No hay facturas de venta abiertas con saldo suficiente',fn:devolucionDeCliente}],
  PM:[{id:'falla',nombre:'Falla de una máquina (gravedad al azar: 50/35/14/1 %)',falta:s=>maquinasDeLinea(s).length?null:'Todas las máquinas ya tienen una falla abierta',fn:fallaDeEquipo},
    ...[['LEVE','leve','leve'],['MODERADA','moderada','moderada'],['GRAVE','grave','grave'],['CRITICA','critica','crítica']].map(([g,id,n])=>({soloElegido:true,id:`falla_${id}`,nombre:`Falla ${n} de una máquina`,falta:s=>maquinasDeLinea(s).length?null:'Todas las máquinas ya tienen una falla abierta',fn:fallaConGravedad(g)})),
    {soloElegido:true,id:'sensor_adv',nombre:'Anomalía de sensor: advertencia',falta:s=>sinAnomalia(s).length?null:'Todas las máquinas ya tienen una anomalía o una intervención',fn:anomaliaDeSensor('ADVERTENCIA')},
    {soloElegido:true,id:'sensor_crit',nombre:'Anomalía de sensor: nivel crítico',falta:s=>sinAnomalia(s).length?null:'Todas las máquinas ya tienen una anomalía o una intervención',fn:anomaliaDeSensor('CRITICO')},
    {soloElegido:true,id:'servicio',nombre:'Falla de servicios compartidos (vapor o refrigeración)',falta:s=>serviciosSanos(s).length?null:'Los servicios compartidos ya tienen una falla o una intervención',fn:fallaDeServicio},
    {soloElegido:true,id:'repetitiva',nombre:'Falla repetitiva del mismo componente',falta:s=>candidatasRepetitiva(s).length?null:'Ninguna máquina tiene una falla previa reciente que repetir (200 h)',fn:fallaRepetitiva},
    {soloElegido:true,id:'obsolescencia',nombre:'Obsolescencia: ausencia de repuestos indispensables',falta:s=>sinFalla(s).some(k=>!k.obsoleto&&!esServicio(k))?null:'No hay máquinas disponibles para marcar',fn:sinRepuestos},
    {soloElegido:true,id:'insegura',nombre:'Condición irreparable o insegura (bloqueo inmediato)',falta:s=>sinFalla(s).some(k=>!esServicio(k))?null:'No hay máquinas disponibles para bloquear',fn:condicionInsegura}],
  QM:[{id:'lote',nombre:'Bloqueo de un lote en cuarentena',falta:s=>lotesElegiblesParaBloqueo(s).length?null:'No hay lotes en cuarentena',fn:bloqueoDeLote}]
};
export const SIMULABLES=Object.keys(HECHOS);
// Menú de Simular: cada hecho con lo que le falta, si le falta algo.
export const menuSimular=s=>Object.fromEntries(SIMULABLES.map(a=>[a,HECHOS[a].map(h=>({id:h.id,nombre:h.nombre,falta:h.falta(s),soloElegido:!!h.soloElegido}))]));

// Estado vivo de lo simulado: sigue al objeto afectado, no es una etiqueta fija.
export function estadoCorrida(s,c){
  const r=c.ref;if(!r)return 'RESUELTO';
  if(r.tipo==='ot')return s.ordenesTrabajo.find(o=>o.id===r.id)?.estado==='CERRADA'?'RESUELTO':'ABIERTO';
  if(r.tipo==='aprobacion')return s.aprobaciones.find(a=>a.id===r.id)?.estado==='PENDIENTE'?'ABIERTO':'RESUELTO';
  if(r.tipo==='otv')return ['CERRADA','CANCELADA'].includes(otDe(s,r.id)?.estado)?'RESUELTO':'ABIERTO';
  if(r.tipo==='condicion_veh')return otAbierta(s,r.id)?'ABIERTO':'RESUELTO';
  if(r.tipo==='reduccion'){const x=(acopio(s).reducciones||[]).find(k=>k.id===r.id);return x&&x.hasta>=s.hoy?'ABIERTO':'RESUELTO';}
  if(r.tipo==='lote_insumo'){const l=s.materiales.find(k=>k.id===r.material)?.lotes?.find(k=>k.id===r.id);return l?.estado==='EN_EVALUACION'?'ABIERTO':'RESUELTO';}
  if(r.tipo==='proveedor'){const p=s.proveedores.find(k=>k.id===r.id);return p?.indisponibleHasta&&p.indisponibleHasta>=s.hoy?'ABIERTO':'RESUELTO';}
  if(r.tipo==='anomalia')return mant(s).anom[r.id]?'ABIERTO':'RESUELTO';
  if(r.tipo==='reemplazo')return ['COMPLETADO','CONSERVAR','NO_FACTIBLE_CERRADO'].includes(mant(s).reemplazos.find(k=>k.id===r.id)?.estado)?'RESUELTO':'ABIERTO';
  if(r.tipo==='compra'){const o=s.compras.find(k=>k.id===r.id);return !o||['RECIBIDA','ANULADA'].includes(o.estado)&&(!o.factura||o.factura.estado!=='BLOQUEADA')?'RESUELTO':'ABIERTO';}
  if(r.tipo==='incidente')return wes(s).incidencias.find(i=>i.id===r.id)?.estado==='CERRADO'?'RESUELTO':'ABIERTO';
  if(r.tipo==='lote')return s.lotes.find(l=>l.id===r.id)?.estado==='RETENIDO'?'ABIERTO':'RESUELTO';
  if(r.tipo==='cliente'){const m=(s.actividad?.morosidad||[]).find(k=>k.cliente===r.id&&k.hasta>=s.hoy);const deb=s.cxc.some(f=>f.cliente===r.id&&f.saldo>0.004&&!f.anticipo&&f.vence<s.hoy);return m||deb?'ABIERTO':'RESUELTO';}
  if(r.tipo==='liquidez')return (s.actividad?.morosidad||[]).some(k=>k.cliente==='*'&&k.hasta>=s.hoy)?'ABIERTO':'RESUELTO';
  if(r.tipo==='factura')return (s.cxc.find(f=>f.id===r.id)?.saldo||0)>0.004?'ABIERTO':'RESUELTO';
  if(r.tipo==='obligaciones')return (s.fin?.extras||[]).filter(o=>r.ids.includes(o.id)).every(o=>o.estado==='PAGADA')?'RESUELTO':'ABIERTO';
  if(r.tipo==='restriccion')return (s.fin?.restricciones||[]).find(k=>k.id===r.id)?.levantada?'RESUELTO':'ABIERTO';
  if(r.tipo==='caso')return ['CERRADO','ANULADO'].includes(s.casos.find(k=>k.id===r.id)?.estado)?'RESUELTO':'ABIERTO';
  return 'RESUELTO';
}

export function simular(s,{agente,semilla,tipo},{actor}){
  exigir(SIMULABLES.includes(agente),'Ese agente no tiene hechos simulables.');
  const lista=HECHOS[agente],elegido=tipo&&tipo!=='ALEATORIA'?lista.find(h=>h.id===tipo):null;
  exigir(!tipo||tipo==='ALEATORIA'||elegido,'Ese tipo de hecho no existe.');
  const falta=elegido?elegido.falta(s):null;
  exigir(!falta,`No se puede simular «${elegido?.nombre.toLowerCase()}»: ${falta?.toLowerCase()}.`,{regla:'La simulación solo genera hechos posibles con el estado actual'});
  s.sim||(s.sim={n:0,corridas:[]});
  s.sim.n+=1;
  const base=semilla===undefined||semilla===''||semilla===null?semillaBase(s,s.sim.n):Number(semilla)>>>0;
  const x=azar(mulberry(base));
  const id=`SIM-${String(s.sim.n).padStart(3,'0')}`,nombre=AGENTES.find(a=>a.id===agente)?.nombre,n0=s.eventos.length;
  const posibles=elegido?[elegido]:lista.filter(h=>!h.soloElegido&&!h.falta(s));
  if(!posibles.length){
    const motivo=lista.filter(h=>!h.soloElegido).map(h=>h.falta(s)).filter(Boolean).join('; ');
    registrar(s,{agente:'A0',nivel:'consulta',actor:ACTOR,titulo:`Simulación de ${nombre} sin efecto`,detalle:motivo,regla:'La simulación solo genera hechos posibles con el estado actual.'});
    s.eventos.at(-1).sim=id;
    return {id,aplicado:false,mensaje:motivo};
  }
  const hecho=x.elige(posibles),r=hecho.fn(s,x);
  const corrida={id,fecha:s.hoy,agente,semilla:base,tipo:hecho.id,titulo:r.titulo,detalle:r.detalle,ref:r.ref,incidente:r.incidente,severidad:r.severidad,magnitud:r.magnitud};
  s.sim.corridas.push(corrida);
  for(const e of s.eventos.slice(n0))e.sim=id;
  registrar(s,{agente:'A0',nivel:'consulta',actor:actor||ACTOR,titulo:`${id}: ${r.titulo}`,detalle:`${r.detalle} Semilla ${base}: con la misma semilla y el mismo estado se repite.`,regla:'Los hechos simulados entran por las reglas normales del negocio.'});
  s.eventos.at(-1).sim=id;
  return {id,aplicado:true,titulo:r.titulo,semilla:base};
}
