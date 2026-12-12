// A5 TMS: incidencias de transporte. «Simular» provoca una de 17 incidencias (o la que se elija) sobre un viaje elegible, sorteado con la semilla de la sesión.
// Cada incidencia sigue 12 pasos: detección, clasificación, ubicación, impacto en carga y calidad, impacto en pedidos, otros vehículos, alternativas, decisión, ejecución, comunicación, costos y cierre.
// Nada ocurre solo en modo normal: sin «Simular» no hay accidentes, averías ni cierres.
import {registrar,suma,exigir,cliente,producto} from './base.js';
import {absDe,absDeFecha,minDeAbs} from './reloj.js';
import {siguiente} from './azar.js';
const pick=(s,l)=>l[Math.min(l.length-1,Math.floor(siguiente(s)*l.length))];
import {contratar} from './terceros.js';
import {TMS_CFG,INCIDENCIAS,TARIFAS_TMS} from './tms_cfg.js';
import {posicionEnRuta,ruta,nodoCercano,nodo as nodoRed,PLANTA_NODO,GRIFO_NODO,aristas} from './tms_red.js';
import {tms,vehiculo,conductor,auxiliar,hhmm,redondear,viajeVigente,cargaDeLineas,cabeEnVehiculo,conductoresPara,auxiliaresPara} from './tms_flota.js';
import {mejorOpcion,rutaCache} from './tms_plan.js';
import {ganchosVeh} from './veh_ganchos.js';
import {viajesDe,replanificar,posicionDe,faseEn,ganchos,tipoPendiente,emitirDoc,evaluarTermico,pasoTermico,espejar} from './tms_viaje.js';

const A5=(s,o)=>registrar(s,{agente:'A5',...o});
export const TIPOS_INCIDENCIA=INCIDENCIAS;
const tipoDe=id=>INCIDENCIAS.find(x=>x.id===id);
const EN_RUTA=['EN_RUTA','LLEGO_DESTINO','EN_DESCARGA','VERIFICACION','ENTREGA_ACREDITADA','SIGUIENTE_O_RETORNO'];
const antesDeSalir=t=>['PROGRAMADO','EN_PREPARACION','EN_CARGA','LISTO_SALIDA'].includes(t.estado);
const activo=t=>viajeVigente(t)&&t.estado!=='FINALIZADO';
const faseRuta=(t,abs)=>{const f=faseEn(t,abs);return f&&(f.tipo==='RUTA'||f.tipo==='RETORNO')?f:null;};

// ---------- Candidatos elegibles por tipo ----------
function tramosAdelante(s,t,abs){
  const f=faseRuta(t,abs);if(!f)return [];
  const out=[],hayParadas=t.paradas.some(q=>q.estado==='PENDIENTE'||q.estado==='EN_DESTINO');
  for(const l of t.plan.legs.slice(f.leg)){if(hayParadas&&l.tipo==='RETORNO')continue;for(const x of l.tramos||[])if(x.t0>abs+1)out.push({...x,viaje:t.id});}
  return out;
}
export function candidatos(s,tipo,{local=false}={}){
  const abs=absDe(s),T=viajesDe(s).filter(activo),def=tipoDe(tipo);
  switch(def.elige){
    case 'TRAMO':case 'ZONA':return T.filter(t=>EN_RUTA.includes(t.estado)).flatMap(t=>tramosAdelante(s,t,abs).filter(x=>local||x.tipo!=='local'||def.elige==='ZONA').map(x=>({viaje:t,tramo:x})));
    case 'GLOBAL':return T.length?[{viaje:null}]:[];
    case 'VIAJE':return T.filter(t=>tipo==='AVERIA'||tipo==='COMBUSTIBLE'||tipo==='PERDIDA_GPS'?EN_RUTA.includes(t.estado)&&faseRuta(t,abs):antesDeSalir(t)||EN_RUTA.includes(t.estado)).map(t=>({viaje:t}));
    case 'VIAJE_FRIO':return T.filter(t=>t.iot&&vehiculo(s,t.vehiculo)?.frio&&t.carga.fria?.cajas>0&&(EN_RUTA.includes(t.estado)||t.estado==='EN_CARGA')).map(t=>({viaje:t}));
    case 'VIAJE_AUX':return T.filter(t=>t.auxiliares.length&&(antesDeSalir(t)||EN_RUTA.includes(t.estado))).map(t=>({viaje:t}));
    case 'VIAJE_EXT':return T.filter(t=>vehiculo(s,t.vehiculo)?.temporal&&antesDeSalir(t)).map(t=>({viaje:t}));
    case 'PARADA':return T.filter(t=>EN_RUTA.includes(t.estado)).flatMap(t=>t.paradas.map((q,i)=>({viaje:t,parada:i,q})).filter(x=>x.q.estado==='PENDIENTE'||x.q.estado==='EN_DESTINO'));
    default:return [];
  }
}
export const tiposDisponibles=s=>INCIDENCIAS.map(d=>({...d,elegibles:candidatos(s,d.id).length}));

// ---------- Registro de la incidencia con sus 12 pasos ----------
function abrir(s,{tipo,viaje=null,ubicacion=null,fuente='SIMULADA'}){
  const T=tms(s),def=tipoDe(tipo),n=(T.seq.I=(T.seq.I||0)+1);
  const inc={id:`INC-T-${String(n).padStart(4,'0')}`,tipo,nombre:def.nombre,grupo:def.grupo,gravedad:def.gravedad,estado:'ACTIVA',desde:absDe(s),hasta:null,viaje:viaje?.id||null,ubicacion,fuente,pasos:[],efectos:[],alternativas:[],decision:null,costos:[],afectados:[]};
  T.incidencias.push(inc);return inc;
}
const paso=(inc,n,titulo,detalle)=>inc.pasos.push({n,titulo,detalle});
const PASOS=['Detección','Clasificación y gravedad','Ubicación','Impacto en carga y calidad','Impacto en pedidos y ventanas','Otros vehículos afectados','Alternativas evaluadas','Decisión','Ejecución','Comunicación','Costos','Cierre y seguimiento'];
const posTexto=(p)=>p?`${Math.round(p[0]*1e4)/1e4}, ${Math.round(p[1]*1e4)/1e4}`:'sin posición';

