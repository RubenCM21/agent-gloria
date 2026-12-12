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
import {crearOP} from './aps.js';
import {atp} from './planeamiento.js';
import {sincronizarWMS} from './wms.js';
import {absDeFecha,MIN_DIA} from './reloj.js';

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
  for(let d=-10;d<=0;d++){
    const dia=habilMas(T,d);
    const n=d===0?5:3+Math.floor(r()*3);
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
      let entrega=d>=-5?habilMas(T,1+(rot%8)):habilMas(dia,1+Math.floor(r()*8));   // los pedidos recientes reparten sus entregas en todos los días hasta +10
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
      crearOP(s,{producto,fecha:f,cantidad,tipo:'ADICIONAL',justificacion:'Plan base de producción: cada línea trabaja todos los días hábiles.'});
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

// Cada orden programada produce lo que ya tiene reservado más un mínimo: así lo que termina de producirse casi no suma disponible.
const MINIMO_OP={'PRD-001':120,'PRD-002':60,'PRD-003':60};
function ajustarOrdenes(s){
  for(const pl of s.plan.filter(x=>x.estado==='PROGRAMADO'&&!x.iniciada&&x.tipo==='ADICIONAL')){
    const peg=(pl.comprometido||0)+s.reservas.filter(r=>r.plan===pl.id&&r.estado==='ACTIVA').reduce((a,r)=>a+r.cajas,0);
    pl.cantidad=Math.max(MINIMO_OP[pl.producto]||0,Math.ceil(peg/10)*10);
  }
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
  ajustarOrdenes(s);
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
  s.reloj={corriendo:true,vel:1,ultimaReal:null};   // el reloj corre en tiempo real; el usuario puede acelerarlo o adelantarlo cuando quiera
  if(minuto>0)avanzarReloj(s,minuto-(s.min??0));
  return s;
}
export {siguienteHabil};
