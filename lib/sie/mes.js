// MES · Ejecución de la producción en planta, etapa por etapa, en el tiempo del reloj global.
// Una orden no «aparece terminada»: el producto avanza por la ruta de máquinas (con su arranque y su cuello de botella), consume cada insumo en la
// etapa que le toca, y si algo falla se sabe exactamente qué se hizo, qué se consumió y qué quedó en proceso.
import {RUTAS,RECETAS,recursoCfg,cuelloDeLinea,NOMBRE_LINEA,EXTERNOS,PERSONAL_CFG} from './planta_cfg.js';
import {absDe,absDeFecha,INICIO_TURNO,fechaDeAbs,hhmm} from './reloj.js';
import {suma,registrar,exigir} from './base.js';
import {consumirLeche} from './acopio.js';
import {movimiento} from './insumos.js';
import {agendar,alLlegar} from './wes.js';

const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
const r1=x=>Math.round(x*10)/10;

export const velocidadLinea=(s,linea)=>s.lineas.find(l=>l.id===linea).velocidad;
// Minutos de arranque acumulados hasta cada etapa de la ruta (el primer producto sale de la etapa k pasado ese tiempo).
export function offsets(linea){
  let acc=0;return RUTAS[linea].etapas.map(id=>{const previo=acc;acc+=recursoCfg(id).arranqueMin[linea]||0;return {id,entra:previo,sale:acc};});
}
export const lagTotalMin=linea=>offsets(linea).at(-1).sale;

// Cajas que una orden va a procesar: lo planificado, nunca más que la capacidad ni que lo que permiten los insumos (lo fija Planeamiento).
export const cajasDeOrden=pl=>pl.q??pl.qPlan??pl.cantidad??0;

// Cronograma de una orden: cuándo entra y sale el producto de cada etapa. Sirve para el Gantt, para el gemelo 3D y para el consumo progresivo.
export function cronograma(s,pl,{inicio=null,Q=null,paradaMin=null}={}){
  const v=velocidadLinea(s,pl.linea),q=Q??cajasDeOrden(pl),ini=inicio??pl.inicioAbs??absDeFecha(s,pl.fecha,INICIO_TURNO);
  const parada=paradaMin??(pl.paradaMin??0),tProd=q>0?q/v*60:0,off=offsets(pl.linea);
  const etapas=off.map(o=>{const a=ini+parada+o.entra,b=ini+parada+o.sale;return {id:o.id,nombre:recursoCfg(o.id).nombre,entra:a,sale:b,fin:b+tProd,lote:recursoCfg(o.id).modo==='LOTES'};});
  const fin=etapas.at(-1).fin;
  return {inicio:ini,paradaMin:parada,Q:q,velocidad:v,tProd,etapas,fin,primeraSalida:etapas.at(-1).sale,duracion:fin-ini};
}
export const finDeOrden=(s,pl)=>cronograma(s,pl).fin;

// Fracción de las cajas que ya pasaron por el ingreso de una etapa en el instante abs.
export function fraccionEn(c,etapaId,abs){
  const e=c.etapas.find(x=>x.id===etapaId);
  if(!e)return abs>=c.fin?1:0;
  if(c.tProd<=0)return 1;
  return clamp((abs-e.entra)/c.tProd);
}
export function cajasTerminadas(c,abs){
  const u=c.etapas.at(-1);
  if(c.Q<=0)return 0;
  return Math.floor(c.Q*clamp((abs-u.sale)/c.tProd)+1e-9);
}
export function estadoEtapas(s,pl,abs=absDe(s)){
  const c=cronograma(s,pl);
  return c.etapas.map(e=>{
    const f=clamp((abs-e.sale)/Math.max(1,c.tProd)),entrada=fraccionEn(c,e.id,abs);
    const estado=!pl.iniciada?'ESPERA':abs<e.entra?'ESPERA':abs>=e.fin-1e-6?'COMPLETA':'PROCESANDO';
    return {id:e.id,nombre:e.nombre,estado,procesadas:Math.floor(c.Q*f+1e-9),entradas:Math.floor(c.Q*entrada+1e-9),entra:e.entra,sale:e.sale,fin:e.fin};
  });
}

