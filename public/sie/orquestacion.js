// Centro de control empresarial del Orquestador (A0). Seis componentes más el asistente y la operación del pedido:
// Estado general · Flujo empresarial · Procesos activos · Incidencias y soluciones · Decisiones · Historial y documentos.
// Todo viene de v.torre (estado real). No hay animaciones de comunicación sin un traspaso real que las respalde.
import {esc,soles,num,fecha,estado,tabla,sucesos,medidor} from './ui.js';
import {relevantes} from './comun.js';
import {tabDocumentos} from './documentos.js';

const TABS=[['general','Estado general'],['pedidos','Pedidos en curso'],['flujo','Flujo empresarial'],['procesos','Procesos activos'],['incidencias','Incidencias y soluciones'],['decisiones','Decisiones'],['historial','Historial y documentos'],['asistente','Asistente'],['operacion','Un pedido y sistemas']];
const nav=ui=>{const act=(ui.tab||{}).agA0||'general';
  return {act,html:`<nav class="pestanas" role="tablist" aria-label="Orquestador">${TABS.map(([k,t])=>`<button role="tab" data-tab="agA0:${k}" aria-selected="${k===act}">${esc(t)}</button>`).join('')}</nav>`};};
const sec=(titulo,cuerpo,nota='')=>`<section><h2>${esc(titulo)}</h2>${nota?`<p class="nota-panel">${esc(nota)}</p>`:''}${cuerpo}</section>`;
const cifras=lista=>`<dl class="cifras chicas">${lista.map(([t,val,nota,tono])=>`<div class="${tono||''}"><dt>${esc(t)}</dt><dd>${esc(val)}</dd>${nota?`<p>${esc(nota)}</p>`:''}</div>`).join('')}</dl>`;
const ver=(tipo,id,txt='Ver trazabilidad')=>`<button class="boton suave chico" data-traza="${esc(tipo)}:${esc(id)}">${esc(txt)}</button>`;
const ETIQ={DETECTADO:'Detectado',EN_EVALUACION:'En evaluación',SOLUCION_SELECCIONADA:'Solución seleccionada',RECURSOS_COMPROMETIDOS:'Recursos comprometidos',EN_EJECUCION:'En ejecución',RESUELTO:'Resuelto',SIN_SOLUCION_FACTIBLE:'Sin solución factible',CERRADO:'Cerrado'};