// Eventos de vía: cierre o demora de tramos, o efecto global (paro, lluvia).
function eventoVia(s,{inc,aristas:ids=[],factor=1,cerrada=false,global=false,duracion}){
  const T=tms(s),abs=absDe(s);
  const ev={id:`EV-${inc.id}`,inc:inc.id,aristas:ids,factor,cerrada,global,desde:abs,hasta:abs+duracion,estado:'ACTIVO'};
  T.eventosVia.push(ev);inc.hasta=ev.hasta;return ev;
}
// Replanifica todos los viajes activos que aún pueden verse afectados y devuelve el efecto en cada uno.
function replanificarAfectados(s,inc,{excluir=null,motivo}){
  const abs=absDe(s),res=[];
  for(const t of viajesDe(s).filter(activo)){
    if(t.id===excluir)continue;
    const antes=t.plan.paradas.map((p,i)=>t.paradas[i].estado==='RETIRADA'?null:p.fin);
    let r=replanificar(s,t,{abs,motivo:`${motivo}`});
    // Sin camino ahora: el vehículo espera donde está hasta que se libere la primera vía cerrada y reintenta.
    if(!r.ok){
      const libera=[...new Set(tms(s).eventosVia.filter(e=>e.estado==='ACTIVO'&&e.cerrada&&e.hasta>abs).map(e=>e.hasta))].sort((a,b)=>a-b);
      for(const h of libera){
        const copia=structuredClone(t);
        r=replanificar(s,t,{abs,detenerMin:h-abs+1,motivo:`${motivo}: espera a que se libere la vía`});
        if(r.ok)break;
        for(const k of Object.keys(t))delete t[k];Object.assign(t,copia);
      }
    }
    if(!r.ok){res.push({viaje:t.id,error:r.motivo});continue;}
    if(r.omitido)continue;
    const despues=t.plan.paradas.map((p,i)=>t.paradas[i].estado==='RETIRADA'?null:p.fin);
    const bruto=despues.map((d,i)=>d===null||antes[i]===null?0:d-antes[i]),dif=bruto.map(x=>redondear(x,0));
    const max=Math.max(0,...dif);
    if(Math.max(0,...bruto)>=1-1e-6)res.push({viaje:t.id,demoraMin:max,paradas:t.paradas.map((q,i)=>({id:q.id,cliente:q.nombreCliente,demoraMin:dif[i],fin:despues[i]})).filter(x=>x.demoraMin>=1)});
  }
  return res;
}
// Avisa al cliente solo de las paradas que quedan fuera de su ventana (y solo si el atraso lo afecta).
function comunicar(s,inc,t,causa){
  const filas=[];
  t.paradas.forEach((q,i)=>{
    if(q.estado==='RETIRADA'||q.estado==='ACREDITADA')return;
    const pl=t.plan.paradas[i];if(!pl||pl.dentro)return;
    const [cc,nn]=q.id.split(':'),c=s.casos.find(x=>x.id===cc),e=c?.entregas?.find(x=>String(x.n)===nn);
    if(!c||!e||!ganchos.avisoCliente)return;
    const r=ganchos.avisoCliente(s,c,e,{tipo:inc.tipo,causa,ahora:absDe(s)*60000});
    filas.push(`${q.nombreCliente}: termina ${hhmm(pl.fin)} (ventana hasta ${q.ventana.hasta})${r?' · se propuso alternativa':''}`);
    if(e.viaje)e.viaje.incidentes.push({tipo:inc.tipo,hora:hhmm(absDe(s)),desde:'Ruta prevista',hacia:'Ruta ajustada',etaAntes:hhmm(pl.fin-pl.tarde),etaNueva:hhmm(pl.fin)});
  });
  return filas;
}
const textoEfectos=ef=>ef.length?ef.map(x=>x.error?`${x.viaje}: sin camino (${x.error})`:`${x.viaje} +${x.demoraMin} min`).join(' · '):'ningún otro viaje cambia su hora';

// ---------- Resolución por tipo ----------
const duracion={CONGESTION:60,ACCIDENTE:90,CIERRE_VIA:180,MARCHA:120,PARO:240,LLUVIA:150,INUNDACION:240};
function resolverVia(s,inc,def,cand){
  const abs=absDe(s),global=def.elige==='GLOBAL';
  let ids=[],factor=1,cerrada=false,dur=duracion[def.id]||90,donde;
  if(global){factor=def.id==='LLUVIA'?TMS_CFG.lluvia.factor:def.id==='PARO'?1.5:1;
    if(def.id==='LLUVIA')tms(s).clima.lluvia=true;
    donde='toda la red de Huachipa a Lima';}
  else{
    const x=cand.tramo;ids=[x.id];
    if(def.id==='MARCHA'){const nb=[x.a,x.b];ids=[...new Set([x.id,...aristas.filter(e=>e.nombre===x.nombre&&(nb.includes(e.a)||nb.includes(e.b))).map(e=>e.id)])].slice(0,3);}
    cerrada=def.id!=='CONGESTION';factor=def.id==='CONGESTION'?1.9:1;
    donde=`${x.nombre} (${ids.length>1?`${ids.length} tramos`:'tramo'} ${ids.join(', ')})`;
  }
  const ev=eventoVia(s,{inc,aristas:ids,factor,cerrada,global,duracion:dur});
  inc.ubicacion={tramos:ids,texto:donde};inc.afecta=ids;
  paso(inc,1,PASOS[0],`${def.nombre} reportada en ${donde}. Fuente simulada.`);
  paso(inc,2,PASOS[1],`Gravedad ${def.gravedad}; dura ${dur} min${cerrada?'; vía cerrada':''}.`);
  paso(inc,3,PASOS[2],cand?.viaje?`Delante del viaje ${cand.viaje.id} (${posTexto(posicionDe(s,cand.viaje,abs).p)}).`:'Sin punto único: afecta a la red.');
  paso(inc,4,PASOS[3],'Sin efecto en la carga mientras el vehículo siga en movimiento y con frío activo.');
  const ef=replanificarAfectados(s,inc,{motivo:def.nombre});
  paso(inc,5,PASOS[4],ef.length?`Cambian de hora: ${textoEfectos(ef)}.`:'Ninguna entrega cambia de hora.');
  paso(inc,6,PASOS[5],textoEfectos(ef));
  inc.afectados=ef.map(x=>x.viaje);inc.efectos=ef;
  const avisos=[];
  for(const x of ef){const t=viajesDe(s).find(v=>v.id===x.viaje);if(t)avisos.push(...comunicar(s,inc,t,def.nombre));}
  paso(inc,7,PASOS[6],'Se recalcula la ruta desde la posición actual de cada vehículo con la red vigente; no se reinicia desde la planta.');
  paso(inc,8,PASOS[7],ef.some(x=>x.error)?'Algún viaje no tiene camino transitable: se mantiene detenido hasta que se libere la vía.':'Cada viaje toma la ruta más rápida disponible.');
  paso(inc,9,PASOS[8],ef.length?`Rutas ajustadas: ${textoEfectos(ef)}.`:'Se mantiene el plan.');
  paso(inc,10,PASOS[9],avisos.length?avisos.join(' · '):'El atraso no afecta ninguna ventana: no se avisa al cliente.');
  paso(inc,11,PASOS[10],'Sin costo adicional de terceros; el mayor tiempo de ciclo se refleja en las horas del viaje.');
  paso(inc,12,PASOS[11],`El evento vence a las ${hhmm(inc.hasta)} y se libera solo.`);
  inc.decision=ef.length?'Reencaminar':'Mantener plan';
  A5(s,{caso:cand?.viaje?.paradas?.[0]?.caso||null,para:'A1',nivel:'alerta',titulo:`${def.nombre}: ${donde}`,detalle:`${textoEfectos(ef)}. ${avisos.length?'Se avisó al cliente afectado.':'No cambia ninguna ventana.'}`,regla:'TMS-10 Ante una incidencia de vía se recalcula desde la posición actual de cada vehículo.'});
}
function resolverTempAlta(s,inc){
  const T=tms(s),abs=absDe(s);T.clima.tempAlta=true;T.clima.hasta=abs+180;inc.hasta=abs+180;
  const frios=viajesDe(s).filter(t=>activo(t)&&t.iot&&vehiculo(s,t.vehiculo)?.frio);
  paso(inc,1,PASOS[0],'La temperatura ambiental sube 6 °C durante 3 h.');
  paso(inc,2,PASOS[1],'Gravedad media: aumenta el esfuerzo de los equipos de frío.');
  paso(inc,3,PASOS[2],'Toda la zona de reparto.');
  paso(inc,4,PASOS[3],frios.length?`${frios.length} vehículo(s) refrigerado(s) en vigilancia térmica; Calidad retiene lo que pase de 6 °C o 60 min sobre 4 °C.`:'No hay carga refrigerada en vuelo.');
  paso(inc,5,PASOS[4],'Sin cambio de horario; la descarga con puertas abiertas es el momento crítico.');
  paso(inc,6,PASOS[5],frios.map(t=>t.id).join(', ')||'Ninguno.');
  paso(inc,7,PASOS[6],'Mantener ruta y reforzar la vigilancia de la telemetría.');
  paso(inc,8,PASOS[7],'Continuar con alerta térmica activa.');
  paso(inc,9,PASOS[8],'La alerta se evalúa en cada lectura del sensor.');
  paso(inc,10,PASOS[9],'Calidad y Transporte comparten las lecturas; el cliente no recibe aviso.');
  paso(inc,11,PASOS[10],'Sin costo adicional.');
  paso(inc,12,PASOS[11],`Vigilancia hasta las ${hhmm(inc.hasta)}.`);
  inc.afectados=frios.map(t=>t.id);inc.decision='Vigilar';
  A5(s,{nivel:'alerta',titulo:'Temperatura ambiental elevada: se refuerza la vigilancia térmica',detalle:`${frios.length} vehículo(s) refrigerado(s) en vuelo.`,regla:'TMS-10 El clima alimenta el modelo térmico; no bloquea por sí solo lo que está bien conservado.'});
}
function resolverGps(s,inc,t){
  const abs=absDe(s),pos=posicionDe(s,t,abs);
  t.gpsPerdido={desde:abs,hasta:abs+45};inc.hasta=abs+45;inc.ubicacion={p:pos.p,texto:'Última posición válida'};
  paso(inc,1,PASOS[0],`El GPS de ${t.vehiculo} dejó de reportar.`);paso(inc,2,PASOS[1],'Gravedad baja: la telemetría se sigue registrando con la última posición válida.');
  paso(inc,3,PASOS[2],`Última posición válida ${posTexto(pos.p)}.`);paso(inc,4,PASOS[3],'Sin efecto en la temperatura (sensor independiente).');paso(inc,5,PASOS[4],'El ETA pierde precisión hasta recuperar la señal.');
  paso(inc,6,PASOS[5],'Ninguno.');paso(inc,7,PASOS[6],'Contactar al conductor; seguir con el plan.');paso(inc,8,PASOS[7],'Continuar; la posición mostrada es la última válida, no una estimación.');
  paso(inc,9,PASOS[8],'Se marca «sin señal» en la torre de control.');paso(inc,10,PASOS[9],'Sin aviso al cliente.');paso(inc,11,PASOS[10],'Sin costo.');paso(inc,12,PASOS[11],`Se espera recuperar la señal a las ${hhmm(inc.hasta)}.`);
  inc.decision='Esperar señal';
  A5(s,{caso:t.paradas[0].caso,nivel:'alerta',titulo:`Pérdida de señal GPS en ${t.vehiculo}`,detalle:'La torre de control muestra la última posición válida, marcada como sin señal.',regla:'TMS-10 Si se pierde la señal, se conserva la última posición válida y no se inventa una nueva.'});
}

