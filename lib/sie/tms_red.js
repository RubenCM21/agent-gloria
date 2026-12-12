// A5 TMS: red vial y ruteo. Los caminos se calculan sobre un grafo (nodos y tramos con velocidad, tipo y restricciones de camión), no sobre rutas fijas.
// HONESTIDAD DE DATOS: el grafo incluido es una red académica aproximada del este y norte de Lima (topología y coordenadas simplificadas). Para usar la geometría
// real de OpenStreetMap basta ejecutar `npm run importar-red`, que guarda las formas reales en lib/sie/red-geometria.js y este módulo las usa sin otro cambio.
// El tráfico, los cierres y el clima son sintéticos (modo académico) y se rotulan así en pantalla.
import {GEOMETRIA_REAL} from './red-geometria.js';
import {TMS_CFG} from './tms_cfg.js';

const R=6371.0088;
export const rad=d=>d*Math.PI/180;
export function km(a,b){
  const dLat=rad(b[0]-a[0]),dLng=rad(b[1]-a[1]),x=Math.sin(dLat/2)**2+Math.cos(rad(a[0]))*Math.cos(rad(b[0]))*Math.sin(dLng/2)**2;
  return 2*R*Math.asin(Math.min(1,Math.sqrt(x)));
}
export const rumbo=(a,b)=>{const y=Math.sin(rad(b[1]-a[1]))*Math.cos(rad(b[0])),x=Math.cos(rad(a[0]))*Math.sin(rad(b[0]))-Math.sin(rad(a[0]))*Math.cos(rad(b[0]))*Math.cos(rad(b[1]-a[1]));return (Math.atan2(y,x)*180/Math.PI+360)%360;};

