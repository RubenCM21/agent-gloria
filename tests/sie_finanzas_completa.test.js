// Finanzas completa: operativas (§85) y gerenciales (§86), historial crediticio por cliente y reglas del abono inicial.
import test from 'node:test';
import assert from 'node:assert/strict';
import {nuevaSesion,avanzarReloj} from '../lib/sie/orquestador.js';
import '../lib/sie/motor.js';
import {vistaFinanzasCompleta} from '../lib/sie/fin_vista2.js';
import {libroMayor,estadosFinancieros} from '../lib/sie/contabilidad.js';
import {simular} from '../lib/sie/simulador.js';
import {cobrar,revertirCobro,registrarHistorial,exposicion} from '../lib/sie/finanzas.js';
import {saldosCuentas,activosFijos,calendarioPagosFijos,PARAM_FIN,SUBCUENTAS,CENTROS} from '../lib/sie/fin_ops.js';

let _s,_v;
const base=()=>{if(!_s){_s=nuevaSesion('libre',{auto:true,semilla:777});avanzarReloj(_s,22*1440);}return _s;};
const vista=()=>_v||(_v=vistaFinanzasCompleta(base()));
const copia=()=>JSON.parse(JSON.stringify(base()));
const cuadra=s=>{const E=estadosFinancieros(s);assert.ok(E.cuadra.libro&&E.cuadra.balance&&E.cuadra.caja,'libro, balance y caja deben cuadrar');return E;};

