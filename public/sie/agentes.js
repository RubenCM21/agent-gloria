// Un panel por agente: la información con la que trabaja, lo que hace solo y lo que espera de una persona.
import {esc,soles,num,fecha,dplus,suma,icono,estado,tabla,barra,medidor,hora,sucesos} from './ui.js';
import {corto,lineas,rol,f,chipAgente,nombreAgente,casoActual,relevantes,entradas,reglas,permisos,listaControles,unControl,barraAvance,listaExternos} from './comun.js';
import {estadoViaje} from './mapa.js';
import {tabDocumentos,tabHistorial} from './documentos.js';

const sec=(titulo,cuerpo)=>`<section><h2>${esc(titulo)}</h2>${cuerpo}</section>`;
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
    <details><summary>${esc(m.titulo)}</summary><p>${esc(m.detalle||'')}</p></details></li>`).join('')}</ol>`;
}
export function panelA0(v,ui){
  const o=v.orquestador,c=casoActual(v,ui.caso);
  return `<section><h2>Un pedido de punta a punta</h2>
      ${v.casos.length>1?`<label class="selector">Caso <select data-caso>${v.casos.map(x=>`<option value="${x.id}" ${x.id===c.id?'selected':''}>${x.id} ${x.estado.toLowerCase()}</option>`).join('')}</select></label>`:''}
      ${recorrido(v,c)}</section>
    <section><h2>Traspasos entre agentes, en vivo</h2>${mensajes(v,c)}</section>
    <section><h2>Quién espera a quién</h2>${tabla([{t:'Caso'},{t:'Paso'},{t:'Agente'},{t:'Espera a'},{t:'Qué falta'}],
      o.esperas.map(e=>[esc(e.caso||'General'),esc(e.etapa),chipAgente(v,e.agente),esc(e.quien),esc(e.que)]),{vacio:'No hay nada en espera: todo avanza.'})}</section>
    <section><h2>Controles en cola</h2>${listaControles(v,{vacio:'Ningún control pendiente.'})}</section>
    <section><h2>Datos que esperan del exterior</h2>${listaExternos(v,{vacio:'Nada se espera de afuera.'})}</section>
    <section><h2>Sistemas conectados</h2>
      <ul class="sistemas">${Object.entries(v.sistemas).map(([n,on])=>`<li><span>${estado(on?'CUMPLIDO':'INCUMPLIDO',on?'En línea':'Caído')} <strong>${n}</strong></span><button class="boton suave" data-sistema="${n}" data-valor="${!on}">${on?'Simular caída':'Restablecer'}</button></li>`).join('')}</ul>
      ${v.cola.length?`<h3>Operaciones pendientes</h3>${tabla([{t:'ID'},{t:'Operación'},{t:'Espera a'},{t:'Desde'}],v.cola.map(q=>[q.id,esc(q.accion.replaceAll('_',' ')),esc(q.sistemas.join(', ')),fecha(q.creado)]))}`:''}</section>`;
}

