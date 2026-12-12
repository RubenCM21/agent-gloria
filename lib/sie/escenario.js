// Escenario operativo fijo del Centro SIE.
// Los demás clientes NO piden al azar: la empresa ya está en marcha con sus clientes, pedidos en distintas etapas, órdenes de producción,
// lotes, camiones con carga, facturas y cobros. Ese estado se arma una vez con el propio motor (un guion fijo, sin sorteos de pedidos),
// se guarda comprimido y se carga siempre igual. Cada día real el escenario «se corre» al día de hoy: todas las fechas avanzan en
// bloques de 7 días (así los fines de semana siguen siendo fines de semana) y el reloj arranca en la hora real de Lima.
import zlib from 'node:zlib';
import fs from 'node:fs';
import {sumarDias,esHabil,hoyLima,siguienteHabil,diasEntre,siguienteId} from './base.js';
import {VERSION} from './maestro.js';
import {nuevaSesion,avanzarReloj} from './orquestador.js';
import {activarActividad,perfilesDe,CLIENTE_REAL} from './actividad.js';
import {agendar} from './wes.js';
import {quitarEntrega,asignarEntrega} from './tms_viaje.js';
import {crearOP} from './aps.js';
import {atp} from './planeamiento.js';
import {sincronizarWMS} from './wms.js';
import {absDeFecha,MIN_DIA,hhmm,horaAbs} from './reloj.js';
import {reservadoEnPlan,balanceMateriales} from './planeamiento.js';
import {proponerCompra} from './compras.js';
import {cronograma} from './mes.js';
import {RUTAS,RECETAS,velocidadLinea,arranqueLineaMin} from './planta_cfg.js';

export const SEMILLA_ESCENARIO=20261215;
// Día de referencia de cada día de la semana (0 = domingo): febrero de 2027, sin feriados cercanos.
export const REFERENCIAS={0:'2027-02-21',1:'2027-02-15',2:'2027-02-16',3:'2027-02-17',4:'2027-02-18',5:'2027-02-19',6:'2027-02-20'};
export const dowDe=iso=>new Date(iso+'T12:00:00Z').getUTCDay();
const archivoDe=(dow)=>new URL(`../../data/escenario/base-${dow}.json.gz`,import.meta.url);

const habilMas=(iso,n)=>{let f=iso,paso=n<0?-1:1;for(let i=0;i<Math.abs(n);){f=sumarDias(f,paso);if(esHabil(f))i++;}return f;};
function mulberry(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}

