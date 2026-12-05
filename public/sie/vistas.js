// Vistas del Centro de Operaciones: torre de control, un panel por agente, decisiones, bitácora y guía.
import {esc,soles,num,fecha,dplus,suma,icono,estado,tabla,datosTabla,sucesos,barra,medidor,NIVELES} from './ui.js';

const corto=(v,id)=>v.nombres?.[id]||v.productos.find(p=>p.id===id)?.corto||id;
const lineas=(v,l)=>(l||[]).map(x=>`${num(x.cajas)} ${corto(v,x.producto)}`).join(' + ')||'—';
const cajas=l=>suma(l,x=>x.cajas);
const frase=(v,l)=>(l||[]).map(x=>`${num(x.cajas)} cajas de ${corto(v,x.producto)}`).join(' y ')||'sin líneas';
const rol=(v,r)=>v.roles[r]||r;
const nombreCliente=(v,id)=>v.clientes?.find(c=>c.id===id)?.nombre||id;
const f=(v,iso)=>iso?`${fecha(iso)} <small>${dplus(v.d0,iso)}</small>`:'—';
const abrirCaso=c=>c.estado==='ABIERTO';
const relevantes=lista=>lista.filter(e=>!e.titulo.startsWith('Reloj de simulación'));
export const casoActual=(v,id)=>v.casos.find(c=>c.id===id)||[...v.casos].reverse().find(abrirCaso)||v.casos.at(-1)||null;

export function siguientePaso(v,c){
  const delCaso=x=>!x.caso||!c||x.caso===c.id;
  const orden={alta:0,media:1,baja:2};
  const paso=(tipo,x)=>({tipo,id:x.id,titulo:x.titulo,detalle:x.detalle,quien:rol(v,x.rol),agente:x.agente});
  const decisiones=v.aprobaciones.filter(delCaso).sort((a,b)=>orden[a.prioridad]-orden[b.prioridad]);
  if(decisiones.length)return paso('decision',decisiones[0]);
  if(!c&&v.escenario==='libre')return v.chat.some(m=>m.rol==='cliente')
    ?{tipo:'chat',titulo:'Escribe un pedido en el chat',detalle:'Indica la leche, cuántas cajas y para qué día. Con eso se abre el caso.',quien:'Cliente',agente:'A1'}
    :{tipo:'ejemplo',titulo:'Empieza la conversación',detalle:`El cliente pregunta: «${v.escenarios.libre.ejemplo}»`,quien:'Cliente',agente:'A1'};
  if(!c)return {tipo:'ejemplo',titulo:'Empieza con el pedido de ejemplo',detalle:`El cliente escribe: «${v.escenarios[v.escenario].ejemplo}»`,quien:'Cliente',agente:'A1'};
  if(c.estado!=='ABIERTO')return {tipo:'nada',titulo:`${c.id} quedó ${c.estado.toLowerCase()}`,detalle:'Revisa la evidencia en la bitácora, o inicia otro pedido desde el chat.',quien:'',agente:'A0'};
  const listas=v.tareas.filter(t=>!t.bloqueo&&delCaso(t)).sort((a,b)=>orden[a.prioridad]-orden[b.prioridad]||(b.caso?1:0)-(a.caso?1:0));
  // Primero lo urgente del caso; si hoy no queda nada, avanza el reloj antes que tareas ajenas al pedido.
  const urgente=listas.find(t=>t.prioridad==='alta'||(t.caso&&t.prioridad==='media'));
  if(urgente)return paso('tarea',urgente);
  if(v.proximoHito&&c.pedido)return {tipo:'hito',titulo:`Avanzar el reloj al ${fecha(v.proximoHito)}`,detalle:'No queda nada urgente hoy. En esa fecha vuelve a ocurrir algo.',quien:'Simulación',agente:'A0'};
  const delPedido=listas.find(t=>t.caso);
  if(delPedido)return paso('tarea',delPedido);
  return {tipo:'chat',titulo:'El cliente tiene la palabra',detalle:'Abre el chat para continuar la conversación.',quien:'Cliente',agente:'A1'};
}

const botonPaso=p=>({
  decision:`<button class="boton claro" data-decidir="${esc(p.id)}">Revisar y decidir</button>`,
  tarea:`<button class="boton claro" data-tarea="${esc(p.id)}">Hacerlo</button>`,
  hito:'<button class="boton claro" data-avanzar="hito">Avanzar el reloj</button>',
  ejemplo:'<button class="boton claro" data-ejemplo>Enviar este mensaje</button>',
  chat:'<button class="boton claro" data-chat="abrir">Abrir el chat</button>',nada:''
}[p.tipo]||'');

// La «línea»: el recorrido del caso como una tubería que se va llenando.
const ETAPAS_VACIAS=[['Solicitud','A1'],['Cotización','A1'],['Promesa','A2'],['Crédito','A9'],['Pedido','A0'],['Preparación','A7'],['Despacho','A8'],['Entrega','A8'],['Factura','A9'],['Cobro','A9'],['Conciliación','A9']];
function linea(v,c,sel){
  if(!c)return `<ol class="linea" style="--lleno:0">${ETAPAS_VACIAS.map(([n,a])=>`<li class="paso pendiente"><button type="button" disabled><span class="nodo">${icono('pendiente')}</span><span class="paso-nombre">${n}</span><span class="paso-agente">${a}</span></button></li>`).join('')}</ol>`;
  let ultimo=-1;c.etapas.forEach((e,i)=>{if(e.estado==='listo')ultimo=i;});
  return `<ol class="linea" style="--lleno:${Math.max(0,ultimo)/(c.etapas.length-1)}">${c.etapas.map(e=>`<li class="paso ${e.estado}">
      <button type="button" data-etapa="${e.id}" aria-pressed="${sel===e.id}" aria-label="${esc(e.nombre)}: ${esc(e.detalle)}">
        <span class="nodo">${icono(e.estado==='listo'?'listo':e.estado==='alerta'?'alerta':e.estado==='actual'?'actual':'pendiente')}</span>
        <span class="paso-nombre">${esc(e.nombre)}</span><span class="paso-agente">${esc(e.agente)}</span></button></li>`).join('')}</ol>`;
}

