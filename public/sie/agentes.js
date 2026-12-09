// Un panel por agente: la información con la que trabaja, lo que hace solo y lo que espera de una persona.
import {esc,soles,num,fecha,dplus,suma,icono,estado,tabla,barra,medidor,hora,sucesos} from './ui.js';
import {corto,lineas,rol,f,chipAgente,nombreAgente,casoActual,relevantes,entradas,reglas,permisos,listaControles,unControl,barraAvance,listaExternos} from './comun.js';
import {mapaSVG,estadoViaje} from './mapa.js';

const sec=(titulo,cuerpo,nota='')=>`<section><h2>${esc(titulo)}</h2>${nota?`<p class="nota">${nota}</p>`:''}${cuerpo}</section>`;
const cifras=lista=>`<dl class="cifras chicas">${lista.map(([t,val,nota,tono])=>`<div class="${tono||''}"><dt>${esc(t)}</dt><dd>${esc(val)}</dd>${nota?`<p>${esc(nota)}</p>`:''}</div>`).join('')}</dl>`;

// ---------- A0 Orquestador ----------
const ETIQUETA_ESTADO={listo:'Hecho',actual:'En curso',alerta:'Detenido',pendiente:'Falta'};
function recorrido(v,c){
  if(!c)return '<p class="vacio">Todavía no hay un pedido en curso. Cuando el cliente pida, aquí se verá cómo el orquestador lo lleva de agente en agente.</p>';
  return `<ol class="recorrido">${c.etapas.map((e,i)=>{
    const sig=c.etapas[i+1];
    return `<li class="${e.estado}"><span class="nodo-rec">${icono(e.estado==='listo'?'listo':e.estado==='alerta'?'alerta':e.estado==='actual'?'actual':'pendiente')}</span>
      <div><p class="rec-titulo"><strong>${esc(e.nombre)}</strong> ${chipAgente(v,e.agente)} <span class="rec-dueno">${esc(nombreAgente(v,e.agente))}</span> <span class="rec-estado">${ETIQUETA_ESTADO[e.estado]}</span></p>
      <p class="rec-detalle">${esc(e.detalle)}</p>
      ${e.espera?`<p class="rec-espera">${icono('reloj')}<span>El orquestador espera a <strong>${esc(e.espera.quien)}</strong>: ${esc(e.espera.que)}.</span></p>`:''}
      ${e.estado==='listo'&&sig?`<p class="rec-pasa">${icono('hacia')}Pasó el trabajo a ${chipAgente(v,sig.agente)} ${esc(sig.nombre)}</p>`:''}</div></li>`;}).join('')}</ol>`;
}
function mensajes(v,c){
  const lista=v.orquestador.mensajes.filter(m=>m.para&&(!c||!m.caso||m.caso===c.id)).slice(0,24);
  if(!lista.length)return '<p class="vacio">Todavía no hay traspasos. Se verán aquí apenas un agente le pase trabajo a otro.</p>';
  return `<ol class="traspasos" aria-live="polite">${lista.map(m=>`<li class="n-${esc(m.nivel)}"><time>${m.ts?hora(m.ts):''}</time>
    <span class="de-para">${chipAgente(v,m.de)}${icono('hacia')}<b class="chip-destino">${/^A\d$/.test(m.para)?esc(m.para):esc(m.para)}</b></span>
    <details><summary>${esc(m.titulo)}</summary><p>${esc(m.detalle||'')}</p>${m.regla?`<p class="regla"><strong>Regla:</strong> ${esc(m.regla)}</p>`:''}</details></li>`).join('')}</ol>`;
}
export function panelA0(v,ui){
  const o=v.orquestador,c=casoActual(v,ui.caso);
  const deberes=[
    ['hacia','Sigue cada pedido',`Abre el caso y no lo suelta hasta el cobro. Cada paso tiene un dueño, un identificador y una fecha.`,`${o.abiertos} abierto${o.abiertos===1?'':'s'}, ${o.cerrados} cerrado${o.cerrados===1?'':'s'}`],
    ['ejecuta','Pasa el trabajo','Cuando un agente termina y se cumple lo que el siguiente necesita, le entrega el trabajo. Si no se cumple, no se lo da.',`${o.traspasos} traspasos registrados`],
    ['reloj','Espera y avisa','Si falta algo (un lote, un cobro, un camión) deja el paso en espera y dice quién lo debe.',`${o.esperas.length} espera${o.esperas.length===1?'':'s'} ahora`],
    ['control','Llama a una persona','Solo en los seis controles. Si vence el plazo, escala. Un sistema caído no detiene al resto: se reintenta sin duplicar.',`${v.aprobaciones.length} pendiente${v.aprobaciones.length===1?'':'s'}`]];
  return `<section class="que-hace"><h2>Qué hace el orquestador</h2>
      <p class="nota">No decide nada del negocio: no calcula precios, no promete fechas, no aprueba. Es el coordinador que hace que los siete agentes trabajen en orden.</p>
      <ul class="deberes">${deberes.map(([ic,t,d,n])=>`<li>${icono(ic)}<div><h3>${t}</h3><p>${d}</p><strong>${esc(n)}</strong></div></li>`).join('')}</ul></section>
    <section><h2>Un pedido de punta a punta</h2>
      ${v.casos.length>1?`<label class="selector">Caso <select data-caso>${v.casos.map(x=>`<option value="${x.id}" ${x.id===c.id?'selected':''}>${x.id} ${x.estado.toLowerCase()}</option>`).join('')}</select></label>`:''}
      ${c?`<p class="nota">${esc(c.id)}: de la solicitud al cobro, quién tiene cada paso y por qué espera.</p>`:''}${recorrido(v,c)}</section>
    <section><h2>Traspasos entre agentes, en vivo</h2><p class="nota">Cada fila es un mensaje de un agente a otro, con su regla. Se actualiza solo.</p>${mensajes(v,c)}</section>
    <section><h2>Quién espera a quién</h2>${tabla([{t:'Caso'},{t:'Paso'},{t:'Agente'},{t:'Espera a'},{t:'Qué falta'}],
      o.esperas.map(e=>[esc(e.caso||'General'),esc(e.etapa),chipAgente(v,e.agente),esc(e.quien),esc(e.que)]),{vacio:'No hay nada en espera: todo avanza.'})}</section>
    <section><h2>Controles en cola</h2><p class="nota">Lo único que el orquestador no puede resolver solo. Cada uno tiene responsable y plazo.</p>${listaControles(v,{vacio:'Ningún control pendiente.'})}</section>
    <section><h2>Datos que esperan del exterior</h2><p class="nota">El orquestador no puede inventar un depósito del banco ni la respuesta del cliente: los espera y los pide. Aquí los puedes registrar para simularlos.</p>${listaExternos(v,{vacio:'Nada se espera de afuera.'})}</section>
    <section><h2>Sistemas conectados</h2><p class="nota">Apaga uno para ver que el paso queda en espera, se avisa una sola vez y se retoma al volver.</p>
      <ul class="sistemas">${Object.entries(v.sistemas).map(([n,on])=>`<li><span>${estado(on?'CUMPLIDO':'INCUMPLIDO',on?'En línea':'Caído')} <strong>${n}</strong></span><button class="boton suave" data-sistema="${n}" data-valor="${!on}">${on?'Simular caída':'Restablecer'}</button></li>`).join('')}</ul>
      ${v.cola.length?`<h3>Operaciones pendientes</h3>${tabla([{t:'ID'},{t:'Operación'},{t:'Espera a'},{t:'Desde'}],v.cola.map(q=>[q.id,esc(q.accion.replaceAll('_',' ')),esc(q.sistemas.join(', ')),fecha(q.creado)]))}`:''}
      <button class="boton suave" data-repetir>Reenviar el último evento (prueba de duplicado)</button></section>`;
}

