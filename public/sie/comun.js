// Ayudas compartidas por las vistas.
import {esc,num,fecha,dplus,suma,estado,icono,soles,tabla} from './ui.js';

export const corto=(v,id)=>v.nombres?.[id]||v.productos.find(p=>p.id===id)?.corto||id;
export const lineas=(v,l)=>(l||[]).map(x=>`${num(x.cajas)} ${corto(v,x.producto)}`).join(' + ')||'—';
export const cajas=l=>suma(l,x=>x.cajas);
export const frase=(v,l)=>(l||[]).map(x=>`${num(x.cajas)} cajas de ${corto(v,x.producto)}`).join(' y ')||'sin líneas';
export const rol=(v,r)=>v.roles[r]||r;
export const nombreCliente=(v,id)=>v.clientes?.find(c=>c.id===id)?.nombre||id;
export const f=(v,iso)=>iso?`${fecha(iso)} <small>${dplus(v.d0,iso)}</small>`:'—';
export const abrirCaso=c=>c.estado==='ABIERTO';
export const relevantes=lista=>lista.filter(e=>!e.titulo.startsWith('Reloj de simulación'));
export const casoActual=(v,id)=>v.casos.find(c=>c.id===id)||[...v.casos].reverse().find(c=>abrirCaso(c)&&!c.simulado)||[...v.casos].reverse().find(c=>!c.simulado)||v.casos.at(-1)||null;
export const chipAgente=(v,id)=>`<a class="chip-agente" href="#/agente/${esc(id)}" title="${esc(v.agentes?.find(a=>a.id===id)?.nombre||id)}">${esc(id)}</a>`;
export const nombreAgente=(v,id)=>v.agentes?.find(a=>a.id===id)?.nombre||id;

