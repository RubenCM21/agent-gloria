// Pantalla del TMS (A5). Se muestra solo lo que sirve para decidir y seguir el pedido; el detalle técnico queda en desplegables.
// Torre de control: mapa GPS en vivo, avance de cada pedido y camión en 3D. Lo demás: flota por día, personal, viajes, incidencias e historial.
import {esc,soles,num,fecha,icono,estado,tabla,medidor} from './ui.js';

const TABS=[['torre','Torre de control'],['flota','Flota y disponibilidad'],['personal','Personal'],['viajes','Viajes'],['inc','Incidencias'],['his','Historial y documentos']];
const ETAPAS=['En preparación','Cargando','En ruta','En destino','Descargando','Verificando','Entregado'];
const activo=t=>t.estado!=='FINALIZADO'&&t.estado!=='CANCELADO';
const nav=(ui,def='torre')=>{const act=(ui.tab||{}).a5||def;return {act,html:`<nav class="pestanas" role="tablist">${TABS.map(([k,t])=>`<button role="tab" data-tab="a5:${k}" aria-selected="${k===act}">${esc(t)}</button>`).join('')}</nav>`};};
const r1=n=>Math.round(n*10)/10;
const kg=n=>n>=1000?`${r1(n/1000)} t`:`${num(Math.round(n))} kg`;
const tono=p=>p>=95?'mal':p>=85?'aviso':'info';
const TIPO_DOC={ORDEN_TRANSPORTE:'Orden de transporte',HOJA_RUTA:'Hoja de ruta',GRE:'Guía de remisión',MANIFIESTO:'Manifiesto de carga',REGISTRO_TEMPERATURA:'Registro de temperatura',CIERRE_VIAJE:'Cierre del viaje'};
const GRAVEDAD={baja:'Leve',media:'Media',alta:'Alta',critica:'Crítica'};

// ---------- Selección ----------
export function viajeElegido(a,ui={}){
  const vs=a.viajes;
  return vs.find(x=>x.id===ui.a5viaje)||vs.find(x=>x.estado==='EN_RUTA')||vs.find(activo)||vs[0]||null;
}
const capacidad=veh=>({kg:veh.comp.reduce((s,c)=>s+c.kg,0),m3:veh.comp.reduce((s,c)=>s+c.m3,0),pallets:veh.comp.reduce((s,c)=>s+c.pallets,0)});

// Lo que necesita el camión 3D: del viaje elegido, o del vehículo elegido en Flota (con su carga si hoy tiene un viaje activo).
export function datosCamion(v,S){
  const a=v.a5,ui=S.ui||{},base=t=>({...t,palletCajas:a.cfg.palletCajas,nombres:{'PRD-001':'UHT','PRD-002':'Yogur','PRD-003':'Leche fresca'}});
  if((ui.tab||{}).a5==='flota'){
    const veh=a.flota.vehiculos.find(x=>x.id===ui.a5veh)||a.flota.vehiculos[0];
    if(!veh)return null;
    const t=a.viajes.find(x=>x.vehiculo.id===veh.id&&activo(x));
    if(t)return base(t);
    return base({id:null,estado:'LIBRE',faseInfo:{tipo:'',p:0,iniciada:false},paradas:[],vehiculo:{id:veh.id,placa:veh.placa,frio:veh.frio,temporal:veh.propiedad!=='PROPIO',dimExt:veh.dimExt,dimInt:veh.dimInt,comp:veh.cap.comp}});
  }
  const t=viajeElegido(a,ui);return t?base(t):null;
}

// ---------- Torre de control ----------
function kpis(a){
  const k=a.kpi;
  const it=[['Vehículos disponibles',k.disponibles,`de ${k.flotaPropia} propios`,''],['En operación',k.enOperacion,'',''],['Viajes activos',k.viajesActivos,'',''],
    ['Entregas en riesgo',k.enRiesgo,k.enRiesgo?'revisar ahora':'ninguna',k.enRiesgo?'riesgo':''],['Completadas',k.completadas,'hoy',''],['Utilización de flota',`${k.utilizacion} %`,'peso en viajes activos','']];
  return `<dl class="a5-kpis">${it.map(([t,x,n,c])=>`<div class="${c}"><dt>${esc(t)}</dt><dd>${esc(x)}</dd>${n?`<p>${esc(n)}</p>`:''}</div>`).join('')}</dl>`;
}

