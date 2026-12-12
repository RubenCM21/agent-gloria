// Pantalla de Planeamiento (A2). Seis componentes: Programa de producción, Calendario de máquinas, Demanda e inventarios,
// Capacidad y materiales, Incidencias y replanificaciones, Historial y documentos.
// Solo se muestra lo que sirve para decidir; el detalle de cada orden está en «Ver» (documento) y «Más detalle» (desplegado).
import {esc,soles,num,fecha,dplus,icono,estado,tabla,medidor,barra} from './ui.js';
import {casoActual,lineas,f,corto} from './comun.js';
import {tabDocumentos,tabHistorial} from './documentos.js';

const TABS=[['programa','Programa de producción'],['decision','Modelo de decisión'],['producto','Proceso por producto'],['calendario','Máquinas y horarios'],['planta','Planta 3D'],['demanda','Demanda e inventarios'],['capacidad','Capacidad y materiales'],['incidencias','Incidencias y replanificaciones'],['historial','Historial y documentos']];
// Los módulos de Mantenimiento y Calidad no tienen pestaña propia: sus pantallas se enganchan aquí y en Almacén (las registra agentes.js).
export const ganchos={mantenimiento:null};
const ESTADO_OP={PROGRAMADO:['info','Programada'],TERMINADO:['bien','Terminada'],INTERRUMPIDA:['mal','Interrumpida'],CANCELADA:['neutro','Cancelada']};
const TIPO_CLASE={HABITUAL:'',ADICIONAL:'adic',EMERGENCIA:'emer',RECUPERACION:'recu'};
const nav=(ui,def='programa')=>{const act=(ui.tab||{}).a2||def;
  return {act,html:`<nav class="pestanas" role="tablist" aria-label="Planeamiento">${TABS.map(([k,t])=>`<button role="tab" data-tab="a2:${k}" aria-selected="${k===act}">${esc(t)}</button>`).join('')}</nav>`};};
const hm=abs=>{const m=((abs%1440)+1440)%1440;return `${String(Math.floor(m/60)).padStart(2,'0')}:${String(Math.round(m%60)).padStart(2,'0')}`;};
const cifras=lista=>`<dl class="cifras chicas">${lista.map(([t,val,nota,tono])=>`<div class="${tono||''}"><dt>${esc(t)}</dt><dd>${esc(val)}</dd>${nota?`<p>${esc(nota)}</p>`:''}</div>`).join('')}</dl>`;
const sec=(titulo,cuerpo,nota='')=>`<section><h2>${esc(titulo)}</h2>${nota?`<p class="nota-panel">${esc(nota)}</p>`:''}${cuerpo}</section>`;
const fx=(v,iso)=>iso?`${fecha(iso)} <small>${dplus(v.d0,iso)}</small>`:'—';

