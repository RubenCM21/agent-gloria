// Pantalla de Abastecimiento (A3). Cuatro componentes: Insumos, Recetas, Acopio de leche, Compras y contrataciones.
// Solo se muestra lo que sirve para decidir: lo actual y lo próximo. Lo ya cerrado va a «Historial y documentos»; el detalle de cada insumo se abre al elegirlo.
import {esc,soles,num,fecha,icono,estado,tabla,medidor,barra} from './ui.js';
import {f} from './comun.js';

// La leche cruda no se muestra aquí (son muchos acopios al día): su compra a los ganaderos se registra en Finanzas.
const TABS=[['vivo','En vivo'],['insumos','Insumos'],['compras','Órdenes de compra'],['recetas','Recetas']];
const nav=ui=>{const act=TABS.some(t=>t[0]===(ui.tab||{}).a3)?ui.tab.a3:'vivo';
  return {act,html:`<nav class="pestanas" role="tablist" aria-label="Abastecimiento">${TABS.map(([k,t])=>`<button role="tab" data-tab="a3:${k}" aria-selected="${k===act}">${esc(t)}</button>`).join('')}</nav>`};};
const sec=(titulo,cuerpo,nota='')=>`<section><h2>${esc(titulo)}</h2>${nota?`<p class="nota-panel">${esc(nota)}</p>`:''}${cuerpo}</section>`;
const cifras=lista=>`<dl class="cifras chicas">${lista.map(([t,val,nota,tono])=>`<div class="${tono||''}"><dt>${esc(t)}</dt><dd>${esc(val)}</dd>${nota?`<p>${esc(nota)}</p>`:''}</div>`).join('')}</dl>`;
const ALERTA={BLOQUEADO:['BLOQUEADA','Bloqueado'],FALTA:['PENDIENTE','Falta reponer'],EN_EVALUACION:['PARCIAL','En evaluación']};
const ESTADO_LOTE={APTO:'Apto',EN_EVALUACION:'En evaluación',BLOQUEADO:'Bloqueado',RECHAZADO:'Rechazado'};
const sel=(ui,k)=>ui[k]||'';
const botonUi=(k,val,texto,activo)=>`<button type="button" class="boton chico ${activo?'':'claro'}" data-ui="${k}:${esc(val)}" aria-pressed="${!!activo}">${texto}</button>`;

