// Incidentes del almacén (botón Simular). Cada incidente toca el estado real (recursos, posiciones, paletas, lotes) y se resuelve solo en
// diez pasos sobre el reloj global: detectar, contener, medir el impacto, buscar alternativas, decidir, replanificar, corregir, verificar,
// reanudar y cerrar. Nada está escrito de antemano: las alternativas, la decisión y los tiempos salen del estado en ese momento y del azar
// con semilla, y cada paso deja su resultado en el registro. Los costos extraordinarios van a Finanzas una sola vez, al cerrar.
import {registrar,siguienteId,suma,producto,cambiarEstadoLote,dinero} from './base.js';
import {absDe,hhmm,horaAbs,duracionTexto,MIN_DIA} from './reloj.js';
import {wes,agendar,alLlegar,alertar,cerrarAlerta,replanificar,recalcularLibres,programarMovimiento,lugarRack,capa,ALMACENES_ACTIVOS} from './wes.js';
import {elegir} from './azar.js';
import {contratar} from './terceros.js';
import {revisarCompromisos} from './cambios.js';
import {bloqueoDirecto,lotesElegiblesParaBloqueo} from './calidad.js';
import {registrarParada} from './planta.js';
import {lugaresZona} from '../../public/sie/geometria.js';

export const PASOS=['Detección','Contención','Impacto','Alternativas','Decisión','Replanificación','Corrección','Verificación','Reanudación','Cierre'];
const ACTOR='Agente de Almacén';
const FINAL=new Set(['COMPLETADA','CANCELADA','INTERRUMPIDA']);

// ---------- Azar con semilla (cada sorteo avanza la misma secuencia que usa Calidad) ----------
const u=s=>elegir(s,{a:1}).u;
const entre=(s,a,b)=>a+Math.floor(u(s)*(b-a+1));
const uno=(s,l)=>l[Math.floor(u(s)*l.length)%l.length];
const r1=n=>Math.round(n*10)/10;

// ---------- Consultas del estado ----------
const recs=(s,tipo,almacen)=>wes(s).recursos.filter(r=>r.tipo===tipo&&(!almacen||r.almacen===almacen));
const operativos=(s,tipo,almacen)=>recs(s,tipo,almacen).filter(r=>r.estado==='ACTIVO');
const tareasDe=(s,id)=>wes(s).tareas.filter(t=>!FINAL.has(t.estado)&&(t.operario===id||t.equipo===id));
const lotesActivos=s=>s.lotes.filter(l=>l.cajas>0&&ALMACENES_ACTIVOS.includes(l.almacen));
const pisoActivo=s=>s.casos.flatMap(c=>(c.entregas||[]).filter(e=>e.piso&&!e.piso.cerrado&&['PREPARADA','GUIA','PENDIENTE'].includes(e.estado)).map(e=>({c,e})));
const turnoActual=(s)=>{const m=((absDe(s)%MIN_DIA)+MIN_DIA)%MIN_DIA;return m>=360&&m<840?0:m>=840&&m<1320?1:null;};
const costoCaja=(s,id)=>producto(s,id).costo;
const costo=(s,inc,{tarifa,cantidad=1,motivo})=>{inc.costos.push({tarifa,cantidad,motivo});};
const merma=(s,l,cajas,motivo)=>{
  const c=dinero(cajas*costoCaja(s,l.producto));
  (s.mermas||(s.mermas=[])).push({id:siguienteId(s,'MER'),fecha:s.hoy,lote:l.id,cajas,costo:c,motivo});
  return c;
};

// Invariantes que se comprueban al verificar: paletas = lote, una posición una paleta, nada asignado a una posición bloqueada.
function invariantes(s){
  const w=s.wms,E=wes(s),fallas=[];
  for(const l of lotesActivos(s))if(suma(w.palets.filter(p=>p.lote===l.id),p=>p.cajas)!==l.cajas)fallas.push(`las paletas de ${l.id} no suman sus cajas`);
  const usadas=w.palets.map(p=>`${p.almacen}|${p.ubicacion}`);
  if(new Set(usadas).size!==usadas.length)fallas.push('hay dos paletas en la misma posición');
  if(w.palets.some(p=>p.destino&&E.bloqueadas.includes(p.destino)))fallas.push('una paleta va hacia una posición bloqueada');
  return fallas;
}

// ---------- Catálogo ----------
// Cada tipo declara cuándo es posible (`falta`) y cómo se abre (`abrir`: elige el objetivo y fija los tiempos); los pasos usan los ganchos que definen.
// Ganchos opcionales: contener, alternativas(→[{id,texto,puntaje}]), aplicar(alt), corregir, reanudar. El resto de los pasos es común.
const T={};
const def=(id,nombre,gravedad,d)=>{T[id]={id,nombre,gravedad,...d};};

