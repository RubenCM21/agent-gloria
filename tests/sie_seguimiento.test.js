// Orquestador: seguimiento de todos los pedidos y consultas; Abastecimiento en vivo (OC de insumos que llegan a su hora, sin la leche).
import test from 'node:test';
import assert from 'node:assert/strict';
import '../lib/sie/orquestador.js';
import {escenarioOperativo} from '../lib/sie/escenario.js';
import {avanzarReloj} from '../lib/sie/orquestador.js';
import {seguimientoPedidos,FASES} from '../lib/sie/seguimiento.js';
import {responder} from '../lib/sie/asistente.js';
import {vistaA3} from '../lib/sie/vista_a3.js';
import {vistaA4} from '../lib/sie/vista_a4.js';
import {horaLlegadaOC} from '../lib/sie/compras.js';
import {LECHE} from '../lib/sie/insumos.js';

const base=()=>escenarioOperativo({hoy:'2026-12-14',minuto:600});

test('Seguimiento: cada pedido tiene fase, avance y lo siguiente; los indicadores salen de las entregas recibidas',()=>{
  const S=seguimientoPedidos(base());
  assert.ok(S.filas.length>=20);
  for(const f of S.filas){assert.ok(FASES.includes(f.fase),f.fase);assert.ok(f.avance>=0&&f.avance<=100);}
  assert.ok(S.filas.some(f=>f.fase==='Producción'&&f.siguiente),'los pedidos en producción dicen qué sigue');
  assert.ok(S.kpi.entregadas>0&&S.kpi.otif!==null&&S.kpi.ciclo!==null);
});

test('El asistente responde por cualquier pedido (número o cliente) y por la operación en vivo',()=>{
  const s=base(),c=s.casos.find(x=>x.pedido&&(x.entregas||[]).length);
  const r=responder(s,`¿en qué fase va el ${c.pedido.id}?`);
  assert.equal(r.intencion,'pedido');assert.match(r.titulo,new RegExp(c.pedido.id));
  const cli=s.clientes.find(k=>k.id===c.cliente).nombre.split(' ').find(w=>/^[A-Za-zÁÉÍÓÚáéíóúñ]{5,}$/.test(w)&&!/distribuidora|comercial|supermercados|bodegas/i.test(w));
  if(cli)assert.equal(responder(s,cli).intencion,'pedido');
  for(const [q,i] of [['¿Cómo van los pedidos?','pedidos'],['¿Cuál es el rendimiento de las entregas?','rendimiento'],['¿Qué está haciendo el almacén?','almacen'],['¿Qué órdenes de compra están abiertas?','compras'],['¿Qué camiones están en ruta?','transporte']])
    assert.equal(responder(s,q).intencion,i,q);
});

test('Abastecimiento en vivo: las OC de insumos llegan a su hora (06:00–07:15), pasan por Calidad y no incluyen la leche',()=>{
  const s=base(),V=vistaA3(s).enVivo;
  assert.ok(V.ocs.length>0&&V.ocs.every(o=>o.material!==LECHE));
  const o=s.compras.find(x=>x.estado==='ENVIADA'&&x.material!==LECHE);
  const h=horaLlegadaOC(o);assert.ok(h>=360&&h<=435);
  const dias=Math.round((Date.parse(o.eta)-Date.parse(s.hoy))/864e5);
  avanzarReloj(s,dias*1440-600+h-5);
  assert.equal(s.compras.find(x=>x.id===o.id).estado,'ENVIADA','cinco minutos antes todavía no llega');
  avanzarReloj(s,10);
  assert.notEqual(s.compras.find(x=>x.id===o.id).estado,'ENVIADA','a su hora el almacén la recibe');
  const viva=vistaA3(s).enVivo.ocs.find(x=>x.id===o.id);
  assert.ok(viva.etapa>=2&&viva.lote,'entra a inspección de Calidad con su lote');
});

test('Almacén: las tareas de piso sin montacargas (packing, verificación, muelle, carga) van a la vista para mover a los operarios',()=>{
  const s=base();avanzarReloj(s,240);
  const E=vistaA4(s).estaciones;
  assert.ok(E.length>0&&E.every(t=>['PACKING','VERIFICACION','MUELLE','CARGA'].includes(t.tipo)&&t.fin>t.ini&&t.personas>=1));
});
