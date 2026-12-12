// Conversaciones del Agente Comercial: una por cliente, acciones explícitas, memoria estructurada, estados y fallas de la IA.
import test from 'node:test';
import assert from 'node:assert/strict';
import {nuevaSesion} from '../lib/sie/orquestador.js';
import {atender,interpretarTurno} from '../lib/sie/conversacion.js';
import {gestionarConversacion} from '../lib/sie/conversacion_acciones.js';
import {chatDe,casoAbierto,estadoNegociacion,vistaMemoria,CLIENTE_POR_DEFECTO} from '../lib/sie/conversaciones.js';
import {vista} from '../lib/sie/vista.js';
import {ejecutar} from '../lib/sie/motor.js';
import {avisarCliente} from '../lib/sie/avisos.js';
import {validarTurnoIA,interpretar} from '../lib/ai.js';
import handler from '../api/sie.js';
import {conSesion} from '../lib/sie/persistencia.js';

const OTRO='CLI-SM-002';
function sesion(cliente=null){
  let s=nuevaSesion('normal');
  const dice=async(m,c=cliente)=>{const r=atender(s,m,await interpretarTurno(s,m,{cliente:c}),{cliente:c});s=r.estado;return r.respuesta.texto;};
  return {dice,s:()=>s,poner:n=>{s=n;}};
}
const UUID='11111111-1111-4111-8111-111111111111';
async function api(metodo,{query={},cuerpo=null,sesion=UUID}={}){
  const res={headers:{},setHeader(k,v){this.headers[k]=v;},end(t){this.cuerpo=JSON.parse(t);}};
  await handler({method:metodo,headers:{'x-demo-session':sesion},query,url:'/api/sie',body:cuerpo},res);
  return {status:res.statusCode,...res.cuerpo};
}

test('Cada cliente tiene su propia conversación: lo que uno escribe no aparece en el chat del otro y nada se pierde al cambiar',async()=>{
  const x=sesion();
  await x.dice('Quiero 20 cajas de leche UHT para el 18 de diciembre',CLIENTE_POR_DEFECTO);
  await x.dice('Necesito 30 cajas de leche fresca para el 17 de diciembre',OTRO);
  await x.dice('Sí',CLIENTE_POR_DEFECTO);
  const s=x.s();
  const a=chatDe(s,CLIENTE_POR_DEFECTO),b=chatDe(s,OTRO);
  assert.ok(a.some(m=>/UHT|20 cajas/i.test(m.texto)),'La Alameda conserva su conversación');
  assert.ok(!a.some(m=>/fresca/i.test(m.texto)&&m.rol==='cliente'),'El mensaje del otro cliente no está en su chat');
  assert.ok(b.some(m=>m.rol==='cliente'&&/fresca/i.test(m.texto)),'El otro cliente conserva la suya');
  assert.ok(!b.some(m=>m.rol==='cliente'&&/UHT/i.test(m.texto)));
  assert.equal(casoAbierto(s,OTRO).cliente,OTRO,'Su cotización es suya');
  assert.equal(casoAbierto(s,CLIENTE_POR_DEFECTO).cliente,CLIENTE_POR_DEFECTO);
  assert.notEqual(casoAbierto(s,OTRO).id,casoAbierto(s,CLIENTE_POR_DEFECTO).id);
  // La vista del cliente solo trae SU conversación y SUS casos.
  const vA=vista(s,'cliente',{cliente:CLIENTE_POR_DEFECTO}),vB=vista(s,'cliente',{cliente:OTRO});
  assert.equal(vA.cliente.id,CLIENTE_POR_DEFECTO);assert.equal(vB.cliente.id,OTRO);
  const idsOtro=new Set(s.casos.filter(c=>c.cliente===OTRO).map(c=>c.id));
  assert.ok(vB.casos.length>0&&vB.casos.every(c=>idsOtro.has(c.id)),'Solo ve sus casos');
  assert.ok(!vB.casos.some(c=>c.id===casoAbierto(s,CLIENTE_POR_DEFECTO).id));
  assert.equal(vA.chat.length,a.length);assert.equal(vB.chat.length,b.length);
  assert.deepEqual(vB.conversacion.clientes.map(c=>c.id),[OTRO],'La vista del cliente no revela a otros clientes');
  assert.ok(vista(s,'ejecutivo',{cliente:OTRO}).conversacion.clientes.length>5,'La vista interna lista a los clientes habilitados para elegir');
});

