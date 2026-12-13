// Asistente empresarial. Identifica qué agentes y registros hacen falta, los consulta y devuelve una respuesta verificable:
// cada afirmación sale de un documento, fecha o valor existente (con su referencia). Un modelo de lenguaje, si se usa, solo redacta
// estos mismos hechos (ver ia.js); nunca reemplaza a la base de datos. Si falta información, lo dice.
import {suma,dinero,soles,fd,sumarDias} from './base.js';
import {estadosFinancieros} from './contabilidad.js';
import {vistaFinanzas} from './finanzas_vista.js';
import {vistaIncidencias,incidenciasSueltas,traza} from './torre.js';
import {genealogia} from './planta.js';
import {capacidad} from './planeamiento.js';
import {seguimientoPedido,seguimientoPedidos,textoSeguimiento} from './seguimiento.js';
import {LECHE} from './insumos.js';
import {vistaA4} from './vista_a4.js';
import {tms} from './tms_flota.js';
import {hhmm,horaAbs,absDe} from './reloj.js';

const sinTilde=t=>String(t||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'');
const nombreProd=(s,id)=>s.productos.find(p=>p.id===id)?.corto||id;
const nombreCli=(s,id)=>s.clientes.find(c=>c.id===id)?.nombre||id;
const R=(tipo,id,extra={})=>({tipo,id,...extra});

const INTENCIONES=[
  {id:'pedidos',claves:[/(que|cuales|cuantos) pedidos|todos los pedidos|pedidos (activos|en curso|abiertos|de hoy|vigentes)|como van los pedidos/],fn:resumenPedidos},
  {id:'pedido',claves:[/\b(ped|caso)-\d+/,/(como va|en que (fase|etapa|paso|estado)|estado|avance|seguimiento|donde (esta|va)).*(pedido|orden|entrega)/,/pedido de (la |el )?[a-z]/],fn:estadoPedido},
  {id:'rendimiento',claves:[/rendimiento|indicador|otif|a tiempo|kpi|desempen|cumplimiento de (las )?entregas|fill rate|nivel de servicio/],fn:rendimiento},
  {id:'almacen',claves:[/almacen|wms|picking|packing|operario|montacargas/],fn:almacenAhora},
  {id:'stock',claves:[/stock|inventario|cuant[ao]s? cajas.*(hay|tenemos|dispon)/],fn:stockAhora},
  {id:'transporte',claves:[/camion|transporte|en ruta|viaje|despacho|guia/],fn:transporteAhora},
  {id:'produccion',claves:[/produccion|produciendo|ops? (de hoy|programad|en curso)|ordenes de produccion/],fn:produccionAhora},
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
  {id:'compras',claves:[/orden(es)? de compra|compras (pendientes|abiertas|en curso)|\boc\b|envases|insumos|abastecimiento/],fn:comprasAbiertas},
  {id:'actividad',claves:[/(cuantas|cuantos).*(solicitud|cotizacion|pedido).*(hoy|dia|semana)|actividad automatica|demanda automatica/],fn:resumenActividad}
];
export const EJEMPLOS=['¿Cómo van los pedidos?','¿En qué fase va el pedido de La Alameda?','¿Cuál es el rendimiento de las entregas?','¿Qué está haciendo el almacén ahora?','¿Qué camiones están en ruta?','¿Qué órdenes de compra están abiertas?','¿Cuánto dinero tenemos disponible?','¿Qué facturas están pendientes?','¿Qué pedidos están en riesgo?','¿Qué productos son más rentables?','¿Por qué disminuyó la rentabilidad?','¿Qué sucedería si aumenta la demanda?','¿Por qué se generó OP-UHT-1305?','¿Cuánto costó resolver INC-001?','¿Por qué no se compró una máquina nueva?'];

