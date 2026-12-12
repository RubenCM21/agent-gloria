// A3 Abastecimiento · Cadena de acopio de leche cruda: ganaderos → centros de acopio → cisternas isotérmicas → inspección en planta → tanques de Huachipa.
// Todo pasa en el tiempo del reloj global (recojo 04:00–09:00, 60 min de inspección en planta, 24 h máximo de permanencia) y deja trazabilidad por lote.
// La leche no es un stock ilimitado: llega en viajes, se acaba, vence, se puede rechazar y se puede reforzar con un proveedor externo de emergencia.
import {registrar,siguienteId,exigir,fd,sumarDias,suma} from './base.js';
import {absDe,absDeFecha,fechaDeAbs,hhmm,MIN_DIA} from './reloj.js';
import {agendar,alLlegar,fuenteDeEventos} from './wes.js';
import {mulberry} from './azar.js';
import {ACOPIO,RECETAS,VEH_CFG} from './planta_cfg.js';
import {contratar} from './terceros.js';
import {ganchosVeh} from './veh_ganchos.js';

export const AUTO_ACOPIO='Agente de Abastecimiento';
const r1=x=>Math.round(x*10)/10,r0=Math.round;
const hm=txt=>{const [h,m]=txt.split(':').map(Number);return h*60+m;};
// Una cisterna reemplazada conserva el código del puesto (slot): los viajes programados con el código anterior pasan a la unidad nueva.
const cisDe=(A,id)=>A.cisternas.find(x=>x.id===id&&x.estado!=='RETIRADA')||A.cisternas.find(x=>x.slot===id&&x.estado!=='RETIRADA')||A.cisternas.find(x=>x.id===id)||null;
const LPC=prod=>RECETAS[prod].componentes.find(c=>c.material==='MAT-LECHE').porCaja;

// Sorteos propios del acopio (semilla y contador aparte): la leche no mueve la secuencia de sorteos de Calidad ni la de los conteos.
function u(s){
  const A=acopio(s);A.n=(A.n||0)+1;
  return mulberry((((s.azar?.semilla??s.politicas?.semilla??20261215)^0x9e3779b1)+Math.imul(A.n,2246822519))>>>0)();
}

// ---------- Estado ----------
export function acopio(s){
  if(s.acopio)return s.acopio;
  const base=absDeFecha(s,s.hoy,0);
  // La planta amanece con la leche del primer viaje de hoy: 4 800 L que llegaron a las 05:00, ya inspeccionados, y que duran 24 h.
  const ini=[{id:'LC-INI-1',litros:3000,tanque:'TQ-LC-1',origen:'CIS-01',ganaderos:['GAN-01','GAN-02','GAN-03'],llegadaAbs:base+300,liberaAbs:base+360,estado:'APTO'},
    {id:'LC-INI-2',litros:1800,tanque:'TQ-LC-2',origen:'CIS-02',ganaderos:['GAN-04','GAN-05'],llegadaAbs:base+305,liberaAbs:base+365,estado:'APTO'}];
  for(const l of ini)l.venceAbs=l.llegadaAbs+ACOPIO.permanenciaMaxH*60;
  s.acopio={n:0,tanques:ACOPIO.tanques.map(t=>({id:t.id,nombre:t.nombre,capacidadL:t.capacidadL})),lotes:ini,
    centros:ACOPIO.centros.map(c=>({id:c.id,nombre:c.nombre,lotes:[]})),viajes:[],recojos:[],mermas:[],incidencias:[],programados:[],
    cisternas:ACOPIO.cisternas.map(c=>({id:c.id,estado:'OPERATIVA',km:0,horas:0,ultimoPrev:0,intervaloKm:10000,desde:null})),externas:[],totales:{recogido:0,recibido:0,rechazado:0,vencido:0,consumido:0,externo:0}};
  return s.acopio;
}
const capacidadTanques=s=>suma(acopio(s).tanques,t=>t.capacidadL);
export const centro=(s,id)=>acopio(s).centros.find(c=>c.id===id);

// ---------- Consultas ----------
export const lecheApta=s=>suma(acopio(s).lotes.filter(l=>l.estado==='APTO'),l=>l.litros);
export const lecheEnInspeccion=s=>suma(acopio(s).viajes.filter(v=>v.estado==='EN_INSPECCION'),v=>v.litros);
export const lecheEnCentros=s=>suma(acopio(s).centros,c=>suma(c.lotes,l=>l.litros));
export const espacioLibre=s=>Math.max(0,capacidadTanques(s)-lecheApta(s)-lecheEnInspeccion(s));
export const viajesEnCamino=s=>acopio(s).viajes.filter(v=>['PROGRAMADO','EN_RUTA','EN_INSPECCION'].includes(v.estado));
// Sincroniza el material «Leche cruda» con lo que realmente hay en los tanques.
export function sincronizarLeche(s){const m=s.materiales.find(x=>x.id==='MAT-LECHE');if(m)m.stock=lecheApta(s);return m?.stock;}

