// Contabilidad de partida doble: el libro cuadra, el balance cuadra y el ejemplo S14 (caja ≠ utilidad) se cumple.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mundo,PEDIDO_300} from './sie_mundo.mjs';
import {asiento,asientosVenta,estadosFinancieros,proyeccionCaja,presupuesto,mayor} from '../lib/sie/contabilidad.js';

const cuadra=w=>{const e=estadosFinancieros(w.s);
  assert.ok(e.cuadra.libro,'cada asiento cuadra');assert.ok(e.cuadra.balance,`activo ${e.situacion.totalActivo} = pasivo+patrimonio ${e.situacion.totalPasivoPatrimonio}`);assert.ok(e.cuadra.caja,'caja del libro = apertura + cobros − pagos');return e;};

test('Un asiento que no cuadra se rechaza, y una cuenta fuera del plan también',()=>{
  assert.throws(()=>asiento({fecha:'2026-12-15',ref:'X',lineas:[{cuenta:10,debe:100},{cuenta:70,haber:99.99}]}),/no cuadra/);
  assert.throws(()=>asiento({fecha:'2026-12-15',ref:'X',lineas:[{cuenta:99,debe:100},{cuenta:70,haber:100}]}),/fuera del plan/);
});

test('S14: venta a crédito de 10 000 con costo 7 000 — utilidad 3 000 al entregar, caja cero; el cobro no sube la utilidad',()=>{
  const [venta,costo]=asientosVenta({fecha:'2026-12-16',ref:'S14',subtotal:10000,igv:0,costo:7000});
  assert.deepEqual(venta.lineas.map(l=>[l.cuenta,l.debe,l.haber]),[[12,10000,0],[70,0,10000]]);
  assert.deepEqual(costo.lineas.map(l=>[l.cuenta,l.debe,l.haber]),[[69,7000,0],[21,0,7000]]);
});

test('Estado inicial: apertura equilibrada, sin ventas ni deudas inventadas; ND donde no hay partidas',()=>{
  const w=mundo('libre');
  const e=cuadra(w);
  assert.equal(e.libro.length,1);
  assert.equal(e.resultados.ventas,0);
  assert.equal(e.resultados.margenBruto,null,'sin ventas el margen es ND, no 100 %');
  assert.equal(e.resultados.gastosOperativos,null);
  assert.equal(e.flujo.final,250000);
  assert.equal(e.situacion.cuadra,true);
});

test('Recorrido completo: en cada etapa el libro y el balance cuadran, y el cobro mueve caja sin tocar la utilidad',()=>{
  const w=mundo();
  w.hacer('nuevo_pedido',PEDIDO_300(w),'ejecutivo');
  w.decidir('DESCUENTO','APROBAR','Volumen y potencial comercial');
  w.hacer('aceptar_alternativa',{opcion:'A'},'cliente');
  w.hacer('cobrar',{factura:'F001-000090',monto:2000,referencia:'OP-ABONO-1'},'tesoreria');
  w.hacer('enviar_solicitud',{},'cliente');
  cuadra(w);
  w.hasta(w.d(2));cuadra(w);                       // producción de 900 cajas a costo estándar
  const prod=estadosFinancieros(w.s).libro.find(a=>a.fuente==='Producción');
  assert.ok(prod&&prod.total>0);
                                                    // la entrega 1 ya se entregó y se facturó el D+2
  let e=cuadra(w);
  const f1=w.s.cxc.find(f=>f.entrega===1);
  assert.equal(e.resultados.ventas,11040);
  assert.equal(e.resultados.costoVentas,9000,'200 cajas × S/ 45');
  assert.equal(e.resultados.utilidadBruta,2040);
  assert.equal(e.resultados.margenBruto,18.5);
  const utilidad=e.resultados.utilidadBruta,cajaAntes=e.flujo.final;
  w.hacer('cobrar',{factura:f1.id,monto:f1.saldo,referencia:'OP-COBRO-1'},'tesoreria');
  e=cuadra(w);
  assert.equal(e.resultados.utilidadBruta,utilidad,'cobrar no aumenta la utilidad');
  assert.equal(e.flujo.final,cajaAntes+f1.saldo);
  assert.equal(e.patrimonio.final,e.patrimonio.inicial+e.resultados.resultado);
});