def('MC_FALLA','Falla de un montacargas','media',{
  falta:s=>operativos(s,'MONTACARGAS','ALM-HUA').length?null:'No hay un montacargas operativo en Huachipa',
  abrir:s=>{
    const lista=operativos(s,'MONTACARGAS','ALM-HUA');
    const r=[...lista].sort((a,b)=>tareasDe(s,b.id).length-tareasDe(s,a.id).length)[0];
    return {recurso:r.id,dur:uno(s,[60,90,120,180]),titulo:`${r.nombre} se avería`};
  },
  contener:(s,inc)=>{const r=wes(s).recursos.find(x=>x.id===inc.datos.recurso);r.estado='AVERIADO';return `${r.nombre} fuera de servicio; ${tareasDe(s,r.id).length} tarea(s) dependían de él.`;},
  alternativas:(s,inc)=>{
    const r=wes(s).recursos.find(x=>x.id===inc.datos.recurso),ahora=absDe(s);
    const otras=operativos(s,'MONTACARGAS',r.almacen).map(x=>({id:x.id,texto:`Usar ${x.nombre} (libre en ${duracionTexto(Math.max(0,x.libre-ahora))}, batería ${Math.round(x.bateria)} %)`,puntaje:r1(100-Math.max(0,x.libre-ahora)/2-(100-x.bateria)*0.3)}));
    otras.push({id:'ALQUILER',texto:`Alquilar un montacargas con operador (S/ 420 por día) mientras dure la reparación de ${duracionTexto(inc.datos.dur)}`,puntaje:r1(55-inc.datos.dur/20)});
    return otras;
  },
  aplicar:(s,inc,alt)=>{
    if(alt.id==='ALQUILER'){
      const E=wes(s),orig=E.recursos.find(x=>x.id===inc.datos.recurso),id=`MC-ALQ-${E.recursos.filter(x=>x.alquilado).length+1}`;
      E.recursos.push({...structuredClone(orig),id,nombre:`Montacargas alquilado ${id.slice(-1)}`,estado:'ACTIVO',alquilado:true,libre:absDe(s),noDisponible:[],bateria:100});
      inc.datos.alquilado=id;costo(s,inc,{tarifa:'ALQ_EQUIPO',cantidad:1,motivo:`Reemplazo de ${orig.nombre} por avería`});
    }
  },
  replanificar:(s,inc)=>replanificar(s,inc.datos.recurso,{desde:absDe(s),hasta:absDe(s)+inc.datos.dur}),
  corregir:(s,inc)=>{costo(s,inc,{tarifa:'MANT_EQUIPO',motivo:`Reparación de ${inc.datos.recurso}`});return `Mantenimiento diagnostica y repara en ${duracionTexto(inc.datos.dur)}.`;},
  reanudar:(s,inc)=>{
    const E=wes(s),r=E.recursos.find(x=>x.id===inc.datos.recurso);r.estado='ACTIVO';r.bateria=Math.min(r.bateria,100);
    if(inc.datos.alquilado){const a=E.recursos.find(x=>x.id===inc.datos.alquilado);if(a&&!tareasDe(s,a.id).length)E.recursos=E.recursos.filter(x=>x!==a);}
    return `${r.nombre} vuelve al servicio${inc.datos.alquilado?' y se devuelve el alquilado':''}.`;
  },
  duracionCorreccion:inc=>inc.datos.dur
});

def('OPE_AUSENTE','Operario no disponible','baja',{
  falta:s=>operativos(s,'OPERARIO').filter(r=>turnoActual(s)!==null&&r.turno[0]===[360,840][turnoActual(s)]).length?null:'No hay operarios en turno',
  abrir:s=>{
    const t=turnoActual(s),lista=operativos(s,'OPERARIO').filter(r=>r.turno[0]===[360,840][t]);
    const r=[...lista].sort((a,b)=>tareasDe(s,b.id).length-tareasDe(s,a.id).length)[0];
    return {recurso:r.id,dur:Math.max(30,Math.round([840,1320][t]-(absDe(s)%MIN_DIA))),titulo:`${r.nombre} no puede continuar su turno`};
  },
  contener:(s,inc)=>{const r=wes(s).recursos.find(x=>x.id===inc.datos.recurso);r.estado='AUSENTE';return `${r.nombre} sale de la planificación hasta el fin de su turno.`;},
  alternativas:(s,inc)=>{
    const ahora=absDe(s),t=turnoActual(s),otros=operativos(s,'OPERARIO').filter(r=>r.id!==inc.datos.recurso&&r.turno[0]===[360,840][t]);
    const l=otros.map(x=>({id:x.id,texto:`Repartir su trabajo con ${x.nombre} (libre en ${duracionTexto(Math.max(0,x.libre-ahora))})`,puntaje:r1(100-Math.max(0,x.libre-ahora)/1.5)}));
    l.push({id:'TEMPORAL',texto:'Contratar un operario temporal para el turno (S/ 120)',puntaje:r1(45)});
    return l;
  },
  aplicar:(s,inc,alt)=>{
    if(alt.id==='TEMPORAL'){
      const E=wes(s),orig=E.recursos.find(x=>x.id===inc.datos.recurso),id=`OPE-T${E.recursos.filter(x=>x.temporal).length+1}`;
      E.recursos.push({...structuredClone(orig),id,nombre:`Operario temporal ${id.slice(-1)}`,estado:'ACTIVO',temporal:true,libre:absDe(s),noDisponible:[]});
      inc.datos.temporal=id;costo(s,inc,{tarifa:'OPERARIO_TEMP',cantidad:1,motivo:`Reemplazo de ${orig.nombre}`});
    }
  },
  replanificar:(s,inc)=>replanificar(s,inc.datos.recurso,{desde:absDe(s),hasta:absDe(s)+inc.datos.dur}),
  corregir:()=>'Se reparte el trabajo; no hay reparación física que hacer.',
  reanudar:(s,inc)=>{const r=wes(s).recursos.find(x=>x.id===inc.datos.recurso);r.estado='ACTIVO';return `${r.nombre} queda disponible para su próximo turno.`;},
  duracionCorreccion:()=>20
});

def('BATERIA','Batería insuficiente','baja',{
  falta:s=>operativos(s,'MONTACARGAS').length?null:'No hay montacargas operativos',
  abrir:s=>{const r=uno(s,operativos(s,'MONTACARGAS'));return {recurso:r.id,dur:45,titulo:`${r.nombre} con batería baja`};},
  contener:(s,inc)=>{const r=wes(s).recursos.find(x=>x.id===inc.datos.recurso);inc.datos.antes=Math.round(r.bateria);r.bateria=8;r.estado='EN_CARGA';return `${r.nombre} baja a 8 % y se detiene para recargar.`;},
  alternativas:(s,inc)=>{
    const ahora=absDe(s),r=wes(s).recursos.find(x=>x.id===inc.datos.recurso);
    const l=operativos(s,'MONTACARGAS',r.almacen).map(x=>({id:x.id,texto:`Pasar sus tareas a ${x.nombre} (libre en ${duracionTexto(Math.max(0,x.libre-ahora))})`,puntaje:r1(100-Math.max(0,x.libre-ahora)/2)}));
    l.push({id:'ESPERAR',texto:`Esperar la recarga de ${inc.datos.dur} min en el mismo equipo`,puntaje:r1(70-inc.datos.dur/3)});
    return l;
  },
  replanificar:(s,inc)=>{
    const r=wes(s).recursos.find(x=>x.id===inc.datos.recurso);
    if(inc.decision?.id==='ESPERAR')r.estado='ACTIVO';             // espera la recarga: su trabajo se reprograma para después de la ventana
    return replanificar(s,inc.datos.recurso,{desde:absDe(s),hasta:absDe(s)+inc.datos.dur});
  },
  corregir:()=>'Recarga completa del equipo.',
  reanudar:(s,inc)=>{const r=wes(s).recursos.find(x=>x.id===inc.datos.recurso);r.estado='ACTIVO';r.bateria=100;return `${r.nombre} vuelve con 100 % de batería.`;},
  duracionCorreccion:inc=>inc.datos.dur
});