// ---------- 1. Programa de producción ----------
function resumen(v){
  const a=v.a2,p=a.programa,vivos=p.filter(x=>x.estado==='PROGRAMADO'),inc=a.incidencias;
  return cifras([['Órdenes programadas',vivos.length,vivos.length?`${vivos.filter(x=>x.avance>0).length} en ejecución`:'ninguna'],
    ['Cajas por producir',num(vivos.reduce((t,x)=>t+(x.cantidad||0),0)),`${num(vivos.reduce((t,x)=>t+(x.libre||0),0))} libres para pedidos nuevos`],
    ['Incidencias abiertas',inc.abiertas.length,inc.abiertas.length?'Planeamiento replanifica':'sin novedades',inc.abiertas.length?'mal':'bien'],
    ['Propuestas por confirmar',inc.propuestas.length,inc.propuestas.length?'esperan al cliente':'ninguna']]);
}
function fila(v,x,sel){
  const e=ESTADO_OP[x.estado]||['neutro',x.estado];
  const marcas=[x.tipo!=='HABITUAL'?`<span class="op-tipo ${TIPO_CLASE[x.tipo]}">${esc(x.tipoTexto)}</span>`:'',x.externa?`<span class="op-tipo ext">Tercero · ${esc(x.externa)}</span>`:'',x.extraHoras?`<span class="op-tipo adic">+${x.extraHoras} h</span>`:'',x.version>1?`<span class="op-tipo">v${x.version}</span>`:'',...(x.reservadaPara||[]).map(r=>`<span class="op-tipo adic" title="${esc(`${num(r.cajas)} cajas reservadas al registrar el pedido`)}">Reservada · ${esc(r.nombre)} · ${esc(r.pedido)}</span>`)].filter(Boolean).join(' ');
  return [`<button type="button" class="enlace-doc" data-doc="${esc(x.id)}">${esc(x.id)}</button>${marcas?`<br>${marcas}`:''}`,esc(x.corto),`<strong>${num(x.cantidad)}</strong> cajas`,
    `<small>Produce</small> ${fx(v,x.fecha)}<br><small>Entrega</small> ${fx(v,x.entrega)}`,estado(x.estado==='PROGRAMADO'&&x.avance>0?'EN_RUTA':x.estado,x.estado==='PROGRAMADO'&&x.avance>0?'En ejecución':e[1]),
    x.estado==='CANCELADA'?'—':`<div class="op-avance">${medidor(x.avance,100,{etiqueta:`Avance ${x.avance} %`,tono:x.estado==='INTERRUMPIDA'?'mal':x.avance>=100?'bien':'info'})}<b>${x.avance} %</b></div>`,
    `<button type="button" class="boton chico suave" data-doc="${esc(x.id)}">Ver</button> <button type="button" class="boton chico claro" data-a2-det="${esc(x.id)}" aria-expanded="${sel===x.id}">Más detalle</button>`];
}
function detalleOP(v,id){
  const d=v.docs.find(k=>k.id===id),x=v.a2.programa.find(k=>k.id===id);
  if(!d||!x)return '';
  const filas=Object.fromEntries(d.filas);
  const pedidos=x.pedidos.length?`<ul class="op-pedidos">${x.pedidos.map(p=>`<li><strong>${esc(p.pedido||p.caso)}</strong>${p.pedido?` <small>${esc(p.caso)}</small>`:''} · ${esc(p.cliente)} <b>${num(p.cajas)}</b> cajas</li>`).join('')}${x.masPedidos?`<li class="nota">y ${x.masPedidos} pedidos más</li>`:''}</ul>`:'<p class="nota">Sin pedidos asignados: lo producido queda libre para vender.</p>';
  const barraCap=barra([{t:'Comprometidas',v:x.comprometida,c:'s2'},{t:'Libres',v:x.libre,c:'s1'}],{total:Math.max(1,x.comprometida+x.libre),titulo:'Reparto de la orden'});
  return `<section class="op-detalle" aria-live="polite"><header><h3>${esc(id)} <small>${esc(x.corto)} · ${esc(x.tipoTexto)}</small></h3><button type="button" class="boton chico claro" data-a2-det="${esc(id)}">Cerrar</button></header>
    <div class="op-detalle-cuerpo"><div>${(x.reservadaPara||[]).length?`<p class="maq-aviso">${x.reservadaPara.map(r=>`Reservada para <strong>${esc(r.nombre)}</strong> (${esc(r.pedido)}): ${num(r.cajas)} cajas.`).join(' ')}</p>`:''}<h4>Pedidos que usa</h4>${pedidos}${barraCap}</div>
    <dl class="op-datos"><div><dt>Por qué existe</dt><dd>${esc(filas['Justificación']||'—')}</dd></div><div><dt>Horario</dt><dd>${esc(filas['Horario']||'—')}</dd></div>
      <div><dt>Trabajadores</dt><dd>${esc(filas['Trabajadores']||'—')}</dd></div><div><dt>Liberación de Calidad</dt><dd>${esc(filas['Liberación de Calidad']?fecha(filas['Liberación de Calidad']):'—')}</dd></div>
      <div><dt>Disponible para venta</dt><dd>${esc(filas['Disponible para venta']?fecha(filas['Disponible para venta']):'—')}</dd></div><div><dt>Costo estimado</dt><dd>${esc(filas['Costo estimado']||'—')}</dd></div>
      ${filas['Restricciones']?`<div class="ancho"><dt>Restricciones</dt><dd>${esc(filas['Restricciones'])}</dd></div>`:''}${filas['Dependencias']?`<div class="ancho"><dt>Dependencias</dt><dd>${esc(filas['Dependencias'])}</dd></div>`:''}</dl></div>
    ${x.incompleto?`<p class="maq-aviso mal">${icono('alerta')}<span>Quedó incompleta: ${num(x.incompleto.cajas)} cajas hechas, faltan ${num(x.incompleto.faltan)} (${esc(x.incompleto.causa||'interrupción')}).</span></p>`:''}
    ${d.tabla?`<details class="materiales"><summary>Materiales de la receta</summary>${tabla(d.tabla.cols.map((t,i)=>({t,n:i>0&&i<4})),d.tabla.filas.map(r=>r.map(esc)))}</details>`:''}</section>`;
}
function programa(v,ui){
  const a=v.a2,lista=a.programa.filter(x=>ui.a2todas||x.estado!=='TERMINADO'||x.fecha>=sumaDias(v.hoy,-2)).slice(0,ui.a2todas?200:30);
  const sel=ui.a2det||null;
  return `${resumen(v)}
    ${sec('Órdenes de producción',`${tabla([{t:'Orden'},{t:'Producto'},{t:'Cantidad',n:1},{t:'Fechas'},{t:'Estado'},{t:'Avance'},{t:''}],lista.map(x=>fila(v,x,sel)),{vacio:'No hay órdenes de producción.'})}
      ${sel?detalleOP(v,sel):''}`)}
    <section class="acciones-aps"><h2>Qué puede hacer Planeamiento ahora</h2><div class="en-linea">
      <button type="button" class="boton suave" data-a2-planificar>Revisar la reposición ahora</button>
      <button type="button" class="boton suave" data-a2-habitual="${a.habitual?'false':'true'}">${a.habitual?'Desactivar':'Activar'} la reposición automática</button>
      <form data-forma="ampliar_horario" class="en-linea"><label>Ampliar el horario de<select name="orden">${a.programa.filter(x=>x.estado==='PROGRAMADO'&&!x.avance&&!x.externa).map(x=>`<option value="${esc(x.id)}">${esc(x.id)} · ${esc(x.corto)}</option>`).join('')||'<option value="">Sin órdenes</option>'}</select></label>
      <label>Horas<input type="number" name="horas" min="0.5" max="${a.politica.horasAdicionalMax}" step="0.5" value="2"></label><button class="boton suave">Ampliar</button></form></div>
      <p class="nota">La ampliación usa la ventana 14:00–22:00 y solo se acepta si hay personal para otro turno. La reposición automática es parte del escenario libre.</p></section>`;
}
const sumaDias=(iso,n)=>{const d=new Date(iso+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};

// ---------- 2. Calendario de máquinas (Gantt) ----------
const BARRA={PRODUCCION:['Producción','prod'],INTERRUMPIDA:['Producción interrumpida','int'],LIMPIEZA:['Limpieza CIP','limp'],PREVENTIVO:['Mantenimiento preventivo','prev'],CORRECTIVO:['Mantenimiento correctivo','corr'],PRUEBAS:['Limpieza y pruebas','prue'],INSPECCION_SANITARIA:['Inspección sanitaria','insp']};
function gantt(v,ui){
  const k=v.a2.calendario,total=k.hasta-k.desde,pos=a=>Math.max(0,Math.min(100,(a-k.desde)/total*100));
  const horas=[];for(let t=k.desde;t<k.hasta;t+=360)horas.push(t);
  const dia=Math.floor(k.desde/1440);
  const cab=`<div class="g-eje"><span class="g-nombre"></span><div class="g-pista">${horas.map(t=>`<span class="g-tic ${t%1440===0?'dia':''}" style="left:${pos(t)}%">${t%1440===0?fecha(addDias(v.hoy,Math.floor(t/1440)-dia)):hm(t)}</span>`).join('')}</div></div>`;
  const grupos=[['L-UHT','Línea UHT'],['L-EVA','Línea evaporada'],['L-FRE','Línea fresca']];
  const colocadas=new Set(),fil=f=>`<div class="g-fila ${f.estado==='INTERVENCION'?'interv':''}"><span class="g-nombre" title="${esc(f.nombre)}"><b>${esc(f.id)}</b> ${esc(f.nombre)}</span><div class="g-pista">${horas.filter(t=>t%1440===0).map(t=>`<i class="g-dia" style="left:${pos(t)}%"></i>`).join('')}
    ${f.barras.map(b=>{const [n,c]=BARRA[b.tipo]||[b.tipo,'prod'];const a=pos(b.ini),w=Math.max(.6,pos(b.fin)-a);
      return `<span class="g-barra ${c}" style="left:${a}%;width:${w}%" data-tip="${esc(`${n}${b.etiqueta?' · '+b.etiqueta:''} · ${hm(b.ini)}–${hm(b.fin)}`)}" ${b.op?`data-a2-det="${esc(b.op)}" role="button" tabindex="0"`:''}>${w>6?esc(b.etiqueta||''):''}</span>`;}).join('')}
    ${k.ahora>=k.desde&&k.ahora<=k.hasta?`<i class="g-ahora" style="left:${pos(k.ahora)}%" title="Ahora ${hm(k.ahora)}"></i>`:''}</div></div>`;
  const cuerpo=grupos.map(([l,t])=>{const fs=k.filas.filter(f=>f.lineas.includes(l)&&!colocadas.has(f.id));fs.forEach(f=>colocadas.add(f.id));return fs.length?`<div class="g-grupo"><h3>${esc(t)}</h3>${fs.map(fil).join('')}</div>`:'';}).join('')
    +(()=>{const resto=k.filas.filter(f=>!colocadas.has(f.id));return resto.length?`<div class="g-grupo"><h3>Servicios compartidos</h3>${resto.map(fil).join('')}</div>`:'';})();
  const mq=k.maquilas.length?`<div class="g-grupo"><h3>Fabricación de terceros</h3>${k.maquilas.map(m=>`<div class="g-fila"><span class="g-nombre"><b>${esc(m.op)}</b> ${esc(m.proveedor)}</span><div class="g-pista"><span class="g-barra ext" style="left:${pos(m.ini)}%;width:${Math.max(.6,pos(m.fin)-pos(m.ini))}%" data-tip="${esc(`${num(m.cajas)} cajas · ${hm(m.ini)}–${hm(m.fin)}`)}">${esc(m.op)}</span></div></div>`).join('')}</div>`:'';
  return `<div class="gantt" role="img" aria-label="Calendario de las máquinas durante los próximos ${k.dias} días">${cab}${cuerpo}${mq}</div>
    <ul class="leyenda">${Object.values(BARRA).map(([t,c])=>`<li><i class="g-barra ${c}"></i>${esc(t)}</li>`).join('')}<li><i class="g-ahora-l"></i>Ahora</li></ul>`;
}
const addDias=(iso,n)=>sumaDias(iso,n);
function calendario(v,ui){
  const k=v.a2.calendario,enInt=k.filas.filter(f=>f.estado==='INTERVENCION').length,parar=k.filas.flatMap(f=>f.barras).filter(b=>b.tipo==='CORRECTIVO'||b.tipo==='PREVENTIVO').length;
  return `${cifras([['Máquinas',k.filas.length,'18 en la planta'],['En mantenimiento o limpieza',enInt,enInt?'fuera de servicio por ahora':'todas disponibles',enInt?'mal':'bien'],['Intervenciones en 3 días',parar,'preventivas y correctivas']])}
    ${sec('Las máquinas en 3D',maquinas3d(v,ui),'Cada máquina muestra su estado en vivo y, en el piso, su horario de hoy (de 00 a 24 h): azul producción, ámbar mantenimiento. Toca una para ver su horario y sus próximas intervenciones.')}
    ${sec('Programa de las máquinas',gantt(v,ui),'Cada barra es una orden en la máquina que le toca. Toca una barra de producción para ver su orden.')}
    ${ui.a2det?detalleOP(v,ui.a2det):''}
    ${ganchos.mantenimiento?ganchos.mantenimiento(v,ui):''}`;
}

// ---------- 2a. Máquinas en 3D con su horario ----------
const ESTADO_MAQ={OPERANDO:['bien','Operando'],DISPONIBLE:['neutro','Disponible'],EN_PREVENTIVO:['aviso','En preventivo'],EN_CORRECTIVO:['mal','En correctivo'],EN_PRUEBAS:['info','En pruebas'],EN_REVISION:['aviso','En revisión'],EN_DIAGNOSTICO:['mal','En diagnóstico'],ESPERA_DE_RECURSOS:['aviso','Espera de recursos'],EN_LIBERACION_SANITARIA:['info','Liberación sanitaria']};
const hhmm=a=>`${String(Math.floor(((a%1440)+1440)%1440/60)).padStart(2,'0')}:${String(Math.floor(a%60)).padStart(2,'0')}`;
function maquinas3d(v,ui){
  const k=v.a2.calendario,P=v.p3d,sel=ui.a2maq||'';
  const chips=P.maquinas.map(m=>{const e=ESTADO_MAQ[m.estado]||['neutro',m.estado];return `<button type="button" class="chip-maq ${e[0]} ${sel===m.slot?'activa':''}" data-ui="a2maq:${esc(m.slot)}" aria-pressed="${sel===m.slot}" title="${esc(m.nombre)} · ${esc(e[1])}"><i></i>${esc(m.slot)}</button>`;}).join('');
  return `<div class="chips-maq" role="group" aria-label="Elegir una máquina">${chips}</div>
    <div class="e3d-marco a4-3d" data-escena="maquinas"></div>${sel?fichaMaquina(v,sel):'<p class="nota-panel">Elige una máquina para ver su horario de los próximos tres días.</p>'}`;
}
function fichaMaquina(v,slot){
  const k=v.a2.calendario,m=v.p3d.maquinas.find(x=>x.slot===slot);if(!m)return '';
  const fila=k.filas.find(f=>f.id===m.id||f.id===slot),barras=(fila?.barras||[]).slice().sort((a,b)=>a.ini-b.ini),total=k.hasta-k.desde,pos=a=>Math.max(0,Math.min(100,(a-k.desde)/total*100));
  const e=ESTADO_MAQ[m.estado]||['neutro',m.estado],dia=Math.floor(k.desde/1440);
  const hoyMin=barras.filter(b=>b.tipo==='PRODUCCION').reduce((t,b)=>t+Math.max(0,Math.min(b.fin,k.desde+1440)-Math.max(b.ini,k.desde)),0);
  const ahora=barras.find(b=>b.ini<=k.ahora&&b.fin>k.ahora),sig=barras.find(b=>b.ini>k.ahora);
  const cuando=a=>`${fecha(addDias(v.hoy,Math.floor(a/1440)-dia))} ${hhmm(a)}`;
  const ticks=[];for(let t=k.desde;t<k.hasta;t+=360)ticks.push(t);
  const pista=`<div class="g-fila"><span class="g-nombre"><b>${esc(m.slot)}</b></span><div class="g-pista">${ticks.filter(t=>t%1440===0).map(t=>`<i class="g-dia" style="left:${pos(t)}%"></i>`).join('')}
    ${barras.map(b=>{const [n,c]=BARRA[b.tipo]||[b.tipo,'prod'];const a=pos(b.ini),w=Math.max(.6,pos(b.fin)-a);return `<span class="g-barra ${c}" style="left:${a}%;width:${w}%" data-tip="${esc(`${n}${b.etiqueta?' · '+b.etiqueta:''} · ${hhmm(b.ini)}–${hhmm(b.fin)}`)}">${w>7?esc(b.etiqueta||''):''}</span>`;}).join('')}
    <i class="g-ahora" style="left:${pos(k.ahora)}%" title="Ahora"></i></div></div>`;
  const eje=`<div class="g-eje"><span class="g-nombre"></span><div class="g-pista">${ticks.map(t=>`<span class="g-tic ${t%1440===0?'dia':''}" style="left:${pos(t)}%">${t%1440===0?fecha(addDias(v.hoy,Math.floor(t/1440)-dia)):hhmm(t)}</span>`).join('')}</div></div>`;
  return `<section class="ficha-maq"><header><h3>${esc(m.slot)} · ${esc(m.nombre)}</h3><span class="estado ${e[0]}">${esc(e[1])}</span></header>
    <p class="nota">${ahora?`Ahora: ${esc((BARRA[ahora.tipo]||[ahora.tipo])[0].toLowerCase())}${ahora.etiqueta?` (${esc(ahora.etiqueta)})`:''} hasta las ${hhmm(ahora.fin)}.`:'Ahora no tiene ninguna orden ni intervención programada.'}${sig?` Lo siguiente: ${esc((BARRA[sig.tipo]||[sig.tipo])[0].toLowerCase())}${sig.etiqueta?` (${esc(sig.etiqueta)})`:''} el ${cuando(sig.ini)}.`:''}</p>
    <div class="gantt">${eje}${pista}</div>
    <dl class="mini"><div><dt>Producción hoy</dt><dd>${(Math.round(hoyMin/6)/10).toLocaleString('es-PE')} h</dd></div><div><dt>Disponibilidad</dt><dd>${m.disponibilidad==null?'N/D':m.disponibilidad+' %'}</dd></div>${m.condicion?`<div><dt>${esc(m.condicion.nombre)}</dt><dd>${m.condicion.valor} de ${m.condicion.limite} ${esc(m.condicion.unidad)}</dd></div>`:''}<div><dt>Personal por turno</dt><dd>${m.personal??'—'}</dd></div>${m.ot?`<div><dt>Orden de mantenimiento</dt><dd>${esc(m.ot)}</dd></div>`:''}</dl>
    ${barras.length?tabla([{t:'Cuándo'},{t:'Qué'},{t:'Orden'}],barras.slice(0,8).map(b=>[`${cuando(b.ini)}–${hhmm(b.fin)}`,esc((BARRA[b.tipo]||[b.tipo])[0]),esc(b.etiqueta||'—')])):'<p class="vacio">Sin trabajos programados en estos tres días.</p>'}</section>`;
}

// ---------- 1c. Proceso por producto ----------
function producto(v,ui){
  const P=v.p3d,id=ui.a2prod||P.productos[0].id,p=P.productos.find(x=>x.id===id)||P.productos[0],l=P.lineas.find(x=>x.producto===p.id);
  const chips=P.productos.map(x=>`<button type="button" class="boton chico ${x.id===p.id?'':'claro'}" data-ui="a2prod:${esc(x.id)}" aria-pressed="${x.id===p.id}">${esc(x.corto)}</button>`).join('');
  const maq=s=>P.maquinas.find(m=>m.slot===s),leche=p.receta.find(r=>r.material==='MAT-LECHE'),t=l.tiempos.at(-1);
  const filas=l.etapas.map((s,i)=>{const m=maq(s),tt=l.tiempos[i],ins=p.receta.filter(r=>r.etapa===s&&r.material!=='MAT-LECHE'),e=ESTADO_MAQ[m.estado]||['neutro',m.estado];
    return [`<strong>${i+1}</strong>`,`<strong>${esc(s)}</strong> ${esc(m.nombre)}${l.cuello===s?' <span class="estado aviso">cuello de botella</span>':''}`,`${Math.round(tt.sale-tt.entra)} min`,
      ins.map(r=>`${esc(r.material.replace('MAT-',''))} <small>${r.porCaja} ${esc(r.unidad||'')}/caja</small>`).join('<br>')||(leche&&leche.etapa===s?`Leche <small>${leche.porCaja} L/caja</small>`:'—'),
      m.trabajando?`<span class="estado info">Procesando ${esc(m.trabajando.op)}</span>`:`<span class="estado ${e[0]}">${esc(e[1])}</span>`];});
  return `<div class="a3-prod" role="group" aria-label="Producto">${chips}</div>
    ${cifras([['Velocidad de la línea',`${num(l.cajasHora)} cajas/h`,`la fija ${l.cuello}`],['Primer producto sale a los',`${Math.round(t.sale)} min`,'tras el arranque de la línea'],['Leche por caja',leche?`${leche.porCaja} L`:'—','se descuenta al ingresar'],['Liberado ahora',`${num(p.liberado)} cajas`,`${num(p.inspeccion)} en inspección`]])}
    <p class="nota-panel">El esquema sigue el recorrido real: la leche entra por la izquierda, cada insumo llega a la etapa que lo usa y el producto sale a la derecha. Toca una máquina, un insumo o el producto final para ver su ficha.</p>
    <div class="e3d-marco a4-3d" data-escena="proceso"></div>
    ${sec('Paso a paso',tabla([{t:'#'},{t:'Máquina'},{t:'Arranque',n:1},{t:'Insumos que entran'},{t:'Ahora'}],filas),`Servicios de apoyo: ${l.servicios.map(s=>s+' '+(maq(s)?.nombre||'')).join(', ')}.`)}`;
}

// ---------- 2b. Planta en 3D ----------
function planta(v){
  return `<p class="nota-panel">Cada pieza tiene su código. Toca una máquina, un tanque, una cisterna, un insumo o un producto para ver con qué se relaciona; la línea punteada une lo que está conectado.</p>
    <div class="e3d-marco a4-3d" data-escena="planta"></div>`;
}

// ---------- 1b. Modelo de decisión ----------
// Lo que Planeamiento lee, el orden en que decide y por qué eligió cada vez. Los números salen de lo ya calculado: aquí no se recalcula nada.
const ESCALERA=[
  ['Stock liberado','Si hay cajas liberadas y sin reservar, se usan primero.'],
  ['Lotes por liberar','Lotes en cuarentena que Calidad libera antes de la fecha prometida.'],
  ['Órdenes con cantidad libre','Una orden ya programada con cajas sin comprometer.'],
  ['Reasignar entre pedidos','Un pedido con entrega posterior cede su stock si queda atendido a tiempo con otra fuente.'],
  ['Producción adicional (turno ordinario)','Una orden nueva en la línea, en un día libre y con materiales.'],
  ['Ampliar el horario','14:00–22:00, solo con personal habilitado y servicios disponibles.'],
  ['Agrupar o reprogramar órdenes','Sumar cantidades a una orden existente o moverla sin romper entregas.'],
  ['Fabricación de terceros','Maquila con proveedor habilitado; pasa por Calidad antes de venderse.'],
  ['Proponer otra fecha al cliente','Solo si nada de lo anterior llega a tiempo.']];
function decision(v){
  const a=v.a2,ops=a.programa.filter(x=>x.estado!=='CANCELADA'),especiales=ops.filter(x=>x.tipo!=='HABITUAL'&&x.justificacion).slice(-6).reverse();
  const nivelDe=(x)=>x.alternativas.find(k=>/^Elegida/.test(k.texto))?.nivel;
  const usos=n=>especiales.filter(x=>nivelDe(x)===n).length;
  const prod=a.demanda.productos.map(p=>{
    const cap=a.capacidad.ordenes.filter(o=>o.corto===p.corto),libre=cap.reduce((t,o)=>t+Math.max(0,o.libre),0),lim=cap.find(o=>o.limitante)?.limitante;
    return [`<strong>${esc(p.corto)}</strong>`,`${num(p.disponible)} <small>de ${num(p.fisico)} físicas</small>`,p.enInspeccion!=null?num(p.enInspeccion):'—',
      p.primerRiesgo?`${p.primerRiesgo.estado==='FALTANTE'?'Faltante':'Bajo seguridad'} desde ${fecha(p.primerRiesgo.fecha)}`:'Cubierto 14 días',`${num(libre)} cajas libres en órdenes`,lim?`Limita: ${esc(lim)}`:'Sin límite de materiales'];});
  return `${cifras([['Decisiones registradas',a.historial.decisiones.length,'últimas 14'],['Órdenes especiales',ops.filter(x=>x.tipo!=='HABITUAL').length,'emergencia, recuperación o por pedido'],
      ['Incidencias abiertas',a.incidencias.abiertas.length,a.incidencias.abiertas.length?'en tratamiento':'ninguna',a.incidencias.abiertas.length?'mal':'bien'],['Propuestas esperando',a.incidencias.propuestas.length,'cotizaciones con producción nueva']])}
    ${sec('Lo que lee ahora',tabla([{t:'Producto'},{t:'Disponible',n:1},{t:'En inspección',n:1},{t:'Inventario proyectado'},{t:'Capacidad'},{t:'Materiales'}],prod,{vacio:'Sin productos.'}),'Cada decisión parte de estos cinco datos: inventario, calidad, capacidad, materiales y pedidos comprometidos.')}
    ${sec('Cómo decide, en orden',`<ol class="escalera">${ESCALERA.map(([t,d],i)=>`<li><b>${i+1}</b><div><strong>${esc(t)}</strong><p>${esc(d)}</p></div></li>`).join('')}</ol>`,'Siempre se prueba de arriba hacia abajo y se usa la primera que cumple la fecha prometida con lo que cuesta menos.')}
    ${sec('Últimas órdenes especiales y por qué',especiales.length?`<div class="decisiones">${especiales.map(x=>`<article class="decision"><header><div><button type="button" class="enlace-doc" data-doc="${esc(x.id)}">${esc(x.id)}</button> <span class="op-tipo ${TIPO_CLASE[x.tipo]}">${esc(x.tipoTexto)}</span></div><small>${num(x.cantidad)} cajas de ${esc(x.corto)} · ${fx(v,x.fecha)}${x.costo?` · ${soles(x.costo)}`:''}</small></header>
        <p>${esc(x.justificacion)}</p>
        ${x.alternativas.length?`<ul class="alternativas-op">${x.alternativas.map(k=>`<li class="${/^Elegida/.test(k.texto)?'elegida':''}"><b>Nivel ${k.nivel}</b> ${esc(k.texto)}</li>`).join('')}</ul>`:''}</article>`).join('')}</div>`:'<p class="vacio">Todavía no hubo que crear órdenes de emergencia ni de recuperación: la reposición habitual alcanza.</p>',
      'Cada orden guarda la alternativa elegida y las que se descartaron con su motivo.')}
    ${a.historial.decisiones.length?sec('Registro de decisiones',tabla([{t:'Cuándo'},{t:'Decisión'},{t:'Detalle'}],a.historial.decisiones.slice(0,8).map(d=>[fx(v,d.fecha),esc(String(d.tipo).replaceAll('_',' ').toLowerCase()),esc(d.detalle)])),'No guarda más de lo necesario: lo demás está en el historial.'):''}`;
}

// ---------- 3. Demanda e inventarios ----------
const COLOR_EST={OK:'s1',RIESGO:'riesgo',FALTANTE:'falta'};
function proyeccionSvg(p){
  const W=560,H=150,m={l:40,r:8,t:10,b:24},dias=p.fila,maxV=Math.max(1,p.seguridad*1.4,...dias.map(x=>x.inventario),...dias.map(x=>x.entra)),minV=Math.min(0,...dias.map(x=>x.inventario));
  const y=n=>m.t+(1-(n-minV)/(maxV-minV))*(H-m.t-m.b),bw=(W-m.l-m.r)/dias.length;
  const barras=dias.map((d,i)=>{const x=m.l+i*bw+1,top=y(Math.max(0,d.inventario)),h=Math.max(1,y(0)-top);
    return `<rect class="p-barra ${COLOR_EST[d.estado]}" x="${x.toFixed(1)}" y="${(d.inventario>=0?top:y(0)).toFixed(1)}" width="${(bw-2).toFixed(1)}" height="${(d.inventario>=0?h:Math.max(1,y(d.inventario)-y(0))).toFixed(1)}" rx="3" data-tip="${esc(`${fecha(d.fecha)}: queda ${num(d.inventario)} cajas · demanda ${num(d.demanda)}${d.entra?` · entran ${num(d.entra)}`:''}`)}"></rect>`;}).join('');
  const ticks=[0,.5,1].map(f=>{const n=Math.round(minV+(maxV-minV)*f);return `<text x="${m.l-6}" y="${y(n)+4}" text-anchor="end" class="p-eje">${num(n)}</text><line x1="${m.l}" x2="${W-m.r}" y1="${y(n)}" y2="${y(n)}" class="p-grid"></line>`;}).join('');
  const etiquetas=dias.map((d,i)=>i%2===0?`<text x="${(m.l+i*bw+bw/2).toFixed(1)}" y="${H-6}" text-anchor="middle" class="p-eje">${esc(fecha(d.fecha).split(' ').slice(1).join(' '))}</text>`:'').join('');
  return `<svg class="proy" viewBox="0 0 ${W} ${H}" role="img" aria-label="Inventario proyectado de ${esc(p.corto)} para ${dias.length} días">${ticks}${barras}<line x1="${m.l}" x2="${W-m.r}" y1="${y(p.seguridad)}" y2="${y(p.seguridad)}" class="p-seg"></line><text x="${W-m.r}" y="${y(p.seguridad)-4}" text-anchor="end" class="p-seg-t">seguridad ${num(p.seguridad)}</text>${etiquetas}</svg>`;
}
function demanda(v,ui){
  const a=v.a2.demanda,c=casoActual(v,ui.caso);
  const prods=a.productos.map(p=>{
    const an=a.analisis.find(x=>x.id===p.id)||{};
    return `<article class="proy-tarjeta"><header><h3>${esc(p.corto)}</h3><span class="nota">${num(p.diaria)} cajas/día${an.fuente?` · ${esc(an.fuente==='ESTIMACION_ACADEMICA'?'estimación del curso':an.fuente==='HISTORIAL_REAL'?'ventas reales':'ventas reales y estimación')}`:''}</span></header>
      <dl class="mini"><div><dt>Físico</dt><dd>${num(p.fisico)}</dd></div><div><dt>Disponible</dt><dd>${num(p.disponible)}</dd></div><div><dt>Reservado</dt><dd>${num(p.reservado)}</dd></div><div><dt>En inspección</dt><dd>${num(p.retenido)}</dd></div></dl>
      ${proyeccionSvg(p)}
      ${p.primerRiesgo?`<p class="nota ${p.primerRiesgo.estado==='FALTANTE'?'mal-texto':''}">${icono('alerta')} ${p.primerRiesgo.estado==='FALTANTE'?'Faltante':'Bajo el stock de seguridad'} desde el ${fecha(p.primerRiesgo.fecha)}: ${num(p.primerRiesgo.inventario)} cajas.</p>`:'<p class="nota bien-texto">Cubierto durante todo el horizonte.</p>'}
      ${an.proximosAVencer?.length?`<p class="nota">${an.proximosAVencer.length} lote${an.proximosAVencer.length>1?'s':''} cerca de perder vida útil comercial.</p>`:''}</article>`;}).join('');
  const est=a.estrella,top=[['Hoy',est.dia],['Semana',est.semana],['Mes',est.mes]].filter(x=>x[1]);
  return `${top.length?cifras(top.map(([t,x])=>[`Más vendido: ${t.toLowerCase()}`,v.nombres?.[x.producto]||x.producto,`${num(x.cajas)} cajas`])):''}
    ${sec('Inventario proyectado a 14 días',`<div class="proy-rejilla">${prods}</div><ul class="leyenda"><li><i class="s1"></i>Cubierto</li><li><i class="riesgo"></i>Bajo el stock de seguridad</li><li><i class="falta"></i>Faltante</li></ul>`,a.ventasReales?`${a.ventasReales} ventas reales del simulador entran al pronóstico.`:'Aún no hay ventas del simulador: el pronóstico usa la demanda base del curso.')}
    ${a.choques.length?sec('Cambios de demanda activos',tabla([{t:'Producto'},{t:'Efecto'},{t:'Causa'},{t:'Hasta'}],a.choques.map(x=>[esc(x.producto?(v.nombres?.[x.producto]||x.producto):'Todos'),`${x.factor>1?'+':''}${Math.round((x.factor-1)*100)} %`,`<small>${esc(x.causa||'')}</small>`,fx(v,x.hasta)]))):''}
    ${c?.cobertura?.length?sec(`Cobertura de ${c.id}`,tabla([{t:'Producto'},{t:'Pedido',n:1},{t:'Disponible',n:1},{t:'Faltan',n:1}],c.cobertura.map(x=>[esc(v.nombres?.[x.producto]||x.producto),num(x.pedido),num(x.disponible),x.faltante?`<span class="mal-texto">${num(x.faltante)}</span>`:'0']),{}),`Foto tomada al cotizar el ${fecha(c.fechaSolicitada)}.`):''}
    ${pedidoEnCurso(v,c)}
    ${c&&c.pedido&&c.estado==='ABIERTO'?sec('El cliente pide otra fecha',`<form data-forma="solicitar_cambio" class="en-linea"><label>Entrega<select name="entrega">${c.entregas.filter(e=>['PENDIENTE','PREPARADA','GUIA'].includes(e.estado)).map(e=>`<option value="${e.n}">${e.n}</option>`).join('')}</select></label><label>Nueva fecha<input type="date" name="fecha" required></label><button class="boton suave">Solicitar cambio</button></form>`):''}`;
}


function pedidoEnCurso(v,c){
  if(!c)return '';
  const fuente=p=>({STOCK:`lote ${p.ref}`,PRODUCCION:`producción ${p.ref}`,TRANSFERENCIA:'traslado de Arequipa'}[p.origen]||p.origen);
  const opc=c.opciones?.length?`<div class="alternativas">${c.opciones.map(o=>`<article class="${c.aceptacion?.opcion===o.id?'elegida':''}"><h3>${o.id}) ${esc(o.titulo)}</h3>
      ${c.aceptacion?.opcion===o.id?estado('ACEPTADA','Elegida por el cliente'):estado(o.aprobada?'VIGENTE':'POR_APROBAR',o.aprobada?'Validada por Planeamiento':'Sin validar')}
      <ul>${o.entregas.map(e=>`<li><strong>${f(v,e.fecha)}</strong>: ${esc(lineas(v,e.lineas))}<br><small>${e.lineas.flatMap(l=>l.piezas.map(p=>`${p.cajas} de ${fuente(p)}`)).map(esc).join(', ')}</small></li>`).join('')}</ul>
      <p class="nota">${esc(o.sustento)}</p></article>`).join('')}</div>`:'';
  const prom=c.promesas?.length?tabla([{t:'Versión'},{t:'Entregas'},{t:'Motivo'},{t:'Cumplimiento'}],c.promesas.map((p,i)=>{const m=i===0?c.cumplimiento?.original:i===c.promesas.length-1?c.cumplimiento?.vigente:null;
    return [`v${p.version}`,p.partes.map(x=>`${num(x.cajas)} el ${fecha(x.fecha)}`).join('<br>'),esc(p.motivo),m?estado(m.estado):'—'];})):'';
  const camb=c.cambios?.length?tabla([{t:'Cambio'},{t:'Entrega'},{t:'De'},{t:'A'},{t:'Causa'},{t:'Estado'}],c.cambios.map(x=>[x.id,x.entrega,fecha(x.fechaActual),fecha(x.fechaNueva),esc(x.causa),estado(x.estado)])):'';
  if(!opc&&!prom&&!camb)return '';
  return sec(`Pedido en curso: ${c.id}`,`${opc}${prom?`<h3>Promesas registradas</h3>${prom}`:''}${camb?`<h3>Cambios de fecha</h3>${camb}`:''}`,'Planeamiento propone solo fechas ya verificadas; un cambio se aplica si el cliente lo acepta.');
}