function etapas(p){
  const e=p.etapa;
  return `<ol class="a5-etapas" role="img" aria-label="Avance del pedido: ${esc(ETAPAS[e])}, etapa ${e+1} de ${ETAPAS.length}">${ETAPAS.map((t,i)=>`<li class="${i<e||e===6?'hecha':i===e?'actual':''}" title="${esc(t)}"></li>`).join('')}</ol>`;
}
function textoEta(a,p){
  const t=a.viajes.flatMap(x=>x.paradas).find(q=>q.id===p.id);
  if(p.etapa>=6)return `Entregado${t?.fin?` a las ${esc(t.fin)}`:''}${t&&t.dentro===false?' · fuera de ventana':' · en ventana'}`;
  if(p.etapa<=1&&!p.eta)return `Sale pronto · ventana ${esc(p.ventana.desde)}–${esc(p.ventana.hasta)}`;
  const mg=p.margen;
  const val=p.dentro?(mg!=null?`en ventana, sobran ${mg} min`:'en ventana'):`fuera de ventana${mg!=null?` por ${Math.abs(mg)} min`:''}`;
  return `Llega ${esc(p.eta||'—')} · ventana ${esc(p.ventana.desde)}–${esc(p.ventana.hasta)} · <b class="${p.dentro?'bien':'mal'}">${val}</b>`;
}
function pedidos(a,sel){
  const lista=[...a.pedidos].sort((x,y)=>(x.etapa>=6)-(y.etapa>=6)||String(x.eta||'99').localeCompare(String(y.eta||'99')));
  if(!lista.length)return '<p class="vacio">No hay entregas en curso. Cuando salga un viaje, cada pedido aparece aquí con su avance.</p>';
  return `<ul class="a5-pedidos">${lista.slice(0,10).map(p=>`<li class="${p.viaje===sel?.id?'sel':''} ${p.dentro===false&&p.etapa<6?'riesgo':''}"><button type="button" data-a5-ver="${esc(p.viaje)}" aria-pressed="${p.viaje===sel?.id}">
    <span class="a5-ped-cab"><strong>${esc(p.cliente)}</strong><span class="a5-etapa-txt">${esc(ETAPAS[p.etapa])}</span></span>
    <span class="a5-ped-sub">${esc(p.caso)} · entrega ${p.n}${p.placa?` · ${esc(p.placa)}`:''}</span>${etapas(p)}
    <span class="a5-ped-eta">${textoEta(a,p)}</span></button></li>`).join('')}</ul>${lista.length>10?`<p class="nota">Y ${lista.length-10} más en la pestaña Viajes.</p>`:''}`;
}