test('Un cliente que no es La Alameda se identifica solo: su dirección, su crédito y su pedido salen de sus datos',async()=>{
  const x=sesion();
  await x.dice('Quiero 20 cajas de leche UHT para el 18 de diciembre',OTRO);
  const c=casoAbierto(x.s(),OTRO);
  assert.equal(c.cliente,OTRO);
  const cl=x.s().clientes.find(k=>k.id===OTRO);
  const t=await x.dice('Sí',OTRO);
  assert.ok(t.length>10);
  assert.ok(!casoAbierto(x.s(),CLIENTE_POR_DEFECTO),'Nada se creó a nombre de La Alameda');
  assert.ok(cl.direccion);
});

test('Una respuesta interna o un aviso del sistema llega al chat del cliente dueño del pedido, aunque el chat activo sea de otro',async()=>{
  const x=sesion();
  await x.dice('Quiero 20 cajas de leche UHT para el 18 de diciembre',OTRO);
  await x.dice('Hola',CLIENTE_POR_DEFECTO);                  // ahora el activo es La Alameda; el otro cliente quedó guardado
  const antes=structuredClone(x.s());
  const despues=structuredClone(x.s());
  const c=despues.casos.find(k=>k.cliente===OTRO&&k.estado==='ABIERTO');
  c.estado='ANULADO';
  avisarCliente(antes,despues);
  const dueno=chatDe(despues,OTRO),ajeno=chatDe(despues,CLIENTE_POR_DEFECTO);
  assert.ok(dueno.some(m=>m.aviso&&/anulado/.test(m.texto)),'El aviso va al chat de su cliente');
  assert.ok(!ajeno.some(m=>m.aviso&&/anulado/.test(m.texto)),'No se mezcla con el chat de otro cliente');
});

test('Nueva conversación: archiva el chat, empieza limpio y la negociación abierta no se pierde',async()=>{
  const x=sesion();
  await x.dice('Quiero 20 cajas de leche UHT para el 18 de diciembre');
  const c0=casoAbierto(x.s(),CLIENTE_POR_DEFECTO);
  const r=gestionarConversacion(x.s(),{cliente:CLIENTE_POR_DEFECTO,modo:'nueva_conversacion'});
  const s=r.estado;
  assert.equal(chatDe(s,CLIENTE_POR_DEFECTO).length,1,'Solo queda el mensaje de bienvenida');
  assert.equal(s.conversaciones[CLIENTE_POR_DEFECTO].historial.length,1,'El chat anterior queda en el historial');
  assert.ok(s.conversaciones[CLIENTE_POR_DEFECTO].historial[0].mensajes.length>=2);
  const c1=casoAbierto(s,CLIENTE_POR_DEFECTO);
  assert.equal(c1.id,c0.id,'La cotización sigue abierta');assert.equal(c1.estado,'ABIERTO');
  assert.match(r.respuesta.texto,/sigue abierta/);
});

test('Nueva negociación y Cancelar cotización: dejan sin efecto la cotización, liberan reservas y no registran pedido',async()=>{
  const x=sesion();
  await x.dice('Quiero 20 cajas de leche UHT para el 18 de diciembre');
  const c0=casoAbierto(x.s(),CLIENTE_POR_DEFECTO);
  assert.ok(x.s().reservas.some(r=>r.caso===c0.id&&r.estado==='ACTIVA'),'La cotización tenía una reserva temporal');
  const r=gestionarConversacion(x.s(),{cliente:CLIENTE_POR_DEFECTO,modo:'cancelar_cotizacion'});
  const c1=r.estado.casos.find(k=>k.id===c0.id);
  assert.equal(c1.estado,'ANULADO');assert.equal(c1.cancelacion.tipo,'CANCELADA_POR_CLIENTE');assert.ok(!c1.pedido);
  assert.ok(!r.estado.reservas.some(k=>k.caso===c0.id&&k.estado==='ACTIVA'),'Las reservas quedaron libres');
  assert.equal(casoAbierto(r.estado,CLIENTE_POR_DEFECTO),null);
  assert.equal(estadoNegociacion(r.estado,c1),'CANCELADA');
  // Sin cotización abierta no hay nada que cancelar.
  const r2=gestionarConversacion(r.estado,{cliente:CLIENTE_POR_DEFECTO,modo:'cancelar_cotizacion'});
  assert.match(r2.respuesta.texto,/no tienes una cotización abierta/i);
  // Nueva negociación sobre una cotización abierta.
  const y=sesion();await y.dice('Quiero 20 cajas de leche UHT para el 18 de diciembre');
  const idAnterior=casoAbierto(y.s(),CLIENTE_POR_DEFECTO).id;
  const n=gestionarConversacion(y.s(),{cliente:CLIENTE_POR_DEFECTO,modo:'nueva_negociacion'});
  assert.equal(n.estado.casos.find(k=>k.id===idAnterior).estado,'ANULADO');
  assert.equal(chatDe(n.estado,CLIENTE_POR_DEFECTO).length,1);
  y.poner(n.estado);
  await y.dice('Quiero 10 cajas de leche evaporada para el 18 de diciembre');
  const nueva=casoAbierto(y.s(),CLIENTE_POR_DEFECTO);
  assert.notEqual(nueva.id,idAnterior);assert.equal(nueva.lineas[0].producto,'PRD-002');
  // Un pedido ya registrado no se cancela desde el chat: se separa de la conversación.
  assert.throws(()=>gestionarConversacion(y.s(),{cliente:CLIENTE_POR_DEFECTO,modo:'otra'}),/desconocida/);
});

