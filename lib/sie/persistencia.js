// Estado de cada sesión de demostración. Con DATABASE_URL se guarda en PostgreSQL (la tabla se crea sola, sin pasos manuales);
// sin base de datos vive en memoria, útil para ensayar en local.
import pg from 'pg';
import {cadenaBD,opcionesBD} from '../conexion.js';
import {VERSION} from './maestro.js';
import {escenarioOperativo} from './escenario.js';
import {hoyLima} from './base.js';

// Una sesión guardada NUNCA se descarta por el paso del tiempo ni por una nueva versión: si el modelo cambió, se MIGRA (se completan los datos
// que le faltan) y la conversación, las negociaciones y los pedidos siguen exactamente donde estaban. Solo una sesión inexistente o ilegible
// parte del escenario operativo de hoy. El reinicio completo es una acción explícita del usuario («Reiniciar»).
export function migrar(s){
  if(!s||typeof s!=='object'||!Array.isArray(s.casos)||!Array.isArray(s.eventos))return null;
  s.chat=Array.isArray(s.chat)?s.chat:[];
  const desde=s.version;
  if(s.version!==VERSION){
    s.version=VERSION;
    (s.migraciones||(s.migraciones=[])).push({de:desde,a:VERSION,fecha:s.hoy});
  }
  // Las negociaciones abiertas de versiones anteriores no traen resumen final: se les pide de nuevo al final, sin perder lo confirmado.
  for(const c of s.casos)if(!c.pedido&&c.estado==='ABIERTO'&&c.resumenFinal===undefined){c.resumenFinal=null;c.confirmacionFinal=null;}
  return s;
}
// Una sesión que nadie usó (sin chat y sin pedidos de La Alameda) puede renovarse sin perder nada: así recibe el escenario nuevo (stock, órdenes
// y fechas de hoy). En cuanto alguien conversa o negocia, la sesión es suya y solo se migra.
const sinUso=s=>!!s&&Array.isArray(s.casos)&&!(s.chat||[]).length&&!s.casos.some(c=>c.cliente==='CLI-LA-001');
export const vigente=s=>{
  // Reinicio automático con el reloj REAL: a medianoche de Lima todo vuelve al estado inicial del nuevo día (las mismas OP, pedidos y entregas,
  // corridos un día) y el caso de La Alameda empieza limpio. Adelantar el reloj de la simulación no dispara este reinicio.
  // Una sesión de una versión anterior del modelo (antes del plan de 24 h) se rearma: sus OP, reservas y viajes no siguen las reglas nuevas.
  if(s&&Array.isArray(s.casos)&&s.version!==VERSION&&(s.version??0)<10){
    const n=escenarioOperativo();
    n.migraciones=[...(s.migraciones||[]).slice(-10),{de:s.version,a:VERSION,fecha:n.hoy,renovada:true}];
    n.reinicio={motivo:'se actualizó el sistema (plan de producción de 24 h y nueva asignación de camiones)',mensajes:(s.chat||[]).length,casos:(s.casos||[]).length};
    return n;
  }
  if(s&&s.base?.diaReal&&s.base.diaReal!==hoyLima()){
    const n=escenarioOperativo();
    n.migraciones=[...(s.migraciones||[]).slice(-10),{de:s.base.diaReal,a:n.base.diaReal,fecha:n.hoy,reinicioDiario:true}];
    n.reinicio={motivo:'empezó un nuevo día: reinicio automático de medianoche',mensajes:(s.chat||[]).length,casos:(s.casos||[]).length};
    return n;
  }
  if(sinUso(s)&&(s.version!==VERSION||(s.base&&s.base.diaReal!==hoyLima()))){
    const n=escenarioOperativo();
    n.migraciones=[...(s.migraciones||[]),{de:s.version,a:VERSION,fecha:n.hoy,renovada:true}];
    return n;
  }
  const m=migrar(s);
  if(m)return m;
  const n=escenarioOperativo();
  if(s)n.reinicio={motivo:'la sesión guardada no se pudo leer',mensajes:(s.chat||[]).length,casos:(s.casos||[]).length};
  return n;
};

let pool=null,tablaLista=false;
const memoria=new Map();
export const conBaseDeDatos=()=>!!cadenaBD();

function obtenerPool(){
  if(!pool){
    pool=new pg.Pool(opcionesBD());
    pool.on('error',e=>console.error('pg pool (SIE):',e.message));
  }
  return pool;
}
async function asegurarTabla(cn){
  if(tablaLista)return;
  await cn.query(`CREATE TABLE IF NOT EXISTS public.sie_sesiones(
    id uuid PRIMARY KEY, estado jsonb NOT NULL, actualizado timestamptz NOT NULL DEFAULT now())`);
  // RLS sin políticas: la tabla no queda expuesta por la API pública de Supabase; solo la usa el servidor.
  await cn.query('ALTER TABLE public.sie_sesiones ENABLE ROW LEVEL SECURITY');
  tablaLista=true;
}

// Ejecuta fn(estado) con la sesión bloqueada, para que dos clics simultáneos no se pisen.
// fn devuelve {estado?, salida}. Si trae estado, se guarda.
export async function conSesion(id,fn){
  if(!conBaseDeDatos()){
    const actual=vigente(memoria.get(id));
    const r=await fn(actual);
    if(r.estado){
      memoria.delete(id);memoria.set(id,r.estado);
      if(memoria.size>200)memoria.delete(memoria.keys().next().value);
    }else if(!memoria.has(id))memoria.set(id,actual);
    return r.salida;
  }
  const cn=await obtenerPool().connect();
  try{
    await asegurarTabla(cn);
    await cn.query('BEGIN');
    await cn.query('SELECT pg_advisory_xact_lock(hashtext($1))',[id]);
    const fila=await cn.query('SELECT estado FROM public.sie_sesiones WHERE id=$1',[id]);
    const guardado=fila.rows[0]?.estado,actual=vigente(guardado);
    const r=await fn(actual);
    const nuevo=r.estado||(guardado&&actual===guardado?null:actual);
    if(nuevo)await cn.query(`INSERT INTO public.sie_sesiones(id,estado) VALUES($1,$2::jsonb)
      ON CONFLICT (id) DO UPDATE SET estado=EXCLUDED.estado, actualizado=now()`,[id,JSON.stringify(nuevo)]);
    await cn.query('COMMIT');
    return r.salida;
  }catch(e){
    try{await cn.query('ROLLBACK');}catch{}
    throw e;
  }finally{cn.release();}
}
