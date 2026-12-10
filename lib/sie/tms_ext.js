// A5 TMS: servicios externos (§9). Dice qué dato es real y cuál es simulado, y qué pasa cuando una fuente se cae:
// la operación sigue con el último dato válido (o con la posición estimada) y la vista muestra su antigüedad. Nunca se inventa un dato de API.
import {registrar,exigir} from './base.js';
import {absDe} from './reloj.js';
import {tms} from './tms_flota.js';
import {RED,estadoTramo,factorHora,semaforo} from './tms_red.js';

// Origen de cada fuente en este prototipo: solo las teselas del mapa base vienen de internet (las pide el navegador);
// tráfico, clima y GPS se calculan aquí con reglas y semilla. No hay ninguna API de tráfico, clima ni GPS conectada.
export const FUENTES=[
  {id:'MAPA',nombre:'Mapa base',origen:'REAL',detalle:'Teselas de OpenStreetMap y Esri que carga el navegador',respaldo:'Fondo liso con la red vial propia'},
  {id:'TRAFICO',nombre:'Tráfico',origen:'SIMULADO',detalle:'Perfil horario sintético más los eventos de vía simulados',respaldo:'Último dato válido'},
  {id:'CLIMA',nombre:'Clima',origen:'SIMULADO',detalle:'Escenario sintético (lluvia y temperatura se provocan con Simular)',respaldo:'Último dato válido'},
  {id:'GPS',nombre:'GPS',origen:'SIMULADO',detalle:'Posición virtual calculada sobre la ruta; no hay vehículo real conectado',respaldo:'Última posición y estimación sobre la ruta'}
];
const porId=Object.fromEntries(FUENTES.map(f=>[f.id,f]));

const reg=(s)=>{const T=tms(s);T.conexion.fuentes=T.conexion.fuentes||{};return T.conexion.fuentes;};
export const fuenteCaida=(s,id)=>reg(s)[id]?.estado==='CAIDA';

// Fotografía del tráfico en el instante de la caída: mientras la fuente esté caída, la vista y el recálculo usan esta.
function fotoTrafico(s,abs){
  const ev=tms(s).eventosVia,out={};
  for(const e of RED.aristas){const st=estadoTramo(e,abs,ev);out[e.id]=st.cerrada?'Cerrada':semaforo(st.factor*factorHora(abs%1440,e.tipo));}
  return out;
}
export const traficoDeTramo=(s,id,vivo)=>{const f=reg(s).TRAFICO;return f?.estado==='CAIDA'&&f.foto?.[id]?f.foto[id]:vivo;};

export function fijarFuente(s,{fuente,caida=true,actor='sistema'}){
  const def=porId[fuente];exigir(def,`No conozco la fuente ${fuente}.`);
  const F=reg(s),abs=absDe(s),f=F[fuente]||(F[fuente]={estado:'EN_LINEA',ultimoOk:abs});
  if(caida){
    exigir(f.estado!=='CAIDA',`${def.nombre} ya está caído.`);
    f.estado='CAIDA';f.desde=abs;f.ultimoOk=abs;
    if(fuente==='TRAFICO')f.foto=fotoTrafico(s,abs);
    if(fuente==='CLIMA')f.foto={lluvia:tms(s).clima.lluvia,tempAlta:tms(s).clima.tempAlta};
    registrar(s,{agente:'A5',nivel:'ejecuta',actor,titulo:`Se cayó la conexión: ${def.nombre}`,detalle:`El TMS sigue operando con: ${def.respaldo.toLowerCase()}. Los viajes en curso no se detienen ni se inventan datos nuevos de esa fuente.`,
      regla:'TMS-09 Si una fuente externa falla se usa el último dato válido, un proveedor alterno o el modo simulado, y se muestra su antigüedad.'});
  }else{
    exigir(f.estado==='CAIDA',`${def.nombre} ya estaba en línea.`);
    const caidoMin=Math.round(abs-f.desde);
    f.estado='EN_LINEA';f.ultimoOk=abs;delete f.foto;delete f.desde;
    registrar(s,{agente:'A5',nivel:'ejecuta',actor,titulo:`Se restableció la conexión: ${def.nombre}`,detalle:`Estuvo caída ${caidoMin} min. El TMS vuelve a leerla en vivo.`,regla:'TMS-09'});
  }
  return {fuente,estado:f.estado};
}

// Lo que ve la persona: origen, estado y antigüedad del dato de cada fuente.
export function estadoFuentes(s,abs=absDe(s)){
  const F=reg(s);
  return FUENTES.map(d=>{
    const f=F[d.id]||{estado:'EN_LINEA',ultimoOk:abs},caida=f.estado==='CAIDA';
    return {id:d.id,nombre:d.nombre,origen:d.origen,detalle:d.detalle,estado:f.estado,edadMin:caida?Math.max(0,Math.round(abs-f.ultimoOk)):0,respaldo:caida?d.respaldo:null,
      texto:caida?`${d.nombre}: sin conexión, ${d.respaldo.toLowerCase()} de hace ${Math.max(0,Math.round(abs-f.ultimoOk))} min`:d.origen==='REAL'?`${d.nombre}: en línea`:`${d.nombre}: simulado`};
  });
}