// Leche que habrá disponible hasta un instante: lo que hay apto más los viajes que se liberan antes (menos lo que vence antes).
export function lecheProyectada(s,hastaAbs){
  const A=acopio(s),ahora=absDe(s);
  const apta=suma(A.lotes.filter(l=>l.estado==='APTO'&&l.venceAbs>Math.min(hastaAbs,ahora+1)),l=>l.litros);
  const vienen=suma(viajesEnCamino(s).filter(v=>v.liberaAbs<=hastaAbs),v=>v.litros);
  return apta+vienen;
}
// Litros que se pueden usar entre dos instantes (para que Planeamiento sepa si una orden tiene leche): lo apto que no vence antes + lo que llega.
export function lechePara(s,desdeAbs,hastaAbs){
  const A=acopio(s),utilizable=A.lotes.filter(l=>l.estado==='APTO').reduce((t,l)=>t+l.litros,0);
  const vienen=suma(viajesEnCamino(s).filter(v=>v.liberaAbs<=hastaAbs),v=>v.litros);
  return utilizable+vienen;
}
// Suministro esperado de un día futuro: lo que contratan los ganaderos por su factor medio, limitado por el transporte y por el espacio.
export function suministroEsperado(s){
  const gan=suma(ACOPIO.ganaderos,g=>g.capacidadDiariaL)*0.93,transporte=ACOPIO.cisternas.length*ACOPIO.viajesPorCisternaDia*ACOPIO.cisternas[0].capacidadL;
  return Math.floor(Math.min(gan,transporte));
}
export const minimoContratado=()=>suma(ACOPIO.ganaderos,g=>Number((g.contrato.match(/mínimo ([\d\s]+)/)||[0,'0'])[1].replace(/\s/g,''))||0);

// ---------- Consumo ----------
// La planta usa primero la leche más antigua (FIFO). Devuelve cuánto pudo dar y de qué lotes salió, para la trazabilidad del lote producido.
export function consumirLeche(s,litros,{ref=null}={}){
  const A=acopio(s);let falta=litros;const usos=[];
  for(const l of A.lotes.filter(x=>x.estado==='APTO').sort((a,b)=>a.llegadaAbs-b.llegadaAbs||a.id.localeCompare(b.id))){
    if(falta<=1e-9)break;
    const n=Math.min(falta,l.litros);l.litros=r1(l.litros-n);falta-=n;usos.push({lote:l.id,litros:r1(n)});
    if(l.litros<=0.0001)l.estado='AGOTADO';
  }
  A.lotes=A.lotes.filter(l=>l.estado!=='AGOTADO'||l.litros>0);
  A.lotes=A.lotes.filter(l=>l.estado!=='AGOTADO');
  const dado=r1(litros-Math.max(0,falta));A.totales.consumido=r1(A.totales.consumido+dado);
  sincronizarLeche(s);
  return {dado,faltante:Math.max(0,r1(falta)),usos,ref};
}

// ---------- Programa del día ----------
// Cuánto necesita la planta ese día: la leche de las órdenes programadas (con margen para la merma y la variación diaria), no menos que lo contratado ni más que el transporte.
export function necesidadDia(s,fecha){
  let L=0;
  for(const pl of s.plan.filter(x=>x.fecha===fecha&&x.estado==='PROGRAMADO')){
    const peg=suma(s.reservas.filter(r=>r.estado==='ACTIVA'&&r.plan===pl.id),r=>r.cajas)+(pl.comprometido||0);
    const cajas=pl.iniciada?(pl.q||0):Math.max(pl.cantidad??0,peg);L+=Math.max(0,cajas*LPC(pl.producto)-(pl.consumido?.['MAT-LECHE']||0));
  }
  return Math.ceil(L*ACOPIO.margen);
}
export function volumenObjetivo(s,fecha){
  return Math.max(minimoContratado(),Math.min(suministroEsperado(s),necesidadDia(s,fecha)));
}

// Crea el programa de un día: recojos de cada ganadero, salida de cada cisterna y su llegada. Los litros reales se sortean al recoger.
export function programarDia(s,fecha){
  const A=acopio(s);
  if(A.programados.includes(fecha))return false;
  A.programados.push(fecha);A.programados=A.programados.slice(-14);
  const base=absDeFecha(s,fecha,0),ahora=absDe(s);
  const objetivo=volumenObjetivo(s,fecha),capTotal=suma(ACOPIO.ganaderos,g=>g.capacidadDiariaL);
  const plan={fecha,objetivo,recojos:[],viajes:[]};
  for(const g of ACOPIO.ganaderos){
    const parte=objetivo*g.capacidadDiariaL/capTotal,tope=g.capacidadDiariaL;
    const objG=Math.min(tope,Math.max(r0(parte),r0(Number((g.contrato.match(/mínimo ([\d\s]+)/)||[0,'0'])[1].replace(/\s/g,''))||0)));
    for(const [run,share,delta] of [[1,0.6,0],[2,0.4,135]]){
      const t=base+hm(g.recojo)+delta;
      if(t<ahora-1e-6)continue;
      plan.recojos.push({ganadero:g.id,run,t,objetivo:Math.round(objG*share)});
      agendar(s,t,'ACOPIO_RECOJO',{fecha,ganadero:g.id,run,objetivo:Math.round(objG*share),menor:true});
    }
  }
  for(const cis of ACOPIO.cisternas){
    const km=ACOPIO.distanciaKm[cis.centro],viaje=Math.round(km/ACOPIO.velocidadKmh*60);
    for(const [n,sale] of [[1,base+hm('05:45')],[2,base+hm('07:30')]]){
      if(sale<ahora-1e-6)continue;
      const v={id:`VC-${fecha.replace(/-/g,'')}-${cis.id.slice(-2)}-${n}`,fecha,cisterna:cis.id,centro:cis.centro,n,saleAbs:sale,llegaAbs:sale+viaje,liberaAbs:sale+viaje+ACOPIO.inspeccionPlantaMin,
        litros:0,estado:'PROGRAMADO',lotes:[],origen:'PROPIO',km,viajeMin:viaje};
      A.viajes.push(v);plan.viajes.push(v.id);
      agendar(s,sale,'ACOPIO_SALE',{viaje:v.id,menor:true});
    }
  }
  A.plan=A.plan||{};A.plan[fecha]=plan;
  const claves=Object.keys(A.plan).sort();for(const k of claves.slice(0,-7))delete A.plan[k];
  registrar(s,{agente:'A3',para:'A4',nivel:'ejecuta',actor:AUTO_ACOPIO,titulo:`Acopio del ${fd(s,fecha)}: se pide ${objetivo.toLocaleString('es-PE')} L a los 6 ganaderos`,
    detalle:'Recojo desde las 04:15, salida de las cisternas a las 05:45 y a las 07:30, inspección de 60 min en planta.',regla:'ABA-10 El acopio se programa cada día según la leche que necesitan las órdenes (con margen para la merma y la variación diaria) y no menos de lo contratado.',
    datos:[['Necesidad de las órdenes',`${necesidadDia(s,fecha).toLocaleString('es-PE')} L`,'PP'],['Contratado mínimo',`${minimoContratado().toLocaleString('es-PE')} L`,'Contratos'],['Capacidad de los tanques',`${capacidadTanques(s).toLocaleString('es-PE')} L`,'Planta']]});
  return true;
}
// Programa hoy y mañana (y lo que falte): se llama cada día y al empezar.
export function asegurarAcopio(s){
  let c=false;
  for(let k=0;k<=1;k++)c=programarDia(s,sumarDias(s.hoy,k))||c;
  return c;
}