// ---------- A1 Comercial ----------
export function panelA1(v,ui){
  const c=casoActual(v,ui.caso),q=c?.cotizacion,sol=c?.solicitud?.respuestas||[];
  const nom=id=>v.clientes.find(x=>x.id===id)?.nombre||id;
  const ventanaDe=(k,e)=>e.ventana||k.ventana||v.clientes.find(x=>x.id===k.cliente)?.ventana;
  const reg=[...v.casos].filter(k=>!k.simulado).reverse();
  return `${q?sec(`${q.id} versión ${q.version}`,`${estado(q.estado)}
      ${tabla([{t:'Producto'},{t:'Cajas',n:1},{t:'Precio neto',n:1},{t:'Subtotal',n:1}],
        q.lineas.map(l=>[esc(corto(v,l.producto)),num(l.cajas),soles(l.neto),soles(l.subtotal)]))}
      <p class="totales">Subtotal ${soles(q.subtotal)} <span>IGV 18 % ${soles(q.igv)}</span> <strong>Total ${soles(q.total)}</strong></p>
      <p class="nota">Descuento ${q.descuento} %${q.contraoferta?` (el cliente pidió ${q.solicitado} %)`:''}. Vigente hasta el ${fecha(q.vigencia)}.${q.aprobacion?` ${q.aprobacion.automatica?'Lo aplicó el ejecutivo':`Contraoferta de Jefatura Comercial${q.aprobacion.motivo?`: ${esc(q.aprobacion.motivo)}`:''}`}.`:q.estado==='EN_APROBACION'?' Espera la contraoferta de Jefatura Comercial.':''}</p>
      ${!c.pedido&&c.estado==='ABIERTO'&&q.estado!=='EN_APROBACION'?`<div class="formas"><form data-forma="recotizar"><label>Descuento (%)<input name="descuento" type="number" inputmode="decimal" step="0.01" min="0" max="${q.evaluacion?.maximoPermitido??10}" value="${q.descuento}"></label><button class="boton suave">Aplicar</button></form></div>`:''}`)
      :sec('Cotización','<p class="vacio">Sin cotizaciones. Escribe como cliente en el chat.</p>')}
    ${sec('Registro de pedidos',tabla([{t:'Caso'},{t:'Cliente'},{t:'Documento'},{t:'Estado'},{t:'Total',n:1},{t:'Desc.',n:1},{t:'Pago'},{t:'Entregas y horario'}],
      reg.map(k=>[esc(k.id),esc(nom(k.cliente)),esc(k.pedido?.id||k.cotizacion?.id||'—'),estado(k.estado),soles(k.pedido?.total??k.cotizacion?.total??0),k.cotizacion?`${k.cotizacion.descuento} %`:'—',esc({CREDITO:'Crédito',CONTADO:'Contado',ANTICIPO:'Anticipo 40 %'}[k.pago]||k.pago||'—'),
        (k.entregas?.length?k.entregas.map(e=>{const w=ventanaDe(k,e);return `E${e.n} ${fecha(e.fecha)}${w?` ${w.desde}–${w.hasta}`:''}`;}).join('<br>'):'<small>Aún sin pedido</small>')]),{vacio:'Todavía no hay pedidos.'}),'Todo lo que pide cada cliente queda aquí, con su descuento, su forma de pago y el horario de cada entrega.')}
    ${sec('Clientes',tabla([{t:'Cliente'},{t:'Estado'},{t:'Recibe de'},{t:'Línea',n:1},{t:'Plazo'},{t:'Dirección'},{t:'Historial'}],
      v.clientes.map(x=>[`<strong>${esc(x.nombre)}</strong><br><small>${esc(x.segmento)} · ${esc(x.id)}</small>`,estado(x.estado),`${x.ventana.desde}–${x.ventana.hasta}`,soles(x.linea),`${x.exposicion?.plazo||x.plazo||30} días`,esc(x.direccion||'—'),
        `${x.perfil.pedidos90} ${x.perfil.pedidos90===1?'pedido':'pedidos'} en 90 días · ${x.perfil.meses6} de 6 meses con compras<br><small>${x.perfil.vencidas?`${x.perfil.vencidas} vencidas`:x.perfil.puntualidad==null?'Sin pagos aún':`Puntualidad ${x.perfil.puntualidad} %`}</small>`])),'Las características de cada cliente, que el agente usa para atenderlo.')}
    ${sec('Solicitud de pedido al ERP',`${c?.solicitud?.controles?`<ul class="controles">${c.solicitud.controles.map(k=>`<li class="${k.ok?'bien':'mal'}">${icono(k.ok?'listo':'rechaza')}${esc(k.nombre)}</li>`).join('')}</ul>`:''}
      ${tabla([{t:'Intento'},{t:'Respuesta'},{t:'Causa'},{t:'Responsable'},{t:'Plazo'}],sol.map(r=>[`${esc(r.objeto)} #${r.intento}`,estado(r.codigo==='ACEPTADA'?'CUMPLIDO':'PARCIAL',r.texto),esc(r.causa),esc(r.responsable||'—'),r.plazo?fecha(r.plazo):'—']),{vacio:'Todavía no se envió ninguna solicitud.'})}`)}
    ${c?.reclamos?.length?sec('Atenciones personales',tabla([{t:'ID'},{t:'Motivo'},{t:'Responsable'},{t:'Estado'},{t:'Respuesta'}],c.reclamos.map(r=>[r.id,esc(r.detalle),esc(r.responsable),estado(r.estado==='ATENDIDO'?'CUMPLIDO':'PENDIENTE',r.estado==='ATENDIDO'?'Atendido':'Abierto'),esc(r.respuesta||'—')])),'Reclamos y anulaciones: los responde una persona, no el agente.'):''}`;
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
    ${sec('Cómo se libera un lote',`<p class="nota-panel">Nadie aprueba lotes a mano: el almacén recibe, pone en cuarentena y evalúa solo. Normalmente el 95 % se libera directo y el 5 % pasa a una inspección de rutina; si una máquina falla o se bloquea un lote, se inspecciona o se bloquea con las causas registradas. El detalle de cada decisión está en <a href="#/agente/A4">Almacenes</a>, pestaña Historial.</p>`)}
    ${sec('Todos los lotes',tabla([{t:'Lote'},{t:'Producto'},{t:'Cajas',n:1},{t:'Estado'},{t:'Ubicación'},{t:'Resultados'},{t:'Vence'},{t:''}],
      lotes.map(l=>[`<strong class="etiqueta-lote">${esc(l.id)}</strong>${l.reforzada?`<br><span class="estado aviso">${icono('alerta')}Inspección reforzada</span>`:''}`,esc(corto(v,l.producto)),num(l.cajas),estado(l.estado),`<code>${esc(l.ubicacion||'—')}</code>`,
        esc(l.espera||(l.estado==='LIBERADO'?'Conformes':'—')),f(v,l.vence),
        `<button class="enlace" data-rastrear="${esc(l.id)}">Rastrear</button>`])) +
      `<details class="verif"><summary>Historial de estados de cada lote</summary>${tabla([{t:'Lote'},{t:'Recorrido'}],lotes.map(l=>[esc(l.id),(l.historial||[]).map(h=>`${fecha(h.fecha)}: ${estado(h.estado)} <small>${esc(h.detalle)}</small>`).join('<br>')||'—']))}</details>`,'Cada cambio de estado mueve el lote de zona en el almacén y queda en su historial.')}
    ${g?`<section class="rastreo"><h2>Genealogía de ${esc(g.lote)}</h2>
      <div class="rastreo-cols"><div><h3>Hacia atrás</h3><dl><dt>Orden</dt><dd>${esc(g.origen.orden)}</dd><dt>Equipo</dt><dd>${esc(v.activos.find(a=>a.id===g.origen.equipo)?.nombre||'—')}</dd><dt>Paradas ese día</dt><dd>${esc(g.origen.paradas.join(', ')||'Ninguna registrada')}</dd>
        <dt>Insumos</dt><dd>${g.origen.insumos.map(i=>`${esc(v.materiales.find(m=>m.id===i.material)?.nombre||i.material)}: ${num(i.cantidad)}`).join('<br>')||'No registrados (producción anterior)'}</dd></dl></div>
      <div><h3>Hacia adelante</h3>${tabla([{t:'Caso'},{t:'Entrega'},{t:'Cajas',n:1},{t:'Guía'},{t:'Factura'}],g.entregas.map(e=>[e.caso,e.entrega,num(e.cajas),e.guia||'—',e.factura||'—']),{vacio:'Todavía no salió de almacén.'})}
        ${g.reservas.length?`<p class="nota">Reservado: ${g.reservas.map(r=>`${num(r.cajas)} para ${r.caso==='PEDIDOS-PREVIOS'||r.caso==='PEDIDO-PREVIO'?'pedidos anteriores':esc(r.caso)}`).join(', ')}.</p>`:''}</div></div></section>`:''}`;
}

// ---------- A4 Almacén ----------
export const pestanas=(ui,clave,lista,def)=>{
  const act=(ui.tab||{})[clave]||def;
  return {act,html:`<nav class="pestanas" role="tablist">${lista.map(([k,t])=>`<button role="tab" data-tab="${clave}:${k}" aria-selected="${k===act}">${esc(t)}</button>`).join('')}</nav>`};
};
const TIPO_MOV={APERTURA:'Saldo inicial',INGRESO:'Ingreso',PICKING:'Picking',REUBICAR:'Reubicación',SALIDA:'Salida',TRASLADO:'Traslado',AJUSTE:'Ajuste'};

// ---------- A4 Almacenes (WMS) ----------
const PASO_ICONO={HECHA:'listo',EN_CURSO:'actual',PENDIENTE:'pendiente'};
function tarjetaSalida(v,x){
  const pi=x.piso;
  return `<article class="salida"><header><div><h3>${esc(x.caso)} · entrega ${x.n}</h3><p>${esc(x.cliente)} · ${f(v,x.fecha)}</p></div>
      <div class="salida-der">${x.guia?`<button class="enlace-doc" data-doc="${esc(x.guia.id)}">Guía ${esc(x.guia.id)}</button><small>${esc(x.guia.placa)} · ${esc(x.guia.conductor)} · sale ${esc(x.guia.salida)}</small>`:'<small>Sin guía todavía</small>'}</div></header>
    ${pi?`<ol class="piso">${pi.tareas.map(t=>`<li class="${t.estado.toLowerCase()}"><span class="nodo-rec">${icono(PASO_ICONO[t.estado])}</span>
        <div><p class="piso-nombre"><strong>${esc(t.nombre)}</strong> <time>${esc(t.ini)}–${esc(t.fin)}</time></p>
        <p class="piso-det">${esc(t.detalle)}</p>
        <p class="piso-rec">${esc(t.personal)} · ${esc(t.equipo)}</p>
        ${t.estado==='EN_CURSO'?`<div class="piso-barra"><i style="width:${t.p}%"></i></div>`:''}</div></li>`).join('')}</ol>`
    :`<p class="vacio">El picking empieza el ${f(v,x.fecha)}. Ya está separado: ${x.lineas.map(l=>`${num(l.cajas)} de ${esc(l.producto)} (${esc(l.lote)})`).join(', ')}.</p>`}</article>`;
}
// ---- A4: lo que se muestra y lo que no. La tabla principal solo lleva producto, disponible, cuarentena e inspección; ----
// ---- reservado, bloqueado y el resto del detalle van en las fichas del lote y de la paleta (y en el 3D).               ----
const CAT_TXT={DISPONIBLE:'Disponible',RECEPCION:'En recepción',CUARENTENA:'En cuarentena',INSPECCION:'En inspección',BLOQUEADO:'Bloqueado'};
const ORDEN_CAT={BLOQUEADO:0,INSPECCION:1,CUARENTENA:2,RECEPCION:3,DISPONIBLE:4};
const TIPO_TAREA={LLEGADA:'Recepción física',VERIFICACION:'Verificación',RECEPCION_UBIC:'A cuarentena',UBICACION:'Ubicación',PICKING:'Picking',CARGA:'Carga al camión',RECARGA:'Recarga de batería',PACKING:'Packing',CONTEO:'Conteo',REUBICAR:'Reubicación'};
const num1=n=>(Math.round(n*10)/10).toLocaleString('es-PE');
const pesoTxt=kg=>`${num(Math.round(kg))} kg`,volTxt=m3=>`${num1(m3)} m³`;
const hAbs=(v,m)=>{if(m==null)return '—';const d=Math.floor(m/1440)-Math.floor(v.a4.reloj.abs/1440),h=`${String(Math.floor(m/60)%24).padStart(2,'0')}:${String(Math.floor(m%60)).padStart(2,'0')}`;return d>0?`${h} (+${d} d)`:h;};
const chipCat=c=>`<span class="cat cat-${c.toLowerCase()}">${CAT_TXT[c]}</span>`;
const hCorta=h=>String(h||'').replace(/^\d{4}-(\d\d)-(\d\d) /,'$2/$1 ');
const textoCausa=c=>typeof c==='string'?c:(c.detalle||c.escenario||'');
const barraLote=pct=>`<span class="a4-barra" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></span>`;

function tarjetaLote(v,l){
  const pct=l.progreso!=null?Math.round(l.progreso*100):null,enCurso=l.categoria==='CUARENTENA'||l.categoria==='INSPECCION'||l.categoria==='RECEPCION';
  return `<li class="a4-lote cat-${l.categoria.toLowerCase()}"><button type="button" data-ver-hu="${esc(l.id)}" title="Ver este lote en el 3D">
    <span class="a4-lote-cab"><strong class="etiqueta-lote">${esc(l.id)}</strong>${chipCat(l.categoria)}</span>
    <span class="a4-lote-sub">${esc(l.nombre)} · ${num(l.cajas)} cajas · ${pesoTxt(l.kg)} · ${volTxt(l.m3)}</span>
    ${enCurso&&pct!=null?`${barraLote(pct)}<small>${pct} %${l.hasta!=null?` · listo a las ${hAbs(v,l.hasta)}`:''}${l.ruta&&l.ruta!=='NORMAL'?` · ${esc(String(l.ruta).toLowerCase())}`:''}</small>`:''}
    ${l.categoria==='RECEPCION'&&pct==null?'<small>Llegando y verificándose</small>':''}
    ${l.categoria==='BLOQUEADO'&&l.causas.length?`<small class="a4-causa">${esc(l.causas.map(textoCausa).filter(Boolean).join('; '))}</small>`:''}</button></li>`;
}
function cifrasInv(A){
  const k=(t,c,tono,kg,m3)=>`<div class="k-${tono}"><dt>${t}</dt><dd>${num(c)} <small>cajas</small></dd><p>${pesoTxt(kg)} · ${volTxt(m3)}</p></div>`;
  const s=(g,c)=>A.inventario.reduce((t,x)=>t+x[g][c],0);
  return `<dl class="a4-kpi">${k('Disponible',A.total.disponible,'bien',s('kg','disponible'),s('m3','disponible'))}${k('En cuarentena',A.total.cuarentena,'aviso',s('kg','cuarentena'),s('m3','cuarentena'))}${k('En inspección',A.total.inspeccion,'info',s('kg','inspeccion'),s('m3','inspeccion'))}</dl>`;
}
function alertasA4(v){
  const L=v.a4.alertas;
  if(!L.length)return '<p class="vacio">Sin alertas. Todos los lotes siguen su curso normal.</p>';
  return `<ul class="a4-alertas">${L.slice(0,8).map(a=>`<li class="al-${esc(a.nivel)}"><span class="al-hora">${esc(hCorta(a.hora))}</span><div><strong>${esc(a.titulo)}</strong><p>${esc(a.detalle||'')}</p></div>${a.lote?`<button type="button" class="boton suave chico" data-ver-hu="${esc(a.lote)}">Ver en 3D</button>`:''}</li>`).join('')}</ul>${L.length>8?`<p class="vacio">Y ${L.length-8} alertas más en el historial.</p>`:''}`;
}
function ocupacionA4(v){
  return v.a4.zonas.map(a=>`<div class="a4-zonas"><h3>${esc(a.nombre)}</h3>${a.zonas.filter(z=>z.capacidad>0&&(z.usadas>0||['RACK','REC','INSP','RET','DSP'].includes(z.id))).map(z=>`<div class="a4-zona ${z.pct>=90?'lleno':z.pct>=70?'alto':''}"><span>${esc(z.nombre)}</span><span class="a4-barra chica"><i style="width:${Math.min(100,z.pct)}%"></i></span><b>${z.usadas}/${z.capacidad}</b></div>`).join('')}</div>`).join('');
}
function tareasA4(v,{modo='ahora'}={}){
  const A=v.a4,R=Object.fromEntries(A.wes.recursos.map(r=>[r.id,r])),abs=A.reloj.abs;
  const L=modo==='ahora'?A.wes.tareas.filter(t=>t.estado==='EN_EJECUCION').slice(0,6):modo==='ejecucion'?A.wes.tareas.filter(t=>t.estado==='EN_EJECUCION'):A.wes.tareas.filter(t=>t.estado==='PROGRAMADA'&&t.ini<=abs+180).slice(0,30);
  if(!L.length)return modo==='siguientes'?'<p class="vacio">No hay tareas programadas para las próximas 3 horas.</p>':'<p class="vacio">No hay tareas en curso. El WMS programa las siguientes apenas llegue un lote o un pedido.</p>';
  return `<ul class="a4-tareas">${L.map(t=>{const pct=t.estado==='EN_EJECUCION'?Math.max(0,Math.min(100,Math.round((abs-t.ini)/Math.max(1,t.fin-t.ini)*100))):0,ruta=t.desde||t.hacia?`${esc(t.desde||'—')} → ${esc(t.hacia||'—')}`:esc(t.detalle||'');
    return `<li class="${t.estado.toLowerCase()}"><div><strong>${esc(TIPO_TAREA[t.tipo]||t.tipo.toLowerCase())}</strong> <span>${esc(t.paleta||'')}${t.lote?` · ${esc(t.lote)}`:''}</span></div>
      <p>${ruta} · ${esc(R[t.equipo]?.nombre||R[t.operario]?.nombre||'sin asignar')}${modo!=='ahora'?` · ${hAbs(v,t.ini)}–${hAbs(v,t.fin)}`:''}</p>${t.estado==='EN_EJECUCION'?barraLote(pct):''}</li>`;}).join('')}</ul>`;
}
function incidentesA4(v,{todos=false}={}){
  const L=v.a4.incidentes.filter(i=>todos||i.estado!=='CERRADO').slice(0,todos?30:4);
  if(!L.length)return todos?'<p class="vacio">Todavía no hubo incidentes en el almacén. Usa «Simular un hecho» para provocar uno.</p>':'<p class="vacio">Sin incidentes abiertos.</p>';
  return `<ul class="a4-inc">${L.map(i=>{const hechos=i.pasos.filter(p=>p.estado==='HECHO'||p.estado==='HECHA').length;
    return `<li class="${i.estado==='CERRADO'?'cerrado':'abierto'}"><details><summary><strong>${esc(i.nombre)}</strong> <span class="chip-g g-${esc(i.gravedad)}">${esc(i.gravedad)}</span> <small>desde ${esc(hCorta(i.hora))} · ${hechos}/${i.pasos.length} pasos${i.costo?` · S/ ${num(Math.round(i.costo))}`:''}</small></summary>
      <ol class="a4-pasos">${i.pasos.map(p=>`<li class="${p.estado.toLowerCase()}"><b>${esc(p.nombre)}</b> <time>${esc(hCorta(p.hora))}</time>${p.resultado?`<p>${esc(p.resultado)}</p>`:''}</li>`).join('')}</ol>
      ${i.decision?`<p class="a4-decision">Decisión automática: ${esc(i.decision.nombre||i.decision.id||'')}${i.decision.motivo?` — ${esc(i.decision.motivo)}`:''}</p>`:''}</details></li>`;}).join('')}</ul>`;
}
function frioA4(v){
  const F=v.a4.frio;if(!F)return '';
  const W=220,H=46,mn=Math.min(1,...F.serie.map(x=>x.c)),mx=Math.max(6,...F.serie.map(x=>x.c)),y=c=>H-(c-mn)/(mx-mn)*H,x=i=>i/(F.serie.length-1)*W;
  return `<div class="a4-frio ${F.fuera?'fuera':''}"><div><p>Cámara fría (sensor)</p><strong>${F.temp.toLocaleString('es-PE')} °C</strong><small>rango permitido 2–5 °C${F.fuera?' · fuera de rango':''}</small></div>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Temperatura de las últimas 2 horas"><rect x="0" y="${y(5)}" width="${W}" height="${y(2)-y(5)}" fill="#dff3e6"/><polyline fill="none" stroke="${F.fuera?'#c0392b':'#1f4fb2'}" stroke-width="2" points="${F.serie.map((p,i)=>`${x(i).toFixed(1)},${y(p.c).toFixed(1)}`).join(' ')}"/></svg></div>`;
}
const lotesEnProceso=A=>[...A.lotes].filter(l=>l.categoria!=='DISPONIBLE').sort((a,b)=>ORDEN_CAT[a.categoria]-ORDEN_CAT[b.categoria]||(b.progreso??0)-(a.progreso??0));

