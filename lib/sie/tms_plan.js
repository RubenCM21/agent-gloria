// A5 TMS: planificador de flota (VRPTW heurístico). Evalúa combinaciones de vehículo, conductor y auxiliares sobre la red vial, con ventanas que terminan
// cuando se acaba de descargar y verificar, capacidad por compartimento, turnos del personal y recursos temporales si la flota propia no alcanza.
// IMPORTANTE: es una heurística (prueba órdenes de parada y combinaciones de recursos): da una buena solución, no afirma que sea matemáticamente óptima.
import {suma,cliente,producto,exigir} from './base.js';
import {absDe,absDeFecha,fechaDeAbs,MIN_DIA} from './reloj.js';
import {TMS_CFG,TARIFAS_TMS} from './tms_cfg.js';
import {ruta,alternativas,ID_NODO_CLIENTE,PLANTA_NODO} from './tms_red.js';
import {tms,cargaDeLineas,cabeEnVehiculo,auxiliaresNecesarios,minutosAtencion,minutosCarga,auxiliaresPara,vehiculoUtilizable,minDeHora,hhmm,redondear,intervalosOcupados,solapa,vehiculo} from './tms_flota.js';

export const ventanaEntrega=(s,c,e)=>e?.ventana||c?.ventana||cliente(s,c.cliente).ventana;
const DISTRITOS=[['San Juan de Lurigancho','SJL'],['SJL','SJL'],['Los Olivos','OLI'],['El Agustino','AGU'],['Santa Anita','EVA'],['Rímac','LAM'],['Independencia','NAR'],['Vitarte','VIT'],['Huachipa','HUA'],['Ate','ATE']];
export function nodoDestino(cl){
  const d=String(cl.direccion||'');
  for(const [k,n] of DISTRITOS)if(d.includes(k))return n;
  return ID_NODO_CLIENTE[cl.id]||'ATE';
}
export function paradaDe(s,c,e,lineas=null){
  const cl=cliente(s,c.cliente),v=ventanaEntrega(s,c,e),ls=(lineas||e.lineas).map(l=>({producto:l.producto,cajas:l.cajas}));
  const carga=cargaDeLineas(s,ls);
  return {id:`${c.id}:${e.n}`,caso:c.id,n:e.n,cliente:c.cliente,nombreCliente:cl.nombre,nodo:nodoDestino(cl),destino:cl.direccion,
    ventana:{desde:v.desde,hasta:v.hasta},desdeMin:minDeHora(v.desde),hastaMin:minDeHora(v.hasta),lineas:ls,carga};
}
const firmaParada=p=>`${p.nodo}|${p.ventana.desde}-${p.ventana.hasta}|${p.lineas.map(l=>`${l.producto}:${l.cajas}`).join(',')}`;
export {firmaParada};

// ---------- Ruteo con caché (misma salida, mismos eventos de vía → misma ruta) ----------
const CACHE=new Map();
const firmaEv=ev=>(ev||[]).filter(x=>x.estado!=='RESUELTO').map(x=>`${x.id}:${x.factor||1}:${x.cerrada?1:0}:${x.desde}:${x.hasta}`).join('|');
export function rutaCache(s,{desde,hasta,abs,pbv,evitar=[],penalizar=null}){
  const ev=tms(s).eventosVia;
  const k=`${desde}>${hasta}@${Math.round(abs/5)}#${pbv}#${evitar.join()}#${penalizar?JSON.stringify(penalizar):''}#${firmaEv(ev)}`;
  if(CACHE.has(k)){
    const r=CACHE.get(k);
    if(!r)return null;                      // «no hay camino» también se recuerda: repetirlo no debe romper
    const d=abs-r.ini;
    return d===0?r:{...r,ini:abs,fin:r.fin+d,tramos:r.tramos.map(x=>({...x,t0:x.t0+d,t1:x.t1+d}))};
  }
  const r=ruta({desde,hasta,abs:Math.round(abs/5)*5,pbv,ev,evitar,penalizar:penalizar||{}});
  if(CACHE.size>4000)CACHE.clear();
  CACHE.set(k,r);
  if(!r)return null;
  const d=abs-r.ini;
  return d===0?r:{...r,ini:abs,fin:r.fin+d,tramos:r.tramos.map(x=>({...x,t0:x.t0+d,t1:x.t1+d}))};
}