// ---------- El guion de pedidos (fijo: la misma tabla en cada armado) ----------
// Cada día hábil llegan entre 4 y 6 pedidos de los clientes habituales; sus entregas caen entre 1 y 6 días hábiles después.
// Los pedidos de los últimos días quedan en cada etapa: cotizados, confirmados, en producción, en almacén, cargados, entregados, facturados y cobrados.
export function guionDePedidos(s,T){
  const r=mulberry(1234567),perfiles=perfilesDe(s);
  const clientes=s.clientes.filter(c=>c.id!==CLIENTE_REAL&&c.estado==='HABILITADO');
  const pick=lista=>lista[Math.floor(r()*lista.length)];
  const pesos=p=>{const t=Object.values(p).reduce((a,b)=>a+b,0);let x=r()*t;for(const [k,v] of Object.entries(p)){x-=v;if(x<=0)return k;}return Object.keys(p)[0];};
  const ESCALA={'PRD-001':2,'PRD-002':0.7,'PRD-003':1.2};
  const lista=[],porDia={};let rot=0;
  // Todos los pedidos del guion llegan ANTES de hoy: así nada consume el stock disponible durante el día y la prueba con La Alameda da lo mismo a cualquier hora.
  for(let d=-10;d<=-1;d++){
    const dia=habilMas(T,d);
    const n=d>=-5?5+Math.floor(r()*2):3+Math.floor(r()*3);   // los últimos días traen más pedidos: sus entregas cubren los 10 días siguientes
    for(let i=0;i<n;i++){
      const cl=clientes[(rot++*5+d+20)%clientes.length],p=perfiles[cl.id];
      const nLineas=r()<0.6?1:r()<0.7?2:3,usados=[],lineas=[];
      for(let k=0;k<nLineas;k++){
        const rest=Object.fromEntries(Object.entries(p.productos).filter(([x])=>!usados.includes(x)));
        if(!Object.keys(rest).length)break;
        const id=pesos(rest);usados.push(id);
        const [a,b]=p.cajas,reparto=nLineas===1?1:nLineas===2?0.7:0.55;
        const cajas=Math.max(p.paso,Math.round((a+(b-a)*r())*(ESCALA[id]??1)*reparto/p.paso)*p.paso);
        lineas.push({producto:id,cajas});
      }
      if(!lineas.length)continue;
      // Los pedidos recientes reparten sus entregas en los días hábiles de los próximos 10 días: cada uno va al día que menos entregas tiene.
      let entrega;
      if(d>=-5){const dias=[...Array(9)].map((_,k)=>habilMas(T,k+1)).filter(x=>x<=sumarDias(T,10));entrega=dias.reduce((m,x)=>(porDia[x]||0)<(porDia[m]||0)?x:m,dias[(rot*7)%dias.length]);}
      else entrega=habilMas(dia,1+Math.floor(r()*8));
      // La fresca es perecible y se fabrica 1 o 2 días antes de entregarse: su pedido no se entrega más de 4 días hábiles después de pedirse.
      // (los pedidos recientes sí pueden entregarse más adelante: su fresca se fabrica 1 o 2 días antes, en la OP del cliente de esa fecha).
      if(d<-1&&lineas.some(l=>l.producto==='PRD-003')&&entrega>habilMas(dia,4)){entrega=habilMas(dia,4);if(entrega===T)entrega=habilMas(T,1);}
      while(entrega===T||(porDia[entrega]||0)>=4)entrega=habilMas(entrega,1);   // nada se entrega «hoy» (lo pendiente queda desde mañana) y hay a lo más 4 entregas por día
      porDia[entrega]=(porDia[entrega]||0)+1;
      const contado=cl.linea<12000||r()<(p.pago.CONTADO||0)/100;   // las líneas chicas pagan al contado: así no hay abonos previos que esperar
      const hora=480+Math.floor((i+1)*540/(n+1))+Math.floor(r()*20);
      lista.push({dia,hora,ev:{cliente:cl.id,lineas,fecha:entrega,pago:contado?'CONTADO':'CREDITO',canal:'Ejecutivo',descuento:r()<0.2?3:0,respuesta:'ACEPTA',demora:60+Math.floor(r()*180)}});
    }
  }
  // Pedidos «ancla»: cada camión de la flota sale con carga en los primeros días (seco chico, seco mediano, refrigerado y multitemperatura).
  const ANCLAS=[
    {d:1,cliente:'CLI-SW-008',lineas:[{producto:'PRD-001',cajas:280}]},
    {d:1,cliente:'CLI-AM-004',lineas:[{producto:'PRD-001',cajas:120},{producto:'PRD-003',cajas:90}]},
    {d:1,cliente:'CLI-SC-012',lineas:[{producto:'PRD-003',cajas:150}]},
    {d:1,cliente:'CLI-CA-007',lineas:[{producto:'PRD-001',cajas:200}]},
    {d:1,cliente:'CLI-BU-005',lineas:[{producto:'PRD-001',cajas:80}]},
    {d:2,cliente:'CLI-SW-008',lineas:[{producto:'PRD-001',cajas:260},{producto:'PRD-002',cajas:40}]},
    {d:2,cliente:'CLI-AM-004',lineas:[{producto:'PRD-003',cajas:130}]},
    {d:2,cliente:'CLI-DG-009',lineas:[{producto:'PRD-001',cajas:210}]},
    {d:2,cliente:'CLI-TV-013',lineas:[{producto:'PRD-001',cajas:70},{producto:'PRD-003',cajas:60}]}
  ];
  ANCLAS.forEach((a,i)=>{
    const entrega=habilMas(T,a.d),cl=clientes.find(c=>c.id===a.cliente);if(!cl)return;
    lista.push({dia:habilMas(T,-2+(i%2)),hora:540+i*17,ev:{cliente:cl.id,lineas:a.lineas,fecha:entrega,pago:cl.linea>=30000?'CREDITO':'CONTADO',canal:'Ejecutivo',descuento:0,respuesta:'ACEPTA',demora:90+i*10}});
  });
  return lista;
}

