// Vista del TMS (A5): lo que la pantalla necesita para seguir la operación sin saturarse.
// Pantalla principal: 6 indicadores, el mapa con los camiones y la lista corta de viajes. El detalle (carga por compartimento, temperatura,
// costos, documentos, los 12 pasos de una incidencia) va en la ficha del viaje o en su pestaña, no en la tabla principal.
import {absDe,absDeFecha,fechaDeAbs,minDeAbs,hhmm,MIN_DIA} from './reloj.js';
import {sumarDias} from './base.js';
import {TEXTO_ESTADO,PALLET_CAJAS} from './tms_cfg.js';
import {tms,vehiculo,conductor,auxiliar,viajeVigente,intervalosOcupados,ausente,admisiblesPorProducto,redondear} from './tms_flota.js';
import {RED,estadoTramo,factorHora,semaforo,alternativas,posicionEnRuta,nodo,PLANTA_NODO,ID_NODO_CLIENTE} from './tms_red.js';
import {posicionDe,faseEn,evaluarTermico} from './tms_viaje.js';
import {tiposDisponibles} from './tms_inc.js';
import {estadoFuentes,traficoDeTramo,fuenteCaida} from './tms_ext.js';

const r1=n=>Math.round(n*10)/10,r5=n=>Math.round(n*1e5)/1e5;
const puntos=g=>(g||[]).map(p=>[r5(p[0]),r5(p[1])]);
const hh=m=>hhmm(m);

// ---------- Etapa de cada pedido, de la preparación a la entrega acreditada ----------
const ETAPAS=['En preparación','Cargando','En ruta','En destino','Descargando','Verificando','Entregado'];
function etapaDe(t,q,i,abs){
  if(q.estado==='ACREDITADA')return 6;
  const f=t.plan.fases[Math.min(t.cursor,t.plan.fases.length-1)];
  if(!f||abs<t.plan.iniAbs)return 0;
  if(['INSPECCION','CARGA'].includes(f.tipo))return f.tipo==='CARGA'?1:0;
  if(f.tipo==='REGISTRO')return 1;
  if(f.parada===i||q.estado==='EN_DESTINO'){
    if(f.tipo==='ESPERA'||f.tipo==='REGISTRO_CLIENTE')return 3;
    if(f.tipo==='DESCARGA')return 4;
    if(f.tipo==='VERIFICACION')return 5;
  }
  return 2;
}

// ---------- Ruta recorrida y pendiente ----------
function trazado(t,abs){
  const hecha=[],pendiente=[],retorno=[];
  for(const l of t.plan.legs){
    if(!l.geom?.length)continue;
    const vacio=l.tipo==='RETORNO';
    if(l.cerrada||l.fin<=abs){hecha.push(...l.geom);continue;}
    if(l.ini>=abs){(vacio?retorno:pendiente).push(...l.geom);continue;}
    const pos=posicionEnRuta(l,abs),i=pos.i??0;
    hecha.push(...l.geom.slice(0,i+1),pos.p);
    (vacio?retorno:pendiente).push(pos.p,...l.geom.slice(i+1));
  }
  return {hecha:puntos(hecha),pendiente:puntos(pendiente),retorno:puntos(retorno)};
}
// Muestras [minuto, lat, lng, rumbo] del recorrido que falta: el navegador interpola entre ellas con el reloj, sin pedir nada nuevo.
function pista(s,t,abs){
  const out=[],push=(x,p,r)=>{const u=out.at(-1);if(u&&u[0]>=x)return;out.push([redondear(x,2),r5(p[0]),r5(p[1]),Math.round(r||0)]);};
  const ini=Math.max(abs-1,t.plan.iniAbs-1);
  for(const f of t.plan.fases){
    if(f.fin<ini)continue;
    const a=Math.max(f.ini,ini);
    if((f.tipo==='RUTA'||f.tipo==='RETORNO')&&t.plan.legs[f.leg]){
      const l=t.plan.legs[f.leg];
      for(let x=a;x<f.fin;x+=1){const p=posicionEnRuta(l,x);if(p.p)push(x,p.p,p.rumbo);}
      const u=posicionEnRuta(l,f.fin);if(u.p)push(f.fin,u.p,u.rumbo);
    }else{
      const p=posicionDe(s,t,(a+f.fin)/2);
      if(p.p){push(a,p.p,out.at(-1)?.[3]??p.rumbo);push(f.fin,p.p,out.at(-1)?.[3]??p.rumbo);}
    }
  }
  return out;
}

