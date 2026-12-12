// A4 WES: motor de tareas del almacén. Cada movimiento es una tarea de trabajo con recurso (operario y equipo), origen, destino, ruta por
// los pasillos, duración y avance sobre el reloj global. El plan de cada tarea se calcula al crearla (sin azar), de modo que acelerar,
// pausar o recargar la pantalla no cambia nada: lo que se ve en el 3D es la posición que le toca a esa hora. Los recursos no se solapan.
import {distribucion,geometria,lugaresZona} from '../../public/sie/geometria.js';
import {siguienteId,registrar,suma,producto} from './base.js';
import {absDe,fijarAbs,hhmm,MIN_DIA,horaAbs} from './reloj.js';
import {mover} from './wms.js';

// Parámetros académicos de la especificación (todos configurables).
export const WES_CFG={
  velMontacargas:90,         // m/min (1,5 m/s)
  velOperario:60,            // m/min (1 m/s)
  tomarMin:0.75,dejarMin:0.75,           // tomar y dejar una paleta: 45 s
  recepcionMinLote:3,verificacionMinPaleta:2,
  cajasHora:{seco:120,frio:90},packingHora:160,verificacionHora:200,muelleMin:10,cargaPaletasHora:12,
  bateriaMinima:20,bateriaPorMetro:0.035,recargaMin:45,
  turnos:[[360,840],[840,1320]]               // 06:00–14:00 y 14:00–22:00
};

const SEMILLA_RECURSOS=[
  ...[0,1,2,3,4,5].map(i=>({id:`OPE-0${i+1}`,tipo:'OPERARIO',nombre:`Operario ${i+1}`,turno:i<3?[360,840]:[840,1320],habilidades:['RECEPCION','MONTACARGAS','PICKING','PACKING','CONTEO']})),
  {id:'MC-01',tipo:'MONTACARGAS',nombre:'Montacargas 1',almacen:'ALM-HUA',bateria:100},
  {id:'MC-02',tipo:'MONTACARGAS',nombre:'Montacargas 2',almacen:'ALM-HUA',bateria:100},
  {id:'MC-03',tipo:'MONTACARGAS',nombre:'Montacargas cámara fría',almacen:'ALM-FRIO',bateria:100},
  {id:'TP-01',tipo:'TRANSPALETA',nombre:'Transpaleta 1',almacen:'ALM-HUA',bateria:100},
  {id:'TP-02',tipo:'TRANSPALETA',nombre:'Transpaleta 2',almacen:'ALM-HUA',bateria:100},
  {id:'AND-01',tipo:'MUELLE',nombre:'Andén de recepción',almacen:'ALM-HUA'},
  {id:'AND-02',tipo:'MUELLE',nombre:'Andén de despacho',almacen:'ALM-HUA'}
];

export const ALMACENES_ACTIVOS=['ALM-HUA','ALM-FRIO'];
const capas={};
export const capa=id=>capas[id]||(capas[id]={d:distribucion(id),G:geometria(distribucion(id))});
export const posicionDe=(almacen,ub)=>capa(almacen).G.pos(ub);

// ---------- Estado ----------
export function wes(s){
  const w=s.wms||(s.wms={palets:[],mov:[],causas:{},iniciado:false});
  if(!w.wes){
    const pos=a=>{const G=capa(a).G;return G.pos('RECEPCIÓN');};
    w.wes={recursos:SEMILLA_RECURSOS.map(r=>({estado:'ACTIVO',libre:0,noDisponible:[],...r,pos:r.almacen?{x:pos(r.almacen).x,z:pos(r.almacen).z}:{x:2,z:20},almacen:r.almacen||null})),
      tareas:[],agenda:[],alertas:[],bloqueadas:[],incidencias:[],conteos:[],termico:[],costos:[],historicas:0};
  }
  return w.wes;
}
const ocupadas=(w,almacen)=>{
  const u=new Set(w.palets.filter(p=>p.almacen===almacen).flatMap(p=>[p.ubicacion,p.destino].filter(Boolean)));
  for(const b of wes({wms:w}).bloqueadas||[])u.add(b);return u;
};

