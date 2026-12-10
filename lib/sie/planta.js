// A2 Producción, PM Mantenimiento y activos, QM Calidad (y la recepción del lote en el WMS).
import {sincronizarWMS} from './wms.js';
import {sumarDias,siguienteHabil,suma,fd,producto,registrar,siguienteId,pedirAprobacion,exigir,numero,entero,texto,esFecha,cambiarEstadoLote,ubicacionLote,ROLES} from './base.js';
import {capacidad,fechasPlan,reservadoEnPlan,balanceMateriales,horasDeParada,ganchosPlan} from './planeamiento.js';
import {revisarCompromisos} from './cambios.js';
import {agendar,fuenteDeEventos,wes,alertar,libresZona} from './wes.js';
import {PALET} from './wms.js';
import {absDe,absDeFecha,INICIO_TURNO,fechaDeAbs,hhmm,duracionTexto,horaAbs} from './reloj.js';
import {CALIDAD_CFG,gravedadDe} from './calidad_cfg.js';
import {RUTAS,cuelloDeLinea,EXTERNOS,RECETAS} from './planta_cfg.js';
import {cronograma,cajasTerminadas,consumirHasta,personalDeLinea,personalDisponible,programarCIP,cipPendiente,mesEstado,fraccionEn} from './mes.js';
import {contratar} from './terceros.js';

export const AUTOMATICO='Agente de Planeamiento y producción';

export const materialesPara=(s,idProducto,cajas)=>producto(s,idProducto).bom.map(b=>{
  const m=s.materiales.find(x=>x.id===b.material),requerido=cajas*b.porCaja;
  return {id:m.id,nombre:m.nombre,unidad:m.unidad,porCaja:b.porCaja,requerido,stock:m.stock,falta:Math.max(0,requerido-m.stock)};
});

// ---------- Mantenimiento ----------
const ABIERTA=o=>o.estado==='PROGRAMADA';
export const otAbiertas=(s,idActivo)=>s.ordenesTrabajo.filter(o=>o.activo===idActivo&&ABIERTA(o));
export const lineasDeActivo=(s,id)=>{const a=typeof id==='string'?s.activos.find(x=>x.id===id):id;return a?(a.lineas||(a.linea?[a.linea]:[])):[];};
const usaLinea=(s,ot,linea)=>lineasDeActivo(s,ot.activo).includes(linea);

// Una línea no produce si una de sus máquinas sigue en reparación desde un día anterior a la orden.
export const otPendiente=(s,pl)=>s.ordenesTrabajo.find(o=>o.tipo==='CORRECTIVA'&&ABIERTA(o)&&usaLinea(s,o,pl.linea)&&o.fecha<pl.fecha);
export const motivoOT=(s,ot)=>`${ot.id} (correctiva) está abierta desde el ${fd(s,ot.fecha)}: la máquina no volvió a servicio y la línea no produce.`;

export function estadoActivo(s,a){
  const iv=a.intervencion;
  if(iv&&absDe(s)<iv.hasta){const f=iv.fases.find(x=>absDe(s)>=x.ini&&absDe(s)<x.fin)||iv.fases[0];
    const t={REVISION:'EN_REVISION',REPARACION:'EN_CORRECTIVO',LIMPIEZA_PRUEBAS:'EN_PRUEBAS',LIBERACION_SANITARIA:'EN_LIBERACION_SANITARIA'}[f.fase]||'EN_REVISION';
    return {estado:t,detalle:`${iv.causa} · hasta ${hhmm(iv.hasta)}`,ot:iv.ot};}
  const ots=otAbiertas(s,a.id);
  const corr=ots.find(o=>o.tipo==='CORRECTIVA'&&o.fecha<=s.hoy);
  if(corr)return {estado:'EN_CORRECTIVO',detalle:`${corr.id}: reparación desde el ${fd(s,corr.fecha)}`,ot:corr.id};
  const prev=ots.find(o=>o.tipo==='PREVENTIVA'&&o.fecha<=s.hoy);
  if(prev)return {estado:'EN_PREVENTIVO',detalle:`${prev.id}: ${prev.horas} h`,ot:prev.id};
  const ls=lineasDeActivo(s,a),opera=ls.length?s.plan.some(p=>!p.maquila&&ls.includes(p.linea)&&p.fecha===s.hoy&&p.estado!=='TERMINADO'&&p.estado!=='INTERRUMPIDA'):true;
  return {estado:opera?'OPERANDO':'DISPONIBLE',detalle:opera?(ls.length?'Con orden de producción hoy':'Opera de forma continua'):'Sin orden de producción hoy',ot:null};
}

export function indicadoresActivo(a){
  const mtbf=a.horasOperacion/Math.max(1,a.fallas),mttr=a.horasReparacion/Math.max(1,a.fallas);
  return {mtbf:Math.round(mtbf*10)/10,mttr:Math.round(mttr*10)/10,disponibilidad:Math.round(mtbf/(mtbf+mttr)*1000)/10,
    uso:Math.round(a.condicion.valor/a.condicion.limite*100)};
}