// ---------- Un viaje ----------
function viajeV(s,t,abs,{detalle=true}={}){
  const v=vehiculo(s,t.vehiculo),cho=conductor(s,t.conductor),f=faseEn(t,abs),pos=posicionDe(s,t,abs);
  const enRuta=['EN_RUTA','LLEGO_DESTINO','EN_DESCARGA','VERIFICACION','ENTREGA_ACREDITADA','SIGUIENTE_O_RETORNO'].includes(t.estado);
  const cap={peso:v?.cargaUtil||1,vol:v?.volumen||1,pallets:v?.pallets||1};
  const real=t.cargaReal||t.carga;
  const paradas=t.paradas.map((q,i)=>{
    const p=t.plan.paradas[i];
    return {id:q.id,n:q.n,caso:q.caso,cliente:q.nombreCliente,destino:q.destino,estado:q.estado,etapa:etapaDe(t,q,i,abs),
      ventana:q.ventana,llegada:p?hh(p.llegada):null,fin:p?hh(p.fin):null,dentro:p?p.dentro:null,tarde:p?Math.round(p.tarde):0,margen:p?Math.round(p.hasta-p.fin):null,
      cajas:q.carga?.cajas,kg:q.carga?.kg,pallets:q.carga?.pallets,lineas:q.lineas.map(l=>({producto:l.producto,cajas:l.cajas})),
      real:q.real?.fin?{fin:hh(q.real.fin),dentro:!!q.real.dentro}:null,retirada:q.estado==='RETIRADA'};
  });
  const riesgo=paradas.some(p=>!p.retirada&&p.estado!=='ACREDITADA'&&(p.dentro===false||(p.margen!==null&&p.margen<10)))||t.iot?.alertas?.length>0;
  const termico=t.iot?Object.keys(t.iot.nucleo||{}).map(pr=>{const e=evaluarTermico(t,pr);return {producto:pr,temp:e.temperatura,max:e.max,minSobre4:e.minSobre4,estado:e.retener?'RETENER':e.alerta?'ALERTA':'OK'};}):[];
  const gpsPerdido=t.gpsPerdido&&abs>=t.gpsPerdido.desde&&abs<t.gpsPerdido.hasta;
  const ult=t.tel?.at(-1);
  const x={id:t.id,fecha:t.fecha,estado:t.estado,texto:TEXTO_ESTADO[t.estado]||t.estado,fase:f.tipo,faseInfo:{tipo:f.tipo,parada:f.parada??null,p:f.fin>f.ini?Math.max(0,Math.min(1,(abs-f.ini)/(f.fin-f.ini))):1,iniciada:abs>=t.plan.iniAbs},
    vehiculo:{id:t.vehiculo,placa:v?.placa,tipo:v?.tipo,frio:!!v?.frio,temporal:!!v?.temporal,multitemp:(v?.compartimentos||[]).length>1,
      comp:(v?.compartimentos||[]).map(c=>({id:c.id,tipo:c.tipo,kg:c.kg,m3:c.m3,pallets:c.pallets,dim:c.dim,desde:c.desde||0,aire:t.iot?.aire?.[c.id]!==undefined?r1(t.iot.aire[c.id]):null})),dimInt:v?.dimInt,dimExt:v?.dimExt},
    conductor:{id:t.conductor,nombre:cho?.nombre||t.conductor,temporal:!!cho?.temporal},auxiliares:t.auxiliares.map(id=>({id,nombre:auxiliar(s,id)?.nombre||id,temporal:!!auxiliar(s,id)?.temporal})),
    carga:{cajas:real.cajas,kg:real.kg,m3:real.m3,pallets:real.pallets,fria:real.fria?.pallets||0,seca:real.seca?.pallets||0,
      planificada:{cajas:t.carga.cajas,kg:t.carga.kg,pallets:t.carga.pallets},
      uso:{peso:r1(real.kg/cap.peso*100),volumen:r1(real.m3/cap.vol*100),pallets:r1(real.pallets/cap.pallets*100)},
      productos:real.porProducto.map(p=>({producto:p.producto,corto:p.corto,cajas:p.cajas,pallets:p.pallets,frio:!!p.frio}))},
    paradas,etapas:paradas.map(p=>p.etapa),
    pos:{p:[r5(pos.p[0]),r5(pos.p[1])],rumbo:Math.round(pos.rumbo||0),vel:Math.round(gpsPerdido?0:pos.vel||0)},
    gps:{estado:gpsPerdido?'PERDIDO':fuenteCaida(s,'GPS')?'ESTIMADO':'OK',fuente:'SIMULADO',edad:ult?Math.max(0,Math.round(abs-ult.t)):null},
    datosViejos:['TRAFICO','CLIMA','GPS'].filter(id=>fuenteCaida(s,id)),
    salida:hh(t.plan.salidaAbs),retorno:hh(t.plan.retornoAbs),fin:hh(t.plan.finAbs),km:r1(t.plan.km),kmVacio:r1(t.plan.kmVacio),
    progreso:progresoViaje(t,abs),riesgo,
    temporal:!!v?.temporal||!!cho?.temporal||t.auxiliares.some(a=>auxiliar(s,a)?.temporal),
    termico,costo:{previsto:t.costo.previsto.total,comprometido:Math.round(((t.contratos||[]).reduce((a,x)=>a+(x.base||0),0)||t.costo.comprometido||0)*100)/100,efectivo:t.costo.efectivo?.total??null},
    incidencias:(tms(s).incidencias||[]).filter(i=>i.viaje===t.id||i.afectados?.includes(t.id)).map(i=>i.id),version:t.version,replanes:t.replanes};
  if(enRuta||abs>=t.plan.iniAbs-1){x.ruta=trazado(t,abs);x.pista=pista(s,t,abs);}
  else{x.ruta={hecha:[],pendiente:puntos(t.plan.legs.filter(l=>l.tipo!=='RETORNO').flatMap(l=>l.geom||[])),retorno:[]};x.pista=pista(s,t,abs);}
  if(detalle){
    const sig=t.paradas.findIndex(q=>q.estado==='PENDIENTE'||q.estado==='EN_DESTINO');
    if(sig>=0&&f.tipo==='RUTA'&&!f.via){
      const l=t.plan.legs[f.leg],p=l?posicionEnRuta(l,abs):null,desde=p?.tramo?.b;
      if(desde&&desde!==t.paradas[sig].nodo){
        const alts=alternativas({desde,hasta:t.paradas[sig].nodo,abs:Math.max(abs,p.tramo.t1),pbv:v?.pbv||0,ev:tms(s).eventosVia},3);
        x.alternativas=alts.slice(1,3).map((r,k)=>({id:`A${k+1}`,min:Math.round(r.fin-r.ini),km:r1(r.km),trafico:semaforo(Math.max(...r.tramos.map(z=>z.factor||1))),vias:[...new Set(r.tramos.map(z=>z.nombre))].slice(0,2),geom:puntos(r.geom)}));
      }
    }
    if(v){const adm=t.estado==='PROGRAMADO'||t.estado==='EN_PREPARACION'||t.estado==='EN_CARGA'?admisiblesPorProducto(s,v,t.paradas.flatMap(q=>q.lineas),{maxCajas:600}):null;if(adm)x.adicional=adm;}
    x.docs=(tms(s).documentos||[]).filter(d=>d.viaje===t.id).map(d=>({id:d.id,tipo:d.tipo,version:d.version,estado:d.estado,hora:hh(minDeAbs(d.abs)),fecha:fechaDeAbs(s,d.abs)}));
    x.telemetria=(t.tel||[]).slice(-24).map(m=>({t:hh(minDeAbs(m.t)),vel:m.vel,aire:m.aire,nucleo:m.nucleo,gps:m.gps}));
  }
  return x;
}
function progresoViaje(t,abs){
  const a=t.plan.salidaAbs,b=t.plan.retornoAbs;
  if(abs<=t.plan.iniAbs)return 0;
  if(abs>=t.plan.finAbs)return 100;
  return Math.round(Math.min(1,Math.max(0,(abs-t.plan.iniAbs)/Math.max(1,t.plan.finAbs-t.plan.iniAbs)))*100);
}

