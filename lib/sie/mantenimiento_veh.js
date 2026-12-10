// PM/EAM · Mantenimiento de vehículos: camiones (TMS), cisternas y recolectores (Abastecimiento).
// Cada unidad lleva kilometraje, horas de motor, consumo, frenos, neumáticos, sistema frigorífico, fallas, MTTR y costos.
//   · Preventivo por kilometraje, horas, calendario y condición, en una ventana libre (sin viajes) con técnico disponible.
//   · Correctivo con severidad, diagnóstico, espera de recursos, reparación, pruebas y liberación sanitaria cuando toca producto.
//   · TMS y Abastecimiento reciben cada ventana de indisponibilidad (ganchosVeh) y reaccionan con sus propias reglas.
//   · Reemplazo económico solo para flota propia: un vehículo de un proveedor no se compra ni se sustituye por decisión propia.
import {registrar,siguienteId,exigir,sumarDias,esHabil,fd,dinero,soles,suma} from './base.js';
import {absDe,absDeFecha,fechaDeAbs,minDeAbs,hhmm,duracionTexto,MIN_DIA} from './reloj.js';
import {agendar,alLlegar} from './wes.js';
import {elegir} from './azar.js';
import {SEVERIDADES,gravedadDeHoras,VEHICULOS_MANT,VEH_CFG,MANT_CFG,REEMPLAZO,DETERIORO,SANITARIA,ACOPIO} from './planta_cfg.js';
import {tms,intervalosOcupados,solapa} from './tms_flota.js';
import {acopio} from './acopio.js';
import {mant,planRecursos,ejecutarCompras,capacidadDeInversion,tecnicosOcupados,AUTO_MANT} from './mantenimiento.js';
import {ganchosVeh} from './veh_ganchos.js';

const r1=n=>Math.round(n*10)/10,r2=n=>Math.round(n*100)/100;
const hash=str=>{let h=2166136261;for(const c of String(str)){h^=c.charCodeAt(0);h=Math.imul(h,16777619);}return h>>>0;};
const unidad01=clave=>(hash(clave)%1000)/1000;                      // número fijo por clave: leer la flota no consume el azar de la sesión
const diasEntre=(a,b)=>Math.round((new Date(b+'T00:00:00Z')-new Date(a+'T00:00:00Z'))/86400000);
const ABIERTA=o=>o.estado==='PROGRAMADA'||o.estado==='EN_CURSO';

// ---------- Estado y unidades ----------
export function V(s){const M=mant(s);return M.veh||(M.veh={u:{},n:0,ultimaEval:null,reemplazos:[],tecnicas:[]});}
export const ETIQUETA={CAMION:'Camión',CISTERNA:'Cisterna',RECOLECTOR:'Vehículo recolector'};
const centroDeRec=id=>ACOPIO.recolectores.find(r=>r.id===id)?.centro||null;

function crearUnidad(s,{id,tipo,slot=null,propiedad='PROPIO',nombre,anio,reposicion,km0=0,h0=0,rendKmL,frio,kmVisto=0,hVisto=0,desdePrevKm,mttrH}){
  const base=slot||id,com={},desde=desdePrevKm??Math.round(2000+unidad01(base+'p')*6000);
  com.frenos={km:Math.round(VEH_CFG.componentes.frenos.limiteKm*(0.35+unidad01(base+'f')*0.35))};
  com.neumaticos={km:Math.round(VEH_CFG.componentes.neumaticos.limiteKm*(0.3+unidad01(base+'n')*0.4))};
  if(frio)com.frio={h:Math.round(VEH_CFG.componentes.frio.limiteH*(0.3+unidad01(base+'c')*0.4))};
  const dias=Math.min(70,Math.max(8,Math.round(desde/VEH_CFG.kmDia[tipo])));
  const u={id,tipo,slot,propiedad,estado:'ACTIVO',nombre,anio,reposicion,km0,h0,kmVisto,hVisto,rendKmL,frio:!!frio,mttrRef:mttrH||VEH_CFG.mttrH[tipo],mtbfRef:VEH_CFG.mtbfH[tipo],
    desdePrev:{km:desde,horas:r1(desde/38)},ultimoPrev:{fecha:sumarDias(s.hoy,-dias),km:null},comp:com,fallas:[],hist:[],costos:{preventivo:0,correctivo:0},horasReparacion:0,
    ventanas:[],uso:{},alerta:{},kmRec:0,hRec:0,ultimoRecojo:0};
  V(s).u[id]=u;return u;
}
// Crea el registro de cada vehículo propio la primera vez que se necesita; los datos de origen siguen en TMS y Acopio.
export function asegurar(s){
  const M=V(s),A=acopio(s);
  for(const v of s.vehiculos){
    if(M.u[v.id]||v.temporal||v.propiedad!=='PROPIO')continue;
    const sem=VEH_CFG.semilla[v.slot||v.id]||{};
    crearUnidad(s,{id:v.id,tipo:'CAMION',slot:v.slot||null,nombre:`${v.marca} ${v.modelo}`,anio:v.anio,reposicion:sem.reposicion||120000,h0:Math.round((v.km||0)/38)-(v.horasMotor||0),
      rendKmL:v.combustible?.rendKmL||8,frio:v.frio,kmVisto:v.km||0,hVisto:v.horasMotor||0,desdePrevKm:Math.max(0,(v.km||0)-(v.mantenimiento?.ultimoKm??((v.km||0)-3200))),mttrH:v.mttrH});
  }
  for(const c of A.cisternas){
    if(M.u[c.id])continue;
    const cfg=ACOPIO.cisternas.find(x=>x.id===(c.slot||c.id)),sem=VEH_CFG.semilla[c.slot||c.id]||{};
    if(c.temporal){M.u[c.id]={id:c.id,tipo:'CISTERNA',propiedad:'TERCERIZADO',estado:'EXTERNO',nombre:c.nombre||'Cisterna temporal',ventanas:[],fallas:[],hist:[],comp:{},desdePrev:{km:0,horas:0},ultimoPrev:{fecha:s.hoy},costos:{preventivo:0,correctivo:0},uso:{},alerta:{},km0:0,h0:0,kmVisto:0,hVisto:0};continue;}
    crearUnidad(s,{id:c.id,tipo:'CISTERNA',slot:c.slot||null,nombre:cfg?.nombre||c.id,anio:sem.anio||2022,reposicion:sem.reposicion||140000,km0:sem.km0||0,h0:sem.h0||0,rendKmL:sem.rendKmL||4.2,frio:true,kmVisto:c.km||0,hVisto:c.horas||0,desdePrevKm:sem.desdePrevKm});
  }
  for(const r of ACOPIO.recolectores){
    if(M.u[r.id]||Object.values(M.u).some(x=>x.slot===r.id&&x.estado==='ACTIVO'))continue;
    const sem=VEH_CFG.semilla[r.id]||{};
    crearUnidad(s,{id:r.id,tipo:'RECOLECTOR',nombre:r.nombre,anio:sem.anio||2022,reposicion:sem.reposicion||68000,km0:sem.km0||0,h0:sem.h0||0,rendKmL:sem.rendKmL||9,frio:true,desdePrevKm:sem.desdePrevKm});
  }
  return M;
}
export const unidades=s=>Object.values(asegurar(s).u);
export const unidad=(s,id)=>{const M=asegurar(s);return M.u[id]||Object.values(M.u).find(x=>x.slot===id&&x.estado==='ACTIVO')||null;};
const activas=s=>unidades(s).filter(u=>u.propiedad==='PROPIO'&&u.estado==='ACTIVO');
// Vehículos propios que pueden recibir una falla provocada: activos, sin una orden correctiva abierta y sin estar detenidos.
export const candidatosVeh=(s,{tipo=null,frio=false}={})=>activas(s).filter(u=>(!tipo||u.tipo===tipo)&&(!frio||u.frio)&&!otAbierta(s,u.id,'CORRECTIVA')&&!['EN_TALLER','AVERIADA','MANTENIMIENTO','RETIRADO'].includes(estadoOrigen(s,u)));
export const otDe=(s,id)=>mant(s).vot.find(o=>o.id===id)||null;
export const otAbierta=(s,idU,tipo=null)=>mant(s).vot.find(o=>o.unidad===idU&&ABIERTA(o)&&(!tipo||o.tipo===tipo))||null;

