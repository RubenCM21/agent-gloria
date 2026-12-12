// A2 Planeamiento y producción: disponible para prometer (ATP), capacidad para prometer (CTP), alternativas, reservas y MRP.
import {sumarDias,siguienteHabil,diasEntre,suma,fd,producto,registrar,siguienteId,exigir} from './base.js';
import {elegirCamion,paradaDe} from './tms_plan.js';
import {arranqueLineaMin,RECETAS} from './planta_cfg.js';
import {lecheDisponibleDia,suministroEsperado,acopio} from './acopio.js';
import {absDeFecha as absFecha} from './reloj.js';

// Puntos de enlace con aps.js (propuestas de OP, reasignación, bloqueos y fallas): se registran al cargar aps.js y evitan dependencias circulares.
export const ganchosPlan={};
const ACTIVA=r=>r.estado==='ACTIVA';
export const reservadoEnLote=(s,idLote,excluirCaso=null)=>suma(s.reservas.filter(r=>ACTIVA(r)&&r.lote===idLote&&r.caso!==excluirCaso),r=>r.cajas);
export const reservadoEnPlan=(s,idPlan,excluirCaso=null)=>suma(s.reservas.filter(r=>ACTIVA(r)&&r.plan===idPlan&&r.caso!==excluirCaso),r=>r.cajas);

// Vida útil mínima que debe quedar el día de entrega (solo productos con política, p. ej. fresca ≥ 70 %).
export const diasMinimos=p=>Math.max(1,Math.ceil(p.vidaUtil*p.vidaMinPct/100));
export const cumpleVida=(p,lote,fecha)=>diasEntre(fecha,lote.vence)>=diasMinimos(p);

export function atp(s,idProducto,fecha,{almacen=null,excluirCaso=null}={}){
  const p=producto(s,idProducto);
  const principal=p.frio?'ALM-FRIO':'ALM-HUA';
  const lotes=s.lotes.filter(l=>l.producto===idProducto&&!['RECHAZADO','AGOTADO'].includes(l.estado)&&l.cajas>0&&l.almacen===(almacen||principal));
  const fisico=suma(lotes,l=>l.cajas);
  const retenido=suma(lotes.filter(l=>l.estado!=='LIBERADO'),l=>l.cajas);
  const liberados=lotes.filter(l=>l.estado==='LIBERADO');
  const detalle=liberados.map(l=>{
    const reservado=reservadoEnLote(s,l.id,excluirCaso),vida=cumpleVida(p,l,fecha);
    return {id:l.id,cajas:l.cajas,reservado,libre:vida?Math.max(0,l.cajas-reservado):0,vence:l.vence,cumpleVida:vida};
  }).sort((a,b)=>a.vence.localeCompare(b.vence));
    const sinVida=suma(detalle.filter(d=>!d.cumpleVida),d=>Math.max(0,d.cajas-d.reservado));
  // Un traslado ya comprometido desde ese almacén tampoco está disponible.
  let enTraslado=suma(s.reservas.filter(r=>ACTIVA(r)&&r.producto===idProducto&&r.origenAlmacen===(almacen||principal)&&r.caso!==excluirCaso),r=>r.cajas);
  for(const d of detalle){const n=Math.min(enTraslado,d.libre);d.libre-=n;d.reservado+=n;enTraslado-=n;}
  return {producto:idProducto,fecha,fisico,reservado:suma(detalle,d=>d.reservado),retenido,sinVida,disponible:suma(detalle,d=>d.libre),lotes:detalle};
}

// Horas útiles y cajas posibles de una orden antes de mirar los materiales.
export function horasDeParada(s,plan){
  if(plan.maquila)return 0;
  return Math.min(plan.horas+(plan.extraHoras||0),suma(s.paradas.filter(x=>x.linea===plan.linea&&x.fecha===plan.fecha&&x.estado!=='ANULADA'),x=>x.horas));
}
// Las horas extra y las de una máquina tercerizada suman a las del turno (ver terceros.js).
// Cada orden gasta el arranque de su ruta (calentamiento, llenado de tuberías, ciclo de esterilización) antes de que salga el primer producto.
export const arranqueHoras=plan=>arranqueLineaMin(plan.linea)/60;
const horasUtiles=(s,plan,parada=0)=>Math.max(0,plan.horas+(plan.extraHoras||0)-parada-arranqueHoras(plan));
// Una OP de cantidad fija (plan de 24 h) no pierde cajas por una parada de mantenimiento: la parada corre su inicio (ver mes.cronograma) y la OP termina más tarde.
const efectivaDe=(s,plan)=>Math.floor(horasUtiles(s,plan,plan.fija?0:horasDeParada(s,plan))*s.lineas.find(l=>l.id===plan.linea).velocidad+1e-9);