const restaurar=a=>{a.condicion.valor=Math.round(a.condicion.limite*0.55*10)/10;};

// ---------- Tiempo de las órdenes y de las máquinas (reloj global) ----------
export const lineaDeActivo=(s,id)=>lineasDeActivo(s,id)[0]||null;
// Una orden empieza a las 06:00 de su fecha y dura sus horas; si la línea no está disponible, empieza cuando lo esté.
export function ventanaOP(s,pl){
  if(pl.maquila){const ini=absDeFecha(s,pl.fecha,INICIO_TURNO);return {inicio:ini,fin:ini+(pl.maquila.movilizacionH+10)*60};}
  const c=cronograma(s,pl,{Q:pl.q??pl.qPlan??capacidad(s,pl).qPlan,paradaMin:pl.paradaMin??horasDeParada(s,pl)*60});return {inicio:c.inicio,fin:c.fin};}
// Cuántas cajas fabricará la orden: lo programado, sin pasar de la capacidad ni de lo que permiten los insumos.
export const qDeOrden=(s,pl,bal=null)=>{const c=capacidad(s,pl,bal);return Math.max(0,Math.floor(Math.min(c.qPlan,c.producible)));};
// Una línea no produce mientras una de sus máquinas está en revisión, reparación, pruebas o liberación sanitaria.
export function lineaBloqueada(s,linea,abs){
  let r=null;
  for(const a of s.activos.filter(x=>lineasDeActivo(s,x).includes(linea)))if(a.intervencion&&abs<a.intervencion.hasta&&(!r||a.intervencion.hasta>r.hasta))r={hasta:a.intervencion.hasta,activo:a};
  return r;
}
// Orden correctiva automática: Mantenimiento la abre con su duración estimada y se cierra sola cuando termina la reparación.
export function abrirCorrectiva(s,a,{horas,causa,desde=absDe(s),origen='CALIDAD'}){
  const fecha=fechaDeAbs(s,desde),aviso=siguienteId(s,'AVI');
  const ot={id:siguienteId(s,'OT'),activo:a.id,tipo:'CORRECTIVA',estado:'PROGRAMADA',fecha,horas,aviso,tecnico:'Técnico de turno',repuesto:'Según diagnóstico',origen:`Aviso ${aviso}: ${causa}`,iniAbs:desde,finAbs:desde+horas*60,auto:true,origenAuto:origen};
  s.ordenesTrabajo.push(ot);
  for(const l of lineasDeActivo(s,a))s.paradas.push({id:siguienteId(s,'PAR'),linea:l,activo:a.id,fecha,horas,tipo:'NO_PLANIFICADA',estado:'REAL',motivo:causa,ot:ot.id});
  a.fallas+=1;a.horasReparacion+=horas;
  agendar(s,ot.finAbs,'OT_FIN',{ot:ot.id});
  return ot;
}
export function cerrarCorrectiva(s,ot){cerrarOrden(s,ot,{actor:'Agente de Mantenimiento',auto:true});revisarCompromisos(s,`${ot.id} cerrada`);}

function crearPreventiva(s,a,fecha,motivo){
  const ot={id:siguienteId(s,'OT'),activo:a.id,tipo:'PREVENTIVA',estado:'PROGRAMADA',fecha,horas:a.horasPrev,tecnico:'Técnico de turno',repuesto:'Kit de mantenimiento',origen:motivo};
  s.ordenesTrabajo.push(ot);
  for(const l of lineasDeActivo(s,a))s.paradas.push({id:siguienteId(s,'PAR'),linea:l,activo:a.id,fecha,horas:a.horasPrev,tipo:'PREVENTIVA',estado:'PLANIFICADA',motivo,ot:ot.id});
  registrar(s,{agente:'PM',para:'A2',nivel:'ejecuta',actor:'Agente de Mantenimiento',titulo:`Programa el preventivo de ${a.nombre}: ${fd(s,fecha)}, ${a.horasPrev} h`,detalle:`${ot.id}. ${motivo}.`,
    regla:'MAN-01 Cada máquina tiene su intervalo de preventivo; se programa solo cuando se acerca.',
    datos:[['Intervalo',`${a.intervaloDias} días`,'PM'],['Último preventivo',fd(s,a.ultimoPreventivo),'PM'],['Condición',`${a.condicion.valor} de ${a.condicion.limite} ${a.condicion.unidad}`,'Sensor (sintético)'],['Efecto en la capacidad',lineasDeActivo(s,a).length?`−${a.horasPrev} h de ${lineasDeActivo(s,a).join(', ')} ese día`:'No toca una línea de producción','PP']]});
  return ot;
}

