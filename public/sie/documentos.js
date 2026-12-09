// Documentos e historial de cada agente. Los documentos salen del estado del negocio: ninguno se escribe a mano.
import {esc,tabla,fecha,estado,sucesos} from './ui.js';
import {relevantes} from './comun.js';

const TIPOS_DOC=['','Cotización','Pedido','Orden de producción','Orden de compra','Recepción de compra','Ingreso de lote','Lista de picking','Guía de remisión','Acta de recepción','Factura','Factura de proveedor','Certificado de calidad','Orden de mantenimiento'];
const deAgente=(v,id)=>id==='A0'?v.docs:v.docs.filter(d=>d.agente===id||(id==='A4'&&d.tipo==='Guía de remisión'));

export function tabDocumentos(v,ui,id){
  const todos=deAgente(v,id);
  if(!todos.length)return '<p class="vacio">Este agente todavía no generó documentos.</p>';
  const q=(ui.busqDoc||'').trim().toLowerCase(),tipo=ui.tipoDoc||'';
  const tipos=[...new Set(todos.map(d=>d.tipo))];
  const lista=todos.filter(d=>(!tipo||d.tipo===tipo)&&(!q||[d.id,d.tipo,d.titulo,d.estado,d.caso].join(' ').toLowerCase().includes(q)));
  const ver=ui.todo?lista:lista.slice(0,40);
  const filtros=`<div class="filtros"><label>Buscar<input type="search" data-filtro="busqDoc" value="${esc(ui.busqDoc||'')}" placeholder="Número, caso o estado"></label>${tipos.length>1?`<label>Tipo<select data-filtro="tipoDoc"><option value="">Todos</option>${tipos.map(t=>`<option ${t===tipo?'selected':''}>${esc(t)}</option>`).join('')}</select></label>`:''}</div>`;
  return `${filtros}${tabla([{t:'Número'},{t:'Documento'},{t:'Fecha'},{t:'Detalle'},{t:'Estado'}],
    ver.map(d=>[`<button type="button" class="enlace-doc" data-doc="${esc(d.id)}">${esc(d.id)}</button>`,esc(d.tipo)+(d.deSimulacion?' <span class="chip-sim">simulado</span>':''),fecha(d.fecha),esc(d.titulo),estado(String(d.estado).replaceAll(' ','_'))]),{vacio:'Ningún documento coincide con la búsqueda.'})}
    ${lista.length>40&&!ui.todo?`<button class="boton suave" data-todo>Ver los ${lista.length} documentos</button>`:''}`;
}

export function tabHistorial(v,ui,id){
  const inc=(id==='A0'?v.incidentes:v.incidentes.filter(i=>i.agente===id)).slice(0,ui.todo?120:10);
  const eventos=relevantes(v.eventos.filter(e=>id==='A0'||e.agente===id)).reverse();
  return `${inc.length?`<section><h2>Incidentes</h2>${tabla([{t:'Fecha'},{t:'Qué pasó'},{t:'Origen'},{t:'Estado'}],
      inc.map(i=>[fecha(i.fecha),esc(i.titulo)+(i.detalle?`<br><small>${esc(i.detalle)}</small>`:''),i.origen==='SIMULADO'?`<span class="chip-sim">simulado</span> <small>${esc(i.id)}${i.severidad?` · ${esc(i.severidad)}`:''}</small>`:'Operación',
        i.estado==='ABIERTO'?estado('PENDIENTE','Abierto'):i.estado==='RESUELTO'?estado('CERRADO','Resuelto'):'<small>Registrado</small>']))}</section>`:''}
    <section><h2>Registros</h2>${sucesos(eventos.slice(0,ui.todo?200:12),v.agentes,'Este agente todavía no actuó.')}
      ${eventos.length>12&&!ui.todo?`<button class="boton suave" data-todo>Ver los ${eventos.length} registros</button>`:''}</section>`;
}

// Documento abierto en la hoja lateral, con los que lo respaldan.
export function visorDocumento(v,d){
  const rel=(d.rel||[]).map(i=>v.docs.find(x=>x.id===i)).filter(Boolean);
  return `<div class="visor"><header><div><p class="visor-tipo">${esc(d.tipo)}</p><h2 id="hojaTitulo" class="visor-id">${esc(d.id)}</h2></div>
      <button type="button" class="cerrar" data-cerrar aria-label="Cerrar">✕</button></header>
    <div class="hoja-cuerpo"><p class="sello">${esc(d.marca)}</p>
      <p class="visor-sub">${esc(d.titulo)} · ${fecha(d.fecha)} · ${estado(String(d.estado).replaceAll(' ','_'))}${d.caso?` · ${esc(d.caso)}`:''}</p>
      ${d.filas?.length?`<dl class="visor-datos">${d.filas.map(([k,x])=>`<div><dt>${esc(k)}</dt><dd>${esc(x)}</dd></div>`).join('')}</dl>`:''}
      ${d.tabla?tabla(d.tabla.cols.map(t=>({t})),d.tabla.filas.map(f=>f.map(c=>esc(Array.isArray(c)?c.join(' · '):c)))):''}
      ${rel.length?`<section><h3>Respaldado por</h3><ul class="visor-rel">${rel.map(r=>`<li><button type="button" class="enlace-doc" data-doc="${esc(r.id)}">${esc(r.id)}</button> <span>${esc(r.tipo)}</span></li>`).join('')}</ul></section>`:''}
      ${(v.docs.filter(x=>(x.rel||[]).includes(d.id))).length?`<section><h3>Sustenta a</h3><ul class="visor-rel">${v.docs.filter(x=>(x.rel||[]).includes(d.id)).map(r=>`<li><button type="button" class="enlace-doc" data-doc="${esc(r.id)}">${esc(r.id)}</button> <span>${esc(r.tipo)}</span></li>`).join('')}</ul></section>`:''}
    <p><button type="button" class="boton suave chico" data-doc-bajar="${esc(d.id)}">Descargar</button></p>
    </div></div>`;
}

// Archivo imprimible (se guarda como HTML y se puede imprimir a PDF).
export function documentoImprimible(v,d){
  const rel=(d.rel||[]).join(', ');
  const fila=(k,x)=>`<tr><th>${esc(k)}</th><td>${esc(x)}</td></tr>`;
  return `<!doctype html><html lang="es"><meta charset="utf-8"><title>${esc(d.id)}</title><style>body{font:15px/1.5 system-ui,sans-serif;max-width:720px;margin:32px auto;color:#14213d}h1{font-size:22px;margin:0}.sello{border:2px dashed #a72224;color:#a72224;display:inline-block;padding:4px 10px;font-weight:700;margin:12px 0}table{border-collapse:collapse;width:100%;margin:12px 0}th,td{border-bottom:1px solid #dde4f1;padding:6px 8px;text-align:left}th{color:#55617c;font-weight:600;width:34%}small{color:#55617c}</style><body><small>${esc(d.tipo)}</small><h1>${esc(d.id)}</h1><div class="sello">${esc(d.marca)}</div><p>${esc(d.titulo)} · ${esc(d.fecha)} · ${esc(d.estado)}${d.caso?` · ${esc(d.caso)}`:''}</p><table>${(d.filas||[]).map(([k,x])=>fila(k,x)).join('')}</table>${d.tabla?`<table><thead><tr>${d.tabla.cols.map(c=>`<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${d.tabla.filas.map(f=>`<tr>${f.map(c=>`<td>${esc(Array.isArray(c)?c.join(' · '):c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`:''}${rel?`<p><small>Respaldado por: ${esc(rel)}</small></p>`:''}</body></html>`;
}