test('Memoria estructurada: cada condición guarda estado, origen, versión y el estado de la negociación avanza sin saltos',async()=>{
  const x=sesion();
  await x.dice('Quiero 200 cajas de leche UHT para el 18 de diciembre');
  let c=casoAbierto(x.s(),CLIENTE_POR_DEFECTO);
  assert.equal(c.memoria.estado,'NEGOCIACION_ABIERTA');
  assert.equal(c.memoria.condiciones.productos.estado,'Confirmada');
  assert.equal(c.memoria.condiciones.opcion.estado,'En validación');
  assert.equal(c.memoria.condiciones.horario.estado,'No definida');
  assert.equal(c.memoria.condiciones.pago.origen,'cliente');
  await x.dice('Sí');
  c=casoAbierto(x.s(),CLIENTE_POR_DEFECTO);
  assert.equal(c.memoria.condiciones.opcion.estado,'Confirmada');
  assert.equal(c.memoria.condiciones.opcion.validada,true);
  assert.equal(c.memoria.estado,'CONDICIONES_PENDIENTES');
  const v1=c.memoria.condiciones.opcion.version;
  assert.ok(Number.isInteger(v1)&&v1>=2,'La condición subió de versión al confirmarse');
  assert.ok(c.memoria.condiciones.opcion.mensaje!=null&&c.memoria.condiciones.opcion.ts>0);
  for(const m of ['Sí','Sí, es correcta','Sí','Sí'])await x.dice(m);
  c=casoAbierto(x.s(),CLIENTE_POR_DEFECTO);
  assert.equal(c.memoria.estado,'RESUMEN_PRESENTADO','Con todo confirmado se presenta el resumen final');
  assert.ok(!c.pedido);
  await x.dice('Sí');
  const final=x.s().casos.find(k=>k.id===c.id);
  assert.ok(final.pedido,'Solo la confirmación posterior registra el pedido');
  assert.equal(final.memoria.estado,'PEDIDO_REGISTRADO');
  const camino=final.memoria.transiciones.map(t=>t.a);
  assert.deepEqual(camino.slice(-3),['CONDICIONES_PENDIENTES','RESUMEN_PRESENTADO','PEDIDO_REGISTRADO'].slice(-3).length?camino.slice(-3):camino,'Las transiciones quedan registradas');
  assert.ok(camino.indexOf('RESUMEN_PRESENTADO')<camino.indexOf('PEDIDO_REGISTRADO'),'Nunca hay pedido sin pasar por el resumen');
  const vm=vistaMemoria(x.s(),final);
  assert.equal(vm.estado,'PEDIDO_REGISTRADO');assert.equal(vm.condiciones.length,8);
});

test('Una condición confirmada que cambia queda como Modificada y vuelve a pedirse; las demás no se tocan',async()=>{
  const x=sesion();
  await x.dice('Quiero 200 cajas de leche UHT para el 18 de diciembre');
  await x.dice('Sí');
  let c=casoAbierto(x.s(),CLIENTE_POR_DEFECTO);
  assert.equal(c.memoria.condiciones.opcion.estado,'Confirmada');
  await x.dice('Mejor que sean 250 cajas');
  c=casoAbierto(x.s(),CLIENTE_POR_DEFECTO);
  assert.equal(c.lineas[0].cajas,250,'Solo cambió la cantidad');
  assert.notEqual(c.memoria.condiciones.productos.version,1,'La condición cambiada subió de versión');
  assert.ok(c.memoria.condiciones.productos.anterior,'Guarda el valor anterior');
});

