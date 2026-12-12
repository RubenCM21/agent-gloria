// Flujo pedido por el cliente: plan de producción de 24 h (OP de clientes fijas y OP libres), cotización Comercial ↔ Almacén ↔ Planeamiento,
// OP nueva cuando no alcanza, camión según la política del TMS, ubicación exacta en el mapa, recordatorios de crédito y reinicios.
import test from 'node:test';
import assert from 'node:assert/strict';
import '../lib/sie/orquestador.js';
import {escenarioOperativo,reiniciarAlameda,PLAN24} from '../lib/sie/escenario.js';
import {avanzarReloj} from '../lib/sie/orquestador.js';
import {atender,interpretarTurno} from '../lib/sie/conversacion.js';
import {atp,capacidad} from '../lib/sie/planeamiento.js';
import {elegirCamion,paradaDe} from '../lib/sie/tms_plan.js';
import {tms} from '../lib/sie/tms_flota.js';
import {recordatoriosCobranza} from '../lib/sie/finanzas.js';
import {chatDe} from '../lib/sie/conversaciones.js';
import {vigente} from '../lib/sie/persistencia.js';
import {sumarDias} from '../lib/sie/base.js';

const HOY='2026-12-12';   // sábado: el lunes 14 es el primer día de entrega
const ALA='CLI-LA-001';
const base=(minuto=600)=>escenarioOperativo({hoy:HOY,minuto});
function chat(s0){
  let s=s0;const desde=s.eventos.length;
  const dice=async(m,ubicacion=null)=>{const r=atender(s,m,await interpretarTurno(s,m,{cliente:ALA}),{cliente:ALA,ubicacion});s=r.estado;return r.respuesta.texto;};
  return {dice,s:()=>s,caso:()=>s.casos.filter(c=>c.cliente===ALA).at(-1),eventos:()=>s.eventos.slice(desde)};
}
const registrar=async(x,primero)=>{
  await x.dice(primero);
  for(const m of ['sí','sí','sí, es correcta','sí, a crédito','sí, de acuerdo'])await x.dice(m);
  return x.dice('sí, confirmo y registra el pedido');
};

test('Plan de 24 h: pedidos, OP de clientes y entregas en los 10 días siguientes; OP libres solo del día 8 al 10',()=>{
  const s=base();
  const fijas=s.plan.filter(p=>p.estado==='PROGRAMADO'&&p.fija);
  const deClientes=fijas.filter(p=>p.tipo==='PEDIDO'),libres=fijas.filter(p=>p.tipo==='LIBRE');
  assert.ok(deClientes.length>=5,'hay OP reservadas para pedidos de clientes');
  for(const p of deClientes){const c=capacidad(s,p);assert.equal(c.libre,0,`${p.id} no ofrece capacidad libre: está reservada`);assert.ok(Number.isFinite(p.inicioAbs),'tiene hora fija');}
  assert.ok(libres.length>=5,'hay OP libres en los huecos');
  assert.ok(libres.every(p=>p.fecha>=sumarDias(HOY,PLAN24.libresDesde)&&p.fecha<=sumarDias(HOY,PLAN24.diasLibres)),'las OP libres van solo del día 8 al 10 (en los 7 primeros días no hay)');
  const conEntrega=new Set(s.casos.flatMap(c=>(c.entregas||[]).map(e=>e.fecha)).filter(f=>f>HOY));
  assert.ok(conEntrega.size>=8&&[...conEntrega].some(f=>f>=sumarDias(HOY,9)),'hay entregas en los días hábiles de los próximos 10 días');
  assert.ok(deClientes.some(p=>p.fecha>=sumarDias(HOY,7)),'y OP de clientes hasta el final del horizonte');
  for(const p of libres)assert.equal(capacidad(s,p).libre,p.cantidad,`${p.id}: toda su cantidad está libre`);
  const fres=libres.filter(p=>p.producto==='PRD-003');
  assert.equal(fres.length,1,'la fresca tiene una sola OP libre en la semana');
  const mismoDia=libres.filter(p=>p.fecha===fres[0].fecha&&p.producto!=='PRD-003');
  assert.ok(mismoDia.length===2&&mismoDia.every(p=>fres[0].cantidad<p.cantidad),'con menos cantidad que la UHT y la evaporada');
  // En cada línea las OP no se pisan (dejan su limpieza CIP entre una y otra).
  for(const l of ['L-UHT','L-EVA','L-FRE']){
    const ops=fijas.filter(p=>p.linea===l).sort((a,b)=>a.inicioAbs-b.inicioAbs);
    for(let i=1;i<ops.length;i++)assert.ok(ops[i].inicioAbs>=ops[i-1].inicioAbs+ops[i-1].horas*60,`${ops[i].id} empieza después de ${ops[i-1].id}`);
  }
});

