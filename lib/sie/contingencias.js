// Incidentes externos (tráfico, vía bloqueada, accidente, avería, chofer ausente) resueltos por los agentes entre sí.
// A1 (Comercial) pide datos a A5 (Transporte): ruta alterna y hora de llegada, flota y choferes libres; si no hay, se contrata un tercero con tarifa.
// Al cliente se le avisa cuando la entrega se atrasa: él acepta o el agente le propone otra alternativa, hasta que acepte.
import {sumarDias,siguienteHabil,suma,fd,registrar,siguienteId,exigir,esFecha,esHabil,producto,cliente,textoLineas,ventanaLegal,horarioEntrega} from './base.js';
import {contratar} from './terceros.js';
import {cargaDe} from './logistica.js';
import {evaluarEntrega} from './tms_plan.js';
import {viajeDeEntrega,ganchos,quitarEntrega,actualizarVentana,replanificar} from './tms_viaje.js';
import {hhmm as hhmmTms} from './tms_flota.js';
import {anularSaldo} from './cambios.js';
import {devolverPicking,causaWMS} from './wms.js';
import {ahoraSim} from './reloj.js';

const hhmm=min=>`${String(Math.floor(min/60)%24).padStart(2,'0')}:${String(Math.round(min)%60).padStart(2,'0')}`;
const minutos=t=>{const m=/^(\d{1,2}):(\d{2})$/.exec(String(t||''));return m?Number(m[1])*60+Number(m[2]):0;};
export const PRIMERA_HORA={desde:'06:00',hasta:'08:00'};
// Ventana vigente de una entrega, siempre dentro del horario de entregas de su fecha.
export const ventanaDe=(s,c,e)=>{const v=e?.ventana||c?.ventana||cliente(s,c.cliente).ventana;return e?.fecha?(ventanaLegal(e.fecha,v)||v):v;};
const enVentana=(v,hora)=>hora>=v.desde&&hora<=v.hasta;
const MOVILES=['PENDIENTE','PREPARADA','GUIA','EN_RUTA'];

// ---- A5 responde a A1: qué camión hay para la carga en una fecha (propio libre o temporal con tarifa) y a qué hora terminaría.
export function transporteDisponible(s,c,e,fecha,{ventana=null}={}){
  const r=evaluarEntrega(s,{lineas:e.lineas,cliente:c.cliente,fecha,ventana:ventana||ventanaDe(s,c,e)});
  if(!r.factible)return {origen:'NO_DISPONIBLE',motivos:r.rechazos.slice(0,3)};
  const o=r.opcion;
  return o.temporales?{origen:'EXTERNO',nombre:`${o.tipo}${/externo/i.test(o.tipo)?'':' (temporal)'}`,vehiculo:o.vehiculo,costoExterno:o.externo,termina:o.llegadas[0].fin}
    :{origen:'PROPIO',vehiculo:o.vehiculo,nombre:o.tipo,conductor:o.conductor,termina:o.llegadas[0].fin};
}

const siguienteDia=(f)=>siguienteHabil(sumarDias(f,1));
const descripcionCamion=t=>t.origen==='PROPIO'?`con ${t.nombre}`:'con un camión externo que contrata la planta';

function construirOpcion(s,c,e,fecha,{primeraHora=false}={}){
  const v=primeraHora?PRIMERA_HORA:ventanaDe(s,c,e),t=transporteDisponible(s,c,e,fecha,{ventana:v});
  return {id:`D${fecha}${primeraHora?'-PH':''}`,tipo:'REPROGRAMAR',fecha,ventana:primeraHora?PRIMERA_HORA:null,transporte:t,
    titulo:primeraHora?`Entregarlo ${fd(s,fecha)} a primera hora (${v.desde}–${v.hasta})`:`Entregarlo ${fd(s,fecha)} en tu horario habitual`,
    detalle:`Se prepara de nuevo y sale ${descripcionCamion(t)}.`};
}
function opcionAnular(s,c,e){
  return {id:'ANULAR',tipo:'ANULAR',titulo:`Cancelar esta entrega (${textoLineas(s,e.lineas)})`,detalle:'No se cobra; las cajas quedan libres.'};
}

