// Simulación con semilla: reproducible, entra por las reglas del negocio y no rompe los invariantes.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mundo} from './sie_mundo.mjs';
import {SIMULABLES,estadoCorrida} from '../lib/sie/simulador.js';
import {vistaWMS} from '../lib/sie/wms.js';
import {estadosFinancieros} from '../lib/sie/contabilidad.js';
import {vista} from '../lib/sie/vista.js';

function enRuta(){
  const w=mundo('normal');
  w.hacer('nuevo_pedido',{lineas:[{producto:'PRD-001',cajas:100}],fecha:w.d(3),pago:'CONTADO'},'ejecutivo');
  w.hacer('aceptar_alternativa',{opcion:'A'},'cliente');
  w.hacer('enviar_solicitud',{},'cliente');
  w.hastaHora(w.d(3),'08:00');
  return w;
}
const sim=(w,agente,semilla)=>w.hacer('simular',{agente,semilla},'sistema').resultado;
const invariantes=w=>{
  const v=vistaWMS(w.s);
  for(const l of w.s.lotes.filter(x=>!w.s.almacenes.find(a=>a.id===x.almacen)?.archivado))assert.equal(v.palets.filter(p=>p.lote===l.id).reduce((t,p)=>t+p.cajas,0),l.cajas,`Paletas de ${l.id}`);
  assert.ok(estadosFinancieros(w.s).cuadra,'El libro sigue cuadrando');
};

test('La misma semilla y el mismo estado repiten el mismo hecho; otra semilla puede dar otro',()=>{
  const a=enRuta(),b=enRuta();
  const x=sim(a,'PM',1234),y=sim(b,'PM',1234);
  assert.equal(x.aplicado,true);
  assert.equal(x.titulo,y.titulo);
  assert.equal(x.semilla,1234);
  const distintos=new Set();
  for(const sem of [1,2,3,4,5,6]){const w=enRuta();distintos.add(sim(w,'PM',sem).titulo);}
  assert.ok(distintos.size>1,'Las semillas producen hechos distintos');
});

test('Cada módulo genera un hecho posible, queda marcado como simulado y no rompe WMS ni contabilidad',()=>{
  for(const ag of SIMULABLES){
    const w=enRuta();
    const antes=w.s.eventos.length;
    const r=sim(w,ag,7);
    if(!r.aplicado){assert.match(r.mensaje,/\w/);continue;}
    const nuevos=w.s.eventos.slice(antes);
    assert.ok(nuevos.length>=2&&nuevos.every(e=>e.sim===r.id),`${ag}: todo lo que provocó queda marcado ${r.id}`);
    assert.ok(w.s.sim.corridas.some(c=>c.id===r.id&&c.agente===ag&&c.semilla===7));
    invariantes(w);
  }
});

test('Un hecho que no es posible no cambia nada y lo dice',()=>{
  const w=mundo('normal');
  const e0=w.s.eventos.length;
  const r=sim(w,'A5',1);   // sin camiones en ruta
  assert.equal(r.aplicado,false);
  assert.match(r.mensaje,/en ruta/);
  assert.equal(w.s.sim.corridas.length,0);
  assert.ok(w.s.eventos.length-e0<=2);
});

test('Falla simulada: abre la orden, baja la capacidad y se resuelve sola al terminar la reparación y la liberación sanitaria',()=>{
  const w=enRuta();
  const r=sim(w,'PM',11);
  const c=w.s.sim.corridas.at(-1);
  assert.equal(c.ref.tipo,'ot');
  assert.equal(estadoCorrida(w.s,c),'ABIERTO');
  w.hasta(w.d(12));
  assert.equal(w.s.ordenesTrabajo.find(o=>o.id===c.ref.id).estado,'CERRADA','Mantenimiento cierra la orden sin intervención humana');
  assert.equal(estadoCorrida(w.s,c),'RESUELTO');
  assert.ok(r.aplicado);
});

test('Un pedido simulado no se vuelve «el pedido en curso» de nadie y el cliente no puede simular',()=>{
  const w=mundo('normal');
  w.hacer('nuevo_pedido',{lineas:[{producto:'PRD-001',cajas:100}],fecha:w.d(3),pago:'CONTADO'},'ejecutivo');
  const propio=w.s.casos.at(-1).id;
  const r=sim(w,'A1',3);
  assert.ok(r.aplicado);
  const simulado=w.s.casos.find(c=>c.simulado);
  if(simulado){
    assert.notEqual(simulado.id,propio);
    w.hacer('aceptar_alternativa',{opcion:'A'},'cliente');
    assert.ok(w.s.casos.find(c=>c.id===propio).aceptacion,'La acción sin caso explícito sigue sobre el pedido real');
    assert.ok(!simulado.aceptacion);
  }
  w.falla('simular',{agente:'PM'},'cliente',/no puede/);
});

test('El menú dice qué falta para cada hecho y un tipo imposible se rechaza sin tocar el estado',()=>{
  const w=mundo('normal');
  const menu=vista(w.s,'gerencia').simulables;
  assert.ok(menu.A5[0].falta,'Sin camiones en ruta, el hecho de transporte dice qué falta');
  assert.equal(menu.PM[0].falta,null);
  const antes=w.s.eventos.length;
  w.falla('simular',{agente:'A5',tipo:'ruta'},'sistema',/No se puede simular/);
  assert.equal(w.s.sim?.corridas.length||0,0);
  assert.ok(w.s.eventos.length-antes<=1,'Solo queda el intento bloqueado');
  const r=w.hacer('simular',{agente:'PM',tipo:'falla',semilla:5},'sistema').resultado;
  assert.ok(r.aplicado);
  const c=w.s.sim.corridas.at(-1);
  assert.ok(['baja','media','alta'].includes(c.severidad)&&c.magnitud&&c.tipo==='falla','La incidencia lleva severidad, magnitud y tipo');
  w.falla('simular',{agente:'PM',tipo:'inexistente'},'sistema',/no existe/);
});