function equipo(t){
  const m=(x)=>`${esc(x.nombre)}${x.temporal?' <span class="a5-chip temporal">temporal</span>':''}`;
  return `<dl class="a5-equipo"><div><dt>Conductor</dt><dd>${m(t.conductor)}</dd></div>
    <div><dt>Auxiliares</dt><dd>${t.auxiliares.length?t.auxiliares.map(m).join(', '):'No necesita'}</dd></div>
    <div><dt>Vehículo</dt><dd>${esc(t.vehiculo.tipo)}${t.vehiculo.temporal?' <span class="a5-chip temporal">temporal</span>':''}</dd></div></dl>`;
}
function cargaBarras(t){
  const c=t.carga,cap=capacidad(t.vehiculo);
  const f=(txt,p,det)=>`<div class="a5-uso"><span>${esc(txt)} <b>${p} %</b></span>${medidor(p,100,{etiqueta:`${txt} ${p} %`,tono:tono(p)})}<small>${esc(det)}</small></div>`;
  return `<div class="a5-carga">${f('Peso',c.uso.peso,`${kg(c.kg)} de ${kg(cap.kg)}`)}${f('Volumen',c.uso.volumen,`${r1(c.m3)} de ${r1(cap.m3)} m³`)}${f('Pallets',c.uso.pallets,`${c.pallets} de ${cap.pallets}`)}</div>
    <p class="nota">${num(c.cajas)} cajas${c.fria?` · ${c.fria} pallets con frío`:''}${c.seca?` · ${c.seca} secos`:''}.${c.planificada&&c.planificada.cajas!==c.cajas?` Planificado: ${num(c.planificada.cajas)} cajas.`:''}</p>`;
}
function paradas(t){
  return `<ol class="a5-paradas">${t.paradas.filter(p=>!p.retirada).map((p,i)=>`<li class="${p.etapa>=6?'hecha':p.etapa>=3?'actual':''} ${p.dentro===false&&p.etapa<6?'riesgo':''}">
    <b>${i+1}</b><div><strong>${esc(p.cliente)}</strong><small>${esc(p.destino)}</small>
    <p>${esc(ETAPAS[p.etapa])} · ${p.etapa>=6?`terminó ${esc(p.fin||'—')}`:`llega ${esc(p.llegada||'—')}, termina ${esc(p.fin||'—')}`} · ventana ${esc(p.ventana.desde)}–${esc(p.ventana.hasta)}</p></div></li>`).join('')}</ol>`;
}
function temperatura(t){
  if(!t.termico?.length)return '';
  return `<div class="a5-temp"><h3>Temperatura del producto</h3><ul>${t.termico.map(x=>`<li class="${x.estado==='OK'?'':'alerta'}"><span>${esc(x.corto||({'PRD-003':'Leche fresca','PRD-002':'Yogur'}[x.producto]||x.producto))}</span><b>${x.temp} °C</b><small>máx. ${x.max} °C${x.minSobre4?` · ${x.minSobre4} min sobre 4 °C`:''}</small>${x.estado==='OK'?'':`<em>${esc(x.estado==='RETENIDO'?'Retenido':'Atención')}</em>`}</li>`).join('')}</ul></div>`;
}
function costos(t){
  const c=t.costo;
  return `<dl class="a5-costos"><div><dt>Previsto</dt><dd>${soles(c.previsto)}</dd></div><div><dt>Comprometido</dt><dd>${soles(c.comprometido)}</dd></div><div><dt>Efectivo</dt><dd>${c.efectivo==null?'<small>al cerrar</small>':soles(c.efectivo)}</dd></div></dl>`;
}
function alternativas(t){
  if(!t.alternativas?.length)return '';
  return `<div class="a5-alts"><h3>Rutas alternativas</h3><ul>${t.alternativas.map(x=>`<li><span class="a5-alt-dot"></span><b>${esc(x.id)}</b> ${x.min} min · ${x.km} km · tráfico ${esc(String(x.trafico).toLowerCase())}<small>${esc((x.vias||[]).join(', '))}</small></li>`).join('')}</ul><p class="nota">Se muestran en el mapa con línea violeta. El sistema las usa solo si la ruta actual se ve afectada.</p></div>`;
}
function docsViaje(a,t){
  const items=a.historial.documentos.filter(d=>d.viaje===t.id&&d.estado==='EMITIDO');
  if(!items.length)return '';
  return `<details class="a5-det"><summary>Documentos del viaje (${items.length})</summary><ul class="a5-docs">${items.map(d=>`<li><button type="button" class="enlace-doc" data-doc="${esc(d.abrir)}">${esc(TIPO_DOC[d.tipo]||d.tipo)}${d.cliente?` · ${esc(d.cliente)}`:''}</button><small>${esc(d.abrir)}${d.version>1?` · versión ${d.version}`:''}</small></li>`).join('')}</ul></details>`;
}
function telemetria(t){
  if(!t.telemetria?.length)return '';
  const ult=t.telemetria.slice(-6).reverse();
  return `<details class="a5-det"><summary>Últimas lecturas de los sensores</summary>${tabla([{t:'Hora'},{t:'Velocidad',n:1},{t:'Aire'},{t:'Producto'},{t:'GPS'}],ult.map(x=>[esc(x.t),`${x.vel} km/h`,Object.entries(x.aire||{}).map(([k,y])=>`${esc(k)} ${y} °C`).join(' · ')||'—',Object.entries(x.nucleo||{}).map(([k,y])=>`${esc(k)} ${y} °C`).join(' · ')||'—',esc(x.gps||'—')]))}</details>`;
}
function ficha(v,a,t){
  const gps=t.gps?.estado==='PERDIDO',gpsEst=t.gps?.estado==='ESTIMADO';
  return `<section class="a5-ficha"><header class="a5-cab"><div><h2>${esc(t.id)} · ${esc(t.vehiculo.placa)}</h2>
      <p class="nota">${esc(t.vehiculo.tipo)} · sale ${esc(t.salida)} · retorna ${esc(t.retorno||'—')} · ${r1(t.km)} km${t.replanes?` · ruta ajustada ${t.replanes} ${t.replanes===1?'vez':'veces'}`:''}</p></div>
      <div class="a5-estados">${estado(t.estado,t.texto)}${gps?'<span class="a5-chip alerta">Sin señal GPS</span>':''}${gpsEst?'<span class="a5-chip alerta">Posición estimada</span>':''}${(t.datosViejos||[]).includes('TRAFICO')?'<span class="a5-chip">Tráfico: último dato válido</span>':''}${t.riesgo?'<span class="a5-chip alerta">En riesgo</span>':''}</div></header>
    <div class="a5-ficha-cuerpo"><div class="a5-3d" data-escena="cam3d"></div>
      <div class="a5-ficha-info">${equipo(t)}${cargaBarras(t)}${paradas(t)}${temperatura(t)}${alternativas(t)}${costos(t)}${docsViaje(a,t)}${telemetria(t)}</div></div></section>`;
}
function torre(v,ui){
  const a=v.a5,sel=viajeElegido(a,ui);
  return `${kpis(a)}
    <div class="a5-torre"><div class="a5-mapa" data-escena="tms"></div>
      <section class="a5-lado"><header class="a5-cab"><h2>Pedidos en curso</h2><button type="button" class="boton chico" data-a5-simular>Simular incidencia</button></header>${pedidos(a,sel)}</section></div>
    ${sel?ficha(v,a,sel):`<section><h2>Camión</h2><p class="vacio">Todavía no hay viajes programados. Cuando Planeamiento y Almacén confirmen una entrega, el TMS arma el viaje y aquí se ve el camión, su carga y su ruta.</p></section>`}`;
}