// ---------- Datos de la red ----------
export const NODOS={
  PLA:['Planta Huachipa · Av. La Capitana 190',-11.9760,-76.9340],
  HUA:['Huachipa · Carretera Central',-11.9850,-76.9420],
  RPN:['Huachipa · Autopista Ramiro Prialé',-11.9890,-76.9290],
  VIT:['Vitarte · Carretera Central',-12.0170,-76.9330],
  ATE:['Ate · Vitarte',-12.0255,-76.9170],
  STC:['Santa Clara',-12.0000,-76.9610],
  SEP:['Separadora Industrial',-12.0290,-76.9530],
  RPM:['Ramiro Prialé · Santa Clara',-12.0150,-76.9640],
  PNU:['Puente Nuevo',-12.0380,-76.9840],
  EVA:['Evitamiento · Santa Anita',-12.0450,-76.9700],
  AGU:['El Agustino · Nicolás Ayllón',-12.0420,-77.0010],
  PHU:['Puente Huáscar · Evitamiento',-12.0230,-77.0100],
  SJP:['San Juan de Lurigancho · Av. Próceres',-12.0020,-77.0060],
  SJL:['SJL · Cliente Santa Mónica',-11.9895,-77.0080],
  WIE:['SJL · Av. Wiesse',-11.9700,-77.0030],
  CAN:['SJL · Canto Grande',-11.9550,-76.9900],
  LAM:['Línea Amarilla · Rímac',-12.0270,-77.0380],
  NAR:['Naranjal · Panamericana Norte',-11.9990,-77.0640],
  MEN:['Av. Mendiola',-11.9880,-77.0570],
  IZA:['Av. Carlos Izaguirre',-11.9790,-77.0630],
  UNV:['Av. Universitaria',-11.9840,-77.0800],
  OLI:['Los Olivos · Cliente Nuevo Camino',-11.9700,-77.0690],
  SER:['Grifo · Av. Separadora Industrial',-12.0225,-76.9585]       // abastecimiento de combustible
};
// [desde, hasta, nombre, km/h libres, tipo, forma intermedia, restricción de camión]
// Restricción: {pbvMax} siempre, o {pbvMax, horas:['07:00','09:00']} solo en ese horario.
export const TRAMOS=[
  ['PLA','HUA','Acceso Huachipa',25,'local'],
  ['PLA','RPN','Av. Huachipa',30,'avenida',[[-11.9835,-76.9315]]],
  ['HUA','STC','Carretera Central',35,'avenida',[[-11.9915,-76.9500],[-11.9960,-76.9570]]],
  ['HUA','VIT','Carretera Central · Vitarte',35,'avenida',[[-12.0010,-76.9380]]],
  ['VIT','ATE','Av. Nicolás de Piérola',25,'local'],
  ['RPN','RPM','Autopista Ramiro Prialé',70,'autopista',[[-11.9990,-76.9440],[-12.0080,-76.9550]]],
  ['RPN','VIT','Av. Los Eucaliptos',30,'avenida',[[-12.0030,-76.9310]]],
  ['RPM','SEP','Av. Separadora Industrial',40,'avenida'],
  ['SEP','VIT','Av. Separadora · Vitarte',35,'avenida',[[-12.0260,-76.9420]]],
  ['SEP','SER','Av. Separadora · Grifo',30,'local'],
  ['SER','VIT','Av. Separadora · Grifo Vitarte',30,'local'],
  ['STC','RPM','Av. Santa Clara',35,'avenida'],
  ['STC','PNU','Carretera Central · Puente Nuevo',35,'avenida',[[-12.0140,-76.9740]]],
  ['RPM','EVA','Ramiro Prialé · tramo sur',70,'autopista',[[-12.0300,-76.9670]]],
  ['EVA','PNU','Av. Evitamiento',55,'autopista'],
  ['PNU','AGU','Av. Nicolás Ayllón',40,'avenida'],
  ['AGU','PHU','Av. Riva Agüero',30,'avenida',[[-12.0330,-77.0060]],{pbvMax:6000,horas:['07:00','09:00']}],
  ['PHU','SJP','Av. Próceres de la Independencia',40,'avenida'],
  ['SJP','SJL','Av. Próceres · acceso SJL',25,'local'],
  ['SJP','WIE','Av. Wiesse',35,'avenida',[[-11.9860,-77.0040]]],
  ['WIE','CAN','Av. Canto Grande',35,'avenida'],
  ['WIE','SJL','Av. Los Jardines',25,'local'],
  ['AGU','LAM','Vía Expresa Línea Amarilla',60,'autopista',[[-12.0360,-77.0200]]],
  ['PHU','LAM','Av. Evitamiento · Rímac',50,'autopista',[[-12.0250,-77.0240]]],
  ['LAM','SJP','Puente Fernando Wiesse',40,'avenida',[[-12.0150,-77.0230]]],
  ['LAM','NAR','Panamericana Norte',60,'autopista',[[-12.0130,-77.0500]]],
  ['PHU','NAR','Av. Evitamiento · Naranjal',50,'autopista',[[-12.0200,-77.0380],[-12.0080,-77.0560]]],
  ['NAR','MEN','Av. Alfredo Mendiola',45,'avenida'],
  ['MEN','IZA','Av. Mendiola · Izaguirre',35,'avenida'],
  ['NAR','IZA','Av. Carlos Izaguirre',35,'avenida',[[-11.9900,-77.0640]],{pbvMax:8000}],
  ['IZA','OLI','Av. Izaguirre · acceso Los Olivos',25,'local'],
  ['MEN','OLI','Av. Los Olivos',30,'avenida',[[-11.9790,-77.0640]]],
  ['NAR','UNV','Av. Naranjal',40,'avenida',[[-11.9910,-77.0720]]],
  ['UNV','OLI','Av. Universitaria',35,'avenida']
];
export const ID_NODO_CLIENTE={'CLI-LA-001':'ATE','CLI-SM-002':'SJL','CLI-NC-003':'OLI',
  'CLI-AM-004':'LAM','CLI-BU-005':'IZA','CLI-MI-006':'MEN','CLI-CA-007':'AGU','CLI-SW-008':'WIE','CLI-DG-009':'CAN','CLI-PU-010':'UNV','CLI-CR-011':'PHU','CLI-SC-012':'STC','CLI-TV-013':'VIT'};
export const PLANTA_NODO='PLA',GRIFO_NODO='SER';

// ---------- Construcción del grafo ----------
const nodos=Object.fromEntries(Object.entries(NODOS).map(([id,[nombre,lat,lng]])=>[id,{id,nombre,lat,lng,p:[lat,lng],ady:[]}]));
export const aristas=[];
const hh=t=>{const [h,m]=t.split(':').map(Number);return h*60+m;};
for(const [a,b,nombre,vel,tipo,forma=[],restr=null] of TRAMOS){
  const id=`${a}-${b}`;
  const real=GEOMETRIA_REAL[id];
  const geom=real?.length>1?real:[nodos[a].p,...forma,nodos[b].p];
  const cum=[0];for(let i=1;i<geom.length;i++)cum.push(cum[i-1]+km(geom[i-1],geom[i]));
  const e={id,a,b,nombre,vel,tipo,geom,cum,km:cum.at(-1),restr:restr?{pbvMax:restr.pbvMax,horas:restr.horas?[hh(restr.horas[0]),hh(restr.horas[1])]:null}:null,real:!!real};
  aristas.push(e);
  nodos[a].ady.push({e,a,b,dir:1});nodos[b].ady.push({e,a:b,b:a,dir:-1});
}
export const RED={nodos,aristas,porId:Object.fromEntries(aristas.map(e=>[e.id,e])),geometriaReal:aristas.every(e=>e.real)};
export const nodo=id=>RED.nodos[id];
export const geomDir=(e,dir)=>dir===1?e.geom:[...e.geom].reverse();
export const cumDir=(e,dir)=>dir===1?e.cum:[...e.cum].reverse().map(x=>e.km-x);

