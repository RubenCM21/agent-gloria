// Simulación con semilla: cada agente puede recibir un hecho aleatorio pero reproducible (misma semilla y mismo estado, mismo hecho).
// El hecho entra por las mismas funciones que usa el negocio, así que las reglas, los controles y la bitácora lo tratan como cualquier otro.
import {registrar,pedirAprobacion,siguienteId,exigir,sumarDias,siguienteHabil,esHabil,soles,fd,dinero,AGENTES} from './base.js';
import {registrarParada} from './planta.js';
import {bloqueoDirecto,lotesElegiblesParaBloqueo} from './calidad.js';
import {CATALOGO,abrirIncidente} from './incidentes_wms.js';
import {wes} from './wes.js';
import {recibirCompra} from './compras.js';
import {conteo,incidenteRuta} from './logistica.js';
import {reemplazarChofer} from './contingencias.js';
import {abonoSinIdentificar,registrarFacturaProveedor} from './finanzas.js';
import {crearCaso} from './orquestador.js';
import {horaAbs} from './reloj.js';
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
function facturaDeProveedorDistinta(s,x){
  const o=x.elige(sinFactura(s));
  const cantidad=x.elige([o.aceptada,o.aceptada,o.aceptada+Math.ceil(o.aceptada*0.05)]),precio=dinero(o.precio*x.elige([1,1.03,1.08]));
  const f=registrarFacturaProveedor(s,o,{cantidad,precio},{actor:ACTOR});
  const bloqueada=f.estado==='BLOQUEADA';
  return {titulo:`Llega la factura ${f.id} de ${o.proveedorNombre.replace(/ \(ficticio\)/,'')}`,detalle:bloqueada?'No coincide con la orden y la recepción: queda bloqueada.':'Coincide con la orden y la recepción.',ref:{tipo:'compra',id:o.id},incidente:bloqueada,severidad:bloqueada?'media':'baja',magnitud:soles(f.total)};
}
function fallaDeEquipo(s,x){
  const a=x.elige(sanas(s));
  const horas=x.elige([2,3,4,6,8]),motivo=x.elige(['Vibración anormal en el motor','Fuga en el sello','Sensor de temperatura fuera de rango','Rodamiento recalentado']);
  const fecha=esHabil(s.hoy)?s.hoy:siguienteHabil(s.hoy);
  const ot=registrarParada(s,{activo:a.id,horas,fecha,motivo},{actor:ACTOR});
  return {titulo:`Falla en ${a.nombre.toLowerCase()}: ${horas} h`,detalle:motivo,ref:{tipo:'ot',id:ot.id},incidente:true,severidad:sev(horas>=6),magnitud:`${horas} h`};
}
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
  A3:[{id:'entrega',nombre:'Entrega parcial o con rechazo',falta:s=>llegan(s).length?null:'Ninguna compra debe llegar hoy',fn:entregaDeProveedor},{id:'retraso',nombre:'Un proveedor atrasa su entrega',falta:s=>enCamino(s).length?null:'No hay compras en camino',fn:retrasoProveedor}],
  A4:CATALOGO.filter(t=>!['MAQ_FALLA'].includes(t.id)).map(hechoWMS),
  A5:[{id:'ruta',nombre:'Tráfico, vía bloqueada, accidente o avería en ruta',falta:s=>viajando(s).length?null:'No hay camiones en ruta',fn:incidenteEnRuta},{id:'chofer',nombre:'El chofer no se presenta',falta:s=>conGuia(s).length?null:'No hay entregas con guía por salir',fn:choferAusente}],
  A6:[{id:'deposito',nombre:'Depósito sin identificar',falta:()=>null,fn:depositoSinIdentificar},{id:'factura',nombre:'Factura de proveedor con diferencia',falta:s=>sinFactura(s).length?null:'No hay recepciones sin factura de proveedor',fn:facturaDeProveedorDistinta}],
  PM:[{id:'falla',nombre:'Falla de una máquina',falta:s=>sanas(s).length?null:'Todas las máquinas ya tienen una falla abierta',fn:fallaDeEquipo}],
  QM:[{id:'lote',nombre:'Bloqueo de un lote en cuarentena',falta:s=>lotesElegiblesParaBloqueo(s).length?null:'No hay lotes en cuarentena',fn:bloqueoDeLote}]
};
export const SIMULABLES=Object.keys(HECHOS);
// Menú de Simular: cada hecho con lo que le falta, si le falta algo.
export const menuSimular=s=>Object.fromEntries(SIMULABLES.map(a=>[a,HECHOS[a].map(h=>({id:h.id,nombre:h.nombre,falta:h.falta(s)}))]));

// Estado vivo de lo simulado: sigue al objeto afectado, no es una etiqueta fija.
export function estadoCorrida(s,c){
  const r=c.ref;if(!r)return 'RESUELTO';
  if(r.tipo==='ot')return s.ordenesTrabajo.find(o=>o.id===r.id)?.estado==='CERRADA'?'RESUELTO':'ABIERTO';
  if(r.tipo==='aprobacion')return s.aprobaciones.find(a=>a.id===r.id)?.estado==='PENDIENTE'?'ABIERTO':'RESUELTO';
  if(r.tipo==='compra'){const o=s.compras.find(k=>k.id===r.id);return !o||['RECIBIDA','ANULADA'].includes(o.estado)&&(!o.factura||o.factura.estado!=='BLOQUEADA')?'RESUELTO':'ABIERTO';}
  if(r.tipo==='incidente')return wes(s).incidencias.find(i=>i.id===r.id)?.estado==='CERRADO'?'RESUELTO':'ABIERTO';
  if(r.tipo==='lote')return s.lotes.find(l=>l.id===r.id)?.estado==='RETENIDO'?'ABIERTO':'RESUELTO';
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
  const posibles=elegido?[elegido]:lista.filter(h=>!h.falta(s));
  if(!posibles.length){
    const motivo=lista.map(h=>h.falta(s)).filter(Boolean).join('; ');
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
