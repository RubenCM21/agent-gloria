// Recorrido completo del documento de definición: 300 cajas pedidas con 200 disponibles.
// Casi todo lo hacen los agentes solos; las personas solo aparecen en los controles y para aportar datos externos.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mundo,PEDIDO_300} from './sie_mundo.mjs';
import {atp,capacidad,mrp} from '../lib/sie/planeamiento.js';
import {tareas,etapas} from '../lib/sie/orquestador.js';
import {cumplimiento} from '../lib/sie/gerencial.js';
import {vista} from '../lib/sie/vista.js';

test('A2: disponible 200 = 260 físico − 40 reservado − 20 en inspección; capacidad 120 libre (sin la parada serían 180)',()=>{
  const w=mundo();
  const a=atp(w.s,'PRD-001',w.d(3));
  assert.deepEqual([a.fisico,a.reservado,a.retenido,a.disponible],[260,40,20,200]);
  const c=capacidad(w.s,w.s.plan.find(p=>p.id==='OP-UHT-1217'));
  // Línea UHT: 60 cajas/h (cuello de botella M05), 50 min de arranque de la ruta y 1 h de preventivo ese día.
  assert.deepEqual([c.nominal,c.efectiva,c.comprometido,c.libre],[430,370,250,120]);
  assert.equal(c.nominal-c.comprometido,180);
});

test('La capacidad también depende de los materiales: la orden de D+7 solo tiene envases para lo que queda si no llega la compra',()=>{
  const w=mundo();
  const p=w.s.plan.find(x=>x.id==='OP-UHT-1222');
  // Con la compra automática (12 000 envases antes de esa orden) la línea no se limita por envases.
  assert.equal(capacidad(w.s,p).porMaterial,430);
  assert.equal(w.s.compras.length,1);
  // Sin la compra, quedan 11 000 − 300 × 12 = 7 400 envases tras la orden de D+2: alcanzan para 616 cajas; con stock bajo, solo para lo que haya.
  w.s.compras[0].estado='ANULADA';w.s.materiales.find(m=>m.id==='MAT-ENV-UHT').stock=6000;
  const c=capacidad(w.s,p);
  assert.equal(c.porMaterial,200,'6 000 − 300 × 12 = 2 400 envases = 200 cajas');
  assert.equal(c.limitante,'MAT-ENV-UHT');
});

