import test from 'node:test';
import assert from 'node:assert/strict';
import {nuevaSesion} from '../lib/sie/orquestador.js';
import {atender,interpretarTurno,pareceDireccion,dirHabitual} from '../lib/sie/conversacion.js';
import {ejecutar} from '../lib/sie/motor.js';
import {clasificar} from '../lib/sie/afirmacion.js';
import {migrar,vigente} from '../lib/sie/persistencia.js';
import {VERSION} from '../lib/sie/maestro.js';

function sesion(){
  let s=nuevaSesion('normal');
  const dice=async m=>{const r=atender(s,m,await interpretarTurno(s,m));s=r.estado;return r.respuesta.texto;};
  return {dice,s:()=>s,caso:()=>s.casos.filter(c=>c.estado==='ABIERTO'&&!c.simulado).at(-1)||s.casos.at(-1),poner:x=>{s=x;}};
}
const hastaResumen=async x=>{
  await x.dice('quiero 100 cajas de leche UHT para el 18 de diciembre');
  await x.dice('sí, mantén nuestra dirección habitual, entrégame entre las 9 y las 11 y pago a crédito');
  return x.dice('sí, de acuerdo con el precio');
};

test('Clasificador: una aceptación limpia no es lo mismo que «sí, pero…»',()=>{
  const SI=['Sí','Perfecto','Sí, confirmo el pedido','Está bien, acepto ese precio'];
  const MIXTO=['Sí, pero no estoy de acuerdo con ese horario','Sí al precio, pero no a la fecha','La dirección está bien, pero prefiero pagar al contado','Acepto las cantidades, aunque necesito un descuento','Todo está bien excepto el horario','Confirmo el precio, pero todavía no el pedido','Si me entregas el viernes, acepto'];
  for(const t of SI)assert.equal(clasificar(t),'SI',t);
  for(const t of MIXTO)assert.equal(clasificar(t),'MIXTO',t);
  assert.equal(clasificar('No confirmes todavía'),'NO');
  assert.notEqual(clasificar('Quizá podría pagar al contado'),'SI');
});

test('Direcciones: «la dirección está bien» no es una dirección nueva; una calle con número sí',()=>{
  assert.equal(pareceDireccion('está bien y pago al contado'),false);
  assert.equal(pareceDireccion('la misma de siempre'),false);
  assert.equal(pareceDireccion('Av. Javier Prado Este 1234, San Borja'),true);
  for(const t of ['la dirección está bien','la dirección habitual','la misma dirección','la de siempre','mantén nuestra dirección','entrega en nuestro local habitual'])assert.equal(dirHabitual(t),true,t);
});

test('Confirmar la última condición NO registra el pedido: primero el resumen final y luego una aceptación aparte',async()=>{
  const x=sesion();
  const t=await hastaResumen(x);
  assert.match(t,/resumen de tu pedido/);
  assert.match(t,/¿Confirmas todas estas condiciones y autorizas que registre tu pedido\?/);
  assert.equal(x.caso().pedido,undefined,'Todavía no hay pedido');
  assert.ok(x.caso().resumenFinal,'El resumen presentado queda guardado');
  assert.equal(x.caso().confirmacionFinal,null);
  const t2=await x.dice('sí, confirmo el pedido');
  assert.match(t2,/Registré tu pedido/);
  const c=x.caso();
  assert.ok(c.pedido);
  assert.equal(c.confirmacionFinal.firma,c.resumenFinal.firma);
  assert.match(c.confirmacionFinal.mensaje,/confirmo el pedido/);
});

test('Respuestas mixtas o negativas al resumen no registran nada; cambiar una condición invalida el resumen',async()=>{
  const x=sesion();
  await hastaResumen(x);
  const r1=await x.dice('Sí, pero no estoy de acuerdo con la fecha');
  assert.match(r1,/no confirmo nada todavía/);
  assert.equal(x.caso().pedido,undefined);
  const r2=await x.dice('No confirmes todavía');
  assert.equal(x.caso().pedido,undefined);
  assert.match(r2,/no registro nada todavía/);
  const firmaVieja=x.caso().resumenFinal.firma;
  await x.dice('quiero 120 cajas');
  const c=x.caso();
  assert.equal(c.pedido,undefined);
  assert.notEqual(c.resumenFinal?.firma,firmaVieja,'El resumen anterior ya no vale');
  assert.equal(c.confirmacionFinal??null,null);
  assert.equal(c.confirmado.ventana,true,'El horario confirmado se conserva al cambiar la cantidad');
});