// ---------- Eventos ----------
// Reducciones de oferta provocadas (ganadero con suministro insuficiente, centro sin leche): multiplican lo que entrega cada ganadero en esas fechas.
export const factorOferta=(A,g,fecha)=>(A.reducciones||[]).filter(r=>r.desde<=fecha&&r.hasta>=fecha&&(r.ganadero?r.ganadero===g.id:r.centro?r.centro===g.centro:true)).reduce((f,r)=>f*r.factor,1);
// Parte de la oferta de un día que se pierde por esas reducciones (según la capacidad de cada ganadero): sirve para anticipar el faltante.
export function fraccionPerdida(A,fecha){
  const cap=suma(ACOPIO.ganaderos,g=>g.capacidadDiariaL);
  return cap?suma(ACOPIO.ganaderos,g=>g.capacidadDiariaL*(1-factorOferta(A,g,fecha)))/cap:0;
}
alLlegar('ACOPIO_RECOJO',(s,ev)=>{
  const A=acopio(s),g=ACOPIO.ganaderos.find(x=>x.id===ev.ganadero),c=centro(s,g.centro);
  const noEntrega=u(s)<ACOPIO.probNoEntrega,factor=ACOPIO.factorMin+u(s)*(1-ACOPIO.factorMin);
  const litros=noEntrega?0:Math.max(0,Math.min(r0(ev.objetivo*factor*factorOferta(A,g,ev.fecha)),g.capacidadDiariaL));
  const rec={id:`RC-${ev.fecha.replace(/-/g,'')}-${g.id.slice(-2)}-${ev.run}`,fecha:ev.fecha,ganadero:g.id,centro:g.centro,run:ev.run,litros,hora:hhmm(ev.t),abs:ev.t,estado:'RECOGIDO',temp:r1(3.4+u(s)*1.8),antibiotico:'Negativo'};
  if(!litros){rec.estado='SIN_ENTREGA';rec.nota='El ganadero no entregó: se cubre con el resto y con el mínimo contratado de los demás.';}
  else{
    // Control previo en el centro: temperatura ≤ 6 °C y prueba de antibióticos. Un lote que no pasa no se carga.
    if(u(s)<0.015){rec.estado='RECHAZADO_CENTRO';rec.antibiotico='Positivo';A.totales.rechazado+=litros;}
    else{c.lotes.push({id:rec.id,litros,ganadero:g.id,recogidoAbs:ev.t,temp:rec.temp});A.totales.recogido+=litros;rec.estado='EN_CENTRO';}
  }
  // Si el recolector del centro está en taller, el recojo se hace con uno temporal contratado (una vez por centro y vuelta).
  const recId=ACOPIO.recolectores.find(r=>r.centro===g.centro)?.id,dispRec=recId&&ganchosVeh.disponible?ganchosVeh.disponible(s,recId,ev.t,ev.t+30):{ok:true};
  if(!dispRec.ok){
    rec.recolector='TEMPORAL';rec.nota=`${rec.nota?rec.nota+' ':''}${dispRec.motivo}: recojo con recolector temporal.`;
    const k=`${g.centro}:${ev.fecha}:${ev.run}`;A.recTemp=A.recTemp||{};
    if(!A.recTemp[k]){A.recTemp[k]=true;contratar(s,{tarifa:'RECOLECTOR_TEMP',cantidad:1,agente:'A3',motivo:`${dispRec.motivo}: recojo de ${centro(s,g.centro).nombre} el ${ev.fecha}, vuelta ${ev.run}`,detalle:'Abastecimiento contrata un recolector isotérmico temporal para no perder la leche del centro.'});}
  }
  A.recojos.push(rec);if(A.recojos.length>120)A.recojos.splice(0,A.recojos.length-120);
  if(rec.estado==='RECHAZADO_CENTRO')registrar(s,{agente:'A3',para:'QM',nivel:'alerta',actor:AUTO_ACOPIO,titulo:`${g.nombre}: ${litros.toLocaleString('es-PE')} L rechazados en el control previo`,detalle:'Prueba de antibióticos positiva en el centro de acopio: no se carga y se avisa al ganadero.',regla:'ABA-11 El control previo en el centro evita transportar leche que la planta rechazaría.'});
});

