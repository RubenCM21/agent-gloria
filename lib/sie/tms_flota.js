// A5 TMS: maestros vivos (vehículos, conductores, auxiliares), capacidad por compartimento, política de auxiliares y disponibilidad por fecha, hora y viaje.
import {suma,exigir,producto,siguienteId} from './base.js';
import {absDe,absDeFecha,MIN_DIA} from './reloj.js';
import {TMS_CFG,PALLET_CAJAS,PROVEEDORES_TMS} from './tms_cfg.js';

// ---------- Estado del TMS dentro de la sesión ----------
export function tms(s){
  if(!s.tms){
    s.tms={viajes:[],eventosVia:[],incidencias:[],telemetria:[],documentos:[],cotizaciones:[],proveedores:structuredClone(PROVEEDORES_TMS).map(p=>({...p,usos:[]})),clima:{lluvia:false,tempAlta:false,hasta:0},
      conexion:{modo:'ACADEMICO',fuentes:{}},bi:{puntualidad:[],eta:[],tiempos:[],kmVacio:0,kmTotal:0,termico:[]},propuestas:[],seq:{},alertas:[]};
  }
  return s.tms;
}
export const vehiculo=(s,id)=>s.vehiculos.find(v=>v.id===id)||null;
export const conductor=(s,id)=>s.conductores.find(c=>c.id===id)||null;
export const auxiliar=(s,id)=>s.auxiliares.find(a=>a.id===id)||null;
export const palletDe=idProd=>PALLET_CAJAS[idProd]||60;
export const hhmm=m=>{const r=Math.floor(((m%MIN_DIA)+MIN_DIA)%MIN_DIA+1e-6);return `${String(Math.floor(r/60)).padStart(2,'0')}:${String(r%60).padStart(2,'0')}`;};
export const minDeHora=t=>{const m=/^(\d{1,2}):(\d{2})$/.exec(String(t||''));return m?Number(m[1])*60+Number(m[2]):null;};
export const redondear=(n,d=1)=>Math.round(n*10**d)/10**d;