// Reemplazo de vehículo (avería): propio libre y compatible o temporal; llega a la posición del camión y se transborda la carga sin duplicarla.
function resolverAveria(s,inc,t){
  const abs=absDe(s),v=vehiculo(s,t.vehiculo),pos=posicionDe(s,t,abs),nodoPos=nodoCercano(pos.p);
  const carga=cargaDeLineas(s,t.paradas.filter(tipoPendiente).flatMap(q=>q.lineas));
  inc.ubicacion={p:pos.p,texto:`Cerca de ${nodoPos.nombre}`};
  paso(inc,1,PASOS[0],`${v.id} (${v.placa}) se detuvo con la carga a bordo.`);paso(inc,2,PASOS[1],'Gravedad alta: vehículo inmovilizado.');paso(inc,3,PASOS[2],`${posTexto(pos.p)} · cerca de ${nodoPos.nombre}.`);
  paso(inc,4,PASOS[3],`${carga.pallets} pallets, ${carga.kg} kg${carga.frio?' con producto refrigerado: se vigila la temperatura mientras no hay frío activo':''}.`);
  // alternativas: propio libre (viaja desde la planta) o temporal (movilización del proveedor)
  const opciones=[];
  const abs0=abs;
  for(const w of s.vehiculos.filter(x=>x.activo&&!x.temporal&&x.id!==v.id&&x.estado!=='EN_TALLER')){
    if(!cabeEnVehiculo(w,carga).ok)continue;
    const ocupado=viajesDe(s).some(o=>activo(o)&&o.id!==t.id&&o.vehiculo===w.id&&o.plan.iniAbs<abs0+240&&o.plan.finAbs>abs0);
    if(ocupado)continue;
    const r=ruta({desde:PLANTA_NODO,hasta:nodoPos.id,abs:abs0,pbv:w.pbv,ev:tms(s).eventosVia});if(!r)continue;
    const chof=s.conductores.find(c=>c.activo&&!c.temporal&&c.desde<=minDeAbs(abs0)&&c.hasta>=minDeAbs(abs0)+r.min+90&&c.id!==t.conductor&&(w.competencia==='SECO'||c.competencias?.includes(w.competencia))&&!viajesDe(s).some(o=>activo(o)&&o.id!==t.id&&o.conductor===c.id&&o.plan.iniAbs<abs0+240&&o.plan.finAbs>abs0));
    if(chof)opciones.push({tipo:'PROPIO',vehiculo:w.id,conductor:chof.id,llegadaMin:Math.ceil(r.min+TMS_CFG.tiempos.registroCliente*2),costo:0});
  }
  const clase=carga.hayFrio?(carga.kg<=3000?'FRIO_3T':'FRIO_8T'):(carga.kg<=3000?'SECO_3T':'SECO_8T');
  const prov=tms(s).proveedores.find(p=>(p.cobertura[clase]||0)>p.usos.filter(u=>u.fecha===t.fecha&&u.clase===clase&&u.estado!=='LIBERADO').length);
  if(prov)opciones.push({tipo:'TEMPORAL',proveedor:prov.id,clase,llegadaMin:prov.movilizacionMin[carga.hayFrio?'FRIO':'SECO']+TMS_CFG.tiempos.registroCliente*2,costo:TARIFAS_TMS.find(x=>x.id===`EXT_${clase}`).precio});
  opciones.sort((a,b)=>a.llegadaMin-b.llegadaMin||a.costo-b.costo);
  inc.alternativas=opciones.map(o=>`${o.tipo==='PROPIO'?`${o.vehiculo} con ${o.conductor}`:`temporal ${o.clase}`}: llega en ${o.llegadaMin} min`);
  paso(inc,7,PASOS[6],inc.alternativas.join(' · ')||'Sin reemplazo disponible.');
  const el=opciones[0];
  let reemplazo=null;
  if(el){
    if(el.tipo==='PROPIO'){reemplazo={vehiculo:el.vehiculo};t.conductor=el.conductor;}
    else{
      const clone=structuredClone(s.vehiculos.find(x=>x.id===(clase.startsWith('FRIO')?'CAM-004':'CAM-002')));
      const n=(tms(s).seq.CE=(tms(s).seq.CE||0)+1),tf=TARIFAS_TMS.find(x=>x.id===`EXT_${clase}`);
      const nv={...clone,id:`CAM-EXT-${String(n).padStart(3,'0')}`,placa:`EXT-${String(100+n)}`,temporal:true,activo:true,estado:'ASIGNADO',propiedad:'TERCERIZADO',tarifa:tf.id,kg:tf.kg,m3:tf.m3,cargaUtil:tf.kg,volumen:tf.m3,pallets:tf.pallets,proveedor:prov.id,nombre:tf.nombre};
      nv.compartimentos=[{id:tf.frio?'FRIO':'SECO',tipo:tf.frio?'REFRIGERADO':'SECO',kg:tf.kg,m3:tf.m3,pallets:tf.pallets,dim:clone.compartimentos[0].dim,temp:tf.frio?{min:2,max:4,objetivo:3}:null}];
      s.vehiculos.push(nv);prov.usos.push({fecha:t.fecha,clase,estado:'ASIGNADO',viaje:t.id,recurso:nv.id});
      const r=contratar(s,{tarifa:tf.id,cantidad:1,caso:t.paradas[0].caso,agente:'A5',motivo:`Avería de ${v.id}: reemplazo para el viaje ${t.id}`});
      t.contratos.push({gasto:r.id,tarifa:tf.id,concepto:'Reemplazo por avería',base:r.base,previo:false});inc.costos.push({concepto:`Reemplazo ${nv.id}`,monto:r.base});
      const cho={id:`CHO-EXT-${String((tms(s).seq.CC=(tms(s).seq.CC||0)+1)).padStart(3,'0')}`,nombre:'Conductor del proveedor',temporal:true,activo:true,incluidoEnVehiculo:true,categoria:'A-IIa',competencias:['SECO','FRIO'],costoH:0,desde:0,hasta:1440,ausencias:[]};
      s.conductores.push(cho);t.conductor=cho.id;reemplazo={vehiculo:nv.id};
    }
    const detener=el.llegadaMin;
    // el vehículo averiado pasa a taller: Mantenimiento abre la orden (severidad, recursos, plazos) y TMS recibe la ventana de indisponibilidad
    if(v.propiedad==='PROPIO'&&!v.temporal)inc.ordenMant=ganchosVeh.abrirFalla?.(s,v.id,{causa:`Avería en ruta (viaje ${t.id})`,origen:'TMS',componente:'Motor y transmisión',viaje:t.id,desde:abs})||null;
    t.transbordos=(t.transbordos||[]).concat({de:v.id,a:reemplazo.vehiculo,abs:abs+detener,pos:pos.p});
    const r=replanificar(s,t,{abs,detenerMin:detener,motivo:`Avería de ${v.id}`});
    if(r.ok){t.vehiculo=reemplazo.vehiculo;if(v.id!==t.vehiculo){}}
    paso(inc,8,PASOS[7],`${el.tipo==='PROPIO'?`Sale ${el.vehiculo} con ${el.conductor}`:'Se toma un vehículo temporal'}: llega en ${el.llegadaMin} min y se transborda la carga sin duplicarla.`);
    paso(inc,9,PASOS[8],r.ok?`Transbordo en el lugar; el viaje continúa desde la posición actual (+${el.llegadaMin} min).`:`No se pudo replanificar: ${r.motivo}`);
    inc.decision=`Transbordo a ${reemplazo.vehiculo}`;
  }else{
    const r=replanificar(s,t,{abs,detenerMin:180,motivo:`Avería de ${v.id}`});
    paso(inc,8,PASOS[7],'Sin reemplazo disponible hoy: se espera la reparación en sitio.');paso(inc,9,PASOS[8],r.ok?'El viaje queda detenido 180 min.':r.motivo);inc.decision='Esperar reparación';
  }
  const ef=replanificarAfectados(s,inc,{excluir:t.id,motivo:`Avería de ${v.id}`});
  // otros viajes que tenían a este vehículo programado hoy
  const otros=viajesDe(s).filter(o=>activo(o)&&o.id!==t.id&&o.vehiculo===v.id&&antesDeSalir(o));
  paso(inc,6,PASOS[5],otros.length?`El vehículo averiado tenía ${otros.map(o=>o.id).join(', ')}: ${otros.map(o=>reasignar(s,o,[v.id])).join(' · ')}.`:textoEfectos(ef));
  inc.afectados=[t.id,...otros.map(o=>o.id)];
  const filas=comunicar(s,inc,t,'Avería del vehículo');
  paso(inc,5,PASOS[4],t.plan.paradas.map((p,i)=>`${t.paradas[i].nombreCliente}: termina ${hhmm(p.fin)}${p.dentro?'':' (fuera de ventana)'}`).join(' · '));
  paso(inc,10,PASOS[9],filas.join(' · ')||'El atraso no afecta ninguna ventana.');
  paso(inc,11,PASOS[10],inc.costos.length?inc.costos.map(c=>`${c.concepto}: S/ ${c.monto}`).join(' · '):'Sin costo adicional de terceros (flota propia).');
  paso(inc,12,PASOS[11],inc.ordenMant?`${v.id} queda en taller con la orden ${inc.ordenMant.id}: vuelve a servicio ${hhmm(inc.ordenMant.bloqueo[1])} (${inc.ordenMant.gravedad.toLowerCase()}, ${inc.ordenMant.horas} h de reparación).`:`${v.id} es de un proveedor: lo repara su dueño y no se compra ni se sustituye por decisión propia.`);
  A5(s,{caso:t.paradas[0].caso,para:'A1',nivel:'alerta',titulo:`Avería de ${v.id} en el viaje ${t.id}: ${inc.decision}`,detalle:`${inc.alternativas.join(' · ')||'sin alternativas'}. ${filas.join(' · ')}`,regla:'TMS-07 Siempre se encuentra un vehículo: propio o tercero con tarifa; la carga se transborda sin duplicarse.'});
}
// Reasigna un viaje que aún no sale a otros recursos (por vehículo o personal no disponible).
function reasignar(s,t,sinVehiculos=[]){
  const ps=t.paradas.filter(tipoPendiente).map(q=>({...q,carga:cargaDeLineas(s,q.lineas)}));
  const r=mejorOpcion(s,{fecha:t.fecha,paradas:ps,excluirViaje:t.id,sinVehiculos,permitirTemporales:true});
  if(!r.opcion)return `${t.id} sin vehículo alterno`;
  t.vehiculo=r.opcion.v.id||t.vehiculo;t.conductor=r.opcion.conductor.id;t.auxiliares=r.opcion.aux.map(a=>a.id);
  const rp=replanificar(s,t,{motivo:'Cambio de vehículo'});
  return `${t.id} pasa a ${t.vehiculo}${rp.ok?'':' (requiere revisión)'}`;
}