// ---------- Tráfico sintético y eventos ----------
// Factor de tiempo (≥1) por hora y tipo de vía: picos de 07:00–09:30 y 17:30–20:00.
export function factorHora(min,tipo){
  const m=((min%1440)+1440)%1440,pico=(c,w)=>Math.exp(-(((m-c)/w)**2));
  const f=Math.max(pico(8*60+10,70),pico(18*60+40,85));
  const amp={autopista:0.7,avenida:0.55,local:0.18}[tipo]??0.3;
  return 1+amp*f;
}
// Eventos de vía vigentes en el instante `abs`: [{aristas:Set|[],factor,cerrada,desde,hasta,pbvMax?}]
const vigente=(ev,abs)=>(ev||[]).filter(x=>x.estado!=='RESUELTO'&&x.desde<=abs+1e-6&&abs<x.hasta);
export function estadoTramo(e,abs,ev){
  let factor=1,cerrada=false;
  for(const x of vigente(ev,abs)){
    if(x.global){factor*=x.factor||1;continue;}
    if(x.aristas?.includes(e.id)){factor*=x.factor||1;if(x.cerrada)cerrada=true;}
  }
  return {factor,cerrada};
}
// Minutos de recorrer un tramo empezando en `abs` (sin considerar cambios de factor a mitad del tramo, que son cortos).
export function minutosTramo(e,abs,ev){
  const t=estadoTramo(e,abs,ev),base=e.km/(e.vel/60);
  return base*factorHora(abs%1440,e.tipo)*t.factor;
}
export function restringido(e,abs,pbv){
  if(!e.restr||!pbv)return false;
  const m=((abs%1440)+1440)%1440;
  if(e.restr.horas&&!(m>=e.restr.horas[0]&&m<e.restr.horas[1]))return false;
  return pbv>e.restr.pbvMax;
}
export const semaforo=factor=>factor>=TMS_CFG.semaforo.alto?'Alto':factor>=TMS_CFG.semaforo.medio?'Medio':'Bajo';

// ---------- Ruteo de menor tiempo (Dijkstra dependiente del tiempo) ----------
// `desde`/`hasta`: id de nodo. `abs`: minuto absoluto de salida. `pbv`: peso bruto del vehículo (restricciones). `evitar`: ids de tramos vetados.
export function ruta({desde,hasta,abs,pbv=0,ev=[],evitar=[],penalizar={}}){
  if(!nodos[desde]||!nodos[hasta])return null;
  if(desde===hasta)return {nodos:[desde],tramos:[],km:0,min:0,geom:[nodos[desde].p],cum:[0],ini:abs,fin:abs};
  const mejor={[desde]:abs},previo={},cola=[[abs,desde]],hecho=new Set(),veto=new Set(evitar);
  while(cola.length){
    cola.sort((x,y)=>x[0]-y[0]);
    const [t,u]=cola.shift();
    if(hecho.has(u))continue;hecho.add(u);
    if(u===hasta)break;
    for(const {e,b,dir} of nodos[u].ady){
      if(hecho.has(b)||veto.has(e.id))continue;
      if(restringido(e,t,pbv))continue;
      if(estadoTramo(e,t,ev).cerrada)continue;
      const dt=minutosTramo(e,t,ev)*(penalizar[e.id]||1),nt=t+dt;
      if(mejor[b]===undefined||nt<mejor[b]-1e-9){mejor[b]=nt;previo[b]={u,e,dir,t0:t,dt};cola.push([nt,b]);}
    }
  }
  if(mejor[hasta]===undefined)return null;
  const cadena=[];for(let n=hasta;n!==desde;n=previo[n].u)cadena.push(previo[n]);cadena.reverse();
  return armarRuta(cadena,desde,abs,ev);
}
// Ensambla geometría continua y la línea de tiempo por tramo (cada tramo con su propio factor a la hora en que se recorre).
function armarRuta(cadena,desde,abs,ev){
  const tramos=[],geom=[],cum=[];let t=abs,k=0;
  for(const {e,dir} of cadena){
    const g=geomDir(e,dir),c=cumDir(e,dir),dt=minutosTramo(e,t,ev),f=estadoTramo(e,t,ev).factor*factorHora(t%1440,e.tipo);
    const i0=geom.length?geom.length-1:0;
    for(let i=geom.length?1:0;i<g.length;i++){geom.push(g[i]);cum.push(k+c[i]);}
    tramos.push({id:e.id,nombre:e.nombre,tipo:e.tipo,dir,a:dir===1?e.a:e.b,b:dir===1?e.b:e.a,t0:t,t1:t+dt,k0:k,k1:k+e.km,i0,i1:geom.length-1,factor:Math.round(f*100)/100,trafico:semaforo(f)});
    t+=dt;k+=e.km;
  }
  const ruta=[desde,...tramos.map(x=>x.b)];
  return {nodos:ruta,tramos,km:k,min:t-abs,geom,cum,ini:abs,fin:t};
}
// Las k mejores rutas distintas (la mejor y variantes que evitan un tramo clave de la anterior).
export function alternativas(par,k=3){
  const base=ruta(par);if(!base)return [];
  const lista=[base],vistas=new Set([base.tramos.map(x=>x.id).join()]);
  for(const x of [...base.tramos].sort((a,b)=>b.k1-b.k0-(a.k1-a.k0))){
    if(lista.length>=k)break;
    const r=ruta({...par,evitar:[...(par.evitar||[]),x.id]});
    if(!r)continue;const clave=r.tramos.map(y=>y.id).join();
    if(!vistas.has(clave)){vistas.add(clave);lista.push(r);}
  }
  return lista;
}