// «Con qué información trabaja»: cada dato que el agente lee y de dónde viene.
export const entradas=a=>`<ul class="entradas">${(a.entradas||[]).map(([dato,fuente])=>`<li><b>${esc(dato)}</b><small>${esc(fuente)}</small></li>`).join('')}</ul>`;
export const reglas=a=>`<ul class="reglas">${(a.reglas||[]).map(r=>{const [id,...resto]=r.split(' ');return `<li><b>${esc(id)}</b> ${esc(resto.join(' '))}</li>`;}).join('')}</ul>`;
export const permisos=a=>`<div class="permisos"><div class="puede"><h3>${icono('ejecuta')}Hace solo</h3><ul>${a.puede.map(x=>`<li>${esc(x)}</li>`).join('')}</ul></div>
  <div class="propone"><h3>${icono('propone')}${a.propone.length?'Pide una decisión a una persona':'No necesita decisiones'}</h3>${a.propone.length?`<ul>${a.propone.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:'<p class="nota">Todo lo que hace es regla.</p>'}</div>
  <div class="nunca"><h3>${icono('bloquea')}Nunca</h3><ul>${a.nunca.map(x=>`<li>${esc(x)}</li>`).join('')}</ul></div></div>`;
export const unControl=(v,c)=>`<li class="${c.prioridad}"><div><p class="pendiente-titulo">${esc(c.titulo)}</p>
  <p class="pendiente-meta">${c.esControl?`<span class="chip-control">${esc(c.control)}</span> `:'<span class="chip-atencion">Atención personal</span> '}${chipAgente(v,c.agente)} Decide <strong>${esc(rol(v,c.rol))}</strong>${c.caso?`, ${esc(c.caso)}`:''}. <span class="${c.plazo<v.hoy?'mal-texto':''}">${c.plazo<v.hoy?'Venció':'Plazo'} ${fecha(c.plazo)}</span></p></div>
  <button class="boton" data-decidir="${esc(c.id)}">Decidir</button></li>`;
export const listaControles=(v,{agente=null,vacio='Nada espera a una persona aquí.'}={})=>{
  const l=v.aprobaciones.filter(a=>!agente||a.agente===agente);
  return l.length?`<ul class="pendientes">${l.map(c=>unControl(v,c)).join('')}</ul>`:`<p class="vacio">${esc(vacio)}</p>`;
};
export const barraAvance=(clave,{progreso=0}={})=>`<div class="avance" role="img" aria-label="Avance del viaje"><span data-barra="${esc(clave)}" style="width:${Math.min(100,progreso).toFixed(1)}%"></span></div>`;

// Lo único que no pueden hacer los agentes: datos que llegan de fuera (el banco, el cliente, el proveedor).
export const VERBOS={aceptar_alternativa:'Registrar la elección',responder_cambio:'Registrar la respuesta',enviar_solicitud:'Enviar al ERP',recotizar:'Emitir nueva cotización',cobrar:'Registrar el depósito',factura_proveedor:'Registrar la factura',cerrar_ot:'Cerrar la orden'};
export const externos=(v,{agente=null,caso=undefined}={})=>(v.tareas||[]).filter(t=>t.accion!=='cerrar_ot'&&(!agente||t.agente===agente)&&(caso===undefined||!t.caso||!caso||t.caso===caso));
export const listaExternos=(v,{agente=null,vacio='No se espera ningún dato de afuera.'}={})=>{
  const l=externos(v,{agente});
  return l.length?`<ul class="pendientes externos">${l.map(t=>`<li class="${t.bloqueo?'bloqueada':t.prioridad}"><div><p class="pendiente-titulo">${esc(t.titulo)}</p>
    <p class="pendiente-meta"><span class="chip-externo">Dato externo</span> ${chipAgente(v,t.agente)} Lo aporta <strong>${esc(rol(v,t.rol))}</strong>${t.caso?`, ${esc(t.caso)}`:''}. ${esc(t.bloqueo||t.detalle)}</p></div>
    <button class="boton suave" data-tarea="${esc(t.id)}">${esc(t.accion==='cobrar'?'Registrar depósito':t.accion==='aceptar_alternativa'?'Elegir':t.accion==='responder_cambio'?'Responder':'Registrar')}</button></li>`).join('')}</ul>`:`<p class="vacio">${esc(vacio)}</p>`;
};

// Evaluación del descuento: quién es el cliente, cuántos puntos tiene por criterio, hasta dónde puede llegar y qué margen deja.
export const fichaDescuento=(v,ev,q)=>{
  const aplicado=q?.descuento??ev.aplicado,r=q?.rentabilidad;
  const criterios=ev.criterios.map(c=>[esc(c.nombre),esc(c.detalle),`${c.puntos} de ${c.max}`]);
  criterios.push([`<strong>Total</strong>`,`Descuento comercial ${ev.descuentoComercial} %`,`<strong>${ev.puntos} de 100</strong>`]);
  const productos=ev.productos.map(p=>{const l=q?.lineas.find(x=>x.producto===p.producto);
    return [esc(corto(v,p.producto)),num(p.cajas),`${p.margenOriginal} %`,l?`${l.margen} %`:'—',`${p.margenMinimo} %`,`${p.maximo} %`];});
  return `<div class="ficha-desc">
    <dl class="hoja-datos"><div><dt>Cliente</dt><dd>${esc(nombreCliente(v,ev.cliente))}</dd></div><div><dt>Segmento</dt><dd>${esc(ev.segmento)}</dd></div>
      <div><dt>Pedido</dt><dd>${esc(frase(v,ev.productos))}</dd></div>
      <div><dt>Pidió</dt><dd>${ev.solicitado!=null?`${ev.solicitado} %`:'—'}</dd></div><div><dt>Aplicado</dt><dd>${aplicado} %</dd></div><div><dt>Máximo permitido</dt><dd>${ev.maximoPermitido} %</dd></div></dl>
    ${tabla([{t:'Criterio'},{t:'Lo que se midió'},{t:'Puntos',n:1}],criterios)}
    ${tabla([{t:'Producto'},{t:'Cajas',n:1},{t:'Margen sin desc.',n:1},{t:'Margen con desc.',n:1},{t:'Mínimo',n:1},{t:'Desc. máx.',n:1}],productos)}
    ${r?`<p class="nota">Rentabilidad estimada: utilidad ${soles(r.utilidad)} sobre ventas de ${soles(r.venta)} (${r.pct} %). Política ${esc(ev.politica)}.</p>`:''}</div>`;
};