test('Compras: recepción aceptada, factura cotejada y pago asientan sin descuadre; la factura bloqueada no genera deuda',()=>{
  const w=mundo();
  w.hacer('nuevo_pedido',PEDIDO_300(w),'ejecutivo');
  w.decidir('DESCUENTO','APROBAR','Volumen y potencial comercial');
  w.hacer('aceptar_alternativa',{opcion:'A'},'cliente');
  w.hacer('cobrar',{factura:'F001-000090',monto:2000,referencia:'OP-ABONO-1'},'tesoreria');
  w.hacer('enviar_solicitud',{},'cliente');
  w.hasta(w.d(5));
  w.hacer('factura_proveedor',{compra:'OC-001',cantidad:12000},'cxp');
  let e=cuadra(w);
  assert.equal(e.libro.some(a=>a.fuente==='Factura de proveedor'),false,'bloqueada: sin asiento de deuda');
  const m42=mayor(e.libro)[42].saldo;
  w.decidir('PAGO','PAGAR_RECIBIDO','Se paga solo lo recibido');
  e=cuadra(w);
  const fp=e.libro.find(a=>a.fuente==='Factura de proveedor');
  assert.ok(fp);
  assert.equal(mayor(e.libro)[42].saldo,dinero2(4600*1.18),'queda por pagar la factura con IGV');
  assert.ok(m42>0);
  w.hasta(w.d(20));
  e=cuadra(w);
  assert.equal(w.s.compras[0].factura.estado,'PAGADA');
  // Tras pagar FP-001-1 solo queda lo que aún no se cancela: los 200 recibidos después y no facturados, más las facturas de otras compras que sigan abiertas.
  const pendiente=dinero2(200+w.s.compras.slice(1).reduce((t,c)=>t+(c.factura&&c.factura.estado!=='PAGADA'?c.factura.total:0),0));
  assert.equal(mayor(e.libro)[42].saldo,pendiente,'cuentas por pagar = recepciones sin facturar + facturas no vencidas');
});
const dinero2=n=>Math.round(n*100)/100;

test('Proyección de caja y presupuesto: no escriben asientos y distinguen ejecutado de comprometido',()=>{
  const w=mundo();
  w.hacer('nuevo_pedido',PEDIDO_300(w),'ejecutivo');
  w.decidir('DESCUENTO','APROBAR','Volumen y potencial comercial');
  w.hacer('aceptar_alternativa',{opcion:'A'},'cliente');
  w.hacer('cobrar',{factura:'F001-000090',monto:2000,referencia:'OP-ABONO-1'},'tesoreria');
  w.hacer('enviar_solicitud',{},'cliente');
  const antes=estadosFinancieros(w.s).libro.length;
  const p=proyeccionCaja(w.s);
  assert.equal(p.semanas.length,5);
  assert.equal(estadosFinancieros(w.s).libro.length,antes,'proyectar no crea asientos');
  const pr=presupuesto(w.s),aba=pr.centros.find(c=>c.id==='ABA');
  assert.equal(aba.ejecutado,0);
  assert.equal(aba.comprometido,4800,'la compra de envases enviada está comprometida, no ejecutada');
  assert.equal(aba.disponible,aba.autorizado-4800);
  assert.equal(pr.centros.find(c=>c.id==='MAN').ejecutado,null,'sin datos: ND');
  w.hasta(w.d(5));
  const aba2=presupuesto(w.s).centros.find(c=>c.id==='ABA');
  assert.equal(aba2.ejecutado+aba2.comprometido,4800,'al recibirse, pasa de comprometido a ejecutado sin contarse dos veces');
});