// Candidatos de rack ordenados por el mismo criterio de rotación que usa el putaway.
function candidatosRack(s,almacen,prod,n=3){
  const E=wes(s),salida=[];
  for(let i=0;i<n;i++){const x=lugarRack(s,almacen,prod);if(!x)break;salida.push(x);E.bloqueadas.push(x);}
  for(const x of salida){const k=E.bloqueadas.lastIndexOf(x);E.bloqueadas.splice(k,1);}
  return salida;
}
const enRack=p=>/^[HF]-[A-D]\d{2}-\d$/.test(p.ubicacion);

def('RACK_DANADO','Rack dañado','alta',{
  falta:s=>s.wms.palets.some(p=>enRack(p)&&!p.tarea)?null:'No hay paletas en el rack',
  abrir:s=>{
    const cand=s.wms.palets.filter(p=>enRack(p)&&!p.tarea),p=uno(s,cand);
    return {paleta:p.id,pos:p.ubicacion,almacen:p.almacen,lote:p.lote,dur:uno(s,[120,180,240]),titulo:`Rack dañado en ${p.ubicacion}`};
  },
  contener:(s,inc)=>{wes(s).bloqueadas.push(inc.datos.pos);return `La posición ${inc.datos.pos} se bloquea y se acordona; nada nuevo se asigna allí.`;},
  alternativas:(s,inc)=>{
    const p=s.wms.palets.find(x=>x.id===inc.datos.paleta);
    return candidatosRack(s,inc.datos.almacen,p.producto,3).map((x,i)=>({id:x,texto:`Mover la paleta a ${x} (compatible, rotación y cercanía al despacho)`,puntaje:r1(90-i*12)}));
  },
  aplicar:(s,inc,alt)=>{inc.datos.destino=alt.id;},
  replanificar:(s,inc)=>{
    const p=s.wms.palets.find(x=>x.id===inc.datos.paleta);
    const t=programarMovimiento(s,p,{hacia:inc.datos.destino,tipo:'REUBICAR',ref:inc.id,motivo:`Rack dañado en ${inc.datos.pos}: se reubica la paleta`});
    inc.datos.tarea=t?.id||null;return {nuevas:t?[t.id]:[],afectadas:[]};
  },
  corregir:(s,inc)=>{costo(s,inc,{tarifa:'REPARACION_RACK',motivo:`Reparación del rack ${inc.datos.pos}`});return `Inspección y reparación del rack en ${duracionTexto(inc.datos.dur)}.`;},
  reanudar:(s,inc)=>{const E=wes(s),k=E.bloqueadas.indexOf(inc.datos.pos);if(k>=0)E.bloqueadas.splice(k,1);return `La posición ${inc.datos.pos} se libera tras la inspección.`;},
  duracionCorreccion:inc=>inc.datos.dur
});

def('POS_BLOQUEADA','Posición bloqueada','media',{
  falta:s=>ALMACENES_ACTIVOS.some(a=>lugarRack(s,a,a==='ALM-FRIO'?'PRD-003':'PRD-001'))?null:'No hay posiciones libres',
  abrir:s=>{
    // Si hay una paleta en camino, se bloquea justo su destino: así el incidente tiene efecto real sobre una reserva.
    const enCamino=s.wms.palets.filter(p=>p.destino&&enRack(p)&&p.tarea);
    if(enCamino.length){const p=uno(s,enCamino);return {pos:p.destino,almacen:p.almacen,paleta:p.id,dur:45,titulo:`Posición ${p.destino} obstruida (era el destino de ${p.id})`};}
    const a=uno(s,ALMACENES_ACTIVOS),pos=lugarRack(s,a,a==='ALM-FRIO'?'PRD-003':'PRD-001');
    return {pos,almacen:a,paleta:null,dur:45,titulo:`Posición ${pos} obstruida`};
  },
  contener:(s,inc)=>{wes(s).bloqueadas.push(inc.datos.pos);return `${inc.datos.pos} queda bloqueada para asignaciones.`;},
  alternativas:(s,inc)=>{
    const p=inc.datos.paleta&&s.wms.palets.find(x=>x.id===inc.datos.paleta);
    if(!p)return [{id:'ESPERAR',texto:'Mantener la posición bloqueada hasta despejarla (nadie la tenía asignada)',puntaje:80}];
    return [...candidatosRack(s,inc.datos.almacen,p.producto,3).map((x,i)=>({id:x,texto:`Reasignar el destino a ${x}`,puntaje:r1(90-i*12)})),{id:'ESPERAR',texto:'Esperar a que se despeje (45 min)',puntaje:30}];
  },
  aplicar:(s,inc,alt)=>{inc.datos.destino=alt.id==='ESPERAR'?null:alt.id;},
  replanificar:(s,inc)=>{
    const p=inc.datos.paleta&&s.wms.palets.find(x=>x.id===inc.datos.paleta);
    if(!p||!inc.datos.destino)return {nuevas:[],afectadas:[]};
    const E=wes(s),vieja=E.tareas.find(t=>t.id===p.tarea);
    if(vieja&&!FINAL.has(vieja.estado)){vieja.estado='CANCELADA';p.tarea=null;p.destino=null;recalcularLibres(s);}
    const t=programarMovimiento(s,p,{hacia:inc.datos.destino,tipo:vieja?.tipo||'UBICACION',ref:vieja?.ref||inc.id,motivo:`${vieja?.motivo||'Ubicación'} (destino cambiado por posición obstruida)`});
    return {nuevas:t?[t.id]:[],afectadas:vieja?[{tarea:vieja.id}]:[]};
  },
  corregir:()=>'Se retira el obstáculo y se revisa la posición.',
  reanudar:(s,inc)=>{const E=wes(s),k=E.bloqueadas.indexOf(inc.datos.pos);if(k>=0)E.bloqueadas.splice(k,1);return `${inc.datos.pos} vuelve a estar disponible.`;},
  duracionCorreccion:inc=>inc.datos.dur
});

