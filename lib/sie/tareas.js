// A4 WMS: tareas de piso de una entrega (picking, packing, verificación, muelle y carga).
// Las duraciones son parámetros académicos de la especificación (picking seco 120 cajas/h por operario y frío 90; packing 160 cajas/h por puesto;
// verificación 200 cajas/h; preparación de muelle 10 min por viaje). Corren en tiempo real comprimido (política escalaPiso) y el camión no sale
// hasta que termina la última. El picking mueve de verdad las paletas del rack al muelle (movimientos del WMS), no es un adorno.
import {registrar,siguienteId,suma,producto} from './base.js';
import {pickear} from './wms.js';

export const OPERARIOS_PICKING=2,PUESTOS_PACKING=2;
const hhmm=m=>{const r=Math.round(m)%1440;return `${String(Math.floor(r/60)).padStart(2,'0')}:${String(r%60).padStart(2,'0')}`;};
const REGLA='ALM-05 El picking, packing, verificación y carga se hacen el día de la entrega y no sale un camión con la carga a medias.';
const redondeo=n=>Math.max(1,Math.round(n));

// Plan de tareas en orden. `salidaMin` ancla el inicio hacia atrás para llegar a la hora de salida del camión.
export function planDePiso(s,c,e,{salidaMin=420}={}){
  const lineas=e.preparacion.lineas;
  const frio=lineas.some(l=>producto(s,l.producto).frio);
  const tareas=[];
  const nueva=(tipo,nombre,detalle,min,extra={})=>tareas.push({id:siguienteId(s,'WT',5),tipo,nombre,detalle,min:redondeo(min),...extra});
  for(const l of lineas){
    const cajas=l.cajas,tasa=(producto(s,l.producto).frio?90:120)*OPERARIOS_PICKING/60;    // cajas por minuto con dos operarios
    nueva('PICKING','Picking',`${cajas} cajas de ${producto(s,l.producto).corto} · lote ${l.lote} · ${l.ubicacion||l.almacen}`,cajas/tasa+1.5,{lote:l.lote,cajas,equipo:'Montacargas',personal:`${OPERARIOS_PICKING} operarios`});
  }
  const total=suma(lineas,l=>l.cajas);
  nueva('PACKING','Packing',`${total} cajas: acondicionar, etiquetar y generar HU de despacho`,total/(160*PUESTOS_PACKING/60)+2,{cajas:total,equipo:'Mesa de packing',personal:`${PUESTOS_PACKING} puestos`});
  nueva('VERIFICACION','Verificación',`Cotejo de lotes, cantidades y vencimientos contra la orden de ${c.id}`,total/(200/60)+1,{cajas:total,equipo:'Terminal de mano',personal:'1 verificador'});
  nueva('MUELLE','Preparación de muelle',`Muelle de despacho${frio?' con frío':''} listo para la carga`,10,{equipo:'Muelle',personal:'1 operario'});
  nueva('CARGA','Carga al camión',`${total} cajas en el orden de entrega, con la guía de remisión`,total/(300/60)+3,{cajas:total,equipo:'Transpaleta',personal:'2 operarios'});
  const duracion=suma(tareas,t=>t.min);
  const base=Math.max(240,salidaMin-duracion-15);
  let t0=base;
  for(const t of tareas){t.ini=t0;t.fin=t0+t.min;t0=t.fin;}
  return {desde:Date.now(),escala:s.politicas.escalaPiso||120,base,salidaMin,duracion,tareas};
}

// Estado de una tarea en el momento `ahora` (ms): pendiente, en curso con su avance, o hecha.
export function estadoTarea(piso,t,ahora=Date.now(),forzar=false){
  if(t.hecha)return {estado:'HECHA',p:1};
  const msPorMin=60000/piso.escala,ini=piso.desde+(t.ini-piso.base)*msPorMin,fin=piso.desde+(t.fin-piso.base)*msPorMin;
  if(forzar||ahora>=fin)return {estado:'HECHA',p:1};
  if(ahora>=ini)return {estado:'EN_CURSO',p:Math.min(1,Math.max(0,(ahora-ini)/(fin-ini)))};
  return {estado:'PENDIENTE',p:0};
}
export const pisoListo=e=>!!e.piso&&e.piso.tareas.every(t=>t.hecha);

// Cierra las tareas cuyo tiempo ya pasó, en orden, y deja constancia de cada una. Devuelve true si algo cambió.
export function avanzarPiso(s,c,e,{ahora=Date.now(),forzar=false,actor}){
  const piso=e.piso;if(!piso)return false;
  let cambio=false;
  const ref=`${c.id}:${e.n}`;
  for(const t of piso.tareas){
    if(t.hecha)continue;
    if(estadoTarea(piso,t,ahora,forzar).estado!=='HECHA')break;
    t.hecha=true;t.real={ini:hhmm(t.ini),fin:hhmm(t.fin)};cambio=true;
    if(t.tipo==='PICKING')pickear(s,{lote:t.lote,cajas:t.cajas,ref,motivo:`Picking de la entrega ${e.n} de ${c.id}`});
    registrar(s,{caso:c.id,agente:'A4',para:t.tipo==='CARGA'?'A5':null,nivel:'ejecuta',actor,
      regla:REGLA,titulo:`${t.nombre} de la entrega ${e.n} terminado`,detalle:`${t.detalle}. ${t.personal} con ${t.equipo.toLowerCase()}, ${hhmm(t.ini)}–${hhmm(t.fin)}.`,
      datos:[['Tarea',t.id,'WMS'],['Hora',`${hhmm(t.ini)}–${hhmm(t.fin)}`,'WMS'],['Duración',`${t.min} min`,'WMS'],...(t.cajas?[['Cajas',t.cajas,'WMS']]:[])]});
  }
  if(piso.tareas.every(t=>t.hecha)&&!piso.cerrado){
    piso.cerrado=true;
    registrar(s,{caso:c.id,agente:'A4',para:'A5',nivel:'ejecuta',actor,regla:REGLA,titulo:`Entrega ${e.n} lista en el muelle`,detalle:`Carga verificada y cargada. El transporte puede salir con la guía ${e.guia?.id||'de remisión'}.`,
      datos:[['Duración total',`${piso.duracion} min`,'WMS']]});
  }
  return cambio;
}

// Vista de las tareas de una entrega para la pantalla.
export function vistaPiso(e,ahora=Date.now()){
  const piso=e.piso;if(!piso)return null;
  return {escala:piso.escala,desde:piso.desde,base:piso.base,duracion:piso.duracion,listo:pisoListo(e),
    tareas:piso.tareas.map(t=>{const x=estadoTarea(piso,t,ahora);return {id:t.id,tipo:t.tipo,nombre:t.nombre,detalle:t.detalle,equipo:t.equipo,personal:t.personal,min:t.min,ini:hhmm(t.ini),fin:hhmm(t.fin),estado:x.estado,p:Math.round(x.p*100),iniMin:t.ini,finMin:t.fin};})};
}