const estadoOrigen=(s,u)=>{const o=u.tipo==='CAMION'?s.vehiculos.find(v=>v.id===u.id):u.tipo==='CISTERNA'?acopio(s).cisternas.find(c=>c.id===u.id):null;return o?.estado||'';};
// El vehículo real al que pertenece la unidad (TMS o Acopio); los recolectores solo existen aquí.
const origen=(s,u)=>u.tipo==='CAMION'?s.vehiculos.find(v=>v.id===u.id):u.tipo==='CISTERNA'?acopio(s).cisternas.find(c=>c.id===u.id):null;
const centroDe=u=>centroDeRec(u.slot||u.id);

// ---------- Uso acumulado ----------
// Los kilómetros y horas salen de lo que cada vehículo realmente hizo: viajes de TMS, viajes de la cisterna y recojos del recolector.
export function sincronizarUso(s){
  const M=asegurar(s),A=acopio(s);
  for(const u of Object.values(M.u)){
    if(u.propiedad!=='PROPIO'||u.estado!=='ACTIVO')continue;
    if(u.tipo==='RECOLECTOR'){
      const cen=centroDe(u),nuevos=A.recojos.filter(r=>r.centro===cen&&r.abs>u.ultimoRecojo&&r.litros>0);
      for(const r of nuevos){u.kmRec=r2(u.kmRec+VEH_CFG.kmRecojo);u.hRec=r2(u.hRec+VEH_CFG.horasRecojo);}
      if(A.recojos.length)u.ultimoRecojo=Math.max(u.ultimoRecojo,...A.recojos.filter(r=>r.centro===cen).map(r=>r.abs));
    }
    const o=origen(s,u),km=u.tipo==='RECOLECTOR'?u.kmRec:(o?.km||0),h=u.tipo==='RECOLECTOR'?u.hRec:(u.tipo==='CAMION'?(o?.horasMotor||0):(o?.horas||0));
    const dk=km-u.kmVisto,dh=h-u.hVisto;
    if(dk<=0&&dh<=0)continue;
    if(dk>0){u.desdePrev.km=r2(u.desdePrev.km+dk);u.comp.frenos.km=r2(u.comp.frenos.km+dk);u.comp.neumaticos.km=r2(u.comp.neumaticos.km+dk);u.kmVisto=km;}
    if(dh>0){u.desdePrev.horas=r2(u.desdePrev.horas+dh);if(u.comp.frio)u.comp.frio.h=r2(u.comp.frio.h+dh);u.hVisto=h;}
    const d=u.uso[s.hoy]||(u.uso[s.hoy]={km:0,h:0});d.km=r2(d.km+Math.max(0,dk));d.h=r2(d.h+Math.max(0,dh));
  }
}
export const kmTotal=(s,u)=>{const o=origen(s,u);return Math.round((u.km0||0)+(u.tipo==='RECOLECTOR'?u.kmRec:(o?.km||0)));};
export const horasTotal=(s,u)=>{const o=origen(s,u);return r1((u.h0||0)+(u.tipo==='RECOLECTOR'?u.hRec:(u.tipo==='CAMION'?(o?.horasMotor||0):(o?.horas||0))));};

// ---------- Condición ----------
export function condicionComp(u,k){
  const c=VEH_CFG.componentes[k],v=u.comp?.[k];if(!c||!v)return null;
  const lim=c.limiteKm||c.limiteH,val=v.km??v.h,r=val/lim;
  return {componente:k,etiqueta:c.etiqueta,valor:r1(val),limite:lim,unidad:c.limiteKm?'km':'h',pct:Math.round(r*100),estado:r>=VEH_CFG.criticoDesde?'CRITICO':r>=VEH_CFG.advertenciaDesde?'ADVERTENCIA':'NORMAL'};
}
export const condiciones=u=>Object.keys(u.comp||{}).map(k=>condicionComp(u,k)).filter(Boolean);

// ---------- Preventivo: cuándo toca ----------
export function restantes(s,u){
  const L=VEHICULOS_MANT;
  return {km:Math.round(L.preventivoKm-u.desdePrev.km),horas:r1(L.preventivoHoras-u.desdePrev.horas),dias:L.preventivoDias-diasEntre(u.ultimoPrev.fecha,s.hoy)};
}
export function disparadores(s,u){
  const L=VEHICULOS_MANT,av=VEH_CFG.aviso,r=restantes(s,u),out=[];
  if(r.km<=L.preventivoKm*av.kmPct)out.push({tipo:'KM',texto:`Kilometraje: ${Math.round(u.desdePrev.km).toLocaleString('es-PE')} km desde el último preventivo (límite ${L.preventivoKm.toLocaleString('es-PE')} km)`});
  if(r.horas<=av.horas)out.push({tipo:'HORAS',texto:`Horas de motor: ${r1(u.desdePrev.horas)} h desde el último preventivo (límite ${L.preventivoHoras} h)`});
  if(r.dias<=av.dias)out.push({tipo:'CALENDARIO',texto:`Calendario: ${diasEntre(u.ultimoPrev.fecha,s.hoy)} días desde el último preventivo (límite ${L.preventivoDias} días)`});
  for(const c of condiciones(u))if(c.estado!=='NORMAL')out.push({tipo:'CONDICION',componente:c.componente,estado:c.estado,texto:`${c.etiqueta} al ${c.pct} % de su límite (${c.estado.toLowerCase()})`});
  return out;
}

// ---------- Liberación sanitaria ----------
export const contactoConProducto=u=>u.tipo!=='CAMION'||u.frio;
export function sanitariaVeh(u,{limpieza=null}={}){
  if(!contactoConProducto(u))return {revision:0,limpieza:0,verificacion:0,total:0};
  const conLimp=limpieza===null?false:limpieza,limp=conLimp?SANITARIA.limpiezaAdicionalMin:0;
  return {revision:SANITARIA.revisionInicialMin,limpieza:limp,verificacion:SANITARIA.verificacionFinalMin,total:SANITARIA.revisionInicialMin+limp+SANITARIA.verificacionFinalMin};
}

