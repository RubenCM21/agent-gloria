// Utilidades de presentación. Todo texto dinámico pasa por esc() antes de insertarse.
export const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const soles=n=>'S/ '+Number(n||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
export const num=n=>Number(n||0).toLocaleString('en-US',{maximumFractionDigits:2});
const DIAS=['dom','lun','mar','mié','jue','vie','sáb'],MESES=['ene','feb','mar','abr','may','jun','jul','ago','set','oct','nov','dic'];
export const fecha=iso=>{if(!iso)return '—';const d=new Date(String(iso).slice(0,10)+'T12:00:00Z');return `${DIAS[d.getUTCDay()]} ${d.getUTCDate()} ${MESES[d.getUTCMonth()]}`;};
export const dplus=(d0,iso)=>{const n=Math.round((Date.parse(iso+'T12:00:00Z')-Date.parse(d0+'T12:00:00Z'))/86400000);return n>=0?`D+${n}`:`D${n}`;};
export const hora=ms=>ms?new Date(ms).toLocaleTimeString('es-PE',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}):'';
export const suma=(a,f=x=>x)=>(a||[]).reduce((t,x)=>t+Number(f(x)||0),0);

const TRAZOS={
  torre:'<path d="M4 21V9l8-6 8 6v12M9 21v-6h6v6"/>',control:'<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM8.5 12l2.5 2.5 4.5-4.5"/>',indicadores:'<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>',camion:'<path d="M2 6h11v10H2zM13 10h4l3 3v3h-7zM6 19a2 2 0 1 0 0-.01M17 19a2 2 0 1 0 0-.01"/>',maquina:'<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>',hacia:'<path d="M5 12h14M14 7l5 5-5 5"/>',jugar:'<path d="M8 5v14l11-7z"/>',pausa:'<path d="M8 5v14M16 5v14"/>',decision:'<path d="M9 12l2 2 4-4"/><circle cx="12" cy="12" r="9"/>',
  bitacora:'<path d="M6 3h11a2 2 0 0 1 2 2v16H8a2 2 0 0 1-2-2zM6 3v16M10 8h5M10 12h5"/>',lab:'<path d="M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3M8 3h8M7.5 15h9"/>',
  guia:'<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 17h.01"/>',chat:'<path d="M4 5h16v11H9l-5 4z"/>',
  cliente:'<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
  listo:'<path d="M5 12.5l4.5 4.5L19 7.5"/>',alerta:'<path d="M12 4l9 16H3zM12 10v4M12 17h.01"/>',actual:'<circle cx="12" cy="12" r="4"/>',pendiente:'<circle cx="12" cy="12" r="2"/>',
  consulta:'<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>',propone:'<path d="M12 3a6 6 0 0 0-3 11v3h6v-3a6 6 0 0 0-3-11zM10 21h4"/>',ejecuta:'<path d="M5 12h12M13 7l5 5-5 5"/>',
  autoriza:'<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM8.5 12l2.5 2.5 4.5-4.5"/>',rechaza:'<path d="M7 7l10 10M17 7L7 17"/>',bloquea:'<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  reloj:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',menu:'<path d="M4 7h16M4 12h16M4 17h16"/>',cerrar:'<path d="M6 6l12 12M18 6L6 18"/>',enviar:'<path d="M4 12l16-8-6 16-3-6z"/>'
};
export const icono=(n,clase='')=>`<svg class="ico ${clase}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${TRAZOS[n]||''}</svg>`;

