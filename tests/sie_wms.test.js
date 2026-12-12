// WMS: paletas (HU) conciliadas con los lotes, ubicaciones únicas, FEFO y movimientos con su causa.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mundo,PEDIDO_300} from './sie_mundo.mjs';
import {vistaWMS} from '../lib/sie/wms.js';

const activo=(w,l)=>!w.s.almacenes.find(a=>a.id===l.almacen)?.archivado;
const invariantes=w=>{
  const v=vistaWMS(w.s);
  for(const l of w.s.lotes.filter(x=>activo(w,x))){
    const p=v.palets.filter(x=>x.lote===l.id);
    assert.equal(p.reduce((t,x)=>t+x.cajas,0),l.cajas,`Las paletas de ${l.id} suman sus cajas`);
    assert.ok(p.every(x=>x.cajas>0&&x.cajas<=x.capacidad),'Ninguna paleta pasa su capacidad');
  }
  // «DESPACHO» es la puerta del camión (carga ya hecha), no una posición de almacenaje: ahí pueden esperar varias paletas de la misma entrega.
  const usadas=v.palets.filter(p=>p.ubicacion!=='DESPACHO').map(p=>`${p.almacen}|${p.ubicacion}`);
  assert.equal(new Set(usadas).size,usadas.length,'Una posición alberga una sola paleta');
  assert.equal(new Set(v.palets.map(p=>p.id)).size,v.palets.length,'Cada HU es única');
  return v;
};
const llevarAD4=w=>{
  w.hacer('nuevo_pedido',PEDIDO_300(w),'ejecutivo');
  w.decidir('DESCUENTO','APROBAR','Volumen y potencial comercial');
  w.hacer('aceptar_alternativa',{opcion:'A'},'cliente');
  w.hacer('cobrar',{factura:'F001-000090',monto:2000,referencia:'OP-ABONO-1'},'tesoreria');
  w.hacer('enviar_solicitud',{},'cliente');
};

test('Saldo inicial: cada lote tiene sus paletas, las de calidad están en su zona y el rack respeta la capacidad',()=>{
  const w=mundo();const v=invariantes(w);
  const uht=v.palets.filter(p=>p.lote==='LT-UHT-1101');
  assert.deepEqual(uht.map(p=>p.cajas).sort((a,b)=>b-a),[60,60,30],'150 cajas = 2 paletas completas y 1 parcial');
  const insp=v.palets.filter(p=>p.lote==='LT-UHT-1113');
  assert.deepEqual([insp.length,insp[0].ubicacion.startsWith('Q-INSP-')],[1,true]);
  assert.ok(v.palets.filter(p=>p.almacen==='ALM-FRIO').every(p=>p.ubicacion.startsWith('F-')));
  assert.ok(v.movimientos.every(m=>m.tipo==='APERTURA'),'El saldo inicial queda como apertura, no como actividad');
  assert.ok(v.almacenes.every(a=>a.ocupacion>=0&&a.ocupacion<=100));
});

test('FEFO: sale primero el lote liberado que vence antes, y se marca como el siguiente en salir',()=>{
  const w=mundo();const v=vistaWMS(w.s);
  const h=v.palets.filter(p=>p.fefo&&p.producto==='PRD-001'&&p.almacen==='ALM-HUA');
  assert.ok(h.length&&h.every(p=>p.lote==='LT-UHT-1101'),'LT-UHT-1101 (vence antes) es el siguiente');
  assert.equal(v.palets.some(p=>p.lote==='LT-UHT-1113'&&p.fefo),false,'Lo que está en inspección no se ofrece');
});