// Cuántas cajas permiten producir los materiales en cada orden, en orden de fecha: lo que ya hay, más lo que una compra
// abierta traerá hasta ese día, menos lo que consumen las órdenes anteriores.
export function balanceMateriales(s){
  const saldo=Object.fromEntries(s.materiales.map(m=>[m.id,m.stock]));
  const llegadas=[...s.compras.filter(c=>['ENVIADA','PARCIAL'].includes(c.estado)).map(c=>({material:c.material,eta:c.eta,cantidad:c.cantidad-c.aceptada,aplicada:false})),
    // Lo que está en inspección queda apto en minutos: cuenta para las órdenes de hoy en adelante, pero no es stock hasta que Calidad lo libere.
    ...s.materiales.flatMap(m=>(m.lotes||[]).filter(l=>l.estado==='EN_EVALUACION').map(l=>({material:m.id,eta:s.hoy,cantidad:l.cantidad,aplicada:false})))];
  const res=new Map(),lecheDia=new Map(),L='MAT-LECHE';
  const porCajaLeche=pl=>RECETAS[pl.producto].componentes.find(c=>c.material===L).porCaja;
  // Leche de un día: la apta y los viajes de ese día (hoy) o lo que el acopio programará para las órdenes (otros días), menos lo que ya necesitan las órdenes en marcha.
  const lecheDe=fecha=>{
    if(!lecheDia.has(fecha)){
      const dia=fecha<s.hoy?s.hoy:fecha;
      let v=dia===s.hoy?lecheDisponibleDia(s,dia,absFecha(s,dia,22*60)):Math.floor(suministroEsperado(s)/1.05)+(acopio(s).externas.map(i=>acopio(s).viajes.find(x=>x.id===i)).filter(x=>x&&x.fecha===dia).reduce((q,x)=>q+x.litros,0));
      for(const x of s.plan.filter(y=>y.estado==='PROGRAMADO'&&y.iniciada&&(y.fecha<=dia&&(dia===s.hoy||y.fecha===dia))))v-=Math.max(0,(x.q??0)*porCajaLeche(x)-(x.consumido?.[L]||0));
      lecheDia.set(fecha,Math.max(0,v));
    }
    return lecheDia.get(fecha);
  };
  for(const pl of [...s.plan].filter(x=>x.estado==='PROGRAMADO'&&!x.maquila).sort((a,b)=>a.fecha.localeCompare(b.fecha)||a.id.localeCompare(b.id))){
    for(const l of llegadas)if(!l.aplicada&&l.eta<=pl.fecha){saldo[l.material]=(saldo[l.material]||0)+l.cantidad;l.aplicada=true;}
    const p=producto(s,pl.producto);
    if(pl.iniciada){
      // Una orden en marcha ya tiene sus cajas fijas: solo le falta consumir lo que aún no consumió.
      for(const b of p.bom)if(b.material!==L)saldo[b.material]=(saldo[b.material]||0)-Math.max(0,(pl.q||0)*b.porCaja-(pl.consumido?.[b.material]||0));
      res.set(pl.id,{porMaterial:pl.q||0,qPlan:pl.q||0,limitante:null});continue;
    }
    let max=efectivaDe(s,pl),limitante=null;
    for(const b of p.bom){
      const disp=b.material===L?lecheDe(pl.fecha):(saldo[b.material]||0),posible=Math.floor(disp/b.porCaja);
      if(posible<max){max=posible;limitante=b.material;}
    }
    // Lo que la orden realmente va a fabricar (y a consumir) es su cantidad programada, no toda su capacidad.
    const q=pl.cantidad!==undefined&&pl.cantidad!==null?Math.min(max,Math.max(pl.cantidad,(pl.comprometido||0)+reservadoEnPlan(s,pl.id))):max;
    for(const b of p.bom){if(b.material===L)lecheDia.set(pl.fecha<s.hoy?s.hoy:pl.fecha,Math.max(0,lecheDe(pl.fecha)-q*b.porCaja));else saldo[b.material]=(saldo[b.material]||0)-q*b.porCaja;}
    res.set(pl.id,{porMaterial:max,qPlan:q,limitante});
  }
  return res;
}