test('Recorrido 300/200 completo con las cifras del documento',()=>{
  const w=mundo();
  w.hacer('nuevo_pedido',PEDIDO_300(w),'ejecutivo');
  let c=w.caso();
  assert.equal(c.cotizacion.estado,'EN_APROBACION');
  assert.equal(c.cotizacion.lineas[0].neto,55.2);
  assert.equal(c.cotizacion.lineas[0].margen,18.48);
  assert.deepEqual([c.cotizacion.subtotal,c.cotizacion.igv,c.cotizacion.total],[16560,2980.8,19540.8]);
  assert.deepEqual(c.opciones.map(o=>o.tipo),['PARCIAL','COMPLETA_DESPUES','SOLO_STOCK']);
  assert.deepEqual(c.opciones[0].entregas.map(e=>[e.fecha,e.lineas[0].cajas]),[[w.d(3),200],[w.d(11),100]]);
  // Planeamiento valida por regla: cada alternativa trae las verificaciones que la sostienen y no hay decisión de PROMESA.
  assert.ok(c.opciones.every(o=>o.aprobada&&o.verificaciones.length&&o.verificaciones.every(v=>v.ok)));
  assert.equal(w.pendiente('PROMESA'),undefined);

  w.falla('decidir',{aprobacion:w.pendiente('DESCUENTO').id,decision:'APROBAR',motivo:'Cliente frecuente'},'ejecutivo',/Solo Jefatura/);
  w.decidir('DESCUENTO','APROBAR','Volumen y cliente frecuente');
  w.hacer('aceptar_alternativa',{opcion:'A'},'cliente');

  let r=w.hacer('enviar_solicitud',{},'cliente');
  assert.equal(r.resultado.codigo,'ABONO_REQUERIDO');
  assert.match(r.resultado.causa,/1,540\.80/);
  assert.equal(w.caso().pedido,undefined);
  r=w.hacer('pagar_abono',{caso:w.caso().id,monto:2000},'cliente');
  assert.equal(r.resultado.codigo,'ACEPTADA',r.resultado.causa);
  c=w.caso();
  assert.deepEqual(c.entregas.map(e=>[e.n,e.fecha,e.lineas[0].cajas]),[[1,w.d(3),200],[2,w.d(11),100]]);
  const repetida=w.hacer('enviar_solicitud',{},'cliente');
  assert.match(repetida.resultado.causa,/ya existe/);

  // Abastecimiento: la compra de envases salió sola (4 800 está dentro del límite delegado) y no hay nada que autorizar.
  const oc=w.s.compras[0];
  assert.deepEqual([oc.id,oc.estado,oc.subtotal],['OC-001','ENVIADA',4800]);
  assert.equal(w.pendiente('EXCESO'),undefined);
  assert.equal(mrp(w.s).find(x=>x.id==='MAT-ENV-UHT').sugerido,0);

  // D+2: el preventivo se ejecuta en su ventana, la orden se produce sola y el lote nuevo entra en inspección.
  w.hasta(w.d(2));
  assert.equal(w.s.ordenesTrabajo.find(o=>o.id==='OT-UHT-014').estado,'CERRADA');
  assert.equal(w.s.plan.find(p=>p.id==='OP-UHT-1217').estado,'TERMINADO');
  const lote=w.lote('LT-UHT-1217');
  assert.deepEqual([lote.cajas,lote.estado,lote.ubicacion],[350,'EN_INSPECCION','Q-INSP'],'250 comprometidas + 100 del pedido nuevo');
  assert.equal(w.lote('LT-UHT-1217').fase,'CUARENTENA','El lote nuevo no se libera antes de sus 7 días de evaluación');
  w.falla('decidir_lote',{lote:'LT-UHT-1217',decision:'LIBERAR'},'calidad',/desconocida/);
  // El lote que ya estaba en inspección llegó a sus resultados: Calidad lo decide y el WMS lo pasa a disponible.
  assert.equal(w.lote('LT-UHT-1113').estado,'LIBERADO','Calidad lo liberó sola al terminar su evaluación');
  assert.deepEqual([w.lote('LT-UHT-1113').estado,w.lote('LT-UHT-1113').ubicacion===w.lote('LT-UHT-1113').ubicacion&&w.lote('LT-UHT-1113').ubicacion.startsWith('H-')],['LIBERADO',true]);
  assert.deepEqual(w.lote('LT-UHT-1113').historial.map(h=>h.estado),['EN_INSPECCION','LIBERADO']);

  // D+3: la entrega 1 se preparó, se emitió la guía y salió sola el día comprometido.
  let e1=w.salida(1);
  assert.deepEqual([e1.guia.kg,e1.guia.m3,e1.guia.vehiculo,e1.guia.uso.peso],[2600,3.6,'CAM-002',86.7]);
  assert.match(e1.guia.ruta.nombre,/Carretera Central/);
  assert.ok(e1.viaje.tramos.length===1);
  w.falla('facturar',{entrega:1},'facturacion',/prueba de entrega/);

  // Al cerrar el día el camión llega, se firma el acta y se factura.
  w.hasta(w.d(4));
  e1=w.entrega(1);
  assert.equal(e1.estado,'ENTREGADA');
  assert.equal(e1.pod.fecha,w.d(3));
  assert.ok(e1.pod.firma&&e1.pod.hora);
  const f1=w.s.cxc.find(f=>f.entrega===1);
  assert.deepEqual([f1.subtotal,f1.igv,f1.total,f1.vence],[11040,1987.2,13027.2,w.d(33)]);

  // D+4: el proveedor entrega solo 11 500 envases (aviso del guion): la recepción queda parcial.
  assert.equal(w.s.compras[0].estado,'PARCIAL');
  assert.equal(w.s.compras[0].aceptada,11500);
  w.hasta(w.d(5));
  // D+5: factura del proveedor por 12 000 con solo 11 500 recibidos: el cotejo la bloquea y pide el control PAGO.
  w.hacer('factura_proveedor',{compra:'OC-001',cantidad:12000},'cxp');
  let compra=w.s.compras[0];
  assert.equal(compra.factura.estado,'BLOQUEADA');
  assert.equal(compra.factura.diferencias[0].monto,200);
  w.falla('pagar_proveedor',{compra:'OC-001'},'tesoreria',/cotejada/);
  w.decidir('PAGO','PAGAR_RECIBIDO','Se paga solo lo recibido');
  compra=w.s.compras[0];
  assert.deepEqual([compra.factura.estado,compra.factura.base],['APROBADA',4600]);
  // La inspección del UHT tarda 7 días: los resultados llegan el D+9 y recién entonces Calidad libera el lote; la entrega 2 se prepara sola.
  w.hasta(w.d(9));
  assert.equal(w.lote('LT-UHT-1217').estado,'LIBERADO','Cumplidos los 7 días el lote sale de cuarentena sin que nadie lo apruebe');
  w.hasta(w.d(10));
  assert.equal(w.entrega(2).estado,'GUIA');

  // D+11: segunda entrega.
  w.salida(2);
  assert.equal(w.entrega(2).guia.kg,1300);
  w.hasta(w.d(12));
  const f2=w.s.cxc.find(f=>f.entrega===2);
  assert.deepEqual([f2.subtotal,f2.igv,f2.total,f2.vence],[5520,993.6,6513.6,w.d(41)]);

  const m2=cumplimiento(w.s,w.caso());
  assert.deepEqual(m2.original.partes.map(p=>p.estado),['CUMPLIDA','CUMPLIDA']);
  assert.equal(m2.solicitud.estado,'INCUMPLIDO');
  assert.equal(m2.solicitud.partes[0].entregadas_a_tiempo,200);

  // El pago al proveedor sale solo en su vencimiento (15 días después de la factura).
  w.hasta(w.d(20));
  assert.equal(w.s.compras[0].factura.estado,'PAGADA');
  assert.ok(w.s.movimientos.some(m=>m.tipo==='EGRESO'&&m.doc===compra.factura.id));

  // Cobro parcial y mora; la conciliación se hace sola.
  w.hasta(w.d(41));
  w.hacer('cobrar',{factura:f2.id,monto:6000,referencia:'OP-COBRO-2'},'tesoreria');
  w.hasta(w.d(42));
  const saldo=w.s.cxc.find(f=>f.id===f2.id);
  assert.deepEqual([saldo.saldo,saldo.estado],[513.6,'VENCIDA']);
  assert.equal(w.s.conciliaciones.at(-1).control,0);
  assert.equal(w.caso().estado,'ABIERTO','Con saldo no se cierra el caso');
  w.hacer('cobrar',{factura:f1.id,monto:13027.2,referencia:'OP-COBRO-1'},'tesoreria');
  w.hacer('cobrar',{factura:f2.id,monto:513.6,referencia:'OP-COBRO-3'},'tesoreria');
  assert.equal(w.caso().estado,'CERRADO');
  assert.ok(etapas(w.s,w.caso()).every(x=>x.estado==='listo'),JSON.stringify(etapas(w.s,w.caso()).filter(x=>x.estado!=='listo')));
  assert.ok(w.s.eventos.every(e=>e.titulo&&e.agente&&e.fecha),'Todo evento queda identificado');
});