// ---------- Lugares ----------
function lugarZona(w,almacen,prefijo,zona){
  const usadas=ocupadas(w,almacen),max=lugaresZona(capa(almacen).d,zona);
  for(let i=1;i<=max;i++){const u=`${prefijo}-${String(i).padStart(2,'0')}`;if(!usadas.has(u))return u;}
  return null;
}
export const lugarRecepcion=(w,a)=>lugarZona(w,a,'REC','RECEPCION');
export const lugarCuarentena=(w,a)=>lugarZona(w,a,'Q-INSP','INSP');
export const lugarBloqueo=(w,a)=>lugarZona(w,a,'Q-RET','RET');
export const lugarMuelle=(w,a)=>lugarZona(w,a,'DSP','DESPACHO');
export const libresZona=(w,a,prefijo,zona)=>{const usadas=ocupadas(w,a),max=lugaresZona(capa(a).d,zona);let n=0;for(let i=1;i<=max;i++)if(!usadas.has(`${prefijo}-${String(i).padStart(2,'0')}`))n++;return n;};

// Posición de rack: se filtran las incompatibles (cadena de frío, bloqueadas, ocupadas) y entre las posibles se elige por rotación:
// lo que sale rápido cerca del despacho y en niveles bajos; lo lento, atrás y arriba.
export function lugarRack(s,almacen,prod){
  const w=s.wms,{d,G}=capa(almacen),usadas=ocupadas(w,almacen),p=producto(s,prod);
  if(p.frio!==(almacen==='ALM-FRIO'))return null;
  const rapido=p.vidaUtil<=60||p.liberacionDias<=1,desp=d.zonas.DESPACHO;
  let mejor=null,mejorP=Infinity;
  for(let n=1;n<=d.niveles;n++)for(let b=1;b<=d.bahias;b++)for(const f of d.filas){
    const u=`${d.prefijo}-${f}${String(b).padStart(2,'0')}-${n}`;if(usadas.has(u))continue;
    const q=G.pos(u),dist=Math.abs(q.x-(desp.x+desp.w/2))+Math.abs(q.z-desp.z);
    const puntaje=rapido?dist+(n-1)*9:-dist*0.4+(n-1)*2;
    if(puntaje<mejorP){mejorP=puntaje;mejor=u;}
  }
  return mejor;
}
export function ocupacionRack(s,almacen){
  const {d}=capa(almacen),total=d.filas.length*d.bahias*d.niveles;
  const usados=s.wms.palets.filter(p=>p.almacen===almacen&&new RegExp(`^${d.prefijo}-[A-D]\\d{2}-\\d$`).test(p.ubicacion)).length;
  return {usados,total,pct:Math.round(usados/total*1000)/10};
}

// ---------- Disponibilidad de recursos ----------
const MARGEN=1e-6;
const FINAL=new Set(['COMPLETADA','CANCELADA','INTERRUMPIDA']);
function enTurno(r,t){
  if(r.tipo!=='OPERARIO')return t;
  const m=((t%MIN_DIA)+MIN_DIA)%MIN_DIA,dia=t-m;
  if(m>=r.turno[0]&&m<r.turno[1])return t;
  return m<r.turno[0]?dia+r.turno[0]:dia+MIN_DIA+r.turno[0];
}
function fueraDeAveria(r,t){
  let x=t;for(let i=0;i<6;i++){const v=r.noDisponible.find(n=>x>=n.desde-MARGEN&&x<n.hasta-MARGEN);if(!v)return x;x=v.hasta;}return x;
}
export function inicioPosible(recs,minimo){
  let t=minimo;
  for(let i=0;i<12;i++){
    const antes=t;
    for(const r of recs){t=Math.max(t,r.libre);t=enTurno(r,t);t=fueraDeAveria(r,t);}
    if(t===antes)break;
  }
  return t;
}
const operativo=(r,extra)=>r.estado==='ACTIVO'&&(!extra||extra(r));