// MAN-01 y MAN-05: programa el preventivo que toca y ejecuta, el día que llega, los que ya vencen.
export function mantenimientoAutomatico(s){
  let cambio=false;
  for(const a of s.activos){
    if(otAbiertas(s,a.id).some(o=>o.tipo==='PREVENTIVA'))continue;
    const uso=Math.round(a.condicion.valor/a.condicion.limite*100);
    const toca=a.proximoPreventivo<=sumarDias(s.hoy,s.politicas.horizontePreventivoDias);
    if(!toca&&uso<90)continue;
    const base=toca?a.proximoPreventivo:sumarDias(s.hoy,1);
    const fecha=siguienteHabil(base>s.hoy?base:sumarDias(s.hoy,1));
    crearPreventiva(s,a,fecha,toca?'Plan preventivo por intervalo':`Condición al ${uso} % de su límite`);cambio=true;
  }
  if(cambio)revisarCompromisos(s,'Se programó un mantenimiento preventivo');
  for(const ot of s.ordenesTrabajo.filter(o=>o.tipo==='PREVENTIVA'&&ABIERTA(o)&&o.fecha<=s.hoy)){
    cerrarOrden(s,ot,{actor:'Agente de Mantenimiento',auto:true});cambio=true;
  }
  return cambio;
}

export function registrarParada(s,{activo,horas,fecha,motivo},{actor}){
  const a=s.activos.find(x=>x.id===activo);
  exigir(a,'Activo no encontrado.',{status:404});
  const dia=fecha||s.hoy;
  exigir(esFecha(dia)&&dia>=s.hoy,'La parada no puede ser anterior a hoy.');
  const h=numero(horas,'Horas de reparación',{min:0.5,max:24}),causa=texto(motivo||'Falla del equipo','Motivo',120);
  exigir(!otAbiertas(s,a.id).some(o=>o.tipo==='CORRECTIVA'),`${a.nombre} ya tiene una orden correctiva abierta.`,{regla:'Una falla a la vez por máquina'});
  const antes=lineasDeActivo(s,a).length?s.plan.filter(x=>lineasDeActivo(s,a).includes(x.linea)&&x.fecha===dia&&x.estado==='PROGRAMADO').map(x=>({id:x.id,cap:capacidad(s,x)})):[];
  const aviso=siguienteId(s,'AVI'),ot={id:siguienteId(s,'OT'),activo:a.id,tipo:'CORRECTIVA',estado:'PROGRAMADA',fecha:dia,horas:h,aviso,tecnico:'Técnico de turno',repuesto:'Por confirmar',origen:`Aviso ${aviso}: ${causa}`};
  s.ordenesTrabajo.push(ot);
  for(const l of lineasDeActivo(s,a))s.paradas.push({id:siguienteId(s,'PAR'),linea:l,activo:a.id,fecha:dia,horas:h,tipo:'NO_PLANIFICADA',estado:'REAL',motivo:causa,ot:ot.id});
  a.fallas+=1;a.horasReparacion+=h;
  const inicioFalla=dia===s.hoy?absDe(s):absDeFecha(s,dia,INICIO_TURNO);
  ot.iniAbs=inicioFalla;ot.finAbs=inicioFalla+h*60;ot.auto=true;
  agendar(s,inicioFalla,'FALLA_MAQUINA',{activo:a.id,horas:h,ot:ot.id,causa});
  agendar(s,ot.finAbs,'OT_FIN',{ot:ot.id});
  const efecto=antes.map(x=>{const n=capacidad(s,s.plan.find(y=>y.id===x.id));return [x.id,`${x.cap.efectiva} → ${n.efectiva} cajas`,'PP'];});
  registrar(s,{agente:'PM',para:'A2',nivel:'alerta',actor,titulo:`Falla avisada: ${a.nombre}, ${h} h el ${fd(s,dia)}`,detalle:`${causa}. La parada ya se descuenta de la capacidad.`,
    regla:'MAN-03 La parada se descuenta de la capacidad antes de prometer.',datos:[['Criticidad',a.criticidad,'PM'],['Aviso',aviso,'Planta'],...efecto,...(lineasDeActivo(s,a).length?[]:[['Efecto','No toca una línea de producción','PP']])]});
  registrar(s,{agente:'PM',nivel:'ejecuta',actor:'Agente de Mantenimiento',titulo:`Abre y programa la orden correctiva ${ot.id}`,detalle:`${a.nombre}: ${h} h estimadas el ${fd(s,dia)}. La máquina queda en mantenimiento correctivo hasta que el técnico cierre la orden.`,
    regla:'MAN-02 Una falla avisada abre una orden correctiva de inmediato (no necesita aprobación).'});
  const inc=ganchosPlan.abrirFalla?.(s,{activo:a,ot:ot.id,horas:h,causa,gravedad:gravedadDe(h),fechaInicio:dia});
  revisarCompromisos(s,`Falla de ${a.nombre.charAt(0).toLowerCase()+a.nombre.slice(1)} (${h} h)`);
  if(inc)ganchosPlan.cerrarFalla?.(s,inc.id);
  return ot;
}

