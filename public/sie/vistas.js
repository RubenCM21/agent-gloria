// Vistas del Centro de Operaciones: torre de control, agentes, controles, indicadores, bitácora, guía, laboratorio y portal del cliente.
import {esc,soles,num,fecha,dplus,icono,estado,tabla,sucesos,NIVELES} from './ui.js';
import {corto,lineas,frase,rol,nombreCliente,casoActual,relevantes,chipAgente,nombreAgente,entradas,reglas,permisos,listaControles,unControl,listaExternos,externos,VERBOS} from './comun.js';
import {PANELES} from './agentes.js';
import {estadoViaje} from './mapa.js';
export {casoActual};

// ---------- Torre de control ----------
const ETAPAS_VACIAS=[['Solicitud','A1'],['Cotización','A1'],['Promesa','A2'],['Crédito','A7'],['Pedido','A0'],['Preparación','A5'],['Despacho','A6'],['Entrega','A6'],['Factura','A7'],['Cobro','A7'],['Conciliación','A7']];
function linea(v,c,sel){
  if(!c)return `<ol class="linea" style="--lleno:0">${ETAPAS_VACIAS.map(([n,a])=>`<li class="paso pendiente"><button type="button" disabled><span class="nodo">${icono('pendiente')}</span><span class="paso-nombre">${n}</span><span class="paso-agente">${a}</span></button></li>`).join('')}</ol>`;
  let ultimo=-1;c.etapas.forEach((e,i)=>{if(e.estado==='listo')ultimo=i;});
  return `<ol class="linea" style="--lleno:${Math.max(0,ultimo)/(c.etapas.length-1)}">${c.etapas.map(e=>`<li class="paso ${e.estado}">
      <button type="button" data-etapa="${e.id}" aria-pressed="${sel===e.id}" aria-label="${esc(e.nombre)}: ${esc(e.detalle)}">
        <span class="nodo">${icono(e.estado==='listo'?'listo':e.estado==='alerta'?'alerta':e.estado==='actual'?'actual':'pendiente')}</span>
        <span class="paso-nombre">${esc(e.nombre)}</span><span class="paso-agente">${esc(e.agente)}</span></button></li>`).join('')}</ol>`;
}

// Lo que pasa ahora y quién lo tiene: un control pendiente, una espera del orquestador o el siguiente hito.
function ahora(v,c){
  const delCaso=x=>!x.caso||!c||x.caso===c.id;
  const orden={alta:0,media:1,baja:2};
  const control=v.aprobaciones.filter(delCaso).sort((a,b)=>orden[a.prioridad]-orden[b.prioridad])[0];
  if(control)return {quien:`Espera una decisión de ${rol(v,control.rol)}`,titulo:control.titulo,detalle:`${control.esControl?`Control ${control.control}`:'Atención personal'}. ${control.detalle}`,boton:`<button class="boton claro" data-decidir="${esc(control.id)}">Revisar y decidir</button>`};
  const externa=externos(v,{caso:c?.id}).filter(x=>!x.bloqueo).sort((a,b)=>orden[a.prioridad]-orden[b.prioridad])[0];
  const registrar=externa?`<button class="boton claro" data-tarea="${esc(externa.id)}">${esc(VERBOS[externa.accion]||'Registrar')}</button>`:'';
  if(!c)return {quien:'Para empezar',titulo:'Empieza con el pedido de ejemplo',detalle:`El cliente escribe: «${v.escenarios[v.escenario].ejemplo}»`,boton:'<button class="boton claro" data-ejemplo>Enviar este mensaje</button>'};
  if(c.estado!=='ABIERTO')return {quien:'Pedido terminado',titulo:`${c.id} quedó ${c.estado.toLowerCase()}`,detalle:'Revisa la evidencia en la bitácora o inicia otro pedido desde el chat.',boton:''};
  const e=c.etapas.find(x=>x.espera);
  const hito=v.proximoHito?`<button class="boton claro" data-avanzar="hito">Ir al ${fecha(v.proximoHito)}</button>`:'';
  if(e)return {quien:`El orquestador espera a ${e.espera.quien}`,titulo:`${e.nombre}: ${e.espera.que}`,detalle:`${e.detalle}${externa?' Puedes registrarlo desde aquí para simular ese dato.':''}`,boton:registrar||hito};
  if(externa)return {quien:`Espera un dato de ${rol(v,externa.rol)}`,titulo:externa.titulo,detalle:externa.detalle,boton:registrar};
  const act=c.etapas.find(x=>['actual','alerta'].includes(x.estado));
  if(act)return {quien:`Lo tiene ${nombreAgente(v,act.agente)}`,titulo:act.nombre,detalle:act.detalle,boton:hito};
  return {quien:'Todo en orden',titulo:'El pedido avanza solo',detalle:'No hay nada pendiente de una persona.',boton:hito};
}