function resolverFrio(s,inc,t){
  const abs=absDe(s),v=vehiculo(s,t.vehiculo),comp=v.compartimentos.find(c=>c.tipo==='REFRIGERADO'),pos=posicionDe(s,t,abs);
  pasoTermico(s,t,abs);
  t.iot.falla[comp.id]={desde:abs,hasta:null};inc.ubicacion={p:pos.p,texto:`GPS ${posTexto(pos.p)}`};inc.afectados=[t.id];
  paso(inc,1,PASOS[0],`Falla de refrigeración en ${v.id}: el compartimento ${comp.id} deja de enfriar.`);paso(inc,2,PASOS[1],'Gravedad alta: cadena de frío en riesgo.');paso(inc,3,PASOS[2],`${posTexto(pos.p)}.`);
  // proyección: ¿qué paradas llegarían aún dentro del límite de Calidad?
  const proy=proyectarFalla(s,t,abs);
  paso(inc,4,PASOS[3],[...new Set(proy.map(x=>`${x.cliente}: ${x.retener?`Calidad retendría (${x.motivo})`:`llega con ${x.temp} °C, aceptable`}`))].join(' · ')||'Sin carga fría pendiente.');
  // alternativa: otro refrigerado propio libre cerca
  const nodoPos=nodoCercano(pos.p),carga=cargaDeLineas(s,t.paradas.filter(tipoPendiente).flatMap(q=>q.lineas));
  const opciones=s.vehiculos.filter(w=>w.activo&&!w.temporal&&w.frio&&w.id!==v.id&&cabeEnVehiculo(w,carga).ok&&!viajesDe(s).some(o=>activo(o)&&o.id!==t.id&&o.vehiculo===w.id&&o.plan.iniAbs<abs+240&&o.plan.finAbs>abs)).map(w=>{
    const r=ruta({desde:PLANTA_NODO,hasta:nodoPos.id,abs,pbv:w.pbv,ev:tms(s).eventosVia});return r?{vehiculo:w.id,llegadaMin:Math.ceil(r.min+10)}:null;}).filter(Boolean).sort((a,b)=>a.llegadaMin-b.llegadaMin);
  inc.alternativas=[...opciones.map(o=>`Transbordo a ${o.vehiculo}: llega en ${o.llegadaMin} min`),'Seguir entregando con el frío degradado'];
  paso(inc,7,PASOS[6],inc.alternativas.join(' · '));
  const algunaRetenida=proy.some(x=>x.retener);
  const mejor=opciones[0];
  if(mejor&&mejor.llegadaMin<=45&&algunaRetenida){
    const w=vehiculo(s,mejor.vehiculo);t.transbordos=(t.transbordos||[]).concat({de:v.id,a:w.id,abs:abs+mejor.llegadaMin,pos:pos.p});
    // el producto continúa en el nuevo vehículo con frío: la falla queda en el vehículo anterior
    const resp=replanificar(s,t,{abs,detenerMin:mejor.llegadaMin,motivo:`Falla de frío en ${v.id}`});
    t.iot.falla[comp.id].hasta=abs+mejor.llegadaMin;t.vehiculo=w.id;
    paso(inc,8,PASOS[7],`Transbordo a ${w.id}: llega en ${mejor.llegadaMin} min, antes del límite de Calidad.`);paso(inc,9,PASOS[8],resp.ok?'Carga transbordada con cadena de frío; el viaje continúa desde la posición actual.':resp.motivo);
    inc.decision=`Transbordo a ${w.id}`;
  }else{
    paso(inc,8,PASOS[7],algunaRetenida?'No hay reemplazo a tiempo: se entrega primero lo que aún cumple y Calidad retiene lo demás.':'Se continúa entregando: todo llega dentro del límite térmico.');paso(inc,9,PASOS[8],'Sin cambio de ruta.');
    inc.decision=algunaRetenida?'Entregar lo que cumple; Calidad retiene el resto':'Continuar entregando';
  }
  const perdida=suma(proy.filter(x=>x.retener),x=>x.valor);
  paso(inc,5,PASOS[4],[...new Set(proy.map(x=>`${x.cliente}: ${x.retener?'no se entrega':'se entrega'}`))].join(' · ')||'—');paso(inc,6,PASOS[5],'Ningún otro vehículo se ve afectado.');
  const filas=comunicar(s,inc,t,'Falla de refrigeración');
  paso(inc,10,PASOS[9],`Calidad restringe la carga afectada; ${filas.join(' · ')||'el cliente solo recibe aviso si cambia su entrega'}.`);
  if(perdida>0){inc.costos.push({concepto:'Producto retenido por Calidad',monto:redondear(perdida,2)});t.costo.incidentes=(t.costo.incidentes||[]).concat({tipo:'FALLA_FRIO',monto:redondear(perdida,2)});}
  paso(inc,11,PASOS[10],perdida>0?`Pérdida estimada S/ ${redondear(perdida,2)} registrada en Finanzas; la carga retenida vuelve a Calidad.`:'Sin pérdida estimada.');
  paso(inc,12,PASOS[11],'La temperatura del producto sigue en la telemetría; la reparación del equipo queda en el plan de mantenimiento.');
  const f2=vehiculo(s,v.id);(f2.mantenimiento.historial||(f2.mantenimiento.historial=[])).push({tipo:'CORRECTIVO',desdeAbs:abs,estimadoHoras:v.mttrH||4,viaje:t.id,causa:'Falla de refrigeración simulada'});
  A5(s,{caso:t.paradas[0].caso,para:'A3',nivel:'alerta',titulo:`Falla de refrigeración en ${v.id}: ${inc.decision}`,detalle:`${proy.map(x=>`${x.cliente} ${x.retener?'retenido':'ok'}`).join(' · ')}. Calidad restringe lo que supera 6 °C o 60 min sobre 4 °C; Transporte no libera lo que Calidad bloquea.`,
    regla:'QMS-TMS El TMS nunca libera lo que Calidad bloquea; la temperatura alimenta la decisión de transbordo.'});
}
// Proyecta (sin modificar el viaje) qué temperatura tendría el producto al terminar cada parada si el frío sigue fallado.
function proyectarFalla(s,t,abs){
  const copia=structuredClone({iot:t.iot,plan:t.plan,paradas:t.paradas,carga:t.carga,vehiculo:t.vehiculo,id:t.id,fecha:t.fecha,cursor:t.cursor,estado:t.estado});
  const v=vehiculo(s,t.vehiculo),out=[];
  for(const q of t.paradas.filter(tipoPendiente)){
    const i=t.paradas.indexOf(q),fin=t.plan.paradas[i].fin;
    pasoTermico(s,copia,Math.max(copia.iot.t,fin));
    for(const l of q.lineas.filter(l=>producto(s,l.producto).frio)){
      const ev=evaluarTermico(copia,l.producto);
      out.push({cliente:q.nombreCliente,parada:q.id,producto:l.producto,temp:ev.temperatura,retener:ev.retener,motivo:ev.motivo,valor:l.cajas*(producto(s,l.producto).precio||0)});
    }
  }
  return out;
}