alLlegar('ACOPIO_SALE',(s,ev)=>{
  const A=acopio(s),v=A.viajes.find(x=>x.id===ev.viaje);
  if(!v||v.estado!=='PROGRAMADO')return;
  const cis=cisDe(A,v.cisterna),c=centro(s,v.centro);
  if(cis.estado!=='OPERATIVA'){
    v.estado='CANCELADO';v.motivo=`${cis.id} no está operativa (${cis.estado.toLowerCase().replace('_',' ')})`;
    registrar(s,{agente:'A3',para:'A2',nivel:'alerta',actor:AUTO_ACOPIO,titulo:`Viaje ${v.id} cancelado: ${v.motivo}`,detalle:'Abastecimiento reasigna la leche del centro a la otra cisterna si le queda un viaje; si no, busca leche externa.',regla:'ABA-12 Si una cisterna no puede salir, la leche no se pierde: se reasigna o se refuerza con un proveedor externo.'});
    reasignarViaje(s,v);return;
  }
  const libre=espacioLibre(s);let cupo=Math.min(3000,libre);const lotes=[];let cargado=0;
  for(const l of c.lotes.sort((a,b)=>a.recogidoAbs-b.recogidoAbs)){
    if(cupo<=0)break;const n=Math.min(l.litros,cupo);if(n<=0)continue;
    lotes.push({lote:l.id,ganadero:l.ganadero,litros:n,recogidoAbs:l.recogidoAbs,temp:l.temp});l.litros-=n;cupo-=n;cargado+=n;
  }
  c.lotes=c.lotes.filter(l=>l.litros>0);
  v.litros=r0(cargado);v.lotes=lotes;v.estado=cargado>0?'EN_RUTA':'SIN_CARGA';
  cis.km+=v.km*2;cis.horas+=v.viajeMin*2/60;
  if(!cargado){v.estado='SIN_CARGA';return;}
  if(libre<Math.min(3000,c.lotes.reduce((t,l)=>t+l.litros,0)+cargado)){
    A.incidencias.push({fecha:s.hoy,hora:hhmm(ev.t),tipo:'TANQUES_LLENOS',detalle:`Los tanques solo tenían ${r0(libre).toLocaleString('es-PE')} L libres: el resto queda en ${c.nombre} (máximo 24 h).`});
    registrar(s,{agente:'A3',para:'A2',nivel:'alerta',actor:AUTO_ACOPIO,titulo:`Capacidad de almacenamiento insuficiente: ${v.id} sale con ${v.litros.toLocaleString('es-PE')} L`,detalle:'Abastecimiento reduce la carga al espacio libre de los tanques y pide a Planeamiento programar producción que use la leche.',regla:'ABA-13 No se recibe más leche de la que caben los tanques; el centro la guarda hasta 24 h.'});
  }
  agendar(s,v.llegaAbs,'ACOPIO_LLEGA',{viaje:v.id,menor:true});
});

alLlegar('ACOPIO_LLEGA',(s,ev)=>{
  const A=acopio(s),v=A.viajes.find(x=>x.id===ev.viaje);
  if(!v||v.estado!=='EN_RUTA'||ev.t<v.llegaAbs-1e-6)return;
  v.estado='EN_INSPECCION';v.llegadaHora=hhmm(ev.t);
  agendar(s,v.liberaAbs,'ACOPIO_LIBERA',{viaje:v.id});
  registrar(s,{agente:'QM',para:'A3',nivel:'ejecuta',actor:'Agente de Calidad',titulo:`${v.cisterna} llega con ${v.litros.toLocaleString('es-PE')} L: inspección de ${ACOPIO.inspeccionPlantaMin} min`,detalle:'Temperatura, acidez, prueba de antibióticos y sólidos. Hasta que termine, la leche no se usa.',regla:'CAL-10 Toda la leche se inspecciona al llegar a la planta (60 min); no entra a producción sin resultado.'});
});