export function torre(v,ui){
  const c=casoActual(v,ui.caso),p=ahora(v,c);
  const etapa=c&&c.etapas.find(e=>e.id===ui.etapa);
  const delCaso=relevantes(v.eventos.filter(e=>!c||e.caso===c.id||!e.caso)).reverse();
  const deEtapa=etapa?delCaso.filter(e=>e.agente===etapa.agente&&e.caso===c.id):delCaso.slice(0,10);
  const g=v.gerencial,viajes=v.viajes;
  const mq=v.maquinas,por=e=>v.lotes.filter(l=>l.estado===e).length;
  return `<section class="tablero" aria-label="Estado del pedido">
    <div class="tablero-cab">
      <div><h1>${c?esc(nombreCliente(v,c.cliente)):'Torre de control'}</h1>
      <p>${c?`${esc(c.id)}: ${esc(frase(v,c.lineasSolicitadas))} para el ${fecha(c.fechaSolicitada)}${c.cotizacion?`, ${soles(c.pedido?.total??c.cotizacion.total)}`:''}`:esc(v.escenarios[v.escenario].descripcion)}</p></div>
      ${v.casos.length>1?`<label class="selector">Caso <select data-caso>${v.casos.map(x=>`<option value="${x.id}" ${x.id===c.id?'selected':''}>${x.id} ${x.estado.toLowerCase()}</option>`).join('')}</select></label>`:''}
    </div>
    ${linea(v,c,ui.etapa)}
    <div class="siguiente">
      <div><p class="siguiente-quien">${esc(p.quien)}</p><h2>${esc(p.titulo)}</h2><p>${esc(p.detalle)}</p></div>${p.boton}
    </div>
  </section>
  <dl class="cifras tira" aria-label="La planta ahora">
    <div><dt>Máquinas operando</dt><dd>${mq.filter(m=>m.estado==='OPERANDO').length} de ${mq.length}</dd><p>${mq.filter(m=>m.estado==='EN_CORRECTIVO').length} en correctivo, ${mq.filter(m=>m.estado==='EN_PREVENTIVO').length} en preventivo</p></div>
    <div><dt>Lotes en inspección</dt><dd>${por('EN_INSPECCION')}</dd><p>${por('RETENIDO')} retenidos, ${por('RECHAZADO')} rechazados</p></div>
    <div><dt>Camiones en ruta</dt><dd>${viajes.length}</dd><p>${v.flota.filter(k=>k.estado==='LIBRE').length} libres de ${v.flota.length}</p></div>
    <div><dt>Controles pendientes</dt><dd>${v.aprobaciones.length}</dd><p>${v.aprobaciones.length?'Esperan a una persona':'Nada espera a nadie'}</p></div>
    <div><dt>Traspasos entre agentes</dt><dd>${v.orquestador.traspasos}</dd><p><a href="#/agente/A0">Ver el orquestador</a></p></div>
  </dl>
  <div class="dos">
    <section aria-labelledby="t-ctl"><h2 id="t-ctl">Controles: lo que decide una persona</h2>${listaControles(v,{vacio:'Nada espera a una persona. Los agentes siguen solos.'})}
      ${externos(v).length?`<h3>Datos que llegan de afuera</h3><p class="nota">El banco, el cliente o el proveedor: los agentes no pueden inventarlos.</p>${listaExternos(v)}`:''}
      ${viajes.length?`<h3>Camiones en ruta</h3><ul class="viajes-mini">${viajes.map(x=>{const k=`${x.caso}:${x.n}`;return `<li><span>${esc(x.vehiculo.placa)} a ${esc(x.cliente)}</span><div class="avance"><span data-barra="${esc(k)}" style="width:${x.rastreo.progreso}%"></span></div><b data-prog="${esc(k)}">${Math.floor(x.rastreo.progreso)} %</b><small>llega <span data-eta="${esc(k)}">${esc(estadoViaje(x.viaje,Date.now()+(v.offset||0)).eta)}</span></small></li>`;}).join('')}</ul>`:''}</section>
    <section aria-labelledby="t-porque"><h2 id="t-porque">${etapa?`${esc(etapa.nombre)}: por qué`:'Qué pasó y por qué'}</h2>
      ${etapa?`<p class="nota">${esc(etapa.detalle)}. <button class="enlace" data-etapa="">Ver todo</button></p>`:'<p class="nota">Toca un registro para ver la regla y los datos usados.</p>'}
      ${sucesos(deEtapa,v.agentes,'Este paso todavía no tiene registros.')}
      ${!etapa&&delCaso.length>10?'<p><a href="#/bitacora">Ver la bitácora completa</a></p>':''}</section>
  </div>
  <section aria-labelledby="t-ind"><h2 id="t-ind">Cómo vamos</h2>
    <dl class="cifras">${g.tarjetas.map(t=>`<div class="${t.tono||''}"><dt>${esc(t.nombre)}</dt><dd>${esc(t.valor)}</dd><p>${esc(t.fuente)}</p></div>`).join('')}</dl>
    ${g.riesgos.length?`<h3>Riesgos abiertos</h3><ul class="riesgos">${g.riesgos.map(r=>`<li>${icono('alerta')}<span><strong>${esc(r.tipo)}.</strong> ${esc(r.detalle)}</span></li>`).join('')}</ul>`:''}</section>`;
}

