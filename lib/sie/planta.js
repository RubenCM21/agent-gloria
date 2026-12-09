// A2 Producción, PM Mantenimiento y activos, QM Calidad (y la recepción del lote en el WMS).
import {sincronizarWMS} from './wms.js';
import {sumarDias,siguienteHabil,suma,fd,producto,registrar,siguienteId,pedirAprobacion,exigir,numero,entero,texto,esFecha,cambiarEstadoLote,ubicacionLote,ROLES} from './base.js';
import {capacidad,fechasPlan,reservadoEnPlan} from './planeamiento.js';
import {revisarCompromisos} from './cambios.js';

export const AUTOMATICO='Agente de Planeamiento y producción';

export const materialesPara=(s,idProducto,cajas)=>producto(s,idProducto).bom.map(b=>{
  const m=s.materiales.find(x=>x.id===b.material),requerido=cajas*b.porCaja;
  return {id:m.id,nombre:m.nombre,unidad:m.unidad,porCaja:b.porCaja,requerido,stock:m.stock,falta:Math.max(0,requerido-m.stock)};
});

// ---------- Mantenimiento ----------
const ABIERTA=o=>o.estado==='PROGRAMADA';
export const otAbiertas=(s,idActivo)=>s.ordenesTrabajo.filter(o=>o.activo===idActivo&&ABIERTA(o));
const lineaDe=(s,ot)=>s.activos.find(a=>a.id===ot.activo)?.linea||null;

// Una línea no produce si una de sus máquinas sigue en reparación desde un día anterior a la orden.
export const otPendiente=(s,pl)=>s.ordenesTrabajo.find(o=>o.tipo==='CORRECTIVA'&&ABIERTA(o)&&lineaDe(s,o)===pl.linea&&o.fecha<pl.fecha);
export const motivoOT=(s,ot)=>`${ot.id} (correctiva) está abierta desde el ${fd(s,ot.fecha)}: la máquina no volvió a servicio y la línea no produce.`;

export function estadoActivo(s,a){
  const ots=otAbiertas(s,a.id);
  const corr=ots.find(o=>o.tipo==='CORRECTIVA'&&o.fecha<=s.hoy);
  if(corr)return {estado:'EN_CORRECTIVO',detalle:`${corr.id}: reparación desde el ${fd(s,corr.fecha)}`,ot:corr.id};
  const prev=ots.find(o=>o.tipo==='PREVENTIVA'&&o.fecha<=s.hoy);
  if(prev)return {estado:'EN_PREVENTIVO',detalle:`${prev.id}: ${prev.horas} h`,ot:prev.id};
  const opera=a.linea?s.plan.some(p=>p.linea===a.linea&&p.fecha===s.hoy):true;
  return {estado:opera?'OPERANDO':'DISPONIBLE',detalle:opera?(a.linea?'Con orden de producción hoy':'Opera de forma continua'):'Sin orden de producción hoy',ot:null};
}

export function indicadoresActivo(a){
  const mtbf=a.horasOperacion/Math.max(1,a.fallas),mttr=a.horasReparacion/Math.max(1,a.fallas);
  return {mtbf:Math.round(mtbf*10)/10,mttr:Math.round(mttr*10)/10,disponibilidad:Math.round(mtbf/(mtbf+mttr)*1000)/10,
    uso:Math.round(a.condicion.valor/a.condicion.limite*100)};
}

const restaurar=a=>{a.condicion.valor=Math.round(a.condicion.limite*0.55*10)/10;};

