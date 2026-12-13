// Vista de Abastecimiento (A3): lo que la pantalla necesita para mostrar sus cuatro componentes sin saturarse.
// Insumos (cantidad apta y lo que falta o llega), Recetas (BOM compartida con Planeamiento y Producción), Acopio (cadena de la leche) y Compras y contrataciones (solo lo actual y próximo).
// Lo ya cerrado va en «historial». Los detalles de cada insumo (ficha, lotes, movimientos, proveedores) viajan una sola vez y la pantalla los abre al seleccionar.
import {mrp} from './planeamiento.js';
import {fichaInsumo,recetaConCobertura,enEvaluacion,LECHE} from './insumos.js';
import {vistaAcopio} from './acopio.js';
import {vistaRecursosExternos} from './recursos_ext.js';
import {fd,suma,producto} from './base.js';
import {absDe,absDeFecha,hhmm,horaAbs} from './reloj.js';
import {horaLlegadaOC} from './compras.js';

// «En vivo»: cada OC de insumos (no la leche, que va por acopio y se registra en Finanzas) desde que se emite hasta que el material
// entra a producción: en camino (con su avance), recepción en el andén, inspección de Calidad, apta en almacén y consumo en la línea.
const ETAPAS=['Por autorizar','En camino','En inspección','Apta en almacén','En producción'];
function enVivo(s){
  const ahora=absDe(s),desde=new Date(Date.parse(`${s.hoy}T00:00:00Z`)-3*864e5).toISOString().slice(0,10);
  const ocs=s.compras.filter(c=>c.material!==LECHE&&c.estado!=='ANULADA'&&(ABIERTAS.includes(c.estado)||(c.recepciones||[]).some(r=>r.fecha>=desde))).map(c=>{
    const m=s.materiales.find(x=>x.id===c.material),lotes=(m.lotes||[]).filter(l=>l.compra===c.id),lote=lotes.at(-1)||null;
    const llegaAbs=absDeFecha(s,c.eta,horaLlegadaOC(c)),salioAbs=c.creadaAbs??absDeFecha(s,c.creada,480);
    const usos=(m.mov||[]).filter(x=>x.tipo==='CONSUMIDO'&&lote&&(x.fecha>lote.fecha||(x.fecha===lote.fecha&&x.hora>=lote.hora)));
    let etapa=c.estado==='PROPUESTA'?0:ABIERTAS.includes(c.estado)&&!lote?1:lote?.estado==='EN_EVALUACION'?2:usos.length?4:lote?3:1;
    if(c.estado==='PARCIAL'&&etapa>1&&ahora<llegaAbs)etapa=1;
    const prod=s.plan.filter(p=>p.estado==='PROGRAMADO'&&(p.fecha>s.hoy||(p.inicioAbs??0)>=ahora-60)&&(producto(s,p.producto).bom||[]).some(r=>r.material===m.id)).sort((a,b)=>(a.inicioAbs??absDeFecha(s,a.fecha,510))-(b.inicioAbs??absDeFecha(s,b.fecha,510))).slice(0,2);
    return {id:c.id,material:m.id,nombre:m.nombre,categoria:m.categoria,cantidad:c.cantidad,unidad:m.unidad,proveedor:c.proveedorNombre.replace(/ \(ficticio[^)]*\)/,''),
      estado:c.estado,etapa,etapaTexto:ETAPAS[etapa],urgencia:c.urgencia||'NORMAL',creada:c.creada,eta:c.eta,llega:hhmm(horaLlegadaOC(c)),llegaTexto:horaAbs(s,llegaAbs),
      avance:etapa>=2?100:etapa===1?Math.max(0,Math.min(99,Math.round((ahora-salioAbs)/Math.max(1,llegaAbs-salioAbs)*100))):0,
      faltaMin:etapa===1?Math.max(0,Math.round(llegaAbs-ahora)):null,
      lote:lote?{id:lote.id,estado:lote.estado,recibido:`${lote.fecha} ${lote.hora}`,hasta:hhmm(lote.hasta),pct:lote.estado==='EN_EVALUACION'?Math.max(0,Math.min(100,Math.round((ahora-(lote.hasta-lote.inspeccionMin))/Math.max(1,lote.inspeccionMin)*100))):100}:null,
      usos:usos.slice(-3).map(x=>({op:x.ref,cantidad:x.cantidad,fecha:x.fecha,hora:x.hora})),
      proximas:prod.map(p=>({op:p.id,fecha:p.fecha,hora:p.inicioAbs!=null?hhmm(p.inicioAbs):null}))};
  }).sort((a,b)=>a.etapa-b.etapa||String(a.eta).localeCompare(String(b.eta)));
  // Lo que la línea está consumiendo ahora mismo (OP en curso), material por material.
  const enLinea=s.plan.filter(p=>p.estado==='PROGRAMADO'&&p.consumido&&Object.keys(p.consumido).length&&(p.inicioAbs??Infinity)<=ahora).map(p=>({op:p.id,producto:producto(s,p.producto).corto,linea:p.linea,
    materiales:Object.entries(p.consumido).filter(([id])=>id!==LECHE).map(([id,q])=>({id,nombre:s.materiales.find(x=>x.id===id)?.nombre||id,cantidad:Math.round(q),unidad:s.materiales.find(x=>x.id===id)?.unidad||''}))})).filter(x=>x.materiales.length);
  const n=k=>ocs.filter(o=>o.etapa===k).length;
  return {etapas:ETAPAS,porEtapa:ETAPAS.map((_,i)=>n(i)),ocs,enLinea,hoy:ocs.filter(o=>o.etapa===1&&o.eta===s.hoy).length,ahora:hhmm(ahora)};
}

