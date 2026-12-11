// A2 · Demanda, pronóstico, proyección de inventario y reposición habitual.
// Regla de oro: no se inventa historial. Con pocos pedidos reales el pronóstico usa las estimaciones académicas de planta_cfg.js y lo dice;
// a medida que el simulador genera pedidos reales, el peso del historial sube. Cada cifra declara su fuente.
import {sumarDias,siguienteHabil,esHabil,diasEntre,suma,fd,producto,registrar,siguienteId,activoDe} from './base.js';
import {PLANIFICACION} from './planta_cfg.js';
import {capacidad,fechasPlan,ganchosPlan,balanceMateriales} from './planeamiento.js';
import {fechaDeAbs} from './reloj.js';

export const AUTO_APS='Agente de Planeamiento y producción';
export const apsEstado=s=>{
  if(!s.aps)s.aps={habitual:false,propuestas:[],incidencias:[],reasignaciones:[],decisiones:[],choques:[],nOP:1300,nProp:0,nInc:0,maquilas:[]};
  return s.aps;
};
const r1=x=>Math.round(x*10)/10;
const ENTREGA_VIVA=['PENDIENTE','PREPARADA','GUIA','EN_RUTA'];

// ---------- Historial real del simulador ----------
// Cada pedido confirmado cuenta una vez, en la fecha en que se confirmó, con las cajas de sus entregas vigentes.
export function ventasReales(s){
  const v=[];
  for(const c of s.casos){
    if(!c.pedido)continue;
    for(const e of c.entregas||[]){
      if(e.estado==='ANULADA')continue;
      for(const l of e.lineas)if(l.cajas>0)v.push({fecha:c.pedido.fecha,producto:l.producto,cajas:l.cajas,caso:c.id,cliente:c.cliente,entrega:e.n,entregaFecha:e.fecha,estado:e.estado,origen:'SIMULADOR'});
    }
  }
  return v;
}
// Ventas confirmadas por producto en un rango de días hacia atrás (incluye hoy).
const ventasEnVentana=(s,id,desdeDias,hastaDias)=>suma(ventasReales(s).filter(v=>v.producto===id&&diasEntre(v.fecha,s.hoy)>=desdeDias&&diasEntre(v.fecha,s.hoy)<=hastaDias),v=>v.cajas);

// ---------- Pronóstico ----------
// Media móvil ponderada de tres semanas (50/30/20 %) sobre los pedidos reales, mezclada con la estimación académica según cuánta evidencia hay.
// La evidencia es el tiempo simulado transcurrido (3 semanas = evidencia plena) y que haya al menos un pedido real.
export function demandaBase(s,id){
  const acad=PLANIFICACION.demandaAcademica[id]||0,[w1,w2,w3]=PLANIFICACION.ventanaMovil;
  const reales=ventasReales(s).filter(v=>v.producto===id);
  const dias=diasEntre(s.d0,s.hoy)+1;
  const sem=[ventasEnVentana(s,id,0,6),ventasEnVentana(s,id,7,13),ventasEnVentana(s,id,14,20)].map(x=>x/6);   // por día hábil
  const wma=w1*sem[0]+w2*sem[1]+w3*sem[2];
  // Suavización exponencial sobre la serie diaria de pedidos reales (se muestra como contraste).
  let nivel=acad;const alfa=PLANIFICACION.suavizadoAlfa;
  for(let k=Math.max(0,dias-1);k>=0;k--){
    const f=sumarDias(s.hoy,-k);if(!esHabil(f)||f<s.d0)continue;
    const x=suma(reales.filter(v=>v.fecha===f),v=>v.cajas);
    nivel=alfa*x+(1-alfa)*nivel;
  }
  const evidencia=reales.length?Math.min(1,dias/21):0;
  const diaria=evidencia*wma+(1-evidencia)*acad;
  const fuente=evidencia===0?'ESTIMACION_ACADEMICA':evidencia>=1?'HISTORIAL_REAL':'MIXTO';
  return {producto:id,diaria:r1(diaria),academica:acad,wma:r1(wma),ses:r1(nivel),evidencia:r1(evidencia*100)/100,pedidosReales:new Set(reales.map(v=>v.caso)).size,diasObservados:dias,fuente};
}
// Factor por simulaciones registradas (incremento extraordinario de demanda, etc.): siempre con causa y vigencia.
export const factorDemanda=(s,id,fecha)=>apsEstado(s).choques.filter(c=>c.tipo==='DEMANDA'&&(!c.producto||c.producto===id)&&c.desde<=fecha&&fecha<=c.hasta).reduce((f,c)=>f*c.factor,1);
export const demandaDia=(s,id,fecha)=>esHabil(fecha)?demandaBase(s,id).diaria*factorDemanda(s,id,fecha):0;
export function aplicarChoqueDemanda(s,{producto:id=null,factor,dias,causa}){
  const A=apsEstado(s),c={id:`CHQ-${A.choques.length+1}`,tipo:'DEMANDA',producto:id,factor,desde:s.hoy,hasta:sumarDias(s.hoy,dias),causa,registrado:s.hoy};
  A.choques.push(c);
  registrar(s,{agente:'A2',nivel:'alerta',actor:AUTO_APS,titulo:`Demanda prevista × ${factor}${id?` para ${producto(s,id).corto}`:''} hasta el ${fd(s,c.hasta)}`,detalle:`${causa}. El pronóstico queda marcado como ajustado por una simulación; los pedidos reales no cambian.`,
    regla:'PLA-08 La demanda prevista solo se modifica con una causa registrada y una vigencia.'});
  return c;
}