function resolverCombustible(s,inc,t){
  const abs=absDe(s),v=vehiculo(s,t.vehiculo),pos=posicionDe(s,t,abs);
  v.combustible.nivelL=redondear(v.combustible.tanqueL*0.08,1);
  paso(inc,1,PASOS[0],`${v.id} reporta ${v.combustible.nivelL} L: bajo la reserva.`);paso(inc,2,PASOS[1],'Gravedad media.');paso(inc,3,PASOS[2],`${posTexto(pos.p)}.`);paso(inc,4,PASOS[3],'Sin efecto en la carga.');
  const r=replanificar(s,t,{abs,via:{nodo:GRIFO_NODO,min:TMS_CFG.tiempos.reaprovisionar,motivo:'Reabastecimiento'},motivo:'Combustible insuficiente'});
  const litros=redondear(v.combustible.tanqueL*0.85-v.combustible.nivelL,0),monto=redondear(litros*TMS_CFG.combustible.precioL,2);
  v.combustible.nivelL=redondear(v.combustible.tanqueL*0.93,1);inc.costos.push({concepto:`Combustible (${litros} L)`,monto});
  paso(inc,5,PASOS[4],t.plan.paradas.map((p,i)=>`${t.paradas[i].nombreCliente}: termina ${hhmm(p.fin)}${p.dentro?'':' (fuera de ventana)'}`).join(' · '));paso(inc,6,PASOS[5],'Ninguno.');
  paso(inc,7,PASOS[6],'Reabastecer en el grifo más cercano de la ruta o pedir combustible; se elige el desvío más corto.');paso(inc,8,PASOS[7],'Desvío al grifo.');
  paso(inc,9,PASOS[8],r.ok?`Desvío al grifo y ${TMS_CFG.tiempos.reaprovisionar} min de carga; luego continúa a destino.`:r.motivo);
  const filas=comunicar(s,inc,t,'Combustible insuficiente');paso(inc,10,PASOS[9],filas.join(' · ')||'Sin aviso: el atraso no afecta ventanas.');
  paso(inc,11,PASOS[10],`Combustible S/ ${monto} registrado en los costos del viaje.`);paso(inc,12,PASOS[11],'El nivel de combustible vuelve a la telemetría.');
  t.costo.incidentes=(t.costo.incidentes||[]).concat({tipo:'COMBUSTIBLE',monto});inc.decision='Desvío al grifo';
  A5(s,{caso:t.paradas[0].caso,nivel:'alerta',titulo:`Combustible insuficiente en ${v.id}: desvío al grifo`,detalle:filas.join(' · ')||'No afecta ninguna ventana.',regla:'TMS-10 La reserva de combustible se controla en la telemetría.'});
}