test('El stock disponible es el mismo a cualquier hora del día (la prueba con La Alameda da siempre igual)',()=>{
  const ver=s=>['PRD-001','PRD-002','PRD-003'].map(p=>atp(s,p,s.hoy).disponible);
  const a=base(1),b=base(18*60);
  assert.deepEqual(ver(a),[250,300,90]);
  assert.deepEqual(ver(b),[250,300,90]);
});

test('Cotización: Comercial pregunta a Almacén; lo que falta lo cubre una OP libre de Planeamiento y se le dice al cliente la fecha',async()=>{
  const x=chat(base());
  const t=await x.dice('Necesito 300 cajas de leche UHT para el lunes 14 de diciembre');
  assert.match(t,/A\) 250 cajas de leche UHT el lun 14 dic y 50 cajas de leche UHT el lun 21 dic \(de la producción del dom 20 dic\)/);
  const tit=x.eventos().map(e=>`${e.agente}>${e.para||''} ${e.titulo}`);
  assert.ok(tit.some(z=>/^A1>A4 Comercial pregunta a Almacén/.test(z)));
  assert.ok(tit.some(z=>/^A4>A1 Almacén responde: hay 250 cajas de UHT; faltan 50/.test(z)));
  assert.ok(tit.some(z=>/^A1>A2 Comercial pregunta a Planeamiento: ¿alguna OP libre cubre 50/.test(z)));
  assert.ok(tit.some(z=>/^A2>A1 Planeamiento responde: OP-UHT-\d+ \(OP libre\) cubre 50 cajas/.test(z)));
});

test('Al registrar: la OP libre queda reservada a nombre de La Alameda, el stock baja y se reserva el camión',async()=>{
  const x=chat(base());
  await x.dice('Necesito 300 cajas de leche UHT para el lunes 14 de diciembre');
  await x.dice('opción A');
  for(const m of ['sí','sí, es correcta','sí, a crédito','sí, de acuerdo'])await x.dice(m);
  const t=await x.dice('sí, confirmo y registra el pedido');
  assert.match(t,/Registré tu pedido/);
  const s=x.s(),c=x.caso();
  const op=s.plan.find(p=>(p.reservadaPara||[]).some(r=>r.caso===c.id));
  assert.ok(op&&op.tipo==='LIBRE','la OP libre que cubre el faltante queda marcada');
  assert.equal(op.reservadaPara[0].cajas,50);
  assert.match(op.versiones.at(-1).cambio,/Reservada: 50 cajas para Distribuidora Mayorista La Alameda/);
  assert.equal(atp(s,'PRD-001',s.hoy).disponible,0,'el stock de UHT pasa a 0');
  assert.ok(c.entregas.every(e=>e.transporte?.vehiculo&&tms(s).viajes.some(v=>v.id===e.transporte.viaje&&v.paradas.some(q=>q.caso===c.id))),'el camión queda reservado al registrar');
});