function filaDecision(v,a){
  const vencida=a.plazo<v.hoy;
  return `<li class="pendiente ${a.prioridad}">
    <div><p class="pendiente-titulo">${esc(a.titulo)}</p>
    <p class="pendiente-meta"><a class="chip-agente" href="#/agente/${a.agente}">${a.agente}</a> Decide <strong>${esc(rol(v,a.rol))}</strong>${a.caso?`, ${a.caso}`:''}. <span class="${vencida?'mal-texto':''}">${vencida?'Venció':'Plazo'} ${fecha(a.plazo)}</span></p></div>
    <button class="boton" data-decidir="${a.id}">Decidir</button></li>`;
}
function filaTarea(v,t){
  return `<li class="pendiente ${t.bloqueo?'bloqueada':t.prioridad}">
    <div><p class="pendiente-titulo">${esc(t.titulo)}</p>
    <p class="pendiente-meta"><a class="chip-agente" href="#/agente/${t.agente}">${t.agente}</a> ${esc(rol(v,t.rol))}${t.caso?`, ${t.caso}`:''}. ${esc(t.bloqueo?t.bloqueo:t.detalle)}</p></div>
    ${t.bloqueo?`<button class="boton suave" data-tarea="${esc(t.id)}" title="Intentarlo muestra el control que lo impide">Probar</button>`:`<button class="boton suave" data-tarea="${esc(t.id)}">Hacer</button>`}</li>`;
}
export function listaTrabajo(v,{agente=null,limite=null}={}){
  const decisiones=v.aprobaciones.filter(a=>!agente||a.agente===agente);
  const tareas=v.tareas.filter(t=>!agente||t.agente===agente);
  const listas=tareas.filter(t=>!t.bloqueo),espera=tareas.filter(t=>t.bloqueo);
  return `${decisiones.length?`<h3>Decisiones que esperan a una persona</h3><ul class="pendientes">${decisiones.map(a=>filaDecision(v,a)).join('')}</ul>`:''}
    ${listas.length?`<h3>Tareas listas</h3><ul class="pendientes">${listas.slice(0,limite||99).map(t=>filaTarea(v,t)).join('')}</ul>`:''}
    ${espera.length?`<details class="en-espera"><summary>${espera.length} tarea${espera.length>1?'s':''} esperando fecha o condición</summary><ul class="pendientes">${espera.map(t=>filaTarea(v,t)).join('')}</ul></details>`:''}
    ${!decisiones.length&&!tareas.length?'<p class="vacio">Nada pendiente aquí.</p>':''}`;
}

const tablero=(v,cifras)=>`<dl class="cifras">${cifras.map(([t,val,nota,tono])=>`<div class="${tono||''}"><dt>${esc(t)}</dt><dd>${esc(val)}</dd>${nota?`<p>${esc(nota)}</p>`:''}${tono==='mal'?estado('INCUMPLIDO','Requiere atención'):''}</div>`).join('')}</dl>`;

export function torre(v,ui){
  const c=casoActual(v,ui.caso),p=siguientePaso(v,c);
  const etapa=c&&c.etapas.find(e=>e.id===ui.etapa);
  const delCaso=relevantes(v.eventos.filter(e=>!c||e.caso===c.id||!e.caso)).reverse();
  const deEtapa=etapa?delCaso.filter(e=>e.agente===etapa.agente&&e.caso===c.id):delCaso.slice(0,12);
  const g=v.gerencial;
  return `<section class="tablero" aria-label="Estado del pedido">
    <div class="tablero-cab">
      <div><h1>${c?`${esc(nombreCliente(v,c.cliente))}`:'Torre de control'}</h1>
      <p>${c?`${esc(c.id)}: ${esc(frase(v,c.lineasSolicitadas))} para el ${fecha(c.fechaSolicitada)}${c.cotizacion?`, ${soles(c.pedido?.total??c.cotizacion.total)}`:''}`:esc(v.escenarios[v.escenario].descripcion)}</p></div>
      ${v.casos.length>1?`<label class="selector">Caso <select data-caso>${v.casos.map(x=>`<option value="${x.id}" ${x.id===c.id?'selected':''}>${x.id} ${x.estado.toLowerCase()}</option>`).join('')}</select></label>`:''}
    </div>
    ${linea(v,c,ui.etapa)}
    <div class="siguiente">
      <div><p class="siguiente-quien">Siguiente paso${p.quien?`, a cargo de ${esc(p.quien)}`:''}</p><h2>${esc(p.titulo)}</h2><p>${esc(p.detalle)}</p></div>
      ${botonPaso(p)}
    </div>
  </section>
  <div class="dos">
    <section aria-labelledby="t-trabajo"><h2 id="t-trabajo">Bandeja del equipo</h2>${listaTrabajo(v,{limite:6})}</section>
    <section aria-labelledby="t-porque"><h2 id="t-porque">${etapa?`${esc(etapa.nombre)}: por qué`:'Qué pasó y por qué'}</h2>
      ${etapa?`<p class="nota">${esc(etapa.detalle)}. <button class="enlace" data-etapa="">Ver todo</button></p>`:'<p class="nota">Toca un registro para ver la regla y los datos usados.</p>'}
      ${sucesos(deEtapa,v.agentes,'Este paso todavía no tiene registros.')}
      ${!etapa&&delCaso.length>12?'<p><a href="#/bitacora">Ver la bitácora completa</a></p>':''}</section>
  </div>
  <section aria-labelledby="t-ind"><h2 id="t-ind">Cómo vamos</h2>
    ${tablero(v,g.tarjetas.map(t=>[t.nombre,t.valor,t.fuente,t.tono]))}
    ${g.riesgos.length?`<h3>Riesgos abiertos</h3><ul class="riesgos">${g.riesgos.map(r=>`<li>${icono('alerta')}<span><strong>${esc(r.tipo)}.</strong> ${esc(r.detalle)}</span></li>`).join('')}</ul>`:''}</section>`;
}

// ---------- Paneles por agente ----------
function panelA0(v,ui){
  const c=casoActual(v,ui.caso);
  const cadena=c?[['Oportunidad',c.oportunidad],['Cotización',c.cotizacion&&`${c.cotizacion.id} v${c.cotizacion.version}`],['Solicitud',c.solicitud?.id],['Pedido',c.pedido?.id],
    ['Preparación',c.entregas.map(e=>e.preparacion?.id).filter(Boolean).join(', ')],['Guía',c.entregas.map(e=>e.guia?.id).filter(Boolean).join(', ')],
    ['Factura',v.cxc.filter(x=>x.caso===c.id).map(x=>x.id).join(', ')],['Cobro',v.movimientos.filter(m=>m.caso===c.id).map(m=>m.ref).join(', ')],
    ['Conciliación',c.estado==='CERRADO'?`Cerrado ${fecha(c.cerrado)}`:'']]:[];
  return `<section><h2>Casos</h2>${tabla([{t:'Caso'},{t:'Cliente'},{t:'Pedido'},{t:'Paso actual'},{t:'Estado'}],
      v.casos.map(x=>[`<button class="enlace" data-ver-caso="${x.id}">${x.id}</button>`,esc(nombreCliente(v,x.cliente)),esc(lineas(v,x.lineas)),esc(x.etapas.find(e=>['actual','alerta'].includes(e.estado))?.nombre||'Completo'),estado(x.estado)]),{vacio:'Aún no se abre ningún caso.'})}</section>
    ${c?`<section><h2>Cadena de identificadores de ${c.id}</h2><ol class="cadena">${cadena.map(([t,id])=>`<li class="${id?'hecho':''}"><span>${t}</span><strong>${esc(id||'pendiente')}</strong></li>`).join('')}</ol></section>`:''}
    <section><h2>Sistemas conectados</h2><p class="nota">Apaga un sistema para comprobar que la operación queda pendiente y se reintenta con el mismo identificador.</p>
      <ul class="sistemas">${Object.entries(v.sistemas).map(([n,on])=>`<li><span>${estado(on?'CUMPLIDO':'INCUMPLIDO',on?'En línea':'Caído')} <strong>${n}</strong></span><button class="boton suave" data-sistema="${n}" data-valor="${!on}">${on?'Simular caída':'Restablecer'}</button></li>`).join('')}</ul>
      ${v.cola.length?`<h3>Operaciones pendientes</h3>${tabla([{t:'ID'},{t:'Operación'},{t:'Espera a'},{t:'Desde'}],v.cola.map(q=>[q.id,esc(q.accion.replaceAll('_',' ')),esc(q.sistemas.join(', ')),fecha(q.creado)]))}`:''}
      <button class="boton suave" data-repetir>Reenviar el último evento (prueba de duplicado)</button></section>`;
}