function resolverConductor(s,inc,t){
  const abs=absDe(s),v=vehiculo(s,t.vehiculo),pos=posicionDe(s,t,abs),antiguo=t.conductor,base=absDeFecha(s,t.fecha,0);
  const salio=EN_RUTA.includes(t.estado);
  const c0=conductor(s,antiguo);(c0.ausencias||(c0.ausencias=[])).push({fecha:t.fecha,desdeAbs:abs,motivo:'Indisponible (simulado)'});
  paso(inc,1,PASOS[0],`${antiguo} no puede continuar el viaje ${t.id}.`);paso(inc,2,PASOS[1],'Gravedad alta: el vehículo no puede avanzar sin conductor.');paso(inc,3,PASOS[2],salio?`${posTexto(pos.p)}.`:'En la planta.');
  paso(inc,4,PASOS[3],'Sin efecto en la carga mientras se mantenga la cadena de frío.');
  const nodoPos=nodoCercano(pos.p);
  const libres=s.conductores.filter(c=>c.activo&&!c.temporal&&c.id!==antiguo&&!(c.ausencias||[]).some(a=>a.fecha===t.fecha)&&(v.competencia==='SECO'||c.competencias?.includes(v.competencia))&&(c.categoria==='A-IIb'||v.categoria==='A-IIa')
    &&c.desde<=minDeAbs(abs)&&c.hasta>=minDeAbs(t.plan.finAbs)&&!viajesDe(s).some(o=>activo(o)&&o.id!==t.id&&o.conductor===c.id&&o.plan.iniAbs<t.plan.finAbs&&o.plan.finAbs>abs));
  let detener=0,nuevo=null;
  if(libres.length){
    nuevo=libres[0];
    if(salio){const r=ruta({desde:PLANTA_NODO,hasta:nodoPos.id,abs,pbv:v.pbv,ev:tms(s).eventosVia});detener=Math.ceil((r?.min||30)+TMS_CFG.tiempos.registroCliente);}
  }else{
    const prov=tms(s).proveedores.find(p=>p.conductores>p.usos.filter(u=>u.fecha===t.fecha&&u.clase==='CONDUCTOR'&&u.estado!=='LIBERADO').length)||tms(s).proveedores[0];
    const n=(tms(s).seq.CC=(tms(s).seq.CC||0)+1);
    nuevo={id:`CHO-EXT-${String(n).padStart(3,'0')}`,nombre:'Conductor temporal',temporal:true,activo:true,categoria:v.categoria,competencias:['SECO','FRIO','MULTITEMP'],costoH:35,desde:0,hasta:1440,ausencias:[],proveedor:prov.id};
    s.conductores.push(nuevo);prov.usos.push({fecha:t.fecha,clase:'CONDUCTOR',estado:'ASIGNADO',viaje:t.id,recurso:nuevo.id});
    detener=prov.movilizacionMin[v.frio?'FRIO':'SECO'];
  }
  paso(inc,7,PASOS[6],libres.length?`Conductor propio libre: ${nuevo.id}.`:`Sin conductor propio libre: se pide un conductor temporal (movilización ${detener} min).`);
  t.conductor=nuevo.id;
  let r;
  if(salio){r=replanificar(s,t,{abs,detenerMin:detener,motivo:`Relevo de conductor (${antiguo} → ${nuevo.id})`});}
  else{r=replanificar(s,t,{abs,detenerMin:t.estado==='PROGRAMADO'&&!libres.length?detener:0,motivo:`Cambio de conductor (${antiguo} → ${nuevo.id})`});}
  paso(inc,8,PASOS[7],`${nuevo.id} toma el viaje${detener?` tras ${detener} min`:' sin demora'}.`);paso(inc,9,PASOS[8],r.ok?'Plan reprogramado con el nuevo conductor.':r.motivo);
  paso(inc,5,PASOS[4],t.plan.paradas.map((p,i)=>`${t.paradas[i].nombreCliente}: termina ${hhmm(p.fin)}${p.dentro?'':' (fuera de ventana)'}`).join(' · '));paso(inc,6,PASOS[5],'Ninguno.');
  const filas=comunicar(s,inc,t,'Conductor indisponible');paso(inc,10,PASOS[9],filas.join(' · ')||'El cliente no recibe aviso: no cambia su ventana.');
  paso(inc,11,PASOS[10],nuevo.temporal?'Conductor temporal: tarifa por hora, se paga al cerrar el viaje.':'Sin costo adicional (personal propio).');paso(inc,12,PASOS[11],`${antiguo} queda ausente el día; se actualiza la disponibilidad.`);
  inc.decision=`Relevo por ${nuevo.id}`;
  A5(s,{caso:t.paradas[0].caso,nivel:'alerta',titulo:`Conductor indisponible en ${t.id}: relevo por ${nuevo.id}`,detalle:filas.join(' · ')||'No afecta ventanas.',regla:'TMS-07 Siempre se encuentra un conductor: propio o temporal con tarifa.'});
}
function resolverAuxiliar(s,inc,t){
  const abs=absDe(s),baja=t.auxiliares[0],a0=auxiliar(s,baja);(a0.ausencias||(a0.ausencias=[])).push({fecha:t.fecha,desdeAbs:abs,motivo:'Indisponible (simulado)'});
  paso(inc,1,PASOS[0],`${baja} no puede acompañar el viaje ${t.id}.`);paso(inc,2,PASOS[1],'Gravedad media.');paso(inc,3,PASOS[2],'En el viaje.');paso(inc,4,PASOS[3],'Sin efecto en la carga.');
  const libre=s.auxiliares.find(a=>a.activo&&!a.temporal&&a.id!==baja&&!t.auxiliares.includes(a.id)&&!(a.ausencias||[]).some(x=>x.fecha===t.fecha)&&a.desde<=minDeAbs(abs)&&a.hasta>=minDeAbs(t.plan.finAbs)&&!viajesDe(s).some(o=>activo(o)&&o.id!==t.id&&o.auxiliares.includes(a.id)&&o.plan.iniAbs<t.plan.finAbs&&o.plan.finAbs>abs));
  let nuevo=libre,detener=0;
  if(!nuevo){
    const prov=tms(s).proveedores.find(p=>p.auxiliares>p.usos.filter(u=>u.fecha===t.fecha&&u.clase==='AUXILIAR'&&u.estado!=='LIBERADO').length);
    if(prov){const n=(tms(s).seq.CA=(tms(s).seq.CA||0)+1);nuevo={id:`AUX-EXT-${String(n).padStart(3,'0')}`,nombre:'Auxiliar temporal',temporal:true,activo:true,categoria:'A-IIa',costoH:22,desde:0,hasta:1440,ausencias:[],proveedor:prov.id};s.auxiliares.push(nuevo);prov.usos.push({fecha:t.fecha,clase:'AUXILIAR',estado:'ASIGNADO',viaje:t.id,recurso:nuevo.id});detener=prov.movilizacionMin.AUXILIAR;}
  }
  paso(inc,7,PASOS[6],nuevo?(nuevo.temporal?`Auxiliar temporal ${nuevo.id} (llega en ${detener} min).`:`Auxiliar propio ${nuevo.id}.`):'Sin reemplazo: el conductor descarga solo con más tiempo.');
  t.auxiliares=t.auxiliares.map(x=>x===baja?(nuevo?.id||null):x).filter(Boolean);
  const salio=EN_RUTA.includes(t.estado);
  const r=replanificar(s,t,{abs,detenerMin:salio?detener:0,motivo:`Cambio de auxiliar (${baja} → ${nuevo?.id||'ninguno'})`});
  paso(inc,8,PASOS[7],nuevo?`${nuevo.id} reemplaza a ${baja}.`:'Se descarga con menos manos.');paso(inc,9,PASOS[8],r.ok?'Los tiempos de descarga se recalculan con las personas reales del viaje.':r.motivo);
  paso(inc,5,PASOS[4],t.plan.paradas.map((p,i)=>`${t.paradas[i].nombreCliente}: termina ${hhmm(p.fin)}${p.dentro?'':' (fuera de ventana)'}`).join(' · '));paso(inc,6,PASOS[5],'Ninguno.');
  const filas=comunicar(s,inc,t,'Auxiliar indisponible');paso(inc,10,PASOS[9],filas.join(' · ')||'Sin aviso al cliente.');paso(inc,11,PASOS[10],nuevo?.temporal?'Auxiliar temporal por hora trabajada.':'Sin costo adicional.');paso(inc,12,PASOS[11],'Disponibilidad actualizada.');
  inc.decision=nuevo?`Reemplazo por ${nuevo.id}`:'Descarga con menos personal';
  A5(s,{caso:t.paradas[0].caso,nivel:'alerta',titulo:`Auxiliar indisponible en ${t.id}: ${inc.decision}`,detalle:filas.join(' · ')||'No afecta ventanas.',regla:'TMS-07 El tiempo de descarga se recalcula con los recursos reales.'});
}
function resolverCliente(s,inc,cand){
  const {viaje:t,parada:i,q}=cand,abs=absDe(s);
  inc.ubicacion={texto:q.nombreCliente};
  paso(inc,1,PASOS[0],`${q.nombreCliente} no puede recibir ahora.`);paso(inc,2,PASOS[1],'Gravedad media.');paso(inc,3,PASOS[2],`${q.destino}.`);paso(inc,4,PASOS[3],'La carga de esta parada vuelve al almacén; si es refrigerada se vigila la temperatura.');
  const [cc,nn]=q.id.split(':'),c=s.casos.find(x=>x.id===cc),e=c?.entregas?.find(x=>String(x.n)===nn);
  const r=replanificar(s,t,{abs,quitar:[q.id],motivo:`Cliente indisponible: ${q.nombreCliente}`});
  paso(inc,5,PASOS[4],`La entrega ${q.id} no se completa hoy.`);paso(inc,6,PASOS[5],'Las demás paradas del viaje se adelantan.');paso(inc,7,PASOS[6],'Esperar o reprogramar con el cliente; se ofrecen fechas con vehículo, conductor y auxiliares.');
  paso(inc,8,PASOS[7],'Se retira la parada y el camión sigue con las demás.');paso(inc,9,PASOS[8],r.ok?'Ruta rehecha sin esta parada.':r.motivo);
  let aviso='';
  if(c&&e&&ganchos.reprogramar){const x=ganchos.reprogramar(s,c,e,{tipo:inc.tipo,causa:'El cliente no puede recibir'});aviso=x?'Se propuso nueva fecha al cliente.':'';}
  paso(inc,10,PASOS[9],aviso||'Se avisa al cliente para reprogramar.');paso(inc,11,PASOS[10],'Sin costo adicional; la carga regresa a la planta.');paso(inc,12,PASOS[11],'La entrega queda pendiente hasta que el cliente acepte una alternativa.');
  inc.decision='Retirar parada y reprogramar';inc.afectados=[t.id];
  A5(s,{caso:c?.id,para:'A1',nivel:'alerta',titulo:`${q.nombreCliente} no puede recibir: se retira la parada de ${t.id}`,detalle:aviso||'Comercial propone una nueva fecha.',regla:'TMS-10 El cliente confirma siempre el cambio; el TMS no reprograma por su cuenta.'});
}
function resolverExterno(s,inc,t){
  const abs=absDe(s),min=40+Math.floor(siguiente(s)*50);
  paso(inc,1,PASOS[0],`El vehículo temporal del viaje ${t.id} avisa que llega ${min} min tarde.`);paso(inc,2,PASOS[1],'Gravedad media.');paso(inc,3,PASOS[2],'Aún no llega a la planta.');paso(inc,4,PASOS[3],'Sin efecto en la carga.');
  const r=replanificar(s,t,{abs,detenerMin:min,motivo:`Vehículo externo retrasado ${min} min`});
  paso(inc,5,PASOS[4],t.plan.paradas.map((p,i)=>`${t.paradas[i].nombreCliente}: termina ${hhmm(p.fin)}${p.dentro?'':' (fuera de ventana)'}`).join(' · '));paso(inc,6,PASOS[5],'Ninguno.');
  paso(inc,7,PASOS[6],'Esperar al proveedor o usar un vehículo propio si hay uno libre.');
  const w=s.vehiculos.find(x=>x.activo&&!x.temporal&&x.estado!=='EN_TALLER'&&!viajesDe(s).some(o=>activo(o)&&o.id!==t.id&&o.vehiculo===x.id&&o.plan.iniAbs<t.plan.finAbs&&o.plan.finAbs>abs)&&cabeEnVehiculo(x,t.carga).ok);
  paso(inc,8,PASOS[7],`Se espera ${min} min.${w?` (había ${w.id} libre, pero la tarifa del temporal ya está comprometida)`:''}`);paso(inc,9,PASOS[8],r.ok?'Plan retrasado según la nueva hora de llegada.':r.motivo);
  const filas=comunicar(s,inc,t,'Vehículo externo retrasado');paso(inc,10,PASOS[9],filas.join(' · ')||'Sin aviso.');paso(inc,11,PASOS[10],'Sin sobrecosto al cliente.');paso(inc,12,PASOS[11],'Se registra el retraso del proveedor.');
  inc.decision='Esperar al proveedor';
  A5(s,{caso:t.paradas[0].caso,nivel:'alerta',titulo:`Vehículo externo retrasado ${min} min en ${t.id}`,detalle:filas.join(' · ')||'No afecta ventanas.',regla:'TMS-08 El retraso de un temporal se absorbe en el plan y se comunica si afecta al cliente.'});
}
function resolverRechazo(s,inc,cand){
  const {viaje:t,q}=cand;
  const l=q.lineas[0],cajas=Math.max(1,Math.round(l.cajas*0.1));
  q.rechazo={producto:l.producto,cajas,motivo:'Daño de mercancía (simulado)'};
  inc.ubicacion={texto:q.nombreCliente};
  paso(inc,1,PASOS[0],`${q.nombreCliente} rechazará ${cajas} caja(s) por daño.`);paso(inc,2,PASOS[1],'Gravedad media.');paso(inc,3,PASOS[2],q.destino);paso(inc,4,PASOS[3],'Lo rechazado vuelve en cuarentena para Calidad.');
  paso(inc,5,PASOS[4],'Se acredita solo lo recibido; el saldo se repone si hay cobertura.');paso(inc,6,PASOS[5],'Ninguno.');paso(inc,7,PASOS[6],'Reponer o anular el saldo.');paso(inc,8,PASOS[7],'Se registra la diferencia en el acta (ePOD).');paso(inc,9,PASOS[8],'La diferencia se aplica al acreditar la entrega.');
  paso(inc,10,PASOS[9],'Comercial recibe la diferencia para facturar solo lo entregado.');paso(inc,11,PASOS[10],'La factura se emite sobre lo recibido; Finanzas no duplica el asiento.');paso(inc,12,PASOS[11],'Calidad revisa lo devuelto.');
  inc.decision='Acreditar lo recibido';inc.afectados=[t.id];
  A5(s,{caso:q.caso,para:'A1',nivel:'alerta',titulo:`Rechazo por daño en ${q.nombreCliente}: ${cajas} caja(s)`,detalle:'Se acreditará solo lo recibido y lo devuelto pasa a Calidad.',regla:'TMS-06 Solo se factura lo recibido.'});
}