// Escalera de alternativas: la primera es la menos invasiva. Si el cliente las rechaza todas, se siguen generando fechas posteriores.
function escalera(s,c,e,{espera=null}){
  const l=[];
  if(espera)l.push({id:'ESPERAR',tipo:'ESPERAR',eta:espera.eta,retrasoMin:espera.retrasoMin,titulo:`Esperar: tu entrega queda completa a las ${espera.eta}`,detalle:espera.detalle});
  const man=siguienteDia(s.hoy);
  const viables=[construirOpcion(s,c,e,man,{primeraHora:true}),construirOpcion(s,c,e,siguienteDia(man)),construirOpcion(s,c,e,siguienteDia(siguienteDia(man)))].filter(o=>o.transporte.origen!=='NO_DISPONIBLE');
  l.push(...viables,opcionAnular(s,c,e));
  return l;
}
function extender(s,c,e,inc){
  const fechas=inc.opciones.filter(o=>o.fecha).map(o=>o.fecha).sort();
  let f=siguienteDia(fechas.at(-1)||s.hoy),o=null;
  for(let k=0;k<10&&!o;k++,f=siguienteDia(f)){const x=construirOpcion(s,c,e,f);if(x.transporte.origen!=='NO_DISPONIBLE')o=x;}
  inc.opciones.splice(Math.max(0,inc.opciones.length-0),0,...(o?[o]:[]));
}

export const incidenteAbierto=(c,n)=>c.incidentes?.find(x=>x.entrega===n&&x.estado==='POR_CLIENTE');

// A1 abre la propuesta al cliente: lo que pasó, cuánto se atrasa y la primera alternativa.
export function abrirPropuesta(s,c,e,{tipo,causa,detalle,espera=null}){
  if(incidenteAbierto(c,e.n))return incidenteAbierto(c,e.n);
  const inc={id:siguienteId(s,'INC'),entrega:e.n,tipo,causa,detalle,creado:s.hoy,estado:'POR_CLIENTE',indice:0,rechazadas:[],opciones:escalera(s,c,e,{espera})};
  (c.incidentes||(c.incidentes=[])).push(inc);
  registrar(s,{caso:c.id,agente:'A1',para:'Cliente',nivel:'propone',titulo:`Avisa al cliente el atraso de la entrega ${e.n} y le propone una salida`,detalle:`${causa}. ${inc.opciones[0].titulo}.`,
    regla:'COM-07 Si un incidente externo atrasa la entrega, se avisa al cliente con el tiempo extra; él acepta o se le propone otra alternativa hasta que acepte.',
    datos:inc.opciones.slice(0,3).map((o,i)=>[`Alternativa ${i+1}`,o.titulo,'A1 con datos de TMS'])});
  return inc;
}
export const opcionActual=inc=>inc.opciones[inc.indice];