test('Recorrido: la producción llega a recepción, pasa sola a cuarentena y el WMS la mueve paleta por paleta',()=>{
  const w=mundo();llevarAD4(w);
  w.hasta(w.d(2));
  const v=invariantes(w);
  const mv=v.movimientos.filter(m=>m.lote==='LT-UHT-1217');
  // Llegan 6 paletas de producción (el picking de la víspera puede después partir una para la entrega siguiente).
  const llegadas=new Set(mv.filter(m=>m.tipo==='INGRESO'&&/Producción OP-UHT-1217/.test(m.motivo)).map(m=>m.hu));
  assert.equal(llegadas.size,6,'350 cajas = 6 paletas (5 de 60 y una de 50)');
  assert.equal(v.palets.filter(p=>p.lote==='LT-UHT-1217').reduce((t,p)=>t+p.cajas,0),w.lote('LT-UHT-1217').cajas);
  assert.ok(mv.some(m=>m.tipo==='INGRESO'&&/Producción OP-UHT-1217/.test(m.motivo)),'El ingreso cita la orden de producción');
  const q=mv.filter(m=>m.tipo==='INGRESO'&&/cuarentena/i.test(m.motivo));
  assert.ok(q.length>0&&q.every(m=>m.desde.startsWith('REC-')&&m.hacia.startsWith('Q-INSP-')&&m.tarea),'De recepción a la zona de cuarentena, cada una con su tarea');
  const lote=w.lote('LT-UHT-1217');
  assert.ok(['CUARENTENA','RECEPCION'].includes(lote.fase)||lote.estado==='LIBERADO','En evaluación (menos de 1 h) o ya liberado por Calidad: no hay decisión humana pendiente');
  assert.equal(w.s.aprobaciones.filter(a=>a.estado==='PENDIENTE'&&a.tipo==='LOTE').length,0,'Nadie aprueba lotes a mano');
});

test('Calidad automática: terminada la evaluación el lote se libera solo y sus paletas suben al rack, un movimiento por paleta',()=>{
  const w=mundo();
  const antes=vistaWMS(w.s).movimientos.length;
  w.hasta(w.d(3));
  const l=w.lote('LT-UHT-1113');
  assert.equal(l.estado,'LIBERADO');
  const v=invariantes(w);
  const p=v.palets.filter(x=>x.lote==='LT-UHT-1113');
  assert.ok(p.length&&p.every(x=>!x.ubicacion.startsWith('Q-')&&x.zona==='RACK'));
  const mv=v.movimientos.filter(m=>m.tipo==='REUBICAR'&&m.lote==='LT-UHT-1113');
  assert.equal(mv.length,p.length);
  assert.ok(mv.every(m=>m.desde.startsWith('Q-INSP-')&&m.hacia===p.find(x=>x.id===m.hu).ubicacion&&m.motivo));
  assert.ok(vistaWMS(w.s).totalMovimientos>antes);
  assert.ok(w.s.calidadLog.some(r=>r.lote==='LT-UHT-1113'&&r.escenario==='NORMAL'&&r.probabilidades.liberar===0.95),'El sorteo queda registrado con su probabilidad');
});

test('Ajuste por conteo: la diferencia sale de la paleta incompleta y queda como ajuste',()=>{
  const w=mundo();
  w.hacer('conteo',{lote:'LT-UHT-1101',contado:149},'almacen');
  const v=invariantes(w);
  const aj=v.movimientos.find(m=>m.tipo==='AJUSTE'&&m.lote==='LT-UHT-1101');
  assert.ok(aj);assert.equal(aj.cajas,1);
  assert.deepEqual(v.palets.filter(p=>p.lote==='LT-UHT-1101').map(p=>p.cajas).sort((a,b)=>b-a),[60,60,29]);
});

test('Cada paleta indica su zona: las de calidad en inspección y las liberadas en rack',()=>{
  const w=mundo();const v=vistaWMS(w.s);
  assert.ok(v.palets.every(p=>typeof p.zona==='string'&&p.zona.length),'Todas las paletas tienen zona');
  assert.ok(v.palets.filter(p=>p.lote==='LT-UHT-1113').every(p=>p.zona==='INSP'),'El lote en revisión está en inspección');
  assert.ok(v.palets.filter(p=>p.lote==='LT-UHT-1101').every(p=>p.zona==='RACK'),'El lote liberado está en rack');
});
