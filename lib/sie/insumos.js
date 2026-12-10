// A3 Abastecimiento · insumos: estados de cantidad, inspección al recibir, ficha, recetas con cobertura y elección de proveedores.
// No duplica el inventario físico del WMS ni calcula necesidades: la necesidad la calcula Planeamiento (mrp/balance) y aquí solo se consulta.
import {registrar,siguienteId,exigir,suma,dinero,fd,sumarDias,producto} from './base.js';
import {absDe,hhmm,duracionTexto} from './reloj.js';
import {agendar,alLlegar} from './wes.js';
import {CALIDAD_INSUMOS,RECETAS,BALANCE_EVAPORADA} from './planta_cfg.js';
import {revisarCompromisos} from './cambios.js';
import {mrp} from './planeamiento.js';
import {lecheApta,lecheEnInspeccion,viajesEnCamino} from './acopio.js';

export const AUTO_INS='Agente de Abastecimiento';
export const LECHE='MAT-LECHE';
const r1=n=>Math.round(n*10)/10;

// ---------- Estado por insumo ----------
// Cada material guarda sus lotes de recepción (procedencia y resultado de la inspección) y su historial de entradas y salidas.
const asegurar=m=>{m.lotes||(m.lotes=[]);m.mov||(m.mov=[]);return m;};
export function movimiento(s,m,{tipo,cantidad,ref=null,detalle=''}){
  asegurar(m);
  const abs=absDe(s),ultimo=m.mov.at(-1);
  // Los consumos de una misma orden en un mismo día se acumulan en una sola línea.
  if(tipo==='CONSUMIDO'&&ultimo&&ultimo.tipo==='CONSUMIDO'&&ultimo.ref===ref&&ultimo.fecha===s.hoy){ultimo.cantidad=r1(ultimo.cantidad+cantidad);ultimo.saldo=m.stock;ultimo.hora=hhmm(abs);return ultimo;}
  const r={id:`MV-${String((m.nmov=(m.nmov||0)+1)).padStart(4,'0')}`,fecha:s.hoy,hora:hhmm(abs),tipo,cantidad:r1(cantidad),saldo:r1(m.stock),ref,detalle};
  m.mov.push(r);if(m.mov.length>60)m.mov.splice(0,m.mov.length-60);
  return r;
}
export const minutosInspeccion=m=>CALIDAD_INSUMOS.porCategoria[m.categoria]??m.inspeccionMin??30;
export const enEvaluacion=m=>suma((m.lotes||[]).filter(l=>l.estado==='EN_EVALUACION'),l=>l.cantidad);
export const bloqueada=m=>suma((m.lotes||[]).filter(l=>l.estado==='BLOQUEADO'||l.estado==='PARCIAL'),l=>l.bloqueado||0);

