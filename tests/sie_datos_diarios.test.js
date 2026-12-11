// Datos diarios simulados (Orquestación) y lo principal de Finanzas: pedidos aleatorios dentro de rangos, abonos que suman el total antes del plazo,
// La Alameda sin pedidos automáticos, fecha real de arranque, y la vista de pago y entrega, gastos fijos, imprevistos con costo y presupuesto.
import test from 'node:test';
import assert from 'node:assert/strict';
import {nuevaSesion,avanzarReloj} from '../lib/sie/orquestador.js';
import '../lib/sie/motor.js';
import {CLIENTE_REAL} from '../lib/sie/actividad.js';
import {CLIENTES_PRACTICA} from '../lib/sie/maestro.js';
import {diasEntre,esHabil} from '../lib/sie/base.js';
import {vistaFinanzasCompleta} from '../lib/sie/fin_vista2.js';

// Una sola corrida de 22 días se comparte: simular un día cuesta unos segundos.
let _s;
const mundo=()=>{if(!_s){_s=nuevaSesion('libre',{auto:true,semilla:2026,hoy:'2026-12-11'});avanzarReloj(_s,22*1440);}return _s;};
const simulados=s=>s.casos.filter(c=>c.origenSim);

test('DD01 la sesión arranca en la fecha real indicada y la empresa tiene 13 clientes con los mismos productos',()=>{
  const s=nuevaSesion('libre',{auto:true,semilla:1,hoy:'2026-12-11'});
  assert.equal(s.hoy,'2026-12-11');
  assert.equal(s.clientes.length,3+CLIENTES_PRACTICA.length);
  assert.equal(s.productos.length,3);
  assert.equal(nuevaSesion('libre',{auto:true,semilla:1}).hoy,'2026-12-15','sin fecha indicada se usa la del escenario');
});

test('DD02 La Alameda no recibe pedidos ni pagos automáticos: es la empresa de las pruebas reales',()=>{
  const s=mundo();
  assert.equal(simulados(s).filter(c=>c.cliente===CLIENTE_REAL).length,0);
  assert.ok(new Set(simulados(s).map(c=>c.cliente)).size>=6,'los pedidos se reparten entre varios clientes');
  assert.ok(s.cxc.filter(f=>f.cliente===CLIENTE_REAL&&f.caso&&f.origenSim).length===0);
});

test('DD03 cada pedido simulado tiene de 1 a 3 productos, cantidades razonables y entrega de 1 a 7 días hábiles después de pedir',()=>{
  const s=mundo(),L=simulados(s);
  assert.ok(L.length>=40,`pedidos simulados ${L.length}`);
  const lineas=new Set();
  for(const c of L){
    const n=c.lineasSolicitadas.length;lineas.add(n);
    assert.ok(n>=1&&n<=3,`${c.id} tiene ${n} líneas`);
    assert.equal(new Set(c.lineasSolicitadas.map(l=>l.producto)).size,n,'sin productos repetidos');
    for(const l of c.lineasSolicitadas)assert.ok(l.cajas>=1&&l.cajas<=150,`${c.id}: ${l.cajas} cajas`);   // el cliente puede pedir menos cantidad al negociar (15 % modifica)
    const d=diasEntre(c.creado,c.fechaSolicitada);
    assert.ok(d>=1&&d<=7,`${c.id}: entrega a ${d} días`);
    assert.ok(esHabil(c.fechaSolicitada),`${c.id}: ${c.fechaSolicitada} no es hábil`);
  }
  assert.ok(lineas.size>=2,'hay pedidos de distinto número de productos');
});

test('DD04 el descuento y la forma de pago varían entre pedidos; el precio depende de la cantidad',()=>{
  const s=mundo(),L=simulados(s).filter(c=>c.cotizacion);
  assert.ok(new Set(L.map(c=>c.cotizacion.descuento)).size>=2,'descuentos distintos');
  assert.ok(L.some(c=>c.pago==='CREDITO')&&L.some(c=>c.pago==='CONTADO'),'crédito y contado');
  const lin=L.flatMap(c=>c.cotizacion.lineas);
  assert.ok(lin.every(l=>l.neto>0&&Math.abs(l.subtotal-l.neto*l.cajas)<0.05),'subtotal = precio neto × cajas');
});