// ---------- Vehículos temporales virtuales (proveedor simulado) ----------
const PLANTILLA={SECO_3T:'CAM-002',SECO_8T:'CAM-003',FRIO_3T:'CAM-004',FRIO_8T:'CAM-003'};
export function vehiculoVirtual(s,clase){
  const t=TARIFAS_TMS.find(x=>x.id===`EXT_${clase}`),base=vehiculo(s,PLANTILLA[clase])||s.vehiculos.find(v=>!v.temporal);
  const frio=t.frio,comp=base.compartimentos.find(c=>c.tipo==='SECO')||base.compartimentos[0];
  const c={id:frio?'FRIO':'SECO',tipo:frio?'REFRIGERADO':'SECO',kg:t.kg,m3:t.m3,pallets:t.pallets,dim:comp.dim,temp:frio?{min:2,max:4,objetivo:3}:null};
  return {...structuredClone(base),id:null,virtual:true,tarifa:t.id,clase,temporal:true,propiedad:'TERCERIZADO',tipo:`${frio?'Refrigerado':'Furgón seco'} externo hasta ${t.kg/1000} t`,nombre:`${frio?'Refrigerado':'Furgón seco'} externo`,
    cargaUtil:t.kg,kg:t.kg,volumen:t.m3,m3:t.m3,pallets:t.pallets,compartimentos:[c],frio,competencia:frio?'FRIO':'SECO',categoria:'A-IIa',costos:{km:0,hora:0,fijoViaje:0},
    pbv:t.kg<=3000?7000:14000,combustible:{...base.combustible,nivelL:base.combustible.tanqueL}};
}
const clasesParaCarga=carga=>carga.hayFrio?(carga.kg<=3000?['FRIO_3T','FRIO_8T']:['FRIO_8T']):(carga.kg<=3000?['SECO_3T','SECO_8T']:['SECO_8T']);
function proveedorCon(s,clase,fecha){
  for(const p of tms(s).proveedores){
    const cap=p.cobertura[clase]||0,usados=p.usos.filter(u=>u.fecha===fecha&&u.clase===clase&&u.estado!=='LIBERADO').length;
    if(usados<cap)return p;
  }
  return null;
}
function proveedorPersonal(s,tipo,fecha){
  for(const p of tms(s).proveedores){
    const cap=tipo==='CONDUCTOR'?p.conductores:p.auxiliares,usados=p.usos.filter(u=>u.fecha===fecha&&u.clase===tipo&&u.estado!=='LIBERADO').length;
    if(usados<cap)return p;
  }
  return null;
}