// Pedidos ya confirmados que salen en cada fecha (consumen el pronóstico: no se cuenta dos veces la misma necesidad).
export function pedidosPorFecha(s,id){
  const m=new Map();
  for(const c of s.casos)for(const e of c.entregas||[]){
    if(!ENTREGA_VIVA.includes(e.estado))continue;
    for(const l of e.lineas)if(l.producto===id)m.set(e.fecha,(m.get(e.fecha)||0)+l.cajas);
  }
  return m;
}

const fechaLiberacion=(s,l,p)=>l.calidad?.evalAbs!=null?fechaDeAbs(s,l.calidad.evalAbs):sumarDias(l.producido,p.liberacionDias);

// ---------- Proyección de inventario ----------
// Estados concretos, sin probabilidades: lotes liberados (físicos), lotes en cuarentena normal (suministro previsto, nunca inventario actual) y órdenes programadas.
export function proyeccion(s,id,{dias=21}={}){
  const p=producto(s,id),principal=p.frio?'ALM-FRIO':'ALM-HUA',base=demandaBase(s,id);
  const lotes=s.lotes.filter(l=>l.producto===id&&l.almacen===principal&&l.cajas>0&&!['RECHAZADO','RETENIDO','AGOTADO'].includes(l.estado));
  const llegadas=new Map(),suma_=(f,n,t)=>{const x=llegadas.get(f)||{cajas:0,fuentes:[]};x.cajas+=n;x.fuentes.push(t);llegadas.set(f,x);};
  for(const l of lotes.filter(x=>x.estado==='EN_INSPECCION'&&x.calidad?.ruta!=='EXTRA'&&x.fase!=='INSPECCION'))suma_(siguienteHabil(sumarDias(fechaLiberacion(s,l,p)>s.hoy?fechaLiberacion(s,l,p):s.hoy,1)),l.cajas,`Lote ${l.id}`);
  const balPlan=balanceMateriales(s);
  for(const pl of s.plan.filter(x=>x.producto===id&&x.estado==='PROGRAMADO')){
    const c=capacidad(s,pl,balPlan),q=pl.iniciada?(pl.q||0):Math.min(c.qPlan,c.producible);
    if(q>0)suma_(fechasPlan(s,pl).entrega,q,pl.id);
  }
  const ped=pedidosPorFecha(s,id);
  // Compromisos antiguos de las órdenes (pedidos que ya las usan) salen cuando la orden se entrega.
  for(const pl of s.plan.filter(x=>x.producto===id&&x.estado==='PROGRAMADO'&&x.comprometido>0)){const f=fechasPlan(s,pl).entrega;ped.set(f,(ped.get(f)||0)+pl.comprometido);}
  const fisico=suma(lotes.filter(l=>l.estado==='LIBERADO'),l=>l.cajas),seguridad=Math.ceil(base.diaria*PLANIFICACION.stockSeguridadDias);
  let inv=fisico;const fila=[];
  const reservaPrevia=suma(s.reservas.filter(r=>r.estado==='ACTIVA'&&r.producto===id&&r.caso==='PEDIDO-PREVIO'),r=>r.cajas);
  for(let k=0;k<=dias;k++){
    const f=sumarDias(s.hoy,k),ll=llegadas.get(f)||(k===0?llegadas.get(s.hoy):null);
    const entra=ll?.cajas||0;
    // El pronóstico se consume con los pedidos: la demanda del día es lo mayor entre ambos, no su suma.
    const dem=Math.max(demandaDia(s,id,f),ped.get(f)||0)+(k===1?reservaPrevia:0);
    inv+=entra-dem;
    fila.push({fecha:f,entra,fuentes:ll?.fuentes||[],demanda:Math.round(dem),pedidos:ped.get(f)||0,inventario:Math.round(inv),estado:inv<0?'FALTANTE':inv<seguridad?'RIESGO':'OK'});
  }
  return {producto:id,corto:p.corto,diaria:base.diaria,fuente:base.fuente,seguridad,fisico,fila,primerRiesgo:fila.find(x=>x.estado!=='OK')||null,primerFaltante:fila.find(x=>x.estado==='FALTANTE')||null};
}