// Elige operario y equipo que antes terminan la tarea. Devuelve null si no hay con quién hacerla.
function elegirRecursos(w,{almacen,equipo='MONTACARGAS',minimo,distOrigen,distTotal,solo=false}){
  const E=wes({wms:w}),ops=E.recursos.filter(r=>r.tipo==='OPERARIO'&&operativo(r));
  const eqs=equipo?E.recursos.filter(r=>r.tipo===equipo&&r.almacen===almacen&&operativo(r)):[null];
  let mejor=null;
  for(const op of ops)for(const eq of eqs){
    const ini=inicioPosible(eq?[op,eq]:[op],minimo);
    const vel=eq?WES_CFG.velMontacargas:WES_CFG.velOperario;
    const aOrigen=eq?Math.hypot(eq.pos.x-distOrigen.x,eq.pos.z-distOrigen.z)*1.3/vel:0;
    const fin=ini+aOrigen+distTotal/vel;
    if(!mejor||fin<mejor.fin-MARGEN)mejor={op,eq,ini,fin};
  }
  return mejor;
}

// ---------- Tareas de movimiento ----------
const nuevaTarea=(s,t)=>{const E=wes(s);const x={id:siguienteId(s,'WT',5),estado:'PROGRAMADA',creada:absDe(s),...t};E.tareas.push(x);return x;};
const largoRuta=r=>r.reduce((t,p,k)=>k?t+Math.hypot(p[0]-r[k-1][0],p[1]-r[k-1][1]):0,0);

// Programa que una paleta pase de su ubicación a `hacia`. Reserva el destino antes de mover y deja la ruta, los tiempos y los recursos.
export function programarMovimiento(s,p,{hacia,tipo='UBICACION',minimo=null,ref=null,motivo='',equipo='MONTACARGAS',prioridad=0}){
  const w=s.wms,E=wes(s),{G}=capa(p.almacen);
  const o=p.punto||G.pos(p.ubicacion),t=G.pos(hacia);
  if(!o||!t)return null;
  const ahora=absDe(s),desde=Math.max(ahora,minimo??ahora);
  const aproxO=p.punto?{x:p.punto.x,z:p.punto.z}:G.aproximacion(o),aproxT=G.aproximacion(t);
  const ruta=G.ruta(aproxO,aproxT),largo=largoRuta(ruta);
  const sel=elegirRecursos(w,{almacen:p.almacen,equipo,minimo:desde,distOrigen:aproxO,distTotal:largo});
  if(!sel)return null;
  const {op,eq}=sel,vel=eq?WES_CFG.velMontacargas:WES_CFG.velOperario;
  // Recarga previa si la batería no alcanza.
  let ini=sel.ini;
  if(eq&&eq.bateria<WES_CFG.bateriaMinima){
    const rec=nuevaTarea(s,{tipo:'RECARGA',almacen:p.almacen,equipo:eq.id,operario:op.id,ini,fin:ini+WES_CFG.recargaMin,estado:'PROGRAMADA',detalle:`Recarga de ${eq.nombre}`});
    eq.libre=rec.fin;eq.bateria=100;ini=inicioPosible([op,eq],rec.fin);op.libre=Math.max(op.libre,rec.fin);
  }
  const vacio=eq?G.ruta(eq.pos,aproxO):[[op.pos.x,op.pos.z],[aproxO.x,aproxO.z]],tv=largoRuta(vacio)/vel;
  const t1=ini+tv,t2=t1+WES_CFG.tomarMin,t3=t2+largo/vel,fin=t3+WES_CFG.dejarMin;
  const tarea=nuevaTarea(s,{tipo,almacen:p.almacen,paleta:p.id,lote:p.lote,producto:p.producto,cajas:p.cajas,desde:p.ubicacion,hacia,ref,motivo,
    operario:op.id,equipo:eq?.id||null,ini,t1,t2,t3,fin,rutaVacio:vacio,rutaCarga:ruta,prioridad});
  op.libre=fin;op.pos={x:aproxT.x,z:aproxT.z};
  if(eq){eq.libre=fin;eq.pos={x:aproxT.x,z:aproxT.z};eq.bateria=Math.max(0,eq.bateria-(largoRuta(vacio)+largo)*WES_CFG.bateriaPorMetro);}
  p.destino=hacia;p.tarea=tarea.id;
  return tarea;
}