// ---------- Indicadores principales ----------
function indicadores(s,abs,viajes){
  const T=tms(s),propios=s.vehiculos.filter(v=>v.activo&&!v.temporal);
  const ocupado=v=>T.viajes.some(t=>viajeVigente(t)&&t.vehiculo===v.id&&abs>=t.plan.iniAbs&&abs<=t.plan.finAbs);
  const disponibles=propios.filter(v=>v.estado!=='EN_TALLER'&&!ocupado(v)).length;
  const enOperacion=s.vehiculos.filter(v=>v.activo&&ocupado(v)).length;
  const activos=viajes.filter(t=>t.estado!=='PROGRAMADO').length;
  const pend=viajes.flatMap(t=>t.paradas.filter(p=>!p.retirada&&p.estado!=='ACREDITADA'));
  const riesgo=pend.filter(p=>p.dentro===false||(p.margen!==null&&p.margen<10)).length+viajes.filter(t=>t.termico.some(x=>x.estado!=='OK')).length;
  const hoy=T.viajes.flatMap(t=>t.paradas.filter(q=>q.estado==='ACREDITADA'&&q.real?.fin&&fechaDeAbs(s,q.real.fin)===s.hoy));
  const dia=T.viajes.filter(t=>t.fecha===s.hoy&&t.estado!=='CANCELADO');
  const cap=dia.reduce((a,t)=>a+(vehiculo(s,t.vehiculo)?.cargaUtil||0),0),usado=dia.reduce((a,t)=>a+(t.cargaReal||t.carga).kg,0);
  return {disponibles,enOperacion,viajesActivos:activos,enRiesgo:riesgo,completadas:hoy.length,utilizacion:cap?Math.round(usado/cap*100):0,flotaPropia:propios.length};
}