// ---------- Agente ----------
export function agente(v,ui,id){
  const a=v.agentes.find(x=>x.id===id);
  if(!a||!PANELES[id])return '<p class="vacio">Ese agente no existe.</p>';
  const eventos=relevantes(v.eventos.filter(e=>e.agente===id)).reverse();
  const pend=v.aprobaciones.filter(x=>x.agente===id);
  const entrada=`<section class="entrada"><h2>Con qué información trabaja</h2>${entradas(a)}</section>`;
  return `<header class="agente-cab"><span class="agente-codigo">${a.id}</span><div><h1>${esc(a.nombre)}</h1><p>${esc(a.proposito)}</p><p class="nota">Responsable humano: <strong>${esc(a.responsable)}</strong>. Trabaja sobre ${esc(a.sistema)}.</p></div></header>
    ${(pend.length||externos(v,{agente:id}).length)&&id!=='A0'?`<section class="agente-trabajo"><h2>Esperando a una persona o al exterior</h2>${pend.length?`<ul class="pendientes">${pend.map(c=>unControl(v,c)).join('')}</ul>`:''}${listaExternos(v,{agente:id})}</section>`:''}
    ${id==='A0'?'':entrada}
    ${PANELES[id](v,ui)}
    ${id==='A0'?entrada:''}
    <section class="limites"><h2>Reglas y límites</h2>${reglas(a)}${permisos(a)}</section>
    <section><h2>Qué hizo y por qué</h2>${sucesos(eventos.slice(0,ui.todo?200:8),v.agentes,'Este agente todavía no actuó.')}${eventos.length>8&&!ui.todo?`<button class="boton suave" data-todo>Ver los ${eventos.length} registros</button>`:''}</section>`;
}

// ---------- Controles ----------
export function controles(v){
  return `<h1>Controles</h1><p class="nota">Un agente trabaja solo con reglas. Una persona decide únicamente en estos seis controles, y cada decisión queda con quién, cuándo y por qué.</p>
    <section><h2>Los seis controles</h2>${tabla([{t:'Control'},{t:'Decide'},{t:'Lo pide'},{t:'Por qué es control'},{t:'Pendientes',n:1},{t:'Decididos',n:1}],
      v.controles.map(c=>[`<span class="chip-control">${esc(c.id)}</span> ${esc(c.nombre)}`,c.roles.map(r=>esc(rol(v,r))).join(' o '),chipAgente(v,c.agente),esc(c.por),`<strong class="${c.pendientes?'aviso-texto':''}">${c.pendientes}</strong>`,c.decididas]))}</section>
    <section><h2>Pendientes</h2>${listaControles(v,{vacio:'No hay nada pendiente.'})}
      <p class="nota">Atención personal: reclamos, anulaciones o un cambio que el cliente rechazó. No son controles; los resuelve una persona porque el agente no puede decidirlos.</p></section>
    <section><h2>Decididos</h2>${tabla([{t:'Decisión'},{t:'Resultado'},{t:'Motivo'},{t:'Quién'},{t:'Fecha'}],
      v.decididas.map(a=>[`${a.esControl?`<span class="chip-control">${esc(a.control)}</span> `:''}${esc(a.titulo)}<br><small>${esc(a.id)}${a.caso?`, ${esc(a.caso)}`:''}</small>`,a.estado==='ANULADA'?estado('ANULADA','Ya no aplica'):esc(a.decision?.texto||''),esc(a.decision?.motivo||''),esc(a.decision?.por||'Sistema'),fecha(a.decision?.fecha)]),{vacio:'Todavía no se decide nada.'})}</section>
    <section><h2>Lo que NO es un control</h2><p class="nota">Estas cosas las hacen los agentes por regla, sin pedir permiso:</p><ul class="sin-control">
      <li>Descuento hasta 5 %, ofrecer alternativas y reservar stock.</li><li>Programar y ejecutar preventivos, abrir la orden correctiva de una falla.</li><li>Producir la orden el día programado.</li>
      <li>Comprar materiales y pagar facturas que coinciden, hasta ${soles(v.politicas.compraAutomaticaMax)}.</li><li>Preparar, emitir la guía, despachar, seguir al camión y registrar la entrega.</li><li>Facturar con la prueba de entrega, cobrar y conciliar.</li></ul></section>`;
}