def('ZONA_SATURADA','Zona de cuarentena saturada','media',{
  falta:()=>null,
  abrir:()=>({almacen:'ALM-HUA',zona:'Q-INSP',dur:120,bloqueadas:[],titulo:'La zona de cuarentena se llena'}),
  contener:(s,inc)=>{
    const E=wes(s),usadas=new Set(s.wms.palets.filter(p=>p.almacen===inc.datos.almacen).flatMap(p=>[p.ubicacion,p.destino].filter(Boolean)));
    const libres=[];for(let i=1;i<=capaZona(inc.datos.almacen);i++){const x=`Q-INSP-${String(i).padStart(2,'0')}`;if(!usadas.has(x)&&!E.bloqueadas.includes(x))libres.push(x);}
    const n=Math.ceil(libres.length*0.8);inc.datos.bloqueadas=libres.slice(0,n);E.bloqueadas.push(...inc.datos.bloqueadas);
    return `${n} de ${libres.length} posiciones libres de cuarentena quedan ocupadas por producto en espera.`;
  },
  alternativas:(s,inc)=>{
    const E=wes(s),enRec=s.wms.palets.filter(p=>p.ubicacion.startsWith('REC-')).length,libresRec=capaZonaRec(inc.datos.almacen)-enRec;
    return [{id:'RETENER',texto:`Dejar lo que llegue en recepción hasta que haya lugar (${Math.max(0,libresRec)} espacios libres)`,puntaje:libresRec>8?80:35},
      {id:'AVISAR',texto:'Avisar a Producción que retenga lo que termine hasta que se despeje',puntaje:libresRec>8?40:75}];
  },
  aplicar:(s,inc,alt)=>{inc.datos.politica=alt.id;if(alt.id==='AVISAR')registrar(s,{agente:'A4',para:'A2',nivel:'alerta',actor:ACTOR,titulo:'Cuarentena saturada: retener lo que termine',detalle:'Producción mantiene el avance de sus órdenes; el WMS recibe cuando haya lugar.',regla:'ALM-09 Nunca hay posiciones ilimitadas: si no hay lugar, el producto espera.'});},
  replanificar:()=>({nuevas:[],afectadas:[]}),
  corregir:()=>'Se espera a que Calidad libere o bloquee lotes y se vacíen posiciones.',
  reanudar:(s,inc)=>{const E=wes(s);for(const x of inc.datos.bloqueadas){const k=E.bloqueadas.indexOf(x);if(k>=0)E.bloqueadas.splice(k,1);}return `${inc.datos.bloqueadas.length} posiciones de cuarentena vuelven a estar disponibles.`;},
  duracionCorreccion:inc=>inc.datos.dur
});
const capaZona=a=>lugaresZona(capa(a).d,'INSP');
const capaZonaRec=a=>lugaresZona(capa(a).d,'RECEPCION');

def('DIF_INVENTARIO','Diferencia de inventario','media',{
  falta:s=>lotesActivos(s).some(l=>l.estado==='LIBERADO'&&l.cajas>6)?null:'No hay lotes liberados para contar',
  abrir:s=>{const l=uno(s,lotesActivos(s).filter(x=>x.estado==='LIBERADO'&&x.cajas>6)),dif=uno(s,[-1,-2,-3,-5,-8,1,2]);return {lote:l.id,dif,titulo:`Conteo del lote ${l.id}: ${dif<0?'faltan':'sobran'} ${Math.abs(dif)} caja(s)`};},
  contener:(s,inc)=>`El lote ${inc.datos.lote} se marca en conteo: no se toma stock de él hasta confirmar.`,
  alternativas:(s,inc)=>{
    const l=s.lotes.find(x=>x.id===inc.datos.lote),res=suma(s.reservas.filter(r=>r.estado==='ACTIVA'&&r.lote===l.id),r=>r.cajas);
    return [{id:'AHORA',texto:`Recontar ahora con otro operario (el lote tiene ${res} cajas reservadas)`,puntaje:res>0?85:70},{id:'CIERRE',texto:'Dejar el lote congelado y recontar al cierre del turno (no se puede tomar stock mientras tanto)',puntaje:res>0?20:40}];
  },
  replanificar:()=>({nuevas:[],afectadas:[]}),
  corregir:(s,inc)=>{
    const l=s.lotes.find(x=>x.id===inc.datos.lote),antes=l.cajas,nuevo=Math.max(0,antes+inc.datos.dif);
    l.cajas=nuevo;inc.datos.antes=antes;inc.datos.despues=nuevo;
    if(inc.datos.dif<0)inc.datos.merma=merma(s,l,-inc.datos.dif,`Diferencia de inventario en ${l.id}`);
    s.wms.causas[l.id]={tipo:'AJUSTE',motivo:`Diferencia de ${Math.abs(inc.datos.dif)} caja(s) confirmada por reconteo de ${l.id}`};
    return `El reconteo confirma ${nuevo} cajas (sistema decía ${antes}); el WMS ajusta y deja el movimiento.`;
  },
  reanudar:(s,inc)=>{revisarCompromisos(s,`Diferencia de inventario en ${inc.datos.lote}`);return 'Planeamiento reevalúa las coberturas con el stock confirmado.';},
  duracionCorreccion:()=>25
});