// ---------- Flota y disponibilidad por fecha ----------
function flotaV(s,abs,dias=7){
  const T=tms(s),fechas=Array.from({length:dias},(_,i)=>sumarDias(s.hoy,i));
  const vehiculos=s.vehiculos.filter(v=>v.activo||T.viajes.some(t=>t.vehiculo===v.id)).map(v=>{
    const dias_={};
    for(const f of fechas){
      const a=absDeFecha(s,f),b=a+MIN_DIA;
      const oc=intervalosOcupados(s,'VEHICULO',v.id,{desde:a,hasta:b}).map(o=>{
        const t=T.viajes.find(x=>x.id===o.viaje),c=t.cargaReal||t.carga;
        return {viaje:o.viaje,ini:hh(Math.max(o.ini,a)),fin:hh(Math.min(o.fin,b)),iniAbs:Math.max(o.ini,a),finAbs:Math.min(o.fin,b),
          uso:{peso:r1(c.kg/(v.cargaUtil||1)*100),volumen:r1(c.m3/(v.volumen||1)*100),pallets:r1(c.pallets/(v.pallets||1)*100)},carga:{cajas:c.cajas,kg:c.kg,pallets:c.pallets},entregas:t.paradas.length};
      });
      dias_[f]={ocupaciones:oc,libre:!oc.length&&v.estado!=='EN_TALLER'};
    }
    const mant=v.mantenimiento||{};
    return {id:v.id,placa:v.placa,tipo:v.tipo,marca:v.marca,modelo:v.modelo,propiedad:v.temporal?'TEMPORAL':'PROPIO',frio:!!v.frio,multitemp:(v.compartimentos||[]).length>1,
      estado:v.estado,retirado:v.estado==='RETIRADO',cap:{kg:v.cargaUtil,m3:v.volumen,pallets:v.pallets,comp:(v.compartimentos||[]).map(c=>({id:c.id,tipo:c.tipo,kg:c.kg,m3:c.m3,pallets:c.pallets,dim:c.dim,desde:c.desde||0}))},
      dimExt:v.dimExt,dimInt:v.dimInt,km:v.km,proximoServicioKm:(mant.ultimoKm||0)+(mant.intervaloKm||10000),combustiblePct:v.combustible?Math.round(v.combustible.nivelL/v.combustible.tanqueL*100):null,
      competencia:v.competencia,dias:dias_};
  });
  return {fechas,vehiculos};
}