function cerrarOrden(s,ot,{actor,auto=false}){
  const a=s.activos.find(x=>x.id===ot.activo);
  ot.estado='CERRADA';ot.cerrada=s.hoy;
  if(ot.tipo==='PREVENTIVA'){
    a.ultimoPreventivo=ot.fecha;a.proximoPreventivo=sumarDias(ot.fecha,a.intervaloDias);restaurar(a);
    registrar(s,{agente:'PM',para:'A2',nivel:'ejecuta',actor,titulo:`${ot.id} ejecutada: ${a.nombre} con preventivo al día`,detalle:`Próximo preventivo: ${fd(s,a.proximoPreventivo)}.${auto?' La orden se ejecuta en su ventana programada.':''}`,
      regla:'MAN-01 Cada máquina tiene su intervalo de preventivo.',datos:[['Duración',`${ot.horas} h`,'PM'],['Próximo preventivo',fd(s,a.proximoPreventivo),'PM']]});
  }else{
    a.reforzada=true;restaurar(a);
    registrar(s,{agente:'PM',para:'QM',nivel:'ejecuta',actor,titulo:`${ot.id} cerrada: ${a.nombre} vuelve a servicio`,detalle:'Su primer lote irá a inspección reforzada.',
      regla:'MAN-04 La máquina vuelve a servicio cuando el técnico cierra la orden; su primer lote va a inspección reforzada.'});
  }
}
export function cerrarOT(s,{ot:id},{actor}){
  const ot=s.ordenesTrabajo.find(x=>x.id===id);
  exigir(ot&&ABIERTA(ot),'Solo se cierra una orden abierta.');
  exigir(s.hoy>=ot.fecha,`La orden está programada para el ${fd(s,ot.fecha)}.`);
  cerrarOrden(s,ot,{actor});
  revisarCompromisos(s,`${ot.id} cerrada`);
}