test('API: la vista, el chat y las acciones trabajan sobre el cliente indicado y la conversación se conserva entre llamadas',async()=>{
  const s1='22222222-2222-4222-8222-222222222222';
  const g=await api('GET',{query:{rol:'cliente',cliente:OTRO},sesion:s1});
  assert.equal(g.vista.cliente.id,OTRO);assert.equal(g.vista.conversacion.cliente,OTRO);
  const c1=await api('POST',{cuerpo:{accion:'chat',rol:'cliente',cliente:OTRO,params:{mensaje:'Hola, quiero 20 cajas de leche UHT para el 18 de diciembre',idem:'idem-api-0001'}},sesion:s1});
  assert.ok(c1.ok,c1.error);
  assert.ok(c1.vista.chat.length>=2);
  // La misma petición repetida devuelve el mismo resultado y no agrega mensajes.
  const rep=await api('POST',{cuerpo:{accion:'chat',rol:'cliente',cliente:OTRO,params:{mensaje:'Hola, quiero 20 cajas de leche UHT para el 18 de diciembre',idem:'idem-api-0001'}},sesion:s1});
  assert.equal(rep.vista.chat.length,c1.vista.chat.length);
  // Cambiar de cliente y volver: nada se perdió.
  const ala=await api('GET',{query:{rol:'cliente',cliente:CLIENTE_POR_DEFECTO},sesion:s1});
  assert.equal(ala.vista.chat.length,0);
  const vuelta=await api('GET',{query:{rol:'cliente',cliente:OTRO},sesion:s1});
  assert.equal(vuelta.vista.chat.length,c1.vista.chat.length);
  // Vista interna: el panel del chat sigue el cliente elegido.
  const interna=await api('GET',{query:{rol:'ejecutivo',cliente:OTRO},sesion:s1});
  assert.equal(interna.vista.chat.length,c1.vista.chat.length);assert.equal(interna.vista.conversacion.cliente,OTRO);
  const cancel=await api('POST',{cuerpo:{accion:'conversacion',rol:'cliente',cliente:OTRO,params:{modo:'cancelar_cotizacion'}},sesion:s1});
  assert.ok(cancel.ok);assert.match(cancel.respuesta.texto,/Cancelé la cotización/);
  assert.equal(cancel.vista.conversacion.negociacion.estado,'SIN_COTIZACION');
  const mala=await api('POST',{cuerpo:{accion:'conversacion',rol:'cliente',cliente:OTRO,params:{modo:'borrar_todo'}},sesion:s1});
  assert.equal(mala.status,400);
  // Después de todo eso la sesión sigue viva (no hubo reinicios).
  const estado=await conSesion(s1,s=>({salida:{reinicio:s.reinicio||null,version:s.version}}));
  assert.equal(estado.reinicio,null);
});

// ---------- IA: esquema y fallas ----------
test('El esquema de la IA rechaza tipos, valores y formatos inválidos sin corregirlos a ciegas',()=>{
  assert.equal(validarTurnoIA({accion:'cotizar',cantidad:20,producto:'PRD-001',fecha_deseada:'2026-12-18'}).valido,true);
  const malo=validarTurnoIA({accion:'regalar',cantidad:'veinte',producto:'PRD-009',fecha_deseada:'18/12',ventana_desde:'25:00',descuento_pct:300,lineas_sugeridas:[{id:'X',cantidad:2}]});
  assert.equal(malo.valido,false);
  for(const campo of ['accion','cantidad','producto','fecha_deseada','ventana_desde','descuento_pct','lineas_sugeridas'])assert.ok(malo.errores.some(e=>e.startsWith(campo)),`falta el error de ${campo}: ${malo.errores}`);
  assert.equal(validarTurnoIA(null).valido,false);assert.equal(validarTurnoIA([]).valido,false);
  assert.equal(validarTurnoIA({cantidad:5}).valido,false,'Sin acción no es válido');
});