// ---------- Personal ----------
function personalV(s,abs){
  const T=tms(s),m=minDeAbs(abs);
  const estado=(r,tipo)=>{
    if(!r.activo)return 'RETIRADO';
    if(ausente(r,s.hoy))return 'AUSENTE';
    const oc=intervalosOcupados(s,tipo,r.id).find(o=>abs>=o.ini&&abs<=o.fin);
    if(oc)return 'EN_VIAJE';
    if(r.temporal)return 'DISPONIBLE';
    return m>=r.desde&&m<r.hasta?'DISPONIBLE':'FUERA_TURNO';
  };
  const fila=(r,tipo)=>{
    const oc=intervalosOcupados(s,tipo,r.id).filter(o=>fechaDeAbs(s,o.ini)===s.hoy);
    return {id:r.id,nombre:r.nombre,temporal:!!r.temporal,estado:estado(r,tipo),turno:r.temporal?'A demanda':`${hh(r.desde)}–${hh(r.hasta)}`,categoria:r.categoria||null,competencias:r.competencias||null,
      viaje:oc.find(o=>abs>=o.ini&&abs<=o.fin)?.viaje||null,viajesHoy:oc.length,horas:r1(oc.reduce((a,o)=>a+(o.fin-o.ini),0)/60),costoH:r.costoH};
  };
  return {conductores:s.conductores.filter(c=>c.activo||T.viajes.some(t=>t.conductor===c.id&&t.fecha===s.hoy)).map(c=>fila(c,'CONDUCTOR')),
    auxiliares:s.auxiliares.filter(a=>a.activo||T.viajes.some(t=>t.auxiliares.includes(a.id)&&t.fecha===s.hoy)).map(a=>fila(a,'AUXILIAR'))};
}

// ---------- Incidencias activas ----------
function incidenciasV(s,abs){
  const T=tms(s);
  const activa=i=>i.estado==='ACTIVA'||(i.hasta&&i.hasta>abs);
  return {activas:T.incidencias.filter(activa).slice(-8).reverse().map(i=>({id:i.id,tipo:i.tipo,nombre:i.nombre,grupo:i.grupo,gravedad:i.gravedad,desde:hh(minDeAbs(i.desde)),hasta:i.hasta?hh(minDeAbs(i.hasta)):null,
    ubicacion:i.ubicacion?.texto||null,punto:i.ubicacion?.p?[r5(i.ubicacion.p[0]),r5(i.ubicacion.p[1])]:null,tramos:i.afecta||i.ubicacion?.tramos||[],decision:i.decision,afectados:i.afectados||[],alternativas:i.alternativas||[],pasos:i.pasos,costos:i.costos||[]})),
    menu:tiposDisponibles(s).map(d=>({id:d.id,nombre:d.nombre,grupo:d.grupo,elegibles:d.elegibles})),total:T.incidencias.length};
}