// ---------- Producción ----------
export function registrarProduccion(s,{plan:idPlan,cajas},{actor,auto=false}){
  const pl=s.plan.find(x=>x.id===idPlan);
  exigir(pl,'Orden de producción no encontrada.',{status:404});
  exigir(pl.estado==='PROGRAMADO',`La orden ${pl.id} ya se registró.`);
  exigir(s.hoy>=pl.fecha,`La orden ${pl.id} está programada para el ${fd(s,pl.fecha)}: no se registra producción futura.`);
  if(pl.maquila)return recibirMaquila(s,pl,{actor});
  const ot=otPendiente(s,pl);
  exigir(!ot,ot?motivoOT(s,ot):'',{regla:'La línea no produce con una máquina en reparación'});
  const cap=capacidad(s,pl),p=producto(s,pl.producto);
  const real=pl.iniciada&&pl.q!==undefined&&(cajas===undefined||cajas===null||cajas==='')?pl.q:cajas===undefined||cajas===null||cajas===''?qDeOrden(s,pl):entero(cajas,'Cajas producidas',{min:0,max:cap.efectiva});
  // La producción manual (sin ejecución progresiva) se trata como una orden completa: se revisan los insumos y se consume todo de una vez.
  if(!pl.iniciada){
    const faltan=materialesPara(s,pl.producto,real).filter(m=>m.falta>0);
    exigir(!faltan.length,`Falta material para producir ${real} cajas: ${faltan.map(m=>`${m.nombre} (${m.falta} ${m.unidad})`).join(', ')}. Pide una orden de compra.`,{regla:'Sin material no se produce'});
    pl.paradaMin=pl.paradaMin??horasDeParada(s,pl)*60;pl.consumido=pl.consumido||{};
  }
  pl.q=real;
  consumirHasta(s,pl,Infinity);
  const mats=materialesPara(s,pl.producto,real).map(m=>({...m,requerido:pl.consumido?.[m.id]??m.requerido}));
  const activos=RUTAS[pl.linea].etapas.map(id=>s.activos.find(a=>a.id===id)).filter(Boolean);
  const equipo=cuelloDeLinea(pl.linea).maquina;
  const marcados=activos.filter(a=>a.reforzada||s.ordenesTrabajo.some(o=>o.activo===a.id&&o.tipo==='CORRECTIVA'&&ABIERTA(o)&&o.fecha<=pl.fecha));
  let lote=null;
  if(real>0){
    lote={id:`LT-${pl.id.slice(3)}`,producto:pl.producto,almacen:p.frio?'ALM-FRIO':'ALM-HUA',cajas:real,estado:'EN_INSPECCION',fase:'RECEPCION',producido:pl.fecha,producidoAbs:absDe(s),vence:sumarDias(pl.fecha,p.vidaUtil),origen:pl.id,equipo,
      maquinas:activos.map(a=>a.id),ubicacion:'RECEPCIÓN',historial:[{fecha:s.hoy,estado:'EN_INSPECCION',detalle:`Producción terminada a las ${hhmm(s.min)}: llega al andén de recepción`}]};
    lote.consumos=mats.map(m=>({material:m.id,cantidad:m.requerido}));lote.lotesLeche=(pl.usosLeche||[]).reduce((a,u)=>{const x=a.find(y=>y.lote===u.lote);if(x)x.litros=Math.round((x.litros+u.litros)*10)/10;else a.push({...u});return a;},[]);lote.inicioProd=pl.inicioAbs??null;
    if(marcados.length)lote.reforzada=marcados.map(a=>a.nombre);
    for(const a of marcados)a.reforzada=false;
    s.lotes.push(lote);
  }
  let libre=real;
  const previos=Math.min(pl.comprometido,libre);libre-=previos;
  if(previos&&lote)s.reservas.push({id:siguienteId(s,'RES'),caso:'PEDIDOS-PREVIOS',producto:pl.producto,lote:lote.id,plan:null,cajas:previos,tipo:'FIRME',vence:null,estado:'ACTIVA'});
  for(const r of s.reservas.filter(r=>r.estado==='ACTIVA'&&r.plan===pl.id)){
    if(libre>=r.cajas){r.lote=lote.id;r.plan=null;r.desdePlan=pl.id;libre-=r.cajas;}
    else if(libre>0){s.reservas.push({...r,id:siguienteId(s,'RES'),cajas:libre,lote:lote.id,plan:null,desdePlan:pl.id});r.cajas-=libre;libre=0;}
  }
  pl.estado='TERMINADO';pl.lote=lote?.id||null;pl.producido=real;pl.finReal=absDe(s);
  if(pl.iniciada)programarCIP(s,pl,absDe(s));
  registrar(s,{agente:'A2',para:'A4',nivel:'ejecuta',actor,titulo:`${pl.id} producida: ${real} cajas de ${p.corto}${lote?` · lote ${lote.id} llega a recepción`:''}`,
    detalle:lote?`${auto?'Producción automática. ':''}Calidad lo evalúa sola en cuarentena; la fecha estimada de liberación es el ${fd(s,fechasPlan(s,pl).liberacion)}.`:'No hubo producción.',regla:'PLA-06 Lo producido entra en cuarentena; no es disponible hasta que Calidad lo libera.',
    datos:[...mats.map(m=>[m.nombre,`-${m.requerido} ${m.unidad}`,'Consumo (MM)']),['Para pedidos previos',previos,'ERP'],['Capacidad efectiva',cap.efectiva,'PP'],['Límite por materiales',cap.porMaterial,'MM'],['Equipo',equipo||'—','PM']]});
  if(lote){
    registrar(s,{agente:'A4',para:'QM',nivel:'ejecuta',actor:'Agente de Almacén',titulo:`WMS recibe el lote ${lote.id}: ${real} cajas`,
      detalle:'Llega al andén, cada paleta se verifica y se lleva a cuarentena. No cuenta como disponible para prometer ni para despachar.',regla:'ALM-01 Toda producción se registra al llegar, con su lote y ubicación.',
      datos:[['Lote',lote.id,'WMS'],['Hora de llegada',hhmm(s.min),'Reloj'],['Vence',fd(s,lote.vence),'PP'],...(lote.reforzada?[['Inspección reforzada',`Primer lote tras la intervención de ${lote.reforzada.join(', ')}`,'PM']]:[])]});
  }
  revisarCompromisos(s,`La orden ${pl.id} produjo ${real} cajas`);
  return lote;
}