// ---------- Producción de todos los días: cada línea tiene su orden programada, con cantidades que respetan la leche disponible (12 000 L al día) ----------
export const PRODUCCION_DIARIA=[['PRD-001',400],['PRD-003',170],['PRD-002',85]];
function programarProduccion(s,T){
  const fin=sumarDias(T,10);          // la operación se ve de hoy a 10 días
  for(let f=s.hoy;f<=fin;f=sumarDias(f,1)){
    if(!esHabil(f))continue;
    if(f>sumarDias(T,-7)&&f<T)continue;     // la última semana no suma stock: lo que se pide se cubre con las órdenes de hoy en adelante
    for(const [producto,cantidad] of PRODUCCION_DIARIA){
      const linea=s.productos.find(p=>p.id===producto).linea;
      if(s.plan.some(x=>x.linea===linea&&x.fecha===f&&x.estado==='PROGRAMADO'))continue;
      // Empieza cuando ya llegó y se liberó la leche del acopio (no a las 06:00, cuando los tanques aún esperan las cisternas).
      crearOP(s,{producto,fecha:f,cantidad,tipo:'ADICIONAL',inicioAbs:absDeFecha(s,f,PLAN24.inicio[linea]),justificacion:'Plan base de producción: cada línea trabaja todos los días hábiles.'});
    }
  }
}

// ---------- Stock fijo: lo disponible (sin reservar) arranca siempre igual ----------
// El resto del almacén es mercadería reservada para los pedidos de los próximos días; por eso nunca aparece como disponible.
export const STOCK_DISPONIBLE={'PRD-001':250,'PRD-002':300,'PRD-003':90};
function fijarStock(s,metas=STOCK_DISPONIBLE){
  for(const [producto,meta] of Object.entries(metas)){
    let dif=meta-atp(s,producto,s.hoy).disponible;
    if(!dif)continue;
    const libres=atp(s,producto,s.hoy).lotes.filter(x=>x.libre>0).map(x=>s.lotes.find(l=>l.id===x.id)).filter(Boolean).reverse();
    if(dif<0){
      for(const l of libres){const q=Math.min(-dif,atp(s,producto,s.hoy).lotes.find(x=>x.id===l.id).libre);l.cajas-=q;dif+=q;if(dif>=0)break;}
    }else{
      if(libres[0])libres[0].cajas+=dif;
      else{
        const base=s.lotes.filter(x=>x.producto===producto&&x.estado==='LIBERADO').at(-1);
        if(base){
          const n=siguienteId(s,'LT-AJ',3),prod=sumarDias(s.hoy,-1);
          s.lotes.push({...structuredClone(base),id:`${n}`,cajas:dif,producido:prod,vence:sumarDias(prod,s.productos.find(p=>p.id===producto).vidaUtil),origen:'Saldo del día anterior',consumos:[],lotesLeche:[],historial:[{fecha:prod,estado:'LIBERADO',detalle:'Lote del día anterior, liberado'}]});
        }
      }
    }
  }
  sincronizarWMS(s);
}

// El saldo inicial parte con lo mismo que debe haber disponible: lo demás de cada día sale de la producción de las órdenes programadas.
function reducirSaldoInicial(s){
  for(const [producto,meta] of Object.entries(STOCK_DISPONIBLE)){
    let resto=meta;
    for(const l of s.lotes.filter(x=>x.producto===producto&&x.estado==='LIBERADO').sort((a,b)=>String(a.vence).localeCompare(String(b.vence)))){
      const q=Math.min(l.cajas,resto);l.cajas=q;resto-=q;
    }
    s.lotes=s.lotes.filter(l=>l.cajas>0||l.producto!==producto);
  }
  if(s.wms){const ids=new Set(s.lotes.map(l=>l.id));s.wms.palets=s.wms.palets.filter(p=>ids.has(p.lote));}
}