export function capacidad(s,plan,balance=null){
  if(plan.maquila){
    // Producción tercerizada: la capacidad es lo contratado al proveedor; no usa líneas, paradas ni insumos de la planta.
    const q=plan.maquila.cajas,reservado=reservadoEnPlan(s,plan.id);
    return {plan:plan.id,linea:plan.linea,velocidad:null,horas:0,horasParada:0,nominal:q,efectiva:q,porMaterial:q,limitante:null,producible:q,qPlan:q,cantidad:q,comprometido:plan.comprometido||0,reservado,libre:q-(plan.comprometido||0)-reservado,paradas:[],maquila:plan.maquila.proveedor};
  }
  const linea=s.lineas.find(l=>l.id===plan.linea);
  const paradas=s.paradas.filter(x=>x.linea===plan.linea&&x.fecha===plan.fecha&&x.estado!=='ANULADA');
  const horasParada=horasDeParada(s,plan);
  const horasTotales=plan.horas+(plan.extraHoras||0);
  const nominal=Math.floor(horasUtiles(s,plan)*linea.velocidad+1e-9),efectiva=plan.fija?nominal:Math.floor(horasUtiles(s,plan,horasParada)*linea.velocidad+1e-9);
  const m=(balance||balanceMateriales(s)).get(plan.id);
  const porMaterial=m?m.porMaterial:efectiva;
  // Una orden de cantidad fija (plan de 24 h: OP de pedido de cliente u OP libre) no ofrece más que su cantidad programada, aunque la línea pudiera hacer más.
  const reservado=reservadoEnPlan(s,plan.id),producible=Math.min(efectiva,porMaterial,plan.fija?Math.max(plan.cantidad??0,(plan.comprometido||0)+reservado):Infinity),qPlan=m?.qPlan??producible;
  return {plan:plan.id,linea:linea.id,velocidad:linea.velocidad,horas:horasTotales,horasParada,nominal,efectiva,porMaterial,limitante:m?.limitante||null,producible,qPlan,cantidad:plan.cantidad??null,
    comprometido:plan.comprometido,reservado,libre:producible-plan.comprometido-reservado,paradas:paradas.map(x=>x.id)};
}
// Fecha en que la producción de un plan queda liberada y fecha más temprana en que puede entregarse.
export function fechasPlan(s,plan){
  const p=producto(s,plan.producto);
  // Una fabricación tercerizada cuenta desde el día en que el lote llega a planta (no desde que el proveedor empieza).
  const liberacion=sumarDias(plan.maquila?.llegada||plan.fecha,p.liberacionDias);
  return {liberacion,entrega:siguienteHabil(sumarDias(liberacion,1))};
}

function repartirStock(lotes,cajas){
  const piezas=[];let falta=cajas;
  for(const l of lotes){if(!falta)break;const n=Math.min(falta,l.libre);if(n>0){piezas.push({origen:'STOCK',ref:l.id,cajas:n});falta-=n;}}
  return piezas;
}