// ---------- Carga: peso, volumen y pallets de verdad (el peso solo no basta) ----------
export function cargaDeLineas(s,lineas){
  const por=[];
  for(const l of lineas){
    const p=producto(s,l.producto),cajas=l.cajas,cp=palletDe(l.producto);
    const x=por.find(y=>y.producto===l.producto);
    if(x)x.cajas+=cajas;else por.push({producto:l.producto,corto:p.corto,frio:!!p.frio,cajas,kgCaja:p.kg,m3Caja:p.m3,cajasPallet:cp});
  }
  for(const x of por){x.kg=redondear(x.cajas*x.kgCaja,2);x.m3=redondear(x.cajas*x.m3Caja,3);x.pallets=Math.ceil(x.cajas/x.cajasPallet);x.palletsCompletos=Math.floor(x.cajas/x.cajasPallet);x.sueltas=x.cajas-x.palletsCompletos*x.cajasPallet;}
  const t=f=>por.filter(f).reduce((a,x)=>({cajas:a.cajas+x.cajas,kg:a.kg+x.kg,m3:a.m3+x.m3,pallets:a.pallets+x.pallets}),{cajas:0,kg:0,m3:0,pallets:0});
  const todo=t(()=>true),frio=t(x=>x.frio),seco=t(x=>!x.frio);
  return {...todo,kg:redondear(todo.kg,2),m3:redondear(todo.m3,3),frio:frio.cajas>0,hayFrio:frio.cajas>0,haySeco:seco.cajas>0,porProducto:por,fria:frio,seca:seco};
}
// ¿Cabe `carga` en el vehículo? Cada producto va a su compartimento; revisa peso, volumen, pallets y altura por compartimento.
export function cabeEnVehiculo(v,carga){
  const motivos=[],uso={};
  const comps=v.compartimentos,refri=comps.filter(c=>c.tipo==='REFRIGERADO'),secos=comps.filter(c=>c.tipo==='SECO');
  const destino=x=>x.frio?refri[0]:(secos[0]||refri[0]);
  for(const c of comps)uso[c.id]={kg:0,m3:0,pallets:0,cajas:0,productos:[]};
  for(const x of carga.porProducto){
    const c=destino(x);
    if(!c){motivos.push(x.frio?`${x.corto} necesita refrigeración y ${v.id} no la tiene.`:`${x.corto} no tiene compartimento en ${v.id}.`);continue;}
    if(x.frio&&c.tipo!=='REFRIGERADO'){motivos.push(`${x.corto} (2–4 °C) no puede ir en el compartimento seco.`);continue;}
    if(c.tipo==='REFRIGERADO'&&c.temp&&x.frio&&(c.temp.min>TMS_CFG.frescaTemp.min||c.temp.max<TMS_CFG.frescaTemp.max))motivos.push(`${v.id} no mantiene 2–4 °C.`);
    const u=uso[c.id];u.kg+=x.kg;u.m3+=x.m3;u.pallets+=x.pallets;u.cajas+=x.cajas;u.productos.push(x.producto);
    if(TMS_CFG.pallet.alto>c.dim.h)motivos.push(`El pallet cargado (${TMS_CFG.pallet.alto} m) no cabe en la altura de ${c.id} (${c.dim.h} m).`);
  }
  for(const c of comps){
    const u=uso[c.id];u.kg=redondear(u.kg,2);u.m3=redondear(u.m3,3);
    if(u.kg>c.kg+1e-9)motivos.push(`Peso en ${c.id}: ${u.kg} kg exceden ${c.kg} kg.`);
    if(u.m3>c.m3+1e-9)motivos.push(`Volumen en ${c.id}: ${u.m3} m³ exceden ${c.m3} m³.`);
    if(u.pallets>c.pallets)motivos.push(`Pallets en ${c.id}: ${u.pallets} exceden ${c.pallets} posiciones.`);
  }
  if(carga.kg>v.cargaUtil+1e-9)motivos.push(`Peso total ${carga.kg} kg excede la carga útil (${v.cargaUtil} kg).`);
  const t=suma(Object.values(uso),u=>u.pallets);
  return {ok:!motivos.length,motivos:[...new Set(motivos)],uso,totales:{kg:carga.kg,m3:carga.m3,pallets:t},
    libre:{kg:redondear(v.cargaUtil-carga.kg,2),m3:redondear(v.volumen-carga.m3,3),pallets:v.pallets-t},
    pct:{peso:redondear(carga.kg/v.cargaUtil*100),volumen:redondear(carga.m3/v.volumen*100),pallets:redondear(t/v.pallets*100)}};
}
// Cuántas cajas MÁS de cada producto admitiría un viaje (alternativas individuales: no se suman entre sí).
export function admisiblesPorProducto(s,v,lineasActuales,{maxCajas=2000}={}){
  const out=[];
  for(const p of s.productos){
    const compat=p.frio?v.compartimentos.some(c=>c.tipo==='REFRIGERADO'):true;
    if(!compat){out.push({producto:p.id,corto:p.corto,cajas:0,motivo:'No compatible con este vehículo'});continue;}
    let lo=0,hi=maxCajas;
    while(lo<hi){
      const m=Math.ceil((lo+hi+1)/2);
      const c=cargaDeLineas(s,[...lineasActuales,{producto:p.id,cajas:m}]);
      if(cabeEnVehiculo(v,c).ok)lo=m;else hi=m-1;
    }
    out.push({producto:p.id,corto:p.corto,cajas:lo,motivo:lo===0?'No cabe más de este producto':null});
  }
  return out;
}