// ---------- Línea de tiempo de un viaje ----------
// Recorre las paradas desde un nodo y un minuto dados: ruta real, espera hasta que abra la ventana, registro, descarga con los trabajadores del viaje y verificación.
// Atención de una parada ya alcanzada en `llegada`: espera hasta que abra la ventana, registro, descarga con los trabajadores del viaje y verificación.
export function atenderParada(s,{fecha,p,i,llegada,auxN,fases,plan}){
  const base=absDeFecha(s,fecha,0),t_=TMS_CFG.tiempos,desde=base+p.desdeMin,hasta=base+p.hastaMin;
  const espera=Math.max(0,desde-llegada),ini=llegada+espera,atencion=minutosAtencion(p.carga,1+auxN);
  if(espera>0.5)fases.push({tipo:'ESPERA',ini:llegada,fin:ini,parada:i});
  const dm=atencion-t_.registroCliente-t_.verificacionPOD;
  fases.push({tipo:'REGISTRO_CLIENTE',ini,fin:ini+t_.registroCliente,parada:i},{tipo:'DESCARGA',ini:ini+t_.registroCliente,fin:ini+t_.registroCliente+dm,parada:i},{tipo:'VERIFICACION',ini:ini+t_.registroCliente+dm,fin:ini+atencion,parada:i});
  const fin=ini+atencion;
  plan.push({parada:p.id,llegada,espera:redondear(espera,1),inicioServicio:ini,descargaMin:dm,atencionMin:atencion,fin,hasta,tarde:redondear(Math.max(0,fin-hasta),1),dentro:fin<=hasta+1e-6});
  return fin;
}
// Recorre las paradas desde un nodo y un minuto dados: ruta real y atención de cada parada.
export function tramosDeParadas(s,{fecha,v,paradas,idx0=0,nodo,t,auxN,pbv,fases,legs,plan}){
  let prev=nodo,km=0;
  for(let i=0;i<paradas.length;i++){
    const p=paradas[i],r=rutaCache(s,{desde:prev,hasta:p.nodo,abs:t,pbv});
    if(!r)return {ok:false,motivo:`No hay camino transitable para ${v.id||'el vehículo'} hacia ${p.nombreCliente}.`};
    const k=p.idx??(idx0+i);
    fases.push({tipo:'RUTA',ini:r.ini,fin:r.fin,parada:k,leg:legs.length});legs.push({...r,parada:k,tipo:k===0?'IDA':'ENTRE_PARADAS'});km+=r.km;
    t=atenderParada(s,{fecha,p,i:k,llegada:r.fin,auxN,fases,plan});prev=p.nodo;
  }
  return {ok:true,t,nodo:prev,km};
}
export function cierreDeViaje(s,{v,pbv,nodo,t,fases,legs}){
  const rr=rutaCache(s,{desde:nodo,hasta:PLANTA_NODO,abs:t,pbv});
  if(!rr)return {ok:false,motivo:'No hay camino de retorno a la planta.'};
  fases.push({tipo:'RETORNO',ini:rr.ini,fin:rr.fin,leg:legs.length});legs.push({...rr,parada:null,tipo:'RETORNO'});
  fases.push({tipo:'LIMPIEZA',ini:rr.fin,fin:rr.fin+TMS_CFG.tiempos.limpieza});
  return {ok:true,retornoAbs:rr.fin,finAbs:rr.fin+TMS_CFG.tiempos.limpieza,kmVacio:rr.km};
}
// `salidaFija` ancla la salida (la carga y la inspección terminan justo antes); sin ella, el viaje empieza en `tIni`.
export function lineaDeTiempo(s,{fecha,v,paradas,tIni,auxN,pbv,salidaFija=null}){
  const t_=TMS_CFG.tiempos,fases=[],legs=[],plan=[];
  const pallets=suma(paradas,p=>p.carga.pallets),cm=minutosCarga(pallets);
  if(salidaFija!==null)tIni=salidaFija-(t_.inspeccion+cm+t_.registroSalida);
  let t=tIni;
  fases.push({tipo:'INSPECCION',ini:t,fin:t+t_.inspeccion});t+=t_.inspeccion;
  const cargaIniAbs=t;fases.push({tipo:'CARGA',ini:t,fin:t+cm});t+=cm;const cargaFinAbs=t;
  fases.push({tipo:'REGISTRO',ini:t,fin:t+t_.registroSalida});t+=t_.registroSalida;
  const salidaAbs=t;
  const r=tramosDeParadas(s,{fecha,v,paradas,nodo:PLANTA_NODO,t,auxN,pbv,fases,legs,plan});
  if(!r.ok)return r;
  const c=cierreDeViaje(s,{v,pbv,nodo:r.nodo,t:r.t,fases,legs});
  if(!c.ok)return c;
  return {ok:true,fases,legs,plan,iniAbs:tIni,cargaIniAbs,cargaFinAbs,salidaAbs,retornoAbs:c.retornoAbs,finAbs:c.finAbs,km:redondear(r.km+c.kmVacio,2),kmIda:redondear(r.km,2),kmVacio:redondear(c.kmVacio,2)};
}

