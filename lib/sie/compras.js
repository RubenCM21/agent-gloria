// A6 Abastecimiento y compras: reposición, orden de compra, recepción aceptada.
import {sumarDias,dinero,soles,fd,registrar,siguienteId,pedirAprobacion,exigir,entero,ROLES} from './base.js';

export function proponerCompra(s,{material,cantidad},{actor}){
  const m=s.materiales.find(x=>x.id===material);
  exigir(m,'Material no encontrado.',{status:404});
  const abierta=s.compras.find(c=>c.material===m.id&&['PROPUESTA','ENVIADA','PARCIAL'].includes(c.estado));
  exigir(!abierta,`Ya existe la orden ${abierta?.id} abierta para ${m.nombre}.`,{regla:'No se duplica el abastecimiento'});
  const q=entero(cantidad,'Cantidad',{min:1,max:1000000});
  const prov=s.proveedores.find(p=>p.id===m.proveedor);
  exigir(prov?.estado==='HABILITADO','El proveedor no está habilitado.');
  const compra={id:siguienteId(s,'OC'),material:m.id,cantidad:q,precio:m.precio,proveedor:prov.id,proveedorNombre:prov.nombre,subtotal:dinero(q*m.precio),estado:'PROPUESTA',creada:s.hoy,eta:sumarDias(s.hoy,m.plazoDias),recibida:0,aceptada:0,factura:null};
  s.compras.push(compra);
  registrar(s,{agente:'A6',nivel:'propone',actor,titulo:`${compra.id}: ${q} ${m.unidad} de ${m.nombre}`,detalle:`${soles(compra.subtotal)} más IGV. Llegada estimada ${fd(s,compra.eta)}.`,
    regla:'El agente propone; el Jefe de Compras autoriza la orden.',datos:[['Stock',`${m.stock} ${m.unidad}`,'MM'],['Punto de reorden',m.reorden,'MM'],['Plazo del proveedor',`${m.plazoDias} días`,'Proveedor'],['Precio',soles(m.precio),'Contrato (sintético)']]});
  pedirAprobacion(s,{agente:'A6',tipo:'OC',rol:'compras',ref:compra.id,titulo:`Aprobar ${compra.id} por ${soles(compra.subtotal)}`,detalle:`${q} ${m.unidad} de ${m.nombre} a ${prov.nombre}.`,regla:'Orden de compra: Jefe de Compras.'});
  return compra;
}
export function decidirCompra(s,aprobacion,decision,{motivo,actor}){
  const c=s.compras.find(x=>x.id===aprobacion.ref),m=s.materiales.find(x=>x.id===c.material);
  c.estado=decision==='APROBAR'?'ENVIADA':'ANULADA';
  if(decision==='APROBAR')c.eta=sumarDias(s.hoy,m.plazoDias);
  registrar(s,{agente:'A6',nivel:decision==='APROBAR'?'autoriza':'rechaza',actor,titulo:`${c.id} ${decision==='APROBAR'?'aprobada y enviada al proveedor':'rechazada'}`,detalle:motivo,regla:`Autoriza: ${ROLES.compras}.`});
}
export function recibirCompra(s,{compra,recibido,aceptado},{actor}){
  const c=s.compras.find(x=>x.id===compra);
  exigir(c&&['ENVIADA','PARCIAL'].includes(c.estado),'Solo se recibe una orden aprobada y abierta.',{regla:'Sin orden aprobada no hay recepción'});
  exigir(s.hoy>=c.eta,`El proveedor entrega el ${fd(s,c.eta)}.`);
  const pendiente=c.cantidad-c.aceptada;
  const r=entero(recibido,'Cantidad recibida',{min:1,max:pendiente});
  const a=aceptado===undefined||aceptado===''?r:entero(aceptado,'Cantidad aceptada',{min:0,max:r});
  const m=s.materiales.find(x=>x.id===c.material);
  c.recibida+=r;c.aceptada+=a;m.stock+=a;
  c.estado=c.aceptada>=c.cantidad?'RECIBIDA':'PARCIAL';
  registrar(s,{agente:'A6',nivel:a<r||c.estado==='PARCIAL'?'alerta':'ejecuta',actor,titulo:`Recepción de ${c.id}: ${a} aceptadas de ${r} recibidas`,
    detalle:c.estado==='PARCIAL'?`Quedan ${c.cantidad-c.aceptada} ${m.unidad} pendientes.`:'Orden completa.',regla:'Al stock solo entra lo aceptado; la factura se coteja contra eso.',
    datos:[['Ordenado',c.cantidad,'MM'],['Aceptado acumulado',c.aceptada,'WMS/QM'],['Stock resultante',m.stock,'MM']]});
}