test('Si el pedido pasa del stock y de las OP libres, se genera una OP nueva con otra fecha y se registra al aceptar',async()=>{
  const x=chat(base());
  const t=await x.dice('Necesito 2500 cajas de leche UHT para el lunes 14 de diciembre');
  assert.match(t,/A\)/,'hay varias opciones de entrega');
  assert.ok(x.eventos().some(e=>/propone una OP nueva/.test(e.titulo)));
  assert.equal(x.s().plan.filter(p=>p.nueva24).length,0,'la OP nueva aún no existe: es solo una propuesta');
  await x.dice('opción A');
  for(const m of ['sí','sí, es correcta','sí, a crédito','sí, de acuerdo'])await x.dice(m);
  const r=await x.dice('sí, confirmo y registra el pedido');
  assert.match(r,/Registré tu pedido/);
  const s=x.s(),nuevas=s.plan.filter(p=>p.nueva24&&p.casoNuevo===x.caso().id);
  assert.ok(nuevas.length>=1&&nuevas.every(p=>p.tipo==='PEDIDO'&&p.fecha>HOY),'OP nuevas a nombre del pedido, desde mañana');
  assert.equal(new Set(nuevas.map(p=>`${p.linea}|${p.fecha}`)).size,nuevas.length,'una sola OP por día y línea (las partes del mismo día se juntan)');
  for(const n of nuevas)for(const o of s.plan.filter(p=>p.linea===n.linea&&p.fecha===n.fecha&&p.id!==n.id&&p.estado==='PROGRAMADO'))
    assert.ok(n.inicioAbs>=o.inicioAbs+o.horas*60,`${n.id} va después de ${o.id}: no mueve las OP ya programadas`);
});

test('TMS: la fresca solo va refrigerada; se prefiere el camión que ya tiene pedidos y su entrega más cercana',()=>{
  const s=base(),fecha='2026-12-14',c={id:'X',cliente:ALA};
  const lin=[{producto:'PRD-003',cajas:40}];
  const fr=elegirCamion(s,{fecha,parada:paradaDe(s,c,{n:1,lineas:lin},lin)});
  assert.ok(fr.ok&&s.vehiculos.find(v=>v.id===fr.vehiculo).frio,'un camión refrigerado');
  assert.ok(fr.descartes.some(d=>/sin refrigeración/.test(d.motivo)));
  const sec=[{producto:'PRD-001',cajas:40}];
  const r=elegirCamion(s,{fecha,parada:paradaDe(s,c,{n:1,lineas:sec},sec)});
  assert.ok(r.ok);
  if(r.tipo==='CONSOLIDA'){
    assert.ok(Number.isFinite(r.distanciaKm));
    for(const a of r.alternativas||[])assert.ok(a.distanciaKm>=r.distanciaKm,'gana la entrega más cercana a La Alameda');
  }else assert.equal(r.tipo,'VACIO','si ninguno con pedidos puede, un camión sin pedidos');
});

test('Horario sin camión: se ofrece la hora más cercana; si el cliente insiste, se contrata un camión adicional',async()=>{
  const x=chat(base());
  await x.dice('Necesito 60 cajas de leche UHT para el lunes 14 de diciembre');
  await x.dice('sí');
  const t=await x.dice('entrégame de 17:00 a 18:00');
  assert.match(t,/no tenemos un camión disponible\. Te podemos entregar de \d\d:\d\d a \d\d:\d\d ese mismo día/);
  const t2=await x.dice('no, necesito de 17:00 a 18:00');
  assert.match(t2,/contratamos un camión adicional/);
  assert.deepEqual(x.caso().ventana,{desde:'17:00',hasta:'18:00'});
  for(const m of ['sí, es correcta','sí, a crédito','sí, de acuerdo'])await x.dice(m);
  await x.dice('sí, confirmo y registra el pedido');
  assert.ok(x.eventos().some(e=>e.agente==='A5'&&/Contrata un (camión|conductor) externo \(gasto extra\)/.test(e.titulo)));
});

test('Ubicación exacta desde el mapa: Comercial pasa a Transporte dirección, coordenadas y enlace; con pedido, el TMS vuelve a elegir camión',async()=>{
  const x=chat(base());
  await registrar(x,'Necesito 60 cajas de leche UHT para el martes 15 de diciembre');
  const t=await x.dice('📍 Ubicación de entrega: Av. Wiesse 1500, San Juan de Lurigancho, Lima',{direccion:'Av. Wiesse 1500, San Juan de Lurigancho, Lima',punto:[-11.972,-77.004]});
  assert.match(t,/cambié el lugar de entrega de tu pedido/);
  const c=x.caso();
  assert.deepEqual(c.destino.punto,[-11.972,-77.004]);
  assert.match(c.destino.mapa,/^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=-11\.972000,-77\.004000$/);
  assert.ok(x.eventos().some(e=>e.agente==='A1'&&e.para==='A5'&&/ubicación exacta/.test(e.titulo)));
  assert.ok(x.eventos().some(e=>e.agente==='A5'&&/(sigue en|pasa de) /.test(e.titulo)));
  const v=tms(x.s()).viajes.find(z=>z.id===c.entregas[0].transporte.viaje);
  assert.deepEqual(v.paradas.find(q=>q.caso===c.id).punto,[-11.972,-77.004],'el viaje va al punto exacto');
  // Fuera de Lima no se acepta.
  const r=await x.dice('📍 Ubicación de entrega: Av. Ejército 100, Arequipa',{direccion:'Av. Ejército 100, Arequipa',punto:[-16.39,-71.53]});
  assert.match(r,/Lima Metropolitana o Callao/);
});

