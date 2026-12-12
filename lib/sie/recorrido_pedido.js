// «Siguiente hito» del pedido de La Alameda: después de confirmar el pedido, cada clic adelanta el reloj al siguiente paso de ESE pedido
// y dice a qué pantalla ir: producción de su OP (en vivo), llegada del lote al almacén, picking y packing, despacho con la guía, camión en ruta,
// entrega con su hora y, al final, el pago (contado) o el plazo del crédito. Los hitos se recalculan en cada clic con el estado vigente.
import {absDe,absDeFecha,hhmm,MIN_DIA,horaAbs} from './reloj.js';
import {fd,soles,cliente,producto,exigir,suma} from './base.js';
import {ventanaOP} from './planta.js';
import {tms} from './tms_flota.js';
import {viajeDeEntrega} from './tms_viaje.js';
import {INICIO_PISO} from './tareas.js';
import {avanzarReloj} from './orquestador.js';

export const CLIENTE_RECORRIDO='CLI-LA-001';
export const casoDelRecorrido=(s,id=null)=>id?s.casos.find(c=>c.id===id&&c.pedido)||null
  :[...s.casos].reverse().find(c=>c.cliente===CLIENTE_RECORRIDO&&c.pedido&&!c.simulado&&(c.estado==='ABIERTO'||(c.entregas||[]).some(e=>!['ENTREGADA','ANULADA'].includes(e.estado))||s.cxc.some(f=>f.caso===c.id&&f.saldo>0)))||null;

function opsDelCaso(s,c){
  const ids=new Set();
  for(const r of s.reservas.filter(r=>r.caso===c.id&&r.estado!=='LIBERADA')){if(r.plan)ids.add(r.plan);if(r.desdePlan&&r.desdePlan!=='CUARENTENA')ids.add(r.desdePlan);}
  for(const p of s.plan)if((p.reservadaPara||[]).some(x=>x.caso===c.id))ids.add(p.id);
  return s.plan.filter(p=>ids.has(p.id)&&!p.maquila&&p.estado!=='CANCELADA');
}
const viajeDe=(s,c,e)=>viajeDeEntrega(s,c,e)||tms(s).viajes.find(v=>v.id===(e.guia?.viaje||e.transporte?.viaje))||null;

export function hitosPedido(s,c){
  const H=[],cl=cliente(s,c.cliente),ped=c.pedido.id,finOP={};
  for(const pl of opsDelCaso(s,c)){
    const v=ventanaOP(s,pl),q=pl.q??pl.cantidad;
    // Cada entrega que sale de esta OP no puede prepararse antes de que el lote llegue al almacén.
    for(const r of s.reservas.filter(r=>r.caso===c.id&&(r.plan===pl.id||r.desdePlan===pl.id)&&r.estado!=='LIBERADA'))finOP[r.entrega]=Math.max(finOP[r.entrega]??-Infinity,v.fin);
    const mias=suma(s.reservas.filter(r=>r.caso===c.id&&(r.plan===pl.id||r.desdePlan===pl.id)&&r.estado!=='LIBERADA'),r=>r.cajas);
    H.push({id:`op-ini:${pl.id}`,abs:v.inicio+3,paso:'Producción',titulo:`Producción en vivo: ${pl.id} empieza (${q} cajas de ${producto(s,pl.producto).corto})`,
      detalle:`${mias} cajas están reservadas para ${cl.nombre} (${ped}). Termina a las ${hhmm(v.fin)}.`,ir:{agente:'A2',tab:'programa',op:pl.id},hecho:pl.iniciada||pl.estado!=='PROGRAMADO'});
    H.push({id:`op-fin:${pl.id}`,abs:v.fin+5,paso:'Almacén',titulo:`El lote de ${pl.id} llega al almacén`,detalle:'Recepción, cuarentena de Calidad y ubicación en el rack.',ir:{agente:'A4',tab:'ops'},hecho:pl.estado==='TERMINADO'});
  }
  for(const e of (c.entregas||[]).filter(x=>x.estado!=='ANULADA')){
    const ini=e.piso?.tareas?.[0]?.iniAbs??absDeFecha(s,e.fecha,INICIO_PISO);
    H.push({id:`piso:${e.n}`,abs:Math.max(ini,0,(finOP[e.n]??-Infinity)+6)+2,paso:'Almacén (WMS)',titulo:`Picking, packing y verificación de la entrega ${e.n}`,detalle:'El almacén prepara la carga desde la víspera; la carga al camión se hace a la hora del viaje.',ir:{agente:'A4',tab:'ops'},hecho:!!e.piso?.cerrado});
    const t=viajeDe(s,c,e);
    if(!t)continue;
    const i=t.paradas.findIndex(q=>q.id===`${c.id}:${e.n}`),pl=t.plan.paradas[i];
    const salida=t.real?.salidaAbs??t.plan.salidaAbs;
    H.push({id:`sale:${e.n}`,abs:salida+1,paso:'Despacho',titulo:`Despacho: la entrega ${e.n} sale en ${t.vehiculo} (${t.id}) con su guía de remisión`,detalle:`Sale a las ${hhmm(salida)}${pl?`; llega hacia las ${hhmm(pl.llegada)}`:''}.`,ir:{agente:'A5',tab:'torre',viaje:t.id},hecho:['EN_RUTA','ENTREGADA','ENTREGA_PARCIAL'].includes(e.estado)});
    if(pl){
      H.push({id:`ruta:${e.n}`,abs:salida+Math.max(2,(pl.llegada-salida)/2),paso:'Transporte',titulo:`En ruta: el camión ${t.vehiculo} va hacia ${cl.nombre}`,detalle:`Llegada prevista ${hhmm(pl.llegada)}; ventana ${t.paradas[i].ventana.desde}–${t.paradas[i].ventana.hasta}.`,ir:{agente:'A5',tab:'torre',viaje:t.id},hecho:['ENTREGADA','ENTREGA_PARCIAL'].includes(e.estado)});
      H.push({id:`entrega:${e.n}`,n:e.n,abs:pl.fin+3,paso:'Entrega y pago',titulo:`Entrega ${e.n} recibida por el cliente`,detalle:`${hhmm(pl.llegada)<=t.paradas[i].ventana.hasta?'A la hora prevista':'Con retraso: el camión llegó'} (${hhmm(pl.llegada)}, ventana ${t.paradas[i].ventana.desde}–${t.paradas[i].ventana.hasta}): descarga, verificación, acta firmada y factura.`,ir:{agente:'A6',tab:'resumen'},hecho:['ENTREGADA','ENTREGA_PARCIAL'].includes(e.estado)});
    }
  }
  return H.sort((a,b)=>a.abs-b.abs);
}