function tablaInventario(v){
  const A=v.a4;
  const celda=(c,kg,m3)=>c?`<strong>${num(c)}</strong><small>${pesoTxt(kg)} · ${volTxt(m3)}</small>`:'<span class="cero">0</span>';
  const filas=A.inventario.map(x=>`<tr><th scope="row">${esc(x.nombre)}${x.frio?' <small class="chip-frio">frío</small>':''}<small>${num1(x.kgCaja)} kg y ${num1(x.m3Caja*1000)} L por caja</small></th>
    <td class="n">${celda(x.disponible,x.kg.disponible,x.m3.disponible)}</td><td class="n">${celda(x.cuarentena,x.kg.cuarentena,x.m3.cuarentena)}</td><td class="n">${celda(x.inspeccion,x.kg.inspeccion,x.m3.inspeccion)}</td></tr>`).join('');
  const tot=['disponible','cuarentena','inspeccion'].map(c=>A.inventario.reduce((t,x)=>t+x[c],0));
  const rec=A.inventario.reduce((t,x)=>t+x.recepcion,0);
  return `<div class="tabla-caja"><table class="a4-inv"><thead><tr><th>Producto</th><th class="n">Disponible</th><th class="n">En cuarentena</th><th class="n">En inspección</th></tr></thead><tbody>${filas}</tbody>
    <tfoot><tr><th scope="row">Total (cajas)</th>${tot.map(n=>`<td class="n"><strong>${num(n)}</strong></td>`).join('')}</tr></tfoot></table></div>${rec?`<p class="nota-panel">Además, ${num(rec)} cajas están llegando y verificándose en recepción; pasan a cuarentena apenas termina esa verificación.</p>`:''}`;
}
function lotesPorProducto(v){
  const A=v.a4;
  return A.inventario.map(x=>{
    const ls=A.lotes.filter(l=>l.producto===x.producto).sort((a,b)=>ORDEN_CAT[a.categoria]-ORDEN_CAT[b.categoria]||a.vence.localeCompare(b.vence));
    const bloq=ls.filter(l=>l.categoria==='BLOQUEADO'),res=ls.reduce((t,l)=>t+l.reservado,0);
    return `<details class="a4-prod"><summary>${esc(x.nombre)} <small>${ls.length} ${ls.length===1?'lote':'lotes'}${bloq.length?` · ${bloq.length} bloqueado${bloq.length>1?'s':''}`:''}${res?` · ${num(res)} cajas reservadas`:''}</small></summary>
      ${ls.length?`<ul class="a4-lotes">${ls.map(l=>tarjetaLote(v,l).replace('</button></li>',`<small class="a4-fich">${l.categoria==='DISPONIBLE'?`Reservado ${num(l.reservado)} · libre ${num(l.disponible)} · `:''}vence ${esc(fecha(l.vence))} · ${l.paletas} ${l.paletas===1?'paleta':'paletas'}${l.ubicacion?` · <code>${esc(l.ubicacion)}</code>`:''}</small></button></li>`)).join('')}</ul>`:'<p class="vacio">Sin lotes.</p>'}</details>`;
  }).join('');
}
function recursosA4(v){
  const A=v.a4,abs=A.reloj.abs,tareas=A.wes.tareas;
  const filas=A.wes.recursos.filter(r=>r.tipo!=='MUELLE').map(r=>{
    const t=tareas.find(x=>(x.equipo===r.id||(!x.equipo&&x.operario===r.id))&&x.estado==='EN_EJECUCION');
    const est=r.estado!=='ACTIVO'?`<span class="estado mal">${esc(r.estado.toLowerCase().replace('_',' '))}</span>`:r.noDisponible.length?'<span class="estado aviso">no disponible un rato</span>':t?'<span class="estado info">trabajando</span>':r.turno&&!((abs%1440)>=r.turno[0]&&(abs%1440)<r.turno[1])?'<span class="estado neutro">fuera de turno</span>':'<span class="estado bien">libre</span>';
    return [`<strong>${esc(r.nombre)}</strong><small>${esc(r.id)}</small>`,esc({OPERARIO:'Operario',MONTACARGAS:'Montacargas',TRANSPALETA:'Transpaleta'}[r.tipo]||r.tipo),est,r.bateria!=null?`${Math.round(r.bateria)} %`:'—',r.turno?`${hAbs({a4:{reloj:{abs:0}}},r.turno[0])}–${hAbs({a4:{reloj:{abs:0}}},r.turno[1])}`:'—',t?`${esc(TIPO_TAREA[t.tipo]||t.tipo)} · ${esc(t.paleta||'')}`:'—'];
  });
  return tabla([{t:'Recurso'},{t:'Tipo'},{t:'Estado'},{t:'Batería',n:1},{t:'Turno'},{t:'Ahora'}],filas,{vacio:'Sin recursos.'});
}
function calidadA4(v){
  const R=v.a4.calidad.registro;
  return tabla([{t:'Hora'},{t:'Escenario'},{t:'Lote'},{t:'Resultado'},{t:'Sorteo'}],
    R.slice(0,20).map(r=>[`${esc(fecha(r.fecha))} ${esc(r.hora)}`,esc(String(r.escenario).replaceAll('_',' ').toLowerCase()),r.lote?`<strong class="etiqueta-lote">${esc(r.lote)}</strong>`:'—',`<strong>${esc(String(r.resultado).replaceAll('_',' ').toLowerCase())}</strong><br><small>${esc(r.evento||'')}</small>`,r.u!=null?r.u.toFixed(3):'—']),{vacio:'Todavía no hubo evaluaciones de calidad.'});
}