// Fabricación externa: el proveedor entrega el producto terminado en cajas. El lote entra a recepción y a cuarentena igual que uno propio;
// hasta que Calidad lo libere no se puede despachar ni prometer. Los pedidos con compromiso futuro sobre esta orden pasan a reservas del lote.
export function recibirMaquila(s,pl,{actor}){
  const p=producto(s,pl.producto),m=pl.maquila,real=m.cajas;
  const lote={id:`LT-${pl.id.slice(3)}`,producto:pl.producto,almacen:p.frio?'ALM-FRIO':'ALM-HUA',cajas:real,estado:'EN_INSPECCION',fase:'RECEPCION',producido:fechaDeAbs(s,absDe(s)),producidoAbs:absDe(s),vence:sumarDias(fechaDeAbs(s,absDe(s)),p.vidaUtil),
    origen:pl.id,externo:{proveedor:m.proveedor,nombre:m.nombre,expediente:pl.expediente||null},equipo:m.nombre,maquinas:[],ubicacion:'RECEPCIÓN',consumos:[],lotesLeche:[],
    historial:[{fecha:s.hoy,estado:'EN_INSPECCION',detalle:`Fabricación externa (${m.nombre}) recibida a las ${hhmm(s.min)}: llega al andén de recepción`}]};
  s.lotes.push(lote);
  let libre=real;
  for(const r of s.reservas.filter(r=>r.estado==='ACTIVA'&&r.plan===pl.id)){
    if(libre>=r.cajas){r.lote=lote.id;r.plan=null;r.desdePlan=pl.id;libre-=r.cajas;}
    else if(libre>0){s.reservas.push({...r,id:siguienteId(s,'RES'),cajas:libre,lote:lote.id,plan:null,desdePlan:pl.id});r.cajas-=libre;libre=0;}
  }
  pl.estado='TERMINADO';pl.lote=lote.id;pl.producido=real;pl.finReal=absDe(s);
  const A=s.aps?.maquilas?.find(x=>x.op===pl.id);if(A){A.estado='RECIBIDA';A.recibida=s.hoy;A.lote=lote.id;}
  registrar(s,{agente:'A2',para:'A4',nivel:'ejecuta',actor,titulo:`${pl.id} recibida de ${m.nombre}: ${real} cajas de ${p.corto} · lote ${lote.id} a cuarentena`,
    detalle:'La producción externa no es apta para despacho hasta que Calidad la libere con los mismos controles que un lote propio.',regla:'PLA-11 Una fabricación externa pasa por Calidad antes de venderse.',
    datos:[['Proveedor',m.nombre,'Capacidad externa'],['Lote',lote.id,'WMS'],['Hora de llegada',hhmm(s.min),'Reloj'],['Liberación estimada',fd(s,fechasPlan(s,pl).liberacion),'Calidad']]});
  registrar(s,{agente:'A4',para:'QM',nivel:'ejecuta',actor:'Agente de Almacén',titulo:`WMS recibe el lote ${lote.id}: ${real} cajas (externo)`,detalle:'Llega al andén, se verifica y se lleva a cuarentena. No cuenta como disponible.',regla:'ALM-01 Toda producción se registra al llegar, con su lote y ubicación.'});
  revisarCompromisos(s,`La orden externa ${pl.id} entregó ${real} cajas`);
  return lote;
}

// PLA-03: la orden empieza a las 06:00 de su fecha (o cuando la línea, sus máquinas, la limpieza CIP, los insumos y el personal estén listos) y avanza por la ruta
// de máquinas: cada insumo se descuenta en su etapa. Al empezar, Producción avisa al WMS; al terminar el último producto, el lote llega a recepción y la línea se limpia.
export function producirOrdenes(s,reportar){
  let cambio=false;const abs=absDe(s);const bal=balanceMateriales(s);
  for(const pl of s.plan.filter(x=>x.estado==='PROGRAMADO'&&x.fecha<=s.hoy).sort((a,b)=>a.fecha.localeCompare(b.fecha)||a.id.localeCompare(b.id))){
    if(pl.maquila){
      if(abs<ventanaOP(s,pl).fin-1e-6)continue;
      recibirMaquila(s,pl,{actor:AUTOMATICO});cambio=true;continue;
    }
    const ot=otPendiente(s,pl);
    if(ot&&!pl.iniciada){reportar(`prod:${pl.id}:${ot.id}`,`${pl.id} espera`,motivoOT(s,ot),'A2');continue;}
    if(!pl.iniciada){
      const inicioPrev=pl.inicioAbs??absDeFecha(s,pl.fecha,INICIO_TURNO);
      if(abs<inicioPrev-1e-6)continue;
      const bloq=lineaBloqueada(s,pl.linea,abs);
      if(bloq){
        pl.inicioAbs=bloq.hasta;
        reportar(`prod:${pl.id}:linea`,`${pl.id} espera`,`${bloq.activo.nombre} está en revisión o reparación hasta las ${hhmm(bloq.hasta)}: la orden empezará entonces.`,'A2');continue;
      }
      const cip=cipPendiente(s,pl.linea,abs);
      if(cip){pl.inicioAbs=cip;reportar(`prod:${pl.id}:cip`,`${pl.id} espera`,`La línea termina su limpieza CIP a las ${hhmm(cip)}: la orden empezará entonces.`,'A2');continue;}
      const q=qDeOrden(s,pl,bal);
      if(q<=0&&(pl.cantidad??1)>0){
        const c=capacidad(s,pl,bal);
        reportar(`prod:${pl.id}:mat`,`${pl.id} espera`,`No hay insumos para empezar${c.limitante?`: falta ${s.materiales.find(m=>m.id===c.limitante)?.nombre||c.limitante}`:''}. Abastecimiento ya lo está resolviendo.`,'A3');continue;
      }
      // Personal: las máquinas de la ruta necesitan operarios; si el turno no alcanza, se contratan operarios externos.
      const need=personalDeLinea(pl.linea),pd=personalDisponible(s,abs,pl.id);
      if(pd.usado+need>pd.total){
        const falta=pd.usado+need-pd.total,ext=Math.ceil(falta);
        if(ext<=EXTERNOS.operadores.capacidad){
          contratar(s,{tarifa:'OPERARIO_TEMP',cantidad:ext,caso:null,agente:'A2',motivo:`${ext} operario(s) externo(s) para ${pl.id}: el turno propio no alcanza`});
          mesEstado(s).operariosExternos=Math.max(mesEstado(s).operariosExternos||0,ext);
        }else{reportar(`prod:${pl.id}:per`,`${pl.id} espera`,`Faltan ${ext} operarios y el proveedor externo solo cubre ${EXTERNOS.operadores.capacidad}.`,'A2');continue;}
      }
      pl.q=q;pl.inicioAbs=Math.max(abs,inicioPrev);pl.paradaMin=horasDeParada(s,pl)*60;pl.consumido=pl.consumido||{};
      pl.iniciada=true;pl.inicioReal=abs;anunciarAlWMS(s,pl);cambio=true;
      registrar(s,{agente:'A2',para:'A4',nivel:'ejecuta',actor:AUTOMATICO,titulo:`${pl.id} empieza: ${q} cajas de ${producto(s,pl.producto).corto} por ${RUTAS[pl.linea].etapas.join(' → ')}`,
        detalle:`Termina a las ${hhmm(ventanaOP(s,pl).fin)}. Cada insumo se descuenta al llegar a su etapa; la leche sale de los tanques por orden de llegada.`,regla:'PLA-03 La orden se ejecuta por etapas: lo consumido y lo producido quedan registrados al minuto.'});
    }
    const hecho=consumirHasta(s,pl,abs);
    for(const h of hecho)reportar(`prod:${pl.id}:${h.material}`,`${pl.id}: falta ${s.materiales.find(m=>m.id===h.material)?.nombre||h.material}`,`Se pidió más de lo que había (${Math.round(h.faltante*10)/10}). La orden termina con menos cajas.`,'A2');
    if(abs<ventanaOP(s,pl).fin-1e-6)continue;
    registrarProduccion(s,{plan:pl.id},{actor:AUTOMATICO,auto:true});cambio=true;
  }
  return cambio;
}
fuenteDeEventos(s=>{
  const ahora=absDe(s);let m=null;
  for(const pl of s.plan.filter(x=>x.estado==='PROGRAMADO')){const v=ventanaOP(s,pl),t=(pl.iniciada||pl.maquila)?v.fin:v.inicio;if(t>ahora+1e-6&&(m===null||t<m))m=t;}
  return m;
});
// Cada 15 minutos de reloj, mientras haya una orden en marcha, la planta descuenta los insumos: el nivel de los tanques baja de verdad.
fuenteDeEventos(s=>{
  const ahora=absDe(s);
  if(!s.plan.some(p=>p.estado==='PROGRAMADO'&&p.iniciada&&ventanaOP(s,p).fin>ahora+1e-6))return null;
  return (Math.floor(ahora/15+1e-9)+1)*15;
},{menor:true});