test('Caso normal: 100 cajas se confirman sin decisiones extra y sin tocar nada hasta el cobro',()=>{
  const w=mundo('normal');
  w.hacer('nuevo_pedido',{lineas:[{producto:'PRD-001',cajas:100}],fecha:w.d(3),pago:'CREDITO'},'cliente');
  assert.equal(w.caso().cotizacion.estado,'VIGENTE');
  assert.equal(w.caso().opciones.length,1);
  w.hacer('aceptar_alternativa',{opcion:'A'},'cliente');
  const r=w.hacer('enviar_solicitud',{},'cliente');
  assert.equal(r.resultado.codigo,'ACEPTADA',r.resultado.causa);
  // Sin intervención de nadie: prepara, emite la guía y despacha el día comprometido; al cerrar el día llega y se factura.
  w.hasta(w.d(4));
  assert.equal(w.entrega(1).estado,'ENTREGADA');
  const f=w.s.cxc.find(x=>x.entrega===1);
  assert.ok(f,'La factura sale sola con la prueba de entrega');
  // Lo único pendiente son los lotes de otros productos que Calidad aún debe decidir; este pedido no esperó a nadie.
  assert.ok(w.s.aprobaciones.filter(a=>a.estado==='PENDIENTE').every(a=>a.tipo==='LOTE'),'Solo Calidad tiene decisiones pendientes');
  w.hacer('cobrar',{factura:f.id,monto:f.total},'tesoreria');
  assert.equal(w.caso().estado,'CERRADO');
  assert.equal(cumplimiento(w.s,w.caso()).solicitud.estado,'CUMPLIDO');
});