// ---------- Flota y disponibilidad ----------
function flota(v,ui){
  const a=v.a5,F=a.flota,dia=F.fechas.includes(ui.a5dia)?ui.a5dia:F.fechas[0];
  const selId=ui.a5veh&&F.vehiculos.some(x=>x.id===ui.a5veh)?ui.a5veh:F.vehiculos[0]?.id;
  const selecDia=`<div class="a5-dias" role="group" aria-label="Día">${F.fechas.map(d=>`<button type="button" data-a5-dia="${d}" aria-pressed="${d===dia}">${esc(fecha(d))}</button>`).join('')}</div>`;
  const tarjeta=x=>{
    const d=x.dias[dia]||{ocupaciones:[],libre:true},oc=d.ocupaciones;
    const cap=x.cap,carga=oc.reduce((s,o)=>({kg:s.kg+o.carga.kg,pallets:s.pallets+o.carga.pallets}),{kg:0,pallets:0});
    const pico=oc.reduce((m,o)=>({peso:Math.max(m.peso,o.uso.peso),volumen:Math.max(m.volumen,o.uso.volumen),pallets:Math.max(m.pallets,o.uso.pallets)}),{peso:0,volumen:0,pallets:0});
    const bar=(t,p)=>`<div class="a5-uso"><span>${t} <b>${p} %</b></span>${medidor(p,100,{etiqueta:`${t} ${p} %`,tono:tono(p)})}</div>`;
    const fuera=x.estado==='EN_CORRECTIVO'||x.estado==='EN_PREVENTIVO'||x.retirado;
    return `<li class="a5-veh ${x.id===selId?'sel':''} ${fuera?'fuera':''}"><button type="button" data-a5-veh="${esc(x.id)}" aria-pressed="${x.id===selId}">
      <span class="a5-ped-cab"><strong>${esc(x.placa)}</strong><span class="a5-chip ${x.propiedad==='PROPIO'?'propio':'temporal'}">${x.propiedad==='PROPIO'?'Propio':'Temporal'}</span></span>
      <span class="a5-ped-sub">${esc(x.tipo)} · ${kg(cap.kg)} · ${cap.pallets} pallets${x.frio?' · con frío':''}</span>
      <span class="a5-veh-estado">${fuera?`<b class="mal">${esc(x.estado==='EN_CORRECTIVO'?'En taller (correctivo)':x.estado==='EN_PREVENTIVO'?'En mantenimiento':'Fuera de servicio')}</b>`:d.libre?'<b class="bien">Libre todo el día</b>':`<b>Ocupado: ${oc.map(o=>`${esc(o.ini)}–${esc(o.fin)}`).join(', ')}</b>`}</span>
      ${oc.length?`${bar('Peso',pico.peso)}${bar('Volumen',pico.volumen)}${bar('Pallets',pico.pallets)}<small>${oc.map(o=>`${esc(o.viaje)}: ${num(o.carga.cajas)} cajas, ${kg(o.carga.kg)}, ${o.carga.pallets} pallets`).join(' · ')}</small>`:''}
      </button></li>`;};
  const veh=F.vehiculos.find(x=>x.id===selId);
  const km=veh?Math.max(0,veh.proximoServicioKm-veh.km):0;
  return `<section><header class="a5-cab"><div><h2>Flota y disponibilidad</h2><p class="nota">Elige un día para ver qué vehículos están libres y cuánto se usa cada uno. Los temporales aparecen cuando la flota propia no alcanza.</p></div></header>${selecDia}
    <div class="a5-flota"><ul class="a5-veh-lista">${F.vehiculos.map(tarjeta).join('')}</ul>
      <div class="a5-flota-3d"><div class="a5-3d" data-escena="cam3d"></div>
        ${veh?`<dl class="a5-equipo"><div><dt>${esc(veh.placa)}</dt><dd>${esc(veh.marca)} ${esc(veh.modelo)}</dd></div><div><dt>Kilometraje</dt><dd>${num(veh.km)} km <small>servicio en ${num(km)} km</small></dd></div><div><dt>Combustible</dt><dd>${veh.combustiblePct} %</dd></div></dl>`:''}</div></div></section>`;
}

