// Torre de control del Orquestador, Finanzas (operativas y gerenciales) y asistente de consultas.
import test from 'node:test';
import assert from 'node:assert/strict';
import {nuevaSesion,avanzarReloj} from '../lib/sie/orquestador.js';
import {ejecutar} from '../lib/sie/motor.js';
import {vista} from '../lib/sie/vista.js';
import {vistaFinanzas} from '../lib/sie/finanzas_vista.js';
import {simularCombinada,menuCombinaciones,vistaIncidencias,traza,ESTADOS_INC} from '../lib/sie/torre.js';
import {responder} from '../lib/sie/asistente.js';
import {simular} from '../lib/sie/simulador.js';
import {resumenActividad,atrasarPagos} from '../lib/sie/actividad.js';
import {estadosFinancieros} from '../lib/sie/contabilidad.js';

// Una corrida de 12 días compartida; las pruebas que modifican trabajan sobre una copia.
let _s;
const base=()=>{if(!_s){_s=nuevaSesion('libre',{auto:true,semilla:2026});avanzarReloj(_s,12*1440);}return _s;};
const copia=()=>JSON.parse(JSON.stringify(base()));
const suma5=a=>a.alDia+a.t1+a.t2+a.t3+a.t4;

test('T01 la vista incluye torre y finanzas con las secciones del centro de control',()=>{
  const v=vista(base(),'gerencia');
  for(const k of ['general','flujo','procesos','incidencias','decisiones'])assert.ok(v.torre[k],`falta torre.${k}`);
  for(const k of ['resumen','clientes','aging','proveedores','rentabilidad','indicadores','escenarios','presupuesto'])assert.ok(v.fin[k],`falta fin.${k}`);
  assert.equal(v.torre.general.agentesTotal,9);
  assert.ok(v.torre.general.actividad.activa);
  assert.ok(v.torre.general.actividad.proximos.every(p=>p.fecha&&p.hora),'cada próximo acontecimiento trae fecha y hora');
});

test('T02 el flujo entre agentes solo dibuja traspasos que existieron en las últimas 24 h simuladas',()=>{
  const s=base(),F=vista(s,'gerencia').torre.flujo;
  assert.ok(F.aristas.length>0);
  for(const a of F.aristas){
    assert.ok(a.n>0&&a.ultima>=s.d0);
    assert.ok(s.eventos.some(e=>e.agente===a.de&&e.para===a.para),`la arista ${a.de}→${a.para} no tiene un evento real`);
  }
  const vacia=nuevaSesion('libre');vacia.eventos=[];assert.equal(vista(vacia,'gerencia').torre.flujo.aristas.length,0,'sin eventos no hay conexiones dibujadas');
});

test('T03 los procesos activos listan solo documentos reales y cada uno tiene trazabilidad',()=>{
  const s=base(),P=vista(s,'gerencia').torre.procesos;
  assert.ok(P.pedido.length&&P.factura.length&&P.op.length);
  const caso=P.pedido.find(p=>p.tipo==='pedido');
  const z=traza(s,'pedido',caso.id);
  assert.ok(z.documentos.length>=2&&z.pasos.length>=1,'el pedido muestra documentos y pasos');
  assert.equal(traza(s,'factura',P.factura[0].id).tipo,'factura');
  assert.throws(()=>traza(s,'pedido','CASO-999999'),/No encontré/);
  assert.throws(()=>traza(s,'inventado','X'));
});