def('PROD_DANADO','Producto dañado','media',{
  falta:s=>lotesActivos(s).some(l=>l.estado==='LIBERADO'&&l.cajas>=40)?null:'No hay lotes liberados con producto suficiente',
  abrir:s=>{const l=uno(s,lotesActivos(s).filter(x=>x.estado==='LIBERADO'&&x.cajas>=40)),n=Math.max(2,Math.round(l.cajas*uno(s,[0.01,0.02,0.03,0.05])));return {lote:l.id,cajas:n,titulo:`${n} cajas dañadas en el lote ${l.id}`};},
  contener:(s,inc)=>`Las ${inc.datos.cajas} cajas dañadas se apartan; el resto del lote sigue disponible.`,
  alternativas:(s,inc)=>[{id:'MERMA',texto:`Dar de baja las ${inc.datos.cajas} cajas como merma`,puntaje:80},{id:'REPROCESO',texto:'Reprocesar en planta (no aplica a lácteos envasados: riesgo sanitario)',puntaje:5}],
  replanificar:()=>({nuevas:[],afectadas:[]}),
  corregir:(s,inc)=>{
    const l=s.lotes.find(x=>x.id===inc.datos.lote),antes=l.cajas;l.cajas=Math.max(0,l.cajas-inc.datos.cajas);
    inc.datos.merma=merma(s,l,inc.datos.cajas,`Producto dañado en ${l.id}`);
    s.wms.causas[l.id]={tipo:'AJUSTE',motivo:`Producto dañado: ${inc.datos.cajas} caja(s) dadas de baja`};
    return `Se dan de baja ${inc.datos.cajas} cajas (${antes} → ${l.cajas}); la merma se valoriza a costo estándar.`;
  },
  reanudar:(s,inc)=>{revisarCompromisos(s,`Producto dañado en ${inc.datos.lote}`);return 'Planeamiento reevalúa lo comprometido con ese lote.';},
  duracionCorreccion:()=>20
});

def('ERROR_PICKING','Error de picking','media',{
  falta:s=>pisoActivo(s).length?null:'No hay una preparación de pedido en curso',
  abrir:s=>{const x=uno(s,pisoActivo(s));return {caso:x.c.id,n:x.e.n,dur:15,titulo:`Error de picking en la entrega ${x.e.n} de ${x.c.id}`};},
  contener:(s,inc)=>`Se detiene la verificación de la entrega ${inc.datos.n} hasta corregir.`,
  alternativas:(s,inc)=>[{id:'REPONER',texto:'Devolver la paleta equivocada al rack y volver a tomar la correcta (FEFO)',puntaje:85},{id:'ACEPTAR',texto:'Aceptar el lote tomado (viola FEFO y la reserva)',puntaje:5}],
  replanificar:(s,inc)=>{demorarPiso(s,inc.datos.caso,inc.datos.n,inc.datos.dur+10);return {nuevas:[],afectadas:[]};},
  corregir:()=>'El operario devuelve lo equivocado y toma lo reservado; se vuelve a escanear.',
  reanudar:()=>'La verificación continúa con el lote correcto.',
  duracionCorreccion:inc=>inc.datos.dur
});

def('FRIO_FALLA','Falla de refrigeración','alta',{
  falta:s=>lotesActivos(s).some(l=>l.almacen==='ALM-FRIO')?null:'No hay producto en la cámara fría',
  abrir:s=>({almacen:'ALM-FRIO',dur:uno(s,[45,75,120,180]),pico:0,titulo:'La cámara fría pierde temperatura'}),
  contener:(s,inc)=>{
    const E=wes(s);E.termico.push({almacen:inc.datos.almacen,desde:absDe(s),hasta:absDe(s)+inc.datos.dur,tipo:'FALLA',pico:inc.datos.pico});
    return `El sensor sube de 3,5 °C a más de 5 °C; límite del producto fresco 2–5 °C.`;
  },
  alternativas:(s,inc)=>[{id:'EXTENDER',texto:'Cerrar la cámara y esperar al técnico de refrigeración (sin mover paletas)',puntaje:75},{id:'MOVER',texto:'Pasar las paletas a otra cámara (no hay otra cámara fría en Huachipa)',puntaje:0}],
  replanificar:()=>({nuevas:[],afectadas:[]}),
  corregir:(s,inc)=>{
    costo(s,inc,{tarifa:'SERVICIO_FRIO',motivo:'Reparación del equipo de refrigeración'});
    const horas=inc.datos.dur/60,max=r1(3.5+horas*2.2);inc.datos.pico=max;
    return `Refrigeración repuesta tras ${duracionTexto(inc.datos.dur)}; la temperatura llegó a ${max} °C.`;
  },
  verificar:(s,inc)=>{
    // Lo que estuvo más de 90 min fuera de 2–5 °C no se puede asegurar: los lotes liberados de la cámara pasan a bloqueo para revisión.
    if(inc.datos.dur<=90)return {texto:`Se mantuvo dentro del límite tolerable (${inc.datos.dur} min); no se bloquea producto.`,fallas:[]};
    const afectados=lotesActivos(s).filter(l=>l.almacen==='ALM-FRIO'&&l.estado==='LIBERADO');
    for(const l of afectados){cambiarEstadoLote(s,l,'RETENIDO',`Ruptura de cadena de frío: ${inc.datos.pico} °C durante ${inc.datos.dur} min`);alertar(s,{clave:`bloqueo:${l.id}`,nivel:'alta',lote:l.id,titulo:`Lote ${l.id} bloqueado por temperatura`,detalle:`${inc.datos.pico} °C durante ${inc.datos.dur} min.`});}
    inc.datos.bloqueados=afectados.map(l=>l.id);if(afectados.length)revisarCompromisos(s,'Ruptura de cadena de frío');
    return {texto:afectados.length?`Excedió el límite ${inc.datos.dur} min: se bloquean ${afectados.map(l=>l.id).join(', ')}.`:'Excedió el límite pero no había producto liberado en la cámara.',fallas:[]};
  },
  reanudar:(s,inc)=>{const E=wes(s);E.termico=E.termico.filter(x=>x.tipo!=='FALLA'||x.desde!==inc.desde);return 'La cámara vuelve a 2–5 °C.';},
  duracionCorreccion:inc=>inc.datos.dur
});

