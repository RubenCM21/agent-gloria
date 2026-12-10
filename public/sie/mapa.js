// Mapa esquemático y seguimiento en vivo. Las posiciones se calculan igual que en el servidor (mismas fórmulas),
// así el camión se mueve fluido en pantalla y el servidor registra la entrega cuando el GPS confirma el destino.
import {esc} from './ui.js';

export const hhmm=m=>{const r=Math.round(m)%1440;return `${String(Math.floor(r/60)).padStart(2,'0')}:${String(r%60).padStart(2,'0')}`;};

export function interpolar(puntos,p){
  if(!puntos||puntos.length<2)return null;
  const largos=[];let total=0;
  for(let i=1;i<puntos.length;i++){const d=Math.hypot(puntos[i][0]-puntos[i-1][0],puntos[i][1]-puntos[i-1][1]);largos.push(d);total+=d;}
  let objetivo=Math.min(1,Math.max(0,p))*total;
  for(let i=0;i<largos.length;i++){
    if(objetivo<=largos[i]||i===largos.length-1){const f=largos[i]?Math.min(1,objetivo/largos[i]):1;return [puntos[i][0]+(puntos[i+1][0]-puntos[i][0])*f,puntos[i][1]+(puntos[i+1][1]-puntos[i][1])*f];}
    objetivo-=largos[i];
  }
  return puntos.at(-1);
}

// Estado de un viaje a una hora del servidor (ms). `viaje` = {escala,salidaMin,demoraMin,tramos:[{desde,minutos,hechoMin,puntos}]}.
export function estadoViaje(viaje,ahora){
  const tr=viaje.tramos.at(-1),dur=tr.minutos*60000/viaje.escala;
  const p=Math.min(1,Math.max(0,(ahora-tr.desde)/dur));
  const total=tr.hechoMin+tr.minutos,hecho=tr.hechoMin+tr.minutos*p;
  return {p,progreso:hecho/total*100,restanteMin:tr.minutos*(1-p),punto:interpolar(tr.puntos,p),eta:hhmm(viaje.salidaMin+total+(viaje.demoraMin||0)),hora:hhmm(viaje.salidaMin+hecho),llegado:p>=1};
}

const W=640;
let proyector=null;
function crearProyector(mapa){
  const pts=[mapa.planta.punto,...mapa.clientes.map(c=>c.punto),...Object.values(mapa.rutas).flat().flatMap(r=>r.puntos)];
  const lat=pts.map(p=>p[0]),lng=pts.map(p=>p[1]);
  const pad=0.012,la0=Math.min(...lat)-pad,la1=Math.max(...lat)+pad,ln0=Math.min(...lng)-pad*1.6,ln1=Math.max(...lng)+pad*1.6;
  const H=Math.round(W*(la1-la0)/(ln1-ln0)*1.02);
  return {W,H:Math.min(Math.max(H,240),420),pt:p=>[(p[1]-ln0)/(ln1-ln0)*W,(la1-p[0])/(la1-la0)*Math.min(Math.max(H,240),420)]};
}
const lista=pts=>pts.map(q=>q.map(n=>n.toFixed(1)).join(',')).join(' ');
const corto=n=>String(n).replace(/ (S\.A\.C\.|E\.I\.R\.L\.|S\.R\.L\.)$/,'').replace(/^Distribuidora /,'').replace(/^Distribuciones /,'');