// ---------- A1 Comercial ----------
export function panelA1(v,ui){
  const c=casoActual(v,ui.caso),q=c?.cotizacion,sol=c?.solicitud?.respuestas||[];
  return `${q?sec(`${q.id} versión ${q.version}`,`${estado(q.estado)}
      ${tabla([{t:'Producto'},{t:'Cajas',n:1},{t:'Lista',n:1},{t:'Precio neto',n:1},{t:'Margen',n:1},{t:'Mínimo',n:1},{t:'Subtotal',n:1}],
        q.lineas.map(l=>[esc(corto(v,l.producto)),num(l.cajas),soles(l.precio),soles(l.neto),`${l.margen} %`,`${l.margenMin} %`,soles(l.subtotal)]))}
      <p class="totales">Subtotal ${soles(q.subtotal)} <span>IGV 18 % ${soles(q.igv)}</span> <strong>Total ${soles(q.total)}</strong></p>
      <p class="nota">Descuento ${q.descuento} %. Vigente hasta el ${fecha(q.vigencia)}.${q.aprobacion?` Autorizado por ${esc(q.aprobacion.por)}: ${esc(q.aprobacion.motivo)}.`:''} El margen y el costo son datos internos: el cliente no los ve.</p>
      ${!c.pedido&&c.estado==='ABIERTO'?`<div class="formas">
        <form data-forma="recotizar"><label>Nuevo descuento (%)<input name="descuento" type="number" step="0.5" min="0" value="${q.descuento}"></label><button class="boton suave">Recotizar</button></form>
        <form data-forma="cambiar_pago"><label>Forma de pago<select name="pago">${['CREDITO','CONTADO','ANTICIPO'].map(p=>`<option value="${p}" ${c.pago===p?'selected':''}>${{CREDITO:'Crédito',CONTADO:'Contado',ANTICIPO:'Anticipo 40 %'}[p]}</option>`).join('')}</select></label><button class="boton suave">Cambiar</button></form></div>`:''}`)
      :sec('Cotización','<p class="vacio">Sin cotizaciones. Escribe como cliente en el chat.</p>')}
    ${sec('Solicitud de pedido al ERP',`${c?.solicitud?.controles?`<ul class="controles">${c.solicitud.controles.map(k=>`<li class="${k.ok?'bien':'mal'}">${icono(k.ok?'listo':'rechaza')}${esc(k.nombre)}</li>`).join('')}</ul>`:''}
      ${tabla([{t:'Intento'},{t:'Respuesta'},{t:'Causa'},{t:'Responsable'},{t:'Plazo'}],sol.map(r=>[`${esc(r.objeto)} #${r.intento}`,estado(r.codigo==='ACEPTADA'?'CUMPLIDO':'PARCIAL',r.texto),esc(r.causa),esc(r.responsable||'—'),r.plazo?fecha(r.plazo):'—']),{vacio:'Todavía no se envió ninguna solicitud.'})}`,'Una solicitud con identificador estable y una de cinco respuestas, con causa, responsable y plazo.')}
    ${sec('Clientes en el CRM',tabla([{t:'Cliente'},{t:'Estado'},{t:'Ventana de entrega'},{t:'Línea',n:1},{t:'Decisores'}],
      v.clientes.map(x=>[`<strong>${esc(x.nombre)}</strong><br><small>${esc(x.id)}, ${esc(x.cuenta)}</small>`,estado(x.estado),`${x.ventana.desde}–${x.ventana.hasta}`,soles(x.linea),x.contactos.map(k=>`${esc(k.nombre)} <small>${esc(k.cargo)}</small>`).join('<br>')])))}
    ${c?.reclamos?.length?sec('Atenciones personales',tabla([{t:'ID'},{t:'Motivo'},{t:'Responsable'},{t:'Estado'},{t:'Respuesta'}],c.reclamos.map(r=>[r.id,esc(r.detalle),esc(r.responsable),estado(r.estado==='ATENDIDO'?'CUMPLIDO':'PENDIENTE',r.estado==='ATENDIDO'?'Atendido':'Abierto'),esc(r.respuesta||'—')])),'Reclamos, plazos especiales y anulaciones: los responde una persona, no el agente.'):''}`;
}

