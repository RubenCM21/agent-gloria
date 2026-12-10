// El chat del cliente: lista de confirmación, alcance del horario, abono previo y cambios de fecha sin personas.
import test from 'node:test';
import assert from 'node:assert/strict';
import {nuevaSesion} from '../lib/sie/orquestador.js';
import {atender,interpretarTurno} from '../lib/sie/conversacion.js';
import {mundo} from './sie_mundo.mjs';
import {responderCambio,proponerCambio} from '../lib/sie/cambios.js';
import {siguienteHabil} from '../lib/sie/base.js';

function sesion(){
  let s=nuevaSesion('normal');
  const dice=async m=>{const r=atender(s,m,await interpretarTurno(s,m));s=r.estado;return r.respuesta.texto;};
  return {dice,s:()=>s,caso:()=>s.casos.at(-1)};
}

test('No pide confirmar el pedido hasta tener confirmados la entrega, el horario, el pago y el precio',async()=>{
  const x=sesion();
  await x.dice('Quiero 200 cajas de leche UHT para el 18 de diciembre');
  const t1=await x.dice('Sí');
  assert.ok(!x.caso().pedido,'Aceptar la entrega no registra el pedido');
  assert.ok(!/¿Registro el pedido/.test(t1),'Todavía faltan cosas por confirmar');
  const t2=await x.dice('Sí');
  assert.match(t2,/¿(Registro el pedido ahora|Lo registro)\?/);
  assert.ok(!x.caso().pedido);
  const t3=await x.dice('Confirmo el pedido');
  assert.match(t3,/Registré tu pedido PED-001/);
  assert.ok(x.caso().pedido);
});

test('Ya registrado el pedido, "gracias" y "ok" no reabren alternativas ni cotización',async()=>{
  const x=sesion();
  for(const m of ['Quiero 200 cajas de leche UHT para el 18 de diciembre','Sí','Sí','Confirmo el pedido'])await x.dice(m);
  for(const m of ['gracias','ok','listo']){
    const t=await x.dice(m);
    assert.ok(!/alternativ|cotizaci|¿Cuál prefieres|¿Te sirve/i.test(t),`"${m}" no debe volver a ofrecer: ${t}`);
  }
  assert.equal(x.s().casos.length,1);
});

test('Con varias entregas pregunta el alcance del horario y lo aplica solo a lo que el cliente dijo',async()=>{
  const x=sesion();
  await x.dice('Quiero 300 cajas de leche UHT para el 18 de diciembre');
  await x.dice('Opción A');
  const t=await x.dice('Necesito que me lo entreguen entre las 9 y las 11');
  assert.match(t,/todos tus pedidos.*solo a este pedido.*entrega en particular/s);
  assert.equal(x.s().clientes.find(k=>k.id==='CLI-LA-001').ventana.desde,'08:00','Todavía no cambia nada');
  const t2=await x.dice('solo este pedido');
  assert.match(t2,/09:00 a 11:00 para este pedido/);
  const c=x.caso();
  assert.deepEqual(c.ventana,{desde:'09:00',hasta:'11:00'});
  assert.equal(x.s().clientes.find(k=>k.id==='CLI-LA-001').ventana.desde,'08:00','El horario habitual no se toca');
});

test('Pedido sobre la línea: primero se abona a la deuda y solo queda el crédito pendiente',async()=>{
  const x=sesion();
  for(const m of ['Quiero 300 cajas de leche UHT para el 18 de diciembre','Opción A','A crédito','Sí'])await x.dice(m);
  const t=await x.dice('Confirmo el pedido');
  assert.match(t,/abonar S\/ 3,240\.00/);
  assert.ok(!x.caso().pedido,'No se registra el pedido sin el abono');
  const t2=await x.dice('Sí');
  assert.match(t2,/abon/i);
});

test('Si el cliente rechaza la nueva fecha, A1 propone sola la siguiente sin pasar por una persona',()=>{
  const w=mundo('normal');
  w.hacer('nuevo_pedido',{lineas:[{producto:'PRD-001',cajas:100}],fecha:w.d(3),pago:'CONTADO'},'ejecutivo');
  w.hacer('aceptar_alternativa',{opcion:'A'},'cliente');
  w.hacer('enviar_solicitud',{},'cliente');
  const c=w.caso();
  proponerCambio(w.s,c,1,{causa:'Prueba',fecha:siguienteHabil(w.d(5)),origen:'OPERACION'});
  const primero=c.cambios.at(-1);
  assert.equal(primero.estado,'POR_CLIENTE');
  responderCambio(w.s,c,{cambio:primero.id,acepta:false},{actor:'cliente'});
  const segundo=c.cambios.at(-1);
  assert.equal(primero.estado,'RECHAZADO_CLIENTE');
  assert.notEqual(segundo.id,primero.id,'Hay una propuesta nueva');
  assert.equal(segundo.estado,'POR_CLIENTE');
  assert.ok(segundo.fechaNueva>primero.fechaNueva,'La nueva fecha es posterior');
  assert.equal(w.pendiente('RESOLVER_CAMBIO'),undefined,'Ninguna persona interviene');
});