export function responder(s,pregunta){
  const q=sinTilde(pregunta).replace(/[¿?¡!]/g,' ').replace(/\s+/g,' ').trim();
  const t0=s.hoy;
  if(q.length<4)return {intencion:null,titulo:'Escribe tu pregunta',hechos:[],refs:[],limite:'La pregunta está vacía.',ejemplos:EJEMPLOS,fecha:t0};
  let i=INTENCIONES.find(x=>x.claves.some(r=>r.test(q)));
  if(!i&&casosMencionados(s,q).length)i=INTENCIONES.find(x=>x.id==='pedido');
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

// ---------- Seguimiento de pedidos, operación en vivo y rendimiento ----------
// Un pedido se reconoce por su número (PED-…), su caso (CASO-…) o el nombre del cliente («La Alameda», «Wiesse»).
function casosMencionados(s,q){
  const ids=[...q.matchAll(/\b(ped|caso)-(\d+)/g)].map(m=>`${m[1].toUpperCase()}-${m[2]}`);
  if(ids.length)return s.casos.filter(c=>ids.includes(c.id)||ids.includes(c.pedido?.id));
  const palabras=q.split(' ').filter(w=>w.length>=5&&!['pedido','pedidos','entrega','entregas','estado','avance','como','fase','etapa','donde','cliente','empresa','distribuidora','comercial','supermercados','bodegas'].includes(w));
  const clientes=s.clientes.filter(c=>palabras.some(w=>sinTilde(c.nombre).split(/[^a-z0-9]+/).includes(w)));
  if(!clientes.length)return [];
  const ids2=new Set(clientes.map(c=>c.id));
  return s.casos.filter(c=>ids2.has(c.cliente)&&(c.pedido||c.estado==='ABIERTO')).slice(-3).reverse();
}
function estadoPedido(s,q){
  const cs=casosMencionados(s,q);
  if(!cs.length)return resumenPedidos(s,q);
  const fs=cs.map(c=>seguimientoPedido(s,c));
  return {titulo:fs.length===1?`${fs[0].pedido||fs[0].caso}: ${fs[0].fase} (${fs[0].avance} %)`:`${fs.length} pedidos encontrados`,
    hechos:fs.flatMap(f=>textoSeguimiento(s,f)),refs:fs.map(f=>R('pedido',f.caso,{fecha:f.fecha}))};
}
function resumenPedidos(s){
  const S=seguimientoPedidos(s),k=S.kpi;
  const hechos=[`${k.pedidos} pedidos en curso y ${k.cotizando} cotizaciones abiertas.`,
    `Por fase: ${Object.entries(S.porFase).filter(([,n])=>n).map(([f,n])=>`${f} ${n}`).join(' · ')}.`,
    ...(k.enRiesgo?[`${k.enRiesgo} requieren atención: ${S.filas.filter(f=>f.salud==='mal').slice(0,4).map(f=>`${f.pedido||f.caso} (${f.motivo})`).join('; ')}.`]:['Ninguno está en riesgo.']),
    ...S.filas.filter(f=>f.pedido&&f.siguiente).slice(0,5).map(f=>`${f.pedido} de ${f.cliente}: ${f.fase}; sigue ${f.siguiente.titulo.charAt(0).toLowerCase()+f.siguiente.titulo.slice(1)} (${f.siguiente.hora}).`)];
  return {titulo:`${k.pedidos} pedidos en curso`,hechos,refs:S.filas.slice(0,6).map(f=>R('pedido',f.caso,{fecha:f.fecha})),limite:S.total>6?'El detalle de cada uno está en Orquestador → Pedidos en curso.':null};
}
function rendimiento(s){
  const k=seguimientoPedidos(s).kpi;
  if(!k.entregadas)return {titulo:'Aún no hay entregas para medir',hechos:[`Hay ${k.pedidos} pedidos en curso; los indicadores se calculan con las entregas ya recibidas.`],refs:[]};
  return {titulo:`Entregas a tiempo: ${k.otif} %`,hechos:[`Se midieron ${k.entregadas} entregas recibidas de los pedidos vigentes y de la última semana.`,
    `A tiempo (en su fecha y dentro de la ventana): ${k.otif} %. Completas: ${k.completas} %. Cajas recibidas sobre lo despachado (fill rate): ${k.fillRate} %.`,
    `Ciclo promedio del pedido a la entrega: ${k.ciclo} días.`,`Por cobrar de estos pedidos: ${soles(k.porCobrar)}.`],refs:[]};
}
function almacenAhora(s){
  const A=vistaA4(s),ahora=absDe(s),act=A.wes.tareas.filter(t=>t.estado==='EN_EJECUCION'),est=A.estaciones.filter(t=>t.ini<=ahora&&t.fin>ahora);
  const prox=A.estaciones.filter(t=>t.ini>ahora).slice(0,3);
  return {titulo:`Almacén a las ${hhmm(ahora)}: ${act.length+est.length} trabajos en curso`,
    hechos:[...act.slice(0,6).map(t=>`${(t.tipo||'').toLowerCase().replace('_',' ')}: ${t.paleta||''} ${t.desde||''} → ${t.hacia||''}${t.equipo?` con ${t.equipo}`:''}.`),
      ...est.map(t=>`${t.nombre} de ${t.ref}${t.cajas?` (${t.cajas} cajas)`:''}, hasta las ${hhmm(t.fin)}.`),
      ...(act.length+est.length?[]:['Ahora no hay movimientos ni puestos ocupados.']),
      ...prox.map(t=>`Luego: ${t.nombre} de ${t.ref} a las ${hhmm(t.ini)}.`),
      `Inventario disponible: ${A.inventario.map(i=>`${i.nombre} ${i.disponible} cajas`).join(', ')}.`],refs:[]};
}
function stockAhora(s){
  const A=vistaA4(s);
  return {titulo:'Inventario de producto terminado',hechos:A.inventario.map(i=>`${i.nombre}: ${i.disponible} cajas disponibles, ${i.cuarentena} en cuarentena, ${i.inspeccion} en inspección, ${i.reservado} reservadas.`),
    refs:A.inventario.map(i=>R('producto',i.producto,{valor:i.disponible}))};
}
function transporteAhora(s){
  const V=tms(s).viajes,ruta=V.filter(v=>v.estado==='EN_RUTA'),prox=V.filter(v=>v.estado==='PROGRAMADO'||v.estado==='PLANIFICADO').sort((a,b)=>a.plan.salidaAbs-b.plan.salidaAbs).slice(0,4);
  return {titulo:`${ruta.length} camión(es) en ruta`,hechos:[...ruta.map(v=>`${v.vehiculo} (${v.id}): ${v.paradas.length} parada(s), salió a las ${hhmm(v.real?.salidaAbs??v.plan.salidaAbs)}.`),
    ...(ruta.length?[]:['Ningún camión está en ruta ahora.']),...prox.map(v=>`Próximo: ${v.vehiculo} (${v.id}) sale ${horaAbs(s,v.plan.salidaAbs)} con ${v.paradas.length} parada(s).`)],refs:[]};
}
function produccionAhora(s){
  const ahora=absDe(s),hoy=s.plan.filter(p=>p.fecha===s.hoy&&p.estado!=='CANCELADA'),manana=s.plan.filter(p=>p.fecha>s.hoy&&p.estado==='PROGRAMADO').sort((a,b)=>a.fecha.localeCompare(b.fecha)).slice(0,4);
  return {titulo:`Producción del ${fd(s,s.hoy)}: ${hoy.length} OP`,hechos:[...hoy.map(p=>`${p.id} · ${nombreProd(s,p.producto)} · ${p.q??p.cantidad} cajas · ${p.estado.toLowerCase()}${p.tipo==='LIBRE'?' (OP libre)':''}${(p.reservadaPara||[]).length?` · reservada para ${p.reservadaPara.map(r=>r.pedido).join(', ')}`:''}.`),
    ...(hoy.length?[]:['Hoy no hay órdenes en planta.']),...manana.map(p=>`Próxima: ${p.id} el ${fd(s,p.fecha)} (${nombreProd(s,p.producto)}, ${p.q??p.cantidad} cajas).`)],refs:hoy.map(p=>R('op',p.id,{fecha:p.fecha}))};
}
function comprasAbiertas(s){
  const L=s.compras.filter(c=>['PROPUESTA','ENVIADA','PARCIAL'].includes(c.estado)&&c.material!==LECHE).sort((a,b)=>String(a.eta).localeCompare(String(b.eta)));
  if(!L.length)return {titulo:'No hay órdenes de compra abiertas',hechos:['Todas las compras de insumos están recibidas.'],refs:[]};
  return {titulo:`${L.length} órdenes de compra abiertas`,hechos:L.slice(0,8).map(c=>`${c.id}: ${c.cantidad-(c.aceptada||0)} ${s.materiales.find(m=>m.id===c.material)?.unidad||''} de ${s.materiales.find(m=>m.id===c.material)?.nombre||c.material} de ${String(c.proveedorNombre||'').replace(/ \(ficticio[^)]*\)/,'')}, llega el ${fd(s,c.eta)} · ${c.estado.toLowerCase()}.`),
    refs:L.slice(0,8).map(c=>R('compra',c.id,{fecha:c.eta}))};
}