// ---------- Posición sobre la geometría (por distancia recorrida, no por proporción de tiempo) ----------
export function puntoEnKm(geom,cum,kmPos){
  if(!geom?.length)return null;
  if(kmPos<=0)return {p:geom[0],rumbo:geom.length>1?rumbo(geom[0],geom[1]):0,i:0};
  const total=cum.at(-1);if(kmPos>=total)return {p:geom.at(-1),rumbo:geom.length>1?rumbo(geom.at(-2),geom.at(-1)):0,i:geom.length-1};
  let lo=0,hi=cum.length-1;
  while(hi-lo>1){const m=(lo+hi)>>1;if(cum[m]<=kmPos)lo=m;else hi=m;}
  const f=(kmPos-cum[lo])/Math.max(1e-9,cum[hi]-cum[lo]);
  return {p:[geom[lo][0]+(geom[hi][0]-geom[lo][0])*f,geom[lo][1]+(geom[hi][1]-geom[lo][1])*f],rumbo:rumbo(geom[lo],geom[hi]),i:lo};
}
// Dónde está un vehículo en `abs` sobre un tramo de ruta con su línea de tiempo: km recorrido, punto, rumbo, velocidad y tramo vigente.
export function posicionEnRuta(r,abs){
  if(!r?.tramos?.length)return {km:0,p:r?.geom?.[0]||null,rumbo:0,vel:0,tramo:null,fin:true};
  if(abs<=r.tramos[0].t0)return {km:0,...puntoEnKm(r.geom,r.cum,0),vel:0,tramo:r.tramos[0],fin:false};
  const u=r.tramos.at(-1);
  if(abs>=u.t1)return {km:r.km,...puntoEnKm(r.geom,r.cum,r.km),vel:0,tramo:u,fin:true};
  const t=r.tramos.find(x=>abs>=x.t0&&abs<x.t1)||u;
  const f=(abs-t.t0)/Math.max(1e-9,t.t1-t.t0),kmPos=t.k0+(t.k1-t.k0)*f;
  const pt=puntoEnKm(r.geom,r.cum,kmPos);
  return {km:kmPos,...pt,vel:Math.round((t.k1-t.k0)/Math.max(1e-9,(t.t1-t.t0)/60)),tramo:t,fin:false};
}
// Recorta la ruta desde la posición `abs` hacia adelante: el vehículo termina el tramo en que está y desde ahí se recalcula.
export function restoDeRuta(r,abs){
  const pos=posicionEnRuta(r,abs);if(!pos.tramo)return null;
  const t=pos.tramo,nodoSiguiente=t.b;
  return {pos,nodoSiguiente,tramo:t,restoTramoKm:t.k1-pos.km,restoTramoMin:Math.max(0,t.t1-abs)};
}
// Nodo más cercano a un punto (para ubicar un incidente o un vehículo detenido sobre la red).
export function nodoCercano(p){let m=null,d=Infinity;for(const n of Object.values(nodos)){const x=km(p,n.p);if(x<d){d=x;m=n;}}return m;}
export const redResumen=()=>({nodos:Object.values(nodos).map(n=>({id:n.id,nombre:n.nombre,p:n.p})),tramos:aristas.map(e=>({id:e.id,nombre:e.nombre,tipo:e.tipo,km:Math.round(e.km*100)/100,geom:e.geom.map(q=>[Math.round(q[0]*1e5)/1e5,Math.round(q[1]*1e5)/1e5]),restr:e.restr?{pbvMax:e.restr.pbvMax,horas:e.restr.horas?e.restr.horas.map(m=>`${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`):null}:null})),
  fuente:RED.geometriaReal?'Geometría de OpenStreetMap importada':'Red vial académica aproximada (topología simplificada)'});
