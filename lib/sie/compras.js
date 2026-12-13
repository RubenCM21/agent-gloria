// A3 Abastecimiento: reposición automática dentro del límite delegado, orden de compra y recepción aceptada.
import {sumarDias,dinero,soles,fd,registrar,siguienteId,pedirAprobacion,exigir,entero,ROLES} from './base.js';
import {mrp} from './planeamiento.js';
import {recibirInsumo,evaluarProveedores,movimiento,LECHE} from './insumos.js';
import {absDe,absDeFecha} from './reloj.js';
import {fuenteDeEventos} from './wes.js';

const ABIERTAS=['PROPUESTA','ENVIADA','PARCIAL'];
export const AUTO='Agente de Abastecimiento';

// ABA-01: si el material proyectado queda bajo su punto de reorden, A2 crea la orden. Dentro del límite delegado sale sola;
// por encima del límite espera a Gerencia (control EXCESO).
export function proponerCompra(s,{material,cantidad,limite=null,urgencia='NORMAL',complemento=false},{actor}){
  const m=s.materiales.find(x=>x.id===material);
  exigir(m,'Material no encontrado.',{status:404});
  const abierta=s.compras.find(c=>c.material===m.id&&ABIERTAS.includes(c.estado));
  exigir(complemento||!abierta,`Ya existe la orden ${abierta?.id} abierta para ${m.nombre}.`,{regla:'No se duplica el abastecimiento'});
  const q=entero(cantidad,'Cantidad',{min:1,max:1000000});
  // Se descartan los proveedores que no cumplen, se comparan los factibles y, si ninguno cubre solo, la compra se divide.
  const ev=evaluarProveedores(s,{material:m.id,cantidad:q,limite,urgencia});
  exigir(ev.reparto.length,`Ningún proveedor puede entregar ${m.nombre.toLowerCase()} ahora: ${ev.descartados.map(d=>`${d.nombre.replace(/ \(ficticio[^)]*\)/,'')} (${d.motivo.toLowerCase()})`).join('; ')||'no hay proveedores compatibles'}.`,{regla:ev.regla});
  const grupo=ev.dividida?siguienteId(s,'GRP'):null,hechas=[];
  for(const r of ev.reparto){
    const prov=s.proveedores.find(p=>p.id===r.proveedor),qi=entero(r.cantidad,'Cantidad',{min:1,max:1000000});
    const compra={id:siguienteId(s,'OC'),material:m.id,cantidad:qi,precio:r.precio,proveedor:prov.id,proveedorNombre:prov.nombre,subtotal:dinero(qi*r.precio),estado:'PROPUESTA',creada:s.hoy,creadaAbs:absDe(s),eta:r.llega,plazoDias:r.plazoDias,recibida:0,aceptada:0,factura:null,urgencia,
      comparacion:{opciones:ev.opciones.map(o=>({proveedor:o.proveedor,nombre:o.nombre,precio:o.precio,plazoDias:o.plazoDias,cumplimiento:o.cumplimiento,calidad:o.calidad,puntaje:o.puntaje})),descartados:ev.descartados,dividida:ev.dividida,grupo,regla:ev.regla},grupo};
    s.compras.push(compra);hechas.push(compra);
    const dentro=compra.subtotal<=s.politicas.compraAutomaticaMax;
    const datos=[['Stock',`${m.stock} ${m.unidad}`,'MM'],['Punto de reorden',m.reorden,'MM'],['Plazo del proveedor',`${r.plazoDias} días`,'Proveedor'],['Precio',soles(r.precio),'Contrato (sintético)'],['Límite delegado',soles(s.politicas.compraAutomaticaMax),'Política'],
      ...(ev.descartados.length?[['Proveedores descartados',ev.descartados.map(d=>`${d.nombre.replace(/ \(ficticio[^)]*\)/,'')}: ${d.motivo}`).join('; '),'Abastecimiento']]:[]),...(ev.dividida?[['Compra dividida',`${hechas.length} de ${ev.reparto.length} proveedores`,'Abastecimiento']]:[])];
    registrar(s,{agente:'A3',para:dentro?'Proveedor':ROLES.gerencia,nivel:'propone',actor,titulo:`${compra.id}: ${qi} ${m.unidad} de ${m.nombre}`,detalle:`${soles(compra.subtotal)} más IGV. Llegada estimada ${fd(s,compra.eta)}.${ev.dividida?` Compra dividida entre ${ev.reparto.length} proveedores porque ninguno cubre solo la cantidad.`:''}`,
      regla:'ABA-01 Reposición automática si el material proyectado queda bajo su punto de reorden y la compra no pasa del límite.',datos});
    if(dentro){
      compra.estado='ENVIADA';
      registrar(s,{agente:'A3',para:'Proveedor',nivel:'ejecuta',actor,titulo:`${compra.id} enviada a ${prov.nombre}`,detalle:`Dentro del límite delegado (${soles(compra.subtotal)} de ${soles(s.politicas.compraAutomaticaMax)}): no necesita autorización.`,regla:'Lo que cabe en el límite delegado es regla, no decisión.'});
    }else pedirAprobacion(s,{agente:'A3',tipo:'EXCESO',rol:'gerencia',ref:compra.id,titulo:`Autorizar ${compra.id} por ${soles(compra.subtotal)}`,detalle:`${qi} ${m.unidad} de ${m.nombre} a ${prov.nombre}. Supera el límite delegado de ${soles(s.politicas.compraAutomaticaMax)}.`,
      regla:'Una compra sobre el límite delegado la autoriza Gerencia.',datos});
  }
  if(!ev.cubierto)registrar(s,{agente:'A3',para:'A2',nivel:'alerta',actor,titulo:`${m.nombre}: los proveedores cubren solo ${q-ev.faltante} de ${q} ${m.unidad}`,detalle:`Faltan ${ev.faltante.toLocaleString('es-PE')} ${m.unidad}. Planeamiento revisa las órdenes que dependen de este material.`,regla:'ABA-14 Si ningún proveedor alcanza se informa a Planeamiento con la cantidad que falta.'});
  return hechas[0];
}
export function decidirCompra(s,aprobacion,decision,{motivo,actor}){
  const c=s.compras.find(x=>x.id===aprobacion.ref),m=s.materiales.find(x=>x.id===c.material);
  c.estado=decision==='APROBAR'?'ENVIADA':'ANULADA';
  if(decision==='APROBAR')c.eta=sumarDias(s.hoy,c.plazoDias??m.plazoDias);
  registrar(s,{agente:'A3',para:decision==='APROBAR'?'Proveedor':null,nivel:decision==='APROBAR'?'autoriza':'rechaza',actor,titulo:`${c.id} ${decision==='APROBAR'?'autorizada y enviada al proveedor':'rechazada'}`,detalle:motivo,regla:`Autoriza: ${ROLES.gerencia}.`});
}

