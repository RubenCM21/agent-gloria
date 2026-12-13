// Vista del almacén (A4): lo que la pantalla necesita para mostrar el WMS sin saturarse.
// Inventario por producto con tres cifras (disponible, cuarentena, inspección), cada lote con su avance y sus alertas, ocupación por zona,
// trabajo en curso y recursos. El detalle (reservado, bloqueado, historial, ruta de cada tarea) va en las fichas, no en la tabla principal.
import {producto,suma} from './base.js';
import {absDe,fechaDeAbs,hhmm,horaAbs,relojVista,duracionTexto} from './reloj.js';
import {vistaWES,wes,ALMACENES_ACTIVOS} from './wes.js';
import {vistaCalidad} from './calidad.js';
import {vistaWMS,zonaDe} from './wms.js';
import {vistaIncidentes,menuIncidentes} from './incidentes_wms.js';
import {PUESTOS_PACKING} from './tareas.js';

// Puestos de trabajo sin montacargas (packing, verificación, muelle, carga al camión) de las entregas en preparación: el gemelo 3D lleva a los
// operarios libres de su turno a esa zona durante el tiempo de la tarea. El picking y los traslados ya los mueve el WES con su ruta.
const PERSONAS={PACKING:PUESTOS_PACKING,VERIFICACION:1,MUELLE:1,CARGA:2};
function estaciones(s,abs){
  const L=[];
  for(const c of s.casos)for(const e of c.entregas||[]){
    if(!e.piso)continue;
    const frio=(e.preparacion?.lineas||[]).length&&(e.preparacion.lineas).every(l=>producto(s,l.producto).frio);
    for(const t of e.piso.tareas){
      if(!PERSONAS[t.tipo]||t.finAbs<abs-60||t.iniAbs>abs+1440)continue;
      L.push({id:t.id,tipo:t.tipo,nombre:t.nombre,ini:t.iniAbs,fin:t.finAbs,personas:PERSONAS[t.tipo],cajas:t.cajas||null,
        ref:`${c.pedido?.id||c.id} · entrega ${e.n}`,almacen:frio?'ALM-FRIO':'ALM-HUA'});
    }
  }
  return L.sort((a,b)=>a.ini-b.ini).slice(0,80);
}

const r1=n=>Math.round(n*10)/10,r3=n=>Math.round(n*1000)/1000;
// Sensor simulado de la cámara fría: oscila dentro de 2–5 °C y, si hay una falla de frío en curso, sube hacia su pico y vuelve cuando se repara.
const TEMP_BASE=t=>3.5+0.8*Math.sin(t*0.11)+0.35*Math.sin(t*0.37);
function temperatura(E,t){
  const f=(E.termico||[]).find(x=>x.tipo==='FALLA'&&x.almacen==='ALM-FRIO'&&t>=x.desde&&t<x.hasta+25);
  if(!f)return TEMP_BASE(t);
  const sube=Math.min(1,(t-f.desde)/Math.max(10,(f.hasta-f.desde)*0.5)),baja=t>f.hasta?Math.max(0,1-(t-f.hasta)/25):1;
  return TEMP_BASE(t)+((f.pico??9)-TEMP_BASE(t))*sube*baja;
}
const ZONA_NOMBRE={RACK:'Rack',REC:'Recepción',INSP:'Cuarentena e inspección',RET:'Bloqueados',RECH:'Rechazados',DSP:'Despacho',PICKING:'Picking',PACKING:'Packing'};

// Lugar físico de un lote según su ciclo de calidad. «Disponible» = liberado y no reservado.
function categoria(l){
  if(l.fase==='RECEPCION')return 'RECEPCION';
  if(l.estado==='EN_INSPECCION')return l.fase==='INSPECCION'?'INSPECCION':'CUARENTENA';
  if(l.estado==='LIBERADO')return 'DISPONIBLE';
  return 'BLOQUEADO';
}