// ---------- 1. Estado general ----------
// Primero lo principal del Orquestador: cómo van los pedidos, qué está en riesgo, qué incidencias hay y qué decisiones esperan a una persona.
// Lo técnico de la simulación (semilla, próximos acontecimientos) queda plegado al final.
const PASOS=[['cotizando','Cotizando','solicitud, cotización, promesa y crédito'],['preparando','Preparando','pedido confirmado, producción y alistado'],['entregando','Entregando','despacho y entrega al cliente'],['cobrando','Por cobrar','factura, cobro y cuadre con el banco'],['cerrados','Cerrados','entregado, cobrado y conciliado']];
function general(v){
  const g=v.torre.general,a=g.actividad,E=g.embudo,abiertos=E.cotizando+E.preparando+E.entregando+E.cobrando;
  const proximos=(a.proximos||[]).slice(0,6);
  const NOMBRE={SIM_SOLICITUD:'Solicitud de un cliente',SIM_RESPUESTA:'Respuesta a una cotización',SIM_COBRO:'Cobro de una factura',SIM_ABONO:'Abono previo del cliente'};
  const texto=a.semilla===undefined?'No activada':a.activa?'Encendida':'En pausa';
  return `${cifras([['Pedidos abiertos',abiertos,`${g.completados} ya cerrados`],['Pedidos en riesgo',g.enRiesgo.length,g.enRiesgo.length?'ver abajo':'ninguno',g.enRiesgo.length?'mal':'bien'],
      ['Incidencias activas',g.incidenciasActivas,g.incidenciasActivas?'ver Incidencias y soluciones':'ninguna',g.incidenciasActivas?'mal':'bien'],['Esperan a una persona',g.totalPendientes,g.totalPendientes?'decisiones pendientes':'nada pendiente',g.totalPendientes?'aviso':'bien'],
      ['Agentes activos',`${g.agentesActivos} de ${g.agentesTotal}`,'con trabajo en las últimas 24 h']])}
    ${sec('Cómo van los pedidos',`<ol class="embudo">${PASOS.map(([k,t,d])=>`<li><button type="button" data-tab="agA0:procesos"><span class="n">${E[k]}</span><strong>${esc(t)}</strong><small>${esc(d)}</small></button></li>`).join('')}</ol>`,'Cada pedido se cuenta una vez, en el paso en que está hoy.')}
    ${g.enRiesgo.length?sec('Pedidos en riesgo',tabla([{t:'Pedido'},{t:'Motivo'},{t:''}],g.enRiesgo.map(x=>[esc(x.caso),esc(x.motivo),ver('pedido',x.caso)]))):''}
    ${g.decisionesPendientes.length?sec('Esperan una decisión',tabla([{t:'Qué'},{t:'Decide'},{t:'Pedido'},{t:''}],g.decisionesPendientes.map(d=>[esc(d.titulo),esc(d.rol),d.caso?esc(d.caso):'—',`<button class="boton chico" data-decidir="${esc(d.id)}">Decidir</button>`])),g.totalPendientes>g.decisionesPendientes.length?`Se muestran ${g.decisionesPendientes.length} de ${g.totalPendientes}.`:''):''}
    ${sec('Estado de cada agente',tabla([{t:'Agente'},{t:'Traspasos en 24 h',n:1},{t:'Esperando decisión',n:1}],g.agentes.map(x=>[esc(x.nombre),num(x.eventos),x.pendientes?`<strong>${x.pendientes}</strong>`:'0'])))}
    ${sec('Actividad automática de clientes',`<div class="auto-caja ${a.activa?'activa':''}">
      <p><strong>${texto}.</strong> ${a.semilla===undefined?'Al activarla, los clientes piden, responden y pagan solos cada día; tú solo descargas, simulas problemas o confirmas excepciones.':a.activa?`${a.contadores.solicitudes} solicitudes, ${a.contadores.pedidos} pedidos creados y ${a.contadores.cobros} cobros desde el ${fecha(a.desde)}.`:'No entran solicitudes nuevas; lo ya programado se conserva.'}</p>
      <div class="en-linea"><button class="boton ${a.activa?'suave':''}" data-actividad="${a.semilla===undefined?'activar':a.activa?'pausar':'reanudar'}">${a.semilla===undefined?'Activar actividad automática':a.activa?'Pausar actividad':'Reanudar actividad'}</button></div>
      ${a.fallosInesperados?`<p class="nota mal">Hay ${a.fallosInesperados} fallo(s) inesperado(s) en la actividad automática; la empresa siguió funcionando.</p>`:''}
      ${a.semilla!==undefined?`<details class="asiento"><summary>Detalles de la simulación</summary>
        <p class="nota">Solo variabilidad normal: cantidades, horarios, aceptación de cotizaciones y pagos. Las averías, bloqueos o morosidad extraordinaria ocurren únicamente con «Simular». Los pedidos de La Alameda no se generan solos: con esa empresa se hacen las pruebas reales.</p>
        <p class="nota">Aceptadas ${a.contadores.aceptadas} · modificadas ${a.contadores.modificadas} · rechazadas ${a.contadores.rechazadas}. Demanda de referencia: ${a.demanda} solicitudes por día hábil. Semilla ${a.semilla}: con la misma semilla y el mismo estado se repiten los mismos acontecimientos.</p>
        ${proximos.length?tabla([{t:'Cuándo'},{t:'Qué'},{t:'Detalle'}],proximos.map(p=>[`${fecha(p.fecha)} ${esc(p.hora)}`,esc(NOMBRE[p.tipo]||p.tipo),esc(p.cliente||p.caso||p.factura||'')])):''}</details>`:''}</div>`)}`;
}