function crearPreventiva(s,a,fecha,motivo){
  const ot={id:siguienteId(s,'OT'),activo:a.id,tipo:'PREVENTIVA',estado:'PROGRAMADA',fecha,horas:a.horasPrev,tecnico:'Técnico de turno',repuesto:'Kit de mantenimiento',origen:motivo};
  s.ordenesTrabajo.push(ot);
  if(a.linea)s.paradas.push({id:siguienteId(s,'PAR'),linea:a.linea,activo:a.id,fecha,horas:a.horasPrev,tipo:'PREVENTIVA',estado:'PLANIFICADA',motivo,ot:ot.id});
  registrar(s,{agente:'PM',para:'A2',nivel:'ejecuta',actor:'Agente de Mantenimiento',titulo:`Programa el preventivo de ${a.nombre}: ${fd(s,fecha)}, ${a.horasPrev} h`,detalle:`${ot.id}. ${motivo}.`,
    regla:'MAN-01 Cada máquina tiene su intervalo de preventivo; se programa solo cuando se acerca.',
    datos:[['Intervalo',`${a.intervaloDias} días`,'PM'],['Último preventivo',fd(s,a.ultimoPreventivo),'PM'],['Condición',`${a.condicion.valor} de ${a.condicion.limite} ${a.condicion.unidad}`,'Sensor (sintético)'],['Efecto en la capacidad',a.linea?`−${a.horasPrev} h de la línea ese día`:'No toca una línea de producción','PP']]});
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
  const antes=a.linea?s.plan.filter(x=>x.linea===a.linea&&x.fecha===dia&&x.estado==='PROGRAMADO').map(x=>({id:x.id,cap:capacidad(s,x)})):[];
  const aviso=siguienteId(s,'AVI'),ot={id:siguienteId(s,'OT'),activo:a.id,tipo:'CORRECTIVA',estado:'PROGRAMADA',fecha:dia,horas:h,aviso,tecnico:'Técnico de turno',repuesto:'Por confirmar',origen:`Aviso ${aviso}: ${causa}`};
  s.ordenesTrabajo.push(ot);
  if(a.linea)s.paradas.push({id:siguienteId(s,'PAR'),linea:a.linea,activo:a.id,fecha:dia,horas:h,tipo:'NO_PLANIFICADA',estado:'REAL',motivo:causa,ot:ot.id});
  a.fallas+=1;a.horasReparacion+=h;
  const efecto=antes.map(x=>{const n=capacidad(s,s.plan.find(y=>y.id===x.id));return [x.id,`${x.cap.efectiva} → ${n.efectiva} cajas`,'PP'];});
  registrar(s,{agente:'PM',para:'A2',nivel:'alerta',actor,titulo:`Falla avisada: ${a.nombre}, ${h} h el ${fd(s,dia)}`,detalle:`${causa}. La parada ya se descuenta de la capacidad.`,
    regla:'MAN-03 La parada se descuenta de la capacidad antes de prometer.',datos:[['Criticidad',a.criticidad,'PM'],['Aviso',aviso,'Planta'],...efecto,...(a.linea?[]:[['Efecto','No toca una línea de producción','PP']])]});
  registrar(s,{agente:'PM',nivel:'ejecuta',actor:'Agente de Mantenimiento',titulo:`Abre y programa la orden correctiva ${ot.id}`,detalle:`${a.nombre}: ${h} h estimadas el ${fd(s,dia)}. La máquina queda en mantenimiento correctivo hasta que el técnico cierre la orden.`,
    regla:'MAN-02 Una falla avisada abre una orden correctiva de inmediato (no necesita aprobación).'});
  revisarCompromisos(s,`Falla de ${a.nombre.charAt(0).toLowerCase()+a.nombre.slice(1)} (${h} h)`);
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
  const ot=otPendiente(s,pl);
  exigir(!ot,ot?motivoOT(s,ot):'',{regla:'La línea no produce con una máquina en reparación'});
  const cap=capacidad(s,pl),p=producto(s,pl.producto);
  const real=cajas===undefined||cajas===null||cajas===''?cap.producible:entero(cajas,'Cajas producidas',{min:0,max:cap.efectiva});
  const mats=materialesPara(s,pl.producto,real),faltan=mats.filter(m=>m.falta>0);
  exigir(!faltan.length,`Falta material para producir ${real} cajas: ${faltan.map(m=>`${m.nombre} (${m.falta} ${m.unidad})`).join(', ')}. Pide una orden de compra.`,{regla:'Sin material no se produce'});
  for(const m of mats)s.materiales.find(x=>x.id===m.id).stock-=m.requerido;
  const activos=s.activos.filter(a=>a.linea===pl.linea);
  const equipo=activos[0]?.id||null;
  const marcados=activos.filter(a=>a.reforzada||s.ordenesTrabajo.some(o=>o.activo===a.id&&o.tipo==='CORRECTIVA'&&ABIERTA(o)&&o.fecha<=pl.fecha));
  let lote=null;
  if(real>0){
    lote={id:`LT-${pl.id.slice(3)}`,producto:pl.producto,almacen:p.frio?'ALM-FRIO':'ALM-HUA',cajas:real,estado:'EN_INSPECCION',producido:pl.fecha,vence:sumarDias(pl.fecha,p.vidaUtil),origen:pl.id,equipo,
      ubicacion:ubicacionLote(p.frio?'ALM-FRIO':'ALM-HUA',`LT-${pl.id.slice(3)}`,'EN_INSPECCION'),historial:[{fecha:s.hoy,estado:'EN_INSPECCION',detalle:'Recibido por el WMS y puesto en inspección'}]};
    lote.consumos=mats.map(m=>({material:m.id,cantidad:m.requerido}));
    if(marcados.length)lote.reforzada=marcados.map(a=>a.nombre);
    for(const a of marcados)a.reforzada=false;
    s.lotes.push(lote);
  }
  let libre=real;
  const previos=Math.min(pl.comprometido,libre);libre-=previos;
  if(previos)s.reservas.push({id:siguienteId(s,'RES'),caso:'PEDIDOS-PREVIOS',producto:pl.producto,lote:lote.id,plan:null,cajas:previos,tipo:'FIRME',vence:null,estado:'ACTIVA'});
  for(const r of s.reservas.filter(r=>r.estado==='ACTIVA'&&r.plan===pl.id)){
    if(libre>=r.cajas){r.lote=lote.id;r.plan=null;r.desdePlan=pl.id;libre-=r.cajas;}
    else if(libre>0){s.reservas.push({...r,id:siguienteId(s,'RES'),cajas:libre,lote:lote.id,plan:null,desdePlan:pl.id});r.cajas-=libre;libre=0;}
  }
  pl.estado='TERMINADO';pl.lote=lote?.id||null;pl.producido=real;
  registrar(s,{agente:'A2',para:'A4',nivel:'ejecuta',actor,titulo:`${pl.id} producida: ${real} cajas de ${p.corto}${lote?` · lote ${lote.id} en inspección`:''}`,
    detalle:lote?`${auto?'Producción automática en su fecha. ':''}Calidad puede decidir desde el ${fd(s,fechasPlan(s,pl).liberacion)}.`:'No hubo producción.',regla:'PLA-06 Lo producido entra en inspección; no es disponible hasta que Calidad lo libera.',
    datos:[...mats.map(m=>[m.nombre,`-${m.requerido} ${m.unidad}`,'Consumo (MM)']),['Para pedidos previos',previos,'ERP'],['Capacidad efectiva',cap.efectiva,'PP'],['Límite por materiales',cap.porMaterial,'MM'],['Equipo',equipo||'—','PM']]});
  if(lote){
    registrar(s,{agente:'A4',para:'QM',nivel:'ejecuta',actor:'Agente de Almacén',titulo:`WMS recibe el lote ${lote.id}: ${real} cajas en ${lote.ubicacion}`,
      detalle:'Queda en la zona de inspección. No cuenta como disponible para prometer ni para despachar.',regla:'ALM-01 Toda producción se registra al llegar, con su lote y ubicación.',
      datos:[['Lote',lote.id,'WMS'],['Ubicación',lote.ubicacion,'WMS'],['Vence',fd(s,lote.vence),'PP'],...(lote.reforzada?[['Inspección reforzada',`Primer lote tras la intervención de ${lote.reforzada.join(', ')}`,'PM']]:[])]});
  }
  revisarCompromisos(s,`La orden ${pl.id} produjo ${real} cajas`);
  return lote;
}

