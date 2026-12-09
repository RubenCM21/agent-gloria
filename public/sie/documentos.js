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

// Vista previa: el mismo archivo que se descarga, dentro de una hoja, para revisarlo antes de bajarlo o imprimirlo.
export function visorDocumento(v,d){
  const lista=v.docs||[];
  const rel=(d.rel||[]).map(i=>lista.find(x=>x.id===i)).filter(Boolean);
  const sust=lista.filter(x=>(x.rel||[]).includes(d.id));
  const enlaces=l=>l.map(r=>`<li><button type="button" class="enlace-doc" data-doc="${esc(r.id)}">${esc(r.id)}</button> <span>${esc(r.tipo)}</span></li>`).join('');
  return `<div class="visor visor-previa"><header><div><p class="visor-tipo">Vista previa · ${esc(d.tipo)}</p><h2 id="hojaTitulo" class="visor-id">${esc(d.id)}</h2></div>
      <button type="button" class="cerrar" data-cerrar aria-label="Cerrar">✕</button></header>
    <div class="hoja-cuerpo">
      <p class="previa-nota">Así quedará el archivo. Revisa que los datos estén conformes y recién entonces descárgalo o imprímelo.</p>
      <iframe class="previa-hoja" title="Vista previa de ${esc(d.id)}" sandbox="allow-same-origin allow-modals" srcdoc="${esc(documentoImprimible(v,d))}"></iframe>
      <div class="previa-acciones"><button type="button" class="boton" data-doc-bajar="${esc(d.id)}">Descargar</button><button type="button" class="boton suave" data-doc-imprimir>Imprimir o guardar en PDF</button></div>
      ${rel.length?`<section><h3>Respaldado por</h3><ul class="visor-rel">${enlaces(rel)}</ul></section>`:''}
      ${sust.length?`<section><h3>Sustenta a</h3><ul class="visor-rel">${enlaces(sust)}</ul></section>`:''}
    </div></div>`;
}

const TITULO_DOC={'Guía de remisión':'Guía de remisión electrónica · remitente','Factura':'Factura electrónica','Comprobante de anticipo':'Comprobante de anticipo','Cotización':'Cotización','Pedido':'Pedido de venta','Acta de recepción':'Acta de recepción de mercadería','Lista de picking':'Lista de picking','Orden de producción':'Orden de producción','Orden de compra':'Orden de compra','Certificado de calidad':'Certificado de calidad','Ingreso de lote':'Ingreso de lote al almacén'};
const FIRMAS={'Guía de remisión':['Despachado por (almacén)','Conductor','Recibido por (cliente)'],'Acta de recepción':['Entregado por (conductor)','Recibido por (cliente)'],'Lista de picking':['Operario','Verificador'],'Orden de compra':['Abastecimiento','Proveedor'],'Certificado de calidad':['Analista de laboratorio','Jefe de Calidad'],'Ingreso de lote':['Almacén','Calidad']};