// ---------- Indicadores ----------
export function indicadores(v,ui){
  const g=v.gerencial,c=casoActual(v,ui.caso),m=c?.cumplimiento;
  const dis=[...g.activos].sort((a,b)=>a.disponibilidad-b.disponibilidad);
  return `<h1>Indicadores</h1><p class="nota">Se calculan en cada pantalla con lo que registraron los agentes. Ninguno se escribe a mano.</p>
    <section><h2>Resumen ejecutivo</h2><p class="nota">La IA redacta a partir de los hechos del caso. Si menciona una cifra que no está en los datos, se descarta.</p>
      ${c?`<button class="boton" data-resumen="${c.id}" ${ui.resumiendo?'disabled':''}>${ui.resumiendo?'Redactando…':`Redactar resumen de ${c.id}`}</button>`:'<p class="vacio">Aún no hay casos.</p>'}
      ${ui.resumen?`<div class="resumen"><p>${esc(ui.resumen.texto)}</p><p class="firma">${ui.resumen.motor==='determinista'?`Texto armado con reglas${ui.resumen.rechazo?`: ${esc(ui.resumen.rechazo)}`:''}.`:`Redactado por ${esc(ui.resumen.motor)} y verificado contra los datos.`}</p><details><summary>Hechos usados</summary><ul>${ui.resumen.hechos.map(h=>`<li>${esc(h)}</li>`).join('')}</ul></details></div>`:''}</section>
    <section><h2>Indicadores con su fórmula</h2>${tabla([{t:'Indicador'},{t:'Valor'},{t:'Cómo se calcula'},{t:'Fuente'}],g.tarjetas.map(t=>[esc(t.nombre),`<strong class="${t.tono==='mal'?'mal-texto':t.tono==='bien'?'bien-texto':''}">${esc(t.valor)}</strong>`,esc(t.formula),esc(t.fuente)]))}</section>
    ${m?`<section><h2>Cumplimiento de ${c.id}</h2>${tabla([{t:'Se mide contra'},{t:'Partes'},{t:'Resultado'}],[['Lo que pidió el cliente',m.solicitud],['Promesa original aceptada',m.original],['Promesa vigente',m.vigente]].map(([t,r])=>[t,r.partes.map(p=>`${num(p.entregadas_a_tiempo)} de ${num(p.prometidas_acumuladas)} al ${fecha(p.fecha)}`).join('<br>'),estado(r.estado)]))}
      ${tabla([{t:'Producto'},{t:'Solicitado',n:1},{t:'Recibido',n:1}],m.porProducto.map(p=>[esc(corto(v,p.producto)),num(p.pedido),num(p.recibido)]))}</section>`:''}
    <section><h2>Disponibilidad de máquinas</h2><ul class="barras-simples">${dis.map(a=>`<li><span>${esc(a.nombre)}</span><div class="medidor"><div class="medidor-pista"><span class="info" style="width:${a.disponibilidad}%"></span></div></div><b>${a.disponibilidad} %</b></li>`).join('')}</ul></section>
    <section><h2>Pérdidas y riesgos</h2>${g.riesgos.length?`<ul class="riesgos">${g.riesgos.map(r=>`<li>${icono('alerta')}<span><strong>${esc(r.tipo)}.</strong> ${esc(r.detalle)}</span></li>`).join('')}</ul>`:'<p class="vacio">Sin riesgos abiertos.</p>'}</section>`;
}

// ---------- Bitácora y guía ----------
export function bitacora(v,ui){
  const fAg=ui.filtroAgente||'',fNiv=ui.filtroNivel||'',fCaso=ui.filtroCaso||'';
  const lista=v.eventos.filter(e=>(!fAg||e.agente===fAg||e.para===fAg)&&(!fNiv||e.nivel===fNiv)&&(!fCaso||e.caso===fCaso)).slice().reverse();
  const opcion=(val,t,sel)=>`<option value="${esc(val)}" ${val===sel?'selected':''}>${esc(t)}</option>`;
  return `<h1>Bitácora</h1><p class="nota">Registro de solo agregar: hora, de qué agente a cuál, regla, datos usados, actor y quién autoriza.</p>
    <div class="filtros"><label>Agente<select data-filtro="filtroAgente">${opcion('','Todos',fAg)}${v.agentes.map(a=>opcion(a.id,`${a.id} ${a.nombre}`,fAg)).join('')}</select></label>
      <label>Tipo<select data-filtro="filtroNivel">${opcion('','Todos',fNiv)}${Object.entries(NIVELES).map(([k,t])=>opcion(k,t,fNiv)).join('')}</select></label>
      <label>Caso<select data-filtro="filtroCaso">${opcion('','Todos',fCaso)}${v.casos.map(c=>opcion(c.id,c.id,fCaso)).join('')}</select></label>
      <button class="boton suave" data-exportar>Descargar evidencia (JSON)</button></div>
    <p class="nota">${lista.length} registros.</p>${sucesos(lista,v.agentes,'No hay registros con ese filtro.')}`;
}