// Cobertura de un pedido: qué sale del stock en la fecha pedida y qué debe venir de producción u otro almacén.
export function cobertura(s,lineas,fecha,casoId=null,opts={}){
  // El balance de materiales no cambia dentro de esta consulta: se calcula una vez, no por cada orden y línea.
  let bal=null;const balance=()=>bal||(bal=balanceMateriales(s));
  return lineas.map(l=>{
    const disp=atp(s,l.producto,fecha,{excluirCaso:casoId});
    const deStock=Math.min(l.cajas,disp.disponible);
    let falta=l.cajas-deStock;
    const futuro=[];
    // Un producto perecible (fresca) no se toma de una OP tan temprana que llegue al cliente sin la vida útil mínima.
    const pr=producto(s,l.producto),vidaOk=x=>!pr.vidaMinPct||diasEntre(fecha>fechasPlan(s,x).entrega?fecha:fechasPlan(s,x).entrega,sumarDias(x.fecha,pr.vidaUtil))>=diasMinimos(pr);
    const fuentes=[
      ...s.plan.filter(x=>x.producto===l.producto&&x.estado==='PROGRAMADO'&&vidaOk(x)).map(x=>{
        const c=capacidad(s,x,balance()),propio=suma(s.reservas.filter(r=>ACTIVA(r)&&r.plan===x.id&&r.caso===casoId),r=>r.cajas);
        return {origen:'PRODUCCION',ref:x.id,libre:Math.max(0,c.libre+propio),fecha:fechasPlan(s,x).entrega,capacidad:c};
      }),
      ...s.almacenes.filter(a=>a.trasladoDias).map(a=>({origen:'TRANSFERENCIA',ref:a.id,libre:atp(s,l.producto,sumarDias(fecha,a.trasladoDias),{almacen:a.id,excluirCaso:casoId}).disponible,fecha:siguienteHabil(sumarDias(s.hoy,a.trasladoDias+1))}))
    ].filter(f=>f.libre>0).sort((a,b)=>a.fecha.localeCompare(b.fecha));
    for(const f of fuentes){if(!falta)break;const n=Math.min(falta,f.libre);futuro.push({origen:f.origen,ref:f.ref,cajas:n,fecha:f.fecha});falta-=n;}
    // Lotes en cuarentena normal: suministro futuro previsto (nunca inventario actual). Solo cuando la política lo pide o la incidencia lo necesita.
    if(falta>0&&opts.cuarentena){
      const lotes=s.lotes.filter(x=>x.producto===l.producto&&x.estado==='EN_INSPECCION'&&x.cajas>0&&x.calidad?.ruta!=='EXTRA'&&x.fase!=='INSPECCION'&&x.almacen===(producto(s,l.producto).frio?'ALM-FRIO':'ALM-HUA'));
      for(const x of lotes){
        if(!falta)break;
        const lib=ganchosPlan.fechaLiberacion?.(s,x)||sumarDias(x.producido,producto(s,l.producto).liberacionDias),f=siguienteHabil(sumarDias(lib>s.hoy?lib:s.hoy,1));
        const libre=Math.max(0,x.cajas-reservadoEnLote(s,x.id,casoId)),n=Math.min(falta,libre);
        if(n>0){futuro.push({origen:'CUARENTENA',ref:x.id,cajas:n,fecha:f});falta-=n;}
      }
      futuro.sort((a,b)=>a.fecha.localeCompare(b.fecha));
    }
    // Producción adicional que Planeamiento puede programar (CTP): se propone sin comprometer nada hasta que el cliente acepte.
    if(falta>0&&opts.propuestas&&ganchosPlan.ctp){
      const pr=ganchosPlan.ctp(s,l.producto,falta,{fechaMax:fecha,caso:casoId});
      if(pr?.ok){futuro.push({origen:'PROPUESTA',ref:'PROP-OP',cajas:falta,fecha:pr.entrega,plan:pr});falta=0;}
    }
    return {producto:l.producto,pedido:l.cajas,atp:disp,deStock,faltante:l.cajas-deStock,futuro,sinCobertura:falta,piezasStock:repartirStock(disp.lotes,deStock)};
  });
}