test('T04 simulación combinada: abre una incidencia con estados reales y no se cierra sin resolver sus hechos',()=>{
  const s=copia();
  const m=menuCombinaciones(s);assert.ok(m.length===9&&m.at(-1).id==='aleatoria');
  const combo=m.find(c=>c.id==='moroso_y_pagos'&&c.elegible)||m.find(c=>c.id==='aleatoria');
  const r=simularCombinada(s,{combo:combo.id,semilla:5},{actor:'Prueba'});
  assert.ok(r.aplicado,JSON.stringify(r));
  const inc=vistaIncidencias(s).find(i=>i.id===r.id);
  assert.ok(inc&&['DETECTADO','EN_EVALUACION'].includes(inc.estado));
  assert.ok(inc.hechos.length>=1&&inc.hechos.every(h=>h.estado==='ABIERTO'||h.estado==='RESUELTO'));
  assert.ok(inc.hitos.every(h=>ESTADOS_INC.includes(h.estado)),'solo estados definidos');
  assert.ok(inc.hitos.some(h=>h.estado==='DETECTADO'));
  assert.ok(!['RESUELTO','CERRADO'].includes(inc.estado),'una propuesta no resuelve la incidencia');
  avanzarReloj(s,3*1440);
  const despues=vistaIncidencias(s).find(i=>i.id===r.id);
  const orden=h=>ESTADOS_INC.indexOf(h.estado);
  assert.ok(despues.hitos.length>=inc.hitos.length,'los hitos solo se acumulan');
  assert.ok(despues.hitos.every((h,i,a)=>i===0||a[i-1].abs<=h.abs),'hitos en orden cronológico');
  assert.ok(orden(despues.hitos.at(-1))>=0);
});

test('T05 una combinación sin componentes posibles no inventa recursos',()=>{
  const s=copia();
  const r=simularCombinada(s,{combo:'vehiculo_y_urgente',semilla:1},{actor:'Prueba'});    // sin camiones en ruta puede no aplicar
  if(!r.aplicado)assert.match(r.mensaje,/Ningún componente/);
  else assert.ok(vistaIncidencias(s).some(i=>i.id===r.id));
});

test('T06 los hechos extraordinarios solo ocurren al simular: la actividad normal no los provoca',()=>{
  const s=base();
  assert.ok(!s.sim||s.sim.corridas.length===0,'sin pulsar Simular no hay incidentes');
  assert.equal((s.incidenciasOrq||[]).length,0);
  assert.equal(resumenActividad(s).fallosInesperados,0);
});

test('T07 Simular «cliente moroso» atrasa los cobros programados y Finanzas lo informa',()=>{
  const s=copia();
  const antes=vistaFinanzas(s);
  const r=simular(s,{agente:'A6',tipo:'moroso',semilla:3},{actor:'Prueba'});
  assert.ok(r.aplicado,JSON.stringify(r));
  avanzarReloj(s,2*1440);
  assert.ok((s.actividad.morosidad||[]).some(k=>k.cliente&&k.cliente!=='*'&&k.dias>0),'el atraso quedó registrado para ese cliente');
  assert.ok(s.sim.corridas.some(c=>c.agente==='A6'&&c.incidente),'queda como incidente simulado de Finanzas');
  assert.equal(estadosFinancieros(s).cuadra.libro,true);
  assert.ok(vistaFinanzas(s).clientes.length===antes.clientes.length);
});

test('T08 Simular «crisis de liquidez» corre los cobros y los escenarios de caja lo reflejan',()=>{
  const s=copia();
  const base0=vistaFinanzas(s).escenarios;
  const r=simular(s,{agente:'A6',tipo:'liquidez',semilla:4},{actor:'Prueba'});
  assert.ok(r.aplicado,JSON.stringify(r));
  const E=vistaFinanzas(s).escenarios;
  assert.deepEqual(E.map(x=>x.id),base0.map(x=>x.id));
  assert.ok(E.find(x=>x.id==='base').final<=base0.find(x=>x.id==='base').final+0.01,'con cobros diferidos la caja proyectada no mejora');
});

test('T09 finanzas: la antigüedad suma la deuda de facturas de venta y coincide con las cuentas por cobrar',()=>{
  const s=base(),F=vistaFinanzas(s);
  const abiertas=s.cxc.filter(f=>f.saldo>0.004&&!f.anticipo).reduce((a,f)=>a+f.saldo,0);
  assert.ok(Math.abs(suma5(F.aging.total)-abiertas)<0.02,`aging ${suma5(F.aging.total)} vs cxc ${abiertas}`);
  for(const c of F.clientes){
    assert.ok(Math.abs(suma5(c.aging)-c.facturas.reduce((a,f)=>a+f.saldo,0))<0.02,`${c.nombre}: la antigüedad no suma sus facturas`);
    assert.ok(c.conducta.n===0||c.conducta.aTiempo>=0&&c.conducta.aTiempo<=100);
  }
});