// ---------- 2. Flujo empresarial ----------
const POS={A0:[330,170],A1:[90,60],A2:[330,40],A3:[570,60],PM:[610,170],QM:[570,280],A4:[330,300],A5:[90,280],A6:[50,170]};
function flujo(v,ui){
  const F=v.torre.flujo,sel=ui.a0nodo||'';
  const max=Math.max(1,...F.aristas.map(a=>a.n));
  const arista=a=>{const p=POS[a.de],q=POS[a.para];if(!p||!q)return '';
    const mx=(p[0]+q[0])/2,my=(p[1]+q[1])/2;
    return `<g class="arista ${sel&&(a.de===sel||a.para===sel)?'resalta':''}"><line x1="${p[0]}" y1="${p[1]}" x2="${q[0]}" y2="${q[1]}" stroke-width="${1+a.n/max*4}" marker-end="url(#flecha)"><title>${esc(a.de)} → ${esc(a.para)}: ${a.n} traspaso(s). Último: ${esc(a.titulo||'')}</title></line><text x="${mx}" y="${my-4}" text-anchor="middle">${a.n}</text></g>`;};
  const nodo=n=>{const [x,y]=POS[n.id];return `<g class="nodo ${n.eventos?'activo':''} ${sel===n.id?'sel':''}" data-ui="a0nodo:${esc(n.id)}" tabindex="0" role="button" aria-label="${esc(n.nombre)}"><circle cx="${x}" cy="${y}" r="24"/><text x="${x}" y="${y+4}" text-anchor="middle" class="id">${esc(n.id)}</text>
    <text x="${x}" y="${y+40}" text-anchor="middle" class="nom">${esc(n.nombre)}</text></g>`;};
  const recientes=v.orquestador.mensajes.filter(m=>m.para).slice(0,14);
  return `${sec('Conexiones entre agentes',`<p class="nota-panel">${esc(F.nota)}</p>
    <svg class="grafo-flujo" viewBox="0 0 660 340" role="img" aria-label="Traspasos entre agentes en las últimas 24 horas simuladas"><defs><marker id="flecha" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L10 5L0 10z"/></marker></defs>
      ${F.aristas.map(arista).join('')}${F.nodos.map(nodo).join('')}</svg>
    ${sel?`<p class="nota">Resaltando los traspasos de ${esc(F.nodos.find(n=>n.id===sel)?.nombre||sel)}. Vuelve a tocar el nodo para quitar el resalte.</p>`:''}`)}
    ${sec('Últimos traspasos y dependencias',recientes.length?`<ol class="traspasos">${recientes.map(m=>`<li class="n-${esc(m.nivel)}"><span class="de-para"><b class="chip-destino">${esc(m.de)}</b> → <b class="chip-destino">${esc(m.para)}</b></span> <small>${fecha(m.fecha)}</small>
        <details><summary>${esc(m.titulo)}</summary><p>${esc(m.detalle||'')}</p></details></li>`).join('')}</ol>`:'<p class="vacio">Todavía no hay traspasos. Aparecerán aquí cuando un agente le pase trabajo a otro.</p>')}
    ${sec('Quién espera a quién',tabla([{t:'Caso'},{t:'Paso'},{t:'Agente'},{t:'Espera a'},{t:'Qué falta'}],v.orquestador.esperas.slice(0,15).map(e=>[esc(e.caso||'General'),esc(e.etapa),esc(e.agente),esc(e.quien),esc(e.que)]),{vacio:'Nada está en espera: todo avanza.'}))}`;
}

