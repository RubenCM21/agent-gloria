// A4 WMS: tareas de piso de una entrega (picking, packing, verificación, muelle y carga).
// Las duraciones son parámetros académicos de la especificación (picking seco 120 cajas/h por operario y frío 90; packing 160 cajas/h por puesto;
// verificación 200 cajas/h; preparación de muelle 10 min por viaje). Corren en tiempo real comprimido (política escalaPiso) y el camión no sale
// hasta que termina la última. El picking mueve de verdad las paletas del rack al muelle (movimientos del WMS), no es un adorno.
import {registrar,siguienteId,suma,producto} from './base.js';
import {pickear,cargarPaletas} from './wms.js';
import {absDe,absDeFecha,hhmm as hhmmAbs} from './reloj.js';
import {fuenteDeEventos} from './wes.js';

export const OPERARIOS_PICKING=2,PUESTOS_PACKING=2;
const hhmm=m=>hhmmAbs(Math.round(m));
const REGLA='ALM-05 El picking, packing y verificación se adelantan desde la víspera; la carga se hace a la hora del viaje y no sale un camión con la carga a medias.';
const redondeo=n=>Math.max(1,Math.round(n));
export const INICIO_PISO=-600;   // el piso prepara desde la víspera a las 14:00 (turno de tarde del almacén, 14:00–22:00)

// Plan de tareas en orden. `salidaMin` ancla el inicio hacia atrás para llegar a la hora de salida del camión.
export function planDePiso(s,c,e,{salidaMin=420,cargaMin=null,muelle=true,margen=15}={}){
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
  if(muelle)nueva('MUELLE','Preparación de muelle',`Muelle de despacho${frio?' con frío':''} listo para la carga`,10,{equipo:'Muelle',personal:'1 operario'});
  nueva('CARGA','Carga al camión',`${total} cajas en el orden de entrega, con la guía de remisión`,cargaMin??total/(300/60)+3,{cajas:total,equipo:'Transpaleta',personal:'2 operarios'});
  const duracion0=suma(tareas,t=>t.min);
  // Anclaje en el reloj global. El picking, packing, verificación y muelle se adelantan desde la víspera (14:00): así varias entregas que comparten
  // montacargas terminan a tiempo. La CARGA al camión sí queda en el horario del viaje (la carga de esta parada termina a la hora de salida).
  const dia0=absDeFecha(s,e.fecha,0),enElDia=absDe(s)-dia0;
  const base=Math.max(INICIO_PISO,Math.ceil(enElDia)+1);void duracion0;void margen;
  let t0=base;
  for(const t of tareas){
    if(t.tipo==='CARGA')t0=Math.max(t0,salidaMin-t.min);
    t.ini=t0;t.fin=t0+t.min;t0=t.fin;
  }
  // El picking mueve de verdad las paletas (montacargas, ruta, tiempo); si los recursos tardan más, el resto del trabajo se corre.
  const ref=`${c.id}:${e.n}`;
  for(let i=0;i<tareas.length;i++){
    const t=tareas[i];if(t.tipo!=='PICKING')continue;
    const fin=pickear(s,{lote:t.lote,cajas:t.cajas,ref,motivo:`Picking de la entrega ${e.n} de ${c.id}`,minimo:dia0+t.ini});
    const delta=Math.ceil(fin-(dia0+t.fin));
    if(delta>0){
      t.min+=delta;t.fin+=delta;
      // Lo que sigue se corre solo si se pisa; la carga conserva su hora mientras el resto termine antes.
      for(let j=i+1;j<tareas.length;j++){const x=tareas[j],d=Math.max(0,tareas[j-1].fin-x.ini);if(!d)break;x.ini+=d;x.fin+=d;}
    }
  }
  for(const t of tareas){t.iniAbs=dia0+t.ini;t.finAbs=dia0+t.fin;}
  const duracion=tareas.at(-1).fin-tareas[0].ini;
  return {desde:absDe(s)*60000,escala:1,abs0:dia0,base,salidaMin,duracion,tareas,ref};
}

// Estado de una tarea en el momento `ahora` (ms): pendiente, en curso con su avance, o hecha.
export function estadoTarea(piso,t,ahora=0,forzar=false){
  if(t.hecha)return {estado:'HECHA',p:1};
  const abs=ahora/60000;
  if(forzar||abs>=t.finAbs-1e-6)return {estado:'HECHA',p:1};
  if(abs>=t.iniAbs)return {estado:'EN_CURSO',p:Math.min(1,Math.max(0,(abs-t.iniAbs)/(t.finAbs-t.iniAbs)))};
  return {estado:'PENDIENTE',p:0};
}
export const pisoListo=e=>!!e.piso&&e.piso.tareas.every(t=>t.hecha);

// Cierra las tareas cuyo tiempo ya pasó, en orden, y deja constancia de cada una. Devuelve true si algo cambió.
export function avanzarPiso(s,c,e,{ahora=absDe(s)*60000,forzar=false,actor}){
  const piso=e.piso;if(!piso)return false;
  let cambio=false;
  const ref=`${c.id}:${e.n}`;
  for(const t of piso.tareas){
    if(t.hecha)continue;
    const est=estadoTarea(piso,t,ahora,forzar).estado;
    if(t.tipo==='CARGA'&&est!=='PENDIENTE'&&!t.movida){t.movida=true;cargarPaletas(s,ref,{minimo:Math.max(t.iniAbs,absDe(s)),hasta:t.finAbs});}
    if(est!=='HECHA')break;
    t.hecha=true;t.real={ini:hhmm(t.ini),fin:hhmm(t.fin)};cambio=true;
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
export function vistaPiso(e,ahora=0){
  const piso=e.piso;if(!piso)return null;
  return {escala:piso.escala,desde:piso.desde,base:piso.base,duracion:piso.duracion,listo:pisoListo(e),
    tareas:piso.tareas.map(t=>{const x=estadoTarea(piso,t,ahora);return {id:t.id,tipo:t.tipo,nombre:t.nombre,detalle:t.detalle,equipo:t.equipo,personal:t.personal,min:t.min,ini:hhmm(t.ini),fin:hhmm(t.fin),estado:x.estado,p:Math.round(x.p*100),iniMin:t.ini,finMin:t.fin};})};
}

// Los límites de las tareas de piso son eventos del reloj: la carga empieza y las tareas terminan a su hora.
fuenteDeEventos(s=>{
  const ahora=absDe(s);let m=null;
  for(const c of s.casos)for(const e of c.entregas||[]){
    // La preparación de la víspera también es un evento: a las 14:00 del día anterior el WMS arma el trabajo de piso.
    if(!e.piso&&['PREPARADA','GUIA'].includes(e.estado)&&e.preparacion){const x=absDeFecha(s,e.fecha,INICIO_PISO)+1e-4;if(x>ahora+1e-6&&(m===null||x<m))m=x;continue;}
    if(!e.piso||e.piso.cerrado)continue;
    for(const t of e.piso.tareas){
      if(t.hecha)continue;
      const cand=[t.finAbs+1e-4,...(t.tipo==='CARGA'&&!t.movida?[t.iniAbs+1e-4]:[])].filter(x=>x>ahora+1e-6);
      for(const x of cand)if(m===null||x<m)m=x;
    }
  }
  return m;
});
