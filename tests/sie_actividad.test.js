// Actividad automática (Orquestación): demanda, respuestas de clientes, cobros, reproducibilidad, persistencia y reloj.
import test from 'node:test';
import assert from 'node:assert/strict';
import {nuevaSesion,avanzarReloj} from '../lib/sie/orquestador.js';
import '../lib/sie/motor.js';
import {resumenActividad,pausarActividad,probabilidades} from '../lib/sie/actividad.js';
import {estadosFinancieros} from '../lib/sie/contabilidad.js';

const sesion=(semilla=777)=>nuevaSesion('libre',{auto:true,semilla});
// Una sola corrida de 30 días (semilla 777) se comparte entre las pruebas de solo lectura: evita repetir 10 minutos de simulación.
let _base;
const base=()=>{if(!_base){const s=sesion(777),lecturas=[];for(let d=0;d<30;d++){avanzarReloj(s,1440);if(d%10===9)lecturas.push({cxc:s.cxc.length,casos:s.casos.length,lotes:s.lotes.length});}_base={s,lecturas};}return _base;};
const huella=s=>JSON.stringify({c:s.actividad.cont,d:Object.keys(s.actividad.decisiones),casos:s.casos.map(c=>[c.id,c.cliente,c.estado,c.lineasSolicitadas.map(l=>l.producto+':'+l.cajas).join(','),c.fechaSolicitada,!!c.pedido]),cxc:s.cxc.map(f=>[f.id,f.saldo]),mov:s.movimientos.map(m=>[m.ref,m.importe]),hoy:s.hoy,min:s.min});

test('A01 la empresa genera sola solicitudes, respuestas, pedidos y cobros sin intervención',()=>{
  const {s}=base();
  const r=resumenActividad(s);
  assert.ok(r.contadores.solicitudes>=15,`solicitudes ${r.contadores.solicitudes}`);
  assert.ok(r.contadores.aceptadas>0&&r.contadores.pedidos>0&&r.contadores.cobros>0,JSON.stringify(r.contadores));
  assert.equal(r.fallosInesperados,0,JSON.stringify(s.actividad.fallos.filter(f=>!f.esperado)));
  assert.ok(s.casos.every(c=>!c.origenSim||s.clientes.some(x=>x.id===c.cliente)));
});

test('A02 la misma semilla repite exactamente los acontecimientos; otra semilla da otros',()=>{
  const a=sesion(11),b=sesion(11),c=sesion(12);
  for(const s of [a,b,c])avanzarReloj(s,5*1440);
  assert.equal(huella(a),huella(b));
  assert.notEqual(huella(a),huella(c));
});

test('A03 recargar (guardar y leer la sesión) no vuelve a sortear acontecimientos futuros',()=>{
  const continuo=sesion(21);avanzarReloj(continuo,6*1440);
  const partido=sesion(21);avanzarReloj(partido,3*1440);
  const recargado=JSON.parse(JSON.stringify(partido));            // lo que ocurre al guardar y volver a abrir
  avanzarReloj(recargado,3*1440);
  assert.equal(huella(recargado),huella(continuo));
});

test('A04 acelerar procesa todos los acontecimientos intermedios, en orden y sin saltar ninguno',()=>{
  const salto=sesion(31);avanzarReloj(salto,4*1440);
  const fino=sesion(31);for(let i=0;i<4*24;i++)avanzarReloj(fino,60);
  assert.equal(huella(fino),huella(salto));
  const abs=salto.eventos.map(e=>e.fecha);
  assert.deepEqual(abs,[...abs].sort(),'la bitácora queda en orden cronológico');
});

test('A05 pausar detiene la generación; reanudar continúa sin repetir lo ya sorteado',()=>{
  const s=sesion(41);avanzarReloj(s,2*1440);
  const antes=s.actividad.cont.solicitudes;
  pausarActividad(s,false);avanzarReloj(s,3*1440);
  assert.equal(s.actividad.cont.solicitudes,antes,'en pausa no entran solicitudes nuevas');
  pausarActividad(s,true);avanzarReloj(s,3*1440);
  assert.ok(s.actividad.cont.solicitudes>antes,'al reanudar vuelve la demanda');
  assert.equal(new Set(Object.keys(s.actividad.decisiones)).size,Object.keys(s.actividad.decisiones).length);
});