// ---------- Análisis para la vista (solo lo necesario) ----------
export function analisisDemanda(s){
  const reales=ventasReales(s);
  const porProducto=s.productos.map(p=>{
    const b=demandaBase(s,p.id),vs=reales.filter(v=>v.producto===p.id);
    const lotes=s.lotes.filter(l=>l.producto===p.id&&l.estado==='LIBERADO'&&l.cajas>0&&l.almacen===(p.frio?'ALM-FRIO':'ALM-HUA'));
    const stock=suma(lotes,l=>l.cajas),vendido28=ventasEnVentana(s,p.id,0,27);
    const proximos=lotes.filter(l=>diasEntre(s.hoy,l.vence)<=Math.ceil(p.vidaUtil*(1-p.vidaMinPct/100)||p.vidaUtil*0.2)).map(l=>({lote:l.id,cajas:l.cajas,vence:l.vence}));
    return {id:p.id,nombre:p.nombre,corto:p.corto,...b,real7:ventasEnVentana(s,p.id,0,6),real28:vendido28,pedidos:new Set(vs.map(v=>v.caso)).size,promedioPedido:vs.length?Math.round(suma(vs,v=>v.cajas)/vs.length):null,
      rotacion:stock?r1(vendido28/stock):null,stock,proximosAVencer:proximos,
      tendencia:ventasEnVentana(s,p.id,0,6)>0&&ventasEnVentana(s,p.id,7,13)>0?r1(ventasEnVentana(s,p.id,0,6)/ventasEnVentana(s,p.id,7,13)):null};
  });
  const periodo=(dias)=>{const m=Object.fromEntries(s.productos.map(p=>[p.id,ventasEnVentana(s,p.id,0,dias-1)]));const top=Object.entries(m).sort((a,b)=>b[1]-a[1])[0];return top&&top[1]>0?{producto:top[0],cajas:top[1]}:null;};
  const sinCapacidad=s.casos.filter(c=>c.atencion&&!c.pedido).length;
  return {productos:porProducto,estrella:{dia:periodo(1),semana:periodo(7),mes:periodo(30),anio:periodo(365)},
    noAtendidos:sinCapacidad,pedidosPendientes:suma(s.casos.filter(c=>c.pedido&&c.estado==='ABIERTO'),c=>suma(c.entregas.filter(e=>ENTREGA_VIVA.includes(e.estado)),e=>suma(e.lineas,l=>l.cajas))),
    historial:{real:reales.length,sintetico:0,nota:reales.length?'Pedidos confirmados en el simulador':'Todavía no hay ventas reales del simulador: el pronóstico usa estimaciones académicas.'},
    choques:apsEstado(s).choques.filter(c=>c.hasta>=s.hoy)};
}

// ---------- Reposición habitual ----------
// Se corre cada día: no espera a que el stock llegue a cero y tampoco produce de más. Si el inventario proyectado ya cubre la seguridad y la
// cobertura objetivo, no se hace nada (y se deja constancia). Si una orden habitual futura ya no hace falta, se cancela (sin borrar su historial).
const redondear=(n,m)=>Math.ceil(n/m)*m;
const lineaLibre=(s,linea,fecha,excepto=null)=>!s.plan.some(x=>x.linea===linea&&x.fecha===fecha&&!x.maquila&&['PROGRAMADO'].includes(x.estado)&&x.id!==excepto)&&!s.ordenesTrabajo.some(o=>o.tipo==='CORRECTIVA'&&o.estado==='PROGRAMADA'&&o.fecha<=fecha&&(activoDe(s,o.activo)?.lineas||[]).includes(linea)&&(o.finAbs==null||fechaDeAbs(s,o.finAbs)>=fecha));
export {lineaLibre};