export function guia(v){
  return `<h1>Cómo probar la demostración</h1>
    <section><h2>Escenarios</h2><div class="escenarios">${Object.entries(v.escenarios).map(([k,e])=>`<article class="${k===v.escenario?'activo':''}"><h3>${esc(e.nombre)}</h3><p>${esc(e.descripcion)}</p><blockquote>${esc(e.ejemplo)}</blockquote><button class="boton ${k===v.escenario?'':'suave'}" data-escenario="${k}">${k===v.escenario?'Reiniciar este escenario':'Cargar'}</button></article>`).join('')}</div></section>
    <section><h2>Recorrido recomendado para la exposición</h2><ol class="guion">
      <li><strong>Caso normal.</strong> Carga «Caso normal», envía el pedido en el chat y pulsa «Reproducir»: los agentes avanzan solos y el camión se mueve en el mapa de Transporte.</li>
      <li><strong>Excepción prioritaria.</strong> Carga «Faltante: 300 con 200»: descuento a Jefatura (C1), alternativas validadas por Planeamiento, crédito excedido (C2), dos entregas.</li>
      <li><strong>Falla en planta.</strong> En Mantenimiento avisa una falla: se abre la orden correctiva, cae la capacidad y se propone otra fecha al cliente.</li>
      <li><strong>Control de calidad.</strong> En Calidad, el lote espera su resultado y el Jefe de Calidad lo libera (C3); el WMS lo mueve a disponible.</li>
      <li><strong>Incidente en ruta.</strong> En Transporte simula tráfico: el camión cambia de ruta y se recalcula la llegada.</li>
      <li><strong>Evidencia.</strong> Abre el orquestador para ver los traspasos y la bitácora para ver cada regla y dato usado.</li></ol></section>
    <section><h2>Dos vistas del mismo sistema</h2><p>La <strong>vista interna</strong> muestra cómo trabajan los agentes. La <strong>vista del cliente</strong> (interruptor arriba) muestra solo lo que Distribuidora La Alameda puede ver: su pedido, el seguimiento y sus documentos. Sin stock, costos, márgenes ni otros clientes.</p></section>
    <section><h2>Qué es real y qué es simulado</h2><ul>
      <li>Precios, costos, márgenes, cliente y política comercial: datos del Grupo 6 (PC2).</li>
      <li>Stock, planta, máquinas, flota, GPS, temperatura, materiales, proveedores, banco y fechas: <strong>sintéticos</strong>.</li>
      <li>ERP, CRM, WMS, TMS y banco: simulados dentro de la aplicación. SAP S/4HANA es solo la hipótesis del parcial.</li>
      <li>La IA (${v.ia.deepseek?'DeepSeek':''}${v.ia.deepseek&&v.ia.groq?' y ':''}${v.ia.groq?'Groq':''}${!v.ia.deepseek&&!v.ia.groq?'sin clave: reglas locales':''}) interpreta mensajes y redacta resúmenes. No calcula, no aprueba y no promete.</li>
      <li>Los roles de esta demostración se eligen en pantalla; no hay inicio de sesión real.</li></ul>
      <p><a href="/clasico.html?centro=1">Abrir la demostración anterior (agente comercial clásico)</a></p></section>`;
}