test('Cliente: hitos del pedido, destino confirmable/cambiable y pendientes a su nombre',()=>{
  const w=mundo('normal');
  w.hacer('nuevo_pedido',{lineas:[{producto:'PRD-001',cajas:100}],fecha:w.d(3),pago:'CONTADO'},'ejecutivo');
  w.hacer('aceptar_alternativa',{opcion:'A'},'cliente');
  let c=vista(w.s,'cliente').casos[0];
  assert.ok(c.hitos.length>=2,'El cliente ve cómo avanza su pedido');
  assert.equal(c.destino.editable,true);
  assert.equal(c.destino.confirmada,false);
  w.hacer('cambiar_destino',{caso:c.id,direccion:'Jr. Los Pinos 123, La Molina, Lima'},'cliente');
  c=vista(w.s,'cliente').casos[0];
  assert.equal(c.destino.direccion,'Jr. Los Pinos 123, La Molina, Lima');
  assert.equal(c.destino.cambiada,true);
  assert.throws(()=>w.hacer('cambiar_destino',{caso:c.id,direccion:'corta'},'cliente'),/dirección completa/i);
  w.hacer('cambiar_destino',{caso:c.id,confirma:true},'cliente');
  c=vista(w.s,'cliente').casos[0];
  assert.equal(c.destino.cambiada,false,'Confirmar vuelve a la dirección registrada');
  assert.equal(c.destino.confirmada,true);
  const texto=JSON.stringify(c);
  assert.ok(!/LT-|LOT-|costo/i.test(texto),'La vista del cliente no muestra lotes ni costos');
});

test('Cliente: sin pedido por confirmar ni incidente pendiente no hay nada que pedirle',()=>{
  const w=mundo('normal');
  w.hacer('nuevo_pedido',{lineas:[{producto:'PRD-001',cajas:100}],fecha:w.d(3),pago:'CONTADO'},'ejecutivo');
  w.hacer('aceptar_alternativa',{opcion:'A'},'cliente');
  assert.deepEqual(vista(w.s,'cliente').casos[0].pendientes,[]);
  assert.throws(()=>w.hacer('responder_propuesta',{caso:vista(w.s,'cliente').casos[0].id,incidente:'INC-001',acepta:true},'cliente'),/propuesta esperando/i);
});