function panelA1(v,ui){
  const c=casoActual(v,ui.caso),q=c?.cotizacion;
  const sol=c?.solicitud?.respuestas||[];
  return `${q?`<section><h2>${esc(q.id)} versión ${q.version} ${estado(q.estado)}</h2>
      ${tabla([{t:'Producto'},{t:'Cajas',n:1},{t:'Lista',n:1},{t:'Precio neto',n:1},{t:'Margen',n:1},{t:'Mínimo',n:1},{t:'Subtotal',n:1}],
        q.lineas.map(l=>[esc(corto(v,l.producto)),num(l.cajas),soles(l.precio),soles(l.neto),`${l.margen} %`,`${l.margenMin} %`,soles(l.subtotal)]))}
      <p class="totales">Subtotal ${soles(q.subtotal)} <span>IGV 18 % ${soles(q.igv)}</span> <strong>Total ${soles(q.total)}</strong></p>
      <p class="nota">Descuento ${q.descuento} %. Vigente hasta el ${fecha(q.vigencia)}.${q.aprobacion?` Autorizado por ${esc(q.aprobacion.por)}: ${esc(q.aprobacion.motivo)}.`:''}</p>
      ${!c.pedido&&c.estado==='ABIERTO'?`<div class="formas">
        <form data-forma="recotizar"><label>Nuevo descuento (%)<input name="descuento" type="number" step="0.5" min="0" value="${q.descuento}"></label><button class="boton suave">Recotizar</button></form>
        <form data-forma="cambiar_pago"><label>Forma de pago<select name="pago">${['CREDITO','CONTADO','ANTICIPO'].map(p=>`<option value="${p}" ${c.pago===p?'selected':''}>${{CREDITO:'Crédito',CONTADO:'Contado',ANTICIPO:'Anticipo 40 %'}[p]}</option>`).join('')}</select></label><button class="boton suave">Cambiar</button></form></div>`:''}
    </section>`:'<section><p class="vacio">Sin cotizaciones. Escribe como cliente en el chat.</p></section>'}
    <section><h2>Solicitud de pedido al ERP</h2><p class="nota">Contrato del parcial: una solicitud con ID estable y una de cinco respuestas, con causa, responsable y plazo.</p>
      ${c?.solicitud?.controles?`<ul class="controles">${c.solicitud.controles.map(k=>`<li class="${k.ok?'bien':'mal'}">${icono(k.ok?'listo':'rechaza')}${esc(k.nombre)}</li>`).join('')}</ul>`:''}
      ${tabla([{t:'Intento'},{t:'Respuesta'},{t:'Causa'},{t:'Responsable'},{t:'Plazo'}],sol.map(r=>[`${esc(r.objeto)} #${r.intento}`,estado(r.codigo==='ACEPTADA'?'CUMPLIDO':'PARCIAL',r.texto),esc(r.causa),esc(r.responsable||'—'),r.plazo?fecha(r.plazo):'—']),{vacio:'Todavía no se envió ninguna solicitud.'})}</section>
    <section><h2>Clientes en el CRM</h2>${tabla([{t:'Cliente'},{t:'Estado'},{t:'Decisores'},{t:'Línea',n:1},{t:'Consentimiento'}],
      v.clientes.map(x=>[`<strong>${esc(x.nombre)}</strong><br><small>${esc(x.id)} · ${esc(x.cuenta)}</small>`,estado(x.estado),x.contactos.map(k=>`${esc(k.nombre)} <small>${esc(k.cargo)}</small>`).join('<br>'),soles(x.linea),x.consentimiento?'Sí':'No registrado']))}</section>
    ${c?.reclamos?.length?`<section><h2>Atenciones escaladas</h2>${tabla([{t:'ID'},{t:'Motivo'},{t:'Responsable'},{t:'Estado'},{t:'Respuesta'}],c.reclamos.map(r=>[r.id,esc(r.detalle),esc(r.responsable),estado(r.estado==='ATENDIDO'?'CUMPLIDO':'PENDIENTE',r.estado==='ATENDIDO'?'Atendido':'Abierto'),esc(r.respuesta||'—')]))}</section>`:''}`;
}

function stockProducto(v,d){
  return `<div class="stock-fila"><h3>${esc(corto(v,d.producto))} <small>${num(d.fisico)} cajas físicas</small></h3>
    ${barra([{t:'Disponible',v:d.disponible,c:'s1'},{t:'Reservado',v:d.reservado,c:'s2'},{t:'En inspección o retenido',v:d.retenido,c:'s3'},{t:'Sin vida útil',v:d.sinVida,c:'s4'}],{total:d.fisico,titulo:`Stock de ${corto(v,d.producto)}`})}</div>`;
}
function capacidadOrden(v,p){
  const k=p.capacidad,libre=Math.max(0,k.libre),exceso=Math.max(0,-k.libre);
  return `<div class="orden"><h3>${p.id} <small>${esc(corto(v,p.producto))}, ${fecha(p.fecha)} ${dplus(v.d0,p.fecha)}</small> ${estado(p.estado)}</h3>
    ${barra([{t:'Pedidos anteriores',v:Math.min(k.comprometido,k.efectiva),c:'s2'},{t:'Pedidos de esta simulación',v:k.reservado,c:'s3'},{t:'Libre',v:libre,c:'s1'},{t:'Perdido por parada',v:k.nominal-k.efectiva,c:'rayado'}],{total:k.nominal,titulo:`Capacidad de ${p.id}`})}
    <p class="nota">${num(k.velocidad)} cajas/h × ${k.horas} h = ${num(k.nominal)}. Parada ${k.horasParada} h: capacidad efectiva <strong>${num(k.efectiva)}</strong>.${exceso?` <span class="mal-texto">Faltan ${num(exceso)} cajas para lo comprometido.</span>`:''}${p.producido!==undefined?` Producido: ${num(p.producido)} (lote ${esc(p.lote||'—')}).`:''}</p></div>`;
}

function panelA2(v,ui){
  const c=casoActual(v,ui.caso);
  const fuente=p=>({STOCK:`lote ${p.ref}`,PRODUCCION:`producción ${p.ref}`,TRANSFERENCIA:'traslado de Arequipa'}[p.origen]);
  const cob=c?.cobertura?.length?`<section><h2>Cobertura de ${c.id} para el ${fecha(c.fechaSolicitada)}</h2><p class="nota">Foto tomada al cotizar: es la base de las alternativas.</p>
    ${tabla([{t:'Producto'},{t:'Pedido',n:1},{t:'Físico',n:1},{t:'Reservado antes',n:1},{t:'En inspección',n:1},{t:'Sin vida útil',n:1},{t:'Disponible',n:1},{t:'Faltante',n:1}],
      c.cobertura.map(x=>[esc(corto(v,x.producto)),num(x.pedido),num(x.fisico),num(x.reservado),num(x.retenido),num(x.sinVida),`<strong>${num(x.disponible)}</strong>`,x.faltante?`<span class="mal-texto">${num(x.faltante)}</span>`:'0']))}</section>`:'';
  return `${cob}<section><h2>Disponible para prometer hoy</h2><p class="nota">Físico − reservado − en inspección − sin vida útil. Solo Huachipa y cámara fría; Arequipa requiere traslado.</p>${v.disponibilidad.map(d=>stockProducto(v,d)).join('')}</section>
    ${c?.opciones?.length?`<section><h2>Alternativas para ${c.id}</h2><div class="alternativas">${c.opciones.map(o=>`<article class="${c.aceptacion?.opcion===o.id?'elegida':''}">
        <h3>${o.id}) ${esc(o.titulo)}</h3>${c.aceptacion?.opcion===o.id?estado('ACEPTADA','Elegida por el cliente'):estado(o.aprobada?'VIGENTE':'POR_APROBAR',o.aprobada?'Validada':'Por validar')}
        <ul>${o.entregas.map(e=>`<li><strong>${f(v,e.fecha)}</strong>: ${esc(lineas(v,e.lineas))}<br><small>${e.lineas.flatMap(l=>l.piezas.map(p=>`${p.cajas} de ${fuente(p)}`)).map(esc).join(', ')}</small></li>`).join('')}</ul>
        <p class="nota">${esc(o.sustento)}</p></article>`).join('')}</div></section>`:''}
    ${c?.promesas?.length?`<section><h2>Promesas registradas</h2>${tabla([{t:'Versión'},{t:'Tipo'},{t:'Entregas'},{t:'Motivo'},{t:'Cumplimiento'}],c.promesas.map((p,i)=>{
        const m=i===0?c.cumplimiento?.original:i===c.promesas.length-1?c.cumplimiento?.vigente:null;
        return [`v${p.version}`,esc(p.tipo.toLowerCase()),p.partes.map(x=>`${num(x.cajas)} el ${fecha(x.fecha)}`).join('<br>'),esc(p.motivo),m?estado(m.estado):'—'];}))}</section>`:''}
    ${c?.cambios?.length?`<section><h2>Cambios de fecha</h2>${tabla([{t:'Cambio'},{t:'Entrega'},{t:'De'},{t:'A'},{t:'Causa'},{t:'Estado'}],c.cambios.map(x=>[x.id,x.entrega,fecha(x.fechaActual),fecha(x.fechaNueva),esc(x.causa),estado(x.estado)]))}</section>`:''}
    ${c&&c.pedido&&c.estado==='ABIERTO'?`<section><h2>El cliente pide otra fecha</h2><form data-forma="solicitar_cambio" class="en-linea"><label>Entrega<select name="entrega">${c.entregas.filter(e=>['PENDIENTE','PREPARADA','GUIA'].includes(e.estado)).map(e=>`<option value="${e.n}">${e.n}</option>`).join('')}</select></label><label>Nueva fecha<input type="date" name="fecha" required></label><button class="boton suave">Solicitar cambio</button></form></section>`:''}
    <section><h2>Capacidad programada</h2>${v.plan.map(p=>capacidadOrden(v,p)).join('')}</section>`;
}

function panelA3(v){
  return `<section><h2>Órdenes de producción</h2><p class="nota">Lo producido entra en inspección. La parada se descuenta antes de prometer.</p>${v.plan.map(p=>`${capacidadOrden(v,p)}
    ${p.estado==='PROGRAMADO'?`<details class="materiales"><summary>Materiales necesarios para ${num(p.capacidad.efectiva)} cajas</summary>${tabla([{t:'Material'},{t:'Requerido',n:1},{t:'En stock',n:1},{t:'Situación'}],p.materiales.map(m=>[esc(m.nombre),num(m.requerido),num(m.stock),m.falta?estado('INCUMPLIDO',`Faltan ${num(m.falta)}`):estado('CUMPLIDO','Alcanza')]))}</details>`:''}`).join('')}</section>`;
}

function panelA4(v){
  return `<section><h2>Activos críticos</h2><p class="nota">Criticidad = impacto × probabilidad × recuperación. Disponibilidad = MTBF ÷ (MTBF + MTTR). Datos de operación sintéticos.</p>
    ${tabla([{t:'Activo'},{t:'Criticidad',n:1},{t:'MTBF h',n:1},{t:'MTTR h',n:1},{t:'Disponibilidad',n:1},{t:'Condición frente a su límite'}],
      [...v.activos].sort((a,b)=>b.criticidad-a.criticidad).map(a=>[`<strong>${esc(a.nombre)}</strong><br><small>${a.id}</small>`,a.criticidad,a.indicadores.mtbf,a.indicadores.mttr,`${a.indicadores.disponibilidad} %`,
        `${medidor(a.condicion.valor,a.condicion.limite,{etiqueta:`${a.condicion.nombre} ${a.condicion.valor} de ${a.condicion.limite}`,tono:a.indicadores.uso>=100?'mal':a.indicadores.uso>=90?'aviso':'info'})}<small>${esc(a.condicion.nombre)} ${a.condicion.valor} / ${a.condicion.limite} ${esc(a.condicion.unidad)}</small>`]))}</section>
    <section><h2>Órdenes de trabajo</h2>${tabla([{t:'Orden'},{t:'Activo'},{t:'Tipo'},{t:'Fecha'},{t:'Horas',n:1},{t:'Estado'}],v.ordenesTrabajo.map(o=>[o.id,esc(v.activos.find(a=>a.id===o.activo)?.nombre),estado(o.tipo),fecha(o.fecha),o.horas,estado(o.estado)]))}</section>
    <section><h2>Registrar una parada no planificada</h2><p class="nota">Recalcula capacidad, abre la orden de trabajo y revisa las promesas afectadas.</p>
      <form data-forma="parada" class="en-linea"><label>Activo<select name="activo">${v.activos.filter(a=>a.linea).map(a=>`<option value="${a.id}">${esc(a.nombre)}</option>`).join('')}</select></label>
      <label>Día<input type="date" name="fecha" value="${v.plan.find(p=>p.estado==='PROGRAMADO'&&p.linea==='L-UHT')?.fecha||v.hoy}" min="${v.hoy}"></label>
      <label>Horas<input type="number" name="horas" value="3" min="0.5" step="0.5"></label><label>Motivo<input name="motivo" value="Falla de sellado"></label><button class="boton">Registrar parada</button></form></section>`;
}

function panelA5(v,ui){
  const g=ui.genealogia;
  return `<section><h2>Lotes</h2>${tabla([{t:'Lote'},{t:'Producto'},{t:'Cajas',n:1},{t:'Estado'},{t:'Vence'},{t:'Origen'},{t:''}],
      v.lotes.filter(l=>l.cajas>0||l.estado==='RECHAZADO').map(l=>[`<strong class="etiqueta-lote">${l.id}</strong>`,esc(corto(v,l.producto)),num(l.cajas),estado(l.estado),f(v,l.vence),esc(l.origen),
        `<button class="enlace" data-rastrear="${l.id}">Rastrear</button>${l.estado!=='RECHAZADO'?` <button class="enlace" data-lote="${l.id}">Decidir</button>`:''}`]))}</section>
    ${g?`<section class="rastreo"><h2>Genealogía de ${esc(g.lote)}</h2>
      <div class="rastreo-cols"><div><h3>Hacia atrás</h3><dl><dt>Orden</dt><dd>${esc(g.origen.orden)}</dd><dt>Equipo</dt><dd>${esc(v.activos.find(a=>a.id===g.origen.equipo)?.nombre||'—')}</dd><dt>Paradas ese día</dt><dd>${esc(g.origen.paradas.join(', ')||'Ninguna registrada')}</dd>
        <dt>Insumos</dt><dd>${g.origen.insumos.map(i=>`${esc(v.materiales.find(m=>m.id===i.material)?.nombre||i.material)}: ${num(i.cantidad)}`).join('<br>')||'No registrados (producción anterior)'}</dd></dl></div>
      <div><h3>Hacia adelante</h3>${tabla([{t:'Caso'},{t:'Entrega'},{t:'Cajas',n:1},{t:'Guía'},{t:'Factura'}],g.entregas.map(e=>[e.caso,e.entrega,num(e.cajas),e.guia||'—',e.factura||'—']),{vacio:'Todavía no salió de almacén.'})}
        ${g.reservas.length?`<p class="nota">Reservado: ${g.reservas.map(r=>`${num(r.cajas)} para ${r.caso==='PEDIDOS-PREVIOS'||r.caso==='PEDIDO-PREVIO'?'pedidos anteriores':esc(r.caso)}`).join(', ')}.</p>`:''}</div></div></section>`:''}`;
}

function panelA6(v){
  return `<section><h2>Necesidades de material (MRP)</h2><p class="nota">Producción programada de los próximos ${v.politicas.horizonteMrpDias} días frente al stock y lo que está por llegar.</p>
    ${tabla([{t:'Material'},{t:'Stock',n:1},{t:'Necesidad',n:1},{t:'Por recibir',n:1},{t:'Proyectado',n:1},{t:'Reorden',n:1},{t:'Sugerencia',n:1}],
      v.materiales.map(m=>[esc(m.nombre),num(m.stock),num(m.bruta),num(m.porRecibir),`<span class="${m.proyectado<m.reorden?'mal-texto':''}">${num(m.proyectado)}</span>`,num(m.reorden),m.sugerido?num(m.sugerido):'—']))}
    <form data-forma="proponer_compra" class="en-linea"><label>Material<select name="material">${v.materiales.map(m=>`<option value="${m.id}">${esc(m.nombre)}</option>`).join('')}</select></label><label>Cantidad<input type="number" name="cantidad" min="1" value="${v.materiales.find(m=>m.sugerido)?.sugerido||12000}"></label><button class="boton suave">Proponer orden de compra</button></form></section>
    <section><h2>Órdenes de compra y cotejo a tres vías</h2>${tabla([{t:'Orden'},{t:'Proveedor'},{t:'Ordenado',n:1},{t:'Aceptado',n:1},{t:'Facturado',n:1},{t:'Factura'},{t:'Diferencia'}],
      v.compras.map(c=>[`<strong>${c.id}</strong> ${estado(c.estado,c.estado==='PARCIAL'?'Recepción parcial':undefined)}`,esc(c.proveedorNombre),num(c.cantidad),num(c.aceptada),c.factura?num(c.factura.cantidad):'—',c.factura?`${c.factura.id} ${estado(c.factura.estado)}<br><small>${soles(c.factura.total)}</small>`:'—',
        c.factura?.diferencias?.length?c.factura.diferencias.map(d=>`${esc(d.texto)} <strong>${soles(d.monto)}</strong>`).join('<br>'):'—']),{vacio:'No hay órdenes de compra. Propón una cuando el MRP lo sugiera.'})}</section>`;
}

function panelA7(v){
  const reservado=id=>suma(v.reservas.filter(r=>r.lote===id),r=>r.cajas);
  const preparaciones=v.casos.flatMap(c=>c.entregas.filter(e=>e.preparacion).map(e=>({c,e})));
  return `<section><h2>Inventario por lote</h2>${tabla([{t:'Almacén'},{t:'Lote'},{t:'Producto'},{t:'Físico',n:1},{t:'Reservado',n:1},{t:'Libre',n:1},{t:'Calidad'},{t:'Vence'}],
      v.lotes.filter(l=>l.cajas>0).sort((a,b)=>a.almacen.localeCompare(b.almacen)||a.vence.localeCompare(b.vence)).map(l=>[esc(v.almacenes.find(a=>a.id===l.almacen)?.nombre),`<strong class="etiqueta-lote">${l.id}</strong>`,esc(corto(v,l.producto)),num(l.cajas),num(reservado(l.id)),num(l.estado==='LIBERADO'?Math.max(0,l.cajas-reservado(l.id)):0),estado(l.estado),f(v,l.vence)]))}</section>
    <section><h2>Preparaciones (vence primero, sale primero)</h2>${tabla([{t:'Preparación'},{t:'Caso'},{t:'Entrega'},{t:'Lotes'},{t:'Estado'}],preparaciones.map(({c,e})=>[e.preparacion.id,c.id,e.n,e.preparacion.lineas.map(l=>`${l.lote}: ${num(l.cajas)}`).join('<br>'),estado(e.estado)]),{vacio:'Aún no se prepara ninguna entrega.'})}</section>
    <section><h2>Conteo cíclico</h2><form data-forma="conteo" class="en-linea"><label>Lote<select name="lote">${v.lotes.filter(l=>l.cajas>0).map(l=>`<option>${l.id}</option>`).join('')}</select></label><label>Cantidad contada<input type="number" name="contado" min="0" required></label><button class="boton suave">Registrar conteo</button></form></section>`;
}

function panelA8(v){
  const guias=v.casos.flatMap(c=>c.entregas.filter(e=>e.guia).map(e=>({c,e})));
  return `<section><h2>Entregas</h2>${tabla([{t:'Caso'},{t:'Entrega'},{t:'Fecha'},{t:'Carga'},{t:'Vehículo'},{t:'Uso de peso'},{t:'Estado'}],
      v.envios.map(x=>{const veh=v.vehiculos.find(k=>k.id===x.vehiculo);return [x.caso,x.n,f(v,x.fecha),`${num(x.carga.cajas)} cajas<br><small>${num(x.carga.kg)} kg, ${x.carga.m3} m³${x.carga.frio?', con frío':''}</small>`,veh?esc(veh.nombre):'<span class="mal-texto">No cabe</span>',
        veh?`${medidor(x.carga.kg,veh.kg,{etiqueta:'Uso de peso'})}<small>${Math.round(x.carga.kg/veh.kg*1000)/10} %</small>`:'—',estado(x.estado)];}),{vacio:'Sin entregas programadas.'})}</section>
    ${guias.length?`<section><h2>Guías de remisión y seguimiento</h2>${guias.map(({c,e})=>`<article class="guia"><h3>${e.guia.id} <small>${c.id}, entrega ${e.n}</small> ${estado(e.estado)}</h3>
        <ol class="ruta"><li class="hecho"><b>${e.guia.ruta.salida}</b>Sale de ${esc(e.guia.ruta.origen)}</li><li class="${e.pod?'hecho':''}"><b>${e.guia.ruta.llegada}</b>${esc(e.guia.ruta.destino)}<small>Ventana ${e.guia.ruta.ventana.desde}–${e.guia.ruta.ventana.hasta}</small></li></ol>
        <p class="nota">${esc(e.guia.nombreVehiculo)}, ${esc(e.guia.conductor)}. Lotes: ${e.guia.lineas.map(l=>`${l.lote} (${num(l.cajas)})`).join(', ')}.${e.pod?` Recibió ${esc(e.pod.receptor)}.${e.pod.motivo?` Diferencia: ${esc(e.pod.motivo)}.`:''}`:''}</p></article>`).join('')}</section>`:''}
    <section><h2>Flota</h2>${tabla([{t:'Vehículo'},{t:'Capacidad'},{t:'Frío'},{t:'Conductor'}],v.vehiculos.map(k=>[esc(k.nombre),`${num(k.kg)} kg, ${k.m3} m³`,k.frio?'Sí':'No',esc(k.conductor)]))}<p><a href="#/laboratorio">Probar rutas, ventanas y retrasos en el laboratorio</a></p></section>`;
}

function panelA9(v){
  const concilia=v.conciliaciones.at(-1);
  return `<section><h2>Exposición de crédito</h2>${v.clientes.filter(c=>c.linea>0).map(c=>{const x=c.exposicion;return `<div class="credito"><h3>${esc(c.nombre)} <small>línea ${soles(x.linea)}, ${x.plazo} días</small></h3>
      ${barra([{t:'Deuda abierta',v:x.deuda,c:'s2'},{t:'Pedidos sin facturar',v:x.comprometido,c:'s3'},{t:'Disponible',v:Math.max(0,x.disponible),c:'s1'}],{total:Math.max(x.linea,x.deuda+x.comprometido),unidad:'soles',titulo:`Crédito de ${c.nombre}`})}${x.disponible<0?`<p class="nota">La exposición supera la línea en ${soles(-x.disponible)}. Lo cubre el anticipo pendiente o la excepción aprobada por Créditos.</p>`:''}</div>`;}).join('')}</section>
    <section><h2>Cuentas por cobrar</h2>${tabla([{t:'Documento'},{t:'Caso'},{t:'Emitida'},{t:'Vence'},{t:'Total',n:1},{t:'Cobrado',n:1},{t:'Saldo',n:1},{t:'Estado'}],
      v.cxc.map(x=>[`${x.id}${x.anticipo?' <small>anticipo</small>':''}`,x.caso||'Saldo anterior',fecha(x.emitida),f(v,x.vence),soles(x.total),soles(x.cobrado),soles(x.saldo),estado(x.estado)]))}
      ${v.cxc.filter(x=>x.asiento).map(x=>`<details class="asiento"><summary>Efecto contable de ${x.id}</summary>${tabla([{t:'Cuenta'},{t:'Importe',n:1}],x.asiento.map(([k,m])=>[esc(k),soles(m)]))}</details>`).join('')}</section>
    <section><h2>Cuentas por pagar</h2>${tabla([{t:'Factura'},{t:'Proveedor'},{t:'Total',n:1},{t:'Estado'},{t:'Pago'}],v.compras.filter(c=>c.factura).map(c=>[c.factura.id,esc(c.proveedorNombre),soles(c.factura.total),estado(c.factura.estado),c.pago?`${c.pago.ref} ${fecha(c.pago.fecha)}`:'—']),{vacio:'Sin facturas de proveedor.'})}</section>
    <section><h2>Banco y conciliación</h2><div class="dos"><div><h3>Registrado en el ERP</h3>${tabla([{t:'Referencia'},{t:'Fecha'},{t:'Importe',n:1}],v.movimientos.map(m=>[`${m.ref} <small>${m.tipo.toLowerCase()}</small>`,fecha(m.fecha),soles(m.importe)]),{vacio:'Sin movimientos.'})}</div>
      <div><h3>Extracto del banco</h3>${tabla([{t:'Referencia'},{t:'Fecha'},{t:'Importe',n:1}],v.banco.map(m=>[`${m.ref} <small>${m.tipo.toLowerCase()}${m.sinIdentificar?', sin identificar':''}</small>`,fecha(m.fecha),soles(m.importe)]),{vacio:'Sin movimientos.'})}</div></div>
      ${concilia?`<h3>Última conciliación (${fecha(concilia.fecha)})</h3>${tabla([{t:'Referencia'},{t:'Resultado'},{t:'Por qué'}],concilia.filas.map(r=>[esc(r.ref),estado(r.estado),esc(r.causa)]))}<p class="totales">Neto ERP ${soles(concilia.saldoErp)} <span>Neto banco ${soles(concilia.saldoBanco)}</span> <strong>Sin explicar ${soles(concilia.control)}</strong></p>`:''}
      <form data-forma="abono_sin_identificar" class="en-linea"><label>Depósito sin identificar (S/)<input type="number" name="monto" step="0.01" value="500"></label><button class="boton suave">Simular depósito</button></form></section>`;
}

function panelA10(v,ui){
  const g=v.gerencial,c=casoActual(v,ui.caso),m=c?.cumplimiento;
  return `<section><h2>Resumen ejecutivo</h2><p class="nota">La IA redacta a partir de los hechos del caso. Si menciona una cifra que no está en los datos, se descarta.</p>
      ${c?`<button class="boton" data-resumen="${c.id}" ${ui.resumiendo?'disabled':''}>${ui.resumiendo?'Redactando…':`Redactar resumen de ${c.id}`}</button>`:'<p class="vacio">Aún no hay casos.</p>'}
      ${ui.resumen?`<div class="resumen"><p>${esc(ui.resumen.texto)}</p><p class="firma">${ui.resumen.motor==='determinista'?`Texto armado con reglas${ui.resumen.rechazo?`: ${esc(ui.resumen.rechazo)}`:''}.`:`Redactado por ${esc(ui.resumen.motor)} y verificado contra los datos.`}</p><details><summary>Hechos usados</summary><ul>${ui.resumen.hechos.map(h=>`<li>${esc(h)}</li>`).join('')}</ul></details></div>`:''}</section>
    <section><h2>Indicadores con su fórmula</h2>${tabla([{t:'Indicador'},{t:'Valor'},{t:'Cómo se calcula'},{t:'Fuente'}],g.tarjetas.map(t=>[esc(t.nombre),`<strong class="${t.tono==='mal'?'mal-texto':t.tono==='bien'?'bien-texto':''}">${esc(t.valor)}</strong>`,esc(t.formula),esc(t.fuente)]))}</section>
    ${m?`<section><h2>Cumplimiento de ${c.id}</h2>${tabla([{t:'Se mide contra'},{t:'Partes'},{t:'Resultado'}],[['Lo que pidió el cliente',m.solicitud],['Promesa original aceptada',m.original],['Promesa vigente',m.vigente]].map(([t,r])=>[t,r.partes.map(p=>`${num(p.entregadas_a_tiempo)} de ${num(p.prometidas_acumuladas)} al ${fecha(p.fecha)}`).join('<br>'),estado(r.estado)]))}
      ${tabla([{t:'Producto'},{t:'Solicitado',n:1},{t:'Recibido',n:1}],m.porProducto.map(p=>[esc(corto(v,p.producto)),num(p.pedido),num(p.recibido)]))}</section>`:''}
    <section><h2>Disponibilidad de activos</h2><ul class="barras-simples">${[...g.activos].sort((a,b)=>a.disponibilidad-b.disponibilidad).map(a=>`<li><span>${esc(a.nombre)}</span>${medidor(a.disponibilidad,100,{etiqueta:`${a.nombre} ${a.disponibilidad} %`})}<b>${a.disponibilidad} %</b></li>`).join('')}</ul></section>
    <section><h2>Pérdidas y riesgos</h2>${g.riesgos.length?`<ul class="riesgos">${g.riesgos.map(r=>`<li>${icono('alerta')}<span><strong>${esc(r.tipo)}.</strong> ${esc(r.detalle)}</span></li>`).join('')}</ul>`:'<p class="vacio">Sin riesgos abiertos.</p>'}</section>`;
}

const PANELES={A0:panelA0,A1:panelA1,A2:panelA2,A3:panelA3,A4:panelA4,A5:panelA5,A6:panelA6,A7:panelA7,A8:panelA8,A9:panelA9,A10:panelA10};

export function agente(v,ui,id){
  const a=v.agentes.find(x=>x.id===id);
  if(!a)return '<p class="vacio">Ese agente no existe.</p>';
  const eventos=relevantes(v.eventos.filter(e=>e.agente===id)).reverse();
  const hayTrabajo=v.aprobaciones.some(x=>x.agente===id)||v.tareas.some(x=>x.agente===id);
  return `<header class="agente-cab"><span class="agente-codigo">${a.id}</span><div><h1>${esc(a.nombre)}</h1><p>${esc(a.proposito)}</p><p class="nota">Responsable humano: <strong>${esc(a.responsable)}</strong>. Trabaja sobre ${esc(a.sistema)}.</p></div></header>
    <div class="permisos"><div class="puede"><h3>${icono('ejecuta')}Hace solo</h3><ul>${a.puede.map(x=>`<li>${esc(x)}</li>`).join('')}</ul></div>
      <div class="propone"><h3>${icono('propone')}Propone, decide una persona</h3><ul>${a.propone.map(x=>`<li>${esc(x)}</li>`).join('')}</ul></div>
      <div class="nunca"><h3>${icono('bloquea')}Nunca</h3><ul>${a.nunca.map(x=>`<li>${esc(x)}</li>`).join('')}</ul></div></div>
    ${hayTrabajo?`<section class="agente-trabajo"><h2>Pendiente en este agente</h2>${listaTrabajo(v,{agente:id})}</section>`:''}
    ${PANELES[id](v,ui)}
    <section><h2>Qué hizo y por qué</h2>${sucesos(eventos.slice(0,ui.todo?200:8),v.agentes,id==='A10'?'A10 solo consulta: sus cifras se recalculan en cada pantalla con los registros de los demás agentes.':'Este agente todavía no actuó.')}${eventos.length>8&&!ui.todo?`<button class="boton suave" data-todo>Ver los ${eventos.length} registros</button>`:''}</section>`;
}

export function decisiones(v){
  return `<h1>Decisiones</h1><p class="nota">Toda decisión queda con quién la tomó, cuándo y por qué.</p>
    <section><h2>Pendientes</h2>${v.aprobaciones.length?`<ul class="pendientes">${v.aprobaciones.map(a=>filaDecision(v,a)).join('')}</ul>`:'<p class="vacio">No hay decisiones pendientes.</p>'}</section>
    <section><h2>Tomadas</h2>${tabla([{t:'Decisión'},{t:'Resultado'},{t:'Motivo'},{t:'Quién'},{t:'Fecha'}],
      v.decididas.map(a=>[`${esc(a.titulo)}<br><small>${a.id}${a.caso?`, ${a.caso}`:''}</small>`,a.estado==='ANULADA'?estado('ANULADA','Ya no aplica'):esc(a.decision.texto),esc(a.decision?.motivo),esc(a.decision?.por||'Sistema'),fecha(a.decision?.fecha)]),{vacio:'Todavía no se decide nada.'})}</section>
    <section><h2>Quién autoriza qué</h2>${tabla([{t:'Decisión'},{t:'Quién autoriza'}],[
      ['Descuento hasta 5 %','Ejecutivo comercial (el agente lo aplica)'],['Descuento de más de 5 % a 10 %','Jefatura Comercial'],['Más de 10 % o bajo margen mínimo','Nadie'],['Exceso de crédito','Créditos'],['Fecha prometida y reprogramación','Planeamiento y luego el cliente'],
      ['Liberar o rechazar un lote','Jefe de Calidad'],['Orden de trabajo y parada','Jefe de Mantenimiento'],['Orden de compra','Jefe de Compras'],['Ajuste de inventario','Jefe de Almacén'],['Guía de remisión y ruta','Despacho / Jefe de Logística'],['Factura','Facturación'],['Abono sin identificar','Tesorería'],['Pago a proveedor','Cuentas por pagar valida, Tesorería paga'],['Anular un pedido o saldo','Jefatura Comercial']
    ].map(r=>r.map(esc)))}</section>`;
}

export function bitacora(v,ui){
  const fAg=ui.filtroAgente||'',fNiv=ui.filtroNivel||'',fCaso=ui.filtroCaso||'';
  const lista=v.eventos.filter(e=>(!fAg||e.agente===fAg)&&(!fNiv||e.nivel===fNiv)&&(!fCaso||e.caso===fCaso)).slice().reverse();
  const opcion=(val,t,sel)=>`<option value="${esc(val)}" ${val===sel?'selected':''}>${esc(t)}</option>`;
  return `<h1>Bitácora</h1><p class="nota">Registro de solo agregar: fecha, agente, regla, datos usados, actor y quién autoriza.</p>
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
      <li><strong>Caso normal.</strong> Carga «Caso normal», envía el pedido y usa «Siguiente paso» hasta cerrar el caso.</li>
      <li><strong>Excepción prioritaria.</strong> Carga «Faltante: 300 con 200»: descuento a Jefatura, alternativas a Planeamiento, crédito excedido, dos entregas.</li>
      <li><strong>Control y escalamiento.</strong> Elige «Actuar como Ejecutivo» e intenta aprobar el descuento: queda bloqueado y registrado.</li>
      <li><strong>Falla en planta.</strong> En A4 registra una parada: nueva promesa, validación y respuesta del cliente.</li>
      <li><strong>Evidencia.</strong> Abre la bitácora, rastrea el lote en A5 y revisa el cumplimiento en A10.</li></ol></section>
    <section><h2>Qué es real y qué es simulado</h2><ul>
      <li>Precios, costos, márgenes, cliente y política comercial: datos del Grupo 6 (PC2).</li>
      <li>Stock, planta, activos, flota, materiales, proveedores, banco y fechas: <strong>sintéticos</strong>.</li>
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