// ---------- Entrada: «Simular» ----------
export function simularIncidencia(s,{tipo=null,viajeId=null,actor}={}){
  const T=tms(s);
  let def=tipo?tipoDe(tipo):null;
  exigir(!tipo||def,'Esa incidencia no existe.');
  if(!def){
    const lista=INCIDENCIAS.filter(d=>candidatos(s,d.id).length);
    exigir(lista.length,'No hay viajes activos sobre los que provocar una incidencia.');
    def=pick(s,lista);
  }
  // Lluvia, paro y similares afectan a toda la red: con un viaje elegido basta con que ese viaje siga activo.
  const cs=candidatos(s,def.id,{local:!!viajeId}).filter(x=>!viajeId||(def.elige==='GLOBAL'?viajesDe(s).some(t=>t.id===viajeId&&activo(t)):x.viaje?.id===viajeId));
  exigir(cs.length,`No hay ningún viaje elegible para «${def.nombre}» en este momento.`);
  const cand=pick(s,cs);
  const inc=abrir(s,{tipo:def.id,viaje:cand.viaje});
  if(['CONGESTION','ACCIDENTE','CIERRE_VIA','MARCHA','PARO','LLUVIA','INUNDACION'].includes(def.id))resolverVia(s,inc,def,cand);
  else if(def.id==='TEMP_ALTA')resolverTempAlta(s,inc);
  else if(def.id==='PERDIDA_GPS')resolverGps(s,inc,cand.viaje);
  else if(def.id==='AVERIA')resolverAveria(s,inc,cand.viaje);
  else if(def.id==='FALLA_FRIO')resolverFrio(s,inc,cand.viaje);
  else if(def.id==='COMBUSTIBLE')resolverCombustible(s,inc,cand.viaje);
  else if(def.id==='CONDUCTOR_NO')resolverConductor(s,inc,cand.viaje);
  else if(def.id==='AUXILIAR_NO')resolverAuxiliar(s,inc,cand.viaje);
  else if(def.id==='CLIENTE_NO')resolverCliente(s,inc,cand);
  else if(def.id==='EXTERNO_RETRASADO')resolverExterno(s,inc,cand.viaje);
  else if(def.id==='RECHAZO_DANO')resolverRechazo(s,inc,cand);
  inc.pasos.sort((a,b)=>a.n-b.n);
  for(const t of viajesDe(s).filter(activo))espejar(s,t,absDe(s));   // guía y seguimiento reflejan de inmediato el cambio
  return inc;
}