// El WMS revisa, antes de que llegue el lote, si tiene dónde ponerlo y con qué personal y equipo.
function anunciarAlWMS(s,pl){
  const p=producto(s,pl.producto),cap=capacidad(s,pl),almacen=p.frio?'ALM-FRIO':'ALM-HUA',E=wes(s),v=ventanaOP(s,pl);
  const paletas=Math.ceil(cap.producible/(PALET[pl.producto]||60)),libres=libresZona(s.wms,almacen,'Q-INSP','INSP');
  const min=((v.fin%1440)+1440)%1440,operarios=E.recursos.filter(r=>r.tipo==='OPERARIO'&&r.estado==='ACTIVO'&&min>=r.turno[0]&&min<r.turno[1]).length;
  const montacargas=E.recursos.filter(r=>r.tipo==='MONTACARGAS'&&r.almacen===almacen&&r.estado==='ACTIVO').length;
  pl.prevista={paletas,almacen,llegada:v.fin,cuarentenaLibre:libres};
  const problemas=[];
  if(libres<paletas)problemas.push(`la cuarentena tiene ${libres} lugares y llegan ${paletas} paletas`);
  if(!operarios)problemas.push(`no habrá operarios en turno a las ${hhmm(v.fin)}`);
  if(!montacargas)problemas.push('no hay montacargas operativo');
  registrar(s,{agente:'A2',para:'A4',nivel:'ejecuta',actor:AUTOMATICO,titulo:`${pl.id} en marcha: llegan ~${paletas} paletas de ${p.corto} a las ${hhmm(v.fin)}`,
    detalle:'Producción anuncia el lote al WMS antes de que llegue.',regla:'ALM-01 Toda producción se anuncia: el WMS verifica capacidad, personal, montacargas y lugar en cuarentena.',
    datos:[['Paletas previstas',paletas,'PP'],['Cuarentena libre',libres,'WMS'],['Operarios en turno',operarios,'WMS'],['Montacargas operativos',montacargas,'WMS']]});
  if(problemas.length)alertar(s,{clave:`anuncio:${pl.id}`,nivel:'alta',titulo:`Recepción de ${pl.id} con restricciones`,detalle:`El WMS avisa a Planeamiento: ${problemas.join('; ')}. Se reorganizará (recepción escalonada o lote en espera).`});
}