// ---------- Inspección al recibir ----------
// Lo recibido no se puede usar hasta que Calidad lo evalúa (15 a 60 min según la categoría); en condiciones normales todo se acepta solo.
export function recibirInsumo(s,m,{cantidad,compra=null,proveedor=null,noConforme=0}){
  asegurar(m);
  const min=minutosInspeccion(m),ini=absDe(s),fin=ini+min;
  const lote={id:siguienteId(s,'LIN'),material:m.id,compra,proveedor,cantidad,fecha:s.hoy,hora:hhmm(ini),inspeccionMin:min,hasta:fin,estado:'EN_EVALUACION',noConforme:Math.max(0,Math.min(cantidad,noConforme))};
  m.lotes.push(lote);if(m.lotes.length>30)m.lotes.splice(0,m.lotes.length-30);
  movimiento(s,m,{tipo:'RECIBIDO',cantidad,ref:compra||lote.id,detalle:`Entra a inspección de ${duracionTexto(min)}`});
  agendar(s,fin,'INSUMO_INSPECCION',{lote:lote.id,material:m.id});
  registrar(s,{agente:'QM',para:'A3',nivel:'ejecuta',actor:'Agente de Calidad',titulo:`Inspección de ${m.nombre.toLowerCase()}: ${cantidad.toLocaleString('es-PE')} ${m.unidad}`,detalle:`${compra?`${compra}. `:''}Evaluación de ${duracionTexto(min)}; hasta entonces Producción no puede usarlo.`,
    regla:'CAL-10 Todo insumo recibido se inspecciona según su categoría y no se usa mientras esté en evaluación.',datos:[['Categoría',m.categoria,'Maestro'],['Tiempo de evaluación',duracionTexto(min),'Configuración']]});
  return lote;
}
alLlegar('INSUMO_INSPECCION',(s,ev)=>{
  const m=s.materiales.find(x=>x.id===ev.material),l=m?.lotes?.find(x=>x.id===ev.lote);
  if(!m||!l||l.estado!=='EN_EVALUACION')return;
  const malo=Math.min(l.cantidad,l.noConforme||0),bueno=l.cantidad-malo;
  m.stock=Math.round((m.stock+bueno)*1000)/1000;
  l.estado=malo?(bueno?'PARCIAL':'BLOQUEADO'):'APTO';l.bloqueado=malo;l.cierre={fecha:s.hoy,hora:hhmm(absDe(s))};
  if(bueno)movimiento(s,m,{tipo:'HABILITADO',cantidad:bueno,ref:l.compra||l.id,detalle:'Conforme: pasa a stock apto'});
  if(malo){
    movimiento(s,m,{tipo:'BLOQUEADO',cantidad:malo,ref:l.compra||l.id,detalle:'No conforme en la inspección'});
    registrar(s,{agente:'QM',para:'A3',nivel:'alerta',actor:'Agente de Calidad',titulo:`${m.nombre}: ${malo.toLocaleString('es-PE')} ${m.unidad} no conformes`,detalle:`${l.compra||l.id}: lo no conforme queda bloqueado y no se usa; se reclama al proveedor y se repone.`,
      regla:'CAL-10 El material no conforme se bloquea y se informa a Abastecimiento y a Planeamiento.',datos:[['Aceptado',`${bueno.toLocaleString('es-PE')} ${m.unidad}`,'Calidad'],['Bloqueado',`${malo.toLocaleString('es-PE')} ${m.unidad}`,'Calidad']]});
    registrar(s,{agente:'A3',para:'A2',nivel:'alerta',actor:AUTO_INS,titulo:`${m.nombre}: menos material apto del previsto`,detalle:`Se bloquean ${malo.toLocaleString('es-PE')} ${m.unidad}. Planeamiento recalcula las órdenes que lo usan y Abastecimiento evalúa reponer.`,regla:'ABA-13 Un material no conforme se comunica de inmediato a Planeamiento.'});
    revisarCompromisos(s,`${m.nombre}: material no conforme`);
  }
});

// Material apto que Calidad encuentra no conforme (reclamo, muestreo o aviso del proveedor): sale del stock y queda bloqueado con su motivo.
export function bloquearStock(s,m,{cantidad,motivo,ref=null}){
  asegurar(m);
  const n=Math.min(m.stock,Math.max(0,Math.round(cantidad)));
  exigir(n>0,`No hay ${m.nombre.toLowerCase()} apto para bloquear.`);
  m.stock-=n;
  const lote={id:siguienteId(s,'LIN'),material:m.id,compra:ref,proveedor:null,cantidad:n,fecha:s.hoy,hora:hhmm(absDe(s)),estado:'BLOQUEADO',bloqueado:n,origen:'STOCK',motivo};
  m.lotes.push(lote);if(m.lotes.length>30)m.lotes.splice(0,m.lotes.length-30);
  movimiento(s,m,{tipo:'BLOQUEADO',cantidad:n,ref,detalle:motivo});
  return {lote,cantidad:n};
}
export function ajustarStock(s,m,{cantidad,motivo}){
  asegurar(m);
  const n=Math.min(m.stock,Math.max(0,Math.round(cantidad)));
  m.stock-=n;movimiento(s,m,{tipo:'AJUSTE',cantidad:-n,ref:null,detalle:motivo});
  return n;
}

// ---------- Cantidades de un insumo ----------
const reservadoDe=(M,m)=>M.get(m.id)?.bruta||0;
export function cantidades(s,m,M=null){
  M=M||new Map(mrp(s).map(x=>[x.id,x]));
  const leche=m.id===LECHE;
  const apta=leche?lecheApta(s):m.stock,evaluacion=leche?lecheEnInspeccion(s):enEvaluacion(m);
  const bloq=leche?0:bloqueada(m),reservada=Math.min(apta,reservadoDe(M,m));
  const pendiente=leche?suma(viajesEnCamino(s).filter(v=>v.estado!=='EN_INSPECCION'),v=>v.litros):suma(s.compras.filter(c=>c.material===m.id&&!['RECIBIDA','ANULADA','PROPUESTA'].includes(c.estado)),c=>c.cantidad-(c.aceptada||0));
  return {fisica:r1(apta+evaluacion+bloq),apta:r1(apta),disponible:r1(Math.max(0,apta-reservada)),reservada:r1(reservada),pendiente:r1(pendiente),enEvaluacion:r1(evaluacion),bloqueada:r1(bloq)};
}

