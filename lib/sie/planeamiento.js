// A2 Planeamiento y producción: disponible para prometer (ATP), capacidad para prometer (CTP), alternativas, reservas y MRP.
import {sumarDias,siguienteHabil,diasEntre,suma,fd,producto,registrar,siguienteId,exigir} from './base.js';
import {evaluarEntrega} from './tms_plan.js';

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
  return Math.min(plan.horas+(plan.extraHoras||0),suma(s.paradas.filter(x=>x.linea===plan.linea&&x.fecha===plan.fecha&&x.estado!=='ANULADA'),x=>x.horas));
}
// Las horas extra y las de una máquina tercerizada suman a las del turno (ver terceros.js).
const efectivaDe=(s,plan)=>(plan.horas+(plan.extraHoras||0)-horasDeParada(s,plan))*s.lineas.find(l=>l.id===plan.linea).velocidad;

// Cuántas cajas permiten producir los materiales en cada orden, en orden de fecha: lo que ya hay, más lo que una compra
// abierta traerá hasta ese día, menos lo que consumen las órdenes anteriores.
export function balanceMateriales(s){
  const saldo=Object.fromEntries(s.materiales.map(m=>[m.id,m.stock]));
  const llegadas=s.compras.filter(c=>['ENVIADA','PARCIAL'].includes(c.estado)).map(c=>({material:c.material,eta:c.eta,cantidad:c.cantidad-c.aceptada,aplicada:false}));
  const res=new Map();
  for(const pl of [...s.plan].filter(x=>x.estado==='PROGRAMADO').sort((a,b)=>a.fecha.localeCompare(b.fecha)||a.id.localeCompare(b.id))){
    for(const l of llegadas)if(!l.aplicada&&l.eta<=pl.fecha){saldo[l.material]=(saldo[l.material]||0)+l.cantidad;l.aplicada=true;}
    const p=producto(s,pl.producto);
    let max=efectivaDe(s,pl),limitante=null;
    for(const b of p.bom){const posible=Math.floor((saldo[b.material]||0)/b.porCaja);if(posible<max){max=posible;limitante=b.material;}}
    for(const b of p.bom)saldo[b.material]=(saldo[b.material]||0)-max*b.porCaja;
    res.set(pl.id,{porMaterial:max,limitante});
  }
  return res;
}

export function capacidad(s,plan,balance=null){
  const linea=s.lineas.find(l=>l.id===plan.linea);
  const paradas=s.paradas.filter(x=>x.linea===plan.linea&&x.fecha===plan.fecha&&x.estado!=='ANULADA');
  const horasParada=horasDeParada(s,plan);
  const horasTotales=plan.horas+(plan.extraHoras||0);
  const nominal=horasTotales*linea.velocidad,efectiva=(horasTotales-horasParada)*linea.velocidad;
  const m=(balance||balanceMateriales(s)).get(plan.id);
  const porMaterial=m?m.porMaterial:efectiva;
  const reservado=reservadoEnPlan(s,plan.id),producible=Math.min(efectiva,porMaterial);
  return {plan:plan.id,linea:linea.id,velocidad:linea.velocidad,horas:horasTotales,horasParada,nominal,efectiva,porMaterial,limitante:m?.limitante||null,producible,
    comprometido:plan.comprometido,reservado,libre:producible-plan.comprometido-reservado,paradas:paradas.map(x=>x.id)};
}
// Fecha en que la producción de un plan queda liberada y fecha más temprana en que puede entregarse.
export function fechasPlan(s,plan){
  const p=producto(s,plan.producto);
  const liberacion=sumarDias(plan.fecha,p.liberacionDias);
  return {liberacion,entrega:siguienteHabil(sumarDias(liberacion,1))};
}

function repartirStock(lotes,cajas){
  const piezas=[];let falta=cajas;
  for(const l of lotes){if(!falta)break;const n=Math.min(falta,l.libre);if(n>0){piezas.push({origen:'STOCK',ref:l.id,cajas:n});falta-=n;}}
  return piezas;
}

// Cobertura de un pedido: qué sale del stock en la fecha pedida y qué debe venir de producción u otro almacén.
export function cobertura(s,lineas,fecha,casoId=null){
  return lineas.map(l=>{
    const disp=atp(s,l.producto,fecha,{excluirCaso:casoId});
    const deStock=Math.min(l.cajas,disp.disponible);
    let falta=l.cajas-deStock;
    const futuro=[];
    const fuentes=[
      ...s.plan.filter(x=>x.producto===l.producto&&x.estado==='PROGRAMADO').map(x=>{
        const c=capacidad(s,x),propio=suma(s.reservas.filter(r=>ACTIVA(r)&&r.plan===x.id&&r.caso===casoId),r=>r.cajas);
        return {origen:'PRODUCCION',ref:x.id,libre:Math.max(0,c.libre+propio),fecha:fechasPlan(s,x).entrega,capacidad:c};
      }),
      ...s.almacenes.filter(a=>a.trasladoDias).map(a=>({origen:'TRANSFERENCIA',ref:a.id,libre:atp(s,l.producto,sumarDias(fecha,a.trasladoDias),{almacen:a.id,excluirCaso:casoId}).disponible,fecha:siguienteHabil(sumarDias(s.hoy,a.trasladoDias+1))}))
    ].filter(f=>f.libre>0).sort((a,b)=>a.fecha.localeCompare(b.fecha));
    for(const f of fuentes){if(!falta)break;const n=Math.min(falta,f.libre);futuro.push({origen:f.origen,ref:f.ref,cajas:n,fecha:f.fecha});falta-=n;}
    return {producto:l.producto,pedido:l.cajas,atp:disp,deStock,faltante:l.cajas-deStock,futuro,sinCobertura:falta,piezasStock:repartirStock(disp.lotes,deStock)};
  });
}