// ---------- A2 Planeamiento y producción ----------
const verif=l=>`<ul class="verificaciones">${l.map(x=>`<li class="${x.ok?'ok':'no'}">${icono(x.ok?'listo':'rechaza')}<span><strong>${esc(x.nombre)}.</strong> ${esc(x.detalle)}</span></li>`).join('')}</ul>`;
function capacidadOrden(v,p){
  const k=p.capacidad,libre=Math.max(0,k.libre),exceso=Math.max(0,-k.libre);
  return `<div class="orden"><h3>${esc(p.id)} <small>${esc(corto(v,p.producto))}, ${fecha(p.fecha)} ${dplus(v.d0,p.fecha)}</small> ${estado(p.estado)}</h3>
    ${barra([{t:'Pedidos anteriores',v:Math.min(k.comprometido,k.efectiva),c:'s2'},{t:'Pedidos de esta simulación',v:k.reservado,c:'s3'},{t:'Libre',v:libre,c:'s1'},{t:'Perdido por parada o materiales',v:k.nominal-k.efectiva,c:'rayado'}],{total:k.nominal,titulo:`Capacidad de ${p.id}`})}
    <p class="nota">${num(k.velocidad)} cajas/h × ${k.horas} h = ${num(k.nominal)}. Parada ${k.horasParada} h${k.limitante?` y falta de ${esc(k.limitante)}`:''}: capacidad efectiva <strong>${num(k.efectiva)}</strong>.${exceso?` <span class="mal-texto">Faltan ${num(exceso)} cajas para lo comprometido.</span>`:''}${p.producido!==undefined?` Producido: ${num(p.producido)} (lote ${esc(p.lote||'—')}).`:' Se produce sola el día programado.'}</p></div>`;
}
export function panelA2(v,ui){
  const c=casoActual(v,ui.caso);
  const fuente=p=>({STOCK:`lote ${p.ref}`,PRODUCCION:`producción ${p.ref}`,TRANSFERENCIA:'traslado de Arequipa'}[p.origen]);
  return `${c?.cobertura?.length?sec(`Cobertura de ${c.id} para el ${fecha(c.fechaSolicitada)}`,tabla([{t:'Producto'},{t:'Pedido',n:1},{t:'Físico',n:1},{t:'Reservado antes',n:1},{t:'En inspección',n:1},{t:'Sin vida útil',n:1},{t:'Disponible',n:1},{t:'Faltante',n:1}],
      c.cobertura.map(x=>[esc(corto(v,x.producto)),num(x.pedido),num(x.fisico),num(x.reservado),num(x.retenido),num(x.sinVida),`<strong>${num(x.disponible)}</strong>`,x.faltante?`<span class="mal-texto">${num(x.faltante)}</span>`:'0']),{}),'Foto tomada al cotizar: es la base de las alternativas.'):''}
    ${sec('Disponible para prometer hoy',v.disponibilidad.map(d=>`<div class="stock-fila"><h3>${esc(corto(v,d.producto))} <small>${num(d.fisico)} cajas físicas</small></h3>
      ${barra([{t:'Disponible',v:d.disponible,c:'s1'},{t:'Reservado',v:d.reservado,c:'s2'},{t:'En inspección o retenido',v:d.retenido,c:'s3'},{t:'Sin vida útil',v:d.sinVida,c:'s4'}],{total:d.fisico,titulo:`Stock de ${corto(v,d.producto)}`})}</div>`).join(''),'Físico − reservado − en inspección − sin vida útil. Solo Huachipa y la cámara fría; Arequipa requiere traslado.')}
    ${c?.opciones?.length?sec(`Alternativas para ${c.id}`,`<div class="alternativas">${c.opciones.map(o=>`<article class="${c.aceptacion?.opcion===o.id?'elegida':''}">
        <h3>${o.id}) ${esc(o.titulo)}</h3>${c.aceptacion?.opcion===o.id?estado('ACEPTADA','Elegida por el cliente'):estado(o.aprobada?'VIGENTE':'POR_APROBAR',o.aprobada?'Validada por Planeamiento':'Sin validar')}
        <ul>${o.entregas.map(e=>`<li><strong>${f(v,e.fecha)}</strong>: ${esc(lineas(v,e.lineas))}<br><small>${e.lineas.flatMap(l=>l.piezas.map(p=>`${p.cajas} de ${fuente(p)}`)).map(esc).join(', ')}</small></li>`).join('')}</ul>
        <p class="nota">${esc(o.sustento)}</p>${o.verificaciones?.length?`<details class="verif"><summary>Qué se verificó (${o.verificaciones.filter(x=>x.ok).length} de ${o.verificaciones.length})</summary>${verif(o.verificaciones)}</details>`:''}</article>`).join('')}</div>`,'Antes de ofrecerse, cada alternativa se verifica contra stock, capacidad, materiales y liberación de Calidad. Si no cumple, no se ofrece.'):''}
    ${c?.promesas?.length?sec('Promesas registradas',tabla([{t:'Versión'},{t:'Tipo'},{t:'Entregas'},{t:'Motivo'},{t:'Cumplimiento'}],c.promesas.map((p,i)=>{
        const m=i===0?c.cumplimiento?.original:i===c.promesas.length-1?c.cumplimiento?.vigente:null;
        return [`v${p.version}`,esc(p.tipo.toLowerCase()),p.partes.map(x=>`${num(x.cajas)} el ${fecha(x.fecha)}`).join('<br>'),esc(p.motivo),m?estado(m.estado):'—'];}))):''}
    ${c?.cambios?.length?sec('Cambios de fecha',tabla([{t:'Cambio'},{t:'Entrega'},{t:'De'},{t:'A'},{t:'Causa'},{t:'Estado'}],c.cambios.map(x=>[x.id,x.entrega,fecha(x.fechaActual),fecha(x.fechaNueva),esc(x.causa),estado(x.estado)])),'Planeamiento propone la fecha ya verificada; el cambio solo se aplica si el cliente lo acepta.'):''}
    ${c&&c.pedido&&c.estado==='ABIERTO'?sec('El cliente pide otra fecha',`<form data-forma="solicitar_cambio" class="en-linea"><label>Entrega<select name="entrega">${c.entregas.filter(e=>['PENDIENTE','PREPARADA','GUIA'].includes(e.estado)).map(e=>`<option value="${e.n}">${e.n}</option>`).join('')}</select></label><label>Nueva fecha<input type="date" name="fecha" required></label><button class="boton suave">Solicitar cambio</button></form>`):''}
    ${sec('Producción programada',v.plan.map(p=>`${capacidadOrden(v,p)}${p.estado==='PROGRAMADO'?`<details class="materiales"><summary>Materiales para ${num(p.capacidad.efectiva)} cajas</summary>${tabla([{t:'Material'},{t:'Requerido',n:1},{t:'En stock',n:1},{t:'Situación'}],p.materiales.map(m=>[esc(m.nombre),num(m.requerido),num(m.stock),m.falta?estado('INCUMPLIDO',`Faltan ${num(m.falta)}`):estado('CUMPLIDO','Alcanza')]))}</details>`:''}`).join(''),'Las órdenes dentro de 2 días son firmes y se producen solas al llegar su fecha, con lo máximo que permiten máquinas y materiales.')}`;
}

// ---------- A3 Abastecimiento ----------
export function panelAbastecimiento(v,ui){
  return `${sec('Materiales y compras',`${tabla([{t:'Material'},{t:'Stock',n:1},{t:'Necesidad',n:1},{t:'Por recibir',n:1},{t:'Proyectado',n:1},{t:'Reorden',n:1}],
      v.materiales.map(m=>[esc(m.nombre),num(m.stock),num(m.bruta),num(m.porRecibir),`<span class="${m.proyectado<m.reorden?'mal-texto':''}">${num(m.proyectado)}</span>`,num(m.reorden)]))}
      ${tabla([{t:'Orden'},{t:'Proveedor'},{t:'Ordenado',n:1},{t:'Aceptado',n:1},{t:'Importe',n:1},{t:'Llega'},{t:'Estado'}],
        v.compras.map(x=>[`<strong>${x.id}</strong>`,esc(x.proveedorNombre),num(x.cantidad),num(x.aceptada),soles(x.subtotal),f(v,x.eta),estado(x.estado,x.estado==='PARCIAL'?'Recepción parcial':undefined)]),{vacio:'Sin órdenes de compra: el stock proyectado alcanza.'})}
      <p class="nota">Si un material queda bajo su punto de reorden, la orden sale sola hasta ${soles(v.politicas.compraAutomaticaMax)}; por encima la autoriza Gerencia (control C6).</p>
      <form data-forma="proponer_compra" class="en-linea"><label>Material<select name="material">${v.materiales.map(m=>`<option value="${m.id}">${esc(m.nombre)}</option>`).join('')}</select></label><label>Cantidad<input type="number" name="cantidad" min="1" value="12000"></label><button class="boton suave">Forzar una compra</button></form>`)}`;
}

