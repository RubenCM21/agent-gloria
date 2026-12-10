// Gestión documental: cada documento sale del estado del negocio (no se guarda aparte) y apunta a los que lo respaldan.
// Todos son simulados y se muestran así: no tienen validez tributaria.
import {producto,soles,suma,activoDe} from './base.js';
import {resultadosLote} from './planta.js';
import {PLANTA} from './maestro.js';
import {tms} from './tms_flota.js';
import {fechaDeAbs,hhmm} from './reloj.js';
import {documentoOP} from './aps.js';

const SIN_VALIDEZ='SIMULADO — SIN VALIDEZ TRIBUTARIA';
const doc=(o)=>({marca:SIN_VALIDEZ,filas:[],tabla:null,rel:[],caso:null,...o});
const rel=(...ids)=>ids.filter(Boolean);

export function documentos(s){
  const L=[],nombre=id=>producto(s,id).corto,cl=id=>s.clientes.find(k=>k.id===id)?.nombre||id;
  for(const c of s.casos){
    const q=c.cotizacion;
    if(q)L.push(doc({id:q.id,tipo:'Cotización',agente:'A1',fecha:c.creado,estado:q.estado,caso:c.id,titulo:`${cl(c.cliente)}, versión ${q.version}`,
      filas:[['Cliente',cl(c.cliente)],['Descuento',`${q.descuento} %`],['Vigente hasta',q.vigencia],['Total con IGV',soles(q.total)]],
      tabla:{cols:['Producto','Cajas','Precio neto','Subtotal'],filas:q.lineas.map(l=>[nombre(l.producto),String(l.cajas),soles(l.neto),soles(l.subtotal)])},deSimulacion:!!c.simulado}));
    if(c.pedido)L.push(doc({id:c.pedido.id,tipo:'Pedido',agente:'A1',fecha:c.pedido.fecha||c.creado,estado:c.estado,caso:c.id,titulo:cl(c.cliente),
      filas:[['Cliente',cl(c.cliente)],['Pago',c.pago],['Total',soles(c.pedido.total)]],rel:rel(q?.id)}));
    for(const e of c.entregas||[]){
      if(e.preparacion)L.push(doc({id:e.preparacion.id,tipo:'Lista de picking',agente:'A4',fecha:e.preparacion.fecha,estado:e.estado,caso:c.id,titulo:`Entrega ${e.n} de ${c.id}`,
        filas:(e.piso?.tareas||[]).map(t=>[t.nombre,`${t.real?`${t.real.ini}–${t.real.fin}`:'pendiente'} · ${t.personal}`]),
        tabla:{cols:['Producto','Lote','Cajas','Ubicación'],filas:e.preparacion.lineas.map(l=>[nombre(l.producto),l.lote,String(l.cajas),l.ubicacion||'—'])},rel:rel(c.pedido?.id,...e.preparacion.lineas.map(l=>`CAL-${l.lote}`))}));
      if(e.guia)L.push(doc({id:e.guia.id,tipo:'Guía de remisión',agente:'A5',fecha:e.guia.fecha,estado:e.estado,caso:c.id,titulo:`${cl(c.cliente)}, entrega ${e.n}`,
        filas:(()=>{const k=s.clientes.find(x=>x.id===c.cliente);return [['Remitente',`Gloria · ${PLANTA.nombre}`],['Destinatario',`${k?.nombre||c.cliente}${k?.ruc?` · RUC ${k.ruc}`:''}`],['Punto de partida',PLANTA.nombre],['Punto de llegada',c.destino?.direccion||k?.direccion||'—'],
          ['Motivo del traslado','Venta'],['Modalidad de transporte','Privado (flota propia)'],['Inicio del traslado',`${e.guia.fecha} · ${e.guia.ruta?.salida||'—'}`],
          ['Vehículo',`${e.guia.nombreVehiculo} (${e.guia.placa})`],['Conductor',e.guia.conductor],['Ruta',e.guia.ruta?.nombre||'—'],['Llegada estimada',e.guia.ruta?.llegada||'—'],['Peso bruto total',`${e.guia.kg} kg`],['Volumen',`${e.guia.m3} m³`],['Unidad de medida','Caja']];})(),
        tabla:{cols:['Producto','Lote','Cajas'],filas:e.guia.lineas.map(l=>[nombre(l.producto),l.lote,String(l.cajas)])},rel:rel(c.pedido?.id,e.preparacion?.id)}));
      if(e.pod)L.push(doc({id:e.pod.firma,tipo:'Acta de recepción',agente:'A5',fecha:e.pod.fecha,estado:'FIRMADA',caso:c.id,titulo:`Firmó ${e.pod.receptor}`,
        filas:[['Hora',e.pod.hora],['Receptor',e.pod.receptor],['Temperatura',e.pod.temperatura==null?'—':`${e.pod.temperatura} °C`],...(e.pod.motivo?[['Observación',e.pod.motivo]]:[])],
        tabla:{cols:['Producto','Enviadas','Recibidas'],filas:e.pod.lineas.map(l=>[nombre(l.producto),String(l.enviadas??l.cajas??''),String(l.recibidas)])},rel:rel(e.guia?.id)}));
    }
  }
  for(const f of s.cxc){
    const c=s.casos.find(k=>k.id===f.caso),e=c?.entregas?.find(x=>x.n===f.entrega);
    L.push(doc({id:f.id,tipo:f.anticipo?'Comprobante de anticipo':'Factura',agente:'A6',fecha:f.emitida,estado:f.estado,caso:f.caso,titulo:cl(f.cliente),
      filas:[['Cliente',cl(f.cliente)],['Vence',f.vence],['Subtotal',soles(f.subtotal)],['IGV',soles(f.igv)],['Total',soles(f.total)],['Saldo',soles(f.saldo)]],
      tabla:f.lineas?.length?{cols:['Producto','Cajas','Precio neto','Subtotal'],filas:f.lineas.map(l=>[nombre(l.producto),String(l.cajas),soles(l.neto),soles(l.subtotal)])}:null,rel:rel(e?.guia?.id,e?.pod?.firma,c?.cotizacion?.id)}));
  }
  for(const p of s.plan.filter(x=>x.estado!=='CANCELADA')){
    const d=documentoOP(s,p.id);
    L.push(doc({id:p.id,tipo:'Orden de producción',agente:'A2',fecha:p.fecha,estado:p.estado,titulo:`${nombre(p.producto)} · ${d.tipoTexto.toLowerCase()}`,
      filas:[['Tipo',d.tipoTexto],['Producto',d.producto],['Cantidad programada',`${d.cantidad.programada} cajas`],['Comprometidas',`${d.cantidad.comprometida} cajas`],['Libre futura',`${Math.max(0,d.cantidad.libre)} cajas`],
        ['Pedidos',d.pedidos.length?d.pedidos.map(x=>`${x.caso}${x.entrega?` E${x.entrega}`:''}: ${x.cajas}`).join(' · '):'Sin pedidos asignados'],
        ['Justificación',d.justificacion],['Receta',`${d.receta.producto} · ${d.receta.componentes} componentes`],['Ruta',d.ruta.join(' → ')],['Trabajadores',String(d.trabajadores)],
        ['Programada',p.fecha],['Horario',`${d.horas.turno} h${d.horas.adicionales?` + ${d.horas.adicionales} h adicionales`:''}${d.horas.parada?` · parada ${d.horas.parada} h`:''}`],
        ['Liberación de Calidad',d.liberacionCalidad],['Disponible para venta',d.disponibilidadComercial],['Costo estimado',soles(d.costoEstimado)],['Lote previsto',d.lotesPrevistos.join(', ')],
        ...(d.restricciones.length?[['Restricciones',d.restricciones.join(' · ')]]:[]),...(d.dependencias.length?[['Dependencias',d.dependencias.join(' · ')]]:[]),
        ['Versión',`v${d.version}${d.versiones.length>1?` · ${d.versiones.slice(-2).map(v=>`v${v.version}: ${v.cambio}`).join(' · ')}`:''}`]],
      tabla:{cols:['Material','Requerido','En stock','En camino','Cubierto'],filas:d.materiales.map(m=>[m.nombre,`${m.requerido} ${m.unidad||''}`,String(m.stock??'—'),String(m.enCamino),m.cubierto?'Sí':'Falta'])},
      rel:rel(...s.lotes.filter(l=>l.origen===p.id).map(l=>`ING-${l.id}`),...d.pedidos.map(x=>s.casos.find(k=>k.id===x.caso)?.pedido?.id))}));
  }
  for(const o of s.compras){
    const m=s.materiales.find(k=>k.id===o.material);
    L.push(doc({id:o.id,tipo:'Orden de compra',agente:'A3',fecha:o.creada,estado:o.estado,titulo:`${o.proveedorNombre.replace(/ \(ficticio\)/,'')}: ${m.nombre}`,
      filas:[['Proveedor',o.proveedorNombre],['Cantidad',`${o.cantidad} ${m.unidad}`],['Precio',soles(o.precio)],['Subtotal',soles(o.subtotal)],['Llegada prevista',o.eta]]}));
    (o.recepciones||[]).forEach((r,i)=>L.push(doc({id:`REC-${o.id}-${i+1}`,tipo:'Recepción de compra',agente:'A4',fecha:r.fecha,estado:r.aceptada<r.recibida?'CON DIFERENCIA':'CONFORME',titulo:`${m.nombre}: ${r.aceptada} de ${r.recibida} aceptadas`,
      filas:[['Orden',o.id],['Recibido',`${r.recibida} ${m.unidad}`],['Aceptado',`${r.aceptada} ${m.unidad}`]],rel:rel(o.id)})));
    if(o.factura)L.push(doc({id:o.factura.id,tipo:'Factura de proveedor',agente:'A6',fecha:o.factura.fecha,estado:o.factura.estado,titulo:o.proveedorNombre.replace(/ \(ficticio\)/,''),
      filas:[['Cantidad',String(o.factura.cantidad)],['Precio',soles(o.factura.precio)],['Total',soles(o.factura.total)],['Vence',o.factura.vence],...(o.factura.diferencias||[]).map(d=>['Diferencia',d.texto])],rel:rel(o.id,...(o.recepciones||[]).map((_,i)=>`REC-${o.id}-${i+1}`))}));
  }
  // A3: solicitud de compra con su comparación de proveedores, registros de inspección de insumos, contratos y órdenes de servicio externas.
  for(const o of s.compras){
    const m=s.materiales.find(k=>k.id===o.material),cmp=o.comparacion;
    L.push(doc({id:`SC-${o.id}`,tipo:'Solicitud de compra',agente:'A3',fecha:o.creada,estado:o.estado==='PROPUESTA'?'PENDIENTE':'EMITIDA',titulo:`${m.nombre}: ${o.cantidad} ${m.unidad}`,
      filas:[['Material',`${m.id} · ${m.nombre}`],['Cantidad',`${o.cantidad} ${m.unidad}`],['Urgencia',o.urgencia||'NORMAL'],['Plazo previsto',`${o.plazoDias??m.plazoDias} días`],['Elegido',o.proveedorNombre],...(cmp?.dividida?[['Compra dividida','Sí, entre varios proveedores']]:[])],
      tabla:cmp?{cols:['Proveedor','Precio','Plazo','Cumplimiento','Calidad'],filas:[...cmp.opciones.map(x=>[x.nombre.replace(/ \(ficticio[^)]*\)/,''),soles(x.precio),`${x.plazoDias} d`,`${x.cumplimiento} %`,`${x.calidad} %`]),...cmp.descartados.map(x=>[x.nombre.replace(/ \(ficticio[^)]*\)/,''),'Descartado',x.motivo,'—','—'])]}:null,rel:rel(o.id)}));
  }
  for(const m of s.materiales)for(const l of m.lotes||[])L.push(doc({id:`INS-${l.id}`,tipo:'Registro de inspección de insumos',agente:'QM',fecha:l.fecha,estado:l.estado==='EN_EVALUACION'?'EN EVALUACION':l.estado,titulo:`${m.nombre}: ${l.cantidad} ${m.unidad}`,
    filas:[['Material',m.nombre],['Recibido',`${l.fecha} ${l.hora}`],['Evaluación',`${l.inspeccionMin} min`],['Cantidad',`${l.cantidad} ${m.unidad}`],['Bloqueado',`${l.bloqueado||0} ${m.unidad}`],...(l.cierre?[['Cerrada',`${l.cierre.fecha} ${l.cierre.hora}`]]:[])],rel:rel(l.compra)}));
  for(const c of s.recursosExt||[]){
    L.push(doc({id:c.id,tipo:'Contrato de servicio externo',agente:'A3',fecha:c.fecha,estado:c.estado,titulo:`${c.nombre}: ${c.unidades} unidad(es)`,
      filas:[['Proveedor',c.proveedor],['Categoría',c.categoria],['Motivo',c.motivo],['Llega',`${c.llegaFecha} ${c.llegaHora}`],['Termina',`${c.terminaFecha} ${c.terminaHora}`],['Costo con IGV',soles(c.total)],...(c.gasto?[['Gasto en Finanzas',c.gasto]]:[])],
      tabla:c.trabajos.length?{cols:['Fecha','Hora','Trabajo realizado'],filas:c.trabajos.map(x=>[x.fecha,x.hora,x.detalle])}:null,rel:rel(c.ref,c.gasto)}));
    L.push(doc({id:`OS-${c.id}`,tipo:'Orden de servicio',agente:'A3',fecha:c.fecha,estado:c.estado==='FINALIZADO'?'CUMPLIDA':c.estado==='CANCELADO'?'ANULADA':'EMITIDA',titulo:`${c.nombre} (${c.proveedor.replace(/ \(ficticio\)/,'')})`,
      filas:[['Servicio',c.nombre],['Unidades',String(c.unidades)],['Pedido por',c.agente],['Referencia',c.ref||c.op||'—']],rel:rel(c.id)}));
  }
  for(const v of (s.acopio?.viajes||[]).filter(x=>['EN_INSPECCION','RECIBIDO','EN_RUTA'].includes(x.estado)).slice(-10))L.push(doc({id:`ACO-${v.id}`,tipo:'Registro de acopio',agente:'A3',fecha:v.fecha,estado:v.estado,titulo:`${v.cisterna}: ${Math.round(v.litros).toLocaleString('es-PE')} L`,
    filas:[['Centro de acopio',v.centro],['Cisterna',v.cisterna],['Litros',`${Math.round(v.litros)} L`],['Salida',hhmm(v.saleAbs)],['Llegada',hhmm(v.llegaAbs)],['Origen',v.origen||'PROPIO']]}));
  for(const l of s.lotes){
    const p=producto(s,l.producto);
    L.push(doc({id:`ING-${l.id}`,tipo:'Ingreso de lote',agente:'A4',fecha:l.producido,estado:l.estado,titulo:`${l.id}: ${l.cajas} cajas de ${p.corto}`,
      filas:[['Almacén',s.almacenes.find(a=>a.id===l.almacen)?.nombre||l.almacen],['Ubicación',l.ubicacion||'—'],['Vence',l.vence],['Origen',l.origen]],rel:rel(l.origen&&s.plan.some(x=>x.id===l.origen)?l.origen:null,`CAL-${l.id}`)}));
    if(l.estado!=='EN_INSPECCION'||(l.historial||[]).length)L.push(doc({id:`CAL-${l.id}`,tipo:l.estado==='LIBERADO'?'Certificado de calidad':'Acta de calidad',agente:'QM',fecha:(l.historial||[]).at(-1)?.fecha||l.producido,estado:l.estado,titulo:`${l.id}: ${p.corto}`,
      filas:(l.historial||[]).map(h=>[h.fecha,`${h.estado.replaceAll('_',' ').toLowerCase()}: ${h.detalle}`]),
      tabla:l.estado==='LIBERADO'?{cols:['Ensayo','Resultado','Fuente'],filas:resultadosLote(l)}:null,rel:rel(`ING-${l.id}`)}));
  }
  for(const o of s.ordenesTrabajo){
    const a=activoDe(s,o.activo);
    L.push(doc({id:o.id,tipo:o.tipo==='PREVENTIVA'?'Orden de mantenimiento preventivo':'Orden de mantenimiento correctivo',agente:'PM',fecha:o.fecha,estado:o.estado,titulo:a?.nombre||o.activo,
      filas:[['Máquina',a?.nombre||o.activo],['Duración',`${o.horas} h`],['Técnico',o.tecnico||'—'],...(o.origen?[['Origen',o.origen]]:[]),...(o.cerrada?[['Cerrada',o.cerrada]]:[])]}));
  }
  // Documentos del viaje (TMS). La guía de remisión ya sale de la entrega; aquí van los del viaje: son sintéticos y llevan versión.
  const TIT_TMS={ORDEN_TRANSPORTE:'Orden de transporte',HOJA_RUTA:'Hoja de ruta',MANIFIESTO:'Manifiesto de carga',REGISTRO_TEMPERATURA:'Registro de temperatura',CIERRE_VIAJE:'Cierre del viaje'};
  const lecturas=l=>(l||[]).map(x=>[x.hora,Object.entries(x.aire||{}).map(([k,v])=>`${k} ${v} °C`).join(' · '),Object.entries(x.producto||{}).map(([k,v])=>`${k} ${v} °C`).join(' · ')||'—']);
  for(const d of tms(s).documentos){
    if(d.tipo==='GRE')continue;
    const x=d.datos||{},fecha=fechaDeAbs(s,d.abs),viaje=tms(s).viajes.find(v=>v.id===d.viaje);
    const base={id:d.id,tipo:TIT_TMS[d.tipo]||d.tipo,agente:'A5',fecha,estado:d.estado,caso:d.caso||viaje?.paradas?.[0]?.caso||null,titulo:`${d.viaje}, versión ${d.version}`,filas:[['Viaje',d.viaje],['Versión',String(d.version)],['Emitido',`${fecha} ${hhmm(d.abs)}`],...(d.nota?[['Motivo',d.nota]]:[])],rel:rel(...(viaje?.paradas||[]).map(q=>s.casos.find(c=>c.id===q.caso)?.entregas?.find(e=>e.n===q.n)?.guia?.id))};
    if(d.tipo==='ORDEN_TRANSPORTE')L.push(doc({...base,filas:[...base.filas,['Vehículo',`${x.placa||x.vehiculo}`],['Conductor',x.conductor||'—'],['Auxiliares',(x.auxiliares||[]).join(', ')||'—']],tabla:{cols:['Pedido','Cliente','Destino','Ventana'],filas:(x.paradas||[]).map(q=>[`${q.pedido} · entrega ${q.entrega}`,q.cliente,q.destino,q.ventana])}}));
    else if(d.tipo==='HOJA_RUTA')L.push(doc({...base,filas:[...base.filas,['Salida',x.salida||'—'],['Retorno',x.retorno||'—'],...(x.km!=null?[['Distancia',`${x.km} km`]]:[])],tabla:x.tramos?{cols:['Tramo','Km','Sale','Llega','Vías'],filas:x.tramos.map(t=>[t.de,String(t.km),t.salida,t.llegada,(t.vias||[]).join(', ')])}:{cols:['Cliente','Termina'],filas:(x.paradas||[]).map(q=>[q.cliente,q.fin])}}));
    else if(d.tipo==='MANIFIESTO')L.push(doc({...base,tabla:{cols:['Producto','Planificado (cajas)','Cargado (cajas)','Pallets'],filas:(x.cargaPlanificada||[]).map(q=>[q.producto,String(q.cajas),String((x.cargaEfectiva||[]).find(z=>z.producto===q.producto)?.cajas??'—'),String((x.cargaEfectiva||[]).find(z=>z.producto===q.producto)?.pallets??q.pallets)])}}));
    else if(d.tipo==='REGISTRO_TEMPERATURA')L.push(doc({...base,filas:[...base.filas,['Vehículo',x.vehiculo||'—']],tabla:{cols:['Hora','Aire del compartimento','Núcleo del producto'],filas:lecturas(x.lecturas)}}));
    else if(d.tipo==='CIERRE_VIAJE')L.push(doc({...base,filas:[...base.filas,['Distancia',`${x.km} km`],['Horas del viaje',String(x.horas)],['Costo previsto',soles(x.costoPrevisto)],['Costo efectivo',soles(x.costoEfectivo)]],tabla:{cols:['Entrega','Cliente','Acreditada','Dentro de ventana'],filas:(x.entregas||[]).map(q=>[q.entrega,q.cliente,q.acreditada?'Sí':'No',q.dentroDeVentana?'Sí':'No'])}}));
    else L.push(doc(base));
  }
  return L.sort((a,b)=>String(b.fecha).localeCompare(String(a.fecha)));
}