const ESTADOS={
  LIBERADO:['bien','Liberado'],EN_INSPECCION:['aviso','En inspección'],RETENIDO:['aviso','Retenido'],RECHAZADO:['mal','Rechazado'],
  PROGRAMADO:['neutro','Programado'],TERMINADO:['bien','Terminado'],PROGRAMADA:['neutro','Programada'],POR_APROBAR:['aviso','Por aprobar'],EJECUTADA:['aviso','Falta Calidad'],CERRADA:['bien','Cerrada'],RECHAZADA:['mal','Rechazada'],
  PENDIENTE:['neutro','Pendiente'],PREPARADA:['info','Preparada'],GUIA:['info','Con guía'],EN_RUTA:['info','En ruta'],ENTREGADA:['bien','Entregada'],ENTREGA_PARCIAL:['aviso','Parcial'],ANULADA:['neutro','Anulada'],
  VIGENTE:['info','Vigente'],ACEPTADA:['bien','Aceptada'],EN_APROBACION:['aviso','En aprobación'],VENCIDA:['mal','Vencida'],PAGADA:['bien','Pagada'],PARCIAL:['aviso','Pago parcial'],
  ABIERTO:['info','Abierto'],CERRADO:['bien','Cerrado'],ANULADO:['neutro','Anulado'],PROPUESTA:['aviso','Propuesta'],ENVIADA:['info','Enviada'],RECIBIDA:['bien','Recibida'],
  BLOQUEADA:['mal','Bloqueada'],COTEJADA:['info','Cotejada'],APROBADA:['info','Aprobada'],CONCILIADO:['bien','Conciliado'],SOLO_ERP:['mal','Solo ERP'],SOLO_BANCO:['mal','Solo banco'],
  IMPORTE_DISTINTO:['mal','Importe distinto'],FECHA_FUERA:['aviso','Fecha fuera'],DUPLICADO_BANCO:['mal','Duplicado banco'],
  CUMPLIDO:['bien','Cumplido'],INCUMPLIDO:['mal','Incumplido'],CUMPLIDA:['bien','Cumplida'],INCUMPLIDA:['mal','Incumplida'],
  HABILITADO:['bien','Habilitado'],POR_PLANEAMIENTO:['aviso','Espera a Planeamiento'],POR_CLIENTE:['aviso','Espera al cliente'],APLICADO:['bien','Aplicado'],RECHAZADO_CLIENTE:['mal','Rechazado por cliente'],REEMPLAZADO:['neutro','Reemplazado'],
  PREVENTIVA:['neutro','Preventiva'],CORRECTIVA:['aviso','Correctiva'],
  OPERANDO:['bien','Operando'],DISPONIBLE:['neutro','Disponible'],EN_PREVENTIVO:['info','En preventivo'],EN_CORRECTIVO:['mal','En correctivo'],
  LIBRE:['bien','Libre'],ASIGNADO:['info','Asignado'],ACTIVA:['info','Reservada'],CONSUMIDA:['neutro','Consumida'],LIBERADA:['neutro','Liberada']
};
const MARCA={bien:'listo',mal:'rechaza',aviso:'alerta',info:'actual',neutro:'pendiente'};
export const estado=(codigo,texto)=>{const [tono,t]=ESTADOS[codigo]||['neutro',String(codigo||'').replaceAll('_',' ').toLowerCase()];return `<span class="estado ${tono}">${icono(MARCA[tono])}${esc(texto||t)}</span>`;};

export const NIVELES={consulta:'Consultó',alerta:'Alertó',propone:'Propuso',ejecuta:'Ejecutó',autoriza:'Autorizado',rechaza:'Rechazado',bloquea:'Bloqueado'};

