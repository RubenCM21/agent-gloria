// Trabajo de piso del WMS: el día de la entrega se hace picking, packing, verificación, muelle y carga en el tiempo que toman;
// las paletas se mueven del rack al muelle y el camión no sale hasta que termina la última tarea.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mundo} from './sie_mundo.mjs';
import {ejecutar} from '../lib/sie/motor.js';
import {automatizar} from '../lib/sie/orquestador.js';
import {suma} from '../lib/sie/base.js';
import {devolverPicking} from '../lib/sie/wms.js';

function enElPiso(cajas=100){
  const w=mundo('normal');
  w.hacer('nuevo_pedido',{lineas:[{producto:'PRD-001',cajas}],fecha:w.d(3),pago:'CONTADO'},'ejecutivo');
  w.hacer('aceptar_alternativa',{opcion:'A'},'cliente');
  w.hacer('enviar_solicitud',{},'cliente');
  // Llegar al día de la entrega sin adelantar el reloj del piso.
  const r=ejecutar(w.s,{accion:'avanzar',params:{hasta:w.d(3)},rol:'sistema'});w.s=r.estado;assert.ok(r.ok,r.error);
  return w;
}
const coherente=s=>{for(const l of s.lotes)assert.equal(suma(s.wms.palets.filter(p=>p.lote===l.id),p=>p.cajas),l.cajas,`El lote ${l.id} y sus paletas deben coincidir`);};

test('El día de la entrega el piso trabaja por tareas con hora, y el camión espera a que terminen',()=>{
  const w=enElPiso(100),e=w.entrega(1);
  assert.ok(e.piso,'Se crea el plan de piso');
  assert.deepEqual(e.piso.tareas.map(t=>t.tipo),['PICKING','PACKING','VERIFICACION','MUELLE','CARGA']);
  assert.notEqual(e.estado,'EN_RUTA','No sale con la carga a medias');
  assert.ok(e.piso.tareas.every((t,i,a)=>t.fin===t.ini+t.min&&(!i||t.ini===a[i-1].fin)),'Las tareas son consecutivas');
  assert.ok(e.piso.duracion>=30,'No es instantáneo');
  const d=e.piso.desde,ms=60000/e.piso.escala;
  // A mitad del picking aún no hay nada hecho.
  automatizar(w.s,{ahora:d+1});
  assert.equal(w.entrega(1).piso.tareas.filter(t=>t.hecha).length,0);
  // Al terminar el picking, las paletas ya están en el muelle (movimientos del WMS) y el stock del lote no cambió.
  const picking=e.piso.tareas[0];
  automatizar(w.s,{ahora:d+(picking.fin-e.piso.base)*ms+1});
  assert.equal(w.entrega(1).piso.tareas[0].hecha,true);
  assert.ok(w.s.wms.palets.some(p=>p.staging&&/^DSP-/.test(p.ubicacion)),'Hay paletas en el muelle');
  assert.ok(w.s.wms.mov.some(m=>m.tipo==='PICKING'&&m.hacia.startsWith('DSP-')),'Cada traslado deja su movimiento');
  coherente(w.s);
  assert.notEqual(w.entrega(1).estado,'EN_RUTA');
  // Al terminar la carga sale el camión y salen las paletas del muelle, no otras del rack.
  const antes=w.s.wms.palets.filter(p=>p.staging).map(p=>p.id);
  automatizar(w.s,{ahora:d+(e.piso.duracion+5)*ms});
  assert.equal(w.entrega(1).estado,'EN_RUTA');
  assert.ok(w.entrega(1).piso.cerrado);
  assert.ok(antes.every(id=>!w.s.wms.palets.some(p=>p.id===id&&p.cajas>0&&p.staging)),'Lo del muelle salió');
  assert.equal(w.s.wms.palets.filter(p=>p.staging).length,0);
  coherente(w.s);
});

test('Picking parcial de una paleta: queda el resto en el rack y una HU nueva pasa al muelle',()=>{
  const w=enElPiso(150),e=w.entrega(1);
  const d=e.piso.desde,ms=60000/e.piso.escala,ultimo=e.piso.tareas.filter(t=>t.tipo==='PICKING').at(-1);
  automatizar(w.s,{ahora:d+(ultimo.fin-e.piso.base)*ms+1});
  const enMuelle=w.s.wms.palets.filter(p=>p.staging);
  assert.equal(suma(enMuelle,p=>p.cajas),suma(e.preparacion.lineas,l=>l.cajas),'En el muelle está lo que pide la entrega');
  assert.ok(e.preparacion.lineas.length>=1);
  coherente(w.s);
  const hus=new Set(w.s.wms.palets.map(p=>p.id));
  assert.equal(hus.size,w.s.wms.palets.length,'Las HU son únicas');
});

test('Si la entrega se mueve de fecha, lo que estaba en el muelle vuelve al rack',()=>{
  const w=enElPiso(100),e=w.entrega(1);
  const d=e.piso.desde,ms=60000/e.piso.escala;
  automatizar(w.s,{ahora:d+(e.piso.tareas[0].fin-e.piso.base)*ms+1});
  const ref=`${w.caso().id}:1`;
  assert.ok(w.s.wms.palets.some(p=>p.staging===ref));
  devolverPicking(w.s,ref);
  assert.equal(w.s.wms.palets.filter(p=>p.staging).length,0);
  assert.ok(w.s.wms.palets.every(p=>!p.ubicacion.startsWith('DSP-')),'Ninguna paleta queda en el muelle');
  assert.ok(w.s.wms.mov.some(m=>m.tipo==='REUBICAR'&&m.ref===ref));
  coherente(w.s);
});