// Dibuja la planta, los clientes, las rutas (la elegida en azul, las alternativas punteadas) y un camión por viaje en curso.
export function mapaSVG(v,{viajes=[],ahoraSrv=Date.now(),alto=null}={}){
  const m=v.mapa;proyector=crearProyector(m);
  const P=proyector,pt=p=>P.pt(p);
  const activos=new Set(viajes.map(x=>x.cliente));
  const rutas=m.clientes.map(c=>(m.rutas[c.id]||[]).map(r=>{
    const enUso=viajes.some(x=>x.clienteId===c.id&&x.rutaId===r.id);
    return `<polyline points="${lista(r.puntos.map(pt))}" class="ruta-mapa ${r.principal?'principal':''} ${enUso?'en-uso':''}" fill="none"><title>${esc(r.nombre)}, ${r.viajeMin} min, tráfico ${esc((r.trafico||'').toLowerCase())}</title></polyline>`;
  }).join('')).join('');
  const recorridos=viajes.map(x=>x.viaje.tramos.map(t=>t.puntos?`<polyline points="${lista(t.puntos.map(pt))}" class="ruta-mapa recorrido" fill="none"/>`:'').join('')).join('');
  const [px,py]=pt(m.planta.punto);
  const clientes=m.clientes.map(c=>{const [x,y]=pt(c.punto);return `<g class="cliente-mapa ${activos.has(c.nombre)?'activo':''}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})"><circle r="7"/><text x="${x>W*.66?-11:11}" y="4" ${x>W*.66?'text-anchor="end"':''}>${esc(corto(c.nombre))}</text></g>`;}).join('');
  const camiones=viajes.map(x=>{
    const e=estadoViaje(x.viaje,ahoraSrv),[cx,cy]=e.punto?pt(e.punto):[px,py];
    return `<g class="camion-mapa" data-camion="${esc(x.clave)}" transform="translate(${cx.toFixed(1)} ${cy.toFixed(1)})"><circle r="11"/><path d="M-6 -3h8v6h-8zM2 -1h3l2 2v2h-5z" transform="translate(0 0)"/><text y="24" text-anchor="middle">${esc(x.placa)}</text></g>`;
  }).join('');
  const grilla=Array.from({length:6},(_,i)=>`<path d="M0 ${(P.H/6*(i+.5)).toFixed(0)}H${W}"/>`).join('')+Array.from({length:9},(_,i)=>`<path d="M${(W/9*(i+.5)).toFixed(0)} 0V${P.H}"/>`).join('');
  return `<svg class="mapa" viewBox="0 0 ${W} ${alto||P.H}" role="img" aria-label="Mapa esquemático de la planta, los clientes, las rutas y los camiones en ruta. Datos sintéticos.">
    <rect width="${W}" height="${alto||P.H}" rx="12" class="mapa-fondo"/><g class="mapa-grilla">${grilla}</g>
    ${rutas}${recorridos}
    <g class="planta-mapa" transform="translate(${px.toFixed(1)} ${py.toFixed(1)})"><rect x="-8" y="-8" width="16" height="16" rx="4"/><text x="12" y="4">${esc(m.planta.nombre)}</text></g>
    ${clientes}${camiones}
    <text x="${W-10}" y="${(alto||P.H)-10}" text-anchor="end" class="mapa-nota">Esquema con datos sintéticos</text></svg>`;
}

// Bucle de animación: mueve los camiones y actualiza avance, hora y llegada sin volver a pintar la página.
// Un temporizador (no un cuadro por pantalla) basta para ver el movimiento y no gasta batería con la pestaña oculta.
export function animar(S,alLlegar){
  const avisados=new Set();
  function actualizar(){
    const v=S.v;if(!v||document.hidden)return;
    const ahora=S.simAhora?S.simAhora():Date.now(),viajes=new Map();
    for(const x of v.viajes||[])viajes.set(`${x.caso}:${x.n}`,x.viaje);
    for(const c of v.casos||[])for(const e of c.entregas||[])if(e.seguimiento?.anim)viajes.set(`${c.id}:${e.n}`,e.seguimiento.anim);
    for(const [clave,viaje] of viajes){
      const est=estadoViaje(viaje,ahora),en=(a)=>document.querySelectorAll(`[data-${a}="${clave}"]`);
      for(const n of en('prog'))n.textContent=`${Math.floor(est.progreso)} %`;
      for(const n of en('barra'))n.style.width=`${est.progreso.toFixed(1)}%`;
      for(const n of en('eta'))n.textContent=est.eta;
      for(const n of en('hora'))n.textContent=est.hora;
      for(const n of en('gps'))if(est.punto)n.textContent=`${est.punto[0].toFixed(4)}, ${est.punto[1].toFixed(4)}`;
      for(const n of en('vel'))n.textContent=est.llegado?0:Math.round(32+10*Math.sin(est.progreso/9));
      for(const n of en('temp'))n.textContent=(Math.round((4.0+0.4*Math.sin(est.progreso/12))*10)/10).toFixed(1);
      for(const n of en('resta'))n.textContent=est.llegado?'Llegó al destino':`${Math.max(1,Math.ceil(est.restanteMin))} min por recorrer`;
      const g=document.querySelector(`[data-camion="${clave}"]`);
      if(g&&proyector&&est.punto){const [x,y]=proyector.pt(est.punto);g.setAttribute('transform',`translate(${x.toFixed(1)} ${y.toFixed(1)})`);}
      const marca=clave+viaje.tramos.at(-1).desde;
      if(est.llegado&&!avisados.has(marca)){avisados.add(marca);alLlegar?.(clave);}
    }
  }
  setInterval(actualizar,250);
  return actualizar;
}