export function tabla(columnas,filas,{vacio='Sin registros todavía.',clase=''}={}){
  if(!filas.length)return `<p class="vacio">${esc(vacio)}</p>`;
  return `<div class="desliza"><table class="tabla ${clase}"><thead><tr>${columnas.map(c=>`<th class="${c.n?'n':''}">${esc(c.t)}</th>`).join('')}</tr></thead>
  <tbody>${filas.map(f=>`<tr>${f.map((v,i)=>`<td class="${columnas[i]?.n?'n':''}" data-th="${esc(columnas[i]?.t)}">${v}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

// Tabla de datos usados por una decisión: dato, valor y de dónde salió.
export const datosTabla=datos=>!datos?.length?'':`<table class="datos"><tbody>${datos.map(d=>`<tr><th scope="row">${esc(d.k)}</th><td>${esc(d.v)}</td><td class="fuente">${esc(d.f)}</td></tr>`).join('')}</tbody></table>`;

// Ficha de un evento: qué pasó y, al desplegar, por qué.
export function ficha(e,{agentes,abierta=false}={}){
  const a=agentes?.find(x=>x.id===e.agente);
  return `<li class="suceso n-${esc(e.nivel)}">
    <span class="suceso-marca" title="${esc(NIVELES[e.nivel])}">${icono(e.nivel)}</span>
    <details ${abierta?'open':''}>
      <summary><span class="suceso-titulo">${esc(e.titulo)}${e.sim?' <span class="chip-sim">simulado</span>':''}</span><span class="suceso-meta"><a class="chip-agente" href="#/agente/${esc(e.agente)}">${esc(e.agente)} ${esc(a?.nombre||'')}</a>${e.para?`<span class="hacia">${icono('hacia')}<b>${esc(e.para)}</b></span>`:''}<span>${esc(NIVELES[e.nivel])}</span><span>${fecha(e.fecha)}${e.ts?`, ${hora(e.ts)}`:''}</span></span></summary>
      <div class="porque">
        ${e.detalle?`<p>${esc(e.detalle)}</p>`:''}
        ${e.regla?`<p class="regla"><strong>Regla:</strong> ${esc(e.regla)}</p>`:''}
        ${datosTabla(e.datos)}
        <p class="firma">${esc(e.id)}${e.caso?`, ${esc(e.caso)}`:''}. Actor: ${esc(e.actor)}${e.autoriza?`. Autoriza: ${esc(e.autoriza)}`:''}.</p>
      </div>
    </details>
  </li>`;
}
export const sucesos=(lista,agentes,vacio='Todavía no hay registros.')=>lista.length?`<ul class="sucesos">${lista.map(e=>ficha(e,{agentes})).join('')}</ul>`:`<p class="vacio">${esc(vacio)}</p>`;

// Barra apilada con leyenda y etiquetas; los segmentos usan colores categóricos validados.
export function barra(segmentos,{total,unidad='cajas',titulo=''}={}){
  const t=total??suma(segmentos,s=>s.v);
  const visibles=segmentos.filter(s=>s.v>0);
  return `<div class="apilada" role="img" aria-label="${esc(titulo)}: ${esc(segmentos.map(s=>`${s.t} ${num(s.v)}`).join(', '))}">
    <div class="apilada-pista">${visibles.map(s=>`<span class="seg ${s.c}" style="flex:${s.v/(t||1)}" data-tip="${esc(s.t)}: ${num(s.v)} ${esc(unidad)} (${t?Math.round(s.v/t*100):0} %)">${s.v/(t||1)>.09?`<b>${num(s.v)}</b>`:''}</span>`).join('')}</div>
    <ul class="leyenda">${segmentos.map(s=>`<li><i class="${s.c}"></i>${esc(s.t)} <strong>${num(s.v)}</strong></li>`).join('')}</ul></div>`;
}

export function medidor(valor,maximo,{etiqueta='',tono='info',marca=null}={}){
  const pct=maximo?Math.min(100,valor/maximo*100):0;
  return `<div class="medidor" role="img" aria-label="${esc(etiqueta)}"><div class="medidor-pista"><span class="${tono}" style="width:${pct}%"></span>${marca!==null&&maximo?`<em style="left:${Math.min(100,marca/maximo*100)}%"></em>`:''}</div></div>`;
}

export function avisar(texto,tono='info'){
  const caja=document.getElementById('avisos'),d=document.createElement('div');
  d.className=`aviso-flotante ${tono}`;d.innerHTML=`${icono(tono==='mal'?'bloquea':tono==='bien'?'listo':'actual')}<span>${esc(texto)}</span>`;
  caja.append(d);setTimeout(()=>d.remove(),tono==='mal'?9000:5000);
}