// ---------- Ventanas ----------
const ventanasVeh=s=>activas(s).flatMap(u=>u.ventanas.map(w=>({...w,unidad:u.id})));
function ocupada(s,u,ini,fin){
  if(u.ventanas.some(w=>w.ini<fin&&ini<w.fin))return 'La unidad ya tiene una intervención en ese horario.';
  if(ventanasVeh(s).filter(w=>w.ini<fin&&ini<w.fin).length>=VEH_CFG.mecanicos)return 'El mecánico de flota está ocupado.';
  if(tecnicosOcupados(s,ini,fin)>=MANT_CFG.tecnicosInternos)return 'No hay técnico propio libre.';
  if(u.tipo==='CAMION'){const o=solapa(intervalosOcupados(s,'VEHICULO',u.id),ini,fin);if(o)return `Tiene el viaje ${o.viaje}.`;}
  if(u.tipo==='CISTERNA'){const v=acopio(s).viajes.find(x=>(x.cisterna===u.id||x.cisterna===u.slot)&&['PROGRAMADO','EN_RUTA'].includes(x.estado)&&x.saleAbs<fin&&ini<x.liberaAbs);if(v)return `Tiene el viaje ${v.id}.`;}
  return null;
}
function buscarVentana(s,u,durMin,{urgente=false}={}){
  const [vd,vh]=VEH_CFG.ventanaPreventiva[u.tipo],ahora=absDe(s);
  for(let d=0;d<=VEH_CFG.horizonteDias;d++){
    const f=sumarDias(s.hoy,d);if(!urgente&&!esHabil(f))continue;
    const base=absDeFecha(s,f,0);
    for(let ini=base+vd;ini+durMin<=base+vh;ini+=30){
      if(ini<ahora+(urgente?0:30))continue;
      if(!ocupada(s,u,ini,ini+durMin))return {ini,fin:ini+durMin};
    }
  }
  return null;
}
// Hasta cuándo está ocupado el vehículo con un viaje en curso (0 si está libre).
function ocupadoHasta(s,u,ahora){
  if(u.tipo==='CAMION'){const o=intervalosOcupados(s,'VEHICULO',u.id).find(x=>x.ini<=ahora&&x.fin>ahora);return o?o.fin:0;}
  if(u.tipo==='CISTERNA'){const v=acopio(s).viajes.find(x=>(x.cisterna===u.id||x.cisterna===u.slot)&&x.estado==='EN_RUTA'&&x.saleAbs<=ahora&&x.liberaAbs>ahora);return v?v.liberaAbs:0;}
  return 0;
}
function diasDeVentana(s,ini,fin){
  const out=[];let i=ini;
  while(i<fin){const f=fechaDeAbs(s,i),base=absDeFecha(s,f,0),finDia=base+MIN_DIA,t=Math.min(fin,finDia);out.push({fecha:f,desde:Math.round(i-base),hasta:Math.round(t-base)});i=t;}
  return out;
}
function aplicarVentana(s,u,ot){
  const [ini,fin]=ot.bloqueo,w={id:`${ot.id}`,ini,fin,ot:ot.id,tipo:ot.tipo};
  u.ventanas=u.ventanas.filter(x=>x.ot!==ot.id);u.ventanas.push(w);
  const o=origen(s,u);
  if(u.tipo==='CAMION'&&o){
    o.mantenimiento.calendario=(o.mantenimiento.calendario||[]).filter(x=>x.ot!==ot.id);
    for(const d of diasDeVentana(s,ini,fin))o.mantenimiento.calendario.push({...d,ot:ot.id,motivo:ot.tipo==='PREVENTIVA'?'Mantenimiento preventivo':'Mantenimiento correctivo'});
  }
  if(u.tipo==='CISTERNA'&&o){o.ventanas=(o.ventanas||[]).filter(x=>x.ot!==ot.id);o.ventanas.push({ini,fin,ot:ot.id});}
}
function quitarVentana(s,u,ot){
  u.ventanas=u.ventanas.filter(x=>x.ot!==ot.id);
  const o=origen(s,u);
  if(u.tipo==='CAMION'&&o)o.mantenimiento.calendario=(o.mantenimiento.calendario||[]).filter(x=>x.ot!==ot.id);
  if(u.tipo==='CISTERNA'&&o)o.ventanas=(o.ventanas||[]).filter(x=>x.ot!==ot.id);
}
// Avisa a TMS (camiones) o a Abastecimiento (cisternas) que la unidad no estará disponible en [ini,fin).
function comunicarVentana(s,u,ot){
  const [ini,fin]=ot.bloqueo,motivo=`${ot.id}: ${ot.tipo==='PREVENTIVA'?'preventivo':'correctivo'} de ${u.id}`;
  let textos=[];
  if(u.tipo==='CAMION')textos=ganchosVeh.tms?.reasignar(s,u.id,ini,fin,motivo)||[];
  if(u.tipo==='CISTERNA')textos=ganchosVeh.acopio?.cancelar(s,u.id,ini,fin,motivo)||[];
  ot.efectos=textos;
  return textos;
}

// ---------- Órdenes de trabajo de vehículos ----------
function fasesPreventiva(u,{ini,horas,limpieza=false}){
  const f=[{fase:'MANTENIMIENTO',ini,fin:ini+horas*60}],san=sanitariaVeh(u,{limpieza});
  if(san.total)f.push({fase:'LIBERACION_SANITARIA',ini:f[0].fin,fin:f[0].fin+san.total,sanitaria:san});
  return f;
}
function fasesCorrectiva(u,{ini,plan}){
  const san=sanitariaVeh(u,{limpieza:u.tipo!=='CAMION'||u.frio}),f=[];let t=ini;
  const push=(fase,min)=>{if(min>0){f.push({fase,ini:t,fin:t+min});t+=min;}};
  push('DIAGNOSTICO',plan.diagMin);push('ESPERA_RECURSOS',plan.esperaMin);push('REPARACION',plan.reparMin);push('PRUEBAS_TECNICAS',plan.pruebasMin);
  if(san.total)f.push({fase:'LIBERACION_SANITARIA',ini:t,fin:t+san.total,sanitaria:san});
  return f;
}
function nuevaOT(s,u,{tipo,fases,horas,gravedad=null,causa,origen:org,componente=null,plan=null,costos,tecnicos}){
  const ini=fases[0].ini,fin=fases.at(-1).fin,tec=fases.filter(f=>f.fase!=='LIBERACION_SANITARIA'),finTec=tec.at(-1).fin;
  const ot={id:siguienteId(s,'OTV'),unidad:u.id,tipoUnidad:u.tipo,tipo,estado:'PROGRAMADA',fecha:fechaDeAbs(s,ini),iniAbs:ini,finAbs:finTec,ventana:[ini,finTec],bloqueo:[ini,fin],horas,gravedad,componente,causa,origenAuto:org,
    plan,fases,tecnicos,costos,v:1};
  mant(s).vot.push(ot);
  aplicarVentana(s,u,ot);
  agendar(s,ini,'VEH_INICIA',{ot:ot.id,v:ot.v});agendar(s,finTec,'VEH_FIN',{ot:ot.id,v:ot.v});agendar(s,fin,'VEH_LISTO',{ot:ot.id,v:ot.v});
  return ot;
}
const pseudo=u=>({id:u.id,nombre:u.nombre,familia:`VEH_${u.tipo}`,costoReposicion:u.reposicion});