// Todo lo que cambia con el reloj va aquí dentro: se repinta solo, sin tocar el 3D.
export function a4Vivo(v,ui){
  const A=v.a4,act=(ui.tab||{}).a4||'gen';
  if(act==='gen'){
    const alta=A.alertas.filter(a=>a.nivel==='alta').length,proc=lotesEnProceso(A);
    return `${cifrasInv(A)}
      <div class="a4-cols">
        <section><h2>Alertas ${alta?`<span class="a4-n mal">${alta}</span>`:''}</h2>${alertasA4(v)}</section>
        <section><h2>Lotes en proceso <small>${proc.length}</small></h2>${proc.length?`<ul class="a4-lotes">${proc.slice(0,8).map(l=>tarjetaLote(v,l)).join('')}</ul>${proc.length>8?`<p class="vacio">Y ${proc.length-8} lotes más en Inventario.</p>`:''}`:'<p class="vacio">No hay lotes en proceso: todo el stock está disponible.</p>'}</section>
        <section><h2>Tareas en curso <small>${A.wes.enEjecucion}</small></h2>${tareasA4(v)}</section>
        <section><h2>Ocupación</h2>${ocupacionA4(v)}${frioA4(v)}</section>
        <section class="a4-ancho"><h2>Incidentes abiertos</h2>${incidentesA4(v)}</section>
      </div>`;
  }
  if(act==='inv')return `${sec('Existencias por producto',tablaInventario(v))}${sec('Lotes por producto',lotesPorProducto(v))}`;
  if(act==='ops'){
    const sig=tareasA4(v,{modo:'siguientes'}),recientes=[...A.lotes].filter(l=>l.producido).sort((x,y)=>String(y.producido).localeCompare(String(x.producido))||(ORDEN_CAT[x.categoria]-ORDEN_CAT[y.categoria])).slice(0,8);
    return `${sec('Haciéndose ahora',tareasA4(v,{modo:'ejecucion'}))}<details class="a4-prod"><summary>Siguientes tareas <small>próximas 3 horas</small></summary>${sig}</details>
    ${sec('Entregas en preparación',v.wms.proceso.salidas.length?`<div class="salidas">${v.wms.proceso.salidas.map(x=>tarjetaSalida(v,x)).join('')}</div>`:'<p class="vacio">No hay entregas en preparación.</p>')}
    ${sec('Lotes recibidos',tabla([{t:'Lote'},{t:'Producto'},{t:'Cajas',n:1},{t:'Peso',n:1},{t:'Volumen',n:1},{t:'Etapa'},{t:'Ubicación'}],
      recientes.map(l=>[`<strong class="etiqueta-lote">${esc(l.id)}</strong><br><small>${esc(l.origen||'')}${l.producido?` · ${f(v,l.producido)}`:''}</small>`,esc(l.nombre),num(l.cajas),pesoTxt(l.kg),volTxt(l.m3),chipCat(l.categoria),`<code>${esc(l.ubicacion||'—')}</code>${l.paletas?` <small>${l.paletas} ${l.paletas===1?'paleta':'paletas'}</small>`:''}`]),{vacio:'Sin lotes.'}))}`;
  }
  if(act==='rec')return `${sec('Personas y equipos',recursosA4(v))}${sec('Máquinas con intervención',A.calidad.maquinas.length?tabla([{t:'Máquina'},{t:'Origen'},{t:'Causa'},{t:'Fase'},{t:'Lote'}],A.calidad.maquinas.map(m=>[`<strong>${esc(m.nombre)}</strong><small>${esc(m.linea||'')}</small>`,esc(String(m.origen||'').toLowerCase()),esc(m.causa||''),esc(String(m.fase||'').replaceAll('_',' ').toLowerCase()),esc(m.lote||'—')])):'<p class="vacio">Ninguna máquina está en revisión o reparación.</p>')}`;
  const movs=v.wms.movimientos.slice(0,12);
  return `${sec('Incidentes del almacén',incidentesA4(v,{todos:true}))}${sec('Decisiones de calidad',calidadA4(v))}
    ${sec('Movimientos recientes',tabla([{t:'Fecha'},{t:'Movimiento'},{t:'Paleta'},{t:'Lote'},{t:'Desde'},{t:'Hacia'},{t:'Cajas',n:1},{t:'Motivo'}],
      movs.map(m=>[fecha(m.fecha),TIPO_MOV[m.tipo]||esc(m.tipo),`<code>${esc(m.hu)}</code>`,esc(m.lote),`<code>${esc(m.desde)}</code>`,`<code>${esc(m.hacia)}</code>`,num(m.cajas),esc(m.motivo)]),{vacio:'Sin movimientos.'}))}
    ${tabDocumentos(v,ui,'A4')}${tabHistorial(v,ui,'A4')}`;
}