// ---- Incidente en ruta: el TMS ya recalculó la ruta; si el nuevo horario no cabe en la ventana, A1 consulta y propone.
export function evaluarLlegada(s,c,e,{tipo,causa,ahora=ahoraSim(s)}){
  const t=viajeDeEntrega(s,c,e),v=ventanaDe(s,c,e);
  const k=t?t.paradas.findIndex(q=>q.id===`${c.id}:${e.n}`):-1,pl=k>=0?t.plan.paradas[k]:null;
  if(!pl||pl.dentro){
    registrar(s,{caso:c.id,agente:'A1',nivel:'ejecuta',titulo:`Entrega ${e.n}: el desvío no cambia lo prometido`,detalle:`${causa}. ${pl?`Queda completa a las ${hhmmTms(pl.fin)}, dentro de la ventana ${v.desde}–${v.hasta}.`:'Se mantiene la hora prevista.'}`,regla:'COM-07 Solo se avisa al cliente cuando el atraso lo afecta.'});
    return null;
  }
  const fin=hhmmTms(pl.fin),retraso=Math.round(pl.tarde);
  registrar(s,{caso:c.id,agente:'A1',para:'A5',nivel:'consulta',titulo:`Pregunta al TMS por la ruta alterna y la nueva hora de entrega ${e.n}`,detalle:causa,regla:'COM-07 Comercial no tiene datos de transporte: los pide a Transporte.'});
  return abrirPropuesta(s,c,e,{tipo,causa,detalle:`La entrega quedaría completa a las ${fin} (ventana ${v.desde}–${v.hasta}).`,
    espera:{eta:fin,retrasoMin:retraso,detalle:`Son ${retraso} min después de tu horario (${v.desde}–${v.hasta}). El camión ya tomó la ruta más rápida disponible.`}});
}
ganchos.avisoCliente=(s,c,e,{tipo,causa,ahora})=>evaluarLlegada(s,c,e,{tipo,causa,ahora});
ganchos.reprogramar=(s,c,e,{tipo,causa})=>abrirPropuesta(s,c,e,{tipo,causa,detalle:'La entrega no se pudo completar hoy.'});

// ---- Avería del vehículo o chofer ausente: los resuelve el motor de incidencias del TMS (relevo, transbordo, reasignación).
export function inmovilizarVehiculo(s,c,e,{tipo}){return ganchos.incidenciaEntrega?.(s,c,e,{tipo:'AVERIA'});}
export function reemplazarChofer(s,c,e){
  const r=ganchos.incidenciaEntrega?.(s,c,e,{tipo:'CONDUCTOR_NO'});
  return {origen:r?.decision&&/CHO-EXT/.test(r.decision)?'EXTERNO':'PROPIO'};
}

// ---- Devolver la carga al almacén (cuando la entrega ya salió o tiene guía) para reprogramarla.
function devolverCarga(s,c,e,motivo){
  if(e.guia){
    quitarEntrega(s,c,e,motivo);
    if(e.estado==='EN_RUTA')for(const x of e.guia.lineas){
      const l=s.lotes.find(y=>y.id===x.lote);
      if(l){l.cajas+=x.cajas;causaWMS(s,l.id,{tipo:'DEVOLUCION',ref:e.guia.id,motivo:`Devolución por reprogramación de la entrega ${e.n}: ${motivo}`});}
    }
    for(const r of s.reservas.filter(r=>r.caso===c.id&&r.entrega===e.n&&r.estado==='CONSUMIDA'))r.estado='ACTIVA';
  }
  devolverPicking(s,`${c.id}:${e.n}`);
  e.estado='PENDIENTE';delete e.preparacion;delete e.guia;delete e.piso;delete e.viaje;delete e.despacho;e.bloqueada=null;
}

function nuevaPromesa(s,c,motivo){
  const partes=c.entregas.filter(x=>x.estado!=='ANULADA').map(x=>({fecha:x.fecha,cajas:suma(x.lineas,l=>l.cajas)})).filter(p=>p.cajas>0);
  c.promesas.push({version:c.promesas.length+1,tipo:'REPROGRAMADA',partes,motivo});
}