alLlegar('ACOPIO_LIBERA',(s,ev)=>{
  const A=acopio(s),v=A.viajes.find(x=>x.id===ev.viaje);
  if(!v||v.estado!=='EN_INSPECCION')return;
  const falla=v.origen==='PROPIO'&&u(s)<0.01;
  if(falla){
    v.estado='RECHAZADO';v.motivo='No pasó la inspección de la planta (acidez fuera de rango)';A.totales.rechazado+=v.litros;
    A.mermas.push({fecha:fechaDeAbs(s,ev.t),hora:hhmm(ev.t),viaje:v.id,litros:v.litros,motivo:v.motivo,costo:r0(v.litros*1.62)});
    registrar(s,{agente:'QM',para:'A3',nivel:'alerta',actor:'Agente de Calidad',titulo:`${v.id} rechazada: ${v.litros.toLocaleString('es-PE')} L no entran al tanque`,detalle:`${v.motivo}. Abastecimiento pide leche externa si Planeamiento la necesita.`,regla:'CAL-10 La leche rechazada no se usa ni se paga; se reclama al proveedor.'});
    return;
  }
  const tanques=A.tanques.map(t=>({t,uso:suma(A.lotes.filter(l=>l.tanque===t.id&&l.estado==='APTO'),l=>l.litros)})).sort((a,b)=>(a.t.capacidadL-a.uso)-(b.t.capacidadL-b.uso)).reverse();
  let falta=v.litros;const ids=[];
  for(const x of tanques){
    const cab=Math.max(0,x.t.capacidadL-x.uso),n=Math.min(falta,cab);if(n<=0)continue;
    const id=`LC-${v.id.slice(3)}-${x.t.id.slice(-1)}`;
    A.lotes.push({id,litros:r0(n),tanque:x.t.id,origen:v.cisterna,viaje:v.id,ganaderos:[...new Set(v.lotes.map(l=>l.ganadero))],llegadaAbs:v.llegaAbs,liberaAbs:ev.t,venceAbs:v.llegaAbs+ACOPIO.permanenciaMaxH*60,estado:'APTO',temp:r1(suma(v.lotes,l=>l.temp*l.litros)/Math.max(1,v.litros))});
    ids.push(id);falta-=n;agendar(s,v.llegaAbs+ACOPIO.permanenciaMaxH*60,'ACOPIO_VENCE',{lote:id,menor:true});
  }
  if(falta>0.5){v.excedente=r0(falta);A.mermas.push({fecha:fechaDeAbs(s,ev.t),hora:hhmm(ev.t),viaje:v.id,litros:r0(falta),motivo:'Sin lugar en los tanques',costo:r0(falta*1.62)});}
  v.estado='RECIBIDO';v.lotesTanque=ids;A.totales.recibido+=v.litros-(v.excedente||0);
  sincronizarLeche(s);
  registrar(s,{agente:'QM',para:'A3',nivel:'ejecuta',actor:'Agente de Calidad',titulo:`${v.id} liberada: ${(v.litros-(v.excedente||0)).toLocaleString('es-PE')} L aptos en ${[...new Set(ids.map(i=>i.slice(-1)))].map(n=>`TQ-LC-${n}`).join(' y ')}`,
    detalle:`Vence a las ${hhmm(v.llegaAbs)} de mañana (24 h desde su llegada). Trazable hasta ${[...new Set(v.lotes.map(l=>l.ganadero))].join(', ')}.${v.excedente?` ${v.excedente} L no cupieron.`:''}`,regla:'CAL-10 La leche liberada pasa a los tanques; Producción la usa primero la más antigua.',
    datos:[['Cisterna',v.cisterna,'Acopio'],['Centro',v.centro,'Acopio'],['Llegada',v.llegadaHora,'Reloj']]});
});

alLlegar('ACOPIO_VENCE',(s,ev)=>{
  const A=acopio(s),l=A.lotes.find(x=>x.id===ev.lote);
  if(!l||l.estado!=='APTO')return;
  if(l.litros>0.5){
    A.mermas.push({fecha:fechaDeAbs(s,ev.t),hora:hhmm(ev.t),lote:l.id,litros:r0(l.litros),motivo:'Venció su permanencia de 24 h',costo:r0(l.litros*1.62)});
    A.totales.vencido+=l.litros;
    registrar(s,{agente:'QM',para:'A3',nivel:'alerta',actor:'Agente de Calidad',titulo:`Se descartan ${r0(l.litros).toLocaleString('es-PE')} L de ${l.id}: 24 h cumplidas`,detalle:'La leche que no se procesó dentro de las 24 h no se usa. Planeamiento recibe el aviso para ajustar el siguiente acopio.',regla:'CAL-10 La leche no permanece más de 24 h en la planta.'});
  }
  A.lotes=A.lotes.filter(x=>x.id!==ev.lote);sincronizarLeche(s);
});

// Una cisterna que no puede salir: el viaje se reasigna a la otra cisterna si todavía le queda uno ese día; si no, se cubre con leche externa.
function reasignarViaje(s,v){
  const A=acopio(s),c=centro(s,v.centro);
  const litros=suma(c.lotes,l=>l.litros);
  if(litros<=0)return;
  // La leche que ya llevan otros viajes programados del mismo centro no necesita un viaje más.
  const cubierto=3000*A.viajes.filter(x=>x!==v&&x.centro===v.centro&&x.fecha===v.fecha&&x.estado==='PROGRAMADO'&&x.saleAbs>=absDe(s)).length;
  if(litros<=cubierto)return;
  const propia=cisDe(A,v.cisterna),otra=A.cisternas.find(x=>x.id!==v.cisterna&&x!==propia&&(x.slot||x.id)!==(propia?.slot||propia?.id)&&x.estado==='OPERATIVA'&&!x.temporal);
  if(otra){
    // La otra cisterna sale cuando termina todo lo que ya tiene programado o en camino: una cisterna no hace dos viajes a la vez.
    const ocupadaHasta=A.viajes.filter(x=>x.cisterna===otra.id&&x.fecha===v.fecha&&['PROGRAMADO','EN_RUTA'].includes(x.estado)).reduce((m,x)=>Math.max(m,x.saleAbs+2*(x.viajeMin||0)+15),0);
    const sale=Math.max(absDe(s)+15,ocupadaHasta);
    if(sale<absDeFecha(s,v.fecha,hm('09:30'))){
      const km=ACOPIO.distanciaKm[v.centro],min=Math.round(km/ACOPIO.velocidadKmh*60);
      const nv={id:`${v.id}-R`,fecha:v.fecha,cisterna:otra.id,centro:v.centro,n:v.n+10,saleAbs:sale,llegaAbs:sale+min,liberaAbs:sale+min+ACOPIO.inspeccionPlantaMin,litros:0,estado:'PROGRAMADO',lotes:[],origen:'PROPIO',km,viajeMin:min,reasignado:v.id};
      A.viajes.push(nv);agendar(s,sale,'ACOPIO_SALE',{viaje:nv.id,menor:true});
      registrar(s,{agente:'A3',para:'A2',nivel:'ejecuta',actor:AUTO_ACOPIO,titulo:`Reasigna la leche de ${centro(s,v.centro).nombre} a ${otra.id}`,detalle:`Sale a las ${hhmm(sale)}; la leche sigue dentro de sus 24 h.`,regla:'ABA-12 Si una cisterna no puede salir, la leche no se pierde.'});
      return;
    }
  }
  // Sin otra cisterna propia: se evalúa contratar una temporal si la leche en espera vale más que el servicio.
  if(contratarCisternaTemporal(s,v,litros))return;
  const prog=suma(viajesEnCamino(s).filter(x=>x.fecha===v.fecha),x=>x.litros);
  A.incidencias.push({fecha:s.hoy,hora:hhmm(absDe(s)),tipo:'SIN_CISTERNA',detalle:`${v.id} no pudo reasignarse; ${r0(litros).toLocaleString('es-PE')} L quedan en el centro (programado: ${prog} L).`});
}