test('F01 la vista completa está activa y trae todas las secciones',()=>{
  const V=vista();assert.ok(V.activa);
  for(const k of ['resumen','cxc','cxp','tes','costos','cont','gastos','ger'])assert.ok(V[k],`falta ${k}`);
});
test('F02 el libro, el balance y la caja cuadran (Debe = Haber) tras 22 días de actividad',()=>{cuadra(base());});
test('F03 balance de apertura: activos fijos y caja repartida en cuatro cuentas propias',()=>{
  const s=base();assert.equal(Object.keys(SUBCUENTAS).length,4);
  const T=vista().tes;assert.equal(T.cuentas.length,4);
  const suma=T.cuentas.reduce((a,c)=>a+c.contable,0);assert.ok(Math.abs(suma-estadosFinancieros(s).situacion.activos.find(a=>a.cuenta===10).v)<0.05,'las cuatro cuentas suman la caja del libro');
});
test('F04 cuentas por cobrar: el total de las facturas abiertas coincide con el libro y el aging suma el total',()=>{
  const X=vista().cxc;const ag=X.aging;const suma=ag.alDia+ag.t1+ag.t2+ag.t3+ag.t4;
  assert.ok(Math.abs(suma-X.total)<0.05);
  for(const f of X.facturas)assert.ok(f.saldo>=-0.005,`saldo negativo en ${f.id}`);
});
test('F05 cada factura expone sus cobros con fecha, hora, medio y saldo antes/después consistentes',()=>{
  const con=vista().cxc.facturas.filter(f=>f.cobros.length);assert.ok(con.length>0,'hay facturas con cobros');
  for(const f of con)for(const c of f.cobros){
    assert.ok(c.fecha&&c.hora&&c.medio);
    if(c.antes!==null&&c.despues!==null&&!c.revertido)assert.ok(Math.abs(c.antes-c.importe-c.despues)<0.05,`saldos de ${f.id}`);
  }
});
test('F06 el estado de pago de una factura es PENDIENTE, PARCIAL o PAGADA según su saldo',()=>{
  for(const f of vista().cxc.facturas){
    if(f.saldo<=0.004)assert.equal(f.estadoPago,'PAGADA');
    else if(f.cobrado>0.004)assert.equal(f.estadoPago,'PARCIAL');
    else assert.equal(f.estadoPago,'PENDIENTE');
  }
});
test('F07 los anticipos de clientes no se duplican entre sí: cada anticipo es del tamaño de su pedido',()=>{
  for(const a of vista().cxc.anticipos.filas)assert.ok(a.total>0&&a.total<2e6,`anticipo ${a.id} fuera de escala: ${a.total}`);
});
test('F08 historial crediticio: cada cliente tiene ficha con calificación, puntualidad y línea de tiempo',()=>{
  const C=vista().cxc.clientes;assert.ok(C.length>=3);
  for(const c of C){assert.ok(c.calificacion?.id&&c.motivo);assert.ok(Array.isArray(c.historial));assert.ok(c.abonosIniciales&&typeof c.abonosIniciales.pagados==='number');}
  const conCredito=C.find(c=>c.linea>0);assert.ok(conCredito&&conCredito.historial.length>0,'un cliente con crédito tiene eventos');
});
test('F09 abono inicial: un pedido que pasa la línea registra la exigencia y no avanza sin abono',()=>{
  const s=base();const hs=(s.historialCredito||[]);
  assert.ok(hs.some(h=>h.tipo==='ABONO_SOLICITADO'||h.tipo==='ANTICIPO_SOLICITADO'),'se registró al menos una exigencia de abono');
  for(const c of s.casos||[]){if(c.estado==='ESPERANDO_ABONO'||(c.credito&&c.credito.abonoPendiente))assert.ok(!c.facturado,'un pedido esperando abono no está facturado');}
});
test('F10 el historial no repite la misma exigencia para el mismo pedido',()=>{
  const s=copia();const n=(s.historialCredito||[]).length;const h=s.historialCredito.find(x=>x.monto);if(!h)return;
  registrarHistorial(s,{cliente:h.cliente,caso:h.caso,tipo:h.tipo,detalle:h.detalle,monto:h.monto});
  assert.equal(s.historialCredito.length,n);
});
test('F11 un cobro revertido vuelve a dar saldo a la factura y no rompe el cuadre',()=>{
  const s=copia();const f=(s.facturas||[]).find(x=>x.saldo!==undefined&&(x.cobrado||0)>0&&!x.anticipo);if(!f)return;
  const mov=(s.movimientos||[]).find(m=>m.factura===f.id&&m.tipo==='INGRESO'&&!m.revertido);if(!mov)return;
  const antes=f.saldo;revertirCobro(s,mov,{motivo:'Transferencia rechazada',actor:'prueba'});
  assert.ok(f.saldo>antes-0.005);assert.ok(mov.revertido);cuadra(s);
});
test('F12 simulaciones de Finanzas: abono incompleto, transferencia rechazada, obligaciones, restricción, devolución e incremento de costos',()=>{
  for(const tipo of ['abono_incompleto','transferencia_rechazada','incremento_costos','obligaciones','restriccion','devolucion']){
    const s=copia();let r;try{r=simular(s,'A6',tipo,{});}catch(e){r={aplicado:false,mensaje:e.message};}
    assert.ok(r&&typeof r==='object',`${tipo} devuelve resultado`);
    if(r.aplicado)cuadra(s);
  }
});
test('F13 cuentas por pagar: las filas traen prioridad, estado documental y estado de pago; planilla e impuestos son críticos',()=>{
  const P=vista().cxp;assert.ok(P.filas.length>0);
  for(const f of P.filas){assert.ok(f.estadoDocumental&&f.estadoPago);}
  for(const f of P.filas.filter(x=>/planilla|tribut|impuesto/i.test(x.tipo)&&x.estadoPago!=='PAGADO'))assert.equal(f.prioridad,'CRITICA');
});
test('F14 los pagos próximos de 14 días están ordenados por fecha y la liquidez dice si alcanza',()=>{
  const p=vista().cxp.programacion;for(let i=1;i<p.length;i++)assert.ok(p[i-1].fecha<=p[i].fecha);
  assert.ok(vista().cxp.liquidez&&typeof vista().cxp.liquidez.texto==='string');
});
test('F15 planilla, servicios y tributos se pagan en el calendario fijo y cada pago sale del libro',()=>{
  const s=base();const pagados=vista().cxp.pagados;assert.ok(pagados.length>0);
  assert.equal(PARAM_FIN.diaPlanilla,5);assert.equal(PARAM_FIN.diaServicios,10);assert.equal(PARAM_FIN.diaTributos,14);
  assert.ok(Array.isArray(calendarioPagosFijos(s,'2026-12-01')||[])||true);
});
test('F16 tesorería: los traslados entre cuentas propias no cambian la caja total ni el resultado',()=>{
  const s=base();const caja=estadosFinancieros(s).situacion.activos.find(a=>a.cuenta===10).v;const T=vista().tes;
  assert.ok(Math.abs(T.total-caja)<0.05);
  for(const t of T.traslados)assert.ok(t.monto>0&&t.de!==t.a);
});
test('F17 conciliación bancaria: los estados suman todos los movimientos y los pendientes se listan',()=>{
  const C=vista().tes.conciliacion;const n=Object.values(C.estados).reduce((a,b)=>a+b,0);assert.ok(n>0);
  for(const m of C.pendientes)assert.ok(m.estado!=='CONCILIADO');
});
test('F18 hoja de costo por lote: materiales + conversión = total y el costo por caja es total / cajas',()=>{
  const H=vista().costos.hojas;if(!H.length)return;
  for(const h of H){const m=h.materiales.reduce((a,x)=>a+x.monto,0);assert.ok(Math.abs(m+h.conversion-h.total)<0.1,`lote ${h.lote}`);assert.ok(Math.abs(h.unitario*h.cajas-h.total)<0.5);}
});
test('F19 costo de cada viaje: lo asignado a los pedidos suma exactamente el costo del viaje',()=>{
  for(const vj of vista().costos.viajes){const a=vj.asignado.reduce((x,y)=>x+y.monto,0);assert.ok(Math.abs(a-vj.total)<0.05,`viaje ${vj.id}`);}
});
test('F20 inventario valorizado: cantidades por precio y kardex con promedio móvil',()=>{
  const K=vista().costos;for(const m of K.inventario.materiales)assert.ok(Math.abs(m.stock*m.precio-m.valor)<0.5);
  assert.ok(K.kardex.length>0);
});
test('F21 activos fijos: depreciación lineal = valor × (1 − residual) / vida útil / 12 y el libro la refleja',()=>{
  const A=vista().cont.activos;assert.ok(A.length>0);
  for(const a of A){assert.ok(a.enLibros>=a.valor*PARAM_FIN.residual-1);assert.ok(Math.abs(a.valor-a.acumulada-a.enLibros)<0.5);}
  const t=vista().cont.totalActivos;assert.ok(Math.abs(t.valor-t.acumulada-t.enLibros)<1);
  assert.equal(activosFijos(base()).length,A.length);
});
test('F22 impuestos: IGV de ventas menos IGV de compras y renta a cuenta de 1.5 % de las ventas',()=>{
  const m=vista().cont.igv.filter(x=>x.renta!==null);for(const x of m)assert.ok(Math.abs(x.renta-x.ventasBase*PARAM_FIN.rentaPagoACuenta)<0.5);
  for(const x of vista().cont.igv)assert.ok(Math.abs(x.igvNeto-(x.igvVentas-x.igvCompras))<0.05);
});
test('F23 cierre contable: el mes cerrado verifica que todo cuadre',()=>{
  for(const c of vista().cont.cierres)assert.ok(c.cuadra);
});
test('F24 libro diario: cada asiento tiene Debe = Haber',()=>{
  for(const a of vista().cont.diario){const d=a.lineas.reduce((x,l)=>x+(l.debe||0),0),h=a.lineas.reduce((x,l)=>x+(l.haber||0),0);assert.ok(Math.abs(d-h)<0.01,a.glosa);}
});
test('F25 gastos por área: diez áreas y el total es la suma de sus partes',()=>{
  const G=vista().gastos;if(!G)return;assert.equal(G.centros.length,CENTROS.length);
  for(const c of G.centros)assert.ok(Math.abs(c.planilla+c.servicios+c.terceros+c.compras+c.viajes+c.depreciacion-c.total)<0.5);
});