// Envases genéricos dibujados aquí: sin logotipos ni marcas.
const envase=id=>id==='PRD-002'
  ?'<svg viewBox="0 0 46 68" aria-hidden="true"><rect x="6" y="18" width="34" height="38" rx="4" fill="#fff" stroke="currentColor" stroke-width="2"/><ellipse cx="23" cy="18" rx="17" ry="5" fill="#fff" stroke="currentColor" stroke-width="2"/><path d="M7 32h32v11H7z" fill="currentColor" opacity=".85"/></svg>'
  :`<svg viewBox="0 0 46 68" aria-hidden="true"><path d="M8 20 16 7h14l8 13v42a3 3 0 0 1-3 3H11a3 3 0 0 1-3-3z" fill="#fff" stroke="currentColor" stroke-width="2"/><path d="M8 20h30" stroke="currentColor" stroke-width="2"/><path d="M9 36c6-5 10-5 14 0s9 5 14 0v14H9z" fill="${id==='PRD-003'?'#00b894':'currentColor'}" opacity=".85"/></svg>`;

export function portalCliente(v){
  const casos=[...v.casos].reverse();
  const estados={PENDIENTE:'Programada',PREPARADA:'Preparada',GUIA:'Lista para salir',EN_RUTA:'En camino',ENTREGADA:'Entregada',ENTREGA_PARCIAL:'Entregada en parte',RECHAZADA:'No recibida',ANULADA:'Anulada'};
  return `<header class="agente-cab"><span class="agente-codigo">${icono('cliente')}</span><div><h1>${esc(v.cliente.nombre)}</h1><p>Lo que ve el cliente: sus propios pedidos y documentos. Sin márgenes, costos, stock ni datos de otros clientes.</p></div></header>
    <section><h2>Catálogo</h2><ul class="catalogo">${v.productos.map(p=>`<li><span class="envase">${envase(p.id)}</span><div><strong>${esc(p.nombre)}</strong><span>${esc(p.presentacion)}</span><b>${soles(p.precio)} <small>+ IGV</small></b></div></li>`).join('')}</ul></section>
    ${casos.length?casos.map(c=>`<section class="pedido-cliente"><h2>${c.pedido?`Pedido ${c.pedido.id}`:`Cotización ${c.cotizacion?.id||c.id}`} ${estado(c.estado)}</h2>
      ${c.cotizacion?`<p>${esc(frase(v,c.cotizacion.lineas))}. <strong>${soles(c.pedido?.total??c.cotizacion.total)}</strong> con IGV${c.cotizacion.descuento?`, descuento ${c.cotizacion.descuento} %`:''}.</p>`:''}
      ${!c.pedido&&c.enValidacion?'<p class="nota">Estamos validando las fechas de entrega.</p>':''}
      ${!c.pedido&&c.opciones.length&&c.estado==='ABIERTO'?`<div class="alternativas">${c.opciones.map(o=>`<article class="${c.aceptacion===o.id?'elegida':''}"><h3>${o.id}) ${esc(o.titulo)}</h3><ul>${o.entregas.map(e=>`<li>${fecha(e.fecha)}: ${esc(lineas(v,e.lineas))}</li>`).join('')}</ul><button class="boton ${c.aceptacion===o.id?'':'suave'}" data-decir="Opción ${o.id}">${c.aceptacion===o.id?'Elegida':'Elegir'}</button></article>`).join('')}</div>${c.aceptacion?'<button class="boton" data-decir="Confirmo el pedido">Confirmar el pedido</button>':''}`:''}
      ${c.entregas.length?tabla([{t:'Entrega'},{t:'Fecha'},{t:'Cajas',n:1},{t:'Estado'},{t:'Guía'}],c.entregas.map(e=>[e.n,fecha(e.fecha),num(cajas(e.lineas)),esc(e.detenida?'Detenida, en revisión':estados[e.estado]),e.guia||'—'])):''}
      ${c.cambios.map(x=>`<div class="resultado"><p><strong>Necesitamos tu respuesta.</strong> La entrega ${x.entrega} pasaría del ${fecha(x.fechaActual)} al ${fecha(x.fechaNueva)}.</p><button class="boton" data-decir="Acepto la nueva fecha">Aceptar</button> <button class="boton suave" data-decir="No acepto">No aceptar</button></div>`).join('')}
      ${c.facturas.length?tabla([{t:'Factura'},{t:'Total',n:1},{t:'Saldo',n:1},{t:'Vence'},{t:'Estado'}],c.facturas.map(x=>[x.id,soles(x.total),soles(x.saldo),fecha(x.vence),estado(x.estado)])):''}
      ${c.atenciones.map(a=>`<p class="nota">Atención ${a.id} con ${esc(a.responsable)}: ${a.estado==='ATENDIDO'?esc(a.respuesta):'en revisión'}.</p>`).join('')}
    </section>`).join(''):'<p class="vacio">Todavía no tienes pedidos. Escribe en el chat qué necesitas y para qué día.</p>'}`;
}