// Recepción en el WMS: al almacén entra solo lo aceptado. Si hay una diferencia, queda registrada.
export function recibirCompra(s,{compra,recibido,aceptado},{actor}){
  const c=s.compras.find(x=>x.id===compra);
  exigir(c&&['ENVIADA','PARCIAL'].includes(c.estado),'Solo se recibe una orden enviada y abierta.',{regla:'Sin orden aprobada no hay recepción'});
  exigir(s.hoy>=c.eta,`El proveedor entrega el ${fd(s,c.eta)}.`);
  const pendiente=c.cantidad-c.aceptada;
  const r=entero(recibido,'Cantidad recibida',{min:1,max:pendiente});
  const a=aceptado===undefined||aceptado===''?r:entero(aceptado,'Cantidad aceptada',{min:0,max:r});
  const m=s.materiales.find(x=>x.id===c.material);
  c.recibida+=r;c.aceptada+=a;(c.recepciones||(c.recepciones=[])).push({fecha:s.hoy,recibida:r,aceptada:a});
  // Lo aceptado en el andén entra a inspección de Calidad: pasa a stock apto cuando termina su evaluación (según la categoría).
  if(a>0&&m.id!==LECHE)recibirInsumo(s,m,{cantidad:a,compra:c.id,proveedor:c.proveedor,noConforme:c.noConforme?Math.round(a*c.noConforme):0});else if(a>0){m.stock+=a;movimiento(s,m,{tipo:'HABILITADO',cantidad:a,ref:c.id});}
  if(r>a)movimiento(s,m,{tipo:'RECHAZADO_EN_ANDEN',cantidad:r-a,ref:c.id,detalle:'No aceptado al recibir'});
  c.estado=c.aceptada>=c.cantidad?'RECIBIDA':'PARCIAL';
  if(c.estado==='PARCIAL')c.eta=sumarDias(s.hoy,3);
  registrar(s,{agente:'A4',para:'A6',nivel:a<r||c.estado==='PARCIAL'?'alerta':'ejecuta',actor,titulo:`Recepción de ${c.id}: ${a} aceptadas de ${r} recibidas`,
    detalle:c.estado==='PARCIAL'?`Quedan ${c.cantidad-c.aceptada} ${m.unidad} pendientes; el proveedor completa el ${fd(s,c.eta)}.`:'Orden completa.',regla:'ALM-01 Toda compra se registra al llegar. Al stock solo entra lo aceptado; la factura se coteja contra eso.',
    datos:[['Ordenado',c.cantidad,'MM'],['Aceptado acumulado',c.aceptada,'WMS/QM'],['Stock apto ahora',m.stock,'MM']]});
}