// PLA-03: la orden que llegó a su fecha se produce sola, hasta donde alcanzan máquina y materiales.
export function producirOrdenes(s,reportar){
  let cambio=false;
  for(const pl of s.plan.filter(x=>x.estado==='PROGRAMADO'&&x.fecha<=s.hoy).sort((a,b)=>a.fecha.localeCompare(b.fecha)||a.id.localeCompare(b.id))){
    const ot=otPendiente(s,pl);
    if(ot){reportar(`prod:${pl.id}:${ot.id}`,`${pl.id} espera`,motivoOT(s,ot),'A2');continue;}
    registrarProduccion(s,{plan:pl.id},{actor:AUTOMATICO,auto:true});cambio=true;
  }
  return cambio;
}

// ---------- Calidad ----------
const RESULTADOS=[['Microbiológico','Conforme','Laboratorio (sintético)'],['Fisicoquímico','Conforme','Laboratorio (sintético)'],['Envase y sellado','Conforme','Inspección (sintético)']];
export const resultadosLote=l=>[...RESULTADOS,...(l.reforzada?[['Hermeticidad y esterilidad comercial (reforzada)','Conforme','Laboratorio (sintético)']]:[])];
export const fechaResultados=(s,l)=>sumarDias(l.producido,producto(s,l.producto).liberacionDias);