// Alternativas para el cliente. Una entrega = {fecha, lineas:[{producto,cajas,piezas:[{origen,ref,cajas}]}]}
const piezaDe=({origen,ref,cajas,plan})=>({origen,ref,cajas,...(plan?{plan}:{})});
// Líneas que pueden salir en una fecha: stock con vida útil suficiente + producción o traslado que llega a tiempo.
function lineasEn(cob,fecha){
  return cob.map(c=>{
    const piezas=[...c.piezasStock,...c.futuro.filter(f=>f.fecha<=fecha).map(piezaDe)];
    return {producto:c.producto,cajas:suma(piezas,p=>p.cajas),piezas};
  }).filter(l=>l.cajas>0);
}
export function alternativas(s,lineas,fecha,casoId=null,opts={}){
  const cob=cobertura(s,lineas,fecha,casoId,opts);
  const sinCobertura=cob.filter(c=>c.sinCobertura>0).map(c=>({producto:c.producto,cajas:c.sinCobertura}));
  const tarde=cob.flatMap(c=>c.futuro.filter(f=>f.fecha>fecha).map(f=>({...f,producto:c.producto})));
  const primera=lineasEn(cob,fecha);
  const dependeDeFuturo=cob.some(c=>c.futuro.some(f=>f.fecha<=fecha));
  const opciones=[];
  const letra=()=>String.fromCharCode(65+opciones.length);
  if(!tarde.length&&!sinCobertura.length){
    opciones.push({id:'A',titulo:'Entrega completa en la fecha pedida',tipo:'COMPLETA',entregas:[{fecha,lineas:primera}],requierePlaneamiento:dependeDeFuturo,
      sustento:dependeDeFuturo?'Incluye producción o traslado que llega antes de la fecha; se verificó capacidad, mantenimiento y materiales.':'Todo sale de lotes liberados, no comprometidos y con vida útil suficiente.'});
    return {cobertura:cob,opciones,sinCobertura};
  }
  if(tarde.length&&!sinCobertura.length){
    const fechaResto=tarde.map(f=>f.fecha).sort().at(-1);
    const resto=cob.map(c=>{const piezas=c.futuro.filter(f=>f.fecha>fecha).map(piezaDe);return {producto:c.producto,cajas:suma(piezas,p=>p.cajas),piezas};}).filter(l=>l.cajas>0);
    if(primera.length)opciones.push({id:letra(),titulo:'Dos entregas: lo disponible ahora y el resto después',tipo:'PARCIAL',requierePlaneamiento:true,
      entregas:[{fecha,lineas:primera},{fecha:fechaResto,lineas:resto}],sustento:`El resto depende de producción liberada por Calidad o de un traslado; no antes del ${fd(s,fechaResto)}.`});
    // Todo junto más tarde: se recalcula en esa fecha (el stock de hoy debe seguir teniendo vida útil).
    const despues=cobertura(s,lineas,fechaResto,casoId,opts);
    if(despues.every(c=>!c.sinCobertura&&c.futuro.every(f=>f.fecha<=fechaResto)))opciones.push({id:letra(),titulo:'Todo junto en una sola entrega, más tarde',tipo:'COMPLETA_DESPUES',requierePlaneamiento:true,
      entregas:[{fecha:fechaResto,lineas:lineasEn(despues,fechaResto)}],sustento:'Una sola descarga; el cliente espera hasta que todo esté liberado.'});
  }
  if(primera.length)opciones.push({id:letra(),titulo:'Solo lo disponible en la fecha pedida',tipo:'SOLO_STOCK',requierePlaneamiento:true,
    entregas:[{fecha,lineas:primera}],sustento:'Reduce el pedido; el faltante no queda comprometido.'});
  return {cobertura:cob,opciones,sinCobertura};
}