test('A06 la demanda es entera, no cae en domingo y se mueve en el rango de referencia',()=>{
  const {s}=base();
  const sim=s.casos.filter(c=>c.origenSim);
  assert.ok(sim.length>=60,`solicitudes en 30 días: ${sim.length}`);
  for(const c of sim){
    assert.ok(c.lineasSolicitadas.every(l=>Number.isInteger(l.cajas)&&l.cajas>0),'cantidades enteras de cajas');
    assert.notEqual(new Date(c.creado+'T12:00:00Z').getUTCDay(),0,`${c.id} se creó un domingo`);
  }
  const porDia={};for(const c of sim)porDia[c.creado]=(porDia[c.creado]||0)+1;
  const media=sim.length/Object.keys(porDia).length;
  assert.ok(media>=2&&media<=9,`media por día con demanda ${media.toFixed(1)}`);
  assert.ok(Object.values(porDia).some(n=>n<=2)&&Object.values(porDia).some(n=>n>=5),'hay días con más y con menos solicitudes');
});

test('A07 una sola decisión por versión de cotización: acepta, modifica o rechaza (con la referencia 80/15/5 ajustada)',()=>{
  const {s}=base();
  const D=Object.values(s.actividad.decisiones);
  assert.ok(D.length>=30);
  const claves=D.map(d=>d.version);assert.equal(new Set(claves).size,claves.length,'ninguna versión se sortea dos veces');
  for(const d of D.filter(x=>x.probabilidades)){
    const t=Object.values(d.probabilidades).reduce((a,b)=>a+b,0);assert.ok(Math.abs(t-100)<0.6,'las probabilidades suman 100 %');
  }
  const cuenta=k=>D.filter(d=>d.decision===k).length;
  assert.ok(cuenta('ACEPTA')>cuenta('MODIFICA')&&cuenta('MODIFICA')>=cuenta('RECHAZA')-3,JSON.stringify({a:cuenta('ACEPTA'),m:cuenta('MODIFICA'),r:cuenta('RECHAZA')}));
  assert.ok(cuenta('ACEPTA')/D.length>0.55,'la aceptación domina, como en la referencia');
});

test('A08 un rechazo anula el caso sin crear pedido ni dejar reservas firmes; una modificación genera nueva versión',()=>{
  const {s}=base();
  const rech=Object.values(s.actividad.decisiones).filter(d=>d.decision==='RECHAZA'&&d.resuelto);
  assert.ok(rech.length>=1,'hay al menos un rechazo en 30 días');
  for(const d of rech){
    const c=s.casos.find(x=>x.id===d.caso);
    assert.equal(c.estado,'ANULADO');assert.ok(!c.pedido,'un rechazo no crea pedido');
    assert.ok(!s.reservas.some(r=>r.caso===c.id&&r.estado==='ACTIVA'),'sin reservas activas');
  }
  const mod=Object.values(s.actividad.decisiones).filter(d=>d.decision==='MODIFICA'&&d.resuelto);
  assert.ok(mod.length>=1);
  for(const d of mod){const c=s.casos.find(x=>x.id===d.caso);assert.ok(c.cotizacion.version>=2,`${c.id} debía tener versión 2 o más`);}
});

test('A09 los documentos derivados nacen de operaciones reales: cada cobro tiene su factura, cada factura su entrega',()=>{
  const {s}=base();
  const ingresos=s.movimientos.filter(m=>m.tipo==='INGRESO'&&String(m.ref).startsWith('SIM-'));
  assert.ok(ingresos.length>=3);
  for(const m of ingresos){const f=s.cxc.find(x=>x.id===m.doc);assert.ok(f,`${m.ref} sin factura`);assert.ok(f.cobrado>0);}
  const refs=s.movimientos.map(m=>m.ref);assert.equal(new Set(refs).size,refs.length,'sin referencias duplicadas');
  for(const f of s.cxc.filter(x=>x.caso&&!x.anticipo)){
    const c=s.casos.find(x=>x.id===f.caso);assert.ok(c?.pedido,'una factura de venta exige pedido');
    assert.ok(c.entregas.some(e=>e.factura===f.id),`${f.id} debe sustentarse en una entrega`);
  }
  assert.ok(s.lotes.length>7,'la producción creció por la demanda comprometida');
});