// ---------- 3. Procesos activos y trazabilidad ----------
const TIPOS=[['pedido','Pedidos y cotizaciones'],['compra','Compras'],['op','Órdenes de producción'],['entrega','Entregas'],['factura','Facturas'],['cobro','Cobros']];
function trazaHtml(v,ui){
  const z=ui.traza;if(!z)return '';
  return `<section class="traza"><h2>Trazabilidad: ${esc(z.titulo)} ${estado(z.estado)}</h2>
    <dl class="cifras chicas">${(z.resumen||[]).map(([k,val])=>`<div><dt>${esc(k)}</dt><dd>${esc(val)}</dd></div>`).join('')}</dl>
    ${z.documentos.length?`<h3>Documentos de la cadena</h3>${tabla([{t:'Documento'},{t:'Número'},{t:'Detalle'}],z.documentos.map(d=>[esc(d[0]),esc(d[1]),esc(d[2]||'')]))}`:''}
    <h3>Línea de tiempo</h3>${z.pasos.length?`<ol class="linea-tiempo">${z.pasos.map(p=>`<li class="n-${esc(p.nivel)}"><time>${fecha(p.fecha)}</time><div><p><b>${esc(p.agente)}</b>${p.para?` → <b>${esc(p.para)}</b>`:''} ${esc(p.titulo)}</p>${p.detalle?`<small>${esc(p.detalle)}</small>`:''}${p.actor?`<small> · ${esc(p.actor)}</small>`:''}</div></li>`).join('')}</ol>`:'<p class="vacio">Sin registros asociados todavía.</p>'}
    <button class="boton suave" data-ui="a0traza:">Cerrar</button></section>`;
}
function procesos(v,ui){
  const P=v.torre.procesos,act=ui.a0tipo||'pedido',lista=P[act]||[];
  return `<div class="chips">${TIPOS.map(([k,t])=>`<button class="chip ${k===act?'sel':''}" data-ui="a0tipo:${k}" aria-pressed="${k===act}">${esc(t)} <small>${(P[k]||[]).length}</small></button>`).join('')}</div>
    ${trazaHtml(v,ui)}
    ${sec(TIPOS.find(x=>x[0]===act)[1],tabla([{t:'Proceso'},{t:'Estado'},{t:'Detalle'},{t:'Fecha'},{t:'Monto',n:1},{t:''}],lista.map(p=>[esc(p.titulo)+(p.auto?' <span class="chip-sim">auto</span>':''),estado(p.estado),esc(p.detalle),fecha(p.fecha),p.monto===null||p.monto===undefined?'—':soles(p.monto),ver(p.tipo,p.id)]),{vacio:'Todavía no hay procesos de este tipo.'}),'Se muestran los 25 más recientes. Elige uno para ver su trazabilidad completa.')}`;
}

