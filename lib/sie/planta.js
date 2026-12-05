// A3 Producción, A4 Mantenimiento y activos, A5 Calidad.
import {sumarDias,suma,fd,producto,registrar,siguienteId,pedirAprobacion,exigir,numero,entero,texto,esFecha} from './base.js';
import {capacidad,fechasPlan} from './planeamiento.js';
import {revisarCompromisos} from './cambios.js';

export const materialesPara=(s,idProducto,cajas)=>producto(s,idProducto).bom.map(b=>{
  const m=s.materiales.find(x=>x.id===b.material),requerido=cajas*b.porCaja;
  return {id:m.id,nombre:m.nombre,unidad:m.unidad,porCaja:b.porCaja,requerido,stock:m.stock,falta:Math.max(0,requerido-m.stock)};
});

export const otPendiente=(s,pl)=>s.ordenesTrabajo.find(o=>s.activos.find(a=>a.id===o.activo)?.linea===pl.linea&&o.fecha<=pl.fecha&&['POR_APROBAR','PROGRAMADA','EJECUTADA'].includes(o.estado));
export const motivoOT=ot=>`${ot.id} (${ot.tipo.toLowerCase()}) sigue ${ot.estado==='EJECUTADA'?'sin el retorno a servicio de Calidad':ot.estado==='POR_APROBAR'?'sin aprobar':'sin ejecutar'}: la línea no puede declarar producción.`;