// ---------- 4. Capacidad y materiales ----------
function capacidad(v){
  const a=v.a2.capacidad;
  const ord=a.ordenes.map(o=>`<div class="cap-orden"><h3>${esc(o.orden)} <small>${esc(o.corto)} · ${fx(v,o.fecha)}</small></h3>
    ${barra([{t:'Pedidos anteriores',v:Math.min(o.comprometido,o.efectiva),c:'s2'},{t:'Pedidos nuevos',v:o.reservado,c:'s3'},{t:'Libre',v:Math.max(0,o.libre),c:'s1'},{t:'Perdido',v:Math.max(0,o.nominal-o.efectiva),c:'rayado'}],{total:Math.max(1,o.nominal),titulo:`Capacidad de ${o.orden}`})}
    <p class="nota">${o.horas} h${o.extraHoras?` + ${o.extraHoras} h adicionales`:''}${o.horasParada?` · parada ${o.horasParada} h`:''}${o.limitante?` · limita ${esc(o.limitante)}`:''}</p></div>`).join('');
  return `${sec('Capacidad de los próximos 7 días',ord||'<p class="vacio">No hay órdenes en los próximos 7 días.</p>',`Turno ordinario: ${a.turno.ordinario} trabajadores disponibles; turno adicional: ${a.turno.adicional}.`)}
    ${sec('Materiales por vigilar',tabla([{t:'Material'},{t:'En stock',n:1},{t:'Necesidad',n:1},{t:'Por recibir',n:1},{t:'Proyectado',n:1}],a.materiales.map(m=>[esc(m.nombre),num(m.stock),num(m.necesidad),num(m.porRecibir),`<span class="${m.proyectado<m.reorden?'mal-texto':''}">${num(m.proyectado)}</span>`]),{vacio:'Todos los materiales alcanzan para lo programado.'}),'Solo aparecen los materiales que quedan por debajo de su punto de pedido.')}`;
}

