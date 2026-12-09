// Documentos e historial de cada agente. Los documentos salen del estado del negocio: ninguno se escribe a mano.
import {esc,tabla,fecha,estado,sucesos} from './ui.js';
import {relevantes} from './comun.js';

const TIPOS_DOC=['','Cotización','Pedido','Orden de producción','Orden de compra','Recepción de compra','Ingreso de lote','Lista de picking','Guía de remisión','Acta de recepción','Factura','Factura de proveedor','Certificado de calidad','Orden de mantenimiento'];
const deAgente=(v,id)=>id==='A0'?v.docs:v.docs.filter(d=>d.agente===id);

export function tabDocumentos(v,ui,id){
  const lista=deAgente(v,id);
  if(!lista.length)return '<p class="vacio">Este agente todavía no generó documentos.</p>';
  const ver=ui.todo?lista:lista.slice(0,40);
  return `${tabla([{t:'Número'},{t:'Documento'},{t:'Fecha'},{t:'Detalle'},{t:'Estado'}],
    ver.map(d=>[`<button type="button" class="enlace-doc" data-doc="${esc(d.id)}">${esc(d.id)}</button>`,esc(d.tipo)+(d.deSimulacion?' <span class="chip-sim">simulado</span>':''),fecha(d.fecha),esc(d.titulo),estado(String(d.estado).replaceAll(' ','_'))]))}
    ${lista.length>40&&!ui.todo?`<button class="boton suave" data-todo>Ver los ${lista.length} documentos</button>`:''}`;
}

export function tabHistorial(v,ui,id){
  const inc=(id==='A0'?v.incidentes:v.incidentes.filter(i=>i.agente===id)).slice(0,ui.todo?120:10);
  const eventos=relevantes(v.eventos.filter(e=>id==='A0'||e.agente===id)).reverse();
  return `${inc.length?`<section><h2>Incidentes</h2>${tabla([{t:'Fecha'},{t:'Qué pasó'},{t:'Origen'},{t:'Estado'}],
      inc.map(i=>[fecha(i.fecha),esc(i.titulo)+(i.detalle?`<br><small>${esc(i.detalle)}</small>`:''),i.origen==='SIMULADO'?`<span class="chip-sim">simulado</span> <small>${esc(i.id)}</small>`:'Operación',
        i.estado==='ABIERTO'?estado('PENDIENTE','Abierto'):i.estado==='RESUELTO'?estado('CERRADO','Resuelto'):'<small>Registrado</small>']))}</section>`:''}
    <section><h2>Registros</h2>${sucesos(eventos.slice(0,ui.todo?200:12),v.agentes,'Este agente todavía no actuó.')}
      ${eventos.length>12&&!ui.todo?`<button class="boton suave" data-todo>Ver los ${eventos.length} registros</button>`:''}</section>`;
}

// Documento abierto en la hoja lateral, con los que lo respaldan.
export function visorDocumento(v,d){
  const rel=(d.rel||[]).map(i=>v.docs.find(x=>x.id===i)).filter(Boolean);
  return `<div class="visor"><header><div><p class="visor-tipo">${esc(d.tipo)}</p><h2 id="hojaTitulo">${esc(d.id)}</h2></div>
      <button type="button" class="cerrar" data-cerrar aria-label="Cerrar">✕</button></header>
    <div class="hoja-cuerpo"><p class="sello">${esc(d.marca)}</p>
      <p class="visor-sub">${esc(d.titulo)} · ${fecha(d.fecha)} · ${estado(String(d.estado).replaceAll(' ','_'))}${d.caso?` · ${esc(d.caso)}`:''}</p>
      ${d.filas?.length?`<dl class="visor-datos">${d.filas.map(([k,x])=>`<div><dt>${esc(k)}</dt><dd>${esc(x)}</dd></div>`).join('')}</dl>`:''}
      ${d.tabla?tabla(d.tabla.cols.map(t=>({t})),d.tabla.filas.map(f=>f.map(c=>esc(Array.isArray(c)?c.join(' · '):c)))):''}
      ${rel.length?`<section><h3>Respaldado por</h3><ul class="visor-rel">${rel.map(r=>`<li><button type="button" class="enlace-doc" data-doc="${esc(r.id)}">${esc(r.id)}</button> <span>${esc(r.tipo)}</span></li>`).join('')}</ul></section>`:''}
      ${(v.docs.filter(x=>(x.rel||[]).includes(d.id))).length?`<section><h3>Sustenta a</h3><ul class="visor-rel">${v.docs.filter(x=>(x.rel||[]).includes(d.id)).map(r=>`<li><button type="button" class="enlace-doc" data-doc="${esc(r.id)}">${esc(r.id)}</button> <span>${esc(r.tipo)}</span></li>`).join('')}</ul></section>`:''}
    </div></div>`;
}