// Archivo imprimible (se guarda como HTML y se puede imprimir a PDF). Todos los datos se escapan antes de insertarse.
export function documentoImprimible(v,d){
  const rel=(d.rel||[]).join(', ');
  const filas=d.filas||[];
  const celda=c=>esc(Array.isArray(c)?c.join(' · '):c);
  const numerica=(i)=>d.tabla.filas.every(f=>/^[\sS/$.,0-9-]+$/.test(String(f[i]??'')));
  const firmas=FIRMAS[d.tipo]||[];
  const css=`@page{size:A4;margin:14mm}*{box-sizing:border-box}body{margin:0;font:13px/1.45 system-ui,-apple-system,'Segoe UI',sans-serif;color:#14213d;background:#fff}
  .hoja{position:relative;max-width:760px;margin:0 auto;padding:26px 30px 22px;overflow:hidden}
  .marca{position:absolute;left:50%;top:46%;transform:translate(-50%,-50%) rotate(-24deg);font:800 54px/1 system-ui,sans-serif;color:rgba(167,34,36,.09);white-space:nowrap;letter-spacing:2px;pointer-events:none}
  .cab{display:flex;justify-content:space-between;gap:20px;align-items:flex-start;border-bottom:3px solid #0f2763;padding-bottom:12px}
  .emisor b{font:900 24px Georgia,serif;color:#152b61;letter-spacing:-1px}.emisor small{display:block;color:#55617c}
  .caja{border:2px solid #0f2763;border-radius:6px;padding:8px 14px;text-align:center;min-width:210px}.caja small{display:block;color:#55617c;font-weight:600}.caja strong{display:block;font-size:17px;color:#0f2763;margin-top:2px}
  h1{font-size:15px;margin:16px 0 2px;color:#0f2763}.sub{color:#55617c;margin:0 0 10px}
  .sello{display:inline-block;border:2px dashed #a72224;color:#a72224;padding:3px 10px;font-weight:700;font-size:12px;margin:2px 0 12px}
  .datos{display:grid;grid-template-columns:1fr 1fr;gap:0;border:1px solid #c9d3e6;border-radius:6px;margin:6px 0 14px}
  .datos div{padding:6px 10px;border-bottom:1px solid #e3e9f4}.datos div:nth-child(odd){border-right:1px solid #e3e9f4}.datos dt{font-size:11px;color:#55617c;font-weight:600;margin:0}.datos dd{margin:1px 0 0;font-weight:600}
  table{border-collapse:collapse;width:100%;margin:6px 0 14px}th,td{padding:6px 9px;text-align:left;border-bottom:1px solid #dde4f1}thead th{background:#eef3fb;color:#33436b;font-size:12px}td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}
  .firmas{display:flex;gap:26px;margin-top:38px}.firmas div{flex:1;border-top:1px solid #55617c;padding-top:4px;text-align:center;font-size:11.5px;color:#55617c}
  .pie{margin-top:22px;padding-top:8px;border-top:1px solid #dde4f1;font-size:11px;color:#55617c}`;
  const cuerpo=`<div class="hoja"><div class="marca">SIMULADO</div>
    <div class="cab"><div class="emisor"><b>GLORIA</b><small>Gloria S.A. (ficticio) · RUC 20000000001 (ficticio)</small><small>Prototipo académico UNI · GE703 Grupo 6</small></div>
      <div class="caja"><small>${esc(TITULO_DOC[d.tipo]||d.tipo)}</small><strong>${esc(d.id)}</strong><small>${esc(d.fecha||'')}${d.caso?` · ${esc(d.caso)}`:''}</small></div></div>
    <h1>${esc(d.titulo)}</h1><p class="sub">Estado: ${esc(String(d.estado).replaceAll('_',' ').toLowerCase())}</p><div class="sello">${esc(d.marca)}</div>
    ${filas.length?`<dl class="datos">${filas.map(([k,x])=>`<div><dt>${esc(k)}</dt><dd>${esc(x)}</dd></div>`).join('')}</dl>`:''}
    ${d.tabla?`<table><thead><tr>${d.tabla.cols.map((c,i)=>`<th class="${numerica(i)?'n':''}">${esc(c)}</th>`).join('')}</tr></thead><tbody>${d.tabla.filas.map(f=>`<tr>${f.map((c,i)=>`<td class="${numerica(i)?'n':''}">${celda(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`:''}
    ${firmas.length?`<div class="firmas">${firmas.map(x=>`<div>${esc(x)}</div>`).join('')}</div>`:''}
    <div class="pie">${rel?`Documentos que lo respaldan: ${esc(rel)}. `:''}Documento generado por el Centro SIE a partir del estado del negocio. Datos sintéticos, sin validez tributaria ni legal.</div></div>`;
  return `<!doctype html><html lang="es"><meta charset="utf-8"><title>${esc(d.id)}</title><style>${css}</style><body>${cuerpo}</body></html>`;
}