// ---------- Plan de producción de 24 horas ----------
// La planta trabaja las 24 horas. Primero se fijan las OP de los pedidos de clientes (cantidad exacta reservada y hora fija) y después, en los huecos
// que quedan en cada línea, Planeamiento pone OP LIBRES: no están reservadas para nadie y las toma el primer pedido que las necesite.
// La cantidad de una OP libre sale del tiempo del hueco (velocidad de la línea y arranque) y de la leche que queda en el día. La fresca, perecible,
// tiene a lo más una OP libre por semana y con poca cantidad (menos que la de UHT y la de evaporada).
// Las OP libres empiezan mañana: hoy solo corren las OP de clientes, así el stock disponible de hoy no cambia con la hora.
export const PLAN24={
  inicio:{'L-UHT':8*60+30,'L-FRE':8*60+45,'L-EVA':9*60+30},   // primera OP de cada día: cuando ya llegó y se liberó la leche del acopio
  holguraMin:30,              // entre una OP y la siguiente de la misma línea, además de la limpieza CIP
  finAntesMin:90,             // una OP libre termina al menos 90 min (más su CIP) antes de la primera OP del día siguiente
  ultimoInicioMin:23*60,      // ninguna OP libre empieza después de las 23:00 (la leche del día sigue vigente)
  finClientesMin:20*60,       // las OP de clientes terminan a más tardar a las 20:00: el lote se libera antes de que cierre el almacén
  lecheDiaMax:9500,           // litros por día de producción que se programan (el acopio trae hasta ~12 000 L con 10 % de margen)
  libresDesde:8,diasLibres:10,multiplo:10   // pedidos, OP de clientes y entregas cubren los 10 días siguientes; las OP libres van solo del día 8 al 10
};
const LPC=id=>RECETAS[id].componentes.find(c=>c.material==='MAT-LECHE').porCaja;
const paradaHoras=(s,linea,fecha)=>s.paradas.filter(x=>x.linea===linea&&x.fecha===fecha&&x.estado!=='ANULADA').reduce((a,x)=>a+x.horas,0);
const horasPara=(linea,q,paradaH)=>Math.ceil((arranqueLineaMin(linea)/60+q/velocidadLinea(linea)+paradaH)*4)/4;
export function programar24h(s,T){
  const H=d=>absDeFecha(s,d,0),cip=l=>RUTAS[l].cipMin,P=PLAN24;
  const peg=pl=>(pl.comprometido||0)+reservadoEnPlan(s,pl.id);
  const futura=pl=>pl.estado==='PROGRAMADO'&&!pl.iniciada&&!pl.maquila&&pl.fecha>=T;
  // 0) Las entregas desde pasado mañana que hoy salían del almacén se fabrican el día anterior en una OP del cliente: así hay pedidos, OP y entregas en
  //    todos los días siguientes, el producto sale fresco y lo que se libera del almacén lo recorta fijarStock (el disponible sigue fijo).
  // Leche por día de producción: se lleva la cuenta para no pasar del tope (si el día anterior ya está lleno, se fabrica uno o dos días antes).
  // Y cajas por línea y día: lo del cliente debe quedar terminado y liberado antes del cierre del almacén (22:00) para prepararlo a tiempo.
  const litrosDia={},cajasLinea={};
  const capLinea=l=>Math.floor(((PLAN24.finClientesMin-PLAN24.inicio[l])/60-arranqueLineaMin(l)/60)*velocidadLinea(l));
  for(const x of s.plan.filter(x=>x.estado==='PROGRAMADO'&&!x.maquila&&x.fecha>=T)){const q=(x.comprometido||0)+reservadoEnPlan(s,x.id);litrosDia[x.fecha]=(litrosDia[x.fecha]||0)+q*LPC(x.producto);cajasLinea[`${x.linea}|${x.fecha}`]=(cajasLinea[`${x.linea}|${x.fecha}`]||0)+q;}
  for(const c of s.casos.filter(x=>x.estado==='ABIERTO'&&x.pedido))for(const e of c.entregas||[]){
    if(e.estado!=='PENDIENTE'||e.preparacion||e.fecha<sumarDias(T,2))continue;
    for(const r of s.reservas.filter(x=>x.estado==='ACTIVA'&&x.caso===c.id&&x.entrega===e.n&&(x.lote||(x.plan&&s.plan.find(p=>p.id===x.plan&&!p.iniciada&&p.fecha<sumarDias(e.fecha,-1)))))){
      const linea=s.productos.find(p=>p.id===r.producto).linea,L=r.cajas*LPC(r.producto);
      const maxDias=s.productos.find(p=>p.id===r.producto).vidaMinPct?3:4;
      const f=[...Array(maxDias)].map((_,k)=>sumarDias(e.fecha,-(k+1))).find(d=>d>T&&(litrosDia[d]||0)+L<=PLAN24.lecheDiaMax&&(cajasLinea[`${linea}|${d}`]||0)+r.cajas<=capLinea(linea));
      if(!f)continue;
      const viejo=r.plan&&s.plan.find(p=>p.id===r.plan);if(viejo&&viejo.fecha>=f)continue;
      if(viejo){litrosDia[viejo.fecha]=(litrosDia[viejo.fecha]||0)-L;cajasLinea[`${linea}|${viejo.fecha}`]-=r.cajas;}
      litrosDia[f]=(litrosDia[f]||0)+L;cajasLinea[`${linea}|${f}`]=(cajasLinea[`${linea}|${f}`]||0)+r.cajas;
      let pl=s.plan.find(x=>x.estado==='PROGRAMADO'&&!x.iniciada&&!x.maquila&&x.producto===r.producto&&x.fecha===f&&x.tipo!=='LIBRE');
      if(!pl)pl=crearOP(s,{producto:r.producto,fecha:f,cantidad:0,tipo:'PEDIDO',justificacion:`OP de pedidos de clientes: se fabrica el día anterior a la entrega (${linea}).`});
      r.lote=null;r.plan=pl.id;r.desdePlan=null;
    }
  }
  // 1) Las órdenes futuras sin ningún pedido no son de clientes: salen del plan (sus huecos los llenan las OP libres).
  s.plan=s.plan.filter(pl=>!(futura(pl)&&peg(pl)<=0));
  const clientes=s.plan.filter(futura);
  const ultimo=clientes.reduce((m,pl)=>pl.fecha>m?pl.fecha:m,sumarDias(T,P.diasLibres));
  const libreDesde={},leche={};   // libreDesde[linea|fecha]: desde cuándo la línea queda libre ese día
  const fijar=(pl,ini,q,motivo)=>{
    const paradaH=paradaHoras(s,pl.linea,pl.fecha);
    Object.assign(pl,{cantidad:q,fija:true,inicioAbs:ini,horas:horasPara(pl.linea,q,paradaH),extraHoras:0});
    const c=cronograma(s,pl,{Q:q,paradaMin:paradaH*60});
    (pl.versiones||(pl.versiones=[])).push({version:(pl.version=(pl.version||1)+1),fecha:s.hoy,hora:hhmm(s.min??0),cambio:motivo,por:'Agente de Planeamiento y producción',
      detalle:`Corre de ${horaAbs(s,c.inicio)} a ${horaAbs(s,c.fin)} (${q} cajas).`});
    libreDesde[`${pl.linea}|${pl.fecha}`]=c.fin+cip(pl.linea)+P.holguraMin;
    leche[pl.fecha]=(leche[pl.fecha]||0)+q*LPC(pl.producto);
    return c;
  };
  // 2) OP de pedidos de clientes: cantidad exacta (lo reservado) y hora fija dentro del día.
  for(let d=T;d<=ultimo;d=sumarDias(d,1))for(const linea of Object.keys(P.inicio)){
    for(const pl of clientes.filter(x=>x.linea===linea&&x.fecha===d).sort((a,b)=>a.id.localeCompare(b.id))){
      const ini=Math.max(H(d)+P.inicio[linea],libreDesde[`${linea}|${d}`]||0);
      pl.tipo='PEDIDO';
      fijar(pl,ini,peg(pl),'Plan de 24 h: OP reservada para pedidos de clientes, con su cantidad exacta y hora fija');
    }
  }
  // 3) OP libres en los huecos de los días 8 a 10 (los 7 primeros días solo tienen OP de clientes). La fresca libre va una sola vez: el día con más leche sobrante.
  const sobra=k=>Math.max(0,P.lecheDiaMax-(leche[sumarDias(T,k)]||0));
  let diaFresca=P.libresDesde;for(let k=P.libresDesde+1;k<=P.diasLibres;k++)if(sobra(k)>sobra(diaFresca))diaFresca=k;
  for(let k=P.libresDesde;k<=P.diasLibres;k++){
    const d=sumarDias(T,k),resto=sobra(k),mitad=resto/2;
    const red=x=>Math.max(0,Math.floor(x/P.multiplo)*P.multiplo);
    let qU=red(mitad/LPC('PRD-001')),qE=red(mitad/LPC('PRD-002')),qF=0;
    if(k===diaFresca&&Math.min(qU,qE)>=2*P.multiplo){
      qF=Math.max(P.multiplo,red(Math.min(qU,qE)/2));          // poca cantidad: la mitad de la menor de las otras dos
      qU=red((mitad-qF*LPC('PRD-003'))/LPC('PRD-001'));
      if(qF>=Math.min(qU,qE))qF=Math.max(0,red(Math.min(qU,qE)-P.multiplo));
    }
    for(const [producto,q0] of [['PRD-001',qU],['PRD-002',qE],['PRD-003',qF]]){
      if(q0<P.multiplo)continue;
      const linea=s.productos.find(p=>p.id===producto).linea,v=velocidadLinea(linea),paradaH=paradaHoras(s,linea,d);
      const ini=Math.max(H(d)+P.inicio[linea],libreDesde[`${linea}|${d}`]||0);
      if(ini>H(d)+P.ultimoInicioMin)continue;
      const limite=H(sumarDias(d,1))+P.inicio[linea]-cip(linea)-P.finAntesMin;
      const porTiempo=red(((limite-ini)/60-arranqueLineaMin(linea)/60-paradaH)*v);
      const q=Math.min(q0,porTiempo);
      if(q<P.multiplo)continue;
      const fin=ini+horasPara(linea,q,paradaH)*60;
      const pl=crearOP(s,{producto,fecha:d,cantidad:q,tipo:'LIBRE',inicioAbs:ini,fija:true,horas:horasPara(linea,q,paradaH),
        justificacion:`OP libre: Planeamiento llena el hueco de la ${linea.replace('L-','línea ')} desde las ${hhmm(ini)}. No está reservada para ningún pedido; la toma el primer pedido que la necesite.`});
      fijar(pl,ini,q,'Plan de 24 h: OP libre en el hueco de la línea');
      void fin;
    }
  }
  // 4) Abastecimiento compra a tiempo los insumos que las OP libres necesitan (envases, cajas, etiquetas): sin eso la OP haría menos de lo que ofrece.
  for(let i=0;i<20;i++){
    const bal=balanceMateriales(s);
    const corta=s.plan.filter(x=>x.fija&&x.estado==='PROGRAMADO'&&!x.iniciada).sort((a,b)=>(a.inicioAbs??0)-(b.inicioAbs??0))
      .find(x=>{const m=bal.get(x.id);return m&&m.porMaterial<x.cantidad&&m.limitante&&m.limitante!=='MAT-LECHE';});
    if(!corta)break;
    const m=bal.get(corta.id),mat=s.materiales.find(x=>x.id===m.limitante),porCaja=RECETAS[corta.producto].componentes.find(c=>c.material===mat.id).porCaja;
    const falta=Math.ceil((corta.cantidad-m.porMaterial)*porCaja),q=Math.max(mat.loteCompra||0,Math.ceil(falta/(mat.loteCompra||1))*(mat.loteCompra||1));
    // Si una compra ya no llegaría a tiempo, el escenario parte con ese insumo en almacén (como una compra que llegó antes de hoy).
    if(corta.fecha<sumarDias(s.hoy,(mat.plazoDias||5)+1)){mat.stock+=q;continue;}
    try{proponerCompra(s,{material:mat.id,cantidad:q,complemento:true},{actor:'Agente de Abastecimiento'});}catch(e){if(e?.name!=='ReglaError')throw e;break;}
  }
  s.plan24={desde:T,hasta:sumarDias(T,P.diasLibres),libresDesde:sumarDias(T,P.libresDesde),version:2};
}