// Estado en el origen (TMS o Abastecimiento) mientras la unidad está en taller.
function ponerEnTaller(s,u,ot){
  const o=origen(s,u),corr=ot.tipo==='CORRECTIVA';
  u.enTaller={ot:ot.id,desde:ot.bloqueo[0],hasta:ot.bloqueo[1]};
  if(u.tipo==='CAMION'&&o){o.estado='EN_TALLER';o.bloqueoHasta=ot.bloqueo[1];o.tallerHasta=ot.bloqueo[1];o.taller={ot:ot.id,tipo:ot.tipo,desde:ot.bloqueo[0],hasta:ot.bloqueo[1]};}
  if(u.tipo==='CISTERNA'&&o){o.estado=corr?'AVERIADA':'MANTENIMIENTO';o.desde=ot.bloqueo[0];}
}
function sacarDeTaller(s,u){
  const o=origen(s,u);u.enTaller=null;
  if(u.tipo==='CAMION'&&o&&o.estado==='EN_TALLER'){o.estado='DISPONIBLE';o.bloqueoHasta=null;o.tallerHasta=null;o.taller=null;}
  if(u.tipo==='CISTERNA'&&o&&['AVERIADA','MANTENIMIENTO'].includes(o.estado)){o.estado='OPERATIVA';o.desde=null;}
}
function iniciar(s,ot){
  const u=unidad(s,ot.unidad);if(!u)return;
  const ahora=absDe(s),libre=ocupadoHasta(s,u,ahora);
  if(libre>ahora&&ot.origenAuto!=='FALLA'&&ot.tipo==='PREVENTIVA'){mover(s,u,ot,libre+5);return;}
  ot.estado='EN_CURSO';ponerEnTaller(s,u,ot);
}
function mover(s,u,ot,nuevoIni){
  const d=nuevoIni-ot.iniAbs;if(d<=0)return;
  ot.v+=1;ot.iniAbs+=d;ot.finAbs+=d;ot.ventana=[ot.ventana[0]+d,ot.ventana[1]+d];ot.bloqueo=[ot.bloqueo[0]+d,ot.bloqueo[1]+d];
  for(const f of ot.fases){f.ini+=d;f.fin+=d;}ot.fecha=fechaDeAbs(s,ot.iniAbs);
  quitarVentana(s,u,ot);aplicarVentana(s,u,ot);
  agendar(s,ot.iniAbs,'VEH_INICIA',{ot:ot.id,v:ot.v});agendar(s,ot.finAbs,'VEH_FIN',{ot:ot.id,v:ot.v});agendar(s,ot.bloqueo[1],'VEH_LISTO',{ot:ot.id,v:ot.v});
  registrar(s,{agente:'PM',para:u.tipo==='CAMION'?'A5':'A3',nivel:'ejecuta',actor:AUTO_MANT,titulo:`${ot.id}: ${u.id} sigue en viaje, el preventivo se mueve a las ${hhmm(ot.iniAbs)}`,detalle:'Mantenimiento espera a que termine el viaje en curso y ajusta la ventana.',regla:'MAN-12 Un vehículo no entra a taller con carga a bordo.'});
}
alLlegar('VEH_INICIA',(s,ev)=>{const ot=otDe(s,ev.ot);if(!ot||ot.estado!=='PROGRAMADA'||ot.v!==ev.v)return;iniciar(s,ot);});
alLlegar('VEH_FIN',(s,ev)=>{const ot=otDe(s,ev.ot);if(!ot||ot.v!==ev.v)return;if(ot.estado==='PROGRAMADA')iniciar(s,ot);if(ot.estado==='EN_CURSO')cerrarOT(s,ot);});
alLlegar('VEH_LISTO',(s,ev)=>{
  const ot=otDe(s,ev.ot);if(!ot||ot.v!==ev.v)return;
  if(ot.estado==='PROGRAMADA')iniciar(s,ot);
  if(ot.estado==='EN_CURSO')cerrarOT(s,ot);
  const u=unidad(s,ot.unidad);if(!u)return;
  quitarVentana(s,u,ot);
  if(!u.ventanas.some(w=>w.ini<=absDe(s)&&absDe(s)<w.fin))sacarDeTaller(s,u);
  ot.listo=absDe(s);
  registrar(s,{agente:'PM',para:u.tipo==='CAMION'?'A5':'A3',nivel:'ejecuta',actor:AUTO_MANT,titulo:`${u.id} vuelve a servicio (${ot.id})`,
    detalle:`${ot.tipo==='PREVENTIVA'?'Preventivo':'Correctivo'} terminado${contactoConProducto(u)?' con liberación sanitaria de Calidad':''}. ${u.tipo==='CAMION'?'TMS':'Abastecimiento'} ya puede asignarlo.`,
    regla:'MAN-12 Un vehículo vuelve a servicio solo con los requisitos técnicos y sanitarios cumplidos.'});
});
function cerrarOT(s,ot){
  const u=unidad(s,ot.unidad);ot.estado='CERRADA';ot.cerrada=s.hoy;if(!u)return;
  if(ot.tipo==='PREVENTIVA'){
    const kit=dinero(u.reposicion*MANT_CFG.kitPreventivoPct),mano=dinero(MANT_CFG.tecnicoHora*ot.horas),costo={manoObra:mano,repuestos:kit,externos:0,total:dinero(mano+kit)};
    ot.costos=costo;u.costos.preventivo=dinero(u.costos.preventivo+costo.total);
    const atendidos=[];
    for(const c of condiciones(u))if(c.estado!=='NORMAL'){u.comp[c.componente]=c.unidad==='km'?{km:0}:{h:0};atendidos.push(c.etiqueta);}
    u.hist.push({id:`HV-${String(++V(s).n).padStart(4,'0')}`,fecha:s.hoy,tipo:'PREVENTIVA',ot:ot.id,causa:ot.causa,duracionH:ot.horas,costo,km:kmTotal(s,u),horas:horasTotal(s,u),componentes:atendidos});
    u.desdePrev={km:0,horas:0};u.ultimoPrev={fecha:s.hoy,km:kmTotal(s,u)};u.alerta={};
    const o=origen(s,u);if(u.tipo==='CAMION'&&o)o.mantenimiento.ultimoKm=o.km;if(u.tipo==='CISTERNA'&&o)o.ultimoPrev=o.km;
    return;
  }
  const costo=ot.costos||{total:0,manoObra:0,repuestos:0,externos:0};u.costos.correctivo=dinero(u.costos.correctivo+costo.total);
  u.fallas.push({fecha:s.hoy,abs:absDe(s),km:kmTotal(s,u),horas:horasTotal(s,u),componente:ot.componente,gravedad:ot.gravedad,reparH:ot.horas,ot:ot.id});u.horasReparacion=r2(u.horasReparacion+ot.horas);
  const c=Object.keys(VEH_CFG.componentes).find(k=>VEH_CFG.componentes[k].etiqueta===ot.componente);
  if(c&&u.comp[c])u.comp[c]=VEH_CFG.componentes[c].limiteKm?{km:0}:{h:0};
  u.hist.push({id:`HV-${String(++V(s).n).padStart(4,'0')}`,fecha:s.hoy,tipo:'CORRECTIVA',ot:ot.id,gravedad:ot.gravedad,componente:ot.componente,causa:ot.causa,origen:ot.origenAuto,reparH:ot.horas,diagMin:ot.plan?.diagMin||0,esperaMin:ot.plan?.esperaMin||0,
    pruebasMin:ot.plan?.pruebasMin||0,costo,km:kmTotal(s,u),horas:horasTotal(s,u),tecnicos:ot.tecnicos});
  u.alerta={};
}

// ---------- Preventivo ----------
export function programarPreventivoVeh(s,id,{motivo,urgente=false,limpieza=false}={}){
  const u=unidad(s,id);if(!u||u.propiedad!=='PROPIO'||u.estado!=='ACTIVO')return null;
  if(otAbierta(s,u.id))return null;
  const horas=VEHICULOS_MANT.horasPrevMin/60,san=sanitariaVeh(u,{limpieza}).total,dur=horas*60+san;
  const w=buscarVentana(s,u,dur,{urgente});if(!w)return null;
  const fases=fasesPreventiva(u,{ini:w.ini,horas,limpieza}),mano=MANT_CFG.tecnicoHora*horas;
  const ot=nuevaOT(s,u,{tipo:'PREVENTIVA',fases,horas,causa:motivo,origen:urgente?'CONDICION':'PROGRAMA',tecnicos:{internos:1,externos:0},
    costos:{manoObra:dinero(mano),repuestos:dinero(u.reposicion*MANT_CFG.kitPreventivoPct),externos:0,total:dinero(mano+u.reposicion*MANT_CFG.kitPreventivoPct)}});
  const efectos=comunicarVentana(s,u,ot);
  registrar(s,{agente:'PM',para:u.tipo==='CAMION'?'A5':'A3',nivel:'ejecuta',actor:AUTO_MANT,titulo:`Preventivo de ${u.id} el ${fd(s,ot.fecha)} de ${hhmm(w.ini)} a ${hhmm(w.fin)}`,
    detalle:`${motivo}. La unidad queda fuera de servicio solo en esa ventana, sin viajes asignados.${efectos.length?` ${efectos.join(' ')}`:''}`,
    regla:'MAN-11 El preventivo de vehículos se programa por kilometraje, horas, calendario o condición, en una ventana sin viajes.',
    datos:[['Kilometraje',`${kmTotal(s,u).toLocaleString('es-PE')} km`,'Telemetría'],['Desde el último preventivo',`${Math.round(u.desdePrev.km).toLocaleString('es-PE')} km · ${r1(u.desdePrev.horas)} h`,'PM'],['Orden',ot.id,'PM']]});
  return ot;
}