test('T10 finanzas: indicadores, rentabilidad y escenarios son coherentes con el libro',()=>{
  const s=base(),F=vistaFinanzas(s),E=estadosFinancieros(s);
  assert.ok(F.resumen.cuadra.libro&&F.resumen.cuadra.balance&&F.resumen.cuadra.caja);
  assert.equal(F.resumen.caja,E.mayor.find(c=>c.cuenta===10).saldo);
  const ids=F.indicadores.map(i=>i.id);
  for(const k of ['liquidez','capital','prueba','margen'])assert.ok(ids.some(i=>i.startsWith(k)),`falta indicador ${k}`);
  assert.ok(F.indicadores.every(i=>i.formula&&i.fuente),'cada indicador declara su fórmula y su fuente');
  const R=F.rentabilidad;
  assert.ok(Math.abs(R.productos.reduce((a,p)=>a+p.ventas,0)-R.ventasTotales)<0.05);
  assert.ok(F.escenarios.length===4&&F.escenarios[0].id==='base');
  const peor=F.escenarios.find(e=>e.id.includes('ambos')||e.nombre.toLowerCase().includes('ambos'));
  if(peor)assert.ok(peor.final<=F.escenarios[0].final+0.01);
});

test('T11 finanzas: los pagos a proveedores se programan solos con orden, recepción y factura',()=>{
  const F=vistaFinanzas(base()).proveedores;
  assert.ok(F.programacion.length>=1);
  for(const p of F.programacion)assert.ok(p.compra&&p.vence&&p.monto>0&&p.estado);
});

test('T12 asistente: cada respuesta sale de registros y cita referencias; lo desconocido declara su límite',()=>{
  const s=base();
  const c=responder(s,'¿Cuánto dinero tenemos disponible?');
  assert.equal(c.intencion,'caja');assert.ok(c.hechos.length>=2&&c.refs.some(r=>r.tipo==='cuenta'));
  assert.ok(c.hechos[0].includes(estadosFinancieros(s).mayor.find(x=>x.cuenta===10).saldo.toLocaleString('en-US',{minimumFractionDigits:2})),'la cifra de caja es la del libro');
  const f=responder(s,'¿Qué facturas están pendientes?');
  assert.ok(f.refs.every(r=>r.tipo==='factura'&&s.cxc.some(x=>x.id===r.id)),'las facturas citadas existen');
  const r=responder(s,'¿Qué productos son más rentables?');assert.ok(r.hechos.length>=1);
  const ex=responder(s,'¿Quién ganará el mundial?');
  assert.equal(ex.intencion,null);assert.ok(ex.limite&&ex.hechos.length===0,'no inventa respuestas');
  assert.ok(responder(s,'hola').ejemplos.length>0);
  assert.equal(responder(s,'  ').intencion,null);
});

test('T13 la acción «consultar» y «traza» de la API son de solo lectura (no cambian el estado)',()=>{
  const s=copia(),antes=JSON.stringify(s);
  responder(s,'¿Qué pedidos están en riesgo?');traza(s,'pedido',s.casos[0].id);
  assert.equal(JSON.stringify(s),antes);
});

test('T14 pausar y reanudar la actividad desde la acción del motor, solo para gerencia o sistema',()=>{
  const s=copia();
  const mal=ejecutar(s,{accion:'actividad',params:{activa:false},rol:'cliente'});assert.equal(mal.ok,false);
  const p=ejecutar(s,{accion:'actividad',params:{activa:false},rol:'sistema'});assert.ok(p.ok);assert.equal(p.estado.actividad.activo,false);
  const q=ejecutar(p.estado,{accion:'actividad',params:{activa:true},rol:'gerencia'});assert.ok(q.ok);assert.equal(q.estado.actividad.activo,true);
});

test('T15 atrasar pagos de un cliente mueve solo sus cobros programados',()=>{
  const s=copia();
  const cli=s.cxc.find(f=>f.saldo>0.004&&!f.anticipo)?.cliente;
  if(!cli)return;
  const antes=JSON.stringify(vistaFinanzas(s).clientes.filter(c=>c.id!==cli).map(c=>c.aging));
  atrasarPagos(s,{cliente:cli,dias:10});
  assert.equal(JSON.stringify(vistaFinanzas(s).clientes.filter(c=>c.id!==cli).map(c=>c.aging)),antes);
});