// ¿Cuánto avisa el proveedor que enviará? (Guion sintético del escenario de faltante.)
export const llegadaPrevista=(s,o)=>{
  const aviso=s.avisosProveedor?.[o.material],pendiente=o.cantidad-o.aceptada;
  return aviso&&!o.aceptada&&s.compras.find(x=>x.material===o.material)===o?Math.min(aviso,pendiente):pendiente;
};

// Hora a la que el camión del proveedor llega a planta el día de la entrega (06:00–07:15, antes de que arranque producción a las 08:30
// incluso con la inspección más larga de 1 h). La leche cruda sigue su propio acopio.
export const horaLlegadaOC=o=>o.material===LECHE?0:360+((parseInt(String(o.id).replace(/\D/g,''),10)||0)%6)*15;
export const llegaYa=(s,o)=>o.eta<s.hoy||(o.eta===s.hoy&&(s.min??0)>=horaLlegadaOC(o));
// La llegada de cada OC es un evento del reloj: a esa hora el almacén la recibe y Calidad empieza a inspeccionarla.
fuenteDeEventos(s=>{
  const ahora=absDe(s);let m=null;
  for(const o of s.compras||[]){
    if(!['ENVIADA','PARCIAL'].includes(o.estado)||!o.eta)continue;
    const x=absDeFecha(s,o.eta,horaLlegadaOC(o))+1e-4;if(x>ahora+1e-6&&(m===null||x<m))m=x;
  }
  return m;
});

// El agente repone y recibe sin intervención: crea la orden que hace falta y registra la llegada el día que toca.
export function abastecimientoAutomatico(s,reportar){
  let cambio=false;
  for(const m of mrp(s).filter(x=>x.sugerido&&!s.compras.some(c=>c.material===x.id&&ABIERTAS.includes(c.estado)))){
    try{proponerCompra(s,{material:m.id,cantidad:m.sugerido},{actor:AUTO});cambio=true;}
    catch(e){if(e.name!=='ReglaError')throw e;reportar(`oc:${m.id}`,`No se pudo reponer ${m.nombre}`,e.message,'A2');}
  }
  for(const o of s.compras.filter(x=>['ENVIADA','PARCIAL'].includes(x.estado)&&llegaYa(s,x))){
    const q=llegadaPrevista(s,o);
    try{recibirCompra(s,{compra:o.id,recibido:q,aceptado:q},{actor:'Agente de Almacén'});cambio=true;}
    catch(e){if(e.name!=='ReglaError')throw e;reportar(`rc:${o.id}`,`No se pudo recibir ${o.id}`,e.message,'A4');}
  }
  return cambio;
}