// ---------- Pedidos en curso: cada pedido, su fase, su avance, lo que sigue y cómo rinde ----------
const FASES=['Cotización','Producción','Almacén','Despacho y ruta','Por cobrar','Cerrado'];
const TONO={mal:'mal',aviso:'aviso',bien:'bien'},SALUD={mal:'Requiere atención',aviso:'Con observaciones',bien:'En curso normal'};
const hm=t=>String(t||'').slice(11,16),dia=t=>String(t||'').slice(0,10);
const ESTADO_ENT={PENDIENTE:'Pendiente',PROGRAMADA:'Programada',PREPARANDO:'En preparación',LISTA:'Lista para despacho',EN_RUTA:'En ruta',ENTREGADA:'Entregada',ENTREGA_PARCIAL:'Entrega parcial',RECHAZADA:'Rechazada'};
// Registros del pedido agrupados por día, con la hora de cada uno.
function bitacoraAgrupada(v,lista,vacio){
  if(!lista.length)return `<p class="vacio">${esc(vacio)}</p>`;
  const grupos=new Map();for(const e of lista)(grupos.get(e.fecha)||grupos.set(e.fecha,[]).get(e.fecha)).push(e);
  const nombre=id=>v.agentes.find(a=>a.id===id)?.nombre||id;
  return [...grupos].map(([f,es])=>`<section class="bit-dia"><h4>${fecha(f)} <small>${es.length} registro${es.length>1?'s':''}</small></h4><ol class="bit-lista">${es.map(e=>`<li class="n-${esc(e.nivel)}"><time>${e.min!=null?`${String(Math.floor(e.min/60)%24).padStart(2,'0')}:${String(e.min%60).padStart(2,'0')}`:'—'}</time><div><p><b title="${esc(nombre(e.agente))}">${esc(e.agente)}</b>${e.para?` → <b title="${esc(nombre(e.para))}">${esc(e.para)}</b>`:''} ${esc(e.titulo)}</p>${e.detalle?`<small>${esc(e.detalle)}</small>`:''}</div></li>`).join('')}</ol></section>`).join('');
}
function detallePedido(v,f){
  const i=f.indicadores,ev=v.eventos.filter(e=>e.caso===f.caso).slice().reverse();
  return `<section class="ped-detalle"><header><h3>${esc(f.pedido||f.caso)} <small>${esc(f.cliente)} · ${esc(f.caso)}</small></h3><div class="en-linea">${ver('pedido',f.caso,'Trazabilidad completa')}<button class="boton chico claro" data-ui="a0ped:${esc(f.caso)}">Cerrar</button></div></header>
    ${cifras([['Fase',f.fase,`avance ${f.avance} %`,TONO[f.salud]],['Entregas',`${i.entregadas} de ${i.entregas}`,i.entregadas?`${i.aTiempo} a tiempo · ${i.completas} completas`:'aún ninguna recibida'],
      ['Cajas',`${num(i.cajasEntregadas)} de ${num(i.cajasPedidas)}`,'recibidas / pedidas'],['Ciclo',i.ciclo!=null?`${i.ciclo} días`:'—','del pedido a la última entrega'],
      ['Cobro',i.facturado?soles(i.saldo):'—',i.facturado?`saldo de ${soles(i.facturado)} facturado${i.vencida?' · vencido':''}`:(f.pago==='CREDITO'?'a crédito':'se factura al entregar'),i.vencida?'mal':'']])}
    ${f.motivo?`<p class="maq-aviso mal">${esc(f.motivo)}.</p>`:''}
    <div class="ped-cols"><div><h4>Recorrido del pedido</h4>${f.hitos.length?`<ol class="ped-hitos">${f.hitos.map(h=>`<li class="${h.hecho?'hecho':''}"><span class="punto"></span><div><b>${esc(h.paso)}</b> <small>${esc(dia(h.hora)===v.hoy?hm(h.hora):`${fecha(dia(h.hora))} ${hm(h.hora)}`)}</small><p>${esc(h.titulo)}</p></div></li>`).join('')}</ol>`:'<p class="vacio">Todavía es una cotización: el recorrido empieza al registrar el pedido.</p>'}</div>
      <div><h4>Entregas</h4>${tabla([{t:'#'},{t:'Fecha'},{t:'Cajas',n:1},{t:'Estado'},{t:'Camión / guía'}],f.entregas.map(e=>[e.n,fecha(e.fecha),num(e.cajas),`${esc(ESTADO_ENT[e.estado]||e.estado)}${e.hora?`<br><small>recibida ${esc(e.hora)}${e.aTiempo===false?' · fuera de ventana':''}</small>`:''}`,`${esc(e.vehiculo||'—')}${e.guia?`<br><small>${esc(e.guia)}</small>`:''}`]),{vacio:'Sin entregas registradas.'})}
        <h4>Bitácora del pedido</h4>${bitacoraAgrupada(v,ev,'Sin registros recientes de este pedido.')}</div></div></section>`;
}
function pedidos(v,ui){
  const S=v.seguimiento;if(!S)return '<p class="vacio">Sin datos de seguimiento.</p>';
  const k=S.kpi,fase=ui.a0fase||'',lista=S.filas.filter(f=>!fase||f.fase===fase),sel=S.filas.find(f=>f.caso===ui.a0ped);
  return `${cifras([['Pedidos en curso',k.pedidos,`${k.cotizando} cotizaciones abiertas`],['Requieren atención',k.enRiesgo,k.enRiesgo?'atrasos, bloqueos o deuda vencida':'ninguno',k.enRiesgo?'mal':'bien'],
      ['Entregas a tiempo',k.otif!=null?`${k.otif} %`:'—',k.entregadas?`de ${k.entregadas} entregas recibidas`:'aún sin entregas',k.otif!=null&&k.otif<90?'aviso':'bien'],
      ['Entregas completas',k.completas!=null?`${k.completas} %`:'—',k.fillRate!=null?`fill rate ${k.fillRate} %`:''],['Ciclo promedio',k.ciclo!=null?`${k.ciclo} días`:'—','del pedido a la entrega'],['Por cobrar',soles(k.porCobrar),'de estos pedidos']])}
    <div class="chips"><button class="chip ${fase?'':'sel'}" data-ui="a0fase:" data-fijo>Todas <small>${S.total}</small></button>${FASES.map(x=>`<button class="chip ${fase===x?'sel':''}" data-ui="a0fase:${esc(x)}" data-fijo aria-pressed="${fase===x}">${esc(x)} <small>${S.porFase[x]||0}</small></button>`).join('')}</div>
    ${sel?detallePedido(v,sel):''}
    ${sec(fase?`Pedidos en ${fase.toLowerCase()}`:'Todos los pedidos',tabla([{t:'Pedido'},{t:'Cliente'},{t:'Fase'},{t:'Avance'},{t:'Lo siguiente'},{t:'Entregas',n:1},{t:'Estado'}],
      lista.map(f=>[`<button class="enlace-doc" data-ui="a0ped:${esc(f.caso)}">${esc(f.pedido||f.caso)}</button>${f.clienteId==='CLI-LA-001'?' <span class="chip-sim">prueba</span>':''}`,esc(f.cliente),esc(f.fase),
        `<div class="op-avance">${medidor(f.avance,100,{etiqueta:`Avance ${f.avance} %`,tono:f.salud==='mal'?'mal':f.avance>=100?'bien':'info'})}<b>${f.avance} %</b></div>`,
        f.siguiente?`${esc(f.siguiente.paso)}<br><small>${esc(dia(f.siguiente.hora)===v.hoy?hm(f.siguiente.hora):`${fecha(dia(f.siguiente.hora))} ${hm(f.siguiente.hora)}`)}</small>`:'—',
        `${f.indicadores.entregadas}/${f.indicadores.entregas}`,estado(f.salud==='mal'?'RECHAZADA':f.salud==='aviso'?'EN_INSPECCION':'ACEPTADA',f.motivo||SALUD[f.salud])]),{vacio:'No hay pedidos en esta fase.'}),
      'Elige un pedido para ver su recorrido (producción, almacén, despacho, ruta, entrega y cobro), sus entregas y su bitácora por día.')}`;
}

