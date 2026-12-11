// Puntos de control del reloj: guardar, avanzar y volver restaura el estado exacto.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mundo,PEDIDO_300} from './sie_mundo.mjs';
import {vista} from '../lib/sie/vista.js';

test('Volver a un punto deja el estado exactamente como estaba y descarta lo posterior',()=>{
  const w=mundo();
  w.hacer('nuevo_pedido',PEDIDO_300(w),'ejecutivo');
  w.hacer('punto_guardar',{nombre:'Antes de aceptar'},'sistema');
  const id=w.s.puntos[0].id,hoy=w.s.hoy,casos=w.s.casos.length;
  w.hacer('decidir',{aprobacion:w.pendiente('DESCUENTO').id,decision:'APROBAR',motivo:'Volumen y potencial'},'jefatura');
  w.hacer('aceptar_alternativa',{opcion:'A'},'cliente');
  w.hasta(w.d(4));
  assert.notEqual(w.s.hoy,hoy);
  w.hacer('punto_volver',{punto:id},'sistema');
  assert.equal(w.s.hoy,hoy);
  assert.equal(w.s.casos.length,casos);
  assert.ok(w.pendiente('DESCUENTO'),'La decisión vuelve a estar pendiente');
  assert.equal(w.s.puntos.length,1,'El punto sigue disponible');
  const ids=w.s.eventos.map(e=>e.id);
  assert.equal(new Set(ids).size,ids.length,'Sin identificadores repetidos tras volver');
  w.hacer('decidir',{aprobacion:w.pendiente('DESCUENTO').id,decision:'RECHAZAR',motivo:'Se prueba otro camino'},'jefatura');
});

test('Solo se conservan tres puntos, la vista no trae su contenido y el cliente no puede guardarlos',()=>{
  const w=mundo();
  for(let i=1;i<=4;i++)w.hacer('punto_guardar',{nombre:`P${i}`},'sistema');
  assert.deepEqual(w.s.puntos.map(p=>p.nombre),['P2','P3','P4']);
  const v=vista(w.s,'gerencia');
  assert.equal(v.puntos.length,3);
  assert.ok(v.puntos.every(p=>p.estado===undefined),'La vista no envía copias del estado');
  w.falla('punto_guardar',{},'cliente',/no puede/);
  w.falla('punto_volver',{punto:'PTO-999'},'sistema',/ya no existe/);
});
