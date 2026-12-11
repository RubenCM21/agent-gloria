// Reloj por eventos: «Próximo evento» y «Hasta la entrega» no se saltan nada y dejan el pedido entregado sin esperar día por día.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mundo,PEDIDO_300} from './sie_mundo.mjs';
import {absDe} from '../lib/sie/reloj.js';
import {proximoEventoSim} from '../lib/sie/orquestador.js';
import {vista} from '../lib/sie/vista.js';

function pedidoConfirmado(w,{cajas=120}={}){
  w.hacer('nuevo_pedido',{lineas:[{producto:'PRD-001',cajas}],fecha:w.d(3),descuento:0,pago:'CONTADO'},'cliente');
  if(w.pendiente('DESCUENTO'))w.decidir('DESCUENTO','APROBAR','Volumen');
  const c=w.caso();
  w.hacer('aceptar_alternativa',{opcion:c.opciones[0].id},'cliente');
  w.hacer('enviar_solicitud',{},'ejecutivo');
}

test('La vista interna trae el próximo evento y la del cliente no',()=>{
  const w=mundo();
  pedidoConfirmado(w);
  const v=vista(w.s,'ejecutivo');
  assert.ok(v.reloj.proximo,'Debe haber un próximo evento tras confirmar el pedido');
  assert.ok(v.reloj.proximo.abs>=absDe(w.s));
  assert.match(v.reloj.proximo.hora,/^\d\d:\d\d$/);
  assert.equal(vista(w.s,'cliente').reloj.proximo,undefined);
});

test('Cada «Próximo evento» avanza el reloj hacia adelante y no pasa de largo el siguiente evento',()=>{
  const w=mundo();
  pedidoConfirmado(w);
  let previo=absDe(w.s);
  for(let i=0;i<12;i++){
    const ev=proximoEventoSim(w.s);if(!ev)break;
    w.hacer('reloj_evento',{},'sistema');
    const ahora=absDe(w.s);
    assert.ok(ahora>previo,`El reloj debe avanzar (paso ${i})`);
    assert.ok(ahora<=Math.max(ev.abs,previo)+0.01,'No se pasa del evento previsto');
    previo=ahora;
  }
});

test('«Hasta la entrega» corre evento por evento hasta dejar el pedido entregado',()=>{
  const w=mundo();
  pedidoConfirmado(w);
  const inicio=absDe(w.s);
  const r=w.hacer('reloj_evento',{hasta:'entrega'},'sistema');
  const c=w.caso();
  assert.ok(r.resultado.entregado,'El pedido debe quedar entregado');
  assert.ok(r.resultado.pasos>=2&&r.resultado.pasos<400,`Pasos razonables, no uno por minuto (${r.resultado.pasos})`);
  assert.ok(c.entregas.every(e=>['ENTREGADA','ENTREGA_PARCIAL','RECHAZADA'].includes(e.estado)));
  assert.ok(absDe(w.s)>inicio);
  const ids=w.s.eventos.map(e=>e.id);
  assert.equal(new Set(ids).size,ids.length,'Sin eventos duplicados');
});

test('El cliente no maneja el reloj y sin pedido confirmado «Hasta la entrega» avisa',()=>{
  const w=mundo();
  w.falla('reloj_evento',{},'cliente',/no puede/);
  w.falla('reloj_evento',{hasta:'entrega'},'sistema',/confirmar un pedido/);
});