// ---------- 4. Incidencias y soluciones ----------
function lineaEstados(i){
  const hechos=new Set(i.hitos.map(h=>h.estado)),orden=['DETECTADO','EN_EVALUACION','SOLUCION_SELECCIONADA','RECURSOS_COMPROMETIDOS','EN_EJECUCION','RESUELTO','CERRADO'];
  const lista=hechos.has('SIN_SOLUCION_FACTIBLE')?[...orden.slice(0,5),'SIN_SOLUCION_FACTIBLE',...orden.slice(5)]:orden;
  return `<ol class="estados-inc" aria-label="Línea de estados">${lista.map(e=>{const h=i.hitos.find(x=>x.estado===e);
    return `<li class="${h?'hecho':''} ${i.estado===e?'actual':''} ${e==='SIN_SOLUCION_FACTIBLE'?'sinsol':''}"><span class="punto"></span><b>${esc(ETIQ[e])}</b>${h?`<small>${fecha(h.fecha)}</small><small>${esc(h.detalle||'')}</small>`:'<small>pendiente</small>'}</li>`;}).join('')}</ol>`;
}
function detalleInc(v,i){
  return `<section class="expediente"><h3>${esc(i.id)}: ${esc(i.nombre)}</h3>
    <p class="nota">${esc(i.estado==='RESUELTO'||i.estado==='CERRADO'?'La incidencia se resolvió porque todos sus hechos quedaron resueltos, no porque exista una propuesta.':'Una propuesta no cuenta como resolución: la incidencia sigue abierta hasta que sus hechos se cierran.')}</p>
    ${lineaEstados(i)}
    ${tabla([{t:'Hecho'},{t:'Agente'},{t:'Qué pasó'},{t:'Estado'}],i.hechos.map(h=>[esc(h.id),esc(h.agenteNombre),`${esc(h.titulo)}<br><small>${esc(h.detalle||'')}</small>`,estado(h.estado==='RESUELTO'?'CERRADO':'PENDIENTE',h.estado==='RESUELTO'?'Resuelto':'Abierto')]))}
    ${i.omitidas.length?`<p class="nota">No elegibles con el estado actual (no se inventaron recursos): ${esc(i.omitidas.join('; '))}.</p>`:''}
    <div class="dos"><div><h4>Evaluaciones de los módulos</h4>${i.evaluaciones.length?`<ul class="lista-simple">${i.evaluaciones.map(e=>`<li><b>${esc(e.agente)}</b> ${esc(e.titulo)}</li>`).join('')}</ul>`:'<p class="vacio">Aún sin evaluaciones.</p>'}</div>
      <div><h4>Soluciones ejecutadas</h4>${i.soluciones.length?`<ul class="lista-simple">${i.soluciones.map(e=>`<li><b>${esc(e.agente)}</b> ${esc(e.titulo)}</li>`).join('')}</ul>`:'<p class="vacio">Aún no hay una solución ejecutada.</p>'}</div></div>
    ${i.descartadas.length?`<h4>Alternativas descartadas o bloqueos</h4><ul class="lista-simple">${i.descartadas.map(e=>`<li><b>${esc(e.agente)}</b> ${esc(e.titulo)}: ${esc(e.detalle||'')}</li>`).join('')}</ul>`:''}
    ${cifras([['Costo registrado',soles(i.costo.registrado),i.costo.nota],['Gastos de terceros',soles(i.costo.gastos)],['Compras nuevas',soles(i.costo.compras)],['Resultado efectivo',i.resultado||'En curso']])}
    </section>`;
}
function incidencias(v,ui){
  const I=v.torre.incidencias,sel=I.combinadas.find(x=>x.id===ui.a0inc)||I.combinadas[0];
  return `${sec('Simular',`<p class="nota-panel">Provoca varios hechos a la vez con datos reales. Los módulos responden con sus propias reglas; Orquestación solo coordina y registra. Un componente que hoy no es posible se omite.</p>
      <ul class="menu-sim combos">${I.menu.map(c=>`<li><button class="boton ${c.id==='aleatoria'?'':'suave'}" data-combo="${esc(c.id)}" ${c.elegible?'':'disabled'}>${esc(c.nombre)}</button>
        ${c.partes.length?`<small>${c.partes.map(p=>`${p.ok?'✔':'✖'} ${esc(p.agenteNombre)}${p.ok?'':` (${esc(p.falta||'no disponible')})`}`).join(' · ')}</small>`:'<small>Elige al azar 2 o 3 hechos posibles hoy, de agentes distintos.</small>'}</li>`).join('')}</ul>`)}
    ${I.combinadas.length?`<div class="chips">${I.combinadas.map(i=>`<button class="chip ${sel&&i.id===sel.id?'sel':''}" data-ui="a0inc:${esc(i.id)}">${esc(i.id)} · ${esc(ETIQ[i.estado])}</button>`).join('')}</div>${sel?detalleInc(v,sel):''}`:'<p class="vacio">Todavía no hay incidencias combinadas.</p>'}
    ${sec('Hechos simulados desde un solo agente',tabla([{t:'Código'},{t:'Fecha'},{t:'Agente'},{t:'Qué pasó'},{t:'Estado'}],I.sueltas.slice(0,15).map(x=>[esc(x.id),fecha(x.fecha),esc(x.agenteNombre),`${esc(x.titulo)}<br><small>${esc(x.detalle||'')}</small>`,estado(x.estado==='RESUELTO'?'CERRADO':'PENDIENTE',ETIQ[x.estado])]),{vacio:'Ninguno todavía. Cada agente tiene su botón «Simular un hecho».'}))}`;
}