// CAL-01 y CAL-02: cuando el laboratorio entrega resultados, el lote se presenta al Jefe de Calidad con la evidencia.
export function controlesDeLote(s){
  let cambio=false;
  for(const l of s.lotes.filter(x=>x.estado==='EN_INSPECCION'&&x.cajas>0)){
    if(s.hoy<fechaResultados(s,l))continue;
    if(s.aprobaciones.some(a=>a.estado==='PENDIENTE'&&a.tipo==='LOTE'&&a.ref===l.id))continue;
    const p=producto(s,l.producto),pedido=s.reservas.some(r=>r.estado==='ACTIVA'&&r.lote===l.id&&r.caso!=='PEDIDOS-PREVIOS');
    pedirAprobacion(s,{caso:null,agente:'QM',tipo:'LOTE',rol:'calidad',ref:l.id,titulo:`Decidir el lote ${l.id}`,detalle:`${l.cajas} cajas de ${p.corto} (${l.origen}). Los resultados ya están: falta tu decisión.`,
      regla:'CAL-04 Liberar, retener o rechazar lo decide el Jefe de Calidad con los resultados a la vista.',prioridad:pedido?'alta':'baja',
      datos:[...resultadosLote(l).map(r=>[r[0],r[1],r[2]]),...(l.reforzada?[['Inspección reforzada',`Primer lote tras la intervención de ${l.reforzada.join(', ')}`,'MAN-04']]:[]),['Ubicación',l.ubicacion,'WMS'],['Reservas esperando',pedido?'Hay pedidos que dependen de este lote':'Ninguna','ERP']],
      opciones:[{id:'LIBERAR',texto:'Liberar el lote'},{id:'RETENER',texto:'Retener (queda bloqueado, puede reevaluarse)'},{id:'RECHAZAR',texto:'Rechazar el lote'}]});
    cambio=true;
  }
  return cambio;
}

export function decidirLote(s,{lote:id,decision,motivo},{actor}){
  const l=s.lotes.find(x=>x.id===id);
  exigir(l,'Lote no encontrado.',{status:404});
  const p=producto(s,l.producto);
  const cerrarControl=()=>{const a=s.aprobaciones.find(x=>x.estado==='PENDIENTE'&&x.tipo==='LOTE'&&x.ref===l.id);if(a){a.estado='RESUELTA';a.decision={opcion:decision,texto:decision,motivo:motivo||'',por:actor,fecha:s.hoy};}};
  if(decision==='LIBERAR'){
    exigir(['EN_INSPECCION','RETENIDO'].includes(l.estado),`El lote ${l.id} no está pendiente de liberación.`);
    const listo=fechaResultados(s,l);
    exigir(s.hoy>=listo,`Aún no hay resultados: la inspección de ${p.corto} tarda ${p.liberacionDias} días (disponible el ${fd(s,listo)}).`,{regla:'Sin evidencia no se libera'});
    cerrarControl();
    cambiarEstadoLote(s,l,'LIBERADO',motivo||'Resultados conformes');sincronizarWMS(s);
    registrar(s,{agente:'QM',para:'A4',nivel:'autoriza',actor,titulo:`Lote ${l.id} liberado (${l.cajas} cajas de ${p.corto})`,detalle:motivo||'Resultados conformes.',regla:'CAL-04 Solo el Jefe de Calidad libera, con resultados.',datos:resultadosLote(l)});
    registrar(s,{agente:'A4',para:'A2',nivel:'ejecuta',actor:'Agente de Almacén',titulo:`WMS pasa ${l.cajas} cajas de ${p.corto} a disponible (${s.wms.palets.filter(x=>x.lote===l.id).length} paleta${s.wms.palets.filter(x=>x.lote===l.id).length>1?'s':''}, desde ${l.ubicacion})`,detalle:'El stock liberado ya puede prometerse, prepararse y despacharse.',
      regla:'ALM-02 Solo se prepara stock liberado, reservado, vigente y con el pago requerido.',datos:[['Lote',l.id,'WMS'],['Ubicación',l.ubicacion,'WMS'],['Vence',fd(s,l.vence),'PP']]});
    return;
  }
  const causa=texto(motivo,'Motivo',160);
  if(decision==='RECHAZAR'){
    exigir(l.estado!=='RECHAZADO','El lote ya está rechazado.');
    cerrarControl();
    cambiarEstadoLote(s,l,'RECHAZADO',causa);
    registrar(s,{agente:'QM',para:'A4',nivel:'rechaza',actor,titulo:`Lote ${l.id} rechazado`,detalle:causa,regla:'CAL-05 Un lote rechazado o retenido libera sus reservas y obliga a reprogramar.',datos:[['Cajas afectadas',l.cajas,'WMS'],['Ubicación',l.ubicacion,'WMS']]});
  }else{
    exigir(decision==='RETENER','Decisión de calidad inválida.');
    exigir(['LIBERADO','EN_INSPECCION'].includes(l.estado),'Ese lote no se puede retener.');
    cerrarControl();
    cambiarEstadoLote(s,l,'RETENIDO',causa);
    registrar(s,{agente:'QM',para:'A4',nivel:'ejecuta',actor,titulo:`Retención del lote ${l.id}`,detalle:causa,regla:'El lote retenido no se vende; puede reevaluarse y liberarse con resultados.',datos:[['Ubicación',l.ubicacion,'WMS']]});
  }
  revisarCompromisos(s,`Calidad ${decision==='RECHAZAR'?'rechazó':'retuvo'} el lote ${l.id}`);
}

// Rastreo hacia atrás (insumos, equipo, orden) y hacia adelante (clientes y documentos).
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