// ---------- Laboratorios ----------
const PARADAS=[['Tienda A',30,20,'08:00','09:30',40],['Tienda B',30,20,'09:00','10:00',30],['Tienda C',40,20,'09:30','10:30',20]];
export function laboratorio(v,ui){
  const r=ui.lab.ruta,k=ui.lab.cotejo,b=ui.lab.banco;
  const paradas=ui.lab.rutaDatos?.paradas||PARADAS.map(([nombre,viaje,servicio,desde,hasta,cajas])=>({nombre,viaje,servicio,desde,hasta,cajas}));
  const rd=ui.lab.rutaDatos||{inicio:'08:00',retraso:{parada:'Tienda B',minutos:20},vehiculo:{kg:1000,m3:4},caja:{kg:10,m3:0.04}};
  return `<h1>Laboratorio</h1><p class="nota">Cambia los datos y prueba las reglas. Nada de esto modifica el caso en curso.</p>
    <section><h2>Rutas, ventanas y capacidad</h2>
      <form data-forma="lab_ruta"><div class="en-linea"><label>Salida<input name="inicio" type="time" value="${esc(rd.inicio)}"></label><label>Vehículo kg<input name="kg" type="number" value="${rd.vehiculo.kg}"></label><label>Vehículo m³<input name="m3" type="number" step="0.1" value="${rd.vehiculo.m3}"></label>
        <label>kg por caja<input name="cajaKg" type="number" step="0.1" value="${rd.caja.kg}"></label><label>m³ por caja<input name="cajaM3" type="number" step="0.001" value="${rd.caja.m3}"></label></div>
        <div class="desliza"><table class="tabla paradas"><thead><tr><th>Parada</th><th>Viaje (min)</th><th>Atención (min)</th><th>Desde</th><th>Hasta</th><th>Cajas</th></tr></thead><tbody>${paradas.map((p,i)=>`<tr>
          <td><input name="nombre${i}" value="${esc(p.nombre)}" aria-label="Nombre de la parada ${i+1}"></td><td><input name="viaje${i}" type="number" value="${p.viaje}" aria-label="Minutos de viaje"></td><td><input name="servicio${i}" type="number" value="${p.servicio}" aria-label="Minutos de atención"></td>
          <td><input name="desde${i}" type="time" value="${p.desde}" aria-label="Ventana desde"></td><td><input name="hasta${i}" type="time" value="${p.hasta}" aria-label="Ventana hasta"></td><td><input name="cajas${i}" type="number" value="${p.cajas}" aria-label="Cajas"></td></tr>`).join('')}</tbody></table></div>
        <div class="en-linea"><label>Retraso en<select name="retrasoParada">${paradas.map(p=>`<option ${rd.retraso?.parada===p.nombre?'selected':''}>${esc(p.nombre)}</option>`).join('')}</select></label><label>Minutos de retraso<input name="retrasoMin" type="number" value="${rd.retraso?.minutos??0}" min="0"></label><button class="boton">Simular ruta</button></div></form>
      ${r?resultadoRuta(r):''}</section>
    <section><h2>Cotejo a tres vías</h2><form data-forma="lab_cotejo" class="en-linea">
      ${[['cantidadOC','Orden (cantidad)',100],['precioOC','Precio orden',5],['recibida','Recibido',90],['facturada','Facturado',100],['precioFactura','Precio factura',5]].map(([n,t,d])=>`<label>${t}<input name="${n}" type="number" step="0.01" value="${ui.lab.cotejoDatos?.[n]??d}"></label>`).join('')}<button class="boton">Cotejar</button></form>
      ${k?`<div class="resultado">${estado(k.ok?'CUMPLIDO':'INCUMPLIDO',k.ok?'Coincide: puede aprobarse':'Bloqueada')}<p>Pagable: ${num(k.pagable)} unidades, ${soles(k.montoPagableSinIgv)} sin IGV de ${soles(k.montoFacturaSinIgv)} facturados.</p>${k.diferencias.length?`<ul>${k.diferencias.map(d=>`<li>${esc(d.texto)} (${soles(d.monto)})</li>`).join('')}</ul>`:''}<p class="firma">Regla: sin recepción aceptada o con diferencia no se paga.</p></div>`:''}</section>
    <section><h2>Conciliación bancaria</h2><p class="nota">Una fila por movimiento: referencia; fecha; importe; tipo (INGRESO o EGRESO).</p>
      <form data-forma="lab_banco"><div class="dos"><label>ERP<textarea name="erp" rows="6">${esc(ui.lab.bancoDatos?.erp??'OP-001;2026-12-15;1500;INGRESO\nOP-002;2026-12-15;900;INGRESO\nOP-003;2026-12-16;4600;EGRESO\nOP-004;2026-12-16;700;INGRESO\nOP-005;2026-12-17;300;INGRESO')}</textarea></label>
        <label>Banco<textarea name="banco" rows="6">${esc(ui.lab.bancoDatos?.banco??'OP-001;2026-12-15;1500;INGRESO\nOP-002;2026-12-15;880;INGRESO\nOP-003;2026-12-22;4600;EGRESO\nOP-005;2026-12-17;300;INGRESO\nOP-005;2026-12-17;300;INGRESO\nOP-009;2026-12-18;120;INGRESO')}</textarea></label></div>
        <div class="en-linea"><label>Tolerancia en soles<input name="toleranciaImporte" type="number" step="0.01" value="0"></label><label>Tolerancia en días<input name="toleranciaDias" type="number" value="2"></label><button class="boton">Conciliar</button></div></form>
      ${b?`${tabla([{t:'Referencia'},{t:'ERP',n:1},{t:'Banco',n:1},{t:'Resultado'},{t:'Por qué'}],b.filas.map(x=>[esc(x.ref),x.erp?soles(x.erp.importe):'—',x.banco?soles(x.banco.importe):'—',estado(x.estado),esc(x.causa)]))}<p class="totales">Neto ERP ${soles(b.saldoErp)} <span>Neto banco ${soles(b.saldoBanco)}</span> <strong>Diferencia sin explicar ${soles(b.control)}</strong></p>`:''}</section>`;
}