// Costo previsto de un viaje con sus recursos (propios: horas, km, combustible; externos: tarifa base + exceso).
export function costoDeViaje(s,{v,tl,conductor,aux,externo=null}){
  const horas=(tl.finAbs-tl.iniAbs)/60,horasRuta=(tl.retornoAbs-tl.salidaAbs)/60,items=[],c=TMS_CFG.costos,kmT=tl.km;
  const combustibleL=kmT/v.combustible.rendKmL+(v.equipamiento?.includes('GRUPO_FRIO')?horasRuta*c.refrigeracionLH:0);
  const comb=redondear(combustibleL*TMS_CFG.combustible.precioL,2);
  if(v.temporal){
    const t=TARIFAS_TMS.find(x=>x.id===(v.tarifa||externo?.tarifa)),frio=t.frio;
    items.push({concepto:`${t.nombre} (base ${t.baseHoras} h / ${t.baseKm} km)`,monto:t.precio,tipo:'EXTERNO',previo:true});
    const extraH=Math.max(0,horasRuta+ (tl.salidaAbs-tl.iniAbs)/60-t.baseHoras),extraK=Math.max(0,kmT-t.baseKm);
    if(extraH>0.01)items.push({concepto:`Horas adicionales (${redondear(extraH,2)} h)`,monto:redondear(extraH*(frio?95:70),2),tipo:'EXTERNO',previo:true});
    if(extraK>0.01)items.push({concepto:`Km adicionales (${redondear(extraK,1)} km)`,monto:redondear(extraK*(frio?3.2:2.5),2),tipo:'EXTERNO',previo:true});
  }else{
    items.push({concepto:`Combustible y refrigeración (${redondear(combustibleL,1)} L)`,monto:comb,tipo:'COMBUSTIBLE'});
    items.push({concepto:`Kilometraje (${kmT} km)`,monto:redondear(kmT*v.costos.km,2),tipo:'KM'});
    items.push({concepto:'Costo fijo de viaje',monto:v.costos.fijoViaje,tipo:'FIJO'});
  }
  if(conductor&&!conductor.incluido)items.push({concepto:`Conductor ${conductor.id} (${redondear(horas,2)} h)`,monto:redondear(horas*conductor.costoH,2),tipo:conductor.temporal?'EXTERNO':'PERSONAL',previo:!!conductor.temporal});
  for(const a of aux)items.push({concepto:`Auxiliar ${a.id} (${redondear(horas,2)} h)`,monto:redondear(horas*a.costoH,2),tipo:a.temporal?'EXTERNO':'PERSONAL',previo:!!a.temporal});
  return {items,total:redondear(suma(items,x=>x.monto),2),externo:redondear(suma(items.filter(x=>x.tipo==='EXTERNO'),x=>x.monto),2),combustibleL:redondear(combustibleL,1),horas:redondear(horas,2)};
}