// Estira lo que falta de la preparación de una entrega (picking, packing, verificación, muelle, carga) por `min` minutos.
function demorarPiso(s,casoId,n,min){
  const c=s.casos.find(x=>x.id===casoId),e=c?.entregas.find(x=>x.n===n);
  if(!e?.piso)return false;
  let desdeAqui=false;
  for(const t of e.piso.tareas){
    if(t.hecha)continue;
    if(!desdeAqui&&t.finAbs>absDe(s)){desdeAqui=true;t.fin+=min;t.finAbs+=min;t.min+=min;continue;}
    if(desdeAqui){t.ini+=min;t.fin+=min;t.iniAbs+=min;t.finAbs+=min;}
  }
  e.piso.duracion+=min;
  return true;
}

def('MUELLE_NO_DISP','Muelle de despacho no disponible','media',{
  falta:s=>pisoActivo(s).length?null:'No hay un despacho en preparación',
  abrir:s=>{const x=uno(s,pisoActivo(s));return {caso:x.c.id,n:x.e.n,dur:uno(s,[30,45,60]),recurso:'AND-02',titulo:`El andén de despacho no está disponible (entrega ${x.e.n} de ${x.c.id})`};},
  contener:(s,inc)=>{const r=wes(s).recursos.find(x=>x.id===inc.datos.recurso);r.estado='NO_DISPONIBLE';return `${r.nombre} cerrado ${inc.datos.dur} min.`;},
  alternativas:(s,inc)=>[{id:'ESPERAR',texto:`Esperar ${inc.datos.dur} min y cargar en el mismo andén`,puntaje:r1(80-inc.datos.dur/2)},{id:'RECEPCION',texto:'Cargar por el andén de recepción (más lejos del muelle, +15 min)',puntaje:r1(70-15/2)}],
  aplicar:(s,inc,alt)=>{inc.datos.demora=alt.id==='ESPERAR'?inc.datos.dur:15;},
  replanificar:(s,inc)=>{demorarPiso(s,inc.datos.caso,inc.datos.n,inc.datos.demora||inc.datos.dur);return {nuevas:[],afectadas:[]};},
  corregir:()=>'Se despeja el andén o se prepara el alternativo.',
  reanudar:(s,inc)=>{const r=wes(s).recursos.find(x=>x.id===inc.datos.recurso);r.estado='ACTIVO';return `${r.nombre} vuelve a operar.`;},
  duracionCorreccion:inc=>inc.datos.demora||inc.datos.dur
});

def('VEHICULO_RETRASO','Retraso del vehículo de despacho','media',{
  falta:s=>pisoActivo(s).length?null:'No hay un despacho en preparación',
  abrir:s=>{const x=uno(s,pisoActivo(s));return {caso:x.c.id,n:x.e.n,dur:uno(s,[20,40,60,90]),titulo:`El vehículo de la entrega ${x.e.n} de ${x.c.id} llega tarde`};},
  contener:(s,inc)=>`La carga de la entrega ${inc.datos.n} espera al vehículo.`,
  alternativas:(s,inc)=>[{id:'ESPERAR',texto:`Esperar el vehículo asignado (${inc.datos.dur} min de atraso)`,puntaje:r1(85-inc.datos.dur/1.5)},{id:'TERCERO',texto:'Pedir al TMS un vehículo de terceros (costo y coordinación)',puntaje:r1(45+inc.datos.dur/4)}],
  aplicar:(s,inc,alt)=>{inc.datos.demora=alt.id==='ESPERAR'?inc.datos.dur:25;inc.datos.tercero=alt.id==='TERCERO';},
  replanificar:(s,inc)=>{demorarPiso(s,inc.datos.caso,inc.datos.n,inc.datos.demora);
    registrar(s,{caso:inc.datos.caso,agente:'A4',para:'A5',nivel:'alerta',actor:ACTOR,titulo:`Despacho de la entrega ${inc.datos.n} se retrasa ${inc.datos.demora} min`,detalle:'Transporte recalcula la llegada al cliente con la nueva hora de salida.',regla:'ALM-05 No sale un camión con la carga a medias.'});
    return {nuevas:[],afectadas:[]};},
  corregir:(s,inc)=>{if(inc.datos.tercero)costo(s,inc,{tarifa:'CAM_3T',motivo:`Vehículo de terceros para la entrega ${inc.datos.n}`});return inc.datos.tercero?'Llega el vehículo de terceros.':'Llega el vehículo asignado.';},
  reanudar:(s,inc)=>{revisarCompromisos(s,`Retraso del vehículo en la entrega ${inc.datos.n}`);return 'Comercial solo informa al cliente si la ventana comprometida cambió.';},
  duracionCorreccion:inc=>inc.datos.demora||inc.datos.dur
});

def('COMUNICACION','Falla de comunicación (WiFi y lectores)','baja',{
  falta:()=>null,
  abrir:s=>({dur:uno(s,[20,35,50]),titulo:'Se cae la red de lectores del almacén'}),
  contener:(s,inc)=>{wes(s).sinConexion={desde:absDe(s),hasta:absDe(s)+inc.datos.dur};return 'Los lectores trabajan sin conexión: las tareas siguen y se guardan en el equipo.';},
  alternativas:(s,inc)=>[{id:'OFFLINE',texto:'Seguir con las tareas y sincronizar al volver la red',puntaje:80},{id:'DETENER',texto:'Detener el movimiento hasta recuperar la red',puntaje:25}],
  replanificar:()=>({nuevas:[],afectadas:[]}),
  corregir:(s,inc)=>{inc.datos.pendientes=wes(s).tareas.filter(t=>t.estado==='COMPLETADA'&&t.fin>=inc.desde&&t.fin<=absDe(s)).length;return `Se recupera la red; ${inc.datos.pendientes} tarea(s) por sincronizar.`;},
  reanudar:(s,inc)=>{wes(s).sinConexion=null;for(const t of wes(s).tareas.filter(x=>x.estado==='COMPLETADA'&&x.fin>=inc.desde&&x.fin<=absDe(s)))t.sincronizado=true;return 'Los lectores sincronizan; no se pierde ni se duplica ningún movimiento.';},
  duracionCorreccion:inc=>inc.datos.dur
});