// ---------- Consumo progresivo ----------
// Cada insumo se descuenta cuando el producto llega a la etapa que lo usa: la leche al ingresar, los envases en el llenado, las latas y las tapas
// en el cierre, las cajas y las etiquetas al empaquetar. Lo ya consumido no se devuelve nunca (se conserva aunque la orden se interrumpa).
export function consumirHasta(s,pl,abs){
  const c=cronograma(s,pl),receta=RECETAS[pl.producto];
  pl.consumido=pl.consumido||{};pl.usosLeche=pl.usosLeche||[];
  const hecho=[];
  for(const comp of receta.componentes){
    const f=abs>=c.fin-1e-6?1:fraccionEn(c,comp.etapa,abs);
    const meta=comp.material==='MAT-LECHE'?r1(c.Q*comp.porCaja*f):Math.ceil(c.Q*comp.porCaja*f-1e-9);
    const ya=pl.consumido[comp.material]||0,delta=r1(meta-ya);
    if(delta<=0)continue;
    if(comp.material==='MAT-LECHE'){
      const r=consumirLeche(s,delta,{ref:pl.id});
      pl.consumido[comp.material]=r1(ya+r.dado);pl.usosLeche.push(...r.usos);
      if(r.faltante>0){pl.faltaLeche=r1((pl.faltaLeche||0)+r.faltante);hecho.push({material:comp.material,faltante:r.faltante});}
    }else{
      const m=s.materiales.find(x=>x.id===comp.material),n=Math.min(delta,m.stock);
      m.stock-=n;pl.consumido[comp.material]=ya+n;if(n>0)movimiento(s,m,{tipo:'CONSUMIDO',cantidad:n,ref:pl.id,detalle:`Consumo de ${pl.id}`});
      if(n<delta){pl.faltaMaterial={...(pl.faltaMaterial||{}),[comp.material]:(pl.faltaMaterial?.[comp.material]||0)+delta-n};hecho.push({material:comp.material,faltante:delta-n});}
    }
  }
  return hecho;
}
// Lo que la planta aún no descontó (para mostrar el stock «en este instante» sin tocar el estado).
export function consumoPendiente(s,pl,abs=absDe(s)){
  const c=cronograma(s,pl),out={};
  for(const comp of RECETAS[pl.producto].componentes){
    const f=abs>=c.fin-1e-6?1:fraccionEn(c,comp.etapa,abs),meta=c.Q*comp.porCaja*f;
    out[comp.material]=Math.max(0,r1(meta-(pl.consumido?.[comp.material]||0)));
  }
  return out;
}

// ---------- Personal ----------
export const personalDeLinea=linea=>RUTAS[linea].etapas.concat(RUTAS[linea].servicios.filter(x=>x==='M16')).reduce((t,id)=>t+recursoCfg(id).personal,0);
export function personalEnUso(s,abs=absDe(s),exceptoId=null){
  let n=0;
  for(const pl of s.plan.filter(x=>x.estado==='PROGRAMADO'&&x.iniciada&&x.id!==exceptoId)){const c=cronograma(s,pl);if(abs>=c.inicio&&abs<c.fin)n+=personalDeLinea(pl.linea);}
  return n;
}
export function personalDisponible(s,abs=absDe(s),exceptoId=null){
  const min=((abs%1440)+1440)%1440,extra=min>=840&&min<1320;
  const base=extra?PERSONAL_CFG.turnoAdicional:PERSONAL_CFG.turnoOrdinario;
  return {total:base+(s.mes?.operariosExternos||0),usado:personalEnUso(s,abs,exceptoId),base};
}