// ---------- Armado con el motor ----------
export function construirEscenario(T){
  const inicio=habilMas(T,-11);
  const s=nuevaSesion('libre',{auto:false,hoy:inicio,sinDeudaInicial:true});
  activarActividad(s,{semilla:SEMILLA_ESCENARIO,config:{solicitudesPorDiaHabil:0}});
  s.base={guion:true,referencia:T,version:VERSION};
  reducirSaldoInicial(s);
  programarProduccion(s,T);
  for(const o of guionDePedidos(s,T))agendar(s,absDeFecha(s,o.dia,o.hora),'SIM_SOLICITUD',{ev:o.ev});
  while(s.hoy<T){
    avanzarReloj(s,MIN_DIA-(s.min??0));
  }
  programar24h(s,T);
  fijarStock(s);
  return s;
}

// ---------- Mover todas las fechas de un estado (bloques de 7 días) ----------
const MESES=['ene','feb','mar','abr','may','jun','jul','ago','set','oct','nov','dic'];
const RE_ISO=/\b(\d{4})-(\d{2})-(\d{2})\b/g;
const RE_CORTA=/\b(dom|lun|mar|mié|jue|vie|sáb) (\d{1,2}) (ene|feb|mar|abr|may|jun|jul|ago|set|oct|nov|dic)\b/g;
export function moverFechas(estado,dias,referencia){
  if(!dias)return estado;
  const ref=Date.parse(referencia+'T12:00:00Z'),ms=dias*86400000;
  const iso=f=>new Date(Date.parse(f+'T12:00:00Z')+ms).toISOString().slice(0,10);
  const texto=t=>t.replace(RE_ISO,(m)=>{const x=new Date(m+'T12:00:00Z');return Number.isNaN(x.getTime())?m:iso(m);})
    .replace(RE_CORTA,(m,dd,d,mes)=>{
      const m0=MESES.indexOf(mes);let mejor=null;
      for(const y of [new Date(ref).getUTCFullYear()-1,new Date(ref).getUTCFullYear(),new Date(ref).getUTCFullYear()+1]){
        const f=Date.UTC(y,m0,Number(d),12);if(mejor===null||Math.abs(f-ref)<Math.abs(mejor-ref))mejor=f;
      }
      const n=new Date(mejor+ms);return `${dd} ${n.getUTCDate()} ${MESES[n.getUTCMonth()]}`;
    });
  const rec=v=>{
    if(typeof v==='string')return v.length>=8?texto(v):v;
    if(Array.isArray(v)){for(let i=0;i<v.length;i++)v[i]=rec(v[i]);return v;}
    if(v&&typeof v==='object'){
      for(const k of Object.keys(v)){
        const nk=/\d{4}-\d{2}-\d{2}/.test(k)?texto(k):k;
        const val=rec(v[k]);
        if(nk!==k){delete v[k];v[nk]=val;}else v[k]=val;
      }
    }
    return v;
  };
  return rec(estado);
}