const ABIERTAS=['PROPUESTA','ENVIADA','PARCIAL'];
export function vistaA3(s){
  const M=new Map(mrp(s).map(x=>[x.id,x]));
  const insumos=s.materiales.filter(m=>m.id!==LECHE).map(m=>{
    const f=fichaInsumo(s,m.id),prox=f.compras.filter(c=>ABIERTAS.includes(c.estado)||c.estado==='ENVIADA').sort((a,b)=>String(a.eta).localeCompare(String(b.eta)))[0]||null;
    const q=M.get(m.id),proyectado=q?.proyectado??f.apta,falta=proyectado<m.reorden;
    return {id:m.id,nombre:m.nombre,categoria:m.categoria,unidad:m.unidad,apta:f.apta,disponible:f.disponible,reservada:f.reservada,pendiente:f.pendiente,enEvaluacion:f.enEvaluacion,bloqueada:f.bloqueada,
      reorden:m.reorden,proyectado,llega:prox?{eta:prox.eta,cantidad:prox.cantidad-(prox.aceptada||0),proveedor:prox.proveedor}:null,
      alerta:f.bloqueada>0?'BLOQUEADO':falta?'FALTA':f.enEvaluacion>0?'EN_EVALUACION':null,ficha:f};
  });
  const recetas=s.productos.map(p=>recetaConCobertura(s,p.id,M));
  const acopio=vistaAcopio(s),externos=vistaRecursosExternos(s);
  const compras=s.compras.filter(c=>ABIERTAS.includes(c.estado)&&c.material!==LECHE).map(c=>{const m=s.materiales.find(x=>x.id===c.material);
    return {tipo:'COMPRA',id:c.id,proveedor:c.proveedorNombre.replace(/ \(ficticio[^)]*\)/,''),recurso:m.nombre,cantidad:c.cantidad-(c.aceptada||0),unidad:m.unidad,costo:c.subtotal,estado:c.estado,fecha:c.eta,urgencia:c.urgencia||'NORMAL',dividida:!!c.comparacion?.dividida,grupo:c.grupo||null};});
  const contrataciones=externos.vigentes.map(c=>({tipo:'CONTRATACION',id:c.id,proveedor:c.proveedor,recurso:c.nombre,cantidad:c.unidades,unidad:'unid',costo:c.total,estado:c.estado,fecha:c.llega,termina:c.termina,ref:c.ref}));
  const historial=[...s.compras.filter(c=>!ABIERTAS.includes(c.estado)&&c.material!==LECHE).slice(-20).reverse().map(c=>({tipo:'COMPRA',id:c.id,proveedor:c.proveedorNombre.replace(/ \(ficticio[^)]*\)/,''),recurso:s.materiales.find(m=>m.id===c.material)?.nombre,cantidad:c.aceptada,costo:c.subtotal,estado:c.estado,fecha:c.eta})),
    ...externos.historial.map(c=>({tipo:'CONTRATACION',id:c.id,proveedor:c.proveedor,recurso:c.nombre,cantidad:c.unidades,costo:c.total,estado:c.estado,fecha:c.termina}))];
  const alertas=insumos.filter(i=>i.alerta).map(i=>({id:i.id,nombre:i.nombre,alerta:i.alerta}));
  return {enVivo:enVivo(s),insumos,recetas,acopio,externos:{catalogo:externos.catalogo},compras:[...compras,...contrataciones],historial,
    resumen:{insumos:insumos.length,conAlerta:alertas.length,enEvaluacion:suma(insumos,i=>i.enEvaluacion>0?1:0),comprasAbiertas:compras.length,contratacionesVigentes:contrataciones.length},alertas};
}