// ---------- Armar una opción completa (recursos + horario) para un orden de paradas ----------
function recursosFijos(s,{fecha,v,excluirViaje}){
  const base=absDeFecha(s,fecha,0),hoyAbs=absDe(s),piso=Math.max(base+TMS_CFG.jornada.desde,fecha===s.hoy||base<hoyAbs?hoyAbs:0);
  return {base,piso};
}
export function armarOpcion(s,{fecha,v,paradas,excluirViaje=null,minInicio=0,permitirTemporales=true,ahora=absDe(s),soloInternos=false}){
  const {base,piso}=recursosFijos(s,{fecha,v,excluirViaje});
  const carga=cargaDeLineas(s,paradas.flatMap(p=>p.lineas)),cb=cabeEnVehiculo(v,carga);
  if(!cb.ok)return {ok:false,motivo:cb.motivos[0],motivos:cb.motivos};
  const auxN=auxiliaresNecesarios(paradas),tMin=Math.max(piso,minInicio);
  const motivos=[];
  const candidatosConductor=[];
  if(v.virtual){
    const prov=proveedorCon(s,v.clase,fecha);
    if(!prov)return {ok:false,motivo:'Ningún proveedor tiene ese vehículo disponible ese día.'};
    const lead=ahora+prov.movilizacionMin[v.frio?'FRIO':'SECO'];
    candidatosConductor.push({id:'incluido',incluido:true,costoH:0,temporal:true,desde:Math.max(lead,base+TMS_CFG.jornada.desde),hasta:base+TMS_CFG.jornada.hasta});
  }else{
    const todos=s.conductores.filter(c=>c.activo);
    for(const c of todos){
      // un conductor puede estar libre solo parte de su turno: se arma con su turno completo y se valida luego contra el viaje
      const ok=!(c.ausencias||[]).some(a=>a.fecha===fecha)&&c.activo&&conductorOk(c,v);
      if(ok)candidatosConductor.push({id:c.id,costoH:c.costoH,temporal:!!c.temporal,desde:base+c.desde,hasta:base+c.hasta});
    }
    for(const a of s.auxiliares.filter(x=>x.activo&&x.respaldoConductor&&v.competencia==='SECO'&&conductorOk({categoria:x.categoria,competencias:['SECO'],activo:true},v)&&!(x.ausencias||[]).some(q=>q.fecha===fecha)))
      candidatosConductor.push({id:a.id,costoH:a.costoH,respaldo:true,desde:base+a.desde,hasta:base+a.hasta});
    if(permitirTemporales&&!soloInternos){
      const prov=proveedorPersonal(s,'CONDUCTOR',fecha);
      if(prov)candidatosConductor.push({id:'CHO-EXT',costoH:35,temporal:true,proveedor:prov.id,desde:Math.max(ahora+prov.movilizacionMin.CONDUCTOR,base+TMS_CFG.jornada.desde),hasta:base+TMS_CFG.jornada.hasta});
    }
  }
  let mejor=null;
  for(const cd of candidatosConductor){
    let tIni=Math.max(tMin,cd.desde);
    for(let intento=0;intento<8;intento++){
      const tl=lineaDeTiempo(s,{fecha,v,paradas,tIni,auxN,pbv:v.pbv});
      if(!tl.ok){motivos.push(tl.motivo);break;}
      // Si llegaría antes de la ventana, se retrasa la salida para no esperar de más.
      const gap=tl.plan[0].espera;
      if(gap>1&&intento<3){tIni+=gap;continue;}
      let mover=0,causa=null;
      if(tl.finAbs>cd.hasta+1e-6){causa=`${cd.id} termina su turno a las ${hhmm(cd.hasta-base)} y el ciclo acaba a las ${hhmm(tl.finAbs-base)}.`;break;}
      if(tl.iniAbs<cd.desde-1e-6){mover=cd.desde-tl.iniAbs;}
      const vu=vehiculoUtilizable(s,v,fecha,tl.iniAbs,tl.finAbs,{excluirViaje});
      if(!v.virtual&&!vu.ok){
        const o=solapa(intervalosOcupados(s,'VEHICULO',v.id,{excluir:excluirViaje}),tl.iniAbs,tl.finAbs);
        if(o){mover=Math.max(mover,o.fin-tl.iniAbs);}else{causa=`${v.id}: ${vu.motivo}.`;break;}
      }
      if(!cd.incluido&&!cd.temporal){
        const o=solapa(intervalosOcupados(s,cd.respaldo?'AUXILIAR':'CONDUCTOR',cd.id,{excluir:excluirViaje}),tl.iniAbs,tl.finAbs);
        if(o)mover=Math.max(mover,o.fin-tl.iniAbs);
      }
      if(mover>0.01){tIni+=mover+0.0;continue;}
      // Auxiliares: propios disponibles todo el ciclo; si faltan, temporales.
      const aux=[];let faltan=auxN;
      if(faltan>0){
        for(const a of auxiliaresPara(s,fecha,tl.iniAbs,tl.finAbs,{excluirViaje,excluirIds:cd.respaldo?[cd.id]:[]})){if(faltan<=0)break;aux.push({...a});faltan--;}
        if(faltan>0&&permitirTemporales&&!soloInternos){
          const prov=proveedorPersonal(s,'AUXILIAR',fecha);
          if(prov&&Math.max(ahora+prov.movilizacionMin.AUXILIAR,base+TMS_CFG.jornada.desde)<=tl.iniAbs+1e-6)for(;faltan>0;faltan--)aux.push({id:'AUX-EXT',temporal:true,costoH:22,proveedor:prov.id});
        }
        if(faltan>0){causa=`Faltan ${faltan} auxiliar(es) para descargar dentro del horario.`;break;}
      }
      const fuera=tl.plan.filter(x=>!x.dentro);
      if(fuera.length){causa=`Terminaría ${fuera.map(x=>`${x.parada} a las ${hhmm(x.fin-base)} (${redondear(x.tarde,0)} min fuera de su ventana)`).join('; ')}.`;break;}
      const co={...cd};
      const costo=costoDeViaje(s,{v,tl,conductor:co,aux});
      const nTemp=(v.virtual?1:0)+(co.temporal&&!co.incluido?1:0)+aux.filter(a=>a.temporal).length;
      const duracion=tl.retornoAbs-tl.salidaAbs;
      const penal=(v.compartimentos.every(c=>c.tipo==='REFRIGERADO')&&!carga.hayFrio?0.25*costo.total:0)+(v.compartimentos.length>1&&!(carga.hayFrio&&carga.haySeco)?0.1*costo.total:0);
      const score=costo.total+0.6*duracion+25*aux.length+penal+(nTemp?20*nTemp:0);
      const cand={ok:true,fecha,v,conductor:co,aux,tl,paradas,carga,cabe:cb,costo,score:redondear(score,2),temporales:nTemp};
      if(!mejor||cand.score<mejor.score-1e-9)mejor=cand;
      break;
      }
    }
  if(mejor)return mejor;
  return {ok:false,motivo:motivos[0]||'Sin conductor compatible con intervalo horario factible.',motivos};
}
function conductorOk(c,v){
  const R={'A-IIa':1,'A-IIb':2};
  return (R[c.categoria]||0)>=(R[v.categoria]||0)&&(v.competencia==='SECO'||c.competencias?.includes(v.competencia));
}