// Lo que se dice al llegar a la entrega: pagado al contado, o el plazo y la fecha límite del crédito.
function textoPago(s,c,n=null){
  const e=n==null?null:(c.entregas||[]).find(x=>x.n===n);
  const fs=s.cxc.filter(f=>f.caso===c.id&&!f.anticipo&&(!e?.factura||f.id===e.factura));
  if(!fs.length)return 'La factura se emite al registrar la recepción.';
  return fs.map(f=>f.saldo<=0?`Factura ${f.id} por ${soles(f.total)}: pagada${c.pago==='CONTADO'?' al contado contra la entrega':''}.`
    :`Factura ${f.id} por ${soles(f.total)} a crédito: plazo hasta el ${fd(s,f.vence)}, saldo ${soles(f.saldo)}. Se le recuerda al cliente cada día en la última semana.`).join(' ');
}

// El siguiente paso que aún no se mostró. Si dos pasos caen en el mismo minuto (dos camiones que salen juntos), el segundo se muestra en el
// clic siguiente sin mover el reloj. Lo que ocurrió hace más de 30 min sin que se mirara (porque se adelantó el reloj a mano) ya no se muestra.
function proximo(s,c){
  const ahora=absDe(s),vistos=new Set(c.hitosVistos||[]),desde=Math.max(c.hitoAbs??-Infinity,ahora-30);
  return hitosPedido(s,c).find(h=>!vistos.has(h.id)&&h.abs>=desde-0.01&&!(h.hecho&&c.hitoAbs==null&&h.abs<=ahora))||null;
}

export function resumenRecorrido(s){
  const c=casoDelRecorrido(s);if(!c)return null;
  const ahora=absDe(s),H=hitosPedido(s,c),sig=proximo(s,c);
  return {caso:c.id,pedido:c.pedido.id,siguiente:sig?{paso:sig.paso,titulo:sig.titulo,hora:horaAbs(s,sig.abs)}:null,total:H.length,hechos:H.filter(h=>h.hecho||h.abs<=ahora).length};
}

export function siguienteHitoPedido(s,{caso=null}={}){
  const c=casoDelRecorrido(s,caso);
  exigir(c,'No hay un pedido de La Alameda en curso.');
  const ahora=absDe(s),sig=proximo(s,c);
  if(!sig)return {fin:true,caso:c.id,pedido:c.pedido.id,titulo:'El pedido ya se entregó',detalle:textoPago(s,c),ir:{agente:'A6',tab:'resumen'}};
  exigir(sig.abs-ahora<=MIN_DIA*45,'El siguiente paso del pedido está a más de 45 días.');
  if(sig.abs>ahora)avanzarReloj(s,sig.abs-ahora);
  (c.hitosVistos||(c.hitosVistos=[])).push(sig.id);c.hitoAbs=sig.abs;
  // Tras avanzar puede haber cambiado algo (un camión que esperó la carga): el texto se arma con el estado nuevo.
  const detalle=sig.paso==='Entrega y pago'?`${sig.detalle} ${textoPago(s,c,sig.n)}`:sig.detalle;
  return {fin:false,caso:c.id,pedido:c.pedido.id,paso:sig.paso,titulo:sig.titulo,detalle,ir:sig.ir,hora:horaAbs(s,absDe(s)),siguiente:resumenRecorrido(s)?.siguiente||null};
}
