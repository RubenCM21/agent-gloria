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
  assert.match(t1,/Horario de recepción/);
  const t1b=await x.dice('Sí');assert.match(t1b,/Lugar de entrega/,'Después del horario pregunta la dirección');
  assert.deepEqual(Object.keys(x.caso().confirmado).sort(),['ventana'],'Lo confirmado queda anotado');
  const t1c=await x.dice('Sí, es correcta');assert.match(t1c,/Forma de pago/);
  assert.ok(!/Lugar de entrega/.test(t1c)&&!/Horario de recepción/.test(t1c),'Lo ya confirmado no se vuelve a preguntar');
  const t1d=await x.dice('Sí');assert.match(t1d,/Precio/);
  const t2=await x.dice('Sí');
  assert.match(t2,/¿Confirmas todas estas condiciones y autorizas que registre tu pedido\?/);
  assert.ok(!x.caso().pedido);
  const t3=await x.dice('Confirmo el pedido');
  assert.match(t3,/Registré tu pedido PED-001/);
  assert.ok(x.caso().pedido);
});

test('Ya registrado el pedido, "gracias" y "ok" no reabren alternativas ni cotización',async()=>{
  const x=sesion();
  for(const m of ['Quiero 200 cajas de leche UHT para el 18 de diciembre','Sí','Sí, todo bien','Confirmo el pedido'])await x.dice(m);
  for(const m of ['gracias','ok','listo']){
    const t=await x.dice(m);
    assert.ok(!/alternativ|cotizaci|¿Cuál prefieres|¿Te sirve/i.test(t),`"${m}" no debe volver a ofrecer: ${t}`);
  }
  assert.equal(x.s().casos.length,1);
});

