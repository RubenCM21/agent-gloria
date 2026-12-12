// Datos de la pantalla de Planeamiento (A2): solo lo que sirve para decidir. El detalle de cada orden se abre aparte («Ver» y «Más detalle»).
// Seis componentes: Programa de producción, Calendario de máquinas, Demanda e inventarios, Capacidad y materiales, Incidencias y replanificaciones, Historial y documentos.
import {producto,suma,sumarDias} from './base.js';
import {personalDeLinea} from './mes.js';
import {capacidad,fechasPlan,atp,mrp,balanceMateriales} from './planeamiento.js';
import {ventanaOP} from './planta.js';
import {absDe} from './reloj.js';
import {apsEstado,analisisDemanda,proyeccion,pegging,calendarioMaquinas,PASOS_FALLA,PASOS_BLOQUEO_LOTE,TIPOS_OP,ventasReales} from './aps.js';
import {PLANIFICACION,PERSONAL_CFG} from './planta_cfg.js';

const r1=x=>Math.round(x*10)/10;
const ORDEN_ESTADO={INTERRUMPIDA:0,PROGRAMADO:1,TERMINADO:2,CANCELADA:3};

function avance(s,pl,ahora){
  if(pl.estado==='TERMINADO')return 100;
  if(pl.estado==='INTERRUMPIDA')return pl.incompleto?.avance??0;
  if(!pl.iniciada&&!pl.maquila)return 0;
  const v=ventanaOP(s,pl);
  return Math.max(0,Math.min(99,Math.round((ahora-v.inicio)/Math.max(1,v.fin-v.inicio)*100)));
}
function fila(s,pl,ahora,bal=null){
  const c=pl.estado==='PROGRAMADO'?capacidad(s,pl,bal):null,fx=fechasPlan(s,pl),peg=pl.estado==='PROGRAMADO'||pl.estado==='TERMINADO'?pegging(s,pl):{filas:[],comprometidas:0,libre:0};
  const q=pl.estado==='TERMINADO'?pl.producido:pl.estado==='INTERRUMPIDA'?pl.incompleto?.planificadas:pl.q??(c?Math.min(c.qPlan,c.producible):pl.cantidad);
  return {id:pl.id,tipo:pl.tipo||'HABITUAL',tipoTexto:TIPOS_OP[pl.tipo||'HABITUAL'],producto:pl.producto,corto:producto(s,pl.producto).corto,cantidad:q,fecha:pl.fecha,liberacion:fx.liberacion,entrega:fx.entrega,estado:pl.estado,avance:avance(s,pl,ahora),
    libre:c?Math.max(0,c.libre):0,comprometida:peg.comprometidas,pedidos:peg.filas.slice(0,4).map(f=>({caso:f.caso,pedido:f.pedido,cliente:f.cliente,cajas:f.cajas})),reservadaPara:(pl.reservadaPara||[]).map(r=>({nombre:r.nombre,pedido:r.pedido,cajas:r.cajas,cliente:r.cliente})),masPedidos:Math.max(0,peg.filas.length-4),
    externa:pl.maquila?pl.maquila.nombre:null,extraHoras:pl.extraHoras||0,version:pl.version||1,faltaMaterial:c?.limitante||null,
    incompleto:pl.incompleto?{cajas:pl.incompleto.cajas,faltan:pl.incompleto.faltan,causa:pl.incompleto.causa}:null,
    justificacion:pl.justificacion||null,causa:pl.causa||null,alternativas:(pl.alternativas||[]).map(a=>({nivel:a.nivel,texto:a.texto})),costo:pl.costo??null};
}

const resumenInc=(s,i)=>({id:i.id,tipo:i.tipo,estado:i.estado,fecha:i.fecha,hora:i.hora,titulo:i.tipo==='FALLA_MAQUINA'?`${i.maquina}: ${i.causa}`:`Lote ${i.lote}: ${i.causa}`,
  opInterrumpida:i.opInterrumpida||null,avance:i.avance??null,faltanteReal:i.faltanteReal??0,costo:i.costo??0,opsNuevas:i.opsNuevas||[],opsModificadas:i.opsModificadas||[],
  pedidos:(i.pedidos||[]).slice(0,5),pasos:(i.pasos||[]).map(p=>({n:p.n,estado:p.estado,titulo:(i.tipo==='FALLA_MAQUINA'?PASOS_FALLA:PASOS_BLOQUEO_LOTE)[p.n-1],detalle:p.detalle})),
  recalculos:(i.recalculos||[]).slice(-4)});