// ---------- Personal ----------
function personal(v){
  const P=v.a5.personal;
  const fila=x=>[`<strong>${esc(x.nombre)}</strong><br><small>${esc(x.id)}${x.temporal?' · temporal':''}</small>`,estado(x.estado==='EN_VIAJE'?'EN_RUTA':x.estado==='DISPONIBLE'?'LIBRE':x.estado,{EN_VIAJE:'En viaje',DISPONIBLE:'Disponible',DESCANSO:'Descanso',AUSENTE:'No disponible'}[x.estado]),esc(x.turno),x.categoria?esc(x.categoria):'—',x.viaje?esc(x.viaje):'—',`${x.horas} h`];
  const cols=[{t:'Nombre'},{t:'Estado'},{t:'Turno'},{t:'Licencia'},{t:'Viaje'},{t:'Horas hoy',n:1}];
  return `<section><h2>Conductores</h2>${tabla(cols,P.conductores.map(fila),{vacio:'Sin conductores registrados.'})}</section>
    <section><h2>Auxiliares</h2><p class="nota">Un viaje de hasta 50 cajas no lleva auxiliar; de 51 a 200 lleva uno; más de 200 lleva dos.</p>${tabla(cols.map(c=>c.t==='Licencia'?{t:'Tareas'}:c),P.auxiliares.map(x=>{const f=fila(x);f[3]=esc((x.competencias||[]).map(c=>c.toLowerCase()).join(', '));return f;}),{vacio:'Sin auxiliares registrados.'})}</section>`;
}

// ---------- Viajes ----------
function viajes(v,ui){
  const a=v.a5,sel=viajeElegido(a,ui);
  const act=a.viajes.filter(activo),cer=a.historial.viajes;
  return `<section><h2>Viajes del día</h2>${tabla([{t:'Viaje'},{t:'Vehículo'},{t:'Entregas'},{t:'Sale'},{t:'Estado'},{t:'Km',n:1},{t:'Km en vacío',n:1},{t:'Costo previsto',n:1}],
      act.map(t=>[`<button type="button" class="enlace" data-a5-ver="${esc(t.id)}" data-tab="a5:torre">${esc(t.id)}</button>`,`${esc(t.vehiculo.placa)}<br><small>${esc(t.conductor.nombre)}</small>`,
        t.paradas.filter(p=>!p.retirada).map(p=>`${esc(p.cliente)} <small>${esc(ETAPAS[p.etapa])}</small>`).join('<br>'),esc(t.salida),estado(t.estado,t.texto),r1(t.km),r1(t.kmVacio),soles(t.costo.previsto)]),{vacio:'No hay viajes activos ni programados.'})}</section>
    <section><h2>Viajes terminados</h2>${tabla([{t:'Viaje'},{t:'Fecha'},{t:'Vehículo'},{t:'Entregas',n:1},{t:'Km',n:1},{t:'Puntual'},{t:'Costo',n:1},{t:'Incidencias',n:1}],
      cer.map(t=>[esc(t.id),esc(fecha(t.fecha)),esc(t.vehiculo)+(t.temporal?' <small>temporal</small>':''),t.paradas,t.km,t.puntual?estado('CUMPLIDO','En ventana'):estado('INCUMPLIDO','Fuera de ventana'),soles(t.costo),t.incidencias]),{vacio:'Todavía no terminó ningún viaje.'})}</section>`;
}