test('Crédito: recordatorio diario en los últimos días del plazo y abonos desde el chat hasta pagar todo',async()=>{
  const s=base();
  s.cxc.push({id:'F001-999001',caso:null,cliente:ALA,lineas:[],subtotal:847.46,igv:152.54,total:1000,emitida:sumarDias(s.hoy,-27),vence:sumarDias(s.hoy,3),cobrado:0,saldo:1000,estado:'PENDIENTE',entrega:null});
  assert.equal(recordatoriosCobranza(s),true);
  assert.match(chatDe(s,ALA).at(-1).texto,/Recordatorio de pago: tu factura F001-999001 vence el .+ \(en 3 días\)\. Saldo pendiente: S\/ 1,000\.00/);
  assert.equal(recordatoriosCobranza(s),false,'uno por día');
  avanzarReloj(s,1440);
  assert.ok(chatDe(s,ALA).some(m=>/vence el .+ \(en 2 días\)/.test(m.texto)),'al día siguiente, otro recordatorio');
  const x=chat(s);
  const t=await x.dice('quiero abonar');
  assert.match(t,/¿Cuánto deseas abonar\?/);
  const t2=await x.dice('600');
  assert.match(t2,/Registré tu abono de S\/ 600\.00: F001-999001 queda con saldo S\/ 400\.00/);
  const t3=await x.dice('abono 400');
  assert.match(t3,/quedó pagado por completo/);
  assert.equal(x.s().cxc.find(f=>f.id==='F001-999001').estado,'PAGADA');
});

test('«Reiniciar» borra solo lo de La Alameda y deja lo demás donde iba; el reloj real reinicia todo al cambiar el día',async()=>{
  const x=chat(base());
  await registrar(x,'Necesito 60 cajas de leche UHT para el lunes 14 de diciembre');
  const s=x.s();avanzarReloj(s,120);
  const n=reiniciarAlameda(s,{hoy:HOY});
  assert.equal(n.casos.filter(c=>c.cliente===ALA).length,0,'sin casos de La Alameda');
  assert.equal(chatDe(n,ALA).length,0,'sin su chat');
  assert.ok(!tms(n).viajes.some(v=>v.paradas.some(q=>q.cliente===ALA)),'sin sus viajes');
  assert.deepEqual([n.hoy,n.min],[s.hoy,s.min],'el reloj sigue en la misma hora simulada');
  const otros=z=>z.casos.filter(c=>c.cliente!==ALA).map(c=>`${c.id}:${(c.entregas||[]).map(e=>e.estado).join(',')}`).join(' ');
  assert.equal(otros(n),otros(s),'los pedidos de los demás clientes quedan igual');
  // Reinicio automático de medianoche (día real distinto): todo vuelve al escenario del nuevo día.
  const vieja=structuredClone(s);vieja.base={...vieja.base,diaReal:'2026-12-01'};
  const v=vigente(vieja);
  assert.notEqual(v.base.diaReal,'2026-12-01');
  assert.equal(v.casos.filter(c=>c.cliente===ALA).length,0);
  assert.ok(v.reinicio?.motivo&&/medianoche/.test(v.reinicio.motivo));
});