// Efecto de una tarea terminada: la paleta llega, queda el movimiento y se avisa a quien espera.
const GANCHOS={};
export const alTerminar=(tipo,fn)=>{GANCHOS[tipo]=fn;};
function terminar(s,t){
  const w=s.wms;t.estado='COMPLETADA';
  const p=w.palets.find(x=>x.id===t.paleta);
  if(p&&t.hacia&&p.tarea===t.id){
    const desde=p.ubicacion;p.ubicacion=t.hacia;p.destino=null;p.tarea=null;p.punto=null;
    if(desde!==t.hacia)mover(s,w,{tipo:t.tipo==='RECEPCION_UBIC'?'INGRESO':t.tipo==='CARGA'?'CARGA':t.tipo==='PICKING'?'PICKING':'REUBICAR',p,desde,hacia:t.hacia,cajas:p.cajas,motivo:t.motivo||'Movimiento del almacén',ref:t.ref||t.id,tarea:t.id});
  }
  const L=s.lotes.find(x=>x.id===t.lote);if(L&&p)L.ubicacion=L.estado==='LIBERADO'?p.ubicacion:L.ubicacion;
  GANCHOS[t.tipo]?.(s,t,p);
}

// ---------- Recepción física del lote producido ----------
// Llega a las 3 min por lote, cada paleta se verifica en 2 min y pasa a cuarentena. Todo se programa de una vez sobre el reloj.
export function recibirLote(s,l,{pallets}){
  const E=wes(s),w=s.wms,ahora=absDe(s);
  const operarios=E.recursos.filter(r=>r.tipo==='OPERARIO'&&operativo(r));
  const sel=elegirRecursos(w,{almacen:l.almacen,equipo:null,minimo:ahora,distOrigen:{x:2,z:20},distTotal:0});
  const arribo=nuevaTarea(s,{tipo:'LLEGADA',almacen:l.almacen,lote:l.id,producto:l.producto,cajas:l.cajas,operario:sel?.op.id||null,ini:sel?.ini??ahora,fin:(sel?.ini??ahora)+WES_CFG.recepcionMinLote,
    detalle:`Llegada del lote ${l.id} (${pallets.length} paletas) al andén de recepción`});
  if(sel){sel.op.libre=arribo.fin;}
  let t=arribo.fin,ultima=arribo.fin;
  for(const p of pallets){
    const v=elegirRecursos(w,{almacen:l.almacen,equipo:null,minimo:t,distOrigen:{x:2,z:20},distTotal:0});
    if(!v)break;
    const fin=v.ini+WES_CFG.verificacionMinPaleta;
    nuevaTarea(s,{tipo:'VERIFICACION',almacen:l.almacen,paleta:p.id,lote:l.id,producto:l.producto,cajas:p.cajas,operario:v.op.id,ini:v.ini,fin,detalle:`Verificación física de ${p.id}`});
    v.op.libre=fin;ultima=Math.max(ultima,fin);
    const q=lugarCuarentena(w,l.almacen);
    if(q){const m=programarMovimiento(s,p,{hacia:q,tipo:'RECEPCION_UBIC',minimo:fin,ref:l.id,motivo:`Recepción del lote ${l.id}: a cuarentena`});if(m)ultima=Math.max(ultima,m.fin);}
    else alertar(s,{clave:`cuarentena:${l.almacen}`,nivel:'alta',titulo:'Cuarentena sin lugar',detalle:`La zona de cuarentena está llena: ${p.id} espera en recepción hasta que se libere un lugar.`});
  }
  l.recepcion={llegada:arribo.ini,fin:ultima,paletas:pallets.length};
  return l.recepcion;
}