test('A10 sin incidencias extraordinarias aleatorias: nada de Simular, averías ni bloqueos por el motor',()=>{
  const {s}=base();
  assert.ok(!s.sim,'el simulador de incidencias no se usó');
  assert.ok(!s.eventos.some(e=>/Simulación|SIM-0/.test(e.titulo||'')));
  // Las horas extra, la maquila y el auxiliar de reparto son decisiones normales (Planeamiento o Transporte) para cubrir demanda comprometida: todas citan su OP o su viaje.
  assert.ok((s.contingencias||[]).every(g=>/OP-|Fabricación externa|viaje VJ-/i.test(g.motivo)),'toda contingencia nace de una orden, de un viaje o de demanda real');
  assert.ok(!(s.lotes||[]).some(l=>l.estado==='BLOQUEADO'&&/extraordinari/i.test(JSON.stringify(l.historial||[]))),'ningún bloqueo extraordinario');
});

test('A11 consistencia económica tras 14 días de actividad: libro, balance y caja cuadran',()=>{
  const {s}=base();
  const E=estadosFinancieros(s);
  assert.ok(E.cuadra.libro&&E.cuadra.balance&&E.cuadra.caja,JSON.stringify(E.cuadra));
  assert.ok(E.resultados.ventas>0);
});

test('A12 las tareas periódicas dejan huella: foto diaria, revisión semanal y cierre mensual',()=>{
  const {s}=base();        // 15-dic → 14-ene: cruza fin de año y cierre de mes
  const A=s.actividad;
  assert.ok(A.diario.length>=29,`fotos diarias ${A.diario.length}`);
  assert.ok(A.semanal.length>=2,'revisión semanal');
  assert.ok(A.mensual.some(m=>m.mes==='2026-12'&&m.cuadra),'cierre mensual de diciembre cuadrado');
  assert.ok(A.anual.some(a=>a.anio===2026),'consolidación anual');
});

test('A13 las probabilidades se ajustan por plazo y condiciones, pero siguen sumando 100 %',()=>{
  const s=sesion(121);avanzarReloj(s,6*1440);
  const c=s.casos.find(x=>x.origenSim&&x.cotizacion&&x.opciones?.some(o=>o.aprobada));
  const base=probabilidades(s,c);assert.ok(base);
  const o=c.opciones.find(x=>x.aprobada);o.entregas[o.entregas.length-1].fecha='2027-03-01';
  const lento=probabilidades(s,c);
  assert.ok(lento.porcentajes.ACEPTA<base.porcentajes.ACEPTA,'una entrega muy tardía baja la aceptación');
  assert.ok(Math.abs(Object.values(lento.porcentajes).reduce((a,b)=>a+b,0)-100)<0.6);
});

test('A14 la sesión con actividad se serializa íntegra (persistencia) y la cola de eventos sigue ahí',()=>{
  const s=sesion(131);avanzarReloj(s,2*1440);
  const r=JSON.parse(JSON.stringify(s));
  assert.deepEqual(resumenActividad(r).proximos,resumenActividad(s).proximos);
  assert.ok(resumenActividad(s).pendientes>0,'hay acontecimientos futuros programados');
});

test('A15 simulación continua de 30 días: sin fallos inesperados y con crecimiento progresivo',()=>{
  const {s,lecturas}=base();
  const r=resumenActividad(s);
  assert.equal(r.fallosInesperados,0,JSON.stringify(s.actividad.fallos.filter(f=>!f.esperado).slice(0,3)));
  assert.ok(lecturas[0].casos<lecturas[1].casos&&lecturas[1].casos<lecturas[2].casos,'el historial crece progresivamente');
  assert.ok(lecturas[0].cxc<lecturas[2].cxc);
  const E=estadosFinancieros(s);assert.ok(E.cuadra.libro&&E.cuadra.balance&&E.cuadra.caja);
});

if(process.env.SIE_LARGO)test('A16 simulación acelerada de 90 días (SIE_LARGO=1)',{timeout:3600000},()=>{
  const s=sesion(151);avanzarReloj(s,90*1440);
  const r=resumenActividad(s);
  assert.equal(r.fallosInesperados,0,JSON.stringify(s.actividad.fallos.filter(f=>!f.esperado).slice(0,3)));
  assert.ok(r.contadores.solicitudes>=150);
  const E=estadosFinancieros(s);assert.ok(E.cuadra.libro&&E.cuadra.balance&&E.cuadra.caja);
  console.log('90 días:',JSON.stringify(r.contadores),'documentos',s.casos.length,s.cxc.length,s.lotes.length,s.compras.length);
});