// Los dos escenarios de calidad usan sus propios motores: aquí solo se les da el seguimiento en diez pasos con los tiempos reales.
def('BLOQUEO_LOTE','Bloqueo de un lote en cuarentena','alta',{
  falta:s=>lotesElegiblesParaBloqueo(s).length?null:'No hay lotes en cuarentena',
  abrir:s=>{
    const r=bloqueoDirecto(s),l=s.lotes.find(x=>x.id===r.lote);
    const hasta=Math.max(l.calidad.inspHasta,...r.revisadas.map(id=>s.activos.find(a=>a.id===id)?.intervencion?.hasta||0));
    return {lote:r.lote,maquinas:r.revisadas,conProblema:r.maquinasConProblema,hasta,titulo:`Bloqueo del lote ${r.lote}`,externo:true};
  },
  contener:(s,inc)=>`El lote ${inc.datos.lote} pasa a inspección extraordinaria (2 h) y ${inc.datos.maquinas.length} máquina(s) de su ruta entran a revisión.`,
  alternativas:(s,inc)=>[{id:'BLOQUEO',texto:'Bloqueo seguro del lote (100 %) y revisión de todas las máquinas de su ruta',puntaje:95}],
  replanificar:(s,inc)=>{revisarCompromisos(s,`Bloqueo del lote ${inc.datos.lote}`);return {nuevas:[],afectadas:[]};},
  corregir:(s,inc)=>`${inc.datos.conProblema} máquina(s) con problema se reparan; todas pasan por liberación sanitaria.`,
  reanudar:(s,inc)=>`Las máquinas vuelven a servicio; el lote ${inc.datos.lote} sigue bloqueado aunque las máquinas estén bien.`,
  duracionCorreccion:(inc,s)=>Math.max(30,inc.datos.hasta-absDe(s))
});

def('MAQ_FALLA','Falla de una máquina de producción','alta',{
  falta:s=>s.activos.some(a=>(a.lineas||[]).length&&!a.intervencion&&!s.ordenesTrabajo.some(o=>o.activo===a.id&&o.tipo==='CORRECTIVA'&&o.estado==='PROGRAMADA'))?null:'Todas las máquinas ya tienen una falla abierta',
  abrir:s=>{
    const a=uno(s,s.activos.filter(x=>(x.lineas||[]).length&&!x.intervencion&&!s.ordenesTrabajo.some(o=>o.activo===x.id&&o.tipo==='CORRECTIVA'&&o.estado==='PROGRAMADA')));
    const horas=uno(s,[0.5,1,2,3,6,10]);
    const ot=registrarParada(s,{activo:a.id,horas,fecha:s.hoy,motivo:uno(s,['Vibración anormal en el motor','Fuga en el sello','Sensor de temperatura fuera de rango','Rodamiento recalentado'])},{actor:'Simulación'});
    return {activo:a.id,ot:ot.id,horas,titulo:`Falla en ${a.nombre.toLowerCase()}: ${horas} h`,externo:true};
  },
  contener:(s,inc)=>'Se interrumpe la orden en curso de esa línea (si la había) y los lotes de la máquina pasan a inspección extraordinaria.',
  alternativas:(s,inc)=>[{id:'DIAGNOSTICO',texto:`Mantenimiento estima ${duracionTexto(inc.datos.horas*60)} con el historial de la máquina`,puntaje:90}],
  replanificar:(s,inc)=>{revisarCompromisos(s,'Falla de máquina');return {nuevas:[],afectadas:[]};},
  corregir:(s,inc)=>`Reparación técnica de ${duracionTexto(inc.datos.horas*60)}, limpieza y pruebas (60 min) y liberación sanitaria (30 min).`,
  reanudar:(s,inc)=>`${s.activos.find(a=>a.id===inc.datos.activo).nombre} vuelve a servicio.`,
  duracionCorreccion:inc=>inc.datos.horas*60+90
});

export const CATALOGO=Object.values(T);
export const menuIncidentes=s=>CATALOGO.map(t=>({id:t.id,nombre:t.nombre,gravedad:t.gravedad,falta:t.falta(s)}));

// ---------- Apertura y pasos ----------
export function abrirIncidente(s,tipoId,{origen='SIMULAR'}={}){
  const t=T[tipoId];if(!t)throw new Error('Ese incidente no existe.');
  const falta=t.falta(s);if(falta)return {ok:false,mensaje:falta};
  const E=wes(s),ahora=absDe(s);
  const inc={id:siguienteId(s,'INW',4),tipo:t.id,nombre:t.nombre,gravedad:t.gravedad,desde:ahora,origen,estado:'ABIERTO',datos:{},costos:[],pasos:[],decision:null,alternativas:[]};
  Object.assign(inc.datos,t.abrir(s,inc));inc.titulo=inc.datos.titulo;
  const dur=Math.max(5,Math.round(t.duracionCorreccion?.(inc,s)??30));
  const gaps=[0,2,3,4,1,2,dur,8,3,2];                               // minutos entre pasos; el séptimo es la corrección real
  let acum=ahora;
  inc.pasos=PASOS.map((nombre,i)=>{acum+=gaps[i];return {n:i+1,nombre,abs:acum,estado:'PENDIENTE',resultado:null};});
  inc.pasos[0].abs=ahora;
  E.incidencias.push(inc);
  alertar(s,{clave:`inc:${inc.id}`,nivel:t.gravedad==='alta'?'alta':'media',titulo:inc.titulo,detalle:`${t.nombre}. Se resuelve solo en 10 pasos.`});
  for(const p of inc.pasos.slice(1))agendar(s,p.abs,'INC_PASO',{inc:inc.id,n:p.n});
  ejecutarPaso(s,inc,1);
  return {ok:true,id:inc.id,tipo:t.id,titulo:inc.titulo,fin:inc.pasos.at(-1).abs};
}