// ---------- 0. En vivo: cada OC desde el proveedor hasta la línea de producción ----------
function tarjetaOC(v,o){
  const pasos=v.a3.enVivo.etapas.map((t,i)=>`<li class="${i<o.etapa?'hecho':i===o.etapa?'actual':''}"><span></span>${esc(t)}</li>`).join('');
  const camino=o.etapa<=1?`<div class="oc-ruta" aria-label="Avance del envío ${o.avance} %"><span class="oc-origen">${esc(o.proveedor)}</span><div class="oc-pista"><i style="width:${o.avance}%"></i><b class="oc-camion" style="left:${o.avance}%">🚚</b></div><span class="oc-destino">Planta Huachipa</span></div>
      <p class="nota">${o.etapa===0?'Espera autorización de Gerencia para salir.':`Llega ${esc(fecha(o.eta))} a las ${esc(o.llega)}${o.faltaMin!=null&&o.faltaMin<1440?` · faltan ${o.faltaMin>=60?`${Math.floor(o.faltaMin/60)} h `:''}${o.faltaMin%60} min`:''}.`}</p>`
    :o.etapa===2?`<div class="oc-insp">${medidor(o.lote.pct,100,{etiqueta:`Inspección ${o.lote.pct} %`,tono:'aviso'})}<p class="nota">Recibida en el andén ${esc(o.lote.recibido.slice(11))} · lote ${esc(o.lote.id)} · Calidad la libera a las ${esc(o.lote.hasta)}. No se usa mientras está en evaluación.</p></div>`
    :`<p class="nota">${o.lote?`Lote ${esc(o.lote.id)} ${o.lote.estado==='APTO'?'apto':esc(o.lote.estado.toLowerCase())} desde las ${esc(o.lote.hasta)}. `:''}${o.usos.length?`Ya entró a producción: ${o.usos.map(u=>`${esc(u.op)} (${num(u.cantidad)} ${esc(o.unidad)}, ${esc(u.hora)})`).join(', ')}.`:''}</p>`;
  return `<article class="oc-viva e${o.etapa}"><header><strong>${esc(o.id)}</strong> <span>${esc(o.nombre)}</span><small>${num(o.cantidad)} ${esc(o.unidad)} · ${esc(o.proveedor)}</small>${o.urgencia==='URGENTE'?'<span class="estado aviso">urgente</span>':''}</header>
    <ol class="oc-pasos">${pasos}</ol>${camino}
    ${o.proximas.length?`<p class="oc-uso">Abastece a ${o.proximas.map(p=>`<b>${esc(p.op)}</b> ${esc(fecha(p.fecha))}${p.hora?` ${esc(p.hora)}`:''}`).join(' · ')}</p>`:''}</article>`;
}
function vivo(v,ui){
  const V=v.a3.enVivo,fase=ui.a3etapa===''||ui.a3etapa===undefined?null:Number(ui.a3etapa),lista=V.ocs.filter(o=>fase===null||o.etapa===fase);
  const sub=['esperan a Gerencia',`${V.hoy} llegan hoy`,'Calidad las revisa al recibir','listas para producción','consumidas por una OP'];
  return `
    <ol class="oc-flujo">${V.etapas.map((t,i)=>`<li><button type="button" data-ui="a3etapa:${i}" class="${fase===i?'sel':''}" aria-pressed="${fase===i}"><b>${V.porEtapa[i]}</b>${esc(t)}<small>${esc(sub[i])}</small></button></li>`).join('')}</ol>
    ${fase!==null?`<p class="nota">Mostrando: ${esc(V.etapas[fase])}. <button type="button" class="boton chico claro" data-ui="a3etapa:${fase}">Ver todas</button></p>`:''}
    ${V.enLinea.length?sec('Consumiendo ahora en la línea',`<div class="oc-linea">${V.enLinea.map(x=>`<article><strong>${esc(x.op)}</strong> <small>${esc(x.producto)}</small><ul>${x.materiales.map(m=>`<li>${esc(m.nombre)} <b>${num(m.cantidad)} ${esc(m.unidad)}</b></li>`).join('')}</ul></article>`).join('')}</div>`,'Lo que cada orden en curso ya tomó del almacén de insumos.'):''}
    ${sec('Órdenes de compra en vivo',lista.length?`<div class="oc-lista">${lista.map(o=>tarjetaOC(v,o)).join('')}</div>`:'<p class="vacio">No hay órdenes en esta etapa.</p>',`Hora de la planta ${V.ahora}. Cada proveedor entrega entre las 06:00 y las 07:15; Calidad inspecciona y el material queda apto antes de que arranque la producción.`)}`;
}