// ---------- Historial, documentos e indicadores de BI ----------
const pct=(a,b)=>b?Math.round(a/b*1000)/10:null;
function biV(s){
  const T=tms(s),b=T.bi,fin=T.viajes.filter(t=>t.estado==='FINALIZADO'&&t.costo.efectivo);
  const ent=b.puntualidad.length,tiempo=b.puntualidad.filter(x=>x.dentro).length;
  const acre=T.viajes.flatMap(t=>t.paradas.filter(q=>q.estado==='ACREDITADA'));
  const horas=fin.reduce((a,t)=>a+(t.plan.finAbs-t.plan.iniAbs)/60,0),cajas=fin.reduce((a,t)=>a+(t.cargaReal||t.carga).cajas,0);
  const cap=fin.reduce((a,t)=>a+(vehiculo(s,t.vehiculo)?.cargaUtil||0),0),usado=fin.reduce((a,t)=>a+(t.cargaReal||t.carga).kg,0);
  const costo=fin.reduce((a,t)=>a+t.costo.efectivo.total,0),kmT=fin.reduce((a,t)=>a+t.plan.km,0),comb=fin.reduce((a,t)=>a+(t.costo.efectivo.combustibleL||0),0);
  const inc=T.incidencias.length,mttr=s.vehiculos.filter(v=>v.mttrH&&!v.temporal).map(v=>v.mttrH),mtbf=s.vehiculos.filter(v=>v.mtbfH&&!v.temporal).map(v=>v.mtbfH);
  const medio=l=>l.length?r1(l.reduce((a,x)=>a+x,0)/l.length):null;
  return {entregas:ent,puntualidad:pct(tiempo,ent),otif:pct(acre.filter(q=>q.real?.dentro).length,acre.length||null),utilizacion:pct(usado,cap),
    productividad:horas?r1(cajas/horas):null,costoPorEntrega:ent?r1(costo/ent):null,costoPorKm:kmT?Math.round(costo/kmT*100)/100:null,combustibleL100:kmT?r1(comb/kmT*100):null,
    kmVacioPct:pct(b.kmVacio,b.kmTotal),termico:pct(b.termico.filter(x=>x.cumple).length,b.termico.length||null),incidencias:inc,incidenciasPor100:fin.length?r1(inc/fin.length*100):null,
    mtbfH:medio(mtbf),mttrH:medio(mttr),etaErrorMin:b.eta.length?r1(b.eta.reduce((a,x)=>a+x.errorMin,0)/b.eta.length):null,viajesCerrados:fin.length};
}
function historialV(s){
  const T=tms(s);
  return {viajes:T.viajes.filter(t=>t.estado==='FINALIZADO'||t.estado==='CANCELADO').slice(-14).reverse().map(t=>({id:t.id,fecha:t.fecha,estado:t.estado,vehiculo:t.vehiculo,conductor:t.conductor,paradas:t.paradas.length,km:r1(t.plan.km),
      puntual:t.paradas.every(q=>q.estado!=='ACREDITADA'||q.real?.dentro),costo:t.costo.efectivo?.total??t.costo.previsto.total,temporal:t.contratos.length>0,incidencias:(T.incidencias||[]).filter(i=>i.viaje===t.id).length})),
    documentos:T.documentos.slice(-60).reverse().map(d=>({id:d.id,tipo:d.tipo,viaje:d.viaje,version:d.version,estado:d.estado,hora:hh(minDeAbs(d.abs)),fecha:fechaDeAbs(s,d.abs),entrega:d.entrega,sintetico:true,nota:d.nota,abrir:d.tipo==='GRE'?(d.datos?.guia||d.id):d.id,cliente:d.datos?.cliente||null})),
    cotizaciones:(T.cotizaciones||[]).slice(-8).reverse()};
}