// ---------- Proveedores: descartar, comparar, repartir ----------
export const precioUnitario=(m,p)=>dinero(m.precio*(1+(p.sobreprecio||0))*(p.precioFactor||1));
export const plazoDe=(m,p)=>m.plazoDias+(p.plazoExtra||0);
export const disponibleProv=(s,p)=>p.disponible!==false&&!(p.indisponibleHasta&&p.indisponibleHasta>=s.hoy);
// Primero se descartan los que no cumplen (habilitación, disponibilidad, calidad, plazo, capacidad); entre los factibles gana el menor costo efectivo
// (precio total, penalizado por incumplimiento histórico y por días de espera). Si ninguno cubre solo, la compra se reparte.
export function evaluarProveedores(s,{material,cantidad,limite=null,urgencia='NORMAL'}){
  const m=s.materiales.find(x=>x.id===material);exigir(m,'Material no encontrado.',{status:404});
  const q=Math.max(1,Math.ceil(cantidad)),descartados=[],factibles=[];
  for(const id of m.proveedores||[m.proveedor]){
    const p=s.proveedores.find(x=>x.id===id);if(!p)continue;
    const plazo=plazoDe(m,p),llega=sumarDias(s.hoy,plazo),capacidad=Math.min(p.capacidad??Infinity,m.maxSuministro??Infinity);
    let motivo=null;
    if(p.estado!=='HABILITADO')motivo='No está habilitado';
    else if(!disponibleProv(s,p))motivo=p.indisponibleHasta?`No disponible hasta el ${fd(s,p.indisponibleHasta)}`:'No disponible';
    else if((p.calidad??100)<90)motivo=`Calidad histórica insuficiente (${p.calidad} %)`;
    else if(limite&&llega>limite)motivo=`Llegaría el ${fd(s,llega)}, después del ${fd(s,limite)}`;
    else if(capacidad<(m.minimoCompra||1))motivo='Su capacidad no alcanza el mínimo de compra';
    if(motivo){descartados.push({proveedor:p.id,nombre:p.nombre,motivo});continue;}
    const precio=precioUnitario(m,p),espera=urgencia==='ALTA'?0.02:0.005;
    const puntaje=precio*(1+(100-(p.cumplimiento??100))/100*2)*(1+plazo*espera);
    factibles.push({proveedor:p.id,nombre:p.nombre,precio,plazoDias:plazo,llega,capacidad,calidad:p.calidad,cumplimiento:p.cumplimiento,pago:p.pago,puntaje:Math.round(puntaje*10000)/10000,sobreprecio:p.sobreprecio||0});
  }
  factibles.sort((a,b)=>a.puntaje-b.puntaje);
  // Reparto: lo máximo que cada proveedor puede entregar, empezando por el mejor.
  const reparto=[];let falta=q;
  for(const f of factibles){
    if(falta<=0)break;
    const n=Math.min(falta,f.capacidad);
    if(n<=0)continue;
    reparto.push({...f,cantidad:n,total:dinero(n*f.precio)});falta-=n;
  }
  // Un resto menor que el mínimo de compra se suma al proveedor anterior si este puede.
  if(reparto.length>1){
    const u=reparto.at(-1);
    if(u.cantidad<(m.minimoCompra||0)){const a=reparto.at(-2),extra=Math.min(u.cantidad,Math.max(0,a.capacidad-a.cantidad));if(extra>=u.cantidad){a.cantidad+=u.cantidad;a.total=dinero(a.cantidad*a.precio);reparto.pop();}}
  }
  return {material:m.id,cantidad:q,reparto,opciones:factibles,descartados,cubierto:falta<=0,faltante:Math.max(0,falta),dividida:reparto.length>1,
    regla:'ABA-14 Se descartan los que no cumplen compatibilidad, calidad, capacidad o plazo; entre los factibles gana el menor costo efectivo y la compra se divide si ninguno cubre solo.'};
}