// ---------- 5. Incidencias y replanificaciones ----------
const PASO={PENDIENTE:['pendiente','Falta'],HECHO:['listo','Hecho'],EN_CURSO:['actual','En curso'],OMITIDO:['pendiente','No hizo falta']};
function incidencia(v,i,abierta){
  const hechos=i.pasos.filter(p=>p.estado==='HECHO').length;
  return `<article class="incidencia ${abierta?'abierta':''}"><header><div><h3>${esc(i.titulo)}</h3><small>${esc(i.id)} · ${fx(v,i.fecha)} ${esc(i.hora||'')}</small></div>${estado(abierta?'PENDIENTE':'CERRADO',abierta?'Abierta':'Resuelta')}</header>
    <dl class="mini">${i.opInterrumpida?`<div><dt>Orden interrumpida</dt><dd>${esc(i.opInterrumpida)}</dd></div>`:''}${i.avance!=null?`<div><dt>Avance</dt><dd>${i.avance} %</dd></div>`:''}<div><dt>Faltante real</dt><dd>${num(i.faltanteReal)}</dd></div>${i.costo?`<div><dt>Costo extra</dt><dd>${soles(i.costo)}</dd></div>`:''}</dl>
    ${i.opsNuevas.length||i.opsModificadas.length?`<p class="nota">${i.opsNuevas.length?`Órdenes nuevas: ${i.opsNuevas.map(esc).join(', ')}. `:''}${i.opsModificadas.length?`Reprogramadas: ${i.opsModificadas.map(esc).join(', ')}.`:''}</p>`:''}
    <details ${abierta?'open':''}><summary>Respuesta de Planeamiento (${hechos} de ${i.pasos.length} pasos)</summary><ol class="pasos-inc">${i.pasos.map(p=>{const [ic,t]=PASO[p.estado]||PASO.PENDIENTE;return `<li class="${ic}"><span>${icono(ic)}</span><div><b>${esc(p.titulo)}</b><small>${esc(t)}${p.detalle?' · '+esc(p.detalle):''}</small></div></li>`;}).join('')}</ol></details></article>`;
}
function incidencias(v){
  const a=v.a2.incidencias;
  return `${a.abiertas.length?sec('Abiertas',a.abiertas.map(i=>incidencia(v,i,true)).join('')):`<section><h2>Abiertas</h2><p class="vacio">No hay incidencias abiertas. Si una máquina falla o se bloquea un lote, aquí se ve cómo Planeamiento reprograma y qué pedidos protege.</p></section>`}
    ${a.propuestas.length?sec('Propuestas de producción esperando al cliente',tabla([{t:'Propuesta'},{t:'Pedido'},{t:'Producto'},{t:'Cajas',n:1},{t:'Entrega'},{t:'Vence'},{t:'Sobrecosto',n:1}],a.propuestas.map(p=>[esc(p.id),esc(p.caso),esc(p.corto),num(p.cajas),fx(v,p.entrega),esc(p.vence||'—'),p.costo?soles(p.costo):'—'])),'No se programa nada firme hasta que el cliente acepte.'):''}
    ${a.reasignaciones.length?sec('Pedidos reasignados',tabla([{t:'Cuándo'},{t:'Beneficiado'},{t:'Cajas',n:1},{t:'Pedidos cuyo suministro se cambió'}],a.reasignaciones.map(r=>[`${fx(v,r.fecha)} <small>${esc(r.hora||'')}</small>`,`<strong>${esc(r.beneficiario)}</strong><br><small>${esc(r.causa||'')}</small>`,num(r.cajas),r.movimientos.map(m=>`${esc(m.donante)} (${esc(m.cliente||'')}) conserva su fecha con ${esc((m.reemplazo||[]).join(' y ')||'otro suministro')}`).join('<br>')]))):''}
    ${a.maquilas.length?sec('Fabricación de terceros',tabla([{t:'Orden'},{t:'Proveedor'},{t:'Cajas',n:1},{t:'Llega'},{t:'Costo',n:1},{t:'Estado'}],a.maquilas.map(m=>[esc(m.op),esc(m.nombre||m.proveedor),num(m.cajas),fx(v,m.llegada),soles(m.costo),esc((m.estado||'').toLowerCase())]))):''}
    ${a.cerradas.length?`<details class="verif"><summary>Resueltas recientemente (${a.cerradas.length})</summary>${a.cerradas.map(i=>incidencia(v,i,false)).join('')}</details>`:''}`;
}