// ---------- 5. Decisiones ----------
function decisiones(v){
  const D=v.torre.decisiones;
  return `${sec('Decisiones empresariales',tabla([{t:'Fecha'},{t:'Agente'},{t:'Decisión'},{t:'Quién'},{t:'Justificación'},{t:''}],D.decisiones.slice(0,40).map(d=>[fecha(d.fecha),esc(d.agente),`${esc(d.titulo)}<br><small>${esc(d.detalle||'')}</small>`,esc(d.actor||'Regla automática'),esc(d.regla||''),d.caso?ver('pedido',d.caso,'Caso'):'']),{vacio:'Todavía no hay decisiones registradas.'}),'Cada decisión conserva quién la tomó (una persona o la regla que la aplicó), su justificación y el caso asociado.')}
    ${sec('Decisiones de personas (controles)',tabla([{t:'Control'},{t:'Estado'},{t:'Quién decidió'},{t:'Detalle'}],D.aprobaciones.map(a=>[esc(a.titulo),estado(a.estado),esc(a.actor||''),esc(a.detalle||'')]),{vacio:'Ninguna decisión de personas todavía.'}))}`;
}

// ---------- 6. Historial y documentos ----------
function historial(v,ui){
  const fin=['CERRADO','ENTREGADA','PAGADA','APLICADO','RECIBIDA','TERMINADO','FACTURADA','COBRADA'];
  const terminados=['pedido','compra','op','factura'].flatMap(t=>(v.torre.procesos[t]||[]).filter(p=>fin.includes(p.estado)).slice(0,6));
  return `${sec('Eventos recientes',sucesos(relevantes(v.eventos).slice(-30).reverse(),v.agentes,'Todavía no hay eventos.'))}
    ${sec('Procesos terminados',tabla([{t:'Proceso'},{t:'Estado'},{t:'Fecha'},{t:''}],terminados.map(p=>[esc(p.titulo),estado(p.estado),fecha(p.fecha),ver(p.tipo,p.id,'Expediente')]),{vacio:'Aún no terminó ningún proceso.'}))}
    ${sec('Expedientes de incidencias',tabla([{t:'Código'},{t:'Incidencia'},{t:'Estado'},{t:'Costo'}],v.torre.incidencias.combinadas.map(i=>[`<button class="enlace-doc" data-tab="agA0:incidencias" data-ui="a0inc:${esc(i.id)}">${esc(i.id)}</button>`,esc(i.nombre),esc(ETIQ[i.estado]),soles(i.costo.registrado)]),{vacio:'Sin incidencias combinadas.'}))}
    ${sec('Documentos',tabDocumentos(v,ui,'A0'))}`;
}