// ---------- Búsqueda de la mejor opción para un conjunto de paradas ----------
const permutaciones=a=>a.length<=1?[a]:a.flatMap((x,i)=>permutaciones([...a.slice(0,i),...a.slice(i+1)]).map(r=>[x,...r]));
export function mejorOpcion(s,{fecha,paradas,excluirViaje=null,minInicio=0,permitirTemporales=true,fijarVehiculo=null,presupuesto=null,sinVehiculos=[]}){
  const carga=cargaDeLineas(s,paradas.flatMap(p=>p.lineas));
  const internos=s.vehiculos.filter(v=>v.activo&&!v.temporal&&!sinVehiculos.includes(v.id)&&(!fijarVehiculo||v.id===fijarVehiculo));
  const virt=permitirTemporales&&!fijarVehiculo?clasesParaCarga(carga).map(c=>vehiculoVirtual(s,c)):[];
  const ordenes=paradas.length<=4?permutaciones(paradas):[paradas];
  const rechazos=[];let mejor=null;
  const evaluar=(soloInternos)=>{
    for(const v of soloInternos?internos:[...internos,...virt]){
      for(const o of ordenes){
        const r=armarOpcion(s,{fecha,v,paradas:o,excluirViaje,minInicio,permitirTemporales:permitirTemporales&&!soloInternos,soloInternos});
        if(!r.ok){rechazos.push({vehiculo:v.id||`CAM-EXT (${v.clase})`,motivo:r.motivo});continue;}
        if(presupuesto!==null&&r.costo.externo>presupuesto+1e-6){rechazos.push({vehiculo:v.id||`CAM-EXT (${v.clase})`,motivo:`Excede el presupuesto de transporte (S/ ${r.costo.externo} frente a S/ ${presupuesto}).`});continue;}
        if(!mejor||r.score<mejor.score-1e-9||(Math.abs(r.score-mejor.score)<1e-9&&r.temporales<mejor.temporales))mejor=r;
      }
    }
  };
  evaluar(true);                                   // primero se agotan los recursos propios
  if(!mejor&&permitirTemporales)evaluar(false);    // luego se combinan con recursos temporales
  return {opcion:mejor,rechazos:resumirRechazos(rechazos),carga};
}
function resumirRechazos(r){const vistos=new Set(),out=[];for(const x of r){const k=`${x.vehiculo}|${x.motivo}`;if(!vistos.has(k)){vistos.add(k);out.push(x);}}return out.slice(0,12);}

// ---------- Cotización: ¿se puede atender? Evalúa sin reservar nada ----------
export function evaluarEntrega(s,{lineas,cliente:cl,fecha,ventana=null,idPseudo='COT'}){
  const c0=typeof cl==='string'?cliente(s,cl):cl,v=ventana||c0.ventana;
  const p=paradaDe(s,{id:idPseudo,cliente:c0.id,ventana:v},{n:0,lineas},lineas);
  p.ventana={desde:v.desde,hasta:v.hasta};p.desdeMin=minDeHora(v.desde);p.hastaMin=minDeHora(v.hasta);
  const r=mejorOpcion(s,{fecha,paradas:[p]});
  return {factible:!!r.opcion,opcion:r.opcion?resumenOpcion(s,r.opcion):null,rechazos:r.rechazos,carga:r.carga,
    admisibles:r.opcion?r.opcion.v.virtual?null:admisibles(s,r.opcion):null};
}
export const resumenOpcion=(s,o)=>({vehiculo:o.v.id||`CAM-EXT (${o.v.clase})`,tipo:o.v.tipo,conductor:o.conductor.id,aux:o.aux.map(a=>a.id),salida:hhmm(o.tl.salidaAbs-absDeFecha(s,o.fecha,0)),
  llegadas:o.tl.plan.map(p=>({parada:p.parada,llegada:hhmm(p.llegada-absDeFecha(s,o.fecha,0)),fin:hhmm(p.fin-absDeFecha(s,o.fecha,0))})),costo:o.costo.total,externo:o.costo.externo,temporales:o.temporales,km:o.tl.km});
import {admisiblesPorProducto} from './tms_flota.js';
const admisibles=(s,o)=>admisiblesPorProducto(s,o.v,o.paradas.flatMap(p=>p.lineas));