test('DD05 las facturas a crédito de los clientes simulados se pagan en abonos que suman el total, nunca antes de emitirse',()=>{
  const s=mundo();
  const fs=s.cxc.filter(f=>f.origenSim!==false&&f.caso&&!f.anticipo&&f.cliente!==CLIENTE_REAL);
  assert.ok(fs.length>=10);
  let multiples=0;
  for(const f of fs){
    const cob=s.movimientos.filter(m=>m.doc===f.id&&m.tipo==='INGRESO'&&!m.revertido);
    for(const m of cob)assert.ok(m.fecha>=f.emitida,`${f.id}: cobro del ${m.fecha} antes de emitirse (${f.emitida})`);
    const pagado=Math.round(cob.reduce((t,m)=>t+m.importe,0)*100)/100;
    const importe=Math.round((f.subtotal+f.igv-(f.anticipoAplicado||0))*100)/100;
    assert.ok(pagado<=importe+0.01,`${f.id}: cobró ${pagado} de ${importe}`);
    if(f.saldo<=0.004){assert.ok(Math.abs(pagado-importe)<=0.02,`${f.id} saldada: ${pagado} vs ${importe}`);if(cob.length>=2)multiples++;}
  }
  assert.ok(multiples>=1,'al menos una factura se pagó en varios abonos');
});

test('DD06 Finanzas muestra pago y entrega de cada pedido con su estado y el motivo por el que se cierra la venta',()=>{
  const s=mundo(),P=vistaFinanzasCompleta(s).principal;
  assert.ok(/entregado, facturado, cobrado/.test(P.confirmar.regla));
  const K=P.confirmar.resumen,n=K.enCamino+K.faltaFactura+K.faltaPago+K.faltaConciliar+K.cerrados;
  assert.ok(n>=1&&n===s.casos.filter(c=>c.pedido).length||P.confirmar.filas.length===80,`${n} pedidos clasificados`);
  for(const f of P.confirmar.filas){
    assert.ok(['EN_CAMINO','FALTA_FACTURA','FALTA_PAGO','FALTA_CONCILIAR','CERRADO'].includes(f.estado));
    if(f.estado==='FALTA_PAGO')assert.ok(f.saldo>0&&Math.abs(f.importe-f.cobrado-f.saldo)<0.05,`${f.caso}: ${f.importe} - ${f.cobrado} ≠ ${f.saldo}`);
    if(f.estado==='CERRADO')assert.equal(s.casos.find(c=>c.id===f.caso).estado,'CERRADO');
  }
});

test('DD07 gastos fijos, imprevistos con su costo y presupuesto se calculan de registros reales y cuadran entre sí',()=>{
  const s=mundo(),P=vistaFinanzasCompleta(s).principal;
  assert.deepEqual(P.fijos.lineas.map(l=>l.id),['PLANILLA','SERVICIOS','TRIBUTOS','DEPRECIACION']);
  assert.ok(P.fijos.lineas[0].mes>0&&P.fijos.lineas[1].mes>0&&P.fijos.lineas[3].mes>0);
  const I=P.imprevistos;
  assert.ok(I.filas.length>0&&I.filas.every(f=>f.costo>0&&f.categoria&&f.centro),'cada problema tiene costo, tipo y área');
  const suma=l=>Math.round(l.reduce((t,x)=>t+x,0)*100)/100;
  assert.ok(Math.abs(suma(I.porCategoria.map(c=>c.costo))-I.total)<0.05,'la suma por tipo es el total');
  const gastoTerceros=suma((s.contingencias||[]).map(g=>g.base));
  assert.ok(Math.abs(suma(I.filas.filter(f=>/^CTG-/.test(f.id)).map(f=>f.costo))-gastoTerceros)<0.05||I.filas.length===60,'todos los servicios de terceros aparecen con su costo');
  const Pr=P.presupuesto;
  assert.ok(Math.abs(suma(Pr.areas.map(a=>a.gastado))-Pr.total.gastado)<0.05);
  for(const a of Pr.areas)assert.ok(Math.abs(a.fijos+a.rutina+a.imprevistos-a.gastado)<0.05,`${a.nombre}: fijos + operación + imprevistos ≠ gastado`);
  assert.ok(Pr.areas.every(a=>a.usoSinImprevistos===null||a.usoSinImprevistos<=a.uso+0.001),'sin los imprevistos el uso nunca es mayor');
  assert.ok(P.tarifario.lista.length>=20&&P.tarifario.reglas.length>=4,'el costo de cada problema está establecido');
});