function textoAlternativas(l){return l.map(a=>`${a.texto} (${a.puntaje})`).join(' · ');}
function ejecutarPaso(s,inc,n){
  const t=T[inc.tipo],p=inc.pasos[n-1];if(!p||p.estado==='HECHO')return;
  let r='';
  switch(n){
    case 1:r=`${inc.titulo}. Alerta emitida a las ${hhmm(s.min)}.`;break;
    case 2:r=t.contener?.(s,inc)||'Se aísla lo afectado.';break;
    case 3:{
      const E=wes(s),tareas=inc.datos.recurso?tareasDe(s,inc.datos.recurso):[],lotes=new Set(tareas.map(x=>x.lote).filter(Boolean));
      if(inc.datos.lote)lotes.add(inc.datos.lote);
      const reservas=suma(s.reservas.filter(x=>x.estado==='ACTIVA'&&lotes.has(x.lote)),x=>x.cajas);
      inc.impacto={tareas:tareas.length,lotes:[...lotes],reservado:reservas};
      r=`${tareas.length} tarea(s) pendiente(s), ${lotes.size} lote(s) y ${reservas} caja(s) reservadas dependen de lo afectado.`;break;}
    case 4:inc.alternativas=t.alternativas?.(s,inc)||[];r=inc.alternativas.length?textoAlternativas(inc.alternativas):'No hay alternativas: se espera la corrección.';break;
    case 5:{
      const mejor=[...inc.alternativas].sort((a,b)=>b.puntaje-a.puntaje)[0];
      inc.decision=mejor?{id:mejor.id,texto:mejor.texto,puntaje:mejor.puntaje}:null;
      if(mejor)t.aplicar?.(s,inc,mejor);
      r=mejor?`Elige: ${mejor.texto} (puntaje ${mejor.puntaje}, la mejor de ${inc.alternativas.length}).`:'Sin alternativas: se espera.';break;}
    case 6:{
      const x=t.replanificar?.(s,inc)||{nuevas:[],afectadas:[]};inc.replan={afectadas:x.afectadas?.length||0,nuevas:x.nuevas?.length||0};
      r=x.afectadas?.length||x.nuevas?.length?`${x.afectadas.length} tarea(s) afectadas, ${x.nuevas.length} reprogramadas con otros recursos.`:'No había tareas que reprogramar.';
      if(x.nuevas?.length||x.afectadas?.length)registrar(s,{agente:'A4',para:'A2',nivel:'ejecuta',actor:ACTOR,titulo:`${inc.id}: el WES reprograma ${x.nuevas.length} tarea(s)`,detalle:r,regla:'ALM-10 Un incidente reprograma el trabajo afectado con los recursos que quedan.'});
      break;}
    case 7:r=t.corregir?.(s,inc)||'Corrección aplicada.';break;
    case 8:{
      const v=t.verificar?.(s,inc),fallas=[...(v?.fallas||[]),...invariantes(s)];
      inc.verificacion={ok:!fallas.length,fallas};r=`${v?.texto?v.texto+' ':''}${fallas.length?`Pendiente: ${fallas.join('; ')}.`:'Inventario y posiciones coherentes.'}`;break;}
    case 9:r=t.reanudar?.(s,inc)||'Operación normal.';recalcularLibres(s);break;
    case 10:{
      let total=0;for(const c of inc.costos){const g=contratar(s,{tarifa:c.tarifa,cantidad:c.cantidad,agente:'A4',motivo:c.motivo,detalle:inc.id});total+=g.base;}
      inc.costoTotal=dinero(total+(inc.datos.merma||0));inc.estado='CERRADO';inc.cerrado=absDe(s);
      cerrarAlerta(s,`inc:${inc.id}`);
      r=`Cerrado a las ${hhmm(s.min)}. Costo extraordinario: ${inc.costoTotal?`S/ ${inc.costoTotal}`:'ninguno'}${inc.datos.merma?' (incluye merma)':''}. Trazabilidad guardada.`;
      registrar(s,{agente:'A4',para:'A0',nivel:'ejecuta',actor:ACTOR,titulo:`${inc.id} resuelto: ${inc.nombre}`,detalle:r,regla:'ALM-10 Todo incidente queda con su causa, su decisión, su costo y su cierre.'});
      break;}
  }
  p.estado='HECHO';p.resultado=r;p.hora=horaAbs(s,absDe(s));p.realAbs=absDe(s);
  if(n>1&&n<10)registrar(s,{agente:'A4',nivel:'ejecuta',actor:ACTOR,titulo:`${inc.id} · ${n}. ${p.nombre}`,detalle:r,regla:'Los incidentes se resuelven solos en diez pasos con datos del estado actual.'});
}
alLlegar('INC_PASO',(s,ev)=>{const inc=wes(s).incidencias.find(x=>x.id===ev.inc);if(inc)ejecutarPaso(s,inc,ev.n);});
export const incidenteAbierto=s=>wes(s).incidencias.filter(i=>i.estado==='ABIERTO');
export const vistaIncidentes=s=>wes(s).incidencias.slice(-30).reverse().map(i=>({id:i.id,tipo:i.tipo,nombre:i.nombre,titulo:i.titulo,gravedad:i.gravedad,estado:i.estado,desde:i.desde,hora:horaAbs(s,i.desde),
  pasos:i.pasos.map(p=>({n:p.n,nombre:p.nombre,estado:p.estado,abs:p.abs,hora:horaAbs(s,p.abs),resultado:p.resultado})),decision:i.decision,costo:i.costoTotal||0}));