// ---------- CIP (limpieza en el lugar) ----------
// La limpieza tras cada orden usa el único sistema CIP (M16): si está ocupado la línea espera su turno. La línea no vuelve a producir sin su limpieza.
export const mesEstado=s=>s.mes||(s.mes={cip:[],lineas:{},operariosExternos:0,historial:[]});
export function programarCIP(s,pl,desde){
  const E=mesEstado(s),dur=RUTAS[pl.linea].cipMin;
  const ocupado=Math.max(desde,...E.cip.filter(x=>x.estado!=='ANULADA').map(x=>x.fin));
  const ini=Math.max(desde,ocupado);
  const det=s.materiales.find(m=>m.id==='MAT-DET-CIP'),litros=PERSONAL_CFG.cipDetergenteL[pl.linea];
  const cip={id:`CIP-${String(E.cip.length+1).padStart(4,'0')}`,linea:pl.linea,orden:pl.id,solicitado:desde,ini,fin:ini+dur,espera:ini-desde,litros,estado:'PROGRAMADA'};
  E.cip.push(cip);if(E.cip.length>80)E.cip.splice(0,E.cip.length-80);
  E.lineas[pl.linea]={...(E.lineas[pl.linea]||{}),limpiaDesde:cip.fin,cip:cip.id};
  agendar(s,ini,'CIP_INICIO',{cip:cip.id,menor:true});agendar(s,cip.fin,'CIP_FIN',{cip:cip.id,menor:true});
  if(det&&det.stock<litros)registrar(s,{agente:'QM',para:'A3',nivel:'alerta',titulo:`Detergente CIP bajo: quedan ${det.stock} L y la limpieza de ${NOMBRE_LINEA[pl.linea].toLowerCase()} usa ${litros} L`,detalle:'Abastecimiento repone el detergente.',regla:'CAL-12 Sin limpieza no se libera la línea.'});
  return cip;
}
alLlegar('CIP_INICIO',(s,ev)=>{
  const E=mesEstado(s),c=E.cip.find(x=>x.id===ev.cip);if(!c||c.estado!=='PROGRAMADA')return;
  c.estado='EN_CURSO';const det=s.materiales.find(m=>m.id==='MAT-DET-CIP');if(det)det.stock=Math.max(0,det.stock-c.litros);
  registrar(s,{agente:'A2',para:'PM',nivel:'ejecuta',actor:'Agente de Planeamiento y producción',titulo:`Limpieza CIP de ${NOMBRE_LINEA[c.linea].toLowerCase()} (${c.id})`,detalle:`${c.litros} L de detergente. ${c.espera?`Esperó ${c.espera} min porque el CIP estaba ocupado.`:'Empieza al terminar la orden.'}`,regla:'PLA-12 El sistema CIP limpia una línea a la vez: las demás esperan su turno.'});
});
alLlegar('CIP_FIN',(s,ev)=>{
  const E=mesEstado(s),c=E.cip.find(x=>x.id===ev.cip);if(!c||c.estado==='ANULADA'||c.estado==='LISTA')return;
  c.estado='LISTA';
});
export const cipPendiente=(s,linea,abs=absDe(s))=>{const l=mesEstado(s).lineas[linea];return l&&l.limpiaDesde>abs+1e-6?l.limpiaDesde:null;};

// ---------- Vista de una orden en planta ----------
export function vistaEjecucion(s,pl,abs=absDe(s)){
  const c=cronograma(s,pl),f=pl.estado==='TERMINADO'||abs>=c.fin?1:clamp((abs-c.inicio)/Math.max(1,c.fin-c.inicio));
  const etapas=estadoEtapas(s,pl,abs);
  return {id:pl.id,producto:pl.producto,linea:pl.linea,estado:pl.estado,iniciada:!!pl.iniciada,Q:c.Q,inicio:c.inicio,fin:c.fin,inicioHora:hhmm(c.inicio),finHora:hhmm(c.fin),progreso:Math.round(f*100),
    terminadas:cajasTerminadas(c,abs),etapas,cuello:cuelloDeLinea(pl.linea),consumido:pl.consumido||{},faltante:pl.faltaLeche||pl.faltaMaterial||null};
}
export function enEjecucion(s,abs=absDe(s)){
  return s.plan.filter(p=>p.estado==='PROGRAMADO'&&p.iniciada).filter(p=>{const c=cronograma(s,p);return abs>=c.inicio-1e-6&&abs<c.fin+1e-6;});
}
void EXTERNOS;void exigir;void suma;void fechaDeAbs;
