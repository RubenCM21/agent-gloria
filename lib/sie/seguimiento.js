// Seguimiento de TODOS los pedidos para el Orquestador (A0): en qué fase va cada uno, cuánto avanzó, qué sigue y cómo rinde
// (a tiempo, completo, días de ciclo, cobro). Se calcula del estado real: casos, OP, tareas de piso, viajes, guías y facturas.
import {absDe,horaAbs} from './reloj.js';
import {cliente,suma,fd,soles} from './base.js';
import {hitosPedido} from './recorrido_pedido.js';
import {ventanaDe} from './contingencias.js';

const HECHA=['ENTREGADA','ENTREGA_PARCIAL'],FIN=['ENTREGADA','ENTREGA_PARCIAL','RECHAZADA','ANULADA'];
export const FASES=['Cotización','Producción','Almacén','Despacho y ruta','Por cobrar','Cerrado'];
const dias=(a,b)=>Math.round((Date.parse(`${b}T00:00:00Z`)-Date.parse(`${a}T00:00:00Z`))/864e5);

// Indicadores de una entrega ya hecha: llegó dentro de su ventana y en su fecha, y si fue completa.
function medirEntrega(s,c,e){
  if(!e.pod)return null;
  const v=ventanaDe(s,c,e),enVentana=e.pod.hora>=v.desde&&e.pod.hora<=v.hasta;
  const env=suma(e.pod.lineas||[],l=>l.enviadas),rec=suma(e.pod.lineas||[],l=>l.recibidas);
  return {aTiempo:enVentana&&e.pod.fecha<=e.fecha,completa:rec>=env,cajas:rec,pedidas:env};
}

export function fasePedido(s,c){
  if(!c.pedido)return 'Cotización';
  const vivas=(c.entregas||[]).filter(e=>e.estado!=='ANULADA');
  const saldo=suma(s.cxc.filter(f=>f.caso===c.id),f=>Math.max(0,f.saldo));
  if(vivas.length&&vivas.every(e=>FIN.includes(e.estado)))return saldo>0.004?'Por cobrar':'Cerrado';
  if(vivas.some(e=>e.estado==='EN_RUTA'))return 'Despacho y ruta';
  const ops=s.plan.filter(p=>!p.maquila&&p.estado!=='CANCELADA'&&((p.reservadaPara||[]).some(r=>r.caso===c.id)||s.reservas.some(r=>r.caso===c.id&&r.estado!=='LIBERADA'&&(r.plan===p.id||r.desdePlan===p.id))));
  if(ops.some(p=>p.estado==='PROGRAMADO'))return 'Producción';
  return 'Almacén';
}

export function seguimientoPedido(s,c,{hitos=true}={}){
  const ahora=absDe(s),H=hitos&&c.pedido?hitosPedido(s,c):[],hechos=H.filter(h=>h.hecho||h.abs<=ahora);
  const sig=H.find(h=>!h.hecho&&h.abs>ahora);
  const fase=fasePedido(s,c),facturas=s.cxc.filter(f=>f.caso===c.id&&!f.anticipo);
  const medidas=(c.entregas||[]).map(e=>medirEntrega(s,c,e)).filter(Boolean);
  const entregadas=(c.entregas||[]).filter(e=>HECHA.includes(e.estado));
  const vivas=(c.entregas||[]).filter(e=>e.estado!=='ANULADA');
  const atrasada=vivas.find(e=>!FIN.includes(e.estado)&&e.fecha<s.hoy);
  const saldo=suma(facturas,f=>Math.max(0,f.saldo)),vencida=facturas.some(f=>f.saldo>0.004&&f.vence<s.hoy);
  const avance=fase==='Cerrado'?100:fase==='Cotización'?5:Math.round(10+85*(H.length?hechos.length/H.length:0)-(fase==='Por cobrar'?5:0));
  const salud=atrasada||vencida||c.atencion?'mal':medidas.some(m=>!m.aTiempo)?'aviso':'bien';
  return {caso:c.id,pedido:c.pedido?.id||null,cliente:cliente(s,c.cliente).nombre,clienteId:c.cliente,simulado:!!c.simulado,
    fecha:c.pedido?.fecha||c.solicitud?.fecha||null,total:c.pedido?.total??c.cotizacion?.total??null,pago:c.pago||null,
    fase,avance:Math.max(0,Math.min(100,avance)),salud,
    motivo:atrasada?`La entrega ${atrasada.n} era para el ${fd(s,atrasada.fecha)} y sigue ${atrasada.estado.toLowerCase()}`:vencida?'Tiene una factura vencida':c.atencion?.causa||null,
    siguiente:sig?{paso:sig.paso,titulo:sig.titulo,hora:horaAbs(s,sig.abs)}:null,
    entregas:vivas.map(e=>({n:e.n,fecha:e.fecha,estado:e.estado,cajas:suma(e.lineas||[],l=>l.cajas),guia:e.guia?.id||null,vehiculo:e.guia?.vehiculo||e.transporte?.vehiculo||null,
      hora:e.pod?.hora||null,aTiempo:medirEntrega(s,c,e)?.aTiempo??null})),
    hitos:H.map(h=>({paso:h.paso,titulo:h.titulo,hora:horaAbs(s,h.abs),hecho:!!(h.hecho||h.abs<=ahora)})),
    indicadores:{entregas:vivas.length,entregadas:entregadas.length,aTiempo:medidas.filter(m=>m.aTiempo).length,completas:medidas.filter(m=>m.completa).length,
      cajasPedidas:suma(vivas,e=>suma(e.lineas||[],l=>l.cajas)),cajasEntregadas:suma(medidas,m=>m.cajas),cajasDeLasEntregadas:suma(entregadas,e=>suma(e.lineas||[],l=>l.cajas)),
      ciclo:entregadas.length&&c.pedido?dias(c.pedido.fecha,entregadas.map(e=>e.pod?.fecha||e.fecha).sort().at(-1)):null,
      facturado:suma(facturas,f=>f.total),saldo,vencida}};
}