export function vistaA4(s){
  const abs=absDe(s),W=vistaWMS(s),Q=vistaCalidad(s),E=vistaWES(s);
  const activos=new Set(ALMACENES_ACTIVOS);
  const reservado=id=>suma(s.reservas.filter(r=>r.estado==='ACTIVA'&&r.lote===id),r=>r.cajas);
  const calidad=Object.fromEntries(Q.lotes.map(l=>[l.id,l]));
  const lotes=s.lotes.filter(l=>l.cajas>0&&activos.has(l.almacen)).map(l=>{
    const p=producto(s,l.producto),c=calidad[l.id],cat=categoria(l),res=reservado(l.id),paletas=W.palets.filter(x=>x.lote===l.id);
    return {id:l.id,producto:l.producto,nombre:p.corto,almacen:l.almacen,cajas:l.cajas,kg:r1(l.cajas*p.kg),m3:r3(l.cajas*p.m3),categoria:cat,estado:l.estado,fase:l.fase||null,
      ruta:c?.ruta||null,progreso:c?.progreso??(cat==='DISPONIBLE'?1:null),desde:c?.desde??null,hasta:c?.hasta??null,previsto:c?.previsto||null,causas:c?.causas||[],
      reservado:res,disponible:cat==='DISPONIBLE'?l.cajas-res:0,vence:l.vence,paletas:paletas.length,zona:paletas[0]?.zona||null,ubicacion:l.ubicacion||null,maquinas:l.maquinas||[],
      producido:l.producido||null,origen:l.origen||null};
  });
  // Inventario por producto: solo disponible, cuarentena e inspección (con su peso y volumen). Bloqueados y reservados quedan en las fichas.
  const inventario=s.productos.map(pr=>{
    const p=producto(s,pr.id),mios=lotes.filter(l=>l.producto===pr.id);
    const suma_=(cat,f)=>suma(mios.filter(l=>l.categoria===cat),f);
    const d=suma_('DISPONIBLE',l=>l.disponible),cu=suma_('CUARENTENA',l=>l.cajas),ins=suma_('INSPECCION',l=>l.cajas);
    const ref=l=>l.cajas?l.kg/l.cajas:p.kg;
    return {producto:pr.id,nombre:p.corto,frio:!!p.frio,kgCaja:p.kg,m3Caja:p.m3,disponible:d,cuarentena:cu,inspeccion:ins,
      kg:{disponible:r1(d*p.kg),cuarentena:r1(cu*p.kg),inspeccion:r1(ins*p.kg)},m3:{disponible:r3(d*p.m3),cuarentena:r3(cu*p.m3),inspeccion:r3(ins*p.m3)},
      bloqueado:suma_('BLOQUEADO',l=>l.cajas),recepcion:suma_('RECEPCION',l=>l.cajas),reservado:suma(mios,l=>l.reservado),lotes:mios.length,_:ref};
  }).map(({_,...x})=>x);
  const total={disponible:suma(inventario,x=>x.disponible),cuarentena:suma(inventario,x=>x.cuarentena),inspeccion:suma(inventario,x=>x.inspeccion),bloqueado:suma(inventario,x=>x.bloqueado),
    kg:r1(suma(lotes,l=>l.kg)),m3:r3(suma(lotes,l=>l.m3))};
  // Ocupación por zona de cada almacén activo.
  const zonas=W.almacenes.map(a=>{
    const mios=W.palets.filter(p=>p.almacen===a.id);
    const ocup=z=>mios.filter(p=>p.zona===z).length;
    const lista=[{id:'RACK',nombre:ZONA_NOMBRE.RACK,usadas:ocup('RACK'),capacidad:a.posiciones},
      ...[['REC','RECEPCION'],['INSP','INSP'],['RET','RET'],['RECH','RECH'],['DSP','DESPACHO'],['PICKING','PICKING'],['PACKING','PACKING']].filter(([,k])=>a.zonasCap[k]!==undefined)
        .map(([z,k])=>({id:z,nombre:ZONA_NOMBRE[z],usadas:ocup(z),capacidad:a.zonasCap[k]}))];
    return {almacen:a.id,nombre:a.nombre,zonas:lista.map(z=>({...z,pct:z.capacidad?Math.round(z.usadas/z.capacidad*100):0}))};
  });
  const alertas=E.alertas.filter(a=>!a.cerrada).sort((a,b)=>(a.nivel==='alta'?0:1)-(b.nivel==='alta'?0:1)||b.desde-a.desde).map(a=>({...a,hora:horaAbs(s,a.desde)}));
  const actuales=E.tareas.filter(t=>t.estado==='EN_EJECUCION').length,programadas=E.tareas.filter(t=>t.estado==='PROGRAMADA').length;
  const Ew=wes(s),serie=Array.from({length:13},(_,i)=>{const t=abs-120+i*10;return {t,hora:horaAbs(s,t),c:r1(temperatura(Ew,t))};});
  const tmp=serie.at(-1).c,frio={temp:tmp,rango:[2,5],fuera:tmp>5||tmp<2,serie};
  return {reloj:{...relojVista(s),abs,texto:`${hhmm(s.min)}`},frio,incidentes:vistaIncidentes(s),menu:menuIncidentes(s),
    inventario,total,lotes,zonas,alertas,estaciones:estaciones(s,abs),calidad:{maquinas:Q.maquinas,registro:Q.registro.slice(0,12),config:Q.config},
    wes:{recursos:E.recursos,tareas:E.tareas,activas:E.activas,enEjecucion:actuales,programadas},
    kpi:{palets:W.palets.length,ocupacion:W.almacenes.map(a=>({id:a.id,pct:a.ocupacion}))}};
}
