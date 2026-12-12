// Trabajo de piso del WMS: el día de la entrega se hace picking, packing, verificación, muelle y carga en el tiempo que toman;
// las paletas se mueven del rack al muelle y el camión no sale hasta que termina la última tarea.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mundo} from './sie_mundo.mjs';
import {ejecutar} from '../lib/sie/motor.js';
import {avanzarReloj} from '../lib/sie/orquestador.js';
import {absDe} from '../lib/sie/reloj.js';
import {suma} from '../lib/sie/base.js';
import {devolverPicking} from '../lib/sie/wms.js';

const hasta=(w,abs)=>{const d=abs-absDe(w.s);if(d>0)avanzarReloj(w.s,d);};
function enElPiso(cajas=100){
  const w=mundo('normal');
  w.hacer('nuevo_pedido',{lineas:[{producto:'PRD-001',cajas}],fecha:w.d(3),pago:'CONTADO'},'ejecutivo');
  w.hacer('aceptar_alternativa',{opcion:'A'},'cliente');
  w.hacer('enviar_solicitud',{},'cliente');
  // Llegar a la víspera de la entrega (el piso prepara desde las 20:00) sin completar el trabajo a la fuerza: el reloj lo hace a su ritmo.
  const r=ejecutar(w.s,{accion:'reloj_hasta',params:{fecha:w.d(2),hora:'20:01'},rol:'sistema'});w.s=r.estado;assert.ok(r.ok,r.error);
  return w;
}
const coherente=s=>{for(const l of s.lotes.filter(x=>!s.almacenes.find(a=>a.id===x.almacen)?.archivado))assert.equal(suma(s.wms.palets.filter(p=>p.lote===l.id),p=>p.cajas),l.cajas,`El lote ${l.id} y sus paletas deben coincidir`);};

test('El día de la entrega el piso trabaja por tareas con hora, y el camión espera a que terminen',()=>{
  const w=enElPiso(100),e=w.entrega(1);
  assert.ok(e.piso,'Se crea el plan de piso');
  assert.deepEqual(e.piso.tareas.map(t=>t.tipo),['PICKING','PACKING','VERIFICACION','MUELLE','CARGA']);
  assert.notEqual(e.estado,'EN_RUTA','No sale con la carga a medias');
  // Picking, packing, verificación y muelle van seguidas desde la víspera; la carga espera la hora del camión.
  assert.ok(e.piso.tareas.every((t,i,a)=>t.fin===t.ini+t.min&&(!i||t.ini===a[i-1].fin||(t.tipo==='CARGA'&&t.ini>=a[i-1].fin))&&t.finAbs-t.iniAbs===t.min),'Las tareas son consecutivas');
  assert.ok(e.piso.duracion>=30,'No es instantáneo');
  const [pk,...resto]=e.piso.tareas;
  // Antes de que empiece el picking no hay nada hecho.
  hasta(w,pk.iniAbs-1);
  assert.equal(w.entrega(1).piso.tareas.filter(t=>t.hecha).length,0);
  // Al terminar el picking, las paletas ya están en el muelle (movimientos del WMS) y el stock del lote no cambió.
  hasta(w,pk.finAbs+0.5);
  assert.equal(w.entrega(1).piso.tareas[0].hecha,true);
  assert.ok(w.s.wms.palets.some(p=>p.staging&&/^DSP-/.test(p.ubicacion)),'Hay paletas en el muelle');
  assert.ok(w.s.wms.mov.some(m=>m.tipo==='PICKING'&&m.hacia.startsWith('DSP-')&&m.tarea),'Cada traslado deja su movimiento y su tarea');
  coherente(w.s);
  assert.notEqual(w.entrega(1).estado,'EN_RUTA');
  // Al terminar la carga sale el camión y salen las paletas del muelle, no otras del rack.
  const antes=w.s.wms.palets.filter(p=>p.staging).map(p=>p.id);
  hasta(w,e.piso.tareas.at(-1).finAbs+10);   // tras la carga: registro del viaje (5 min) y salida
  assert.equal(w.entrega(1).estado,'EN_RUTA');
  assert.ok(w.entrega(1).piso.cerrado);
  assert.ok(antes.every(id=>!w.s.wms.palets.some(p=>p.id===id&&p.cajas>0&&p.staging)),'Lo del muelle salió');
  assert.equal(w.s.wms.palets.filter(p=>p.staging).length,0);
  coherente(w.s);
});

test('Picking parcial de una paleta: queda el resto en el rack y una HU nueva pasa al muelle',()=>{
  const w=enElPiso(150),e=w.entrega(1);
  const ultimo=e.piso.tareas.filter(t=>t.tipo==='PICKING').at(-1);
  hasta(w,ultimo.finAbs+0.5);
  const enMuelle=w.s.wms.palets.filter(p=>p.staging);
  assert.equal(suma(enMuelle,p=>p.cajas),suma(e.preparacion.lineas,l=>l.cajas),'En el muelle está lo que pide la entrega');
  assert.ok(e.preparacion.lineas.length>=1);
  coherente(w.s);
  const hus=new Set(w.s.wms.palets.map(p=>p.id));
  assert.equal(hus.size,w.s.wms.palets.length,'Las HU son únicas');
});

test('Si la entrega se mueve de fecha, lo que estaba en el muelle vuelve al rack',()=>{
  const w=enElPiso(100),e=w.entrega(1);
  hasta(w,e.piso.tareas[0].finAbs+0.5);
  const ref=`${w.caso().id}:1`;
  assert.ok(w.s.wms.palets.some(p=>p.staging===ref));
  devolverPicking(w.s,ref);
  avanzarReloj(w.s,240);   // el montacargas lleva cada paleta de vuelta a su posición
  assert.equal(w.s.wms.palets.filter(p=>p.staging).length,0);
  assert.ok(w.s.wms.palets.every(p=>!p.ubicacion.startsWith('DSP-')),'Ninguna paleta queda en el muelle');
  assert.ok(w.s.wms.mov.some(m=>m.tipo==='REUBICAR'&&m.ref===ref));
  coherente(w.s);
});