// ---------- Archivos guardados (uno por día de la semana) ----------
export function guardarEscenario(dow,s){
  const ruta=archivoDe(dow);
  fs.mkdirSync(new URL('.',ruta),{recursive:true});
  fs.writeFileSync(ruta,zlib.gzipSync(JSON.stringify(s),{level:9}));
}
const cache=new Map();
function leerBase(dow){
  if(cache.has(dow))return cache.get(dow);
  let s=null;
  try{s=JSON.parse(zlib.gunzipSync(fs.readFileSync(archivoDe(dow))).toString('utf8'));}catch{s=null;}
  if(s&&s.version!==VERSION)s=null;
  cache.set(dow,s);return s;
}
export const hayEscenarioGuardado=(dow)=>!!leerBase(dow);

// Minutos desde medianoche, hora de Lima.
export const minutoLima=(ahora=new Date())=>{
  const p=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Lima',hour:'2-digit',minute:'2-digit',hour12:false}).formatToParts(ahora);
  return Number(p.find(x=>x.type==='hour').value)%24*60+Number(p.find(x=>x.type==='minute').value);
};

// El escenario de hoy: el guardado para este día de la semana, corrido a la fecha real, con el reloj en la hora real.
export function escenarioOperativo({hoy=hoyLima(),minuto=minutoLima()}={}){
  const dow=dowDe(hoy);
  let s=structuredClone(leerBase(dow)||construirEscenario(REFERENCIAS[dow]));
  const dias=diasEntre(s.base.referencia,hoy);
  moverFechas(s,dias,s.base.referencia);
  s.base={...s.base,diaReal:hoy,movido:dias};
  moverEntregasDeFeriados(s);
  s.reloj={corriendo:true,vel:1,ultimaReal:null};   // el reloj corre en tiempo real; el usuario puede acelerarlo o adelantarlo cuando quiera
  if(minuto>0)avanzarReloj(s,minuto-(s.min??0));
  return s;
}
// El escenario se arma sobre una semana de referencia sin feriados; al correrlo a la fecha real, una entrega puede caer en feriado (p. ej. Navidad).
// Ese día no se entrega: pasa al día hábil siguiente y Transporte le busca camión ese día (con su política: consolidar o camión libre).
function moverEntregasDeFeriados(s){
  for(const c of s.casos.filter(x=>x.estado==='ABIERTO'&&x.pedido))for(const e of c.entregas||[]){
    if(!['PENDIENTE','PREPARADA','GUIA'].includes(e.estado)||esHabil(e.fecha)||e.piso)continue;
    const antes=e.fecha;
    quitarEntrega(s,c,e,'el día de entrega es feriado');
    delete e.transporte;
    // El primer día hábil con camión (si el siguiente ya está lleno, el subsiguiente, hasta 6 días).
    for(let k=0,f=e.fecha;k<6&&!e.transporte;k++){
      f=siguienteHabil(sumarDias(f,1));e.fecha=f;
      try{const t=asignarEntrega(s,c,e,{actor:'Agente de Transporte'});e.transporte={viaje:t.id,vehiculo:t.vehiculo,reservado:s.hoy};
        if(e.guia){const v=s.vehiculos.find(x=>x.id===t.vehiculo);Object.assign(e.guia,{viaje:t.id,vehiculo:t.vehiculo,placa:v?.placa||e.guia.placa,nombreVehiculo:v?.nombre||e.guia.nombreVehiculo,externo:!!v?.temporal});}
      }catch(err){if(err?.name!=='ReglaError')throw err;}
    }
    (c.promesas||[]).forEach(p=>{for(const x of p.partes||[])if(x.fecha===antes)x.fecha=e.fecha;});
  }
}