// ---------- Red vial con el estado del tráfico ----------
function redV(s,abs){
  const ev=tms(s).eventosVia;
  return {fuente:RED.geometriaReal?'OSM':'ACADEMICA',nodos:Object.values(RED.nodos).map(n=>({id:n.id,nombre:n.nombre,p:[r5(n.p[0]),r5(n.p[1])]})),
    tramos:RED.aristas.map(e=>{const st=estadoTramo(e,abs,ev);return {id:e.id,nombre:e.nombre,tipo:e.tipo,geom:puntos(e.geom),trafico:traficoDeTramo(s,e.id,st.cerrada?'Cerrada':semaforo(st.factor*factorHora(abs%MIN_DIA,e.tipo))),cerrada:st.cerrada};})};
}

// ---------- Seguimiento de cada pedido (lo que el cliente espera ver avanzar) ----------
function pedidosV(s,viajes){
  const lista=[];
  for(const t of viajes)for(const q of t.paradas){
    if(q.retirada)continue;
    lista.push({id:q.id,n:q.n,caso:q.caso,cliente:q.cliente,viaje:t.id,placa:t.vehiculo.placa,etapa:q.etapa,texto:ETAPAS[q.etapa],eta:q.fin,ventana:q.ventana,dentro:q.dentro,margen:q.margen,estado:q.estado});
  }
  return lista;
}

export function vistaA5(s,{ahora}={}){
  const abs=absDe(s),T=tms(s);
  const todos=T.viajes.filter(viajeVigente).map(t=>viajeV(s,t,abs));
  const hoy=T.viajes.filter(t=>t.fecha===s.hoy&&t.estado==='FINALIZADO').slice(-6).map(t=>viajeV(s,t,abs,{detalle:false}));
  const viajes=[...todos,...hoy];
  const resumen=viajes.filter(t=>viajeVigente(T.viajes.find(x=>x.id===t.id)));
  return {
    abs,reloj:{fecha:s.hoy,hora:hh(minDeAbs(abs))},
    kpi:indicadores(s,abs,viajes.filter(t=>t.estado!=='FINALIZADO')),
    viajes,pedidos:pedidosV(s,resumen),
    flota:flotaV(s,abs),personal:personalV(s,abs),incidencias:incidenciasV(s,abs),historial:historialV(s),bi:biV(s),red:redV(s,abs),
    cfg:{palletCajas:PALLET_CAJAS,etapas:ETAPAS},
    planta:{nombre:'Planta Huachipa',p:nodo(PLANTA_NODO).p},
    clientes:s.clientes.map(c=>{
      // Punto real de entrega: el que el cliente marcó en el mapa para su pedido abierto, el de su ficha o, si no tiene, el de su nodo en la red.
      const d=[...s.casos].reverse().find(k=>k.cliente===c.id&&k.estado==='ABIERTO'&&k.destino?.punto)?.destino;
      return {id:c.id,nombre:c.nombre,direccion:d?.direccion||c.direccion,ventana:c.ventana,punto:d?.punto||c.punto||nodo(ID_NODO_CLIENTE[c.id]||'ATE')?.p||null,mapa:d?.mapa||c.mapa||null};
    }),
    conexion:{fuentes:estadoFuentes(s,abs),clima:T.clima.lluvia?'LLUVIA':'DESPEJADO',red:RED.geometriaReal?'REAL':'ACADEMICA'},
    huella:`${abs}|${estadoFuentes(s,abs).map(f=>f.estado[0]).join('')}|${T.viajes.map(t=>`${t.id}${t.estado}${t.version}${t.cursor}`).join()}|${T.incidencias.length}|${T.documentos.length}`
  };
}