// ---------- 6. Historial y documentos ----------
function historial(v,ui){
  const h=v.a2.historial;
  return `${h.decisiones.length?sec('Últimas decisiones de Planeamiento',tabla([{t:'Cuándo'},{t:'Decisión'},{t:'Detalle'}],h.decisiones.map(d=>[fx(v,d.fecha),esc(({REPOSICION:'Reposición habitual',SIN_REPOSICION:'No hace falta producir',REPOSICION_NO_FACTIBLE:'Reposición no factible',REASIGNACION_NO_FACTIBLE:'Reasignación descartada',COMPROMISO_SIN_RESPALDO:'Compromiso sin respaldo',PROTECCION_COMPROMISOS:'Compromisos protegidos'})[d.tipo]||d.tipo),`<small>${esc(d.detalle||'')}</small>`]))):''}
    ${h.propuestas.length?`<details class="verif"><summary>Propuestas de producción (${h.propuestas.length})</summary>${tabla([{t:'Propuesta'},{t:'Pedido'},{t:'Cajas',n:1},{t:'Estado'},{t:'Órdenes'}],h.propuestas.map(p=>[esc(p.id),esc(p.caso),num(p.cajas),estado(p.estado==='CONVERTIDA'?'ACEPTADA':p.estado==='PROPUESTA'?'PROPUESTA':'ANULADO',p.estado.toLowerCase()),esc((p.ops||[]).join(', ')||'—')]))}</details>`:''}
    ${sec('Documentos',tabDocumentos(v,ui,'A2'))}${sec('Registros',tabHistorial(v,ui,'A2'))}`;
}

export function panelA2(v,ui){
  const n=nav(ui),cuerpo={programa,decision,producto,calendario,planta,demanda,capacidad,incidencias,historial}[n.act];
  return `${n.html}${cuerpo(v,ui)}`;
}