// ---------- Correctivo ----------
export function abrirFallaVeh(s,id,{gravedad=null,horas=null,componente=null,causa,origen:org='SIMULACION',desde=null,viaje=null}={}){
  const u=unidad(s,id);exigir(u,'Vehículo no encontrado.',{status:404});
  exigir(u.propiedad==='PROPIO','Un vehículo de proveedor lo repara su dueño: no se compra ni se sustituye por decisión propia.');
  const previa=otAbierta(s,u.id,'CORRECTIVA');if(previa)return previa;
  const prev=otAbierta(s,u.id,'PREVENTIVA');
  if(prev){
    if(prev.estado==='EN_CURSO'){prev.estado='CANCELADA';}else prev.estado='CANCELADA';
    quitarVentana(s,u,prev);prev.motivoCancelacion=`Se reemplaza por un correctivo de ${u.id}`;
  }
  let g=gravedad;
  if(!g)g=horas!=null?gravedadDeHoras(horas):elegir(s,Object.fromEntries(SEVERIDADES.map(x=>[x.id,x.prob]))).clave;
  const sev=SEVERIDADES.find(x=>x.id===g);exigir(sev,'Gravedad desconocida.');
  const h=horas!=null?horas:Math.max(0.25,Math.round(u.mttrRef*VEH_CFG.factorReparacion[g]*(0.8+0.4*elegir(s,{a:1}).u)*4)/4);
  const ini=Math.max(desde??absDe(s),absDe(s)),comp=componente||(u.frio&&g!=='LEVE'?'Sistema frigorífico':'Motor y transmisión');
  const plan=planRecursos(s,pseudo(u),{gravedad:g,horas:h,inicio:ini}),fases=fasesCorrectiva(u,{ini,plan});
  const ot=nuevaOT(s,u,{tipo:'CORRECTIVA',fases,horas:h,gravedad:g,causa,origen:org,componente:comp,plan,tecnicos:{internos:plan.internos,externos:plan.externos.reduce((t,e)=>t+e.tecnicos,0)},costos:plan.costos});
  ot.viaje=viaje;ot.origenAuto=org;
  ejecutarCompras(s,pseudo(u),plan,{ot:ot.id,causa});
  if(ini<=absDe(s)+1e-6)iniciar(s,ot);
  const efectos=comunicarVentana(s,u,ot),horasTot=r1((ot.bloqueo[1]-ot.bloqueo[0])/60);
  registrar(s,{agente:'PM',para:u.tipo==='CAMION'?'A5':'A3',nivel:'alerta',actor:AUTO_MANT,titulo:`${u.id} averiado (${g.toLowerCase()}): fuera de servicio ${duracionTexto(horasTot*60)}`,
    detalle:`${causa}. Diagnóstico ${plan.diagMin} min${plan.esperaMin?`, espera de recursos ${duracionTexto(plan.esperaMin)}`:''}, reparación ${duracionTexto(plan.reparMin)} y pruebas ${plan.pruebasMin} min${fases.some(f=>f.fase==='LIBERACION_SANITARIA')?', más liberación sanitaria de Calidad':''}. ${plan.notas.join(' ')} ${efectos.join(' ')}`.trim(),
    regla:'MAN-13 Una avería de vehículo abre una orden con severidad, recursos y plazos; TMS o Abastecimiento reciben la ventana de indisponibilidad.',
    datos:[['Orden',ot.id,'PM'],['Gravedad',g,'PM'],['Costo estimado',soles(plan.costos.total),'PM'],['Vuelve a servicio',`${fd(s,fechaDeAbs(s,ot.bloqueo[1]))} ${hhmm(ot.bloqueo[1])}`,'PM']]});
  if(plan.costos.total>=u.reposicion*DETERIORO.reparacionSobreReposicion)
    evaluarReemplazoVeh(s,u.id,[`La reparación estimada (${soles(plan.costos.total)}) supera el ${Math.round(DETERIORO.reparacionSobreReposicion*100)} % del costo de reposición`]);
  return ot;
}
ganchosVeh.abrirFalla=(s,id,o)=>{asegurar(s);return abrirFallaVeh(s,id,o);};
ganchosVeh.disponible=(s,id,ini,fin)=>{
  const u=unidad(s,id);if(!u)return {ok:true};
  if(u.propiedad!=='PROPIO')return {ok:true};
  if(u.estado!=='ACTIVO')return {ok:false,motivo:`${u.id} está retirado`};
  const w=u.ventanas.find(x=>x.ini<fin&&ini<x.fin);
  return w?{ok:false,motivo:`${u.id} en ${w.tipo==='PREVENTIVA'?'preventivo':'reparación'} (${w.ot})`}:{ok:true};
};

// ---------- Condición provocada por el usuario ----------
// Nada se desgasta de golpe: la advertencia o el nivel crítico de un componente solo ocurren cuando se provocan.
export function provocarCondicionVeh(s,{unidad:id,componente,nivel='ADVERTENCIA'},{actor}={}){
  const u=unidad(s,id);exigir(u&&u.propiedad==='PROPIO','Vehículo propio no encontrado.',{status:404});
  exigir(['ADVERTENCIA','CRITICO'].includes(nivel),'El nivel debe ser ADVERTENCIA o CRITICO.');
  const k=componente||(u.frio?'frio':'frenos'),c=VEH_CFG.componentes[k];exigir(c&&u.comp[k],'Ese vehículo no tiene ese componente.');
  const lim=c.limiteKm||c.limiteH,v=nivel==='CRITICO'?lim*1.02:lim*0.9,campo=c.limiteKm?'km':'h';
  u.comp[k][campo]=Math.max(u.comp[k][campo],r1(v));u.alerta[k]=null;
  evaluarCondicion(s,u,{actor});
  return condicionComp(u,k);
}
function evaluarCondicion(s,u){
  if(u.propiedad!=='PROPIO'||u.estado!=='ACTIVO')return;
  for(const c of condiciones(u)){
    if(c.estado==='NORMAL'||u.alerta[c.componente]===c.estado)continue;
    u.alerta[c.componente]=c.estado;
    const txt=`${c.etiqueta} de ${u.id} al ${c.pct} % de su límite (${c.valor.toLocaleString('es-PE')} de ${c.limite.toLocaleString('es-PE')} ${c.unidad})`;
    if(c.estado==='ADVERTENCIA'){
      const ot=otAbierta(s,u.id,'PREVENTIVA')||programarPreventivoVeh(s,u.id,{motivo:`Condición en advertencia: ${txt}`,urgente:true,limpieza:c.componente==='frio'});
      V(s).tecnicas.push({id:`EVV-${String(V(s).tecnicas.length+1).padStart(3,'0')}`,unidad:u.id,fecha:s.hoy,disparador:'CONDICION',componente:c.etiqueta,lectura:c.valor,resultado:ot?`Preventivo ${ot.id} el ${ot.fecha}`:'Sin ventana libre en el horizonte'});
      registrar(s,{agente:'PM',para:u.tipo==='CAMION'?'A5':'A3',nivel:'alerta',actor:AUTO_MANT,titulo:`Advertencia en ${u.id}: ${c.etiqueta.toLowerCase()}`,detalle:`${txt}. Evaluación técnica automática: ${ot?`preventivo ${ot.id} el ${fd(s,ot.fecha)}`:'sin ventana libre, se vigila'}. El vehículo sigue en servicio.`,
        regla:'MAN-11 Una advertencia de condición adelanta el preventivo; el vehículo sigue operando.'});
    }else if(!otAbierta(s,u.id,'CORRECTIVA')){
      registrar(s,{agente:'PM',para:u.tipo==='CAMION'?'A5':'A3',nivel:'alerta',actor:AUTO_MANT,titulo:`Condición crítica: se detiene ${u.id}`,detalle:`${txt}. Mantenimiento retira la unidad y abre una orden por condición.`,regla:'MAN-07 Condición crítica: se detiene el recurso y se activa el correctivo.'});
      abrirFallaVeh(s,u.id,{causa:`${c.etiqueta} en nivel crítico`,origen:'CONDICION',componente:c.etiqueta});
    }
  }
}