// ---------- PM Mantenimiento ----------
function tarjetaMaquina(v,m){
  const tono=m.indicadores.uso>=100?'mal':m.indicadores.uso>=90?'aviso':'info';
  return `<article class="maquina ${m.estado}"><header><div><h3>${esc(m.nombre)}</h3><small>${esc(m.id)}${m.linea?`, línea ${esc(m.linea)}`:', apoyo'}</small></div>${estado(m.estado)}</header>
    <p class="maq-detalle">${esc(m.detalle)}</p>
    <div class="maq-condicion">${medidor(m.condicion.valor,m.condicion.limite,{etiqueta:`${m.condicion.nombre} ${m.condicion.valor} de ${m.condicion.limite}`,tono})}<small>${esc(m.condicion.nombre)}: ${m.condicion.valor} de ${m.condicion.limite} ${esc(m.condicion.unidad)} (sensor sintético)</small></div>
    <dl class="maq-datos"><div><dt>Disponibilidad</dt><dd>${m.indicadores.disponibilidad} %</dd></div><div><dt>MTBF</dt><dd>${m.indicadores.mtbf} h</dd></div><div><dt>MTTR</dt><dd>${m.indicadores.mttr} h</dd></div><div><dt>Criticidad</dt><dd>${m.criticidad}</dd></div></dl>
    <p class="maq-plan"><strong>Preventivo</strong> cada ${m.intervaloDias} días, ${m.horasPrev} h. Último ${f(v,m.ultimoPreventivo)}, próximo ${f(v,m.proximoPreventivo)}.</p>
    ${m.reforzada?`<p class="maq-aviso">${icono('alerta')}El primer lote tras la intervención se inspecciona de forma reforzada.</p>`:''}
    ${(()=>{
      const o=m.abierta;if(!o)return '';
      const corr=o.tipo==='CORRECTIVA',ya=o.fecha<=v.hoy;
      return `<p class="maq-aviso ${corr?'mal':''}">${icono('alerta')}<span>${esc(o.id)}: ${esc(o.origen)}, ${o.horas} h ${corr&&!ya?'programada para el':'el'} ${fecha(o.fecha)}.${corr?(ya?'':' El técnico la cierra ese día; avanza el reloj para llegar.'):' Se ejecuta sola.'}</span></p>
      ${corr&&ya?`<button class="boton" data-cerrar-ot="${esc(o.id)}">El técnico cierra la orden</button>`:''}`;
    })()}
    ${m.impacto?.length?`<details class="verif"><summary>Efecto en lo prometido (${m.impacto.length} ${m.impacto.length>1?'órdenes':'orden'})</summary>${tabla([{t:'Orden'},{t:'Fecha'},{t:'Parada',n:1},{t:'Efectiva',n:1},{t:'Comprometido',n:1},{t:'Libre',n:1}],m.impacto.map(x=>[esc(x.orden),fecha(x.fecha),`${x.horasParada} h`,num(x.efectiva),num(x.comprometido),`<span class="${x.libre<0?'mal-texto':''}">${num(x.libre)}</span>`]))}</details>`:''}
    <button class="boton suave chico" data-falla="${esc(m.id)}" ${m.abierta?.tipo==='CORRECTIVA'?'disabled':''}>Avisar una falla</button></article>`;
}
function calendario(v){
  const k=v.calendario;
  return `<div class="desliza"><table class="calendario"><thead><tr><th>Línea</th>${k.dias.map(d=>`<th class="${d===v.hoy?'hoy':''}">${fecha(d).replace(/^\w+ /,'')}<small>${dplus(v.d0,d)}</small></th>`).join('')}</tr></thead>
    <tbody>${k.filas.map(fl=>`<tr><th scope="row">${esc(fl.nombre)}</th>${fl.celdas.map(c=>`<td class="${c.fecha===v.hoy?'hoy':''}">${c.orden?`<span class="cal-orden ${c.orden.estado==='TERMINADO'?'hecho':''}" title="${esc(c.orden.id)}: ${num(c.orden.efectiva)} cajas">${esc(corto(v,c.orden.producto))} ${num(c.orden.efectiva)}</span>`:''}${c.ots.map(o=>`<span class="cal-ot ${o.tipo==='CORRECTIVA'?'corr':'prev'}" title="${esc(o.id)} ${esc(o.activo)}, ${o.horas} h, ${esc(o.estado.toLowerCase())}">${o.tipo==='CORRECTIVA'?'Corr.':'Prev.'} ${o.horas} h</span>`).join('')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    <ul class="leyenda"><li><i class="cal-orden"></i>Orden de producción</li><li><i class="cal-ot prev"></i>Preventivo</li><li><i class="cal-ot corr"></i>Correctivo</li></ul>`;
}
export function panelPM(v){
  const c={op:v.maquinas.filter(m=>m.estado==='OPERANDO').length,disp:v.maquinas.filter(m=>m.estado==='DISPONIBLE').length,prev:v.maquinas.filter(m=>m.estado==='EN_PREVENTIVO').length,corr:v.maquinas.filter(m=>m.estado==='EN_CORRECTIVO').length};
  return `${sec('Todas las máquinas',`${cifras([['Operando',c.op,'con orden hoy','bien'],['Disponibles',c.disp,'sin orden hoy'],['En preventivo',c.prev,'programado'],['En correctivo',c.corr,'falla avisada',c.corr?'mal':'']])}
      <div class="maquinas">${v.maquinas.map(m=>tarjetaMaquina(v,m)).join('')}</div>`,'Cada máquina tiene su plan preventivo y su sensor. Una falla no se puede prevenir: se avisa y el agente abre la orden correctiva.')}
    ${sec('Calendario de la planta, 14 días',calendario(v),'Planeamiento ya descuenta de la capacidad cada hora de parada que ves aquí.')}
    ${sec('Órdenes de trabajo',tabla([{t:'Orden'},{t:'Máquina'},{t:'Tipo'},{t:'Fecha'},{t:'Horas',n:1},{t:'Origen'},{t:'Estado'}],[...v.ordenesTrabajo].reverse().map(o=>[o.id,esc(v.activos.find(a=>a.id===o.activo)?.nombre),estado(o.tipo),fecha(o.fecha),o.horas,esc(o.origen||''),estado(o.estado)])))}
    ${sec('Avisar una falla',`<form data-forma="registrar_falla" class="en-linea" id="forma-falla"><label>Máquina<select name="activo">${v.maquinas.filter(m=>m.abierta?.tipo!=='CORRECTIVA').map(m=>`<option value="${m.id}">${esc(m.nombre)}</option>`).join('')}</select></label>
      <label>Día<input type="date" name="fecha" value="${v.plan.find(p=>p.estado==='PROGRAMADO'&&p.linea==='L-UHT')?.fecha||v.hoy}" min="${v.hoy}"></label>
      <label>Horas<input type="number" name="horas" value="3" min="0.5" step="0.5"></label><label>Motivo<input name="motivo" value="Falla de sellado"></label><button class="boton">Avisar falla</button></form>`,'El agente abre la orden correctiva, descuenta la parada y Planeamiento revisa lo prometido. La máquina vuelve a servicio cuando el técnico cierra la orden.')}`;
}

// ---------- QM Calidad ----------
const ORDEN_LOTE={EN_INSPECCION:0,RETENIDO:1,LIBERADO:2,RECHAZADO:3};
export function panelQM(v,ui){
  const g=ui.genealogia;
  const por=e=>suma(v.lotes.filter(l=>l.estado===e),l=>l.cajas);
  const lotes=[...v.lotes].filter(l=>l.cajas>0||l.estado==='RECHAZADO').sort((a,b)=>ORDEN_LOTE[a.estado]-ORDEN_LOTE[b.estado]||a.vence.localeCompare(b.vence));
  return `${sec('Lotes por estado',`${cifras([['En inspección',num(por('EN_INSPECCION')),'cajas esperando resultados'],['Liberado',num(por('LIBERADO')),'cajas vendibles','bien'],['Retenido',num(por('RETENIDO')),'bloqueado',por('RETENIDO')?'mal':''],['Rechazado',num(por('RECHAZADO')),'cajas fuera',por('RECHAZADO')?'mal':'']])}
      ${barra([{t:'En inspección',v:por('EN_INSPECCION'),c:'s3'},{t:'Retenido',v:por('RETENIDO'),c:'s2'},{t:'Liberado',v:por('LIBERADO'),c:'s1'},{t:'Rechazado',v:por('RECHAZADO'),c:'s4'}],{titulo:'Cajas por estado de calidad'})}`)}
    ${sec('Control C3: lotes que esperan al Jefe de Calidad',listaControles(v,{agente:'QM',vacio:'Ningún lote espera decisión. Los resultados llegan según el plazo de cada producto.'}),'Un lote nuevo entra en inspección solo; cuando están los resultados del laboratorio, Calidad decide. Sin resultados no se libera.')}
    ${sec('Todos los lotes',tabla([{t:'Lote'},{t:'Producto'},{t:'Cajas',n:1},{t:'Estado'},{t:'Ubicación'},{t:'Resultados'},{t:'Vence'},{t:''}],
      lotes.map(l=>[`<strong class="etiqueta-lote">${esc(l.id)}</strong>${l.reforzada?`<br><span class="estado aviso">${icono('alerta')}Inspección reforzada</span>`:''}`,esc(corto(v,l.producto)),num(l.cajas),estado(l.estado),`<code>${esc(l.ubicacion||'—')}</code>`,
        esc(l.espera||(l.estado==='LIBERADO'?'Conformes':'—')),f(v,l.vence),
        `<button class="enlace" data-rastrear="${esc(l.id)}">Rastrear</button>${['LIBERADO','EN_INSPECCION'].includes(l.estado)?` <button class="enlace" data-lote="${esc(l.id)}">Retener o rechazar</button>`:l.estado==='RETENIDO'?` <button class="enlace" data-lote="${esc(l.id)}">Reevaluar</button>`:''}`])) +
      `<details class="verif"><summary>Historial de estados de cada lote</summary>${tabla([{t:'Lote'},{t:'Recorrido'}],lotes.map(l=>[esc(l.id),(l.historial||[]).map(h=>`${fecha(h.fecha)}: ${estado(h.estado)} <small>${esc(h.detalle)}</small>`).join('<br>')||'—']))}</details>`,'Cada cambio de estado mueve el lote de zona en el almacén y queda en su historial.')}
    ${g?`<section class="rastreo"><h2>Genealogía de ${esc(g.lote)}</h2>
      <div class="rastreo-cols"><div><h3>Hacia atrás</h3><dl><dt>Orden</dt><dd>${esc(g.origen.orden)}</dd><dt>Equipo</dt><dd>${esc(v.activos.find(a=>a.id===g.origen.equipo)?.nombre||'—')}</dd><dt>Paradas ese día</dt><dd>${esc(g.origen.paradas.join(', ')||'Ninguna registrada')}</dd>
        <dt>Insumos</dt><dd>${g.origen.insumos.map(i=>`${esc(v.materiales.find(m=>m.id===i.material)?.nombre||i.material)}: ${num(i.cantidad)}`).join('<br>')||'No registrados (producción anterior)'}</dd></dl></div>
      <div><h3>Hacia adelante</h3>${tabla([{t:'Caso'},{t:'Entrega'},{t:'Cajas',n:1},{t:'Guía'},{t:'Factura'}],g.entregas.map(e=>[e.caso,e.entrega,num(e.cajas),e.guia||'—',e.factura||'—']),{vacio:'Todavía no salió de almacén.'})}
        ${g.reservas.length?`<p class="nota">Reservado: ${g.reservas.map(r=>`${num(r.cajas)} para ${r.caso==='PEDIDOS-PREVIOS'||r.caso==='PEDIDO-PREVIO'?'pedidos anteriores':esc(r.caso)}`).join(', ')}.</p>`:''}</div></div></section>`:''}`;
}

// ---------- A4 Almacén ----------
export function panelA4(v){
  const reservado=id=>suma(v.reservas.filter(r=>r.lote===id),r=>r.cajas);
  const preparaciones=v.casos.flatMap(c=>c.entregas.filter(e=>e.preparacion).map(e=>({c,e})));
  const porAlmacen=v.almacenes.map(a=>({a,lotes:v.lotes.filter(l=>l.almacen===a.id&&l.cajas>0)})).filter(x=>x.lotes.length);
  return `${sec('Dónde está cada lote',porAlmacen.map(({a,lotes})=>`<div class="almacen"><h3>${esc(a.nombre)} <small>${num(suma(lotes,l=>l.cajas))} cajas</small></h3>${tabla([{t:'Ubicación'},{t:'Lote'},{t:'Producto'},{t:'Físico',n:1},{t:'Reservado',n:1},{t:'Libre',n:1},{t:'Calidad'},{t:'Vence'}],
      lotes.sort((x,y)=>(x.ubicacion||'').localeCompare(y.ubicacion||'')||x.vence.localeCompare(y.vence)).map(l=>[`<code>${esc(l.ubicacion||'—')}</code>`,`<strong class="etiqueta-lote">${esc(l.id)}</strong>`,esc(corto(v,l.producto)),num(l.cajas),num(reservado(l.id)),num(l.estado==='LIBERADO'?Math.max(0,l.cajas-reservado(l.id)):0),estado(l.estado),f(v,l.vence)]))}</div>`).join(''),
      'Q-INSP es inspección, Q-RET retención y Q-RECH rechazo. Cuando Calidad decide, el WMS mueve el lote solo. Vence primero, sale primero.')}
    ${sec('Control C5: ajustes que esperan al Jefe de Almacén',listaControles(v,{agente:'A4',vacio:'Sin ajustes pendientes. Una diferencia de hasta 2 cajas se ajusta sola y queda registrada.'}))}
    ${sec('Preparación de entregas',tabla([{t:'Preparación'},{t:'Caso'},{t:'Entrega'},{t:'Qué se saca y de dónde'},{t:'Estado'}],preparaciones.map(({c,e})=>[e.preparacion.id,c.id,e.n,e.preparacion.lineas.map(l=>`${num(l.cajas)} de ${esc(corto(v,l.producto))}: ${esc(l.lote)} en <code>${esc(l.ubicacion||l.almacen)}</code>`).join('<br>'),estado(e.estado)]),{vacio:'Aún no se prepara ninguna entrega. Se prepara sola desde un día antes.'}),'Picking y packing los genera el agente cuando el lote está liberado, reservado, vigente y con el pago requerido.')}
    ${sec('Conteo cíclico',`<form data-forma="conteo" class="en-linea"><label>Lote<select name="lote">${v.lotes.filter(l=>l.cajas>0).map(l=>`<option>${esc(l.id)}</option>`).join('')}</select></label><label>Cantidad contada<input type="number" name="contado" min="0" required></label><button class="boton suave">Registrar conteo</button></form>`,'Dentro de 2 cajas de diferencia el ajuste es automático; de más, se abre el control C5.')}`;
}

// ---------- A5 Transporte ----------
function gps(est){return est.punto?`${est.punto[0].toFixed(4)}, ${est.punto[1].toFixed(4)}`:'—';}
function tarjetaViaje(v,x){
  const clave=`${x.caso}:${x.n}`,est=estadoViaje(x.viaje,Date.now()+(v.offset||0));
  return `<article class="viaje"><header><div><h3>${esc(x.vehiculo.placa)} <small>${esc(x.vehiculo.nombre)}, ${esc(x.vehiculo.conductor)}</small></h3><p class="viaje-cliente">${esc(x.cliente)}</p></div>${estado('EN_RUTA')}</header>
    ${barraAvance(clave,{progreso:x.rastreo.progreso})}
    <p class="viaje-tiempos"><strong data-prog="${esc(clave)}">${Math.floor(x.rastreo.progreso)} %</strong> <span data-resta="${esc(clave)}">${Math.ceil(x.rastreo.restanteMin)} min por recorrer</span></p>
    <dl class="viaje-datos"><div><dt>Salió</dt><dd>${esc(x.ruta.salida)}</dd></div><div><dt>Hora en ruta</dt><dd data-hora="${esc(clave)}">${est.hora}</dd></div><div><dt>Llega</dt><dd data-eta="${esc(clave)}">${est.eta}</dd></div><div><dt>Ventana</dt><dd>${x.ventana.desde}–${x.ventana.hasta}</dd></div></dl>
    <dl class="viaje-datos sensores"><div><dt>GPS</dt><dd data-gps="${esc(clave)}">${gps(est)}</dd></div><div><dt>Velocidad</dt><dd><span data-vel="${esc(clave)}">${x.sensores.velocidad}</span> km/h</dd></div><div><dt>Temperatura</dt><dd><span data-temp="${esc(clave)}">${x.sensores.temperatura}</span> °C</dd></div><div><dt>Ruta</dt><dd>${esc(x.rastreo.nombreRuta)}</dd></div></dl>
    <p class="nota">${x.carga.cajas} cajas, ${num(x.carga.kg)} kg (${x.carga.uso.peso} % del peso). Lotes: ${x.lineas.map(l=>`${esc(l.lote)} (${l.cajas})`).join(', ')}. Guía ${esc(x.guia)}.</p>
    ${x.viaje.incidentes.length?`<ul class="incidentes">${x.viaje.incidentes.map(i=>`<li>${icono('alerta')}${esc(i.hora)}: ${i.tipo==='BLOQUEO'?'vía bloqueada':'tráfico'} en ${esc(i.desde)}; sigue por ${esc(i.hacia)}, llega ${esc(i.etaNueva)}.</li>`).join('')}</ul>`:''}
    <div class="acciones"><button class="boton suave chico" data-incidente="${esc(x.caso)}:${x.n}:TRAFICO">Simular tráfico</button><button class="boton suave chico" data-incidente="${esc(x.caso)}:${x.n}:BLOQUEO">Simular vía bloqueada</button></div></article>`;
}
export function panelA5(v){
  const viajes=v.viajes.map(x=>({clave:`${x.caso}:${x.n}`,placa:x.vehiculo.placa,cliente:x.cliente,clienteId:x.clienteId,rutaId:x.rutaId,viaje:x.viaje}));
  const rutas=v.clientes.filter(c=>v.mapa.rutas[c.id]?.length);
  return `${sec('Camiones en ruta, en vivo',`<div class="mapa-y-viajes"><div>${mapaSVG(v,{viajes,ahoraSrv:Date.now()+(v.offset||0)})}
      <ul class="leyenda"><li><i class="l-ruta en-uso"></i>Ruta que sigue el camión</li><li><i class="l-ruta"></i>Otras opciones del cliente</li><li><i class="l-camion"></i>Camión (GPS)</li></ul></div>
      <div class="viajes">${v.viajes.length?v.viajes.map(x=>tarjetaViaje(v,x)).join(''):'<p class="vacio">Ningún camión en ruta ahora. Salen solos el día comprometido, con su guía emitida.</p>'}</div></div>`,'La posición, la hora de llegada y la temperatura se recalculan en vivo. Al llegar al destino el TMS registra la entrega, la firma del acta y dispara la factura.')}
    ${sec('Flota',`<div class="flota">${v.flota.map(k=>`<article class="vehiculo ${k.estado}"><header><div><h3>${esc(k.placa)}</h3><small>${esc(k.nombre)}, ${esc(k.conductor)}</small></div>${estado(k.estado)}</header>
      <p class="nota">Capacidad ${num(k.kg)} kg, ${k.m3} m³${k.frio?', con frío':''}.</p>
      ${k.entrega?`<div class="vehiculo-carga"><p><strong>${esc(k.entrega.cliente)}</strong><br><small>${esc(k.entrega.destino)}</small></p>
        ${medidor(k.entrega.carga.kg,k.kg,{etiqueta:`Peso ${k.entrega.carga.uso.peso} %`})}<small>${k.entrega.carga.cajas} cajas, ${num(k.entrega.carga.kg)} kg (${k.entrega.carga.uso.peso} % del peso, ${k.entrega.carga.uso.volumen} % del volumen)</small>
        <small>Guía ${esc(k.entrega.guia||'—')}, ruta ${esc(k.entrega.ruta)}, sale ${esc(k.entrega.salida)}, llega ${esc(k.entrega.llegada)}</small>
        <small>${k.entrega.lineas.map(l=>`${esc(l.lote)}: ${l.cajas}`).join(', ')}</small></div>`:'<p class="vacio">Sin carga asignada.</p>'}</article>`).join('')}</div>`,'Se elige el vehículo por peso, volumen y frío. Un camión no recibe dos entregas el mismo día.')}
    ${sec('Cargas y entregas',tabla([{t:'Entrega'},{t:'Cliente'},{t:'Carga'},{t:'Vehículo'},{t:'Salida'},{t:'Llegada'},{t:'Estado'},{t:'Comprobantes'}],
      v.envios.map(x=>[`${esc(x.caso)} E${x.n}<br><small>${f(v,x.fecha)}</small>`,esc(x.cliente),`${num(x.carga.cajas)} cajas<br><small>${num(x.carga.kg)} kg, ${x.carga.m3} m³${x.carga.frio?', con frío':''}</small>`,x.placa?esc(x.placa):'—',x.salida||'—',
        x.llegadaReal?`<strong>${x.llegadaReal}</strong>${x.tarde?' <span class="mal-texto">con atraso</span>':''}<br><small>estimada ${esc(x.llegadaEstimada||'—')}</small>`:esc(x.llegadaEstimada||'—'),estado(x.estado),
        x.documentos.map(d=>`${esc(d.tipo)}: ${d.id?`<strong>${esc(d.id)}</strong>`:'<small>pendiente</small>'}${d.id?`<br><small>${esc(d.detalle)}</small>`:''}`).join('<br>')]),{vacio:'Sin entregas programadas.'}),'Al final: hora real de entrega, quién recibió, acta firmada y factura.')}
    ${sec('Rutas por cliente',rutas.map(c=>`<h3>${esc(c.nombre)} <small>ventana ${c.ventana.desde}–${c.ventana.hasta}</small></h3>${tabla([{t:'Ruta'},{t:'Distancia',n:1},{t:'Tiempo',n:1},{t:'Tráfico'},{t:'Rol'}],
      v.mapa.rutas[c.id].map(r=>[esc(r.nombre),`${r.km} km`,`${r.viajeMin} min`,esc(r.trafico),r.principal?estado('VIGENTE','Establecida'):'Alternativa']))}`).join(''),'Cada cliente tiene su ruta establecida. Si con ella no llega en su ventana, el agente toma la alternativa que sí llega.')}
    ${sec('Incidentes en ruta',`<p class="nota">Desde cada camión en vivo puedes simular tráfico o una vía bloqueada. El agente recalcula desde donde está el camión, avisa al agente comercial y, si ya no llega en la ventana, pide pactar otra hora con el cliente.</p>`)}
    <p class="nota"><a href="#/laboratorio">Probar rutas, ventanas y retrasos en el laboratorio</a></p>`;
}

// ---------- Contabilidad (estados derivados del libro) ----------
const ND='<span class="nd" title="Sin partidas registradas: no se inventa">ND</span>';
const val=x=>x===null||x===undefined?ND:soles(x);
function panelContable(c){
  const r=c.resultados,s=c.situacion,fl=c.flujo,p=c.proyeccion;
  const cuadra=Object.values(c.cuadra).every(Boolean);
  return `<p class="nota">${cuadra?estado('VIGENTE','Libro y balance cuadran'):estado('BLOQUEADA','Descuadre detectado')} ${c.totalAsientos} asientos. Cada asiento exige debe = haber.</p>
  <div class="dos"><div><h3>Estado de resultados</h3>${tabla([{t:'Concepto'},{t:'Importe',n:1}],[
      ['Ventas netas',val(r.ventas)],['Costo de ventas',val(r.costoVentas)],['<strong>Utilidad bruta</strong>',`<strong>${val(r.utilidadBruta)}</strong>`],
      ['Margen bruto',r.margenBruto===null?ND:`${r.margenBruto} %`],['Gastos operativos',ND],['<strong>Resultado del periodo</strong>',`<strong>${val(r.resultado)}</strong>`]])}</div>
    <div><h3>Flujo de efectivo (histórico)</h3>${tabla([{t:'Concepto'},{t:'Importe',n:1}],[
      ['Caja inicial',soles(fl.inicial)],['Cobros',soles(fl.cobros)],['Pagos',soles(fl.pagos)],['Inversión / financiación',soles(0)],['<strong>Caja final</strong>',`<strong>${soles(fl.final)}</strong>`]])}</div></div>
  <div class="dos"><div><h3>Situación financiera</h3>${tabla([{t:'Cuenta'},{t:'Importe',n:1}],[
      ...s.activos.map(a=>[`Activo ${a.cuenta}`,soles(a.v)]),['Crédito fiscal IGV',soles(s.creditoFiscal)],['<strong>Total activo</strong>',`<strong>${soles(s.totalActivo)}</strong>`],
      ...s.pasivos.map(a=>[`Pasivo ${a.cuenta}`,soles(a.v)]),['Patrimonio',soles(s.patrimonio)],['<strong>Pasivo + patrimonio</strong>',`<strong>${soles(s.totalPasivoPatrimonio)}</strong>`]])}</div>
    <div><h3>Cambios en el patrimonio</h3>${tabla([{t:'Concepto'},{t:'Importe',n:1}],[['Patrimonio inicial',soles(c.patrimonio.inicial)],['Resultado',soles(c.patrimonio.resultado)],['Aportes / dividendos',soles(0)],['<strong>Patrimonio final</strong>',`<strong>${soles(c.patrimonio.final)}</strong>`]])}</div></div>
  <h3>Flujo de caja proyectado <small>(proyección, no hecho)</small></h3>${tabla([{t:'Semana'},{t:'Inicial',n:1},{t:'Cobros',n:1},{t:'Pagos',n:1},{t:'Final',n:1}],
    p.semanas.map(w=>[`${fecha(w.desde)} – ${fecha(w.hasta)}`,soles(w.inicial),soles(w.cobros),soles(w.pagos),w.deficit?`${soles(w.final)} ${estado('BLOQUEADA','Déficit')}`:soles(w.final)]))}
  ${p.riesgo.map(x=>`<p class="nota">⚠ ${esc(x)}</p>`).join('')}
  ${c.presupuesto?`<h3>Presupuesto ${esc(c.presupuesto.periodo)}</h3>${tabla([{t:'Centro'},{t:'Autorizado',n:1},{t:'Ejecutado',n:1},{t:'Comprometido',n:1},{t:'Disponible',n:1},{t:'Uso'}],
    c.presupuesto.centros.map(x=>[esc(x.nombre),soles(x.autorizado),val(x.ejecutado),soles(x.comprometido),val(x.disponible),x.uso===null?ND:`${x.uso} %${x.alerta?' '+estado(x.alerta==='CRITICA'?'BLOQUEADA':'PENDIENTE',x.alerta==='CRITICA'?'90 %':'80 %'):''}`]))}`:''}
  <details class="asiento"><summary>Libro diario (últimos ${c.asientos.length})</summary>${tabla([{t:'Asiento'},{t:'Fecha'},{t:'Origen'},{t:'Debe',n:1},{t:'Haber',n:1}],
    c.asientos.flatMap(a=>a.lineas.map((l,i)=>[i?'':`${esc(a.id)} <small>${esc(a.ref)}</small>`,i?'':fecha(a.fecha),i?'':esc(a.fuente),l.debe?`${l.cuenta} ${soles(l.debe)}`:'',l.haber?`${l.cuenta} ${soles(l.haber)}`:''])))}</details>`;
}

// ---------- A6 Finanzas operativas ----------
export function panelA6(v){
  const concilia=v.conciliaciones.at(-1);
  return `${sec('Controles de finanzas',listaControles(v,{agente:'A6',vacio:'Nada pendiente. Crédito dentro de la línea, facturas que coinciden y pagos dentro del límite se resuelven solos.'}),'C2 crédito excedido, C4 pago o abono fuera de regla y C6 pago sobre el límite delegado.')}
    ${sec('Exposición de crédito',v.clientes.filter(c=>c.linea>0).map(c=>{const x=c.exposicion;return `<div class="credito"><h3>${esc(c.nombre)} <small>línea ${soles(x.linea)}, ${x.plazo} días</small></h3>
      ${barra([{t:'Deuda abierta',v:x.deuda,c:'s2'},{t:'Pedidos sin facturar',v:x.comprometido,c:'s3'},{t:'Disponible',v:Math.max(0,x.disponible),c:'s1'}],{total:Math.max(x.linea,x.deuda+x.comprometido),unidad:'soles',titulo:`Crédito de ${c.nombre}`})}${x.disponible<0?`<p class="nota">La exposición supera la línea en ${soles(-x.disponible)}. Lo cubre el anticipo pendiente o la excepción aprobada por Créditos.</p>`:''}</div>`;}).join(''))}
    ${sec('Cuentas por cobrar',`${tabla([{t:'Documento'},{t:'Caso'},{t:'Emitida'},{t:'Vence'},{t:'Total',n:1},{t:'Cobrado',n:1},{t:'Saldo',n:1},{t:'Estado'}],
      v.cxc.map(x=>[`${esc(x.id)}${x.anticipo?' <small>anticipo</small>':''}`,x.caso||'Saldo anterior',fecha(x.emitida),f(v,x.vence),soles(x.total),soles(x.cobrado),soles(x.saldo),estado(x.estado)]))}
      ${v.cxc.filter(x=>x.asiento).map(x=>`<details class="asiento"><summary>Efecto contable de ${esc(x.id)}</summary>${tabla([{t:'Cuenta'},{t:'Importe',n:1}],x.asiento.map(([k,m])=>[esc(k),soles(m)]))}</details>`).join('')}`,'La factura sale sola cuando llega la prueba de entrega firmada, por lo que se recibió.')}
    ${sec('Cuentas por pagar',tabla([{t:'Factura'},{t:'Proveedor'},{t:'Total',n:1},{t:'Vence'},{t:'Estado'},{t:'Pago'}],v.compras.filter(c=>c.factura).map(c=>[esc(c.factura.id),esc(c.proveedorNombre),soles(c.factura.total),c.factura.vence?f(v,c.factura.vence):'—',estado(c.factura.estado),c.pago?`${esc(c.pago.ref)} ${fecha(c.pago.fecha)}`:'—']),{vacio:'Sin facturas de proveedor.'})+
      (()=>{const l=v.compras.filter(c=>c.aceptada>0&&(!c.factura||c.factura.estado==='BLOQUEADA'));return l.length?`<form data-forma="factura_proveedor" class="en-linea"><label>Orden recibida<select name="compra">${l.map(c=>`<option value="${esc(c.id)}">${esc(c.id)}, recibido ${num(c.aceptada)} de ${num(c.cantidad)}</option>`).join('')}</select></label><label>Cantidad facturada<input type="number" name="cantidad" min="1" value="${l[0].cantidad}"></label><button class="boton suave">Simular factura del proveedor</button></form>`:'';})(),`Cotejo a tres vías (orden, recepción, factura). Si coincide, se paga sola al vencimiento hasta ${soles(v.politicas.pagoAutomaticoMax)}.`)}
    ${sec('Contabilidad y estados financieros',panelContable(v.contable),'El libro mayor se arma solo con lo que ocurre en el ERP: cada factura, recepción, pago y cobro genera su asiento y todos cuadran. Un cobro mueve la caja, no la utilidad.')}
    ${sec('Banco y conciliación',`<div class="dos"><div><h3>Registrado en el ERP</h3>${tabla([{t:'Referencia'},{t:'Fecha'},{t:'Importe',n:1}],v.movimientos.map(m=>[`${esc(m.ref)} <small>${esc(m.tipo.toLowerCase())}</small>`,fecha(m.fecha),soles(m.importe)]),{vacio:'Sin movimientos.'})}</div>
      <div><h3>Extracto del banco</h3>${tabla([{t:'Referencia'},{t:'Fecha'},{t:'Importe',n:1}],v.banco.map(m=>[`${esc(m.ref)} <small>${esc(m.tipo.toLowerCase())}${m.sinIdentificar?', sin identificar':''}</small>`,fecha(m.fecha),soles(m.importe)]),{vacio:'Sin movimientos.'})}</div></div>
      ${concilia?`<h3>Última conciliación (${fecha(concilia.fecha)})</h3>${tabla([{t:'Referencia'},{t:'Resultado'},{t:'Por qué'}],concilia.filas.map(r=>[esc(r.ref),estado(r.estado),esc(r.causa)]))}<p class="totales">Neto ERP ${soles(concilia.saldoErp)} <span>Neto banco ${soles(concilia.saldoBanco)}</span> <strong>Sin explicar ${soles(concilia.control)}</strong></p>`:''}
      <form data-forma="abono_sin_identificar" class="en-linea"><label>Depósito sin identificar (S/)<input type="number" name="monto" step="0.01" value="500"></label><button class="boton suave">Simular depósito</button></form>`,'La conciliación corre sola con cada movimiento. Un depósito que no se identifica va al control C4.')}`;
}

export const PANELES={A0:panelA0,A1:panelA1,A2:panelA2,A3:panelAbastecimiento,PM:panelPM,QM:panelQM,A4:panelA4,A5:panelA5,A6:panelA6};
