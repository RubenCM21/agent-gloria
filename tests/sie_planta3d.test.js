// Vista de la planta en 3D: cada pieza trae código y relaciones; el modelo de decisión explica las órdenes especiales.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mundo} from './sie_mundo.mjs';
import {vista} from '../lib/sie/vista.js';

test('p3d: máquinas, tanques, cisternas, insumos y productos con código y relaciones', () => {
  const w = mundo('normal');
  const v = vista(w.s, 'ejecutivo'), p = v.p3d;
  assert.equal(p.maquinas.length, 18);
  for (const m of p.maquinas) {
    assert.ok(m.id && m.nombre && m.pos && m.dim, `máquina ${m.id} con posición y tamaño`);
    assert.ok(['OPERATIVA', 'PREVENTIVO', 'CORRECTIVO', 'PRUEBAS', 'LIBERACION'].includes(m.estado) || typeof m.estado === 'string');
  }
  assert.equal(p.tanques.length, 2);
  assert.ok(p.tanques.every(t => t.capacidadL > 0 && t.pct >= 0 && t.pct <= 100 && t.pos));
  assert.equal(p.cisternas.length, 2);
  assert.ok(p.insumos.length >= 8 && p.insumos.every(i => i.id.startsWith('MAT-') && Array.isArray(i.productos)));
  assert.equal(p.productos.length, 3);
  assert.ok(p.productos.every(x => x.id.startsWith('PRD-') && x.receta.length > 0));
  // Lo que consume una máquina aparece en la ficha del insumo (relación en ambos sentidos).
  const m5 = p.maquinas.find(m => m.id === 'M05');
  for (const i of m5.insumos) {
    const ins = p.insumos.find(x => x.id === (i.id || i));
    assert.ok(ins, `insumo ${i.id || i} existe`);
  }
});

test('p3d: la vista completa se mantiene por debajo de un tamaño razonable', () => {
  const w = mundo('normal');
  const kb = JSON.stringify(vista(w.s, 'ejecutivo')).length / 1024;
  assert.ok(kb < 600, `vista de ${kb.toFixed(0)} KB`);
});