const min=t=>{const [h,m]=t.split(':').map(Number);return h*60+m;};
function resultadoRuta(r){
  const todos=[r.inicio,...r.real.flatMap(p=>[p.salida,...p.ventana.split('–')])].map(min);
  const desde=Math.min(...todos)-10,hasta=Math.max(...todos)+10,x=t=>`${(min(t)-desde)/(hasta-desde)*100}%`;
  return `<div class="resultado"><ol class="pasos-metodo"><li><strong>Consultar.</strong> ${esc(r.consultar)}</li><li><strong>Detectar.</strong> ${esc(r.detectar)}</li><li><strong>Proponer.</strong> ${r.alternativas.length?'Ver alternativas abajo.':'No hace falta cambiar el plan.'}</li><li><strong>Autorizar.</strong> ${esc(r.autorizar)}</li></ol>
    <p>Carga ${num(r.carga.kg)} de ${num(r.carga.capacidad.kg)} kg (${r.carga.usoKg} %) y ${r.carga.m3} de ${r.carga.capacidad.m3} m³ (${r.carga.usoM3} %). ${estado(r.carga.cabe?'CUMPLIDO':'INCUMPLIDO',r.carga.cabe?'Cabe':'No cabe')}</p>
    <div class="horario" role="img" aria-label="Horas de llegada frente a ventanas">${r.real.map((p,i)=>{const [a,b]=p.ventana.split('–');return `<div class="horario-fila"><span>${esc(p.nombre)}</span><div class="horario-pista">
        <i class="ventana" style="left:${x(a)};width:calc(${x(b)} - ${x(a)})" data-tip="Ventana ${p.ventana}"></i>
        <i class="plan" style="left:${x(r.plan[i].llegada)}" data-tip="Plan: llega ${r.plan[i].llegada}"></i>
        <i class="llegada ${p.enVentana?'':'fuera'}" style="left:${x(p.llegada)}" data-tip="${esc(p.nombre)}: llega ${p.llegada}${p.enVentana?'':', fuera de ventana'}"></i></div>
        <b class="${p.enVentana?'':'mal-texto'}">${p.llegada}${p.enVentana?'':' fuera'}</b></div>`;}).join('')}
      <ul class="leyenda"><li><i class="ventana"></i>Ventana de atención</li><li><i class="plan"></i>Llegada planificada</li><li><i class="llegada"></i>Llegada estimada</li><li><i class="llegada fuera"></i>Fuera de ventana</li></ul></div>
    ${tabla([{t:'Parada'},{t:'Llega'},{t:'Atiende'},{t:'Sale'},{t:'Ventana'},{t:'Situación'}],r.real.map(p=>[esc(p.nombre),p.llegada,p.atencion,p.salida,p.ventana,p.enVentana?estado('CUMPLIDO',p.espera?`Espera ${p.espera} min`:'En ventana'):estado('INCUMPLIDO',`${p.atrasoMin} min tarde`)]))}
    ${r.alternativas.length?`<div class="alternativas">${r.alternativas.map(a=>`<article><h3>${esc(a.titulo)}</h3>${estado(a.estado==='APROBABLE'?'VIGENTE':a.estado==='SIN VALIDAR'?'POR_APROBAR':'PENDIENTE',a.estado==='APROBABLE'?'Aprobable':a.estado==='SIN VALIDAR'?'Sin validar':'Pendiente')}<p>${esc(a.detalle)}</p><p class="firma">Autoriza: ${esc(a.autoriza)}.</p></article>`).join('')}</div>`:''}</div>`;
}

// ---------- Vista del cliente ----------
// Envases genéricos dibujados aquí: sin logotipos ni marcas.
const envase=id=>id==='PRD-002'
  ?'<svg viewBox="0 0 46 68" aria-hidden="true"><rect x="6" y="18" width="34" height="38" rx="4" fill="#fff" stroke="currentColor" stroke-width="2"/><ellipse cx="23" cy="18" rx="17" ry="5" fill="#fff" stroke="currentColor" stroke-width="2"/><path d="M7 32h32v11H7z" fill="currentColor" opacity=".85"/></svg>'
  :`<svg viewBox="0 0 46 68" aria-hidden="true"><path d="M8 20 16 7h14l8 13v42a3 3 0 0 1-3 3H11a3 3 0 0 1-3-3z" fill="#fff" stroke="currentColor" stroke-width="2"/><path d="M8 20h30" stroke="currentColor" stroke-width="2"/><path d="M9 36c6-5 10-5 14 0s9 5 14 0v14H9z" fill="${id==='PRD-003'?'#00b894':'currentColor'}" opacity=".85"/></svg>`;