// ---------- 1. Insumos ----------
function ficha(v,i){
  const F=i.ficha;
  const prov=tabla([{t:'Proveedor'},{t:'Precio',n:1},{t:'Plazo',n:1},{t:'Calidad',n:1},{t:'Cumplimiento',n:1},{t:'Capacidad',n:1},{t:''}],
    F.proveedores.map(p=>[esc(p.nombre.replace(/ \(ficticio[^)]*\)/,'')),soles(p.precio),`${p.plazoDias} d`,`${p.calidad} %`,`${p.cumplimiento} %`,num(p.capacidad),p.disponible?'':estado('BLOQUEADA',`No disponible hasta ${f(v,p.indisponibleHasta)}`)]));
  const lotes=F.lotes.length?tabla([{t:'Lote'},{t:'Recibido'},{t:'Cantidad',n:1},{t:'Estado'}],F.lotes.slice(-6).reverse().map(l=>[esc(l.id),`${f(v,l.fecha)} ${esc(l.hora||'')}`,`${num(l.cantidad)} ${esc(F.unidad)}`,estado(l.estado==='APTO'?'CUMPLIDO':l.estado==='EN_EVALUACION'?'PARCIAL':'BLOQUEADA',ESTADO_LOTE[l.estado]||l.estado)])):'<p class="vacio">Todavía no se recibió ningún lote con control de calidad.</p>';
  return `<section class="ficha-insumo"><header><h3>${esc(i.id)} · ${esc(i.nombre)}</h3><button type="button" class="boton chico claro" data-ui="a3ins:${esc(i.id)}">Cerrar</button></header>
    <dl class="mini"><div><dt>Categoría</dt><dd>${esc(i.categoria)}</dd></div><div><dt>Almacén</dt><dd>${esc(F.almacenamiento)}</dd></div><div><dt>Control de calidad</dt><dd>${F.inspeccionMin} min</dd></div><div><dt>Vida útil</dt><dd>${F.vidaUtilDias} días</dd></div><div><dt>Compra mínima</dt><dd>${num(F.minimoCompra)}</dd></div><div><dt>Máximo por entrega</dt><dd>${num(F.maxSuministro)}</dd></div></dl>
    <p class="nota">Se usa en ${F.usos.map(u=>esc(u.nombre)).join(', ')||'ninguna receta'}.</p>
    <h4>Proveedores</h4>${prov}<h4>Lotes recibidos</h4>${lotes}
    ${F.compras.length?`<h4>Órdenes</h4>${tabla([{t:'Orden'},{t:'Cantidad',n:1},{t:'Llega'},{t:'Estado'}],F.compras.map(c=>[esc(c.id),num(c.cantidad),f(v,c.eta),estado(c.estado)]))}`:''}</section>`;
}
function insumos(v,ui){
  const a=v.a3,r=a.resumen,abierto=sel(ui,'a3ins'),sel1=a.insumos.find(i=>i.id===abierto);
  return `${cifras([['Insumos',r.insumos,'sin contar la leche'],['Con alerta',r.conAlerta,r.conAlerta?'revisar abajo':'todo cubierto',r.conAlerta?'mal':'bien'],['En evaluación',r.enEvaluacion,'Calidad los revisa sola'],['Compras abiertas',r.comprasAbiertas,`${r.contratacionesVigentes} contrataciones vigentes`]])}
    ${sec('Existencias',tabla([{t:'Insumo'},{t:'Apto',n:1},{t:'Libre',n:1},{t:'Reservado',n:1},{t:'Llega'},{t:'Situación'},{t:''}],
      a.insumos.map(i=>{const [tono,txt]=ALERTA[i.alerta]||['CUMPLIDO','Cubierto'];
        return [`<strong>${esc(i.id.replace('MAT-',''))}</strong> <small>${esc(i.nombre)}</small>`,`${num(i.apta)} <small>${esc(i.unidad)}</small>`,num(i.disponible),num(i.reservada),
          i.llega?`${num(i.llega.cantidad)} el ${f(v,i.llega.eta)}`:'—',estado(tono,txt),`<button type="button" class="boton chico ${abierto===i.id?'':'claro'}" data-ui="a3ins:${esc(i.id)}" aria-expanded="${abierto===i.id}">Ficha</button>`];}),
      {vacio:'Sin insumos.'}),'Apto es lo que ya pasó el control de calidad; libre es lo que no está reservado a una orden.')}
    ${sel1?ficha(v,sel1):''}`;
}

// ---------- 2. Recetas ----------
function recetas(v,ui){
  const a=v.a3,id=sel(ui,'a3prod')||a.recetas[0]?.producto,r=a.recetas.find(x=>x.producto===id)||a.recetas[0];
  if(!r)return '<p class="vacio">Sin recetas.</p>';
  const cajas=Math.max(1,Number(ui.a3cajas)||100);
  const posibles=Math.floor(Math.min(...r.componentes.map(c=>c.libre/c.porCaja)));
  const filas=r.componentes.map(c=>`<tr data-libre="${c.libre}" data-porcaja="${c.porCaja}"><th scope="row"><strong>${esc(c.material.replace('MAT-',''))}</strong> <small>${esc(c.nombre)}</small></th>
    <td class="n">${num(c.porCaja)} <small>${esc(c.unidad)}</small></td><td class="n" data-pc="req"></td><td class="n">${num(c.libre)}</td><td class="cob"><span class="cob-barra"><i data-pc="barra"></i></span></td>
    <td data-pc="estado"></td><td><small>${esc(c.etapa)}</small></td><td><small>${c.proximas.length?c.proximas.map(p=>`${num(p.cantidad)} el ${f(v,p.llega)}`).join('<br>'):'—'}</small></td></tr>`).join('');
  return `<div class="a3-prod" role="tablist" aria-label="Producto">${a.recetas.map(x=>botonUi('a3prod',x.producto,esc(x.nombre.replace(/ \d.*$/,'')),x.producto===r.producto)).join('')}</div>
    <section class="receta" data-receta><header><h3>${esc(r.nombre)} <small>${esc(r.presentacion)} · receta ${esc(r.version)} · vigente desde ${f(v,r.vigencia)}</small></h3>
      <label class="receta-cajas">Cajas a producir <input type="number" min="1" step="10" value="${cajas}" data-a3-cajas inputmode="numeric"></label></header>
      <div class="desliza"><table class="tabla receta-tabla"><thead><tr><th>Componente</th><th class="n">Por caja</th><th class="n">Necesario</th><th class="n">Libre</th><th>Cobertura</th><th>Situación</th><th>Etapa</th><th>Llegan</th></tr></thead><tbody>${filas}</tbody></table></div>
      <p class="nota">Con lo que hay libre hoy se pueden armar <strong>${num(posibles)}</strong> cajas.${r.mermaTecnica?` Merma técnica ${esc(r.mermaTecnica)}.`:''} La misma receta usa Planeamiento y Producción.</p></section>`;
}

