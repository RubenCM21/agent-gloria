// Recorrido completo del documento de definición: 300 cajas pedidas con 200 disponibles.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mundo,PEDIDO_300} from './sie_mundo.mjs';
import {atp,capacidad,mrp} from '../lib/sie/planeamiento.js';
import {tareas,etapas} from '../lib/sie/orquestador.js';
import {cumplimiento} from '../lib/sie/gerencial.js';

test('A2: disponible 200 = 260 físico − 40 reservado − 20 en inspección; capacidad 150 libre (sin la parada serían 450)',()=>{
  const w=mundo();
  const a=atp(w.s,'PRD-001',w.d(3));
  assert.deepEqual([a.fisico,a.reservado,a.retenido,a.disponible],[260,40,20,200]);
  const c=capacidad(w.s,w.s.plan.find(p=>p.id==='OP-UHT-1217'));
  assert.deepEqual([c.nominal,c.efectiva,c.comprometido,c.libre],[1200,900,750,150]);
  assert.equal(c.nominal-c.comprometido,450);
});

test('Recorrido 300/200 completo con las cifras del documento',()=>{
  const w=mundo();
  w.hacer('nuevo_pedido',PEDIDO_300(w),'cliente');
  let c=w.caso();
  assert.equal(c.cotizacion.estado,'EN_APROBACION');
  assert.equal(c.cotizacion.lineas[0].neto,55.2);
  assert.equal(c.cotizacion.lineas[0].margen,18.48);
  assert.deepEqual([c.cotizacion.subtotal,c.cotizacion.igv,c.cotizacion.total],[16560,2980.8,19540.8]);
  assert.deepEqual(c.opciones.map(o=>o.tipo),['PARCIAL','COMPLETA_DESPUES','SOLO_STOCK']);
  assert.deepEqual(c.opciones[0].entregas.map(e=>[e.fecha,e.lineas[0].cajas]),[[w.d(3),200],[w.d(6),100]]);

  w.falla('decidir',{aprobacion:w.pendiente('DESCUENTO').id,decision:'APROBAR',motivo:'Cliente frecuente'},'ejecutivo',/Solo Jefatura/);
  w.decidir('DESCUENTO','APROBAR','Volumen y cliente frecuente');
  w.falla('aceptar_alternativa',{opcion:'A'},'cliente',/Planeamiento/);
  w.decidir('PROMESA','APROBAR','Stock liberado y capacidad confirmada');
  w.hacer('aceptar_alternativa',{opcion:'A'},'cliente');

  let r=w.hacer('enviar_solicitud',{},'cliente');
  assert.equal(r.resultado.codigo,'APROBACION_REQUERIDA');
  assert.match(r.resultado.causa,/1,540\.80/);
  assert.equal(w.caso().pedido,undefined);
  w.decidir('CREDITO','PEDIR_ABONO','Cliente con deuda abierta');
  const abono=tareas(w.s).find(t=>t.ref==='abono');
  assert.ok(abono,'Debe pedirse el abono a Tesorería');
  w.hacer('cobrar',{factura:'F001-000090',monto:2000,referencia:'OP-ABONO-1'},'tesoreria');
  r=w.hacer('enviar_solicitud',{},'cliente');
  assert.equal(r.resultado.codigo,'ACEPTADA',r.resultado.causa);
  c=w.caso();
  assert.deepEqual(c.entregas.map(e=>[e.n,e.fecha,e.lineas[0].cajas]),[[1,w.d(3),200],[2,w.d(6),100]]);
  const repetida=w.hacer('enviar_solicitud',{},'cliente');
  assert.match(repetida.resultado.causa,/ya existe/);

  // Compra paralela de envases
  const m=mrp(w.s).find(x=>x.id==='MAT-ENV-UHT');
  assert.equal(m.sugerido,12000);
  w.hacer('proponer_compra',{material:'MAT-ENV-UHT',cantidad:12000},'compras');
  w.decidir('OC','APROBAR','Bajo punto de reorden');
  assert.equal(w.s.compras[0].subtotal,4800);

  // D+2: mantenimiento, calidad y producción
  w.hasta(w.d(2));
  w.falla('registrar_produccion',{plan:'OP-UHT-1217'},'produccion',/OT-UHT-014/);
  w.hacer('cerrar_ot',{ot:'OT-UHT-014'},'mantenimiento');
  w.decidir('REINICIO','APROBAR','Sellado verificado');
  w.hacer('registrar_produccion',{plan:'OP-UHT-1217'},'produccion');
  assert.equal(w.s.lotes.find(l=>l.id==='LT-UHT-1217').cajas,900);
  w.falla('decidir_lote',{lote:'LT-UHT-1217',decision:'LIBERAR'},'calidad',/tarda 3 días/);

  // D+3: primera entrega
  w.hasta(w.d(3));
  w.falla('despachar',{entrega:1},'despacho',/sin guía/);
  w.hacer('preparar',{entrega:1},'almacen');
  w.hacer('emitir_guia',{entrega:1},'despacho');
  let e1=w.caso().entregas[0];
  assert.deepEqual([e1.guia.kg,e1.guia.m3,e1.guia.vehiculo,e1.guia.uso.peso],[2600,3.6,'VEH-01',86.7]);
  w.hacer('despachar',{entrega:1},'despacho');
  w.falla('facturar',{entrega:1},'facturacion',/prueba de entrega/);
  w.hacer('confirmar_entrega',{entrega:1,receptor:'Almacén La Alameda'},'despacho');
  w.hacer('facturar',{entrega:1},'facturacion');
  const f1=w.s.cxc.at(-1);
  assert.deepEqual([f1.subtotal,f1.igv,f1.total,f1.vence],[11040,1987.2,13027.2,w.d(33)]);

  // D+4 recepción parcial del proveedor, D+5 factura que no coincide
  w.hasta(w.d(4));
  w.hacer('recibir_compra',{compra:'OC-001',recibido:11500,aceptado:11500},'almacen');
  w.hasta(w.d(5));
  w.hacer('factura_proveedor',{compra:'OC-001',cantidad:12000},'cxp');
  let oc=w.s.compras[0];
  assert.equal(oc.factura.estado,'BLOQUEADA');
  assert.equal(oc.factura.diferencias[0].monto,200);
  w.falla('pagar_proveedor',{compra:'OC-001'},'tesoreria',/cotejada y aprobada/);
  w.hacer('factura_proveedor',{compra:'OC-001',cantidad:11500},'cxp');
  assert.equal(w.s.compras[0].factura.base,4600);
  w.decidir('FACTURA_PROV','APROBAR','Coincide con orden y recepción');
  w.hacer('pagar_proveedor',{compra:'OC-001'},'tesoreria');
  w.hacer('decidir_lote',{lote:'LT-UHT-1217',decision:'LIBERAR',motivo:'Resultados conformes'},'calidad');

  // D+6: segunda entrega
  w.hasta(w.d(6));
  w.hacer('preparar',{entrega:2},'almacen');
  w.hacer('emitir_guia',{entrega:2},'despacho');
  assert.equal(w.caso().entregas[1].guia.kg,1300);
  w.hacer('despachar',{entrega:2},'despacho');
  w.hacer('confirmar_entrega',{entrega:2,receptor:'Almacén La Alameda'},'despacho');
  w.hacer('facturar',{entrega:2},'facturacion');
  const f2=w.s.cxc.at(-1);
  assert.deepEqual([f2.subtotal,f2.igv,f2.total,f2.vence],[5520,993.6,6513.6,w.d(36)]);

  const m2=cumplimiento(w.s,w.caso());
  assert.deepEqual(m2.original.partes.map(p=>p.estado),['CUMPLIDA','CUMPLIDA']);
  assert.equal(m2.solicitud.estado,'INCUMPLIDO');
  assert.equal(m2.solicitud.partes[0].entregadas_a_tiempo,200);

  // Cobro parcial y mora
  w.hasta(w.d(36));
  w.hacer('cobrar',{factura:f2.id,monto:6000,referencia:'OP-COBRO-2'},'tesoreria');
  w.hasta(w.d(37));
  const saldo=w.s.cxc.find(f=>f.id===f2.id);
  assert.deepEqual([saldo.saldo,saldo.estado],[513.6,'VENCIDA']);
  w.hacer('conciliar',{},'tesoreria');
  assert.equal(w.s.conciliaciones.at(-1).control,0);
  assert.equal(w.caso().estado,'ABIERTO','Con saldo no se cierra el caso');
  w.hacer('cobrar',{factura:f1.id,monto:13027.2,referencia:'OP-COBRO-1'},'tesoreria');
  w.hacer('cobrar',{factura:f2.id,monto:513.6,referencia:'OP-COBRO-3'},'tesoreria');
  w.hacer('conciliar',{},'tesoreria');
  assert.equal(w.caso().estado,'CERRADO');
  assert.ok(etapas(w.s,w.caso()).every(x=>x.estado==='listo'),JSON.stringify(etapas(w.s,w.caso()).filter(x=>x.estado!=='listo')));
  assert.ok(w.s.eventos.every(e=>e.titulo&&e.agente&&e.fecha),'Todo evento queda identificado');
});