// Una falla interrumpe la orden en curso: lo terminado queda en Producción como producto incompleto y bloqueado (no entra al WMS), lo consumido no se devuelve
// y lo que estaba en proceso en la ruta se anota. La orden no se borra: Planeamiento decide cómo completarla.
export function interrumpirOrden(s,pl,{causa,abs}){
  consumirHasta(s,pl,abs);
  const c=cronograma(s,pl),terminadas=cajasTerminadas(c,abs),entradas=Math.min(c.Q,Math.floor(c.Q*fraccionEn(c,'M01',abs)+1e-9));
  const avance=Math.max(0,Math.min(1,c.Q?terminadas/c.Q:0)),enProceso=Math.max(0,entradas-terminadas);
  pl.estado='INTERRUMPIDA';pl.incompleto={cajas:terminadas,enProceso,bloqueado:true,causa,hora:hhmm(abs),fecha:fechaDeAbs(s,abs),avance:Math.round(avance*100),planificadas:c.Q,faltan:c.Q-terminadas,consumido:{...(pl.consumido||{})},lotesLeche:pl.usosLeche||[],abs};
  pl.lote=null;pl.producido=0;pl.finReal=abs;
  for(const r of s.reservas.filter(x=>x.estado==='ACTIVA'&&x.plan===pl.id)){r.estado='LIBERADA';r.motivo=`La orden ${pl.id} se interrumpió: ${causa}`;}
  registrar(s,{agente:'A2',para:'A4',nivel:'alerta',actor:AUTOMATICO,titulo:`${pl.id} interrumpida al ${Math.round(avance*100)} %: ${causa}`,
    detalle:`${terminadas} cajas terminadas y ${enProceso} en proceso quedan en Producción como producto incompleto bloqueado; no entran al inventario del WMS. Los insumos ya consumidos no se devuelven.`,
    regla:'PLA-07 Una orden interrumpida no genera lote: lo incompleto queda bloqueado en Producción y la orden se conserva.',datos:[['Cajas terminadas',terminadas,'Producción'],['En proceso',enProceso,'Producción'],['Avance',`${Math.round(avance*100)} %`,'Reloj']]});
  if(!s.mes?.cip?.some(x=>x.orden===pl.id))programarCIP(s,pl,abs);
  revisarCompromisos(s,`Se interrumpió la orden ${pl.id}`);
}

// ---------- Calidad ----------
const RESULTADOS=[['Microbiológico','Conforme','Laboratorio (sintético)'],['Fisicoquímico','Conforme','Laboratorio (sintético)'],['Envase y sellado','Conforme','Inspección (sintético)']];
export const resultadosLote=l=>[...RESULTADOS,...(l.reforzada?[['Hermeticidad y esterilidad comercial (reforzada)','Conforme','Laboratorio (sintético)']]:[])];
export const fechaResultados=(s,l)=>l.calidad?.evalAbs!=null?fechaDeAbs(s,l.calidad.evalAbs):sumarDias(l.producido,producto(s,l.producto).liberacionDias);

// CAL-01 y CAL-02: la calidad de los lotes es automática (ver calidad.js). Esta función se conserva por compatibilidad: ya no pide aprobaciones.
export function controlesDeLote(){return false;}

export function genealogia(s,id){
  const l=s.lotes.find(x=>x.id===id);
  exigir(l,'Lote no encontrado.',{status:404});
  const orden=s.plan.find(x=>x.id===l.origen),p=producto(s,l.producto);
  const entregas=[];
  for(const c of s.casos)for(const e of c.entregas||[]){
    const lineas=(e.guia?.lineas||e.preparacion?.lineas||[]).filter(x=>x.lote===id);
    if(lineas.length)entregas.push({caso:c.id,cliente:c.cliente,entrega:e.n,estado:e.estado,cajas:suma(lineas,x=>x.cajas),guia:e.guia?.id||null,factura:e.factura||null});
  }
  return {lote:id,producto:p.nombre,estado:l.estado,cajas:l.cajas,producido:l.producido,vence:l.vence,almacen:l.almacen,ubicacion:l.ubicacion||null,historial:l.historial||[],reforzada:l.reforzada||null,
    origen:{orden:l.origen,equipo:l.equipo,paradas:s.paradas.filter(x=>x.fecha===l.producido&&x.linea===p.linea).map(x=>`${x.id} (${x.tipo.replace('_',' ').toLowerCase()}, ${x.horas} h)`),
      insumos:orden?p.bom.map(b=>({material:b.material,cantidad:(orden.producido||0)*b.porCaja})):[]},
    reservas:s.reservas.filter(r=>r.lote===id&&r.estado==='ACTIVA').map(r=>({caso:r.caso,cajas:r.cajas,tipo:r.tipo})),
    entregas};
}