// Revisa, con datos, que cada pieza de una alternativa se pueda cumplir: lote liberado y vigente, capacidad libre
// (con la parada y los materiales descontados) y que Calidad libere a tiempo. Sin esto no se ofrece.
export function verificaciones(s,opcion,casoId=null){
  const lista=[];
  for(const e of opcion.entregas)for(const l of e.lineas){
    const p=producto(s,l.producto);
    for(const pz of l.piezas){
      if(pz.origen==='STOCK'){
        const lote=s.lotes.find(x=>x.id===pz.ref);
        lista.push({nombre:`Lote ${pz.ref}`,ok:!!lote&&lote.estado==='LIBERADO'&&cumpleVida(p,lote,e.fecha),detalle:`${pz.cajas} cajas de ${p.corto}: liberado, vence ${lote?fd(s,lote.vence):'—'}`});
      }else if(pz.origen==='PRODUCCION'){
        const pl=s.plan.find(x=>x.id===pz.ref),cap=capacidad(s,pl),propio=suma(s.reservas.filter(r=>ACTIVA(r)&&r.plan===pl.id&&r.caso===casoId),r=>r.cajas),libre=cap.libre+propio,fx=fechasPlan(s,pl);
        lista.push({nombre:`Orden ${pl.id}`,ok:libre>=pz.cajas,detalle:`Libre ${libre} de ${cap.producible} cajas; parada de ${cap.horasParada} h descontada; materiales alcanzan para ${cap.porMaterial}`});
        lista.push({nombre:`Calidad libera ${pl.id}`,ok:fx.entrega<=e.fecha,detalle:`Se produce ${fd(s,pl.fecha)}, se libera ${fd(s,fx.liberacion)}, entrega desde ${fd(s,fx.entrega)}`});
      }else if(pz.origen==='PROPUESTA'){
        const v=ganchosPlan.validarPlan?.(s,pz,e.fecha)||{ok:false,detalle:'Planeamiento no pudo calcular la producción adicional'};
        lista.push({nombre:'Producción adicional (propuesta)',ok:v.ok,detalle:v.detalle});
      }else if(pz.origen==='CUARENTENA'){
        const lote=s.lotes.find(x=>x.id===pz.ref);
        lista.push({nombre:`Lote en cuarentena ${pz.ref}`,ok:!!lote&&lote.estado==='EN_INSPECCION'&&cumpleVida(p,lote,e.fecha),detalle:`${pz.cajas} cajas de ${p.corto}: se consideran solo si Calidad lo libera antes del ${fd(s,e.fecha)}`});
      }else{
        const f=s.almacenes.find(a=>a.id===pz.ref);
        lista.push({nombre:`Traslado desde ${f?.nombre||pz.ref}`,ok:!!f?.trasladoDias&&siguienteHabil(sumarDias(s.hoy,f.trasladoDias+1))<=e.fecha,detalle:`${pz.cajas} cajas; llega ${f?fd(s,siguienteHabil(sumarDias(s.hoy,f.trasladoDias+1))):'—'}`});
      }
    }
  }
  // Transporte: el TMS evalúa la entrega con la flota y el personal de ese día y la red vial, sin reservar ni contratar nada todavía.
  const c=casoId?s.casos.find(x=>x.id===casoId):null;
  if(c)opcion.entregas.forEach((e,i)=>lista.push(verificacionTransporte(s,c,e,i+1)));
  return lista;
}
export function verificacionTransporte(s,c,e,n){
  // El TMS aplica su política (hora y frío → espacio y peso → camión con pedidos más cercano → camión sin pedidos → externo) sin reservar nada todavía.
  const p=paradaDe(s,c,{n,fecha:e.fecha,lineas:e.lineas,ventana:c.ventanasEntrega?.[n]||null},e.lineas.map(l=>({producto:l.producto,cajas:l.cajas})));
  const el=elegirCamion(s,{fecha:e.fecha,parada:p,permitirExterno:true});
  const o=el.ok?el.opcion:null,base=o?absFecha(s,e.fecha,0):0,fin=o?o.tl.plan.find(x=>x.parada===p.id)?.fin:null;
  const hm=m=>`${String(Math.floor(m/60)%24).padStart(2,'0')}:${String(Math.round(m)%60).padStart(2,'0')}`;
  return {nombre:`Transporte ${fd(s,e.fecha)}`,ok:el.ok,tipo:el.tipo||null,vehiculo:el.vehiculo||null,viaje:el.viaje||null,externo:el.tipo==='EXTERNO',
    detalle:el.ok?`${el.tipo==='CONSOLIDA'?`${el.vehiculo} ya sale ese día (${el.viaje}) y tiene espacio; su entrega más cercana está a ${el.distanciaKm} km`:el.tipo==='VACIO'?`${el.vehiculo}, sin otros pedidos en esa ventana`:`ningún camión propio cubre esa ventana: se contrataría un camión externo (gasto extra S/ ${o.costo.externo})`}; sale ${hm(o.tl.salidaAbs-base)} y termina ${fin?hm(fin-base):'—'}, dentro de la ventana ${p.ventana.desde}–${p.ventana.hasta}; aún no se reserva nada: el espacio se reserva al registrar el pedido`
      :`ningún vehículo con conductor y auxiliares llega dentro de la ventana${(()=>{const d=el.descartes.find(x=>x.paso>1)||el.descartes[0];return d?` (${d.vehiculo}: ${d.motivo})`:'';})()}`};
}
export function reservar(s,casoId,opcion,{tipo='TEMPORAL'}={}){
  liberarReservas(s,casoId,'Se reemplaza la reserva');
  const vence=tipo==='TEMPORAL'?sumarDias(s.hoy,s.politicas.reservaDias):null;
  opcion.entregas.forEach((e,i)=>e.lineas.forEach(l=>l.piezas.forEach(pz=>{
    // Una propuesta de OP queda registrada (PROP-OP-nnn) al reservarla: sin consumir materiales ni comprometer máquinas.
    const prop=pz.origen==='PROPUESTA'?ganchosPlan.registrarPropuesta?.(s,{caso:casoId,entrega:i+1,producto:l.producto,cajas:pz.cajas,plan:pz.plan,fecha:e.fecha}):null;
    s.reservas.push({id:siguienteId(s,'RES'),caso:casoId,entrega:i+1,producto:l.producto,lote:pz.origen==='STOCK'||pz.origen==='CUARENTENA'?pz.ref:null,plan:pz.origen==='PRODUCCION'?pz.ref:null,prop:prop||null,
      origenAlmacen:pz.origen==='TRANSFERENCIA'?pz.ref:null,cajas:pz.cajas,tipo,vence,estado:'ACTIVA',...(pz.origen==='CUARENTENA'?{desdePlan:'CUARENTENA'}:{})});
  })));
}
export function liberarReservas(s,casoId,motivo){
  let n=0;
  for(const r of s.reservas)if(r.caso===casoId&&r.estado==='ACTIVA'){r.estado='LIBERADA';r.motivo=motivo;n+=r.cajas;}
  ganchosPlan.descartarPropuestas?.(s,casoId,motivo);
  return n;
}
// Al confirmarse el pedido, las propuestas de OP se revalidan y pasan a ser órdenes firmes antes de volver firmes las reservas.
export function hacerFirmes(s,casoId){
  ganchosPlan.firmarPropuestas?.(s,casoId);
  for(const r of s.reservas)if(r.caso===casoId&&r.estado==='ACTIVA'){r.tipo='FIRME';r.vence=null;}
}