test('Caso normal: 100 cajas se confirman sin decisiones extra',()=>{
  const w=mundo('normal');
  w.hacer('nuevo_pedido',{lineas:[{producto:'PRD-001',cajas:100}],fecha:w.d(3),pago:'CREDITO'},'cliente');
  assert.equal(w.caso().cotizacion.estado,'VIGENTE');
  assert.equal(w.caso().opciones.length,1);
  w.hacer('aceptar_alternativa',{opcion:'A'},'cliente');
  const r=w.hacer('enviar_solicitud',{},'cliente');
  assert.equal(r.resultado.codigo,'ACEPTADA',r.resultado.causa);
  w.hasta(w.d(3));
  for(const [a,rol] of [['preparar','almacen'],['emitir_guia','despacho'],['despachar','despacho']])w.hacer(a,{entrega:1},rol);
  w.hacer('confirmar_entrega',{entrega:1,receptor:'Recepción'},'despacho');
  w.hacer('facturar',{entrega:1},'facturacion');
  const f=w.s.cxc.at(-1);
  w.hacer('cobrar',{factura:f.id,monto:f.total},'tesoreria');
  w.hacer('conciliar',{},'tesoreria');
  assert.equal(w.caso().estado,'CERRADO');
  assert.equal(cumplimiento(w.s,w.caso()).solicitud.estado,'CUMPLIDO');
});