// ---------- Cambios de zona por la decisión de calidad ----------
// Libera: la mercadería pasa de cuarentena al rack (ubicación definitiva). Bloquea: pasa a la zona de bloqueo.
export function reubicarLote(s,l){
  const w=s.wms;if(!w)return 0;let n=0;
  const destino=l.estado==='LIBERADO'?'RACK':l.estado==='RETENIDO'?'BLOQUEO':l.estado==='RECHAZADO'?'RECHAZO':'CUARENTENA';
  for(const p of w.palets.filter(x=>x.lote===l.id&&!x.tarea&&!x.staging)){
    const zonaActual=p.ubicacion.startsWith('Q-INSP')||p.ubicacion.startsWith('REC-')?'CUARENTENA':p.ubicacion.startsWith('Q-RET')?'BLOQUEO':p.ubicacion.startsWith('Q-RECH')?'RECHAZO':p.ubicacion.startsWith('DSP-')?'MUELLE':'RACK';
    if(zonaActual===destino||zonaActual==='MUELLE')continue;
    let hacia=null;
    if(destino==='RACK')hacia=lugarRack(s,p.almacen,p.producto);
    else if(destino==='BLOQUEO')hacia=lugarBloqueo(w,p.almacen);
    else if(destino==='RECHAZO')hacia=lugarZona(w,p.almacen,'Q-RECH','RECH');
    else hacia=lugarCuarentena(w,p.almacen);
    if(!hacia){alertar(s,{clave:`lugar:${l.id}`,nivel:'alta',titulo:`Sin lugar para ${l.id}`,detalle:`No hay posición compatible libre para ${p.id}; queda donde está hasta que se libere una.`});continue;}
    if(programarMovimiento(s,p,{hacia,tipo:'UBICACION',ref:l.id,motivo:destino==='RACK'?`Lote ${l.id} liberado: ubicación definitiva`:destino==='BLOQUEO'?`Lote ${l.id} bloqueado: pasa a la zona de bloqueo`:`Lote ${l.id}: cambio de zona`}))n++;
  }
  return n;
}

// ---------- Alertas del almacén (una sola constancia mientras dure) ----------
export function alertar(s,{clave,nivel='media',titulo,detalle,lote=null}){
  const E=wes(s),vieja=E.alertas.find(a=>a.clave===clave&&!a.cerrada);
  if(vieja){vieja.detalle=detalle;return vieja;}
  const a={id:siguienteId(s,'ALW',4),clave,nivel,titulo,detalle,lote,desde:absDe(s),cerrada:null};E.alertas.push(a);
  registrar(s,{agente:'A4',nivel:nivel==='alta'?'alerta':'ejecuta',titulo,detalle,regla:'ALM-10 Todo lo que sale del carril normal queda a la vista con su causa.'});
  return a;
}
export function cerrarAlerta(s,clave){
  const E=wes(s);for(const a of E.alertas.filter(x=>x.clave===clave&&!x.cerrada))a.cerrada=absDe(s);
}