const PASOS_CLIENTE=['Cotizado','Confirmado','Preparando','En camino','Entregado','Facturado'];
function pasoCliente(c){
  const e=c.entregas;
  if(c.estado==='ANULADO')return -1;
  if(!c.pedido)return c.cotizacion?0:-1;
  if(c.facturas.length&&e.every(x=>['ENTREGADA','ENTREGA_PARCIAL','RECHAZADA','ANULADA'].includes(x.estado)))return 5;
  if(e.every(x=>['ENTREGADA','ENTREGA_PARCIAL','RECHAZADA','ANULADA'].includes(x.estado)))return 4;
  if(e.some(x=>x.estado==='EN_RUTA'||x.estado==='ENTREGADA'||x.estado==='ENTREGA_PARCIAL'))return 3;
  if(e.some(x=>['PREPARADA','GUIA'].includes(x.estado)))return 2;
  return 1;
}
function entregaCliente(v,e){
  const s=e.seguimiento,k=`${e.cajasKey||''}`;void k;
  return s;
}
function tarjetaEntrega(v,c,e){
  const s=e.seguimiento,clave=`${c.id}:${e.n}`,cajas=e.lineas.reduce((t,l)=>t+l.cajas,0);
  return `<article class="entrega-cliente ${e.detenida?'detenida':''}"><header><h3>Entrega ${e.n}: ${num(cajas)} cajas el ${fecha(e.fecha)}</h3>${e.detenida?estado('PENDIENTE','Detenida, en revisión'):estado(e.estado==='PENDIENTE'?'PENDIENTE':e.estado,s.estado)}</header>
    <p class="nota">${esc(lineas(v,e.lineas))}</p>
    ${e.estado==='EN_RUTA'&&s.anim?`<div class="seguimiento"><p class="seg-linea"><strong>Tu pedido va en camino.</strong> Llega aproximadamente a las <strong data-eta="${esc(clave)}">${esc(s.eta)}</strong>.</p>
      <div class="avance grande" role="img" aria-label="Avance del recorrido"><span data-barra="${esc(clave)}" style="width:${s.progreso}%"></span></div>
      <p class="seg-detalle"><span data-prog="${esc(clave)}">${Math.floor(s.progreso)} %</span> del recorrido, <span data-resta="${esc(clave)}">${Math.ceil(s.restanteMin)} min por recorrer</span>. Salió a las ${esc(s.salida||'—')}.${s.hayIncidente?' Tomó otra ruta por una incidencia y ya tenemos la nueva hora estimada.':''}</p></div>`
      :s.documentos?`<div class="comprobantes"><p class="seg-linea"><strong>Entregado a las ${esc(s.hora)}</strong>, recibió ${esc(s.recibio)}.</p><ul>${s.documentos.map(d=>`<li>${icono('listo')}<span><strong>${esc(d.tipo)}</strong> ${esc(d.id)}<small>${esc(d.detalle)}</small></span></li>`).join('')}</ul></div>`
      :s.eta?`<p class="seg-linea">Sale a las ${esc(s.salida)} y llega aproximadamente a las ${esc(s.eta)}.</p>`:''}</article>`;
}
export function portalCliente(v){
  const casos=[...v.casos].reverse();
  return `<header class="agente-cab cliente-cab"><span class="agente-codigo">${icono('cliente')}</span><div><h1>${esc(v.cliente.nombre)}</h1><p>Así ve su operación el cliente: sus pedidos, el seguimiento y sus documentos. No ve stock, costos, márgenes, lotes ni a otros clientes.</p></div></header>
    ${casos.length?casos.map(c=>{const paso=pasoCliente(c);return `<section class="pedido-cliente"><h2>${c.pedido?`Pedido ${esc(c.pedido.id)}`:`Cotización ${esc(c.cotizacion?.id||c.id)}`} ${estado(c.estado)}</h2>
      ${paso>=0?`<ol class="pasos-cliente">${PASOS_CLIENTE.map((p,i)=>`<li class="${i<paso?'hecho':i===paso?'actual':''}"><span>${i<paso?icono('listo'):i+1}</span>${p}</li>`).join('')}</ol>`:''}
      ${c.cotizacion?`<p>${esc(frase(v,c.cotizacion.lineas))}. <strong>${soles(c.pedido?.total??c.cotizacion.total)}</strong> con IGV${c.cotizacion.descuento?`, descuento ${c.cotizacion.descuento} %`:''}.</p>`:''}
      ${!c.pedido&&c.opciones.length&&c.estado==='ABIERTO'?`<p class="nota">Estas son las formas en que podemos entregarte. Ya verificamos que se pueden cumplir.</p><div class="alternativas">${c.opciones.map(o=>`<article class="${c.aceptacion===o.id?'elegida':''}"><h3>${o.id}) ${esc(o.titulo)}</h3><ul>${o.entregas.map(e=>`<li>${fecha(e.fecha)}: ${esc(lineas(v,e.lineas))}</li>`).join('')}</ul><button class="boton ${c.aceptacion===o.id?'':'suave'}" data-decir="Opción ${o.id}">${c.aceptacion===o.id?'Elegida':'Elegir'}</button></article>`).join('')}</div>${c.aceptacion?'<button class="boton" data-decir="Confirmo el pedido">Confirmar el pedido</button>':''}`:''}
      ${c.entregas.length?`<div class="entregas-cliente">${c.entregas.map(e=>tarjetaEntrega(v,c,e)).join('')}</div>`:''}
      ${c.cambios.map(x=>`<div class="resultado"><p><strong>Necesitamos tu respuesta.</strong> La entrega ${x.entrega} pasaría del ${fecha(x.fechaActual)} al ${fecha(x.fechaNueva)}.</p><div class="acciones"><button class="boton" data-decir="Acepto la nueva fecha">Aceptar</button> <button class="boton suave" data-decir="No acepto">No aceptar</button></div></div>`).join('')}
      ${c.facturas.length?tabla([{t:'Factura'},{t:'Total',n:1},{t:'Saldo',n:1},{t:'Vence'},{t:'Estado'}],c.facturas.map(x=>[esc(x.id),soles(x.total),soles(x.saldo),fecha(x.vence),estado(x.estado)])):''}
      ${c.atenciones.map(a=>`<p class="nota">Atención ${esc(a.id)} con ${esc(a.responsable)}: ${a.estado==='ATENDIDO'?esc(a.respuesta):'en revisión'}.</p>`).join('')}
    </section>`;}).join(''):'<section><p class="vacio">Todavía no tienes pedidos. Escribe en el chat qué necesitas y para qué día.</p></section>'}
    <section><h2>Catálogo</h2><ul class="catalogo">${v.productos.map(p=>`<li><span class="envase">${envase(p.id)}</span><div><strong>${esc(p.nombre)}</strong><span>${esc(p.presentacion)}</span><b>${soles(p.precio)} <small>+ IGV</small></b></div></li>`).join('')}</ul></section>`;
}
