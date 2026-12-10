// Asistente empresarial. Identifica qué agentes y registros hacen falta, los consulta y devuelve una respuesta verificable:
// cada afirmación sale de un documento, fecha o valor existente (con su referencia). Un modelo de lenguaje, si se usa, solo redacta
// estos mismos hechos (ver ia.js); nunca reemplaza a la base de datos. Si falta información, lo dice.
import {suma,dinero,soles,fd,sumarDias} from './base.js';
import {estadosFinancieros} from './contabilidad.js';
import {vistaFinanzas} from './finanzas_vista.js';
import {vistaIncidencias,incidenciasSueltas,traza} from './torre.js';
import {genealogia} from './planta.js';
import {capacidad} from './planeamiento.js';

const sinTilde=t=>String(t||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'');
const nombreProd=(s,id)=>s.productos.find(p=>p.id===id)?.corto||id;
const nombreCli=(s,id)=>s.clientes.find(c=>c.id===id)?.nombre||id;
const R=(tipo,id,extra={})=>({tipo,id,...extra});

const INTENCIONES=[
  {id:'caja',claves:[/(cuanto|que).*(dinero|caja|efectivo|plata|liquidez).*(tenem|hay|dispon)|dinero disponible|saldo de caja|cuanta caja/],fn:caja},
  {id:'facturas',claves:[/factura.*(pendiente|abierta|por cobrar|vencida)|(pendiente|vencida).*factura|por cobrar|cartera/],fn:facturasPendientes},
  {id:'riesgo',claves:[/pedido.*(riesgo|atrasad|tarde|retras)|en riesgo/],fn:pedidosEnRiesgo},
  {id:'op',claves:[/(por que|motivo|razon).*(op-|orden de produccion|se genero|se creo.*op)|(op-[a-z]+-\d+)/],fn:porQueOP},
  {id:'maquina',claves:[/(por que).*(no se compro|no se reemplaz|no se cambio).*(maquina|equipo)|maquina nueva|reemplaz/],fn:porQueNoMaquina},
  {id:'proveedor',claves:[/(por que|motivo|razon).*(proveedor|oc-)|se selecciono.*proveedor|por que.*(se compro|compraron) (a|en|de) /],fn:porQueProveedor},
  {id:'incidencia',claves:[/cuanto cost.*(incidencia|resolver)|costo.*(incidencia|resolver)|inc-\d+/],fn:costoIncidencia},
  {id:'rentables',claves:[/(producto|productos).*(rentable|margen|ganancia|utilidad)|mas rentable/],fn:productosRentables},
  {id:'rentabilidad',claves:[/(por que|motivo|razon).*(disminu|baj|cay|reduj).*(rentabilidad|margen|utilidad)|rentabilidad.*(disminu|baj|cay)/],fn:cambioRentabilidad},
  {id:'demanda',claves:[/(que (sucederia|pasaria|ocurriria)|si aumenta|que pasa si).*(demanda|pedidos|ventas)|aumento.*demanda/],fn:queSiDemanda},
  {id:'actividad',claves:[/(cuantas|cuantos).*(solicitud|cotizacion|pedido).*(hoy|dia|semana)|actividad automatica|demanda automatica/],fn:resumenActividad}
];
export const EJEMPLOS=['¿Cuánto dinero tenemos disponible?','¿Qué facturas están pendientes?','¿Qué pedidos están en riesgo?','¿Qué productos son más rentables?','¿Por qué disminuyó la rentabilidad?','¿Qué sucedería si aumenta la demanda?','¿Por qué se generó OP-UHT-1305?','¿Cuánto costó resolver INC-001?','¿Por qué no se compró una máquina nueva?'];