// ---------- Política de auxiliares y tiempos de atención (§2.6, §7) ----------
// Descarga a mano solo de cajas sueltas; los pallets completos se bajan con la transpaleta del camión (nadie los levanta a mano).
export function auxiliaresNecesarios(paradas,{hayEquipoCliente=false}={}){
  const u=TMS_CFG.auxiliares;
  let n=0;
  for(const p of paradas){
    const sueltas=suma(p.carga.porProducto,x=>x.sueltas),cajas=p.carga.cajas;
    const manual=hayEquipoCliente?0:sueltas;
    const k=cajas<=u.sinAuxHasta&&paradas.length===1?0:(cajas<=u.unoHasta?(manual>0||cajas>u.sinAuxHasta?1:0):2);
    n=Math.max(n,k);
  }
  if(paradas.length>1)n=Math.max(n,suma(paradas,p=>p.carga.cajas)>u.sinAuxHasta?1:0);
  return Math.min(2,n);
}
export function minutosDescarga(carga,trabajadores){
  const t=TMS_CFG.tiempos,completos=suma(carga.porProducto,x=>x.palletsCompletos),sueltas=suma(carga.porProducto,x=>x.sueltas);
  const eq=completos*60/t.descargaPalletsPorH,man=sueltas*60/(t.descargaCajasPorHoraTrabajador*Math.max(1,trabajadores));
  return Math.max(2,Math.ceil(eq+man));
}
export const minutosCarga=pallets=>Math.max(5,Math.ceil(pallets*60/TMS_CFG.tiempos.cargaPalletsPorH));
export const minutosAtencion=(carga,trabajadores)=>TMS_CFG.tiempos.registroCliente+minutosDescarga(carga,trabajadores)+TMS_CFG.tiempos.verificacionPOD;

// ---------- Ocupaciones y disponibilidad ----------
// Un recurso está ocupado mientras un viaje vigente lo use entre el inicio de su preparación y el fin de la limpieza.
export const viajeVigente=v=>!['FINALIZADO','CANCELADO'].includes(v.estado);
export function intervalosOcupados(s,tipo,id,{excluir=null,desde=0,hasta=Infinity}={}){
  const out=[];
  for(const v of tms(s).viajes){
    if(!viajeVigente(v)||v.id===excluir)continue;
    const usa=tipo==='VEHICULO'?v.vehiculo===id:tipo==='CONDUCTOR'?v.conductor===id:v.auxiliares.includes(id);
    if(!usa)continue;
    if(v.plan.finAbs>desde&&v.plan.iniAbs<hasta)out.push({ini:v.plan.iniAbs,fin:v.plan.finAbs,viaje:v.id});
  }
  return out.sort((a,b)=>a.ini-b.ini);
}
export const solapa=(lista,ini,fin)=>lista.find(x=>x.ini<fin-1e-6&&ini<x.fin-1e-6)||null;
export function ausente(r,fecha){return (r.ausencias||[]).some(a=>a.fecha===fecha&&!a.hasta)||(r.ausencias||[]).some(a=>a.fecha===fecha);}