// Cisterna temporal: la contrata Abastecimiento dentro de su tarifa cuando la leche del centro vale más que el servicio.
function contratarCisternaTemporal(s,v,litros){
  const A=acopio(s),km=ACOPIO.distanciaKm[v.centro],min=Math.round(km/ACOPIO.velocidadKmh*60);
  const sale=Math.max(absDe(s)+VEH_CFG.cisternaTemporal.movilizacionMin,v.saleAbs);
  if(sale>=absDeFecha(s,v.fecha,hm('13:00'))||litros*1.62<650*1.18)return false;
  const id=`CIS-TMP-${String((A.temp=(A.temp||0)+1)).padStart(2,'0')}`;
  A.cisternas.push({id,estado:'OPERATIVA',km:0,horas:0,ultimoPrev:0,intervaloKm:10000,desde:null,temporal:true,propiedad:'TERCERIZADO',nombre:'Cisterna isotérmica temporal (contratada)',slot:null});
  const nv={id:`${v.id}-T`,fecha:v.fecha,cisterna:id,centro:v.centro,n:v.n+20,saleAbs:sale,llegaAbs:sale+min,liberaAbs:sale+min+ACOPIO.inspeccionPlantaMin,litros:0,estado:'PROGRAMADO',lotes:[],origen:'PROPIO',km,viajeMin:min,reasignado:v.id,temporal:true};
  A.viajes.push(nv);agendar(s,sale,'ACOPIO_SALE',{viaje:nv.id,menor:true});
  const g=contratar(s,{tarifa:'CISTERNA_TEMP',cantidad:1,agente:'A3',motivo:`${v.cisterna} no disponible: la leche de ${centro(s,v.centro).nombre} sale en una cisterna temporal`,detalle:`${r0(litros).toLocaleString('es-PE')} L en espera; sale a las ${hhmm(sale)}.`});
  registrar(s,{agente:'A3',para:'A2',nivel:'ejecuta',actor:AUTO_ACOPIO,titulo:`Contrata ${id} para la leche de ${centro(s,v.centro).nombre}`,detalle:`No hay otra cisterna propia: se contrata una temporal (${g.id}, S/ ${g.total.toLocaleString('es-PE')}). Sale a las ${hhmm(sale)} y la leche sigue dentro de sus 24 h.`,
    regla:'ABA-12 Si una cisterna no puede salir, la leche no se pierde: se usa otra propia o se contrata una temporal.',datos:[['Cisterna',id,'Proveedor (sintético)'],['Gasto',g.id,'Finanzas'],['Leche en espera',`${r0(litros).toLocaleString('es-PE')} L`,'Centro de acopio']]});
  return true;
}
// Una cisterna averiada en ruta: la leche a bordo pasa a otra cisterna en el lugar y la llegada se retrasa por el transbordo.
function rescatarViaje(s,v,motivo){
  const A=acopio(s),mov=VEH_CFG.cisternaTemporal.movilizacionMin,otra=A.cisternas.find(x=>x.estado==='OPERATIVA'&&x.id!==v.cisterna&&(x.slot||x.id)!==(cisDe(A,v.cisterna)?.slot||v.cisterna)&&!x.temporal);
  let por,costo=null;
  const demora=Math.round(otra?Math.min(mov,60):mov);
  if(otra)por=`${otra.id} sale a recibir la leche`;
  else{costo=contratar(s,{tarifa:'CISTERNA_TEMP',cantidad:1,agente:'A3',motivo:`Rescate de la leche de ${v.id} (${motivo})`,detalle:`${r0(v.litros).toLocaleString('es-PE')} L a bordo de ${v.cisterna} averiada.`});por=`cisterna temporal contratada (${costo.id})`;}
  v.llegaAbs+=demora;v.liberaAbs+=demora;v.retraso=(v.retraso||0)+demora;v.rescate={por,demora};
  agendar(s,v.llegaAbs,'ACOPIO_LLEGA',{viaje:v.id,menor:true});
  A.incidencias.push({fecha:s.hoy,hora:hhmm(absDe(s)),tipo:'CISTERNA_AVERIADA_EN_RUTA',detalle:`${v.id}: ${por}; la llegada se retrasa ${demora} min con ${r0(v.litros).toLocaleString('es-PE')} L a bordo.`});
  registrar(s,{agente:'A3',para:'A2',nivel:'alerta',actor:AUTO_ACOPIO,titulo:`${v.cisterna} averiada en ruta con ${r0(v.litros).toLocaleString('es-PE')} L: ${por}`,detalle:`El transbordo retrasa la llegada ${demora} min; la inspección de 60 min se mantiene y la leche sigue dentro de sus 24 h.`,
    regla:'ABA-12 Si una cisterna se avería, se evalúa sustitución, reparación o contratación temporal; la leche no se pierde.'});
  return `${v.id}: ${por}, llegada +${demora} min`;
}
// Mantenimiento avisa que una cisterna no estará disponible entre ini y fin.
ganchosVeh.acopio={
  cancelar(s,cisternaId,ini,fin,motivo){
    const A=acopio(s),cis=cisDe(A,cisternaId);if(!cis)return [];
    const ahora=absDe(s),out=[];
    if(ini<=ahora)for(const v of A.viajes.filter(x=>x.estado==='EN_RUTA'&&cisDe(A,x.cisterna)===cis&&x.saleAbs<=ahora&&x.llegaAbs>ahora))out.push(rescatarViaje(s,v,motivo));
    for(const v of A.viajes.filter(x=>x.estado==='PROGRAMADO'&&cisDe(A,x.cisterna)===cis&&x.saleAbs<fin&&x.liberaAbs>ini)){
      const litros=suma(centro(s,v.centro).lotes,l=>l.litros);
      if(litros>0&&v.saleAbs<=ahora+720){v.estado='CANCELADO';v.motivo=`${cis.id} no está disponible (${motivo})`;reasignarViaje(s,v);out.push(`${v.id} se reasigna`);}
      else out.push(`${v.id} se revisa al momento de salir`);
    }
    return out.length?[`Abastecimiento: ${out.join(' · ')}.`]:[];
  }
};