// ---------- Incidencias ----------
function incidencias(v){
  const I=v.a5.incidencias;
  const tarjeta=i=>`<article class="a5-inc g-${esc(i.gravedad)}"><header><div><h3>${esc(i.nombre)}</h3><p class="nota">${esc(i.grupo)} · desde ${esc(i.desde)}${i.hasta?` hasta ${esc(i.hasta)}`:''}${i.ubicacion?` · ${esc(i.ubicacion)}`:''}</p></div><span class="a5-chip g-${esc(i.gravedad)}">${esc(GRAVEDAD[i.gravedad]||i.gravedad)}</span></header>
    ${i.decision?`<p class="a5-decision"><b>Decisión del TMS:</b> ${esc(i.decision)}</p>`:''}
    <p class="nota">Afecta a ${i.afectados.length?esc(i.afectados.join(', ')):'ningún viaje'}${i.costos?.length?` · costo ${soles(i.costos.reduce((s,c)=>s+c.monto,0))}`:''}.</p>
    ${i.alternativas?.length?`<p class="nota">Alternativas evaluadas: ${esc(i.alternativas.join('; '))}.</p>`:''}
    <details class="a5-det"><summary>Cómo se resolvió, paso a paso</summary><ol class="a5-pasos">${i.pasos.map(p=>`<li><b>${esc(p.titulo)}</b><span>${esc(p.detalle)}</span></li>`).join('')}</ol></details></article>`;
  return `<section><header class="a5-cab"><div><h2>Incidencias activas</h2><p class="nota">El TMS las resuelve solo; aquí se ve qué decidió. Las ya resueltas pasan al historial.</p></div><button type="button" class="boton" data-a5-simular>Simular incidencia</button></header>
    ${I.activas.length?I.activas.map(tarjeta).join(''):'<p class="vacio">No hay incidencias activas. Usa «Simular incidencia» para provocar una y ver cómo responde el sistema.</p>'}</section>`;
}