export function aplicarOpcion(s,c,inc,o,{actor}){
  const e=c.entregas.find(x=>x.n===inc.entrega);
  exigir(e&&MOVILES.includes(e.estado),'La entrega ya no se puede cambiar.');
  if(o.tipo==='ESPERAR'){
    e.ventana={desde:ventanaDe(s,c,e).desde,hasta:hhmm(minutos(o.eta)+30)};e.aceptoEspera=o.eta;
    registrar(s,{caso:c.id,agente:'A1',nivel:'autoriza',actor,titulo:`El cliente aceptó esperar: entrega ${e.n} a las ${o.eta}`,detalle:`${inc.causa}.`,regla:'COM-07 El cliente siempre confirma el atraso.'});
  }else if(o.tipo==='REPROGRAMAR'){
    devolverCarga(s,c,e,inc.causa);
    e.fecha=o.fecha;e.ventana=o.ventana||null;e.reprogramadaPor=inc.id;
    if(o.transporte?.origen==='EXTERNO')e.camionExterno={tarifa:o.transporte.tarifa,cantidad:o.transporte.cantidad};
    nuevaPromesa(s,c,inc.causa);
    registrar(s,{caso:c.id,agente:'A1',nivel:'autoriza',actor,titulo:`El cliente aceptó: entrega ${e.n} el ${fd(s,o.fecha)}${o.ventana?` a primera hora (${o.ventana.desde}–${o.ventana.hasta})`:''}`,
      detalle:`La carga vuelve al almacén y se prepara de nuevo ${descripcionCamion(o.transporte)}. ${inc.causa}.`,regla:'COM-07 El cliente siempre confirma el atraso.'});
  }else if(o.tipo==='ANULAR'){
    devolverCarga(s,c,e,inc.causa);
    for(const r of s.reservas.filter(r=>r.caso===c.id&&r.entrega===e.n&&r.estado==='ACTIVA'))r.estado='LIBERADA';
    anularSaldo(s,c,e.n,e.lineas.map(l=>({producto:l.producto,cajas:l.cajas})),{motivo:`El cliente prefirió cancelar la entrega: ${inc.causa}`,actor});
  }
  inc.estado='ACEPTADA';inc.aceptada=o.id;inc.fechaRespuesta=s.hoy;
}

// Respuesta del cliente: acepta la alternativa vigente, o la rechaza y el agente le presenta la siguiente.
export function responderPropuesta(s,c,{incidente:id,acepta},{actor}){
  const inc=c.incidentes?.find(x=>x.id===id);
  exigir(inc&&inc.estado==='POR_CLIENTE','No hay una propuesta esperando tu respuesta.');
  const o=opcionActual(inc);
  if(acepta){aplicarOpcion(s,c,inc,o,{actor});return null;}
  inc.rechazadas.push(o.id);inc.indice++;
  if(inc.indice>=inc.opciones.length){const e=c.entregas.find(x=>x.n===inc.entrega);extender(s,c,e,inc);}
  const sig=opcionActual(inc);
  registrar(s,{caso:c.id,agente:'A1',para:'Cliente',nivel:'propone',actor,titulo:`El cliente no aceptó «${o.titulo}»: le propone otra alternativa`,detalle:sig.titulo,regla:'COM-07 Siempre se ofrece otra alternativa hasta que el cliente acepte.'});
  return sig;
}

// El cliente pide una fecha propia por el chat: se verifica con el TMS y pasa a ser la alternativa vigente.
export function proponerFechaCliente(s,c,id,{fecha,primeraHora=false}){
  const inc=c.incidentes?.find(x=>x.id===id);exigir(inc&&inc.estado==='POR_CLIENTE','No hay una propuesta esperando tu respuesta.');
  exigir(esFecha(fecha)&&fecha>s.hoy&&esHabil(fecha),'Esa fecha no es válida: se entrega de lunes a sábado, no feriados.');
  const e=c.entregas.find(x=>x.n===inc.entrega),o=construirOpcion(s,c,e,fecha,{primeraHora});
  inc.opciones.splice(inc.indice+1,0,o);inc.indice++;
  registrar(s,{caso:c.id,agente:'A1',para:'A5',nivel:'consulta',titulo:`Consulta a Transporte si puede entregar el ${fd(s,fecha)}`,detalle:o.detalle,regla:'COM-07 Las fechas del cliente se validan con los datos de Transporte.'});
  return o;
}