// «Reiniciar»: borra SOLO lo de La Alameda (chat, cotizaciones, pedido, sus OP, reservas, viajes, facturas y abonos). Lo demás sigue igual:
// como el escenario es fijo y determinista, se vuelve a armar el día y se adelanta el reloj hasta la misma hora simulada en que estaba la sesión.
// Así la producción, el almacén y los camiones de los otros clientes quedan exactamente donde iban, sin rastro del pedido de prueba.
export function reiniciarAlameda(previo,{hoy=hoyLima()}={}){
  const diaReal=previo?.base?.diaReal;
  if(!previo||!diaReal||diaReal!==hoy)return escenarioOperativo({hoy});
  const n=escenarioOperativo({hoy,minuto:0});
  const objetivo=diasEntre(n.d0,previo.hoy)*MIN_DIA+(previo.min??0);
  const actual=diasEntre(n.d0,n.hoy)*MIN_DIA+(n.min??0);
  if(objetivo>actual+1e-6)avanzarReloj(n,objetivo-actual);
  n.reloj={...n.reloj,...(previo.reloj||{}),ultimaReal:previo.reloj?.ultimaReal??null};
  n.puntos=previo.puntos||undefined;
  (n.migraciones||(n.migraciones=[])).push({reinicioAlameda:true,fecha:n.hoy});
  return n;
}
export {siguienteHabil};