export function responder(s,pregunta){
  const q=sinTilde(pregunta).replace(/[¿?¡!]/g,' ').replace(/\s+/g,' ').trim();
  const t0=s.hoy;
  if(q.length<4)return {intencion:null,titulo:'Escribe tu pregunta',hechos:[],refs:[],limite:'La pregunta está vacía.',ejemplos:EJEMPLOS,fecha:t0};
  const i=INTENCIONES.find(x=>x.claves.some(r=>r.test(q)));
  if(!i)return {intencion:null,titulo:'No encontré cómo responder eso con los registros',hechos:[],refs:[],limite:'No reconozco qué agentes o documentos consultar para esa pregunta. No voy a inventar una respuesta.',ejemplos:EJEMPLOS,fecha:t0};
  const r=i.fn(s,q,pregunta);
  return {intencion:i.id,fecha:t0,ejemplos:[],...r};
}

function caja(s){
  const E=estadosFinancieros(s),c=E.mayor.find(x=>x.cuenta===10)?.saldo||0,F=vistaFinanzas(s).resumen;
  return {titulo:`Caja disponible: ${soles(c)}`,hechos:[`Saldo de efectivo según el libro mayor al ${fd(s,s.hoy)}: ${soles(c)} (cuenta 10).`,
    `Por cobrar de clientes: ${soles(F.porCobrar)}, de los cuales ${soles(F.vencido)} están vencidos.`,`Por pagar a proveedores con factura aprobada: ${soles(F.porPagar)}; compromisos de compra sin factura: ${soles(F.comprometido)}.`,
    F.deficit?`La caja proyectada queda negativa (mínimo ${soles(F.minimoProyectado)}).`:`Caja mínima proyectada en 5 semanas: ${soles(F.minimoProyectado)}.`],
    refs:[R('cuenta','10',{valor:c,fecha:s.hoy}),R('cuenta','12',{valor:F.porCobrar}),R('cuenta','42',{valor:F.porPagar})]};
}
function facturasPendientes(s){
  const ab=s.cxc.filter(f=>f.saldo>0.004).sort((a,b)=>a.vence.localeCompare(b.vence));
  if(!ab.length)return {titulo:'No hay facturas pendientes',hechos:['Todas las facturas emitidas están cobradas.'],refs:[]};
  const venc=ab.filter(f=>f.vence<s.hoy);
  return {titulo:`${ab.length} facturas con saldo (${venc.length} vencidas)`,hechos:[`Saldo total por cobrar: ${soles(dinero(suma(ab,f=>f.saldo)))}; vencido: ${soles(dinero(suma(venc,f=>f.saldo)))}.`,
    ...ab.slice(0,8).map(f=>`${f.id}${f.anticipo?' (anticipo)':''} de ${nombreCli(s,f.cliente)}: saldo ${soles(f.saldo)}, vence el ${fd(s,f.vence)}${f.vence<s.hoy?' (vencida)':''}.`)],
    refs:ab.slice(0,8).map(f=>R('factura',f.id,{valor:f.saldo,fecha:f.vence})),limite:ab.length>8?`Se muestran las 8 que vencen primero de ${ab.length}.`:null};
}
function pedidosEnRiesgo(s){
  const r=[];
  for(const c of s.casos.filter(x=>x.estado==='ABIERTO')){
    const tarde=(c.entregas||[]).find(e=>!['ENTREGADA','ENTREGA_PARCIAL','RECHAZADA','ANULADA'].includes(e.estado)&&e.fecha<s.hoy);
    if(tarde)r.push({c,motivo:`la entrega ${tarde.n} debía salir el ${fd(s,tarde.fecha)} y sigue ${tarde.estado.toLowerCase()}`});
    else if((c.entregas||[]).some(e=>e.bloqueada))r.push({c,motivo:`tiene una entrega bloqueada: ${c.entregas.find(e=>e.bloqueada).bloqueada}`});
    else if(c.cotizacion&&!c.pedido&&c.atencion)r.push({c,motivo:c.atencion.causa});
  }
  if(!r.length)return {titulo:'Ningún pedido está en riesgo ahora',hechos:[`Se revisaron ${s.casos.filter(c=>c.estado==='ABIERTO').length} casos abiertos: ninguno tiene entregas vencidas ni bloqueadas.`],refs:[]};
  return {titulo:`${r.length} pedido${r.length>1?'s':''} en riesgo`,hechos:r.slice(0,8).map(x=>`${x.c.pedido?.id||x.c.id} (${nombreCli(s,x.c.cliente)}): ${x.motivo}.`),refs:r.slice(0,8).map(x=>R('pedido',x.c.id,{fecha:s.hoy}))};
}
function porQueOP(s,q,original){
  const id=(String(original).match(/OP-[A-Z]+-\d+/i)||[])[0]?.toUpperCase();
  const p=id?s.plan.find(x=>x.id===id):null;
  if(!p)return {titulo:'Necesito el código de la OP',hechos:[],refs:[],limite:`Indica una orden existente, por ejemplo ${s.plan.at(-1)?.id||'OP-UHT-1301'}.`};
  const res=s.reservas.filter(r=>r.lote===p.lote||r.op===p.id),casos=[...new Set(res.map(r=>r.caso))];
  const hechos=[`${p.id}: ${p.cantidad} cajas de ${nombreProd(s,p.producto)} para el ${fd(s,p.fecha)}, estado ${p.estado.toLowerCase()}.`,
    `Demanda comprometida cubierta: ${p.comprometido||0} cajas${casos.length?` (pedidos ${casos.join(', ')})`:''}.`];
  if(p.cantidad>(p.comprometido||0))hechos.push(`El resto (${p.cantidad-(p.comprometido||0)} cajas) es reposición o pronóstico de Planeamiento, no demanda comprometida.`);
  if(p.tipo)hechos.push(`Tipo de orden registrado: ${p.tipo}.`);
  const ev=s.eventos.find(e=>`${e.titulo} ${e.detalle}`.includes(p.id)&&e.agente==='A2');
  if(ev)hechos.push(`Registro de Planeamiento (${fd(s,ev.fecha)}): ${ev.titulo}. ${ev.regla||''}`.trim());
  return {titulo:`Por qué existe ${p.id}`,hechos,refs:[R('op',p.id,{fecha:p.fecha}),...casos.map(c=>R('pedido',c))]};
}
function porQueProveedor(s,q,original){
  const id=(String(original).match(/OC-\d+/i)||[])[0]?.toUpperCase();
  const c=id?s.compras.find(x=>x.id===id):s.compras.at(-1);
  if(!c)return {titulo:'No hay compras registradas',hechos:[],refs:[],limite:'Todavía no existe ninguna orden de compra.'};
  const cmp=c.comparacion;
  const hechos=[`${c.id}: ${c.cantidad} de ${s.materiales.find(m=>m.id===c.material)?.nombre||c.material} a ${c.proveedorNombre} a ${soles(c.precio)} por unidad, llega el ${fd(s,c.eta)}.`];
  if(cmp?.opciones?.length){
    const o=[...cmp.opciones].sort((a,b)=>b.puntaje-a.puntaje);
    hechos.push(`Abastecimiento comparó ${o.length} proveedor(es) por precio, plazo, cumplimiento y calidad:`);
    for(const x of o)hechos.push(`${x.nombre.replace(/ \(ficticio[^)]*\)/,'')}: precio ${soles(x.precio)}, plazo ${x.plazoDias} d, cumplimiento ${x.cumplimiento} %, calidad ${x.calidad} %, puntaje ${x.puntaje}${x===o[0]?' ← elegido (mejor puntaje)':''}.`);
  }
  else return {titulo:`Compra ${c.id}`,hechos,refs:[R('compra',c.id,{fecha:c.creada})],limite:'La orden no guardó la comparación de proveedores, por eso no puedo explicar el motivo de la elección.'};
  return {titulo:`Por qué ${c.proveedorNombre.replace(/ \(ficticio[^)]*\)/,'')} para ${c.id}`,hechos,refs:[R('compra',c.id,{fecha:c.creada})]};
}
function porQueNoMaquina(s){
  const re=(s.mant?.reemplazos||[]);
  if(!re.length)return {titulo:'No hay una evaluación de reemplazo registrada',hechos:['Mantenimiento no ha abierto ninguna evaluación de reparar o reemplazar un equipo.'],refs:[],limite:'Sin evaluación no hay un análisis económico que citar: una compra de máquina solo se propone tras una falla repetitiva, obsolescencia o condición insegura.'};
  return {titulo:`${re.length} evaluación(es) de reemplazo registradas`,hechos:re.slice(-5).map(r=>`${r.id}: estado ${String(r.estado).toLowerCase()}${r.decision?`, decisión ${r.decision}`:''}${r.motivo?`. ${r.motivo}`:''}`),refs:re.slice(-5).map(r=>R('reemplazo',r.id))};
}
function costoIncidencia(s,q,original){
  const id=(String(original).match(/(INC|SIM)-\d+/i)||[])[0]?.toUpperCase();
  const lista=vistaIncidencias(s);
  const i=id?lista.find(x=>x.id===id):lista[0];
  if(!i){const sueltas=incidenciasSueltas(s);
    return {titulo:'No hay una incidencia combinada registrada',hechos:sueltas.length?[`Hay ${sueltas.length} incidencias de un solo agente; solo las combinadas guardan costo de resolución.`]:[],refs:[],limite:'Provoca una incidencia desde Orquestación → Incidencias → Simular para registrar su costo.'};}
  return {titulo:`${i.id}: costo registrado ${soles(i.costo.registrado)}`,hechos:[`Estado: ${i.estado.replaceAll('_',' ').toLowerCase()}. Detectada el ${fd(s,i.detectada.fecha)}.`,`Gastos de terceros creados desde la detección: ${soles(i.costo.gastos)}; compras nuevas: ${soles(i.costo.compras)}.`,i.costo.nota,i.resultado||'Aún no está resuelta.'],refs:[R('incidencia',i.id,{valor:i.costo.registrado,fecha:i.detectada.fecha})]};
}
function productosRentables(s){
  const F=vistaFinanzas(s).rentabilidad,vend=F.productos.filter(p=>p.ventas>0);
  const hechos=F.productos.map(p=>`${p.nombre}: precio de lista ${soles(p.precioLista)}, costo estándar ${soles(p.costoEstandar)} → margen de lista ${p.margenLista} %.${p.ventas>0?` Realizado: ${soles(p.ventas)} vendidos, utilidad ${soles(p.utilidad)} (${p.margenReal} %).`:' Aún sin ventas facturadas.'}`);
  return {titulo:vend.length?`Más utilidad realizada: ${vend[0].corto}`:'Todavía no hay ventas facturadas',hechos,refs:F.productos.map(p=>R('producto',p.id,{valor:p.utilidad})),limite:vend.length?null:'La rentabilidad realizada necesita facturas; se muestra el margen de lista.'};
}
function cambioRentabilidad(s){
  const F=s.cxc.filter(f=>f.caso&&!f.anticipo).sort((a,b)=>a.emitida.localeCompare(b.emitida));
  if(F.length<4)return {titulo:'Todavía no hay datos suficientes',hechos:[`Solo hay ${F.length} factura(s) de venta.`],refs:[],limite:'Necesito al menos dos periodos con ventas para comparar la rentabilidad.'};
  const mitad=Math.floor(F.length/2),a=F.slice(0,mitad),b=F.slice(mitad);
  const m=g=>{const v=suma(g,f=>f.subtotal),c=suma(g,f=>suma(f.lineas,l=>l.costo));return v?(v-c)/v*100:null;};
  const ma=m(a),mb=m(b),extra=dinero(suma(s.contingencias||[],g=>g.base||0)),mermas=dinero(suma(s.mermas||[],x=>x.costo||0));
  const hechos=[`Margen bruto de las ${a.length} primeras facturas (hasta el ${fd(s,a.at(-1).emitida)}): ${ma.toFixed(1)} %.`,`Margen de las ${b.length} siguientes (desde el ${fd(s,b[0].emitida)}): ${mb.toFixed(1)} %.`,
    `Cambio: ${(mb-ma).toFixed(1)} puntos.`,`Costos fuera del costo estándar registrados: servicios de terceros por contingencias ${soles(extra)}, mermas ${soles(mermas)}.`];
  const mixA=Object.fromEntries(s.productos.map(p=>[p.id,suma(a.flatMap(f=>f.lineas.filter(l=>l.producto===p.id)),l=>l.subtotal)])),mixB=Object.fromEntries(s.productos.map(p=>[p.id,suma(b.flatMap(f=>f.lineas.filter(l=>l.producto===p.id)),l=>l.subtotal)]));
  const ta=suma(Object.values(mixA),x=>x)||1,tb=suma(Object.values(mixB),x=>x)||1;
  hechos.push(`Mezcla de ventas: ${s.productos.map(p=>`${p.corto} ${(mixA[p.id]/ta*100).toFixed(0)} % → ${(mixB[p.id]/tb*100).toFixed(0)} %`).join('; ')}.`);
  return {titulo:mb<ma?'La rentabilidad bajó entre los dos periodos':'La rentabilidad no bajó entre los dos periodos',hechos,refs:[R('factura',a[0].id,{fecha:a[0].emitida}),R('factura',b.at(-1).id,{fecha:b.at(-1).emitida})],
    limite:'Es una comparación entre dos mitades de las facturas existentes; la mezcla y los costos extra son lo que el registro permite explicar.'};
}
function queSiDemanda(s){
  const A=s.actividad;
  if(!A)return {titulo:'Sin perfil de demanda',hechos:[],refs:[],limite:'La actividad automática no está activada: no hay una demanda de referencia para escalar.'};
  const base=A.config.solicitudesPorDiaHabil,cap=s.plan.length?s.plan.slice(-6).map(p=>{try{return capacidad(s,p);}catch{return null;}}).filter(Boolean):[];
  const cajasPorSol=suma(Object.values(A.perfiles),p=>p.peso*((p.cajas[0]+p.cajas[1])/2))/(suma(Object.values(A.perfiles),p=>p.peso)||1);
  const hoy=base*cajasPorSol,mas=base*1.3*cajasPorSol;
  const prod=cap.length?Math.max(...cap.map(c=>c.producible||0)):null;
  const hechos=[`Demanda de referencia: ${base} solicitudes por día hábil, unas ${Math.round(cajasPorSol)} cajas por solicitud → alrededor de ${Math.round(hoy)} cajas por día hábil solicitadas (la aceptación real ronda 80 %).`,
    `Con +30 % de demanda serían ${(base*1.3).toFixed(1)} solicitudes y unas ${Math.round(mas)} cajas por día hábil.`,
    prod?`La mayor producción posible de una orden reciente es ${prod} cajas; si la demanda crece, Planeamiento usaría horas extra y, si no alcanza, maquila (ya lo hace hoy con las mismas reglas).`:'No hay órdenes recientes para comparar capacidad.',
    'Para ver el efecto real, cambia la demanda de referencia y acelera el reloj: Planeamiento, Abastecimiento y Finanzas responden con sus reglas.'];
  return {titulo:'Efecto de una demanda mayor (estimación sobre datos reales)',hechos,refs:[R('configuracion','demanda',{valor:base})],limite:'Es una estimación aritmética sobre el perfil de demanda y la capacidad registrada, no una simulación completa.'};
}
function resumenActividad(s){
  const A=s.actividad;if(!A)return {titulo:'La actividad automática no está activada',hechos:[],refs:[]};
  const c=A.cont;
  return {titulo:`${c.solicitudes} solicitudes automáticas desde el ${fd(s,A.desde)}`,hechos:[`Aceptadas ${c.aceptadas}, modificadas ${c.modificadas}, rechazadas ${c.rechazadas}, sin opción ${c.sinRespuesta}. Pedidos creados: ${c.pedidos}.`,`Cobros automáticos aplicados: ${c.cobros} (parciales ${c.parciales}).`,`Semilla ${A.semilla}: con la misma semilla y el mismo estado se repite exactamente.`],refs:[R('actividad','resumen',{fecha:s.hoy})]};
}
export {traza,genealogia};