// ---------- Leche externa de emergencia ----------
// Un proveedor alterno entrega leche ya inspeccionada por su propia cisterna: llega al día siguiente a las 07:30 y se inspecciona 60 min en planta.
export function comprarLecheExterna(s,{litros,fecha,motivo}){
  const A=acopio(s),prov=s.proveedores.find(p=>p.id==='PRV-LEC-02');
  exigir(prov&&prov.estado==='HABILITADO','No hay proveedor externo de leche habilitado.');
  const q=Math.min(prov.capacidad,Math.max(500,Math.ceil(litros/100)*100));
  exigir(q<=espacioLibre(s)+8000,'No hay dónde recibir tanta leche externa.');
  const dia=fecha||sumarDias(s.hoy,1);let llega=absDeFecha(s,dia,hm('07:30'));
  if(llega<=absDe(s)+60)llega=absDe(s)+180;   // si ya pasó la hora habitual, el proveedor llega en 3 h
  exigir(fechaDeAbs(s,llega)===dia,'La leche externa de hoy ya no llega a tiempo: pídela para mañana.');
  const precio=r1(1.7*(1+(prov.sobreprecio||0.18)));
  const v={id:`VX-${dia.replace(/-/g,'')}-${String(A.externas.length+1).padStart(2,'0')}`,fecha:dia,cisterna:'EXT-LEC',centro:null,n:9,saleAbs:llega-60,llegaAbs:llega,liberaAbs:llega+ACOPIO.inspeccionPlantaMin,litros:q,estado:'EN_RUTA',lotes:[{lote:'EXT',ganadero:prov.id,litros:q,recogidoAbs:llega-120,temp:4.8}],origen:'EXTERNO',km:0,viajeMin:60,precio,costo:r0(q*precio)};
  A.viajes.push(v);A.externas.push(v.id);A.totales.externo+=q;
  agendar(s,llega,'ACOPIO_LLEGA',{viaje:v.id,menor:true});
  registrar(s,{agente:'A3',para:'A2',nivel:'ejecuta',actor:AUTO_ACOPIO,titulo:`Leche externa de emergencia: ${q.toLocaleString('es-PE')} L de ${prov.nombre} para el ${fd(s,dia)}`,detalle:`${motivo||'La leche propia no alcanza.'} Precio S/ ${precio} por litro (S/ ${v.costo.toLocaleString('es-PE')}), con el mismo control de 60 min.`,regla:'ABA-14 Si el acopio propio no cubre las órdenes, se compra leche externa dentro del límite delegado.',
    datos:[['Proveedor',prov.nombre,'Proveedores'],['Llegada',`${fd(s,dia)} 07:30`,'Proveedor'],['Costo',`S/ ${v.costo.toLocaleString('es-PE')}`,'Contrato (sintético)']]});
  return v;
}