// ---------- Motor de eventos ----------
// Eventos propios del WES: tareas que terminan y agenda de otros agentes (calidad, mantenimiento).
const MANEJADORES={};
export const alLlegar=(tipo,fn)=>{MANEJADORES[tipo]=fn;};
export const agendar=(s,t,tipo,datos={})=>{const E=wes(s);E.agenda.push({id:siguienteId(s,'AGW',5),t,tipo,...datos});E.agenda.sort((a,b)=>a.t-b.t);};
const FUENTES=[];
// Una fuente «menor» (p. ej. el consumo de insumos cada 15 min) mueve el reloj pero no es un hito para «próximo evento».
export const fuenteDeEventos=(fn,{menor=false}={})=>FUENTES.push({fn,menor});
// soloMayores: el botón «próximo evento» se salta los pasos menores (p. ej. cada recojo de leche); esos pasos igual ocurren al avanzar.
export function proximoEvento(s,{soloMayores=false}={}){
  const E=wes(s);let m=Infinity;
  for(const t of E.tareas)if(!FINAL.has(t.estado)&&t.fin<m)m=t.fin;
  const ag=soloMayores?E.agenda.find(x=>!x.menor):E.agenda[0];
  if(ag&&ag.t<m)m=ag.t;
  for(const f of FUENTES){if(soloMayores&&f.menor)continue;const x=f.fn(s);if(x!==null&&x!==undefined&&x<m)m=x;}
  return Number.isFinite(m)?m:null;
}
// Procesa, en orden cronológico, todo lo que ocurre hasta `hasta` (nunca cruza la medianoche). `gancho` corre las reglas de los agentes.
let GANCHO_REGLAS=()=>{};
export const ganchoReglas=fn=>{GANCHO_REGLAS=fn;};
export function avanzarHasta(s,hasta){
  const E=wes(s);let guarda=0;
  for(;;){
    if(++guarda>20000)break;
    const t=proximoEvento(s);
    if(t===null||t>hasta+MARGEN)break;
    const ahora=absDe(s);
    // ¿Este instante también es un hito de una fuente (fin de una orden, fase de un viaje, tarea de piso)? Entonces las reglas deben correr
    // aunque coincida con un evento silencioso de la agenda (antes se saltaban y la orden quedaba sin registrar hasta el siguiente evento).
    const deFuente=FUENTES.some(f=>{const x=f.fn(s);return x!==null&&x!==undefined&&x<=t+MARGEN;});
    if(t>ahora)fijarAbs(s,t);
    let hecho=false,soloSilencio=!deFuente;
    for(const x of E.tareas.filter(y=>!FINAL.has(y.estado)&&y.fin<=t+MARGEN).sort((a,b)=>a.fin-b.fin)){terminar(s,x);hecho=true;soloSilencio=false;}
    while(E.agenda.length&&E.agenda[0].t<=t+MARGEN){const ev=E.agenda.shift();MANEJADORES[ev.tipo]?.(s,ev);hecho=true;if(!ev.silencioso)soloSilencio=false;}
    const nAg=E.agenda.length,nTa=E.tareas.length,nEv=s.eventos?.length||0;
    // Un evento «silencioso» (la revisión horaria) no cambia el trabajo de los agentes: no hace falta correr todas sus reglas por él.
    if(!(hecho&&soloSilencio&&E.agenda.length===nAg&&E.agenda.every(x=>x.t>t+MARGEN)))GANCHO_REGLAS(s);
    // Si las reglas dejaron trabajo nuevo para este mismo instante, se vuelve a pasar por aquí sin mover el reloj.
    const nuevoTrabajo=E.agenda.length!==nAg||E.tareas.length!==nTa||(s.eventos?.length||0)!==nEv;
    if(!hecho&&!nuevoTrabajo&&proximoEvento(s)===t){/* fuente externa sin efecto: se evita el bucle */fijarAbs(s,t+0.001);}
  }
  if(absDe(s)<hasta)fijarAbs(s,hasta);
  // Poda de tareas antiguas para que la sesión no crezca sin límite.
  const limite=hasta-2*MIN_DIA,viejas=E.tareas.filter(x=>x.estado==='COMPLETADA'&&x.fin<limite);
  if(viejas.length>300){E.historicas+=viejas.length;E.tareas=E.tareas.filter(x=>!viejas.includes(x));}
}