// ¿Puede este conductor manejar este vehículo? Categoría de licencia y competencia (frío / multitemperatura).
const RANGO={'A-IIa':1,'A-IIb':2};
export function conductorCompatible(c,v){
  if(!c.activo)return {ok:false,motivo:'Conductor fuera de servicio'};
  if((RANGO[c.categoria]||0)<(RANGO[v.categoria]||0))return {ok:false,motivo:`Licencia ${c.categoria} no alcanza para ${v.id} (${v.categoria})`};
  if(!c.competencias.includes(v.competencia)&&!(v.competencia==='SECO'))return {ok:false,motivo:`${c.id} no tiene competencia ${v.competencia}`};
  if(v.competencia==='FRIO'&&!c.competencias.includes('FRIO'))return {ok:false,motivo:`${c.id} no tiene competencia FRIO`};
  return {ok:true};
}
// Conductores que pueden cubrir [ini,fin] de un día en ese vehículo; incluye al auxiliar habilitado como respaldo.
export function conductoresPara(s,v,fecha,ini,fin,{excluirViaje=null,incluirRespaldo=true}={}){
  const out=[];
  const base=absDeFecha(s,fecha,0);
  for(const c of s.conductores.filter(x=>x.activo)){
    const cm=conductorCompatible(c,v);if(!cm.ok)continue;
    if(ausente(c,fecha))continue;
    const hd=base+c.desde,hh=base+c.hasta;
    if(ini<hd-1e-6||fin>hh+1e-6)continue;
    if(solapa(intervalosOcupados(s,'CONDUCTOR',c.id,{excluir:excluirViaje}),ini,fin))continue;
    out.push({id:c.id,tipo:'CONDUCTOR',temporal:!!c.temporal,costoH:c.costoH,desde:hd,hasta:hh});
  }
  if(incluirRespaldo)for(const a of s.auxiliares.filter(x=>x.activo&&x.respaldoConductor)){
    if(ausente(a,fecha))continue;
    const cm=conductorCompatible({activo:true,categoria:a.categoria,competencias:['SECO'],id:a.id},v);if(!cm.ok||v.competencia!=='SECO')continue;
    const hd=base+a.desde,hh=base+a.hasta;if(ini<hd-1e-6||fin>hh+1e-6)continue;
    if(solapa(intervalosOcupados(s,'AUXILIAR',a.id,{excluir:excluirViaje}),ini,fin))continue;
    out.push({id:a.id,tipo:'AUXILIAR_RESPALDO',temporal:false,costoH:a.costoH,desde:hd,hasta:hh,respaldo:true});
  }
  return out.sort((a,b)=>a.costoH-b.costoH||a.id.localeCompare(b.id));
}
export function auxiliaresPara(s,fecha,ini,fin,{excluirViaje=null,excluirIds=[]}={}){
  const base=absDeFecha(s,fecha,0),out=[];
  for(const a of s.auxiliares.filter(x=>x.activo&&!excluirIds.includes(x.id))){
    if(ausente(a,fecha))continue;
    if(ini<base+a.desde-1e-6||fin>base+a.hasta+1e-6)continue;
    if(solapa(intervalosOcupados(s,'AUXILIAR',a.id,{excluir:excluirViaje}),ini,fin))continue;
    out.push({id:a.id,temporal:!!a.temporal,costoH:a.costoH,desde:base+a.desde,hasta:base+a.hasta});
  }
  return out.sort((a,b)=>a.costoH-b.costoH||a.id.localeCompare(b.id));
}
export function vehiculoUtilizable(s,v,fecha,ini,fin,{excluirViaje=null}={}){
  if(!v.activo)return {ok:false,motivo:'Fuera de servicio'};
  if(['AVERIADO','MANTENIMIENTO','EN_TALLER'].includes(v.estado)&&(!v.bloqueoHasta||ini<v.bloqueoHasta))return {ok:false,motivo:`En ${v.estado.toLowerCase()}`};
  const m=(v.mantenimiento?.calendario||[]).find(x=>x.fecha===fecha&&ini<absDeFecha(s,fecha,x.hasta)&&absDeFecha(s,fecha,x.desde)<fin);
  if(m)return {ok:false,motivo:`Mantenimiento programado ${hhmm(m.desde)}–${hhmm(m.hasta)}`};
  const o=solapa(intervalosOcupados(s,'VEHICULO',v.id,{excluir:excluirViaje}),ini,fin);
  if(o)return {ok:false,motivo:`Ocupado por ${o.viaje}`};
  const nivelOk=v.combustible.nivelL>=v.combustible.tanqueL*TMS_CFG.combustible.reservaPct;
  if(!nivelOk)return {ok:false,motivo:'Combustible bajo la reserva'};
  return {ok:true};
}
export const siguienteIdTms=(s,pref,ancho=4)=>siguienteId(s,pref,ancho);