export function panelA4(v,ui){
  const T=pestanas(ui,'a4',[['gen','Vista general'],['inv','Inventario'],['ops','Operaciones actuales'],['rec','Recursos'],['his','Historial y documentos']],'gen');
  const ajustes=v.aprobaciones.some(a=>a.agente==='A4')?sec('Ajustes por autorizar',listaControles(v,{agente:'A4'})):'';
  return `${T.html}${ajustes}${T.act==='gen'?'<div class="e3d-marco a4-3d" data-escena="wms"></div>':''}<div id="a4-vivo" class="a4-vivo">${a4Vivo(v,ui)}</div>`;
}

// ---------- A5 Transporte (TMS) ----------
export function panelA5(v,ui){
  const T=pestanas(ui,'a5',[['vivo','En vivo'],['viajes','Viajes'],['flota','Flota'],['rutas','Rutas'],['doc','Documentos'],['his','Historial']],'vivo');
  let cuerpo;
  if(T.act==='vivo')cuerpo=`<div class="gps-marco" data-escena="tms"></div>`;
  else if(T.act==='doc')cuerpo=tabDocumentos(v,ui,'A5');
  else if(T.act==='his')cuerpo=tabHistorial(v,ui,'A5');
  else if(T.act==='viajes')cuerpo=sec('Viajes y entregas',tabla([{t:'Entrega'},{t:'Cliente'},{t:'Carga'},{t:'Vehículo'},{t:'Salida'},{t:'Llegada'},{t:'Estado'},{t:'Comprobantes'}],
      v.envios.map(x=>[`${esc(x.caso)} E${x.n}<br><small>${f(v,x.fecha)}</small>`,esc(x.cliente),`${num(x.carga.cajas)} cajas<br><small>${num(x.carga.kg)} kg, ${x.carga.m3} m³${x.carga.frio?', con frío':''}</small>`,x.placa?esc(x.placa):'—',x.salida||'—',
        x.llegadaReal?`<strong>${x.llegadaReal}</strong>${x.tarde?' <span class="mal-texto">con atraso</span>':''}<br><small>estimada ${esc(x.llegadaEstimada||'—')}</small>`:esc(x.llegadaEstimada||'—'),estado(x.estado),
        x.documentos.map(d=>`${esc(d.tipo)}: ${d.id?`<strong>${esc(d.id)}</strong>`:'<small>pendiente</small>'}${d.id?`<br><small>${esc(d.detalle)}</small>`:''}`).join('<br>')]),{vacio:'Sin entregas programadas.'}));
  else if(T.act==='flota')cuerpo=sec('Flota',`<div class="flota">${v.flota.map(k=>`<article class="vehiculo ${k.estado}"><header><div><h3>${esc(k.placa)}</h3><small>${esc(k.nombre)}, ${esc(k.conductor)}</small></div>${estado(k.estado)}</header>
      <p class="nota">${num(k.kg)} kg · ${k.m3} m³${k.frio?' · frío':''}</p>
      ${k.entrega?`<div class="vehiculo-carga"><p><strong>${esc(k.entrega.cliente)}</strong><br><small>${esc(k.entrega.destino)}</small></p>
        ${medidor(k.entrega.carga.kg,k.kg,{etiqueta:`Peso ${k.entrega.carga.uso.peso} %`})}<small>${k.entrega.carga.cajas} cajas, ${num(k.entrega.carga.kg)} kg</small>
        <small>Guía ${esc(k.entrega.guia||'—')}, ${esc(k.entrega.ruta)}, sale ${esc(k.entrega.salida)}, llega ${esc(k.entrega.llegada)}</small></div>`:'<p class="vacio">Sin carga asignada.</p>'}</article>`).join('')}</div>`);
  else cuerpo=sec('Rutas por cliente',v.clientes.filter(c=>v.mapa.rutas[c.id]?.length).map(c=>`<h3>${esc(c.nombre)} <small>ventana ${c.ventana.desde}–${c.ventana.hasta}</small></h3>${tabla([{t:'Ruta'},{t:'Distancia',n:1},{t:'Tiempo',n:1},{t:'Tráfico'},{t:'Rol'}],
      v.mapa.rutas[c.id].map(r=>[esc(r.nombre),`${r.km} km`,`${r.viajeMin} min`,esc(r.trafico),r.principal?estado('VIGENTE','Establecida'):'Alternativa']))}`).join(''));
  return `${T.html}${cuerpo}`;
}