// ---------- Replanificación (incidentes) ----------
export function recalcularLibres(s){
  const E=wes(s),ahora=absDe(s);
  for(const r of E.recursos)r.libre=E.tareas.filter(t=>(t.operario===r.id||t.equipo===r.id)&&!FINAL.has(t.estado)).reduce((m,t)=>Math.max(m,t.fin),ahora);
}
// Dónde está una paleta que va en camino a la hora `abs` (sobre la ruta cargada).
export function puntoEnRuta(t,abs){
  const r=t.rutaCarga;if(!r||r.length<2||abs<t.t2)return null;
  const f=Math.min(1,Math.max(0,(abs-t.t2)/Math.max(1e-6,t.t3-t.t2))),total=largoRuta(r);let obj=f*total;
  for(let i=1;i<r.length;i++){const d=Math.hypot(r[i][0]-r[i-1][0],r[i][1]-r[i-1][1]);if(obj<=d||i===r.length-1){const k=d?Math.min(1,obj/d):1;return {x:r[i-1][0]+(r[i][0]-r[i-1][0])*k,y:0,z:r[i-1][1]+(r[i][1]-r[i-1][1])*k};}obj-=d;}
  return null;
}
// Saca de servicio un recurso durante una ventana y vuelve a programar lo que dependía de él, conservando el avance de lo que ya empezó.
export function replanificar(s,recursoId,{desde,hasta}){
  const E=wes(s),w=s.wms,r=E.recursos.find(x=>x.id===recursoId),ahora=absDe(s),afectadas=[],nuevas=[];
  r.noDisponible.push({desde,hasta});
  const lista=E.tareas.filter(t=>!FINAL.has(t.estado)&&(t.operario===recursoId||t.equipo===recursoId)&&t.fin>desde).sort((a,b)=>a.ini-b.ini);
  for(const t of lista){
    const p=t.paleta?w.palets.find(x=>x.id===t.paleta):null,enCurso=t.ini<ahora;
    if(enCurso){t.estado='INTERRUMPIDA';t.interrumpida=true;t.fin=ahora;if(p)p.punto=puntoEnRuta(t,ahora)||null;}
    else t.estado='CANCELADA';
    if(p&&p.tarea===t.id){p.tarea=null;p.destino=null;}
    afectadas.push({tarea:t.id,tipo:t.tipo,paleta:t.paleta||null,avance:enCurso?Math.round(Math.min(1,(ahora-t.ini)/Math.max(1e-6,t.fin-t.ini))*100):0});
  }
  recalcularLibres(s);
  for(const t of lista){
    if(!t.paleta||!t.hacia)continue;
    const p=w.palets.find(x=>x.id===t.paleta);if(!p)continue;
    const n=programarMovimiento(s,p,{hacia:t.hacia,tipo:t.tipo,minimo:Math.max(ahora,t.ini),ref:t.ref,motivo:t.motivo,equipo:t.equipo?(E.recursos.find(x=>x.id===t.equipo)?.tipo||'MONTACARGAS'):'MONTACARGAS'});
    if(n){n.reprogramada=true;n.de=t.id;nuevas.push(n.id);}
  }
  return {afectadas,nuevas};
}
// Fin inmediato de lo programado (para pruebas y para «cerrar el turno»): aplica los efectos sin mover el reloj.
export function completarTodo(s){
  const E=wes(s);
  for(const x of E.tareas.filter(y=>!FINAL.has(y.estado)).sort((a,b)=>a.fin-b.fin))terminar(s,x);
}

// ---------- Vista para la pantalla ----------
export function vistaWES(s){
  const E=wes(s),ahora=absDe(s);
  const ventana=t=>t.estado!=='CANCELADA'&&t.fin>=ahora-45&&t.ini<=ahora+240;
  const tareas=E.tareas.filter(ventana).sort((a,b)=>a.ini-b.ini).slice(0,160).map(t=>({id:t.id,tipo:t.tipo,estado:t.fin<=ahora?'COMPLETADA':t.ini<=ahora?'EN_EJECUCION':'PROGRAMADA',paleta:t.paleta||null,lote:t.lote||null,producto:t.producto||null,cajas:t.cajas||null,
    desde:t.desde||null,hacia:t.hacia||null,operario:t.operario||null,equipo:t.equipo||null,ini:t.ini,t1:t.t1??null,t2:t.t2??null,t3:t.t3??null,fin:t.fin,almacen:t.almacen,
    rutaVacio:t.rutaVacio||null,rutaCarga:t.rutaCarga||null,detalle:t.detalle||t.motivo||'',ref:t.ref||null,interrumpida:!!t.interrumpida}));
  return {abs:ahora,recursos:E.recursos.map(r=>({id:r.id,tipo:r.tipo,nombre:r.nombre,almacen:r.almacen,estado:r.estado,pos:r.pos,libre:r.libre,bateria:r.bateria??null,turno:r.turno||null,
    ocupado:r.libre>ahora,noDisponible:r.noDisponible.filter(n=>n.hasta>ahora)})),
    tareas,alertas:E.alertas.filter(a=>!a.cerrada||a.cerrada>ahora-120).map(a=>({...a})),activas:E.tareas.filter(t=>t.estado!=='COMPLETADA'&&t.estado!=='CANCELADA').length};
}
export {hhmm,horaAbs};