// Leche con la que cuentan las órdenes de un día hasta una hora: lo apto que sigue vivo a las 06:00 más lo que llega de los viajes de ese día.
export function lecheDisponibleDia(s,dia,finAbs){
  const A=acopio(s),ini=Math.max(absDe(s),absDeFecha(s,dia,360));
  const apta=suma(A.lotes.filter(l=>l.estado==='APTO'&&l.venceAbs>ini),l=>l.litros);
  const plan=A.plan?.[dia],porViaje=Math.min(3000,Math.round((plan?.objetivo||suministroEsperado(s))*(1-fraccionPerdida(A,dia))/4));
  const viajes=suma(A.viajes.filter(v=>v.fecha===dia&&['PROGRAMADO','EN_RUTA','EN_INSPECCION'].includes(v.estado)&&v.liberaAbs<=finAbs),v=>v.litros>0?v.litros:porViaje);
  return apta+viajes;
}
// Si la leche que se proyecta no alcanza para las órdenes de hoy y mañana, compra la diferencia a un proveedor externo (dentro del límite delegado).
export function revisarCoberturaLeche(s){
  let cambio=false;const A=acopio(s);
  for(let k=0;k<=1;k++){
    const dia=sumarDias(s.hoy,k),necesidad=necesidadDia(s,dia);
    if(!necesidad)continue;
    const fin=absDeFecha(s,dia,14*60);if(fin<=absDe(s))continue;
    // Se revisa de nuevo cuando llegan los viajes reales: si un ganadero entregó menos (o no entregó), se compra lo que falta, no solo una vez al día.
    const tiene=lecheDisponibleDia(s,dia,fin);
    if(tiene<necesidad*0.98&&necesidad-tiene>=300){
      try{comprarLecheExterna(s,{litros:necesidad-tiene,fecha:dia,motivo:`Las órdenes del ${fd(s,dia)} necesitan ${necesidad.toLocaleString('es-PE')} L y se proyectan ${r0(tiene).toLocaleString('es-PE')} L.`});cambio=true;}
      catch(e){if(e.name!=='ReglaError')throw e;}
    }
  }
  return cambio;
}

// Cuando entra un viaje o cambia el día, el material «Leche cruda» se mantiene en línea con los tanques.
export function acopioAutomatico(s){
  let c=asegurarAcopio(s);
  sincronizarLeche(s);
  return c;
}
fuenteDeEventos(()=>null);

// ---------- Vista ----------
export function vistaAcopio(s){
  const A=acopio(s),ahora=absDe(s),cap=capacidadTanques(s),apta=lecheApta(s);
  const tanques=A.tanques.map(t=>{const lotes=A.lotes.filter(l=>l.tanque===t.id&&l.estado==='APTO').sort((a,b)=>a.llegadaAbs-b.llegadaAbs);const v=suma(lotes,l=>l.litros);
    return {id:t.id,nombre:t.nombre,capacidadL:t.capacidadL,litros:r0(v),pct:Math.round(v/t.capacidadL*100),temperatura:lotes[0]?.temp??4,lotes:lotes.map(l=>({id:l.id,litros:r0(l.litros),origen:l.origen,ganaderos:l.ganaderos,llegada:`${fechaDeAbs(s,l.llegadaAbs)} ${hhmm(l.llegadaAbs)}`,vence:`${fechaDeAbs(s,l.venceAbs)} ${hhmm(l.venceAbs)}`,minRestantes:Math.max(0,l.venceAbs-ahora)}))};});
  const centros=ACOPIO.centros.map(c=>{const st=centro(s,c.id);const v=suma(st.lotes,l=>l.litros);return {id:c.id,nombre:c.nombre,punto:c.punto,litros:r0(v),capacidadL:c.almacenamientoL,pct:Math.round(v/c.almacenamientoL*100),temperatura:c.temperatura,
    ganaderos:ACOPIO.ganaderos.filter(g=>g.centro===c.id).map(g=>({id:g.id,nombre:g.nombre,capacidadDiariaL:g.capacidadDiariaL,precio:g.precio,recojo:g.recojo,punto:g.punto,contrato:g.contrato}))};});
  const viajes=A.viajes.filter(v=>v.fecha===s.hoy||v.fecha===sumarDias(s.hoy,1)).sort((a,b)=>a.saleAbs-b.saleAbs).map(v=>({id:v.id,fecha:v.fecha,cisterna:v.cisterna,centro:v.centro,litros:v.litros,estado:v.estado,sale:hhmm(v.saleAbs),llega:hhmm(v.llegaAbs),libera:hhmm(v.liberaAbs),origen:v.origen,motivo:v.motivo||null,costo:v.costo||null,
    progreso:v.estado==='EN_RUTA'?Math.max(0,Math.min(1,(ahora-v.saleAbs)/Math.max(1,v.llegaAbs-v.saleAbs))):v.estado==='EN_INSPECCION'||v.estado==='RECIBIDO'?1:0}));
  const sem=ACOPIO.ventana,min=((ahora%MIN_DIA)+MIN_DIA)%MIN_DIA,enVentana=min>=sem[0]&&min<=sem[1];
  const plan=A.plan?.[s.hoy]||null,manana=A.plan?.[sumarDias(s.hoy,1)]||null;
  return {tanques,centros,viajes,cisternas:A.cisternas.map(c=>({...c,datos:ACOPIO.cisternas.find(x=>x.id===(c.slot||c.id))||{id:c.id,nombre:c.nombre||c.id,capacidadL:3000,costoKm:3.4,centro:null}})),
    totales:{aptaL:r0(apta),capacidadL:cap,pct:Math.round(apta/cap*100),enInspeccionL:r0(lecheEnInspeccion(s)),enCentrosL:r0(lecheEnCentros(s)),espacioLibreL:r0(espacioLibre(s))},
    ventana:{texto:'04:00–09:00',activa:enVentana},reglas:{inspeccionMin:ACOPIO.inspeccionPlantaMin,permanenciaH:ACOPIO.permanenciaMaxH},
    hoy:plan?{objetivo:plan.objetivo,necesidad:necesidadDia(s,s.hoy)}:null,manana:manana?{objetivo:manana.objetivo,necesidad:necesidadDia(s,sumarDias(s.hoy,1))}:null,
    mermas:A.mermas.slice(-8).reverse(),incidencias:A.incidencias.slice(-6).reverse(),recojos:A.recojos.slice(-12).reverse(),externas:A.externas.length,totales2:A.totales,ganaderosTodos:ACOPIO.ganaderos};
}