// ---------- Contabilidad (estados derivados del libro) ----------
const ND='<span class="nd" title="Sin partidas registradas: no se inventa">ND</span>';
const val=x=>x===null||x===undefined?ND:soles(x);
function panelContable(c){
  const r=c.resultados,s=c.situacion,fl=c.flujo,p=c.proyeccion;
  const cuadra=Object.values(c.cuadra).every(Boolean);
  return `<div class="dos"><div><h3>Estado de resultados</h3>${tabla([{t:'Concepto'},{t:'Importe',n:1}],[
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
  return `${sec('Controles de finanzas',listaControles(v,{agente:'A6',vacio:'Nada pendiente. Crédito dentro de la línea, facturas que coinciden y pagos dentro del límite se resuelven solos.'}),'C4 pago o abono fuera de regla y C6 pago sobre el límite delegado. El crédito excedido lo resuelve solo el abono previo del cliente.')}
    ${sec('Exposición de crédito',v.clientes.filter(c=>c.linea>0).map(c=>{const x=c.exposicion;return `<div class="credito"><h3>${esc(c.nombre)} <small>línea ${soles(x.linea)}, ${x.plazo} días</small></h3>
      ${barra([{t:'Deuda abierta',v:x.deuda,c:'s2'},{t:'Pedidos sin facturar',v:x.comprometido,c:'s3'},{t:'Disponible',v:Math.max(0,x.disponible),c:'s1'}],{total:Math.max(x.linea,x.deuda+x.comprometido),unidad:'soles',titulo:`Crédito de ${c.nombre}`})}${x.disponible<0?`<p class="nota">El pedido supera la línea en ${soles(-x.disponible)}. El cliente abona esa parte a su deuda antes de pedir, y solo queda pendiente el crédito.</p>`:''}</div>`;}).join(''))}
    ${sec('Gasto de terceros',`${tabla([{t:'Registro'},{t:'Servicio'},{t:'Caso'},{t:'Cantidad',n:1},{t:'Tarifa',n:1},{t:'Total con IGV',n:1},{t:'Vence'},{t:'Estado'},{t:'Motivo'}],
      (v.contingencias||[]).map(g=>[esc(g.id),esc(g.nombre),esc(g.caso||'—'),`${num(g.cantidad)} ${esc(g.unidad)}`,soles(g.precio),soles(g.total),fecha(g.vence),estado(g.estado==='PAGADA'?'CUMPLIDO':'PENDIENTE',g.estado==='PAGADA'?'Pagada':'Por pagar'),esc(g.motivo)]),{vacio:'Todavía no se contrató ningún tercero.'})}
      <details class="asiento"><summary>Tarifario vigente</summary>${tabla([{t:'Servicio'},{t:'Unidad'},{t:'Precio sin IGV',n:1}],(v.tarifas||[]).map(x=>[esc(x.nombre),esc(x.unidad),soles(x.precio)]))}</details>`,'Camiones, choferes, horas extra, encargados y máquinas externas se contratan solos cuando faltan recursos propios; cada uno tiene su tarifa y Finanzas lo registra y lo paga a los 7 días.')}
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