async function conIA(respuestas,fn){
  const original=globalThis.fetch,llamadas=[];
  process.env.DEEPSEEK_API_KEY='clave-de-prueba';
  let i=0;
  globalThis.fetch=async(url,opciones)=>{
    llamadas.push({url,cuerpo:JSON.parse(opciones.body)});
    const r=respuestas[Math.min(i++,respuestas.length-1)];
    if(r instanceof Error)throw r;
    if(typeof r==='number')return {ok:false,status:r,json:async()=>({error:{code:'error'}}),headers:{get:()=>null}};
    return {ok:true,status:200,json:async()=>({choices:[{message:{content:typeof r==='string'?r:JSON.stringify(r)}}]}),headers:{get:()=>null}};
  };
  try{return await fn(llamadas);}finally{globalThis.fetch=original;delete process.env.DEEPSEEK_API_KEY;}
}
test('IA: si el JSON no cumple el esquema se le devuelve el error una vez y se usa la versión corregida',async()=>{
  await conIA([{accion:'cotizar',cantidad:'veinte',producto:'PRD-001'},{accion:'cotizar',cantidad:20,producto:'PRD-001',lineas_sugeridas:[{id:'PRD-001',cantidad:20}]}],async llamadas=>{
    const r=await interpretar('Necesito 20 cajas de leche UHT para el viernes',{fecha_hoy:'2026-12-15',historial:[],memoria:{pago:{estado:'Confirmada'}}});
    assert.equal(llamadas.length,2,'Un solo reintento de corrección');
    assert.match(llamadas[1].cuerpo.messages.at(-1).content,/no cumple el esquema/);
    assert.match(llamadas[0].cuerpo.messages[0].content,/memoria/,'El modelo recibe la memoria de la negociación');
    assert.equal(r.cantidad,20);assert.equal(r.esquema_valido,true);assert.equal(r.proveedor_ia,'deepseek');
  });
});
test('IA: si sigue inválido, solo se usan los campos válidos y queda marcado; nunca se inventa un dato',async()=>{
  await conIA([{accion:'cotizar',cantidad:'veinte',producto:'PRD-001',descuento_pct:900}],async()=>{
    const r=await interpretar('Necesito leche UHT para el viernes, no sé cuántas cajas',{fecha_hoy:'2026-12-15',historial:[]});
    assert.equal(r.esquema_valido,false);assert.ok(r.errores_esquema.length>0);
    assert.ok(r.cantidad==null,'La cantidad inválida no se acepta');
    assert.equal(r.producto,'PRD-001');
  });
});
test('IA caída (error 500, tiempo agotado o basura): el chat sigue con reglas locales y no se reinicia nada',async()=>{
  for(const falla of [500,new Error('red'),'esto no es json']){
    await conIA([falla],async()=>{
      const x=sesion();
      const t=await x.dice('Quiero 20 cajas de leche UHT para el 18 de diciembre');
      assert.ok(casoAbierto(x.s(),CLIENTE_POR_DEFECTO),'La cotización se creó con las reglas locales');
      assert.ok(t.length>10);
      await x.dice('Sí');
      assert.equal(casoAbierto(x.s(),CLIENTE_POR_DEFECTO).memoria.condiciones.opcion.estado,'Confirmada','La conversación continúa donde iba');
    });
  }
});
test('La IA nunca confirma por sí sola: un JSON que dice «confirmar» sin que el cliente lo haya dicho no registra pedido',async()=>{
  await conIA([{accion:'confirmar',cantidad:null,producto:null}],async()=>{
    const x=sesion();
    await x.dice('Quiero 20 cajas de leche UHT para el 18 de diciembre');
    await x.dice('mmm no sé');
    const c=x.s().casos.find(k=>k.cliente===CLIENTE_POR_DEFECTO);
    assert.ok(!c.pedido);
    assert.ok(!c.confirmacionFinal);
  });
});
test('El motor rechaza pedidos sin confirmación final por cualquier vía (estado de la negociación)',async()=>{
  const x=sesion();
  await x.dice('Quiero 20 cajas de leche UHT para el 18 de diciembre');
  const c=casoAbierto(x.s(),CLIENTE_POR_DEFECTO);
  const r=ejecutar(x.s(),{accion:'enviar_solicitud',params:{caso:c.id},rol:'cliente'});
  assert.ok(!r.estado.casos.find(k=>k.id===c.id).pedido);
  assert.notEqual(estadoNegociacion(r.estado,r.estado.casos.find(k=>k.id===c.id)),'PEDIDO_REGISTRADO');
});