// ---------- 3. Acopio ----------
function acopio(v){
  const A=v.a3.acopio,T=A.totales;
  const tanques=`<div class="tanques">${A.tanques.map(t=>`<article class="tanque"><h3>${esc(t.id)} <small>${esc(t.nombre)}</small></h3>${medidor(t.pct,100,{etiqueta:`${t.pct} %`,tono:t.pct>=90?'mal':t.pct>=70?'aviso':'info'})}<p class="tq-niv"><strong>${num(t.litros)} L</strong> de ${num(t.capacidadL)} L · ${t.pct} %</p><p class="nota">${t.temperatura} °C · ${t.lotes.length} lote${t.lotes.length===1?'':'s'} apto${t.lotes.length===1?'':'s'}</p></article>`).join('')}</div>`;
  const viajes=A.viajes.length?tabla([{t:'Fecha'},{t:'Viaje'},{t:'Cisterna'},{t:'Centro'},{t:'Litros',n:1},{t:'Sale'},{t:'Llega'},{t:'Estado'}],
    A.viajes.map(x=>[f(v,x.fecha),esc(x.id),esc(x.cisterna),esc(x.centro||x.origen),x.litros?num(x.litros):'—',esc(x.sale),esc(x.llega),estado(x.estado==='EN_RUTA'?'EN_RUTA':x.estado==='RECIBIDO'?'CUMPLIDO':x.estado==='EN_INSPECCION'?'PARCIAL':'PENDIENTE',x.estado.replaceAll('_',' ').toLowerCase())])):'<p class="vacio">No hay viajes de acopio hoy ni mañana.</p>';
  const cis=tabla([{t:'Cisterna'},{t:'Capacidad',n:1},{t:'Estado'}],A.cisternas.map(c=>[`<strong>${esc(c.id)}</strong> <small>${esc(c.datos?.nombre||c.nombre||'')}</small>`,`${num(c.datos?.capacidadL||0)} L`,estado(c.estado==='OPERATIVA'?'CUMPLIDO':c.estado==='MANTENIMIENTO'?'PARCIAL':'BLOQUEADA',c.estado.toLowerCase())]));
  const centros=tabla([{t:'Centro de acopio'},{t:'En el centro',n:1},{t:'Llenado'}],A.centros.map(c=>[esc(c.nombre),`${num(c.litros)} L`,`${medidor(c.pct,100,{etiqueta:`${c.pct} %`,tono:c.pct>=90?'mal':'info'})}`]));
  return `${cifras([['Leche apta',`${num(T.aptaL)} L`,`${T.pct} % de ${num(T.capacidadL)} L`],['En inspección',`${num(T.enInspeccionL)} L`,`${A.reglas.inspeccionMin} min por cisterna`],['En los centros',`${num(T.enCentrosL)} L`,'esperando recojo'],['Espacio libre',`${num(T.espacioLibreL)} L`,'en los tanques',T.espacioLibreL<1500?'mal':'bien']])}
    ${sec('Tanques de la planta',tanques,A.ventana.activa?`Ventana de acopio activa (${A.ventana.texto}).`:`Ventana de acopio ${A.ventana.texto}.`)}
    ${A.hoy||A.manana?sec('Objetivo del acopio',cifras([A.hoy&&['Hoy',`${num(A.hoy.objetivo)} L`,`necesidad ${num(A.hoy.necesidad)} L`],A.manana&&['Mañana',`${num(A.manana.objetivo)} L`,`necesidad ${num(A.manana.necesidad)} L`]].filter(Boolean))):''}
    ${sec('Viajes de hoy y mañana',viajes,'Las cisternas y su posición se ven en la pestaña Planta 3D de Planeamiento y en el mapa de Transporte.')}
    <div class="a4-cols"><section><h2>Cisternas</h2>${cis}</section><section><h2>Centros de acopio</h2>${centros}</section></div>
    ${A.incidencias.length?sec('Incidencias recientes',tabla([{t:'Cuándo'},{t:'Qué pasó'}],A.incidencias.map(x=>[esc(`${x.fecha||''} ${x.hora||''}`.trim()),esc(x.titulo||x.detalle||x.tipo)]))):''}`;
}