// ---------- Pasada automática ----------
export function mantenimientoVehiculos(s){
  asegurar(s);sincronizarUso(s);
  const n0=mant(s).vot.length;
  for(const u of activas(s)){
    evaluarCondicion(s,u);
    if(u.enTaller||otAbierta(s,u.id))continue;
    const d=disparadores(s,u).filter(x=>x.tipo!=='CONDICION');
    if(d.length)programarPreventivoVeh(s,u.id,{motivo:d.map(x=>x.texto).join('; ')});
  }
  evaluacionSemanalVeh(s);
  return mant(s).vot.length!==n0;
}

// ---------- Estadísticas ----------
export function estadisticasVeh(s,u){
  const km=kmTotal(s,u),h=horasTotal(s,u),n=u.fallas.length,rep=u.horasReparacion;
  const suficiente=n>=3;
  const mtbfObs=n?h/n:null,mttrObs=n?rep/n:null,kmEntre=n?Math.round((km-(u.km0||0)+0)/n):null;
  const o=origen(s,u),rend=u.rendKmL||8;
  return {km,horasMotor:h,consumo:{rendKmL:rend,lPor100km:r1(100/rend),litrosAcumulados:Math.round(km/rend)},edad:Math.max(0,Number(s.hoy.slice(0,4))-(u.anio||Number(s.hoy.slice(0,4)))),
    fallas:n,horasReparacion:r2(rep),mttr:{observado:suficiente&&mttrObs?r1(mttrObs):null,referencia:u.mttrRef,mostrar:suficiente&&mttrObs?r1(mttrObs):u.mttrRef,fuente:suficiente?'observado':'referencia'},
    mtbf:{observado:suficiente&&mtbfObs?r1(mtbfObs):null,referencia:u.mtbfRef,mostrar:suficiente&&mtbfObs?r1(mtbfObs):u.mtbfRef,fuente:suficiente?'observado':'referencia'},
    distanciaEntreFallas:suficiente&&kmEntre?kmEntre:null,costos:{preventivo:u.costos.preventivo,correctivo:u.costos.correctivo,total:dinero(u.costos.preventivo+u.costos.correctivo)},
    disponibilidadPct:null,combustibleNivel:o?.combustible?r1(o.combustible.nivelL/o.combustible.tanqueL*100):null};
}
export function estadosVeh(s,u){
  const ot=u.enTaller?mant(s).vot.find(o=>o.id===u.enTaller.ot):null,ahora=absDe(s),fase=ot?.fases.find(f=>ahora>=f.ini&&ahora<f.fin)||null,o=origen(s,u);
  let tecnico='OPERATIVO',sanitario=contactoConProducto(u)?'LIBERADO':'NO_APLICA',uso='LIBRE';
  if(u.estado==='RETIRADO'){tecnico='RETIRADO';uso='FUERA_DE_SERVICIO';sanitario='NO_APLICA';}
  else if(ot){
    const f=fase?.fase;
    tecnico=f==='DIAGNOSTICO'?'EN_DIAGNOSTICO':f==='ESPERA_RECURSOS'?'EN_ESPERA_DE_RECURSOS':f==='REPARACION'?'EN_REPARACION':f==='PRUEBAS_TECNICAS'?'EN_PRUEBAS_TECNICAS':f==='MANTENIMIENTO'?'EN_PREVENTIVO':'OPERATIVO';
    if(f==='LIBERACION_SANITARIA')sanitario='EN_LIBERACION_SANITARIA';else if(contactoConProducto(u))sanitario='PENDIENTE_DE_LIBERACION';
    uso='EN_TALLER';
  }else{
    if(condiciones(u).some(c=>c.estado==='CRITICO'))tecnico='CONDICION_CRITICA';else if(condiciones(u).some(c=>c.estado==='ADVERTENCIA'))tecnico='CONDICION_EN_ADVERTENCIA';
    if(u.tipo==='CAMION'){uso=o?.estado==='EN_USO'?'EN_VIAJE':'LIBRE';}
    if(u.tipo==='CISTERNA'){uso=acopio(s).viajes.some(x=>(x.cisterna===u.id||x.cisterna===u.slot)&&x.estado==='EN_RUTA')?'EN_VIAJE':'LIBRE';}
  }
  return {tecnico,sanitario,utilizacion:uso};
}
export function fichaVeh(s,id){
  const u=unidad(s,id);if(!u)return null;
  const st=estadisticasVeh(s,u),r=restantes(s,u),prox=otAbierta(s,u.id,'PREVENTIVA');
  return {id:u.id,tipo:u.tipo,etiqueta:ETIQUETA[u.tipo],nombre:u.nombre,propiedad:u.propiedad,estado:u.estado,anio:u.anio,reposicion:u.reposicion,estados:estadosVeh(s,u),estadisticas:st,condicion:condiciones(u),
    restantes:r,disparadores:disparadores(s,u),proximoPreventivo:prox?{ot:prox.id,fecha:prox.fecha,desde:hhmm(prox.bloqueo[0]),hasta:hhmm(prox.bloqueo[1])}:null,
    ventanas:u.ventanas.map(w=>({...w,desde:`${fechaDeAbs(s,w.ini)} ${hhmm(w.ini)}`,hasta:`${fechaDeAbs(s,w.fin)} ${hhmm(w.fin)}`})),historial:u.hist.slice(-12).reverse(),
    ordenes:mant(s).vot.filter(o=>o.unidad===u.id).slice(-6).reverse().map(o=>({id:o.id,tipo:o.tipo,estado:o.estado,fecha:o.fecha,gravedad:o.gravedad,componente:o.componente,causa:o.causa,horas:o.horas,costo:o.costos?.total||0,decision:o.decision||null})),
    uso:Object.entries(u.uso).slice(-30).map(([fecha,x])=>({fecha,...x}))};
}
export const resumenFlota=s=>unidades(s).map(u=>u.propiedad==='PROPIO'?{id:u.id,tipo:u.tipo,etiqueta:ETIQUETA[u.tipo],nombre:u.nombre,estado:u.estado,estados:estadosVeh(s,u),km:kmTotal(s,u),
  restanKm:restantes(s,u).km,restanDias:restantes(s,u).dias,fallas:u.fallas.length,costo:dinero(u.costos.preventivo+u.costos.correctivo)}:null).filter(Boolean);