// ---- Horario de recepción. El cliente lo cambia por el chat y siempre dice a qué se aplica: a todos sus pedidos, a este pedido o a una entrega.
export function cambiarVentana(s,c,{ambito,entrega=null,desde,hasta},{actor}){
  exigir(['SIEMPRE','PEDIDO','ENTREGA'].includes(ambito),'Indica si el horario vale para todos tus pedidos, para este pedido o para una entrega.');
  const ok=h=>/^([01]\d|2[0-3]):[0-5]\d$/.test(h||'');
  exigir(ok(desde)&&ok(hasta)&&desde<hasta,'El horario debe ir de una hora de inicio a una hora de fin.');
  exigir(desde>='08:00'&&hasta<='18:00','Entregamos de lunes a viernes de 08:00 a 18:00 y los sábados de 08:00 a 12:00.');
  // Si alguna entrega (o la fecha pedida) cae sábado, el horario debe terminar a más tardar a las 12:00.
  const fechasCaso=c.entregas?.length?c.entregas.filter(e=>['PENDIENTE','PREPARADA','GUIA'].includes(e.estado)).map(e=>e.fecha):(c.opciones?.find(o=>o.id===c.alternativaElegida)?.entregas||[]).map(e=>e.fecha).concat(c.fechaSolicitada?[c.fechaSolicitada]:[]);
  const fechasAplica=ambito==='ENTREGA'&&c.entregas?.length?c.entregas.filter(e=>e.n===Number(entrega)).map(e=>e.fecha):fechasCaso;
  const sabado=fechasAplica.find(f=>horarioEntrega(f)?.hasta==='12:00');
  exigir(!sabado||hasta<='12:00',`El ${fd(s,sabado)} es sábado: ese día entregamos de 08:00 a 12:00.`);
  exigir(minutos(hasta)-minutos(desde)>=60,'Necesitamos al menos una hora de recepción.');
  const v={desde,hasta},cl=cliente(s,c.cliente);
  const modificable=e=>['PENDIENTE','PREPARADA','GUIA'].includes(e.estado);
  let alcance;
  if(ambito==='SIEMPRE'){cl.ventana=v;alcance='todos tus pedidos';}
  else if(ambito==='PEDIDO'){
    c.ventana=v;c.ventanasEntrega={};
    for(const e of c.entregas||[])if(modificable(e)){const antes=e.ventana;e.ventana=null;const r=actualizarVentana(s,c,e,{c});if(!r.ok){e.ventana=antes;exigir(false,`Con ese horario no podemos entregar la entrega ${e.n}: ${r.motivo}`);}}
    alcance='este pedido';
  }else{
    const n=Number(entrega);
    if(c.entregas?.length){
      const e=c.entregas.find(x=>x.n===n);exigir(e,'No encuentro esa entrega.');
      exigir(modificable(e),'Esa entrega ya salió: no se puede cambiar su horario.');
      const antes=e.ventana;e.ventana=v;const r=actualizarVentana(s,c,e,{c});if(!r.ok){e.ventana=antes;exigir(false,`Con ese horario no podemos entregar: ${r.motivo}`);}
    }else exigir(n>=1&&n<=3,'Indica el número de la entrega.');
    (c.ventanasEntrega||(c.ventanasEntrega={}))[n]=v;alcance=`la entrega ${n}`;
  }
  (c.confirmado||(c.confirmado={})).ventana=true;
  registrar(s,{caso:c.id,agente:'A1',nivel:'autoriza',actor,titulo:`El cliente fijó su horario de recepción ${desde}–${hasta} para ${alcance}`,detalle:ambito==='SIEMPRE'?'Queda en la ficha del cliente para sus próximos pedidos.':'No cambia su horario habitual.',
    regla:'COM-08 El horario de recepción lo confirma el cliente: para todos sus pedidos, para este pedido o para una entrega.'});
  return {alcance,ventana:v};
}