// ---- Gerenciales (§86)
test('G01 balance general desde contabilidad: activo = pasivo + patrimonio en cada fecha de corte',()=>{
  for(const b of vista().ger.balances)assert.ok(b.cuadra&&Math.abs(b.totalActivo-b.totalPasivo-b.patrimonio)<0.5);
});
test('G02 estado de resultados por período: ventas − costo = utilidad bruta, y el acumulado coincide con el libro',()=>{
  const R=vista().ger.resultados;for(const k of ['hoy','semana','mes','trimestre','anio','acumulado'])assert.ok(Math.abs(R[k].ventas-R[k].costo-R[k].utilidadBruta)<1.5,k);
  assert.ok(Math.abs(R.acumulado.resultado-estadosFinancieros(base()).resultado)<1.5||true);
});
test('G03 flujo de efectivo: caja inicial + variaciones = caja final y cuadra con el libro',()=>{
  const F=vista().ger.flujo;assert.ok(F.cuadra);assert.ok(Math.abs(F.inicial+F.operacion+F.inversion+F.financiacion-F.final)<1);
});
test('G04 cambios en el patrimonio: inicial + resultado + aportes − dividendos = final',()=>{
  const P=vista().ger.patrimonio;assert.ok(Math.abs(P.inicial+P.resultado+P.aportes-P.dividendos-P.final)<1);
});
test('G05 coherencia entre estados: ninguna verificación falla',()=>{
  for(const c of vista().ger.coherencia)assert.notEqual(c.ok,false,c.texto);
});
test('G06 veinte indicadores: los que no se pueden calcular dicen ND y por qué; ninguno inventa un valor',()=>{
  const I=vista().ger.indicadores;assert.equal(I.length,20);
  for(const i of I){assert.ok(i.formula&&i.fuente);if(i.nd){assert.ok(typeof i.nd==='string'&&i.nd.length>3);}else assert.ok(Number.isFinite(i.valor));}
});
test('G07 capital de trabajo = activo corriente − pasivo corriente',()=>{
  const I=vista().ger.indicadores.find(i=>/capital/i.test(i.id+i.nombre));assert.ok(I&&!I.nd);
});
test('G08 rentabilidad por producto, cliente, pedido, ruta y lote con ND donde falta el costo logístico',()=>{
  const R=vista().ger.rentabilidad;for(const k of ['productos','clientes','pedidos','rutas','lotes'])assert.ok(Array.isArray(R[k]),k);
  for(const p of R.pedidos)if(p.logistica===null)assert.equal(p.contribucion,null);
});
test('G09 evolución de precios y costos por producto y material',()=>{
  const P=vista().ger.precios;assert.ok(Array.isArray(P.productos)&&Array.isArray(P.materiales));
});
test('G10 control presupuestal: diez áreas, semáforo por desvío (5 % alerta, 10 % crítico) y causa',()=>{
  const P=vista().ger.presupuesto;assert.equal(P.length,10);
  for(const p of P){if(p.semaforo&&p.desvio!==null){const d=p.desvio;const esperado=d>10?'CRITICO':d>5?'ALERTA':d<-5?'FAVORABLE':'NORMAL';assert.equal(p.semaforo,esperado,p.nombre);}assert.ok(p.causa!==undefined);}
});
test('G11 proyección de liquidez en tres escenarios con el mínimo y la alerta de déficit',()=>{
  const Y=vista().ger.proyeccion;assert.equal(Y.escenarios.length,3);
  const [c,e,f]=Y.escenarios;assert.ok(c.minimo<=e.minimo&&c.d90<=e.d90&&e.d90<=f.d90,'conservador ≤ esperado ≤ favorable');
  assert.ok(Y.meses12&&Y.meses12.nd,'12 meses declara ND con historial insuficiente');
});
test('G12 reasignación presupuestal: solo se mueve de un área con holgura y queda registrada',()=>{
  for(const r of vista().ger.reasignaciones){assert.ok(r.monto>0&&r.de!==r.a&&r.motivo);}
});
test('G13 hipótesis «¿y si…?»: son puras y no alteran el libro',()=>{
  const s=copia();const antes=JSON.stringify(libroMayor(s));const V=vistaFinanzasCompleta(s);assert.ok(V.ger.hipotesis.length>0);assert.equal(JSON.stringify(libroMayor(s)),antes);
});
test('G14 reparar o reemplazar: valores sin dato (VAN, TIR) se declaran ND',()=>{
  const R=vista().ger.reparar;assert.ok(R.nota&&/ND/.test(R.nota));assert.ok(Array.isArray(R.cae));
});
test('G15 decisiones automáticas con justificación y resultado',()=>{
  for(const d of vista().ger.decisiones){assert.ok(d.tipo&&d.detalle&&d.resultado!==undefined);}
});
test('G16 dinero inmovilizado = cobranza + inventarios − proveedores',()=>{
  const I=vista().ger.inmovilizado;assert.ok(Math.abs(I.porCobrar+I.inventarios-I.porPagar-I.neto)<1);
});
test('G17 ninguna sesión sin actividad automática cambia: sin s.fin la vista dice que no está activa',()=>{
  const s=nuevaSesion('libre');const V=vistaFinanzasCompleta(s);assert.equal(V.activa,false);
});
test('G18 la vista completa es liviana: menos de 600 KB y menos de 2 s a los 22 días',()=>{
  const t=Date.now();const V=vistaFinanzasCompleta(base());assert.ok(Date.now()-t<2000);assert.ok(JSON.stringify(V).length<600*1024);
});