// ---------- Recetas con cobertura ----------
// Consulta sin efectos: no crea compras, órdenes ni reservas. La necesidad por caja es la de la receta maestra única (misma BOM de Planeamiento y Producción).
export function recetaConCobertura(s,idProducto,M=null){
  const p=producto(s,idProducto),R=RECETAS[idProducto];
  M=M||new Map(mrp(s).map(x=>[x.id,x]));
  const compras=s.compras.filter(c=>!['RECIBIDA','ANULADA','PROPUESTA'].includes(c.estado));
  const filas=p.bom.map(b=>{
    const m=s.materiales.find(x=>x.id===b.material),c=cantidades(s,m,M),comp=R.componentes.find(x=>x.material===b.material);
    const proximas=compras.filter(x=>x.material===m.id).map(x=>({orden:x.id,cantidad:x.cantidad-(x.aceptada||0),llega:x.eta,proveedor:x.proveedorNombre}));
    return {material:m.id,nombre:m.nombre,categoria:m.categoria,unidad:m.unidad,porCaja:b.porCaja,etapa:comp?.etapa||null,
      apto:c.apta,reservadoOtras:c.reservada,libre:c.disponible,pendiente:c.pendiente+c.enEvaluacion,enEvaluacion:c.enEvaluacion,proximas};
  });
  const mermaTxt=R.mermaTecnica?`${Math.round(R.mermaTecnica*1000)/10} %`:'—';
  return {producto:p.id,nombre:p.nombre,presentacion:p.presentacion,version:R.version,vigencia:R.vigencia,rendimiento:`${R.rendimiento} caja por caja programada`,mermaTecnica:mermaTxt,alternativos:[],
    balanceMasa:idProducto==='PRD-002'?{...BALANCE_EVAPORADA,perdidasProductivas:`${mermaTxt} sobre la leche`,nota:'El agua eliminada por evaporación se distingue de la merma productiva.'}:null,
    componentes:filas};
}
// Cobertura para una cantidad de cajas: suficiente, pendiente de recepción o insuficiente. Es la misma cuenta que repite la pantalla al escribir otra cantidad.
export function cobertura(receta,cajas){
  const n=Math.max(0,Number(cajas)||0);
  const filas=receta.componentes.map(f=>{
    const requerido=r1(n*f.porCaja),estado=f.libre>=requerido?'SUFICIENTE':f.libre+f.pendiente>=requerido?'PENDIENTE':'INSUFICIENTE';
    return {...f,requerido,estado,falta:r1(Math.max(0,requerido-f.libre-f.pendiente)),faltaHoy:r1(Math.max(0,requerido-f.libre))};
  });
  const cajasPosibles=filas.length?Math.min(...filas.map(f=>Math.floor((f.libre+f.pendiente)/f.porCaja))):0;
  return {cajas:n,filas,cajasConLoDisponible:filas.length?Math.min(...filas.map(f=>Math.floor(f.libre/f.porCaja))):0,cajasConLoPrevisto:cajasPosibles,completo:filas.every(f=>f.estado==='SUFICIENTE')};
}

// ---------- Ficha completa ----------
export function fichaInsumo(s,id){
  const m=s.materiales.find(x=>x.id===id);exigir(m,'Material no encontrado.',{status:404});
  const M=new Map(mrp(s).map(x=>[x.id,x])),c=cantidades(s,m,M);
  const provs=(m.proveedores||[m.proveedor]).map(pid=>s.proveedores.find(p=>p.id===pid)).filter(Boolean).map(p=>({id:p.id,nombre:p.nombre,precio:precioUnitario(m,p),plazoDias:plazoDe(m,p),capacidad:Math.min(p.capacidad??0,m.maxSuministro??Infinity),calidad:p.calidad,cumplimiento:p.cumplimiento,pago:p.pago,disponible:disponibleProv(s,p),indisponibleHasta:p.indisponibleHasta||null}));
  const compras=s.compras.filter(x=>x.material===m.id).slice(-8).reverse().map(x=>({id:x.id,estado:x.estado,cantidad:x.cantidad,aceptada:x.aceptada,eta:x.eta,proveedor:x.proveedorNombre,total:x.subtotal}));
  const usos=(m.usos||[]).map(pid=>{const p=s.productos.find(x=>x.id===pid);return p?{id:p.id,nombre:p.nombre}:null;}).filter(Boolean);
  return {id:m.id,nombre:m.nombre,categoria:m.categoria,unidad:m.unidad,...c,proveedores:provs,precio:m.precio,plazoDias:m.plazoDias,minimoCompra:m.minimoCompra,maxSuministro:m.maxSuministro,reorden:m.reorden,almacenamiento:m.almacenamiento,vidaUtilDias:m.vidaUtilDias,
    inspeccionMin:minutosInspeccion(m),usos,lotes:(m.lotes||[]).slice(-10).reverse().map(l=>({id:l.id,compra:l.compra,proveedor:l.proveedor,cantidad:l.cantidad,estado:l.estado,fecha:l.fecha,hora:l.hora,bloqueado:l.bloqueado||0,motivo:l.motivo||null})),
    movimientos:(m.mov||[]).slice(-20).reverse(),compras};
}