// Un lote sirve a una reserva si está liberado, o si es la producción esperada que todavía está en inspección.
export function loteSirve(s,r){
  const l=s.lotes.find(x=>x.id===r.lote);
  if(!l||['RECHAZADO','RETENIDO'].includes(l.estado))return false;
  if(l.estado==='EN_INSPECCION'&&!r.desdePlan)return false;
  if(l.estado==='EN_INSPECCION'&&(l.calidad?.ruta==='EXTRA'||l.fase==='INSPECCION')&&r.desdePlan==='CUARENTENA')return false;
  return l.cajas>=reservadoEnLote(s,r.lote);
}
// Verifica que las reservas de un caso sigan siendo reales (lote liberado, plan con capacidad).
export function reservasValidas(s,casoId){
  const problemas=[];
  const propias=s.reservas.filter(r=>r.caso===casoId&&r.estado==='ACTIVA');
  for(const r of propias){
    if(r.lote){
      if(!loteSirve(s,r))problemas.push(`El lote ${r.lote} ya no cubre ${r.cajas} cajas.`);
    }else if(r.plan){
      const pl=s.plan.find(x=>x.id===r.plan);
      if(!pl||pl.estado!=='PROGRAMADO'||capacidad(s,pl).libre<0)problemas.push(`La orden ${r.plan} ya no tiene capacidad para ${r.cajas} cajas.`);
    }else if(r.prop){
      const v=ganchosPlan.validarPropuesta?.(s,r.prop);
      if(v&&!v.ok)problemas.push(`${r.prop}: ${v.detalle}`);
    }
  }
  return {valido:problemas.length===0&&propias.length>0,problemas,cajas:suma(propias,r=>r.cajas)};
}

