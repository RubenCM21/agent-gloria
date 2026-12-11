// Estado de cada sesión de demostración. Con DATABASE_URL se guarda en PostgreSQL (la tabla se crea sola, sin pasos manuales);
// sin base de datos vive en memoria, útil para ensayar en local.
import pg from 'pg';
import {cadenaBD,opcionesBD} from '../conexion.js';
import {VERSION} from './maestro.js';
import {hoyLima} from './base.js';
import {escenarioOperativo} from './escenario.js';

// Un estado guardado con otra versión del modelo no se reutiliza: se parte del escenario operativo de hoy.
// El escenario se renueva solo cuando cambia el DÍA REAL (medianoche de Lima); adelantar el reloj de la simulación no lo reinicia.
const vigente=s=>{
  if(s&&s.version===VERSION&&(!s.base||s.base.diaReal===hoyLima()))return s;
  const n=escenarioOperativo();
  // Se deja constancia del motivo para que un reinicio nunca sea un misterio (se ve en la vista y en el chat).
  if(s)n.reinicio={motivo:s.version!==VERSION?`versión ${s.version} → ${VERSION}`:`cambió el día real (${s.base?.diaReal} → ${hoyLima()})`,mensajes:(s.chat||[]).length,casos:(s.casos||[]).length};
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
  await cn.query("DELETE FROM public.sie_sesiones WHERE actualizado < now() - interval '7 days'");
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