// Todos los pedidos vigentes (y los cerrados de la última semana), del más urgente al más tranquilo, con los indicadores globales.
export function seguimientoPedidos(s,{limite=60}={}){
  const desde=new Date(Date.parse(`${s.hoy}T00:00:00Z`)-7*864e5).toISOString().slice(0,10);
  const casos=s.casos.filter(c=>(c.pedido||c.estado==='ABIERTO')&&(c.estado==='ABIERTO'||(c.entregas||[]).some(e=>!FIN.includes(e.estado))||s.cxc.some(f=>f.caso===c.id&&f.saldo>0.004)||(c.pedido?.fecha||'')>=desde));
  const filas=casos.map(c=>seguimientoPedido(s,c,{hitos:true}));
  const orden={mal:0,aviso:1,bien:2};
  filas.sort((a,b)=>orden[a.salud]-orden[b.salud]||FASES.indexOf(a.fase)-FASES.indexOf(b.fase)||String(a.fecha).localeCompare(String(b.fecha)));
  const med=filas.map(f=>f.indicadores),ent=suma(med,m=>m.entregadas);
  const ciclos=med.map(m=>m.ciclo).filter(x=>x!=null);
  const porFase=Object.fromEntries(FASES.map(f=>[f,filas.filter(x=>x.fase===f).length]));
  return {kpi:{pedidos:filas.filter(f=>f.pedido&&f.fase!=='Cerrado').length,cotizando:porFase['Cotización'],enRiesgo:filas.filter(f=>f.salud==='mal').length,
      otif:ent?Math.round(suma(med,m=>m.aTiempo)/ent*100):null,completas:ent?Math.round(suma(med,m=>m.completas)/ent*100):null,
      fillRate:suma(med,m=>m.cajasDeLasEntregadas)?Math.round(suma(med,m=>m.cajasEntregadas)/suma(med,m=>m.cajasDeLasEntregadas)*100):null,
      ciclo:ciclos.length?Math.round(suma(ciclos,x=>x)/ciclos.length*10)/10:null,porCobrar:Math.round(suma(med,m=>m.saldo)*100)/100,entregadas:ent},
    porFase,filas:filas.slice(0,limite),total:filas.length};
}

const ESTADO_TXT={PENDIENTE:'pendiente',PREPARADA:'preparada en almacén',GUIA:'lista con guía de remisión',EN_RUTA:'en ruta',ENTREGADA:'entregada',ENTREGA_PARCIAL:'entregada en parte',RECHAZADA:'rechazada'};
// Texto corto para el asistente: dónde va un pedido y qué sigue.
export function textoSeguimiento(s,f){
  const i=f.indicadores,h=[];
  h.push(`${f.pedido||f.caso} de ${f.cliente}: fase «${f.fase}», avance ${f.avance} %.`);
  if(f.siguiente)h.push(`Lo siguiente: ${f.siguiente.titulo} (${f.siguiente.hora}).`);
  for(const e of f.entregas)h.push(`Entrega ${e.n} (${fd(s,e.fecha)}, ${e.cajas} cajas): ${ESTADO_TXT[e.estado]||e.estado.toLowerCase().replace('_',' ')}${e.vehiculo?` · ${e.vehiculo}`:''}${e.guia?` · guía ${e.guia}`:''}${e.hora?` · recibida ${e.hora}${e.aTiempo===false?' (fuera de ventana)':''}`:''}.`);
  if(i.facturado)h.push(`Facturado ${soles(i.facturado)}; saldo ${soles(i.saldo)}${i.vencida?' (vencido)':''}.`);
  if(f.motivo)h.push(`Atención: ${f.motivo}.`);
  return h;
}