// MRP: necesidad neta por material según las órdenes programadas dentro del horizonte de reposición.
// Las órdenes crecen solas hasta cubrir lo que se les asignó (pedidos y reservas), sin pasar de su capacidad: la leche y los insumos se piden sobre esa cantidad.
export function ajustarCantidades(s){
  let cambio=false;
  for(const pl of s.plan.filter(x=>x.estado==='PROGRAMADO'&&!x.iniciada&&x.cantidad!==undefined&&x.cantidad!==null)){
    const peg=(pl.comprometido||0)+reservadoEnPlan(s,pl.id);
    if(peg>pl.cantidad){pl.cantidad=peg;cambio=true;}
  }
  return cambio;
}
export function mrp(s){
  const limite=sumarDias(s.hoy,s.politicas.horizonteMrpDias),bal=balanceMateriales(s);
  return s.materiales.map(m=>{
    let bruta=0;
    for(const pl of s.plan.filter(x=>x.estado==='PROGRAMADO'&&!x.maquila&&x.fecha<=limite)){
      const p=producto(s,pl.producto),b=p.bom.find(x=>x.material===m.id);
      if(b){
        const q=pl.iniciada?(pl.q||0):(bal.get(pl.id)?.qPlan??capacidad(s,pl,bal).qPlan);
        bruta+=Math.max(0,q*b.porCaja-(pl.consumido?.[m.id]||0));
      }
    }
    const porRecibir=suma(s.compras.filter(c=>c.material===m.id&&!['RECIBIDA','ANULADA'].includes(c.estado)),c=>c.cantidad-(c.aceptada||0))+suma((m.lotes||[]).filter(l=>l.estado==='EN_EVALUACION'),l=>l.cantidad);
    const proyectado=m.stock+porRecibir-bruta;
    const neta=Math.max(0,bruta+m.reorden-m.stock-porRecibir);
    // La leche cruda no se compra con una orden: llega por el acopio (ver acopio.js); aquí solo se muestra la necesidad.
    const leche=m.id==='MAT-LECHE';
    return {id:m.id,nombre:m.nombre,unidad:m.unidad,stock:m.stock,bruta,porRecibir,proyectado,reorden:m.reorden,neta,
      sugerido:!leche&&proyectado<m.reorden?Math.max(m.loteCompra,neta):0,proveedor:m.proveedor,precio:m.precio,plazoDias:m.plazoDias};
  });
}

export function explicarCobertura(s,casoId,cob){
  for(const c of cob){
    const p=producto(s,c.producto),a=c.atp;
    registrar(s,{caso:casoId,agente:'A2',nivel:'consulta',
      titulo:c.faltante?`Faltan ${c.faltante} cajas de ${p.corto} para la fecha pedida`:`Hay stock para ${c.pedido} cajas de ${p.corto}`,
      detalle:`Disponible para prometer = físico − reservado − retenido${p.vidaMinPct?' − sin vida útil':''}.`,
      regla:p.vidaMinPct?`Solo lotes liberados, no comprometidos y con al menos ${p.vidaMinPct} % de vida útil el día de entrega.`:'Solo lotes liberados y no comprometidos.',
      datos:[['Físico',a.fisico,'WMS'],['Reservado por otros',a.reservado,'ERP'],['En inspección',a.retenido,'QM'],...(p.vidaMinPct?[['Sin vida útil suficiente',a.sinVida,'QM']]:[]),
        ['Disponible',a.disponible,'Cálculo'],['Pedido',c.pedido,'Cliente'],['Cobertura',`${Math.round(c.deStock/c.pedido*1000)/10} %`,'Cálculo']]});
    for(const f of c.futuro.filter(x=>x.origen==='PRODUCCION')){
      const pl=s.plan.find(x=>x.id===f.ref),cap=capacidad(s,pl),fx=fechasPlan(s,pl);
      if(cap.horasParada)registrar(s,{caso:casoId,agente:'PM',nivel:'alerta',titulo:`La parada reduce la corrida ${pl.id} de ${cap.nominal} a ${cap.efectiva} cajas`,
        detalle:'La parada se descuenta antes de prometer cualquier fecha.',regla:'Una parada planificada o real entra al calendario antes de prometer.',
        datos:[['Horas de turno',cap.horas,'PP'],['Horas de parada',cap.horasParada,'PM'],['Cajas por hora',cap.velocidad,'PP'],['Capacidad efectiva',cap.efectiva,'Cálculo']]});
      registrar(s,{caso:casoId,agente:'A2',nivel:'consulta',titulo:`${pl.id} puede aportar ${f.cajas} cajas de ${p.corto}`,
        detalle:`Se produce el ${fd(s,pl.fecha)}, Calidad libera el ${fd(s,fx.liberacion)} y se entrega desde el ${fd(s,fx.entrega)}.`,
        regla:'Lo producido no es disponible hasta que Calidad lo libera.',
        datos:[['Capacidad efectiva',cap.efectiva,'PP'],['Ya comprometido',cap.comprometido,'ERP'],['Libre antes de este pedido',cap.efectiva-cap.comprometido,'Cálculo'],
          ['Sin descontar la parada',cap.nominal-cap.comprometido,'Comparación']]});
    }
    exigir(c.faltante===0||c.futuro.length>0||c.sinCobertura===c.faltante,'Cobertura inconsistente.');
  }
}