export function registrarProduccion(s,{plan:idPlan,cajas},{actor}){
  const pl=s.plan.find(x=>x.id===idPlan);
  exigir(pl,'Orden de producción no encontrada.',{status:404});
  exigir(pl.estado==='PROGRAMADO',`La orden ${pl.id} ya se registró.`);
  exigir(s.hoy>=pl.fecha,`La orden ${pl.id} está programada para el ${fd(s,pl.fecha)}: no se registra producción futura.`);
  const ot=otPendiente(s,pl);
  exigir(!ot,ot?motivoOT(ot):'',{regla:'Primero el mantenimiento y la conformidad de Calidad'});
  const cap=capacidad(s,pl),p=producto(s,pl.producto);
  const real=cajas===undefined||cajas===null||cajas===''?cap.efectiva:entero(cajas,'Cajas producidas',{min:0,max:cap.efectiva});
  const mats=materialesPara(s,pl.producto,real),faltan=mats.filter(m=>m.falta>0);
  exigir(!faltan.length,`Falta material para producir ${real} cajas: ${faltan.map(m=>`${m.nombre} (${m.falta} ${m.unidad})`).join(', ')}. Pide una orden de compra.`,{regla:'Sin material no se produce'});
  for(const m of mats)s.materiales.find(x=>x.id===m.id).stock-=m.requerido;
  const equipo=s.activos.find(a=>a.linea===pl.linea)?.id||null;
  let lote=null;
  if(real>0){
    lote={id:`LT-${pl.id.slice(3)}`,producto:pl.producto,almacen:p.frio?'ALM-FRIO':'ALM-HUA',cajas:real,estado:'EN_INSPECCION',producido:pl.fecha,vence:sumarDias(pl.fecha,p.vidaUtil),origen:pl.id,equipo};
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
  registrar(s,{agente:'A3',nivel:'ejecuta',actor,titulo:`${pl.id} registrada: ${real} cajas de ${p.corto}${lote?` · lote ${lote.id} en inspección`:''}`,
    detalle:lote?`Calidad puede decidir desde el ${fd(s,fechasPlan(s,pl).liberacion)}.`:'No hubo producción.',regla:'La producción registrada consume materiales y entra en inspección, no a disponible.',
    datos:[...mats.map(m=>[m.nombre,`-${m.requerido} ${m.unidad}`,'Consumo (MM)']),['Para pedidos previos',previos,'ERP'],['Capacidad efectiva',cap.efectiva,'PP'],['Equipo',equipo||'—','PM']]});
  revisarCompromisos(s,`La orden ${pl.id} produjo ${real} cajas`);
  return lote;
}

export function indicadoresActivo(a){
  const mtbf=a.horasOperacion/Math.max(1,a.fallas),mttr=a.horasReparacion/Math.max(1,a.fallas);
  return {mtbf:Math.round(mtbf*10)/10,mttr:Math.round(mttr*10)/10,disponibilidad:Math.round(mtbf/(mtbf+mttr)*1000)/10,
    uso:Math.round(a.condicion.valor/a.condicion.limite*100)};
}

export function registrarParada(s,{activo,horas,fecha,motivo},{actor}){
  const a=s.activos.find(x=>x.id===activo);
  exigir(a,'Activo no encontrado.',{status:404});
  exigir(a.linea,'Ese activo no pertenece a una línea de producción.');
  const dia=fecha||s.hoy;
  exigir(esFecha(dia)&&dia>=s.hoy,'La parada no puede ser anterior a hoy.');
  const h=numero(horas,'Horas de parada',{min:0.5,max:24}),causa=texto(motivo||'Falla del equipo','Motivo',120);
  const antes=s.plan.filter(x=>x.linea===a.linea&&x.fecha===dia&&x.estado==='PROGRAMADO').map(x=>({id:x.id,cap:capacidad(s,x)}));
  const aviso=siguienteId(s,'AVI'),ot={id:siguienteId(s,'OT'),activo:a.id,tipo:'CORRECTIVA',estado:'POR_APROBAR',fecha:dia,horas:h,aviso,repuesto:'Por confirmar'};
  s.ordenesTrabajo.push(ot);
  s.paradas.push({id:siguienteId(s,'PAR'),linea:a.linea,activo:a.id,fecha:dia,horas:h,tipo:'NO_PLANIFICADA',estado:'REAL',motivo:causa,ot:ot.id});
  a.fallas+=1;a.horasReparacion+=h;
  const efecto=antes.map(x=>{const n=capacidad(s,s.plan.find(y=>y.id===x.id));return [x.id,`${x.cap.efectiva} → ${n.efectiva} cajas`,'PP'];});
  registrar(s,{agente:'A4',nivel:'alerta',actor,titulo:`Parada no planificada: ${a.nombre}, ${h} h el ${fd(s,dia)}`,detalle:`${causa}. Aviso ${aviso} y orden ${ot.id} propuesta.`,
    regla:'La parada real reduce la capacidad de inmediato; lo prometido se vuelve a validar.',datos:[['Criticidad',a.criticidad,'PM'],...efecto]});
  pedirAprobacion(s,{agente:'A4',tipo:'OT',rol:'mantenimiento',ref:ot.id,titulo:`Aprobar ${ot.id} correctiva: ${a.nombre}`,detalle:`${causa}. Duración estimada ${h} h.`,regla:'La orden de trabajo y la ventana las aprueba Mantenimiento.',prioridad:'alta'});
  revisarCompromisos(s,`Parada no planificada de ${a.nombre.charAt(0).toLowerCase()+a.nombre.slice(1)} (${h} h)`);
}

export function decidirOT(s,aprobacion,decision,{motivo,actor}){
  const ot=s.ordenesTrabajo.find(x=>x.id===aprobacion.ref);
  ot.estado=decision==='APROBAR'?'PROGRAMADA':'RECHAZADA';
  registrar(s,{agente:'A4',nivel:decision==='APROBAR'?'autoriza':'rechaza',actor,titulo:`${ot.id} ${decision==='APROBAR'?'aprobada':'rechazada'}`,detalle:motivo,regla:'Mantenimiento decide el trabajo; Planeamiento lo calendariza.'});
}
export function cerrarOT(s,{ot:id},{actor}){
  const ot=s.ordenesTrabajo.find(x=>x.id===id);
  exigir(ot&&ot.estado==='PROGRAMADA','Solo se cierra una orden aprobada.');
  exigir(s.hoy>=ot.fecha,`La orden está programada para el ${fd(s,ot.fecha)}.`);
  ot.estado='EJECUTADA';
  registrar(s,{agente:'A4',nivel:'ejecuta',actor,titulo:`${ot.id} ejecutada`,detalle:'Falta la conformidad de Calidad para volver a servicio.',regla:'El retorno a servicio espera la aprobación de Calidad.'});
  pedirAprobacion(s,{agente:'A5',tipo:'REINICIO',rol:'calidad',ref:ot.id,titulo:`Autorizar retorno a servicio tras ${ot.id}`,detalle:'Verificar limpieza, sellado y parámetros antes de producir.',regla:'Sin conformidad de Calidad el equipo no vuelve a servicio.'});
}
export function decidirReinicio(s,aprobacion,decision,{motivo,actor}){
  const ot=s.ordenesTrabajo.find(x=>x.id===aprobacion.ref);
  ot.estado=decision==='APROBAR'?'CERRADA':'EJECUTADA';
  registrar(s,{agente:'A5',nivel:decision==='APROBAR'?'autoriza':'rechaza',actor,titulo:decision==='APROBAR'?`Retorno a servicio autorizado (${ot.id})`:`Retorno a servicio denegado (${ot.id})`,detalle:motivo,regla:'Calidad autoriza el retorno a servicio.'});
}

const RESULTADOS=[['Microbiológico','Conforme','Laboratorio (sintético)'],['Fisicoquímico','Conforme','Laboratorio (sintético)'],['Envase y sellado','Conforme','Inspección (sintético)']];

export function decidirLote(s,{lote:id,decision,motivo},{actor}){
  const l=s.lotes.find(x=>x.id===id);
  exigir(l,'Lote no encontrado.',{status:404});
  const p=producto(s,l.producto);
  if(decision==='LIBERAR'){
    exigir(['EN_INSPECCION','RETENIDO'].includes(l.estado),`El lote ${l.id} no está pendiente de liberación.`);
    const listo=sumarDias(l.producido,p.liberacionDias);
    exigir(s.hoy>=listo,`Aún no hay resultados: la inspección de ${p.corto} tarda ${p.liberacionDias} días (disponible el ${fd(s,listo)}).`,{regla:'Sin evidencia no se libera'});
    l.estado='LIBERADO';
    registrar(s,{agente:'A5',nivel:'autoriza',actor,titulo:`Lote ${l.id} liberado (${l.cajas} cajas de ${p.corto})`,detalle:motivo||'Resultados conformes.',regla:'Solo el Jefe de Calidad libera, con resultados.',datos:RESULTADOS});
    return;
  }
  const causa=texto(motivo,'Motivo',160);
  if(decision==='RECHAZAR'){
    exigir(l.estado!=='RECHAZADO','El lote ya está rechazado.');
    l.estado='RECHAZADO';
    registrar(s,{agente:'A5',nivel:'rechaza',actor,titulo:`Lote ${l.id} rechazado`,detalle:causa,regla:'Un lote rechazado no se reserva ni se despacha.',datos:[['Cajas afectadas',l.cajas,'WMS']]});
  }else{
    exigir(decision==='RETENER','Decisión de calidad inválida.');
    exigir(['LIBERADO','EN_INSPECCION'].includes(l.estado),'Ese lote no se puede retener.');
    l.estado='RETENIDO';
    registrar(s,{agente:'A5',nivel:'ejecuta',actor,titulo:`Retención preventiva del lote ${l.id}`,detalle:causa,regla:'El agente puede retener por precaución; liberar es decisión humana.'});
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
  return {lote:id,producto:p.nombre,estado:l.estado,cajas:l.cajas,producido:l.producido,vence:l.vence,almacen:l.almacen,
    origen:{orden:l.origen,equipo:l.equipo,paradas:s.paradas.filter(x=>x.fecha===l.producido&&x.linea===p.linea).map(x=>`${x.id} (${x.tipo.replace('_',' ').toLowerCase()}, ${x.horas} h)`),
      insumos:orden?p.bom.map(b=>({material:b.material,cantidad:(orden.producido||0)*b.porCaja})):[]},
    reservas:s.reservas.filter(r=>r.lote===id&&r.estado==='ACTIVA').map(r=>({caso:r.caso,cajas:r.cajas,tipo:r.tipo})),
    entregas};
}