// ---------- 4. Compras y contrataciones (lo actual y lo próximo) ----------
function compras(v,ui){
  const a=v.a3,lista=a.compras;
  return `${sec('En curso y próximas',tabla([{t:'Tipo'},{t:'Código'},{t:'Proveedor'},{t:'Qué'},{t:'Cantidad',n:1},{t:'Costo',n:1},{t:'Llega'},{t:'Estado'}],
      lista.map(c=>[c.tipo==='COMPRA'?'Compra':'Servicio externo',`<strong>${esc(c.id)}</strong>${c.urgencia==='URGENTE'?' <span class="estado aviso">urgente</span>':''}`,esc(c.proveedor),esc(c.recurso),`${num(c.cantidad)} <small>${esc(c.unidad||'')}</small>`,soles(c.costo),f(v,c.fecha),estado(c.estado)]),
      {vacio:'No hay compras ni contrataciones en curso. Abastecimiento repone solo cuando el stock proyectado baja del punto de reorden.'}),'Las compras cerradas y los servicios terminados están en «Historial y documentos».')}
    <section><h2>Proponer una compra</h2><form data-forma="proponer_compra" class="en-linea"><label>Material<select name="material">${v.materiales.filter(m=>m.id!=='MAT-LECHE').map(m=>`<option value="${m.id}">${esc(m.nombre)}</option>`).join('')}</select></label><label>Cantidad<input type="number" name="cantidad" min="1" value="1000"></label><button class="boton">Proponer</button></form>
      <p class="nota">Abastecimiento compara proveedores (precio, plazo, calidad, cumplimiento y capacidad), divide el pedido si hace falta y lo envía solo.</p></section>
    ${v.a3.historial.length?`<details class="verif"><summary>Compras y servicios cerrados (${v.a3.historial.length})</summary>${tabla([{t:'Tipo'},{t:'Código'},{t:'Proveedor'},{t:'Qué'},{t:'Cantidad',n:1},{t:'Costo',n:1},{t:'Estado'}],v.a3.historial.slice(0,12).map(c=>[c.tipo==='COMPRA'?'Compra':'Servicio',esc(c.id),esc(c.proveedor),esc(c.recurso||'—'),num(c.cantidad||0),soles(c.costo||0),estado(c.estado)]))}</details>`:''}
    <details class="verif"><summary>Servicios externos disponibles (${a.externos.catalogo.length})</summary>${tabla([{t:'Servicio'},{t:'Proveedor'},{t:'Libres',n:1},{t:'Llega en'},{t:'Tarifa'}],a.externos.catalogo.map(c=>[esc(c.nombre),esc(c.proveedor.replace(/ \(ficticio[^)]*\)/,'')),`${c.libres} de ${c.capacidad}`,esc(c.movilizacion),`${soles(c.precio)} por ${esc(c.unidadTarifa)}`]))}</details>`;
}

export function panelAbastecimiento(v,ui){
  const n=nav(ui);
  return `${n.html}${{vivo,insumos,recetas,compras}[n.act](v,ui)}`;
}

// La receta se recalcula en la pantalla al cambiar las cajas: son multiplicaciones sobre cantidades que ya llegaron, no una decisión.
export function recalcularReceta(raiz){
  const bloque=raiz.closest?.('[data-receta]')||raiz,cajas=Math.max(1,Number(bloque.querySelector('[data-a3-cajas]')?.value)||1);
  for(const tr of bloque.querySelectorAll('tr[data-libre]')){
    const libre=Number(tr.dataset.libre),por=Number(tr.dataset.porcaja),req=Math.ceil(cajas*por),falta=Math.max(0,req-libre);
    tr.querySelector('[data-pc=req]').textContent=req.toLocaleString('es-PE');
    const b=tr.querySelector('[data-pc=barra]');b.style.width=`${Math.min(100,libre/req*100)}%`;b.className=falta?'falta':'ok';
    tr.querySelector('[data-pc=estado]').innerHTML=falta?`<span class="estado mal">Faltan ${falta.toLocaleString('es-PE')}</span>`:'<span class="estado bien">Cubierto</span>';
  }
}
void icono;void barra;void acopio;