test('El servidor rechaza pedidos sin confirmación final aunque se llame a la API directamente',async()=>{
  const x=sesion();
  await hastaResumen(x);
  const c=x.caso();
  const r=ejecutar(x.s(),{accion:'enviar_solicitud',params:{caso:c.id},rol:'cliente'});
  assert.equal(r.ok,true);
  assert.equal(r.resultado.codigo,'RECHAZO_VALIDABLE');
  assert.match(r.resultado.causa,/confirmación final/);
  assert.equal(r.estado.casos.find(k=>k.id===c.id).pedido,undefined);
  // Un cliente no puede fabricar la constancia sin haber respondido en el chat después del resumen.
  const r2=ejecutar(x.s(),{accion:'confirmar_final',params:{caso:c.id},rol:'cliente'});
  assert.equal(r2.ok,false);
});

test('Un segundo «sí» no crea otro pedido',async()=>{
  const x=sesion();
  await hastaResumen(x);
  await x.dice('sí, confirmo el pedido');
  const antes=x.s().casos.filter(c=>c.pedido).length;
  await x.dice('sí, confirmo el pedido');
  assert.equal(x.s().casos.filter(c=>c.pedido).length,antes);
});

test('Condiciones en cualquier orden: pago y dirección habitual antes de la fecha',async()=>{
  const x=sesion();
  const t1=await x.dice('hola, quiero 100 cajas de leche UHT');
  assert.match(t1,/¿Para qué día/);
  const t2=await x.dice('voy a pagar al contado');
  assert.match(t2,/pago al contado/);
  assert.doesNotMatch(t2,/cuéntame un poco más/i);
  await x.dice('para el viernes 18 de diciembre');
  const c=x.caso();
  assert.equal(c.pago,'CONTADO');
  assert.equal(c.confirmado.pago,true,'El pago ya dicho no se vuelve a preguntar');
  await x.dice('sí, mantén nuestra dirección habitual y entrégame entre las 9 y las 11');
  assert.equal(x.caso().destino.confirmada,true);
  assert.equal(x.caso().confirmado.ventana,true);
});

test('Una dirección inválida se rechaza y la nueva se confirma',async()=>{
  const x=sesion();
  await x.dice('quiero 100 cajas de leche UHT para el 18 de diciembre');
  await x.dice('quiero cambiar la dirección');
  const t=await x.dice('cerca del parque, no recuerdo el número');
  assert.match(t,/No logro identificar esa dirección/);
  const t2=await x.dice('Av. Javier Prado Este 1234, San Borja');
  assert.match(t2,/entregaremos en Av\. Javier Prado Este 1234, San Borja/);
  assert.equal(x.caso().destino.confirmada,true);
});

test('Persistencia: durante el día la sesión se conserva; a medianoche (día real nuevo) todo vuelve al escenario inicial',async()=>{
  const {escenarioOperativo}=await import('../lib/sie/escenario.js');
  const s=escenarioOperativo();s.chat=[{rol:'cliente',texto:'quiero 100 cajas de leche UHT'}];
  const m=vigente(structuredClone(s));
  assert.equal(m.chat.length,1,'El mismo día la conversación sigue igual');
  assert.equal(m.reinicio,undefined);
  const ayer=structuredClone(s);ayer.base.diaReal='2020-01-01';
  const n=vigente(ayer);
  assert.equal(n.version,VERSION);
  assert.equal(n.chat.length,0,'A medianoche el caso de La Alameda empieza limpio');
  assert.match(n.reinicio.motivo,/medianoche/);
  assert.equal(migrar(null),null);
});

test('Una sesión de una versión anterior al plan de 24 h se rearma con el escenario nuevo (con o sin conversación)',async()=>{
  const {vigente}=await import('../lib/sie/persistencia.js');
  const {escenarioOperativo}=await import('../lib/sie/escenario.js');
  const {VERSION}=await import('../lib/sie/maestro.js');
  const vieja=escenarioOperativo();vieja.version=8;
  const nueva=vigente(vieja);
  assert.notEqual(nueva,vieja);assert.equal(nueva.version,VERSION);assert.equal(nueva.migraciones.at(-1).renovada,true);
  const usada=escenarioOperativo();usada.version=8;usada.chat=[{rol:'cliente',texto:'hola'}];
  const m=vigente(usada);
  assert.notEqual(m,usada);assert.equal(m.chat.length,0);assert.match(m.reinicio.motivo,/se actualizó el sistema/);
});