// Cierra las incidencias cuyo plazo venció y libera sus eventos de vía; se llama en cada paso del reloj.
export function cerrarVencidas(s){
  const abs=absDe(s),T=tms(s);let cambio=false;
  for(const ev of T.eventosVia.filter(x=>x.estado==='ACTIVO'&&x.hasta<=abs+1e-6)){ev.estado='RESUELTO';cambio=true;}
  T.clima.lluvia=T.clima.lluvia&&T.eventosVia.some(x=>x.estado==='ACTIVO'&&x.global&&x.factor===TMS_CFG.lluvia.factor);
  for(const inc of T.incidencias.filter(x=>x.estado==='ACTIVA')){
    const t=viajesDe(s).find(v=>v.id===inc.viaje);
    const termino=inc.hasta!==null?inc.hasta<=abs+1e-6:(t?!activo(t)||t.cursor>=t.plan.fases.length||['FINALIZADO','CANCELADO'].includes(t.estado):true);
    if(termino){
      inc.estado='RESUELTA';inc.cerradaAbs=abs;cambio=true;
      if(inc.tipo==='PERDIDA_GPS'&&t){t.gpsPerdido=null;}
      A5(s,{caso:t?.paradas?.[0]?.caso||null,nivel:'ejecuta',titulo:`Incidencia ${inc.id} resuelta: ${inc.nombre}`,detalle:inc.decision||'',regla:'TMS-10 La incidencia se cierra cuando termina su efecto.'});
    }
  }
  return cambio;
}

// Mantenimiento avisa que un camión no estará disponible: los viajes que aún no salieron y chocan con la ventana pasan a otro vehículo.
ganchosVeh.tms={
  reasignar(s,vehiculoId,ini,fin){
    const afectados=viajesDe(s).filter(o=>activo(o)&&o.vehiculo===vehiculoId&&antesDeSalir(o)&&o.plan.iniAbs<fin&&o.plan.finAbs>ini);
    const textos=afectados.map(o=>reasignar(s,o,[vehiculoId]));
    return textos.length?[`TMS reasigna los viajes afectados: ${textos.join(' · ')}.`]:[];
  }
};