test('Ley de entregas: lunes a viernes 08:00–18:00, sábados 08:00–12:00; domingos y feriados no se entrega',async()=>{
  const {horarioEntrega,esHabil,ventanaLegal}=await import('../lib/sie/base.js');
  assert.deepEqual(horarioEntrega('2026-12-15'),{desde:'08:00',hasta:'18:00'});
  assert.deepEqual(horarioEntrega('2026-12-19'),{desde:'08:00',hasta:'12:00'});
  assert.equal(horarioEntrega('2026-12-20'),null,'domingo');
  for(const f of ['2026-12-25','2027-01-01','2027-03-26','2027-07-28'])assert.equal(esHabil(f),false,`${f} es feriado`);
  assert.deepEqual(ventanaLegal('2026-12-19',{desde:'09:00',hasta:'13:00'}),{desde:'09:00',hasta:'12:00'},'el sábado se recorta a las 12:00');
  const x=chat(base());
  assert.match(await x.dice('Necesito 100 cajas de UHT para el viernes 25 de diciembre'),/feriado \(Navidad\)/);
  const y=chat(base());
  await y.dice('Necesito 100 cajas de UHT para el sábado 19 de diciembre');await y.dice('sí');
  assert.match(await y.dice('entrégame de 11:00 a 14:00'),/sábado|sáb 19 dic entregamos de 08:00 a 12:00/);
  const z=chat(base());
  await z.dice('Necesito 100 cajas de UHT para el martes 15 de diciembre');await z.dice('sí');
  assert.match(await z.dice('entrégame de 06:00 a 09:00'),/entregamos de 08:00 a 18:00/);
  // Ningún viaje programado de los próximos días sale de la ley.
  const s=base();
  for(const v of tms(s).viajes.filter(v=>v.fecha>HOY&&v.estado!=='CANCELADO'))for(const q of v.paradas){
    const h=horarioEntrega(v.fecha);assert.ok(h&&q.ventana.desde>=h.desde&&q.ventana.hasta<=h.hasta,`${v.id} ${v.fecha} ${q.ventana.desde}-${q.ventana.hasta}`);
  }
});

test('«Siguiente hito» del pedido: producción en vivo → almacén → picking/packing → despacho con guía → ruta → entrega y pago',async()=>{
  const {siguienteHitoPedido,resumenRecorrido}=await import('../lib/sie/recorrido_pedido.js');
  const x=chat(base());
  await x.dice('Necesito 300 cajas de leche UHT para el lunes 14 de diciembre');
  await x.dice('opción A');
  for(const m of ['sí','sí, es correcta','sí, a crédito','sí, de acuerdo'])await x.dice(m);
  assert.match(await x.dice('sí, confirmo y registra el pedido'),/Registré tu pedido/);
  const s=x.s(),c=x.caso();
  assert.equal(resumenRecorrido(s).pedido,c.pedido.id);
  const pasos=[];let h,antes='';
  for(let i=0;i<40;i++){h=siguienteHitoPedido(s,{});if(h.fin)break;pasos.push(h);}
  assert.ok(h.fin,'el recorrido termina');
  assert.match(h.detalle,/crédito: plazo hasta/,'al final se informa el plazo del crédito');
  const orden=['Producción','Almacén','Almacén (WMS)','Despacho','Transporte','Entrega y pago'];
  for(const p of orden)assert.ok(pasos.some(x=>x.paso===p),`pasa por ${p}`);
  assert.equal(new Set(pasos.map(p=>p.titulo)).size,pasos.length,'ningún paso se repite');
  const prod=pasos.find(p=>p.paso==='Producción');
  assert.equal(prod.ir.agente,'A2');assert.match(prod.detalle,new RegExp(c.pedido.id),'la OP muestra el pedido de La Alameda');
  assert.ok(pasos.find(p=>p.paso==='Despacho').ir.viaje,'el despacho lleva a la torre de control con el viaje');
  for(const p of pasos){const t=p.hora;assert.ok(t>=antes,'el reloj solo avanza');antes=t;}
  // Producción antes que el picking de la entrega que sale de esa OP
  const iProd=pasos.findIndex(p=>p.paso==='Almacén'),iPick=pasos.findLastIndex(p=>p.paso==='Almacén (WMS)');
  assert.ok(iProd<iPick,'el lote llega al almacén antes de preparar la entrega que lo usa');
  assert.ok(c.entregas.every(e=>['ENTREGADA','ENTREGA_PARCIAL'].includes(e.estado)));
});
