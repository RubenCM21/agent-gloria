// Vistas del Centro de Operaciones: torre de control, agentes, controles, indicadores, bitácora, guía, laboratorio y portal del cliente.
import {esc,soles,num,fecha,dplus,icono,estado,tabla,sucesos,NIVELES} from './ui.js';
import {corto,lineas,frase,rol,nombreCliente,casoActual,relevantes,chipAgente,nombreAgente,entradas,reglas,permisos,listaControles,unControl,listaExternos,externos,VERBOS} from './comun.js';
import {PANELES,pestanas} from './agentes.js';
import {tabDocumentos,tabHistorial} from './documentos.js';
import {estadoViaje} from './mapa.js';
export {casoActual};

// ---------- Torre de control ----------
const ETAPAS_VACIAS=[['Solicitud','A1'],['Cotización','A1'],['Promesa','A2'],['Crédito','A6'],['Pedido','A0'],['Preparación','A4'],['Despacho','A5'],['Entrega','A5'],['Factura','A6'],['Cobro','A6'],['Conciliación','A6']];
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
  if(!c)return {quien:'Para empezar',titulo:'Empieza con un pedido',detalle:'Escribe como cliente qué leche necesitas, cuántas cajas y para qué día. Los agentes hacen el resto.',boton:'<button class="boton claro" data-chat="abrir">Abrir el chat</button>'};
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
      <p>${c?`${esc(c.id)}: ${esc(frase(v,c.lineasSolicitadas))} para el ${fecha(c.fechaSolicitada)}${c.cotizacion?`, ${soles(c.pedido?.total??c.cotizacion.total)}`:''}`:'Cada pedido pasa por Comercial, Planeamiento, Abastecimiento, Almacén, Transporte y Finanzas.'}</p></div>
      ${v.casos.length>1?`<label class="selector">Caso <select data-caso>${v.casos.map(x=>`<option value="${x.id}" ${x.id===c.id?'selected':''}>${x.id} ${x.estado.toLowerCase()}</option>`).join('')}</select></label>`:''}
    </div>
    ${linea(v,c,ui.etapa)}
    <div class="siguiente">
      <div><p class="siguiente-quien">${esc(p.quien)}</p><h2>${esc(p.titulo)}</h2><p>${esc(p.detalle)}</p></div>${p.boton}
    </div>
  </section>
  <dl class="cifras tira" data-n="6" aria-label="La planta ahora">
    <div><dt>Máquinas operando</dt><dd>${mq.filter(m=>m.estado==='OPERANDO').length} de ${mq.length}</dd><p>${mq.filter(m=>m.estado==='EN_CORRECTIVO').length} en correctivo, ${mq.filter(m=>m.estado==='EN_PREVENTIVO').length} en preventivo</p></div>
    <div><dt>Lotes en inspección</dt><dd>${por('EN_INSPECCION')}</dd><p>${por('RETENIDO')} retenidos, ${por('RECHAZADO')} rechazados</p></div>
    <div><dt>Camiones en ruta</dt><dd>${viajes.length}</dd><p>${v.flota.filter(k=>k.estado==='LIBRE').length} libres de ${v.flota.length}</p></div>
    <div><dt>Controles pendientes</dt><dd>${v.aprobaciones.length}</dd><p>${v.aprobaciones.length?'Esperan a una persona':'Nada espera a nadie'}</p></div>
    <div><dt>Traspasos entre agentes</dt><dd>${v.orquestador.traspasos}</dd><p><a href="#/agente/A0">Ver el orquestador</a></p></div>
    <div><dt>Incidentes abiertos</dt><dd>${v.incidentes.filter(i=>i.estado==='ABIERTO').length}</dd><p><button class="enlace" data-tab="agA0:his">Ver el historial</button></p></div>
  </dl>
  <div class="dos">
    <section aria-labelledby="t-ctl"><h2 id="t-ctl">Controles: lo que decide una persona</h2>${listaControles(v,{vacio:'Nada espera a una persona. Los agentes siguen solos.'})}
      ${externos(v).length?`<h3>Datos que llegan de afuera</h3>${listaExternos(v)}`:''}
      ${viajes.length?`<h3>Camiones en ruta</h3><ul class="viajes-mini">${viajes.map(x=>{const k=`${x.caso}:${x.n}`;return `<li><span>${esc(x.vehiculo.placa)} a ${esc(x.cliente)}</span><div class="avance"><span data-barra="${esc(k)}" style="width:${x.rastreo.progreso}%"></span></div><b data-prog="${esc(k)}">${Math.floor(x.rastreo.progreso)} %</b><small>llega <span data-eta="${esc(k)}">${esc(estadoViaje(x.viaje,Date.now()+(v.offset||0)).eta)}</span></small></li>`;}).join('')}</ul>`:''}</section>
    <section aria-labelledby="t-porque"><h2 id="t-porque">${etapa?`${esc(etapa.nombre)}: por qué`:'Qué pasó y por qué'}</h2>
      ${etapa?`<p class="nota">${esc(etapa.detalle)}. <button class="enlace" data-etapa="">Ver todo</button></p>`:''}
      ${sucesos(deEtapa,v.agentes,'Este paso todavía no tiene registros.')}
      ${!etapa&&delCaso.length>10?'<p><a href="#/bitacora">Ver la bitácora completa</a></p>':''}</section>
  </div>
  <section aria-labelledby="t-ind"><h2 id="t-ind">Cómo vamos</h2>
    <dl class="cifras" data-n="${g.tarjetas.length}">${g.tarjetas.map(t=>`<div class="${t.tono||''}"><dt>${esc(t.nombre)}</dt><dd>${esc(t.valor)}</dd><p>${esc(t.fuente)}</p></div>`).join('')}</dl>
    ${g.riesgos.length?`<h3>Riesgos abiertos</h3><ul class="riesgos">${g.riesgos.map(r=>`<li>${icono('alerta')}<span><strong>${esc(r.tipo)}.</strong> ${esc(r.detalle)}</span></li>`).join('')}</ul>`:''}</section>`;
}

// ---------- Agente ----------
export function agente(v,ui,id){
  const a=v.agentes.find(x=>x.id===id);
  if(!a||!PANELES[id])return '<p class="vacio">Ese agente no existe.</p>';
  const eventos=relevantes(v.eventos.filter(e=>e.agente===id)).reverse();
  const pend=v.aprobaciones.filter(x=>x.agente===id);
  const propias=['A0','A2','A4','A5','A6'].includes(id);
  const T=propias?null:pestanas(ui,`ag${id}`,[['op','Operación'],['doc','Documentos'],['his','Historial']],'op');
  const cuerpo=propias?PANELES[id](v,ui):`${T.html}${T.act==='op'?PANELES[id](v,ui):T.act==='doc'?tabDocumentos(v,ui,id):tabHistorial(v,ui,id)}`;
  return `<header class="agente-cab"><span class="agente-codigo">${a.id}</span><div><h1>${esc(a.nombre)}</h1></div>${id!=='A0'?`<button class="boton suave simular" data-simular="${id}" ${ui.ocupado?'disabled':''}>Simular un hecho</button>`:''}</header>
    ${(pend.length||externos(v,{agente:id}).length)&&id!=='A0'?`<section class="agente-trabajo"><h2>Esperando a una persona o al exterior</h2>${(id==='A6'||id==='A0')&&v.torre?.general?.actividad?.activa?'<p class="nota">Con la actividad automática encendida, los clientes depositan y pagan solos según su conducta de pago; el botón solo adelanta un depósito.</p>':''}${pend.length?`<ul class="pendientes">${pend.map(c=>unControl(v,c)).join('')}</ul>`:''}${id==='A6'&&v.torre?.general?.actividad?.activa&&externos(v,{agente:id}).length>3?`<details class="asiento"><summary>${externos(v,{agente:id}).length} depósitos de clientes esperados (llegan solos; abre para adelantar uno)</summary>${listaExternos(v,{agente:id})}</details>`:listaExternos(v,{agente:id})}</section>`:''}
    ${cuerpo}`;
}

// ---------- Controles ----------
export function controles(v){
  return `<h1>Controles</h1>
    <section><h2>Los seis controles</h2>${tabla([{t:'Control'},{t:'Decide'},{t:'Lo pide'},{t:'Por qué es control'},{t:'Pendientes',n:1},{t:'Decididos',n:1}],
      v.controles.map(c=>[`<span class="chip-control">${esc(c.id)}</span> ${esc(c.nombre)}`,c.roles.map(r=>esc(rol(v,r))).join(' o '),chipAgente(v,c.agente),esc(c.por),`<strong class="${c.pendientes?'aviso-texto':''}">${c.pendientes}</strong>`,c.decididas]))}</section>
    <section><h2>Pendientes</h2>${listaControles(v,{vacio:'No hay nada pendiente.'})}</section>
    <section><h2>Decididos</h2>${tabla([{t:'Decisión'},{t:'Resultado'},{t:'Motivo'},{t:'Quién'},{t:'Fecha'}],
      v.decididas.map(a=>[`${a.esControl?`<span class="chip-control">${esc(a.control)}</span> `:''}${esc(a.titulo)}<br><small>${esc(a.id)}${a.caso?`, ${esc(a.caso)}`:''}</small>`,a.estado==='ANULADA'?estado('ANULADA','Ya no aplica'):esc(a.decision?.texto||''),esc(a.decision?.motivo||''),esc(a.decision?.por||'Sistema'),fecha(a.decision?.fecha)]),{vacio:'Todavía no se decide nada.'})}</section>`;
}

// ---------- Indicadores ----------
export function indicadores(v,ui){
  const g=v.gerencial,c=casoActual(v,ui.caso),m=c?.cumplimiento;
  const dis=[...g.activos].sort((a,b)=>a.disponibilidad-b.disponibilidad);
  return `<h1>Indicadores</h1>
    <section><h2>Resumen ejecutivo</h2>
      ${c?`<button class="boton" data-resumen="${c.id}" ${ui.resumiendo?'disabled':''}>${ui.resumiendo?'Redactando…':`Redactar resumen de ${c.id}`}</button>`:'<p class="vacio">Aún no hay casos.</p>'}
      ${ui.resumen?`<div class="resumen"><p>${esc(ui.resumen.texto)}</p><p class="firma">${ui.resumen.motor==='determinista'?`Texto armado con reglas${ui.resumen.rechazo?`: ${esc(ui.resumen.rechazo)}`:''}.`:`Redactado por ${esc(ui.resumen.motor)} y verificado contra los datos.`}</p><details><summary>Hechos usados</summary><ul>${ui.resumen.hechos.map(h=>`<li>${esc(h)}</li>`).join('')}</ul></details></div>`:''}</section>
    <section><h2>Indicadores con su fórmula</h2>${tabla([{t:'Indicador'},{t:'Valor'},{t:'Cómo se calcula'},{t:'Fuente'}],g.tarjetas.map(t=>[esc(t.nombre),`<strong class="${t.tono==='mal'?'mal-texto':t.tono==='bien'?'bien-texto':''}">${esc(t.valor)}</strong>`,esc(t.formula),esc(t.fuente)]))}</section>
    ${m?`<section><h2>Cumplimiento de ${c.id}</h2>${tabla([{t:'Se mide contra'},{t:'Partes'},{t:'Resultado'}],[['Lo que pidió el cliente',m.solicitud],['Promesa original aceptada',m.original],['Promesa vigente',m.vigente]].map(([t,r])=>[t,r.partes.map(p=>`${num(p.entregadas_a_tiempo)} de ${num(p.prometidas_acumuladas)} al ${fecha(p.fecha)}`).join('<br>'),estado(r.estado)]))}
      ${tabla([{t:'Producto'},{t:'Solicitado',n:1},{t:'Recibido',n:1}],m.porProducto.map(p=>[esc(corto(v,p.producto)),num(p.pedido),num(p.recibido)]))}</section>`:''}
    <section><h2>Disponibilidad de máquinas</h2><ul class="barras-simples">${dis.map(a=>`<li><span>${esc(a.nombre)}</span><div class="medidor"><div class="medidor-pista"><span class="info" style="width:${a.disponibilidad}%"></span></div></div><b>${a.disponibilidad} %</b></li>`).join('')}</ul></section>
    <section><h2>Pérdidas y riesgos</h2>${g.riesgos.length?`<ul class="riesgos">${g.riesgos.map(r=>`<li>${icono('alerta')}<span><strong>${esc(r.tipo)}.</strong> ${esc(r.detalle)}</span></li>`).join('')}</ul>`:'<p class="vacio">Sin riesgos abiertos.</p>'}</section>`;
}

// ---------- Bitácora y guía ----------
// La bitácora se lee por pedido (cada uno con sus registros separados por día) o por fecha (cada día con el pedido de cada registro).
const hEv=e=>e.min!=null?`${String(Math.floor(e.min/60)%24).padStart(2,'0')}:${String(e.min%60).padStart(2,'0')}`:'';
function filaEv(v,e,{conPedido=false,pedidoDe}={}){
  const nom=id=>v.agentes.find(a=>a.id===id)?.nombre||id;
  return `<li class="n-${esc(e.nivel)}"><time>${esc(hEv(e)||'—')}</time><div><p>${conPedido&&e.caso?`<button class="chip-ped" data-ui="filtroCaso:${esc(e.caso)}" data-fijo>${esc(pedidoDe(e.caso))}</button> `:''}<b title="${esc(nom(e.agente))}">${esc(e.agente)}</b>${e.para?` → <b title="${esc(nom(e.para))}">${esc(e.para)}</b>`:''} ${esc(e.titulo)}</p>${e.detalle?`<small>${esc(e.detalle)}</small>`:''}${e.regla?`<small class="regla">Regla: ${esc(e.regla)}</small>`:''}</div></li>`;
}
function porDia(v,lista,op){
  const g=new Map();for(const e of lista)(g.get(e.fecha)||g.set(e.fecha,[]).get(e.fecha)).push(e);
  return [...g].map(([f,es])=>`<section class="bit-dia"><h4>${fecha(f)} <small>${dplus(v.d0,f)} · ${es.length} registro${es.length>1?'s':''}</small></h4><ol class="bit-lista">${es.map(e=>filaEv(v,e,op)).join('')}</ol></section>`).join('');
}
export function bitacora(v,ui){
  const fAg=ui.filtroAgente||'',fNiv=ui.filtroNivel||'',fCaso=ui.filtroCaso||'',modo=ui.bitModo||'pedido';
  const lista=v.eventos.filter(e=>(!fAg||e.agente===fAg||e.para===fAg)&&(!fNiv||e.nivel===fNiv)&&(!fCaso||e.caso===fCaso)).slice().reverse();
  const casos=new Map(v.casos.map(c=>[c.id,c]));
  const pedidoDe=id=>casos.get(id)?.pedido?.id||id;
  const opcion=(val,t,sel)=>`<option value="${esc(val)}" ${val===sel?'selected':''}>${esc(t)}</option>`;
  let cuerpo;
  if(!lista.length)cuerpo='<p class="vacio">No hay registros con ese filtro.</p>';
  else if(modo==='fecha')cuerpo=porDia(v,lista,{conPedido:true,pedidoDe});
  else{
    const g=new Map();for(const e of lista){const k=e.caso||'';(g.get(k)||g.set(k,[]).get(k)).push(e);}
    const claves=[...g.keys()].sort((a,b)=>(a===''?1:0)-(b===''?1:0));
    cuerpo=claves.map((k,i)=>{const es=g.get(k),c=casos.get(k),ult=es[0];
      const titulo=k?`${pedidoDe(k)}${c?.pedido?` <small>${esc(k)}</small>`:' <small>cotización</small>'}`:'Operación general <small>sin pedido</small>';
      return `<details class="bit-ped" ${i===0||fCaso?'open':''}><summary><strong>${titulo}</strong><span>${k&&c?esc(nombreCliente(v,c.cliente)):''}</span><span class="n">${es.length} registro${es.length>1?'s':''} · último ${fecha(ult.fecha)} ${esc(hEv(ult))}</span></summary>${porDia(v,es,{})}</details>`;}).join('');
  }
  return `<h1>Bitácora</h1>
    <div class="filtros"><div class="segmentado" role="group" aria-label="Ordenar"><button class="${modo==='pedido'?'sel':''}" data-ui="bitModo:pedido" data-fijo aria-pressed="${modo==='pedido'}">Por pedido</button><button class="${modo==='fecha'?'sel':''}" data-ui="bitModo:fecha" data-fijo aria-pressed="${modo==='fecha'}">Por fecha</button></div>
      <label>Pedido<select data-filtro="filtroCaso">${opcion('','Todos',fCaso)}${v.casos.slice().reverse().map(c=>opcion(c.id,`${c.pedido?.id||c.id} · ${nombreCliente(v,c.cliente)}`,fCaso)).join('')}</select></label>
      <label>Agente<select data-filtro="filtroAgente">${opcion('','Todos',fAg)}${v.agentes.map(a=>opcion(a.id,`${a.id} ${a.nombre}`,fAg)).join('')}</select></label>
      <label>Tipo<select data-filtro="filtroNivel">${opcion('','Todos',fNiv)}${Object.entries(NIVELES).map(([k,t])=>opcion(k,t,fNiv)).join('')}</select></label>
      <button class="boton suave" data-exportar>Descargar evidencia (JSON)</button></div>
    <p class="nota">${lista.length} registros${modo==='pedido'?', agrupados por pedido y separados por día':', del más reciente al más antiguo'}. Se muestran los 500 más recientes; la trazabilidad completa de un pedido está en Orquestador → Pedidos en curso.</p>${cuerpo}`;
}

export function guia(v){
  return `<h1>Cómo probar la demostración</h1>
    <section><h2>Recorrido recomendado para la exposición</h2><ol class="guion">
      <li><strong>Un pedido completo.</strong> Abre el chat, escribe un pedido y pulsa «Reproducir»: los agentes avanzan solos y el camión se mueve en el mapa de Transporte.</li>
      <li><strong>Descuento y faltantes.</strong> Pide un descuento o más cajas de las disponibles: el sistema evalúa al cliente, aplica solo hasta el límite del ejecutivo, pasa a Jefatura lo que lo supera, ofrece una contraoferta si pide demasiado y propone alternativas validadas por Planeamiento.</li>
      <li><strong>Falla en planta.</strong> En Mantenimiento avisa una falla: se abre la orden correctiva, cae la capacidad y se propone otra fecha al cliente.</li>
      <li><strong>Control de calidad.</strong> El lote nuevo entra en cuarentena y el almacén lo evalúa solo según el plazo de su producto; lo libera, lo inspecciona o lo bloquea sin pedir aprobación.</li>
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
  return `<h1>Laboratorio</h1>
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
    <section><h2>Conciliación bancaria</h2>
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
  if(e.some(x=>['PREPARADA','GUIA'].includes(x.estado)||x.preparacion?.some(t=>t.estado!=='PENDIENTE')))return 2;
  return 1;
}
const PAGO_CLIENTE={CREDITO:'A crédito, con el plazo de tu línea',CONTADO:'Al contado',ANTICIPO:'Anticipo del 40 % y el saldo contra entrega'};

// Pasos de preparación en el almacén, con su hora y avance.
function pasosPreparacion(pasos){
  return `<ol class="cli-pasos">${pasos.map(p=>`<li class="${p.estado.toLowerCase()}"><span class="nodo-rec">${icono(p.estado==='HECHA'?'listo':p.estado==='EN_CURSO'?'actual':'pendiente')}</span>
    <div><p><strong>${esc(p.nombre)}</strong><time>${esc(p.ini)} a ${esc(p.fin)}</time></p>${p.estado==='EN_CURSO'?`<div class="piso-barra"><i style="width:${p.p}%"></i></div>`:''}</div></li>`).join('')}</ol>`;
}
function tarjetaEntrega(v,c,e){
  const s=e.seguimiento,clave=`${c.id}:${e.n}`,cajas=e.lineas.reduce((t,l)=>t+l.cajas,0);
  let cuerpo='';
  if(e.estado==='EN_RUTA'&&s.anim){
    cuerpo=`<div class="seguimiento"><p class="seg-linea"><strong>Tu pedido va en camino.</strong> Llega aproximadamente a las <strong data-eta="${esc(clave)}">${esc(s.eta)}</strong>.</p>
      <div class="avance grande" role="img" aria-label="Avance del recorrido"><span data-barra="${esc(clave)}" style="width:${s.progreso}%"></span></div>
      <p class="seg-detalle"><span data-prog="${esc(clave)}">${Math.floor(s.progreso)} %</span> del recorrido, <span data-resta="${esc(clave)}">${Math.ceil(s.restanteMin)} min por recorrer</span>. Salió a las ${esc(s.salida||'—')}.</p></div>`;
  }else if(s.documentos){
    cuerpo=`<div class="comprobantes"><p class="seg-linea"><strong>Entregado a las ${esc(s.hora)}</strong>, recibió ${esc(s.recibio)}.</p></div>`;
  }else if(e.preparacion){
    const hecho=e.preparacion.filter(p=>p.estado==='HECHA').length;
    cuerpo=`<p class="seg-linea"><strong>Estamos preparando tu pedido.</strong> ${hecho} de ${e.preparacion.length} pasos terminados.</p>${pasosPreparacion(e.preparacion)}${s.eta?`<p class="seg-detalle">Sale a las ${esc(s.salida)} y llega aproximadamente a las ${esc(s.eta)}.</p>`:''}`;
  }else if(s.eta){
    cuerpo=`<p class="seg-linea">Sale a las ${esc(s.salida)} y llega aproximadamente a las ${esc(s.eta)}.</p>`;
  }else{
    cuerpo=`<p class="seg-linea">Programada para el ${fecha(e.fecha)}. Ese día separamos, embalamos y cargamos tu pedido, y te avisamos cuando salga.</p>`;
  }
  const inc=e.incidentes.length?`<ul class="cli-incidentes">${e.incidentes.map(i=>`<li>${icono('alerta')}<span>A las ${esc(i.hora)} hubo ${esc(i.motivo)}. Tomamos otra ruta${i.eta?` y la nueva hora estimada es <strong>${esc(i.eta)}</strong>`:''}.</span></li>`).join('')}</ul>`:'';
  const tr=e.transporte&&!s.documentos?`<p class="seg-detalle cli-transporte">${icono('camion')}<span>${esc(e.transporte.vehiculo)} · placa ${esc(e.transporte.placa)} · conductor ${esc(e.transporte.conductor)}${e.guia?` · guía <button type="button" class="enlace-doc" data-doc="${esc(e.guia)}">${esc(e.guia)}</button>`:''}</span></p>`:'';
  return `<article class="entrega-cliente ${e.detenida?'detenida':''}"><header><h3>Entrega ${e.n}: ${num(cajas)} cajas el ${fecha(e.fecha)}${e.ventana?`, recepción de ${esc(e.ventana.desde)} a ${esc(e.ventana.hasta)}`:''}</h3>${e.detenida?estado('PENDIENTE','Detenida, en revisión'):estado(e.estado==='PENDIENTE'?'PENDIENTE':e.estado,s.estado)}</header>
    <p class="nota">${esc(lineas(v,e.lineas))}${e.recibidas!=null?` · recibidas ${num(e.recibidas)}`:''}</p>${cuerpo}${tr}${inc}</article>`;
}

// Lo que el cliente debe responder, arriba y a la vista. Todo se responde con un botón o escribiendo en el chat.
function porResponder(v,c){
  const L=[];
  for(const p of c.pendientes){
    if(p.tipo!=='INCIDENTE')continue;
    const esp=p.propuesta.tipo==='ESPERAR',anu=p.propuesta.tipo==='ANULAR';
    L.push({titulo:p.titulo,detalle:`${p.detalle?p.detalle+' ':''}${p.propuesta.titulo}.${p.propuesta.detalle?' '+p.propuesta.detalle:''}`,
      botones:`<button class="boton" data-decir="${esp?'Acepto esperar':anu?'Sí, cancela la entrega':'Acepto'}">${esp?'Acepto esperar':anu?'Sí, cancelar':'Acepto'}</button> <button class="boton suave" data-decir="No, prefiero otra opción">Prefiero otra opción</button>`});
  }
  for(const x of c.cambios||[])L.push({titulo:`Nueva fecha para la entrega ${x.entrega}`,detalle:`Proponemos pasarla del ${fecha(x.fechaActual)} al ${fecha(x.fechaNueva)}.`,
    botones:`<button class="boton" data-decir="Acepto la nueva fecha">Acepto</button> <button class="boton suave" data-decir="No acepto">No me sirve</button>`});
  return L;
}
const PAGO_NOMBRE={CREDITO:'A crédito',CONTADO:'Al contado',ANTICIPO:'Con anticipo del 40 %'};
function cuadroPago(c){
  const p=c.pagoCliente;if(!p)return '';
  let l=[];
  if(p.forma==='CREDITO'){
    if(c.pedido){
      if(p.abonosPagados)l.push(`Antes del pedido abonaste ${soles(p.abonosPagados)} a tu deuda.`);
      if(c.credito?.anticipo)l.push(`Anticipo de ${soles(c.credito.anticipo)} antes de preparar la entrega.`);
      l.push(`Pendiente de pago: <strong>${soles(p.porPagar||p.total)}</strong>. Lo pagas después de la entrega, dentro de ${p.plazoDias} días${p.vencimiento?` (hasta el ${fecha(p.vencimiento)})`:''}, en abonos o de una sola vez.`);
    }else{
      l.push(`Tu línea disponible es ${soles(p.disponible)}.`);
      if(p.abonoPrevio)l.push(`El pedido pasa tu línea: antes abonas <strong>${soles(p.abonoPrevio)}</strong> a tu deuda y solo queda pendiente el crédito del pedido.`);
      else if(p.anticipo)l.push(`El pedido pasa tu línea y no tienes deuda a la que abonar: <strong>${soles(p.anticipo)}</strong> se cobran como anticipo.`);
      l.push(`El crédito se paga después de la entrega, dentro de ${p.plazoDias} días, en abonos o de una sola vez.`);
    }
  }else if(p.forma==='CONTADO')l.push('Pagas el total contra la entrega.');
  else l.push('Pagas 40 % de anticipo antes de preparar y el saldo contra la entrega.');
  return `<div class="cli-pago"><h4>Forma de pago: ${esc(PAGO_NOMBRE[p.forma]||p.forma)}</h4>${l.map(x=>`<p>${x}</p>`).join('')}</div>`;
}
function cuadroPedido(v,c){
  const q=c.cotizacion;if(!q)return '';
  const ent=c.pedido?c.entregas:((c.opciones||[]).find(o=>o.id===c.aceptacion)?.entregas||[]).map((e,i)=>({n:i+1,fecha:e.fecha,lineas:e.lineas,ventana:c.ventanaHabitual}));
  return `<div class="cli-card"><h3>${c.pedido?'Tu pedido':'Tu cotización'}</h3>${tabla([{t:'Producto'},{t:'Cajas',n:1},{t:'Precio por caja',n:1},{t:'Subtotal',n:1}],q.lineas.map(l=>[esc(corto(v,l.producto)),num(l.cajas),soles(l.neto),soles(l.subtotal)]))}
    <dl class="cli-totales"><div><dt>Subtotal</dt><dd>${soles(q.subtotal)}</dd></div><div><dt>IGV 18 %</dt><dd>${soles(q.igv)}</dd></div><div class="total"><dt>Total</dt><dd>${soles(c.pedido?.total??q.total)}</dd></div></dl>
    <p class="nota">${q.descuento?`Descuento aplicado: <strong>${q.descuento} %</strong>${q.estado==='EN_APROBACION'?' (lo estamos validando)':''}.`:'Sin descuento.'}</p>
    ${ent.length?`<h4>Entregas y horario de recepción</h4><ul class="cli-entregas">${ent.map(e=>`<li><strong>Entrega ${e.n}</strong>: ${esc(lineas(v,e.lineas))}, el ${fecha(e.fecha)}${e.ventana?`, de ${esc(e.ventana.desde)} a ${esc(e.ventana.hasta)}`:''}</li>`).join('')}</ul>`:''}
    ${cuadroPago(c)}
    ${c.confirmado?`<h4>Tus condiciones</h4><ul class="cli-check">${[['aceptacion','Entrega elegida'],['ventana','Horario de recepción'],['direccion','Lugar de entrega'],['pago','Forma de pago'],['precio','Precio y descuento']].map(([k,n])=>`<li class="${c.confirmado[k]?'ok':'pend'}"><span>${c.confirmado[k]?icono('listo'):icono('pendiente')}</span>${n}</li>`).join('')}</ul><p class="nota">Lo que confirmas queda anotado y no se vuelve a preguntar. Al final te pedimos una última confirmación de todo y se registra el pedido.</p>`:''}</div>`;
}
function cuadroDestino(c){
  const d=c.destino;
  return `<div class="cli-card"><h3>Lugar de entrega</h3><p class="cli-dir">${icono('camion')}<span><strong>${esc(d.direccion)}</strong>${d.referencia?`<small>${esc(d.referencia)}</small>`:''}</span></p>
    <p class="nota">Horario habitual de recepción: de ${esc(c.ventanaHabitual.desde)} a ${esc(c.ventanaHabitual.hasta)}. ${d.cambiada?'Cambiaste la dirección y el transporte ya la tiene.':d.confirmada?'Dirección confirmada.':'Confirma que es correcta o cámbiala.'}</p>
    ${d.editable?`<div class="acciones">${d.confirmada?'':`<button class="boton" data-destino-ok="${esc(c.id)}">Es correcta</button>`}<button class="boton suave" data-destino="${esc(c.id)}">Cambiar dirección</button></div>`:''}</div>`;
}
function lineaTiempo(c){
  if(!c.hitos.length)return '';
  const quita=x=>x.replace(/^Entrega \d+: /,'');void quita;
  return `<details class="cli-tl" ${c.estado==='ABIERTO'?'open':''}><summary>Historial del pedido <small>${c.hitos.length} hitos</small></summary>
    <ol class="tl">${[...c.hitos].reverse().map(h=>`<li class="${esc(h.tono)}"><time>${fecha(h.fecha)}${h.hora?`<b>${esc(h.hora)}</b>`:''}</time><div><p><strong>${esc(h.titulo)}</strong></p>${h.detalle?`<p class="nota">${esc(h.detalle)}</p>`:''}${h.doc?`<button type="button" class="enlace-doc" data-doc="${esc(h.doc)}">Ver ${esc(h.doc)}</button>`:''}</div></li>`).join('')}</ol></details>`;
}
function documentosPedido(v,c){
  const L=(v.docs||[]).filter(d=>d.caso===c.id);
  if(!L.length)return '';
  return `<div class="cli-card"><h3>Documentos</h3><p class="nota">Ábrelos para revisarlos antes de descargarlos.</p>
    <ul class="cli-docs">${L.map(d=>`<li><button type="button" class="enlace-doc" data-doc="${esc(d.id)}">${esc(d.tipo)} ${esc(d.id)}</button><small>${fecha(d.fecha)}${d.deSimulacion?' · simulado':''}</small></li>`).join('')}</ul></div>`;
}
export function portalCliente(v){
  const casos=[...v.casos].reverse();
  const todas=casos.flatMap(c=>c.estado==='ABIERTO'?porResponder(v,c).map(p=>({...p,caso:c.id})):[]);
  return `<header class="cli-cab"><span class="agente-codigo">${icono('cliente')}</span><div><h1>${esc(v.cliente.nombre)}</h1><p>Sigue tu pedido desde que lo confirmas hasta que lo pagas. Si algo lo atrasa, aquí te avisamos y tú decides. Recibes en ${esc(v.cliente.direccion)}, de ${esc(v.cliente.ventana.desde)} a ${esc(v.cliente.ventana.hasta)}.</p></div></header>
    ${todas.length?`<section class="cli-responder" aria-live="polite"><h2>${icono('alerta')}Necesitamos tu respuesta <small>${todas.length}</small></h2>
      <ul>${todas.map(p=>`<li><div><strong>${esc(p.titulo)}</strong><p>${esc(p.detalle)}</p></div><div class="acciones">${p.botones}</div></li>`).join('')}</ul></section>`:''}
    ${casos.length?casos.map(c=>{const paso=pasoCliente(c);return `<section class="pedido-cliente"><header class="ped-cab"><h2>${c.pedido?`Pedido ${esc(c.pedido.id)}`:`Cotización ${esc(c.cotizacion?.id||c.id)}`}</h2>${estado(c.estado)}<span class="ped-total">${soles(c.pedido?.total??c.cotizacion?.total)} con IGV</span></header>
      ${paso>=0?`<ol class="pasos-cliente">${PASOS_CLIENTE.map((p,i)=>`<li class="${i<paso?'hecho':i===paso?'actual':''}"><span>${i<paso?icono('listo'):i+1}</span>${p}</li>`).join('')}</ol>`:''}
      <div class="cli-dos">${cuadroPedido(v,c)}${cuadroDestino(c)}</div>
      ${c.entregas.length?`<div class="entregas-cliente">${c.entregas.map(e=>tarjetaEntrega(v,c,e)).join('')}</div>`:''}
      ${c.facturas.length?`<div class="cli-card"><h3>Facturas y pagos</h3>${tabla([{t:'Factura'},{t:'Total',n:1},{t:'Saldo',n:1},{t:'Vence'},{t:'Estado'}],c.facturas.map(x=>[`<button type="button" class="enlace-doc" data-doc="${esc(x.id)}">${esc(x.id)}</button>`,soles(x.total),soles(x.saldo),fecha(x.vence),estado(x.estado)]))}</div>`:''}
      ${c.atenciones.map(a=>`<p class="nota">Atención ${esc(a.id)} con ${esc(a.responsable)}: ${a.estado==='ATENDIDO'?esc(a.respuesta):'en revisión'}.</p>`).join('')}
      <div class="cli-dos">${lineaTiempo(c)}${documentosPedido(v,c)}</div>
    </section>`;}).join(''):'<section><p class="vacio">Todavía no tienes pedidos. Cuéntale al asesor del chat qué leche necesitas, cuántas cajas y para qué día.</p></section>'}`;
}
