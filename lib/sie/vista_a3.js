// Vista de Abastecimiento (A3): lo que la pantalla necesita para mostrar sus cuatro componentes sin saturarse.
// Insumos (cantidad apta y lo que falta o llega), Recetas (BOM compartida con Planeamiento y Producción), Acopio (cadena de la leche) y Compras y contrataciones (solo lo actual y próximo).
// Lo ya cerrado va en «historial». Los detalles de cada insumo (ficha, lotes, movimientos, proveedores) viajan una sola vez y la pantalla los abre al seleccionar.
import {mrp} from './planeamiento.js';
import {fichaInsumo,recetaConCobertura,enEvaluacion,LECHE} from './insumos.js';
import {vistaAcopio} from './acopio.js';
import {vistaRecursosExternos} from './recursos_ext.js';
import {fd,suma} from './base.js';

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
  const compras=s.compras.filter(c=>ABIERTAS.includes(c.estado)).map(c=>{const m=s.materiales.find(x=>x.id===c.material);
    return {tipo:'COMPRA',id:c.id,proveedor:c.proveedorNombre.replace(/ \(ficticio[^)]*\)/,''),recurso:m.nombre,cantidad:c.cantidad-(c.aceptada||0),unidad:m.unidad,costo:c.subtotal,estado:c.estado,fecha:c.eta,urgencia:c.urgencia||'NORMAL',dividida:!!c.comparacion?.dividida,grupo:c.grupo||null};});
  const contrataciones=externos.vigentes.map(c=>({tipo:'CONTRATACION',id:c.id,proveedor:c.proveedor,recurso:c.nombre,cantidad:c.unidades,unidad:'unid',costo:c.total,estado:c.estado,fecha:c.llega,termina:c.termina,ref:c.ref}));
  const historial=[...s.compras.filter(c=>!ABIERTAS.includes(c.estado)).slice(-20).reverse().map(c=>({tipo:'COMPRA',id:c.id,proveedor:c.proveedorNombre.replace(/ \(ficticio[^)]*\)/,''),recurso:s.materiales.find(m=>m.id===c.material)?.nombre,cantidad:c.aceptada,costo:c.subtotal,estado:c.estado,fecha:c.eta})),
    ...externos.historial.map(c=>({tipo:'CONTRATACION',id:c.id,proveedor:c.proveedor,recurso:c.nombre,cantidad:c.unidades,costo:c.total,estado:c.estado,fecha:c.termina}))];
  const alertas=insumos.filter(i=>i.alerta).map(i=>({id:i.id,nombre:i.nombre,alerta:i.alerta}));
  return {insumos,recetas,acopio,externos:{catalogo:externos.catalogo},compras:[...compras,...contrataciones],historial,
    resumen:{insumos:insumos.length,conAlerta:alertas.length,enEvaluacion:suma(insumos,i=>i.enEvaluacion>0?1:0),comprasAbiertas:compras.length,contratacionesVigentes:contrataciones.length},alertas};
}