// ---------- Historial y documentos ----------
function historial(v){
  const a=v.a5,bi=a.bi;
  const pct=x=>x==null?null:`${x} %`,val=(x,u='')=>x==null?null:`${num(x)}${u}`;
  const todos=[['Puntualidad',pct(bi.puntualidad)],['Entregas completas y a tiempo (OTIF)',pct(bi.otif)],['Utilización de flota',pct(bi.utilizacion)],['Km en vacío',pct(bi.kmVacioPct)],['Cumplimiento térmico',pct(bi.termico)],
    ['Costo por entrega',bi.costoPorEntrega==null?null:soles(bi.costoPorEntrega)],['Costo por km',bi.costoPorKm==null?null:soles(bi.costoPorKm)],['Combustible',val(bi.combustibleL100,' L/100 km')],
    ['Incidencias por 100 viajes',val(bi.incidenciasPor100)],['Entre fallas (MTBF)',val(bi.mtbfH,' h')],['Reparación (MTTR)',val(bi.mttrH,' h')],['Error de la hora estimada',val(bi.etaErrorMin,' min')]];
  const indic=todos.filter(([,x])=>x!=null),faltan=todos.length-indic.length;
  const docs=a.historial.documentos;
  return `<section><h2>Indicadores del transporte</h2><p class="nota">Con ${bi.viajesCerrados} ${bi.viajesCerrados===1?'viaje cerrado':'viajes cerrados'} y ${bi.entregas} ${bi.entregas===1?'entrega':'entregas'}. Los indicadores se calculan con los viajes terminados; los costos usan lo realmente gastado.</p>
      <dl class="a5-bi">${indic.map(([t,x])=>`<div><dt>${esc(t)}</dt><dd>${esc(x)}</dd></div>`).join('')}</dl>${faltan?`<p class="nota">Otros ${faltan} indicadores aparecen cuando termine el primer viaje.</p>`:''}</section>
    <section><h2>Documentos</h2><p class="nota">Todos son sintéticos y sin validez tributaria. Si un viaje cambia, el documento se emite de nuevo con otra versión y el anterior queda como reemplazado.</p>
      ${tabla([{t:'Documento'},{t:'Viaje'},{t:'Versión',n:1},{t:'Fecha'},{t:'Estado'},{t:'Nota'}],docs.map(d=>[`<button type="button" class="enlace-doc" data-doc="${esc(d.abrir)}">${esc(TIPO_DOC[d.tipo]||d.tipo)}</button><br><small>${esc(d.id)}${d.cliente?` · ${esc(d.cliente)}`:''}</small>`,esc(d.viaje),d.version,`${esc(fecha(d.fecha))} ${esc(d.hora)}`,estado(d.estado==='EMITIDO'?'VIGENTE':'REEMPLAZADO',d.estado==='EMITIDO'?'Vigente':'Reemplazado'),esc(d.nota||'')]),{vacio:'Los documentos aparecen cuando se programa un viaje.'})}</section>`;
}

export function panelA5(v,ui){
  const T=nav(ui);
  const cuerpo={torre,flota,personal,viajes,inc:incidencias,his:historial}[T.act]||torre;
  return `${T.html}<div class="a5">${cuerpo(v,ui)}</div>`;
}

// ---------- Hoja «Simular incidencia» ----------
export function hojaIncidencias(v,ui){
  const I=v.a5.incidencias,sel=viajeElegido(v.a5,ui),grupos=[...new Set(I.menu.map(m=>m.grupo))];
  const hay=I.menu.some(m=>m.elegibles>0);
  return `<div class="visor"><header><div><p class="visor-tipo">Transporte</p><h2 id="hojaTitulo">Simular una incidencia</h2></div><button type="button" class="cerrar" data-cerrar aria-label="Cerrar">${icono('cerrar')}</button></header>
    <div class="hoja-cuerpo"><p class="hoja-detalle">El TMS la detecta, decide y ejecuta solo. Si hay varios viajes que puedan sufrirla, se elige uno al azar entre los elegibles.</p>
      <label class="a5-sim-donde">Dónde ocurre<select data-a5-donde><option value="">En cualquier viaje elegible</option>${v.a5.viajes.filter(activo).map(t=>`<option value="${esc(t.id)}" ${sel&&t.id===sel.id?'selected':''}>Solo en ${esc(t.id)} · ${esc(t.vehiculo.placa)}</option>`).join('')}</select></label>
      <button type="button" class="boton" data-a5-inc-tipo="" ${hay?'':'disabled'}>Cualquiera (al azar)</button>
      ${grupos.map(g=>`<h3>${esc(g)}</h3><ul class="menu-sim a5-sim">${I.menu.filter(m=>m.grupo===g).map(m=>`<li><button type="button" class="boton suave" data-a5-inc-tipo="${esc(m.id)}" ${m.elegibles?'':'disabled'}>${esc(m.nombre)}</button>${m.elegibles?'':'<small>Ningún viaje la sufre ahora</small>'}</li>`).join('')}</ul>`).join('')}
      <h3>Servicios externos</h3><p class="hoja-detalle">La operación sigue con el último dato válido y se ve su antigüedad. Tráfico, clima y GPS son simulados; solo el mapa base viene de internet.</p>
      <ul class="menu-sim a5-sim">${(v.a5.conexion.fuentes||[]).map(f=>`<li><button type="button" class="boton suave" data-a5-conx="${esc(f.id)}" data-a5-caida="${f.estado==='CAIDA'?'0':'1'}">${f.estado==='CAIDA'?'Restablecer':'Simular caída de'} ${esc(f.nombre.toLowerCase())}</button></li>`).join('')}</ul></div></div>`;
}