// ---------- 7. Asistente ----------
const EJEMPLOS=['¿Cuánto dinero tenemos disponible?','¿Qué facturas están pendientes?','¿Qué pedidos están en riesgo?','¿Qué productos son más rentables?','¿Por qué disminuyó la rentabilidad?','¿Qué sucedería si aumenta la demanda?','¿Por qué no se compró una máquina nueva?'];
const REF_TRAZA={pedido:'pedido',op:'op',compra:'compra',factura:'factura'};
function asistente(v,ui){
  const r=ui.consulta;
  return `${sec('Pregunta a la empresa',`<p class="nota-panel">Respuestas verificables: cada dato sale de un registro (documento, fecha, valor). Si falta información, te lo digo; no invento.</p>
    <form class="en-linea" data-forma="consulta"><label class="oculto" for="q-asistente">Pregunta</label><input id="q-asistente" name="pregunta" type="text" maxlength="300" placeholder="Ej.: ¿Qué pedidos están en riesgo?" value="${esc(ui.pregunta||'')}" autocomplete="off"><button class="boton" ${ui.consultando?'disabled':''}>${ui.consultando?'Consultando…':'Preguntar'}</button></form>
    <div class="chips">${EJEMPLOS.map(x=>`<button class="chip" data-ejemplo="${esc(x)}">${esc(x)}</button>`).join('')}</div>`)}
    ${r?`<section class="respuesta"><h2>${esc(r.titulo)}</h2><p class="nota">Consultado el ${fecha(r.fecha)}</p>
      ${r.hechos.length?`<ul class="lista-simple">${r.hechos.map(h=>`<li>${esc(h)}</li>`).join('')}</ul>`:''}
      ${r.limite?`<p class="nota aviso"><strong>Límite de la respuesta:</strong> ${esc(r.limite)}</p>`:''}
      ${r.refs?.length?`<h3>Referencias</h3><div class="chips">${r.refs.map(x=>REF_TRAZA[x.tipo]?`<button class="chip" data-traza="${esc(x.tipo)}:${esc(x.id)}" data-tab="agA0:procesos">${esc(x.id)}${x.fecha?` · ${fecha(x.fecha)}`:''}</button>`:`<span class="chip">${esc(x.tipo)} ${esc(x.id)}${x.valor!==undefined?` · ${num(x.valor)}`:''}</span>`).join('')}</div>`:''}
      ${r.ejemplos?.length?`<h3>Puedes preguntar</h3><div class="chips">${r.ejemplos.map(x=>`<button class="chip" data-ejemplo="${esc(x)}">${esc(x)}</button>`).join('')}</div>`:''}</section>`:''}`;
}

export function panelOrquestacion(v,ui,operacion){
  const T=nav(ui);
  const cuerpo={general:()=>general(v),pedidos:()=>pedidos(v,ui),flujo:()=>flujo(v,ui),procesos:()=>procesos(v,ui),incidencias:()=>incidencias(v,ui),decisiones:()=>decisiones(v),historial:()=>historial(v,ui),asistente:()=>asistente(v,ui),operacion:()=>operacion}[T.act]();
  return `${T.html}${cuerpo}`;
}