export function planearHabitual(s,{forzar=false}={}){
  const A=apsEstado(s);if(!A.habitual&&!forzar)return false;
  let cambio=false;
  for(const p of s.productos){
    const pr=proyeccion(s,p.id,{dias:PLANIFICACION.horizonteHabitualDias}),minimo=PLANIFICACION.cantidadMinima[p.id]||50;
    // Órdenes habituales futuras que ya no hacen falta (sin pedidos, sin reservas, sin iniciar): se cancelan conservando el registro.
    const sobrantes=s.plan.filter(x=>x.producto===p.id&&x.tipo==='HABITUAL'&&x.auto&&x.estado==='PROGRAMADO'&&!x.iniciada&&!(x.comprometido>0)&&x.fecha>s.hoy);
    for(const pl of sobrantes.sort((a,b)=>b.fecha.localeCompare(a.fecha))){
      if(s.reservas.some(r=>r.estado==='ACTIVA'&&r.plan===pl.id))continue;
      const sin=proyeccion({...s,plan:s.plan.filter(x=>x.id!==pl.id)},p.id,{dias:PLANIFICACION.horizonteHabitualDias});
      if(sin.fila.every(x=>x.inventario>=sin.seguridad)){
        pl.estado='CANCELADA';pl.cancelada={fecha:s.hoy,motivo:'El inventario proyectado cubre la demanda prevista sin esta orden'};cambio=true;
        registrar(s,{agente:'A2',nivel:'ejecuta',actor:AUTO_APS,titulo:`${pl.id} de reposición cancelada: el stock proyectado ya cubre la demanda`,detalle:`Producir de más genera mermas y ocupa el almacén. La orden queda en el historial como cancelada.`,regla:'PLA-09 No se produce de más: si no hay ventas y el almacén tiene stock suficiente, la producción habitual se reduce o se detiene.'});
      }
    }
    // Una orden nueva no puede llegar antes de que Calidad la libere: los días anteriores a esa fecha no se pueden arreglar produciendo (solo con lo que ya existe).
    const minF=siguienteHabil(sumarDias(s.hoy,1)),primera=fechasPlan(s,{fecha:minF,producto:p.id}).entrega;
    const evitable=pr.fila.find(x=>x.fecha>=primera&&x.estado!=='OK');
    if(!evitable){
      const ult=A.decisiones.at(-1);
      const texto=pr.primerRiesgo?`${p.corto}: el inventario baja a ${pr.primerRiesgo.inventario} cajas el ${fd(s,pr.primerRiesgo.fecha)} y una orden nueva no se libera antes del ${fd(s,primera)}; ya hay producción programada para recuperarlo.`:`${p.corto}: el inventario proyectado no baja de ${pr.seguridad} cajas en ${PLANIFICACION.horizonteHabitualDias} días; no se produce de más.`;
      if(!(ult&&ult.producto===p.id&&ult.fecha===s.hoy&&['SIN_REPOSICION'].includes(ult.tipo)))A.decisiones.push({tipo:'SIN_REPOSICION',producto:p.id,fecha:s.hoy,detalle:texto});
      if(A.decisiones.length>60)A.decisiones.splice(0,A.decisiones.length-60);
      continue;
    }
    // ¿Ya hay una orden habitual que cubre ese riesgo? (el riesgo se calcula con lo programado; si persiste, falta más)
    const t=evitable,base=demandaBase(s,p.id);
    const objetivo=pr.seguridad+Math.round(base.diaria*PLANIFICACION.coberturaObjetivoDias);
    const necesidad=Math.max(0,objetivo-t.inventario);
    const cantidad=Math.max(minimo,redondear(necesidad,PLANIFICACION.multiploLote));
    // Fecha: la más tardía que todavía llega a tiempo (no se produce antes de lo necesario).
    let fecha=minF;
    for(let k=0;k<=PLANIFICACION.horizonteHabitualDias;k++){
      const f=siguienteHabil(sumarDias(s.hoy,k+1));
      const probe={fecha:f,producto:p.id};
      if(fechasPlan(s,probe).entrega<=t.fecha)fecha=f;else break;
    }
    const hecho=ganchosPlan.crearHabitual?.(s,{producto:p.id,cantidad,fechaIdeal:fecha,fechaMin:minF,riesgo:t,objetivo,pronostico:base});
    if(hecho)cambio=true;
  }
  return cambio;
}

export {siguienteId};