export function vistaA2(s,{ahora=absDe(s)}={}){
  const A=apsEstado(s);
  const ops=[...s.plan].sort((a,b)=>(ORDEN_ESTADO[a.estado]??9)-(ORDEN_ESTADO[b.estado]??9)||a.fecha.localeCompare(b.fecha)||a.id.localeCompare(b.id));
  const balVista=balanceMateriales(s);
  const programa=ops.filter(p=>p.estado!=='CANCELADA').map(p=>fila(s,p,ahora,balVista));
  const prods=s.productos.map(p=>{
    const pr=proyeccion(s,p.id,{dias:14}),a=atp(s,p.id,s.hoy);
    return {id:p.id,corto:p.corto,nombre:p.nombre,diaria:pr.diaria,fuente:pr.fuente,seguridad:pr.seguridad,fisico:pr.fisico,disponible:a.disponible,reservado:a.reservado,retenido:a.retenido,
      fila:pr.fila.map(x=>({fecha:x.fecha,inventario:x.inventario,demanda:x.demanda,entra:x.entra,estado:x.estado})),primerRiesgo:pr.primerRiesgo?{fecha:pr.primerRiesgo.fecha,inventario:pr.primerRiesgo.inventario,estado:pr.primerRiesgo.estado}:null};
  });
  const dem=analisisDemanda(s);
  // Capacidad: una línea por orden próxima (7 días) con lo perdido y lo que limita; materiales solo los que están por debajo de su punto de pedido.
  const cap=s.plan.filter(p=>p.estado==='PROGRAMADO'&&!p.maquila&&p.fecha<=sumarDias(s.hoy,7)).sort((a,b)=>a.fecha.localeCompare(b.fecha)).map(p=>{
    const c=capacidad(s,p,balVista);
    return {orden:p.id,corto:producto(s,p.producto).corto,fecha:p.fecha,horas:c.horas,extraHoras:p.extraHoras||0,nominal:c.nominal,efectiva:c.efectiva,porMaterial:c.porMaterial,comprometido:c.comprometido,reservado:c.reservado,libre:c.libre,horasParada:c.horasParada,limitante:c.limitante?s.materiales.find(m=>m.id===c.limitante)?.nombre||c.limitante:null};
  });
  const mats=mrp(s).filter(m=>m.proyectado<m.reorden||m.bruta>m.stock+m.porRecibir).map(m=>({id:m.id,nombre:m.nombre,unidad:m.unidad,stock:m.stock,necesidad:m.bruta,porRecibir:m.porRecibir,proyectado:m.proyectado,reorden:m.reorden}));
  const turno={ordinario:PERSONAL_CFG.turnoOrdinario,adicional:PERSONAL_CFG.turnoAdicional};
  return {
    habitual:A.habitual,politica:{cuarentenaFutura:!!s.politicas.cuarentenaFutura,seguridadDias:PLANIFICACION.stockSeguridadDias,coberturaDias:PLANIFICACION.coberturaObjetivoDias,horasAdicionalMax:PLANIFICACION.horasAdicionalMax},
    programa,
    calendario:calendarioMaquinas(s,{dias:3}),
    demanda:{productos:prods,analisis:dem.productos.map(x=>({id:x.id,corto:x.corto,diaria:x.diaria,fuente:x.fuente,real7:x.real7,real28:x.real28,rotacion:x.rotacion,tendencia:x.tendencia,promedioPedido:x.promedioPedido,proximosAVencer:x.proximosAVencer})),
      estrella:dem.estrella,historial:dem.historial,choques:dem.choques,ventasReales:ventasReales(s).length},
    capacidad:{ordenes:cap,materiales:mats,turno,personalLineas:Object.fromEntries(s.lineas.map(l=>[l.id,personalDeLinea(l.id)]))},
    incidencias:{abiertas:A.incidencias.filter(i=>i.estado==='ABIERTA').map(i=>resumenInc(s,i)),cerradas:A.incidencias.filter(i=>i.estado!=='ABIERTA').slice(-6).reverse().map(i=>resumenInc(s,i)),
      reasignaciones:A.reasignaciones.slice(-6).reverse().map(r=>({id:r.id,fecha:r.fecha,hora:r.hora,beneficiario:r.beneficiario,causa:r.causa,cajas:r.cajas,movimientos:r.movimientos.slice(0,4).map(m=>({donante:m.donante,cliente:m.cliente,producto:m.producto,cajas:m.cajas,fechaDonante:m.fechaDonante,reemplazo:m.reemplazo})),rechazadas:(r.rechazadas||[]).slice(0,3)})),propuestas:A.propuestas.filter(p=>p.estado==='PROPUESTA').map(p=>({id:p.id,caso:p.caso,producto:p.producto,corto:producto(s,p.producto).corto,cajas:p.cajas,entrega:p.fechaEntrega,vence:p.vence,costo:p.costo,nivel:p.plan?.nivelTexto||''})),
      maquilas:A.maquilas.slice(-6).reverse()},
    historial:{propuestas:A.propuestas.slice(-12).reverse().map(p=>({id:p.id,caso:p.caso,cajas:p.cajas,estado:p.estado,creada:p.creada,ops:p.ops||[]})),decisiones:A.decisiones.slice(-14).reverse(),
      versiones:s.plan.filter(p=>(p.versiones||[]).length>1).slice(-8).map(p=>({id:p.id,versiones:p.versiones.slice(-3)}))}
  };
}