// ---------- Reemplazo económico (solo flota propia) ----------
const valorPresente=(flujo,r)=>flujo.reduce((t,x,i)=>t+x/Math.pow(1+r,i+1),0);
export function compararVeh(s,u){
  const H=REEMPLAZO.horizonteAnios,r=REEMPLAZO.tasaDescuento,st=estadisticasVeh(s,u),hAnio=VEH_CFG.horasAnio,parada=VEH_CFG.costoParadaHora[u.tipo];
  const desgaste=Math.min(0.5,st.edad/VEH_CFG.vidaAnios),mix=SEVERIDADES.reduce((t,x)=>t+x.prob*MANT_CFG.repuestoPct[x.id],0);
  const mtbfAct=Math.max(50,st.mtbf.observado||u.mtbfRef*(1-desgaste)),mttrAct=st.mttr.observado||u.mttrRef*(1+desgaste);
  const costoFalla=m=>u.reposicion*mix+m*MANT_CFG.tecnicoHora*2+(m+2)*parada;
  const prevAnual=hAnio/VEHICULOS_MANT.preventivoHoras*(u.reposicion*MANT_CFG.kitPreventivoPct+VEHICULOS_MANT.horasPrevMin/60*MANT_CFG.tecnicoHora+VEHICULOS_MANT.horasPrevMin/60*parada*0.5);
  const fC=[],fN=[];
  for(let t=0;t<H;t++){fC.push(hAnio/mtbfAct*Math.pow(1.08,t)*costoFalla(mttrAct)+prevAnual);fN.push(hAnio/u.mtbfRef*(t===0?0.5:1)*costoFalla(u.mttrRef)+prevAnual);}
  const capex=dinero(u.reposicion*(1+REEMPLAZO.instalacionPct+REEMPLAZO.pruebasPct)),retiro=dinero(u.reposicion*MANT_CFG.retiroPct*Math.max(0.2,1-st.edad/VEH_CFG.vidaAnios)),residual=dinero(u.reposicion*REEMPLAZO.valorResidualPct);
  const vpC=dinero(valorPresente(fC,r)),vpN=dinero(capex-retiro+valorPresente(fN,r)-residual/Math.pow(1+r,H));
  return {horizonteAnios:H,tasa:r,conservar:{vp:vpC,fallasAnio:r1(hAnio/mtbfAct),mtbfH:r1(mtbfAct),mttrH:r2(mttrAct),costoAnual:dinero(fC[0])},reemplazar:{vp:vpN,inversion:capex,retiro,valorResidual:residual,fallasAnio:r1(hAnio/u.mtbfRef),costoAnual:dinero(fN[1]??fN[0])},conviene:vpN<vpC,ahorro:dinero(vpC-vpN)};
}
const reemplazoAbierto=(s,u)=>V(s).reemplazos.find(x=>x.slot===(u.slot||u.id)&&!['COMPLETADO','CONSERVAR','NO_FACTIBLE','NO_APLICA'].includes(x.estado));
export function evaluarReemplazoVeh(s,id,motivos,{forzar=false}={}){
  const u=unidad(s,id);exigir(u,'Vehículo no encontrado.',{status:404});
  const M=V(s);if(reemplazoAbierto(s,u))return null;
  const ev={id:`REEV-${String(M.reemplazos.length+1).padStart(3,'0')}`,unidad:u.id,slot:u.slot||u.id,nombre:u.nombre,tipo:u.tipo,fecha:s.hoy,hora:hhmm(s.min??360),motivos:[...motivos],estado:'EVALUANDO',pasos:[]};
  const paso=(agente,texto)=>ev.pasos.push({n:ev.pasos.length+1,agente,texto,fecha:s.hoy,hora:hhmm(s.min??360)});
  M.reemplazos.push(ev);
  if(u.propiedad!=='PROPIO'){
    ev.estado='NO_APLICA';ev.decision='El vehículo pertenece a un proveedor: se respeta el contrato y no se compra ni se sustituye por decisión propia.';
    paso('Mantenimiento',ev.decision);return ev;
  }
  const cmp=compararVeh(s,u);ev.comparacion=cmp;
  paso('Mantenimiento',`Evaluación técnica: ${motivos.join('; ')}.`);
  registrar(s,{agente:'PM',para:'A0',nivel:'alerta',actor:AUTO_MANT,titulo:`Evaluación de reemplazo de ${u.id} (${u.nombre})`,detalle:`${motivos.join('; ')}. Se compara conservar y reparar frente a reemplazar a ${cmp.horizonteAnios} años.`,
    regla:'MAN-09 Estas condiciones activan la comparación de alternativas; no son por sí mismas una orden de compra.',datos:[['Conservar (valor presente)',soles(cmp.conservar.vp),'Cálculo'],['Reemplazar (valor presente)',soles(cmp.reemplazar.vp),'Cálculo']]});
  if(!(forzar||cmp.conviene)){
    ev.estado='CONSERVAR';ev.decision=`Conservar y reparar: cuesta ${soles(cmp.conservar.vp)} frente a ${soles(cmp.reemplazar.vp)} del reemplazo.`;paso('Mantenimiento',ev.decision);return ev;
  }
  const inv=capacidadDeInversion(s),urgente=!!otAbierta(s,u.id,'CORRECTIVA');
  const ofertas=MANT_CFG.ofertas.map(o=>({...o,precio:dinero(u.reposicion*o.precioPct*(1+REEMPLAZO.instalacionPct+REEMPLAZO.pruebasPct))}));
  const factibles=ofertas.filter(o=>o.precio<=inv.disponible&&inv.cajaLibre>=o.precio).sort((a,b)=>a.precio-b.precio);
  paso('Abastecimiento',`Vehículos compatibles: ${ofertas.map(o=>`${o.marca} ${soles(o.precio)} en ${o.plazoDias} días`).join('; ')}.`);
  paso('Finanzas',`Inversión disponible ${soles(inv.disponible)} y caja libre ${soles(inv.cajaLibre)} (liquidez mínima ${soles(inv.liquidezMinima)}).`);
  ev.ofertas=ofertas;ev.inversion=inv;
  if(!factibles.length){
    ev.estado='NO_FACTIBLE';
    const alquiler=u.tipo==='CISTERNA'?'CISTERNA_TEMP':u.tipo==='RECOLECTOR'?'RECOLECTOR_TEMP':'EXT_SECO_3T';
    ev.alternativas=[{id:'REPARAR',texto:'Reparar y seguir operando mientras se recupera el presupuesto',costo:cmp.conservar.costoAnual},
      {id:'CONTRATAR',texto:`Contratar un vehículo temporal por servicio (${alquiler})`,costo:null},{id:'EXTERNA',texto:'Cubrir el servicio con un proveedor externo',costo:null}];
    ev.decision=urgente?'CONTRATAR':'REPARAR';
    paso('Finanzas',`El reemplazo no es factible: ${ofertas[0].precio>inv.disponible?'excede el presupuesto de inversión':'dejaría la caja bajo la liquidez mínima'}. Nada se compra.`);
    paso('Mantenimiento',`Se evalúan alternativas: ${ev.alternativas.map(x=>x.texto).join('; ')}. Decisión: ${ev.decision==='CONTRATAR'?'contratar un temporal mientras está detenido':'reparar y seguir operando'}.`);
    registrar(s,{agente:'PM',para:'A0',nivel:'alerta',actor:AUTO_MANT,titulo:`Reemplazo de ${u.id} no factible`,detalle:`No se compra: ${ofertas[0].precio>inv.disponible?`la inversión (${soles(ofertas[0].precio)}) supera lo disponible (${soles(inv.disponible)})`:'la liquidez quedaría bajo el mínimo'}. Se repara o se contrata un temporal.`,
      regla:'MAN-10 No se crea dinero ni se amplía el presupuesto: si no es factible se busca reparar, contratar o capacidad externa.'});
    return ev;
  }
  const o=factibles[0],llegada=sumarDias(s.hoy,o.plazoDias),invId=siguienteId(s,'INV'),oc=siguienteId(s,'OCA');
  const reg={id:invId,tipo:'VEHICULO',activo:u.id,slot:u.slot||u.id,descripcion:`${u.nombre}: ${o.marca}`,orden:oc,proveedor:o.marca,base:dinero(o.precio/1.18),igv:dinero(o.precio-o.precio/1.18),total:o.precio,fecha:s.hoy,llegada,estado:'ORDEN_EMITIDA',tratamiento:'INVERSION',vidaAnios:VEH_CFG.vidaAnios};
  (s.inversiones||(s.inversiones=[])).push(reg);
  Object.assign(ev,{estado:'COMPRA_AUTOMATICA',oferta:o,inversion:reg,llegada});
  paso('Abastecimiento',`Orden de compra ${oc} a ${o.marca} por ${soles(o.precio)}; entrega ${fd(s,llegada)}.`);
  paso('Finanzas',`Se registra ${invId} como inversión (${soles(o.precio)}), no como gasto operativo.`);
  agendar(s,absDeFecha(s,llegada,360),'VEH_REEMP',{reemplazo:ev.id});
  registrar(s,{agente:'PM',para:'A0',nivel:'ejecuta',actor:AUTO_MANT,titulo:`Compra automática para reemplazar ${u.id}: ${soles(o.precio)}`,detalle:`${oc} dentro del presupuesto de inversión (${soles(inv.disponible)} disponibles). Llega el ${fd(s,llegada)}; el vehículo nuevo tendrá su propio código.`,
    regla:'MAN-10 La compra automática solo ocurre dentro del presupuesto de inversión y la liquidez configurados.',datos:[['Orden de compra',oc,'Abastecimiento'],['Inversión',invId,'Finanzas'],['Entrega',fd(s,llegada),'Proveedor']]});
  return ev;
}
// El vehículo nuevo recibe su propio código; el anterior queda retirado con todo su historial.
alLlegar('VEH_REEMP',(s,ev)=>{
  const M=V(s),r=M.reemplazos.find(x=>x.id===ev.reemplazo);if(!r||r.estado==='COMPLETADO')return;
  const vieja=unidad(s,r.unidad);if(!vieja)return;
  const ocupado=vieja.ventanas.find(w=>w.fin>absDe(s)&&w.ini<=absDe(s));
  if(ocupado){agendar(s,ocupado.fin+1,'VEH_REEMP',{reemplazo:r.id});return;}
  const n=M.reemplazos.filter(x=>x.slot===r.slot&&x.estado==='COMPLETADO').length+1,idNuevo=`${r.slot}-N${n}`,o=origen(s,vieja);
  const nuevoPlaca=`GLO-${200+Object.keys(M.u).length}`;
  if(vieja.tipo==='CAMION'&&o){
    const c=JSON.parse(JSON.stringify(o));
    Object.assign(c,{id:idNuevo,slot:r.slot,placa:nuevoPlaca,anio:Number(s.hoy.slice(0,4)),km:0,kmAcum:0,horasMotor:0,estado:'DISPONIBLE',bloqueoHasta:null,tallerHasta:null,taller:null,activo:true,reemplaza:vieja.id,compra:r.inversion?.id,
      mantenimiento:{ultimoKm:0,intervaloKm:o.mantenimiento?.intervaloKm||10000,calendario:[]}});
    s.vehiculos.push(c);
    Object.assign(o,{activo:false,estado:'RETIRADO',disposicion:'PENDIENTE_DE_DISPOSICION',retiradoPor:idNuevo});
    const rep=ganchosVeh.tms?.reasignar(s,vieja.id,absDe(s),absDe(s)+MIN_DIA*30,`Reemplazo de ${vieja.id} por ${idNuevo}`)||[];
    r.efectos=rep;
  }else if(vieja.tipo==='CISTERNA'&&o){
    const A=acopio(s);
    A.cisternas.push({id:idNuevo,slot:r.slot,estado:'OPERATIVA',km:0,horas:0,ultimoPrev:0,intervaloKm:10000,desde:null,reemplaza:vieja.id});
    Object.assign(o,{estado:'RETIRADA',disposicion:'PENDIENTE_DE_DISPOSICION',retiradaPor:idNuevo});
  }
  vieja.estado='RETIRADO';vieja.disposicion='PENDIENTE_DE_DISPOSICION';vieja.retiradoPor=idNuevo;vieja.enTaller=null;
  const nuevo=crearUnidad(s,{id:idNuevo,tipo:vieja.tipo,slot:r.slot,nombre:`${vieja.nombre.replace(/ \(nuevo\)$/,'')} (nuevo)`,anio:Number(s.hoy.slice(0,4)),reposicion:vieja.reposicion,rendKmL:vieja.rendKmL,frio:vieja.frio,mttrH:vieja.mttrRef,desdePrevKm:0,
    kmVisto:0,hVisto:0});
  nuevo.comp.frenos.km=0;nuevo.comp.neumaticos.km=0;if(nuevo.comp.frio)nuevo.comp.frio.h=0;nuevo.reemplaza=vieja.id;nuevo.compra=r.inversion?.id;nuevo.ultimoPrev={fecha:s.hoy,km:0};
  for(const x of mant(s).vot.filter(o2=>o2.unidad===vieja.id&&o2.estado==='PROGRAMADA')){x.estado='CANCELADA';x.motivoCancelacion=`Activo reemplazado por ${idNuevo}`;}
  r.estado='COMPLETADO';r.nuevo=idNuevo;
  if(r.inversion){const inv=(s.inversiones||[]).find(i=>i.id===r.inversion.id);if(inv)inv.estado='ACTIVADA';}
  r.pasos.push({n:r.pasos.length+1,agente:'Mantenimiento',texto:`Llega el vehículo nuevo y se registra como ${idNuevo}; ${vieja.id} queda retirado, pendiente de disposición, con su historial intacto.`,fecha:s.hoy,hora:hhmm(s.min??360)});
  registrar(s,{agente:'PM',para:'A0',nivel:'ejecuta',actor:AUTO_MANT,titulo:`${idNuevo} entra en servicio; ${vieja.id} queda retirado`,detalle:'El vehículo nuevo tiene su propio código y su propio historial. El anterior queda pendiente de disposición y no se sobrescribe.',regla:'MAN-10 El reemplazo conserva el historial del activo anterior.'});
});

// ---------- Evaluación semanal ----------
export function evaluacionSemanalVeh(s){
  const M=V(s);
  if(M.ultimaEval&&diasEntre(M.ultimaEval,s.hoy)<7)return;
  M.ultimaEval=s.hoy;
  for(const u of activas(s)){
    const st=estadisticasVeh(s,u),motivos=[],ventana=absDe(s)-DETERIORO.ventanaDias*MIN_DIA;
    const recientes=u.fallas.filter(f=>f.abs>=ventana).length;
    if(st.edad>=VEH_CFG.vidaAnios)motivos.push(`Edad ${st.edad} años: alcanzó la vida útil de referencia (${VEH_CFG.vidaAnios} años)`);
    if(recientes>=DETERIORO.reparacionesMinimas)motivos.push(`${recientes} fallas en los últimos ${DETERIORO.ventanaDias} días`);
    if(u.costos.correctivo>=u.reposicion*DETERIORO.reparacionSobreReposicion)motivos.push(`Los correctivos acumulados (${soles(u.costos.correctivo)}) superan el ${Math.round(DETERIORO.reparacionSobreReposicion*100)} % del costo de reposición`);
    if(motivos.length)evaluarReemplazoVeh(s,u.id,motivos);
  }
}