// Alternativas para el cliente. Una entrega = {fecha, lineas:[{producto,cajas,piezas:[{origen,ref,cajas}]}]}
const piezaDe=({origen,ref,cajas})=>({origen,ref,cajas});
// Líneas que pueden salir en una fecha: stock con vida útil suficiente + producción o traslado que llega a tiempo.
function lineasEn(cob,fecha){
  return cob.map(c=>{
    const piezas=[...c.piezasStock,...c.futuro.filter(f=>f.fecha<=fecha).map(piezaDe)];
    return {producto:c.producto,cajas:suma(piezas,p=>p.cajas),piezas};
  }).filter(l=>l.cajas>0);
}
export function alternativas(s,lineas,fecha,casoId=null){
  const cob=cobertura(s,lineas,fecha,casoId);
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
    const despues=cobertura(s,lineas,fechaResto,casoId);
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
  const r=evaluarEntrega(s,{lineas:e.lineas.map(l=>({producto:l.producto,cajas:l.cajas})),cliente:c.cliente,fecha:e.fecha,ventana:c.ventanasEntrega?.[n]||null,idPseudo:`COT-${c.id}-${n}`});
  const o=r.opcion,llegada=o?.llegadas?.[0];
  return {nombre:`Transporte ${fd(s,e.fecha)}`,ok:r.factible,
    detalle:o?`${o.tipo}, sale ${o.salida} y termina ${llegada?.fin||'—'} dentro de la ventana${o.temporales?`; requiere ${o.temporales} recurso(s) temporal(es), que se contratan solo al confirmar`:''}; no se reserva nada`
      :`ningún vehículo con conductor y auxiliares llega dentro de la ventana${r.rechazos[0]?` (${r.rechazos[0].motivo})`:''}`};
}

export function reservar(s,casoId,opcion,{tipo='TEMPORAL'}={}){
  liberarReservas(s,casoId,'Se reemplaza la reserva');
  const vence=tipo==='TEMPORAL'?sumarDias(s.hoy,s.politicas.reservaDias):null;
  opcion.entregas.forEach((e,i)=>e.lineas.forEach(l=>l.piezas.forEach(pz=>{
    s.reservas.push({id:siguienteId(s,'RES'),caso:casoId,entrega:i+1,producto:l.producto,lote:pz.origen==='STOCK'?pz.ref:null,plan:pz.origen==='PRODUCCION'?pz.ref:null,
      origenAlmacen:pz.origen==='TRANSFERENCIA'?pz.ref:null,cajas:pz.cajas,tipo,vence,estado:'ACTIVA'});
  })));
}
export function liberarReservas(s,casoId,motivo){
  let n=0;
  for(const r of s.reservas)if(r.caso===casoId&&r.estado==='ACTIVA'){r.estado='LIBERADA';r.motivo=motivo;n+=r.cajas;}
  return n;
}
export function hacerFirmes(s,casoId){for(const r of s.reservas)if(r.caso===casoId&&r.estado==='ACTIVA'){r.tipo='FIRME';r.vence=null;}}

// Un lote sirve a una reserva si está liberado, o si es la producción esperada que todavía está en inspección.
export function loteSirve(s,r){
  const l=s.lotes.find(x=>x.id===r.lote);
  if(!l||['RECHAZADO','RETENIDO'].includes(l.estado))return false;
  if(l.estado==='EN_INSPECCION'&&!r.desdePlan)return false;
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
    }
  }
  return {valido:problemas.length===0&&propias.length>0,problemas,cajas:suma(propias,r=>r.cajas)};
}

// MRP: necesidad neta por material según las órdenes programadas dentro del horizonte de reposición.
export function mrp(s){
  const limite=sumarDias(s.hoy,s.politicas.horizonteMrpDias);
  return s.materiales.map(m=>{
    let bruta=0;
    for(const pl of s.plan.filter(x=>x.estado==='PROGRAMADO'&&x.fecha<=limite)){
      const p=producto(s,pl.producto),b=p.bom.find(x=>x.material===m.id);
      if(b)bruta+=capacidad(s,pl).efectiva*b.porCaja;
    }
    const porRecibir=suma(s.compras.filter(c=>c.material===m.id&&!['RECIBIDA','ANULADA'].includes(c.estado)),c=>c.cantidad-(c.aceptada||0));
    const proyectado=m.stock+porRecibir-bruta;
    const neta=Math.max(0,bruta+m.reorden-m.stock-porRecibir);
    return {id:m.id,nombre:m.nombre,unidad:m.unidad,stock:m.stock,bruta,porRecibir,proyectado,reorden:m.reorden,neta,
      sugerido:proyectado<m.reorden?Math.max(m.loteCompra,neta):0,proveedor:m.proveedor,precio:m.precio,plazoDias:m.plazoDias};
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