test('Con varias entregas pregunta el alcance del horario y lo aplica solo a lo que el cliente dijo',async()=>{
  const x=sesion();
  await x.dice('Quiero 800 cajas de leche UHT para el 18 de diciembre');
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
  for(const m of ['Quiero 300 cajas de leche UHT para el 18 de diciembre','Opción A','Sí','Sí','A crédito','Sí, todo bien'])await x.dice(m);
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

test('La dirección de entrega se pregunta, se puede cambiar por el chat y queda confirmada para el transporte',async()=>{
  const x=sesion();
  for(const m of ['Quiero 200 cajas de leche UHT para el 18 de diciembre','Sí','Sí'])await x.dice(m);
  const t=await x.dice('Quiero cambiar la dirección');
  assert.match(t,/¿Cuál es la dirección/);
  const t2=await x.dice('Av. Javier Prado Este 1234, San Borja');
  assert.match(t2,/entregaremos en Av\. Javier Prado Este 1234, San Borja/);
  assert.equal(x.caso().destino.direccion,'Av. Javier Prado Este 1234, San Borja');
  assert.ok(x.caso().destino.confirmada&&x.caso().destino.cambiada);
  assert.ok(!/Lugar de entrega: Av\. Ejemplo/.test(t2),'No vuelve a preguntar la dirección');
});

test('Si el cliente rechaza las fechas, el agente no dice que no: pregunta qué día le conviene y recotiza',async()=>{
  const x=sesion();
  await x.dice('Quiero 250 cajas de leche UHT para el 17 de diciembre');
  const t=await x.dice('No me sirve, prefiero otra fecha');
  assert.match(t,/¿Para qué día te conviene\?/);
  assert.ok(!/no (puedo|se puede)/i.test(t));
  const t2=await x.dice('Mejor el 19 de diciembre');
  assert.match(t2,/Cambié la fecha solicitada al sáb 19 dic/);
});

test('Orden de preguntas: opción, horario, dirección, pago y precio, uno por vez; «todo bien» no confirma lo que no se preguntó',async()=>{
  const w=mundo();
  const di=async m=>{const tu=await interpretarTurno(w.s,m);const r=atender(w.s,m,tu);w.s=r.estado;return r.respuesta.texto;};
  const c=()=>w.s.casos.at(-1);
  await di('quiero 100 cajas de leche entera para el '+w.d(3).slice(8)+' de diciembre');
  assert.deepEqual(c().pregunta,['opcion']);
  assert.match(await di('sí, me sirve'),/Horario de recepción/);
  assert.match(await di('todo bien'),/Lugar de entrega/,'«todo bien» solo confirma el horario');
  assert.match(await di('sí'),/Forma de pago/);
  assert.match(await di('ok'),/Precio/);
  assert.ok(!c().confirmado.precio);
  assert.match(await di('de acuerdo'),/¿Confirmas todas estas condiciones y autorizas que registre tu pedido\?/);
  assert.deepEqual(c().confirmado,{ventana:true,direccion:true,pago:true,precio:true});
});

test('Una respuesta corta no cambia el pedido aunque la IA devuelva cantidades, fechas u horas del contexto',async()=>{
  const w=mundo();
  const di=async(m,extra={})=>{const tu={...await interpretarTurno(w.s,m),...extra};const r=atender(w.s,m,tu);w.s=r.estado;return r.respuesta.texto;};
  await di('quiero 100 cajas de leche entera para el '+w.d(3).slice(8)+' de diciembre');
  const id=w.s.casos.at(-1).id,casos=w.s.casos.length;
  const fantasma={lineas_sugeridas:[{id:'PRD-001',cantidad:700}],cantidad:700,producto:'PRD-001',fecha_deseada:w.d(9),ventana_desde:'14:00',ventana_hasta:'17:00',descuento_pct:8};
  assert.match(await di('sí, me sirve',fantasma),/Horario de recepción/);
  assert.match(await di('sí',fantasma),/Lugar de entrega/);
  const c=w.s.casos.at(-1);
  assert.equal(w.s.casos.length,casos,'no se abrió otro pedido');
  assert.equal(c.id,id);assert.equal(c.lineas[0].cajas,100);
  assert.equal(c.negDescuento,undefined,'no se pidió ningún descuento');
});

test('Varias decisiones en un solo mensaje se reconocen todas y no se vuelve a preguntar lo confirmado',async()=>{
  const x=sesion();
  await x.dice('quiero 300 cajas de leche UHT para el 17 de diciembre');
  const t=await x.dice('quiero 200 cajas para el 17 de diciembre, con descuento del 9 por ciento a crédito, y quiero cambiar mi ventana de 1 a 2 pm solo para este pedido, y mantener la misma dirección');
  const c=x.caso();
  assert.equal(c.lineas[0].cajas,200);
  assert.equal(c.fechaSolicitada.slice(5),'12-17');
  assert.equal(c.pago,'CREDITO');
  assert.equal(c.confirmado.pago,true);
  assert.equal(c.confirmado.ventana,true);
  assert.equal(c.confirmado.direccion,true);
  assert.equal(c.negDescuento?.porcentaje??c.negDescuento?.solicitado??9,9);
  assert.doesNotMatch(t,/Horario de recepción|Forma de pago:|lugar de entrega:/);
  const t2=await x.dice('opción A');
  assert.equal(x.caso().confirmado.ventana,true,'La opción no borra lo ya confirmado');
  assert.doesNotMatch(t2,/¿Te sirve ese horario|¿Está bien así o prefieres otra forma de pago/);
});

test('Las decisiones pueden llegar de a una, de a dos o juntas, y lo confirmado se conserva',async()=>{
  const x=sesion();
  await x.dice('quiero 250 cajas de leche UHT para el 18 de diciembre');
  await x.dice('a crédito');
  await x.dice('ventana de 9 a 10 am solo para este pedido y misma dirección');
  const c=x.caso();
  assert.equal(c.confirmado.pago,true);assert.equal(c.confirmado.ventana,true);assert.equal(c.confirmado.direccion,true);
  const t=await x.dice('opción A');
  assert.ok(x.caso().aceptacion,'Eligió la opción');
  assert.equal(x.caso().confirmado.pago,true);
  assert.doesNotMatch(t,/Dime con qué opción|¿Con cuál de las opciones/);
});
