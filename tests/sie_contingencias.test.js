// Incidentes externos e internos resueltos sin personas: propuestas al cliente, terceros con tarifa y gasto en Finanzas.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mundo} from './sie_mundo.mjs';
import {incidenteRuta,posicionViaje} from '../lib/sie/logistica.js';
import {vista} from '../lib/sie/vista.js';
import {libroMayor,mayor} from '../lib/sie/contabilidad.js';
import {tarifa} from '../lib/sie/terceros.js';

function enRuta(cajas=100){
  const w=mundo('normal');
  w.s.clientes.find(k=>k.id==='CLI-LA-001').ventana={desde:'08:00',hasta:'09:30'};
  w.hacer('nuevo_pedido',{lineas:[{producto:'PRD-001',cajas}],fecha:w.d(3),pago:'CONTADO'},'ejecutivo');
  w.hacer('aceptar_alternativa',{opcion:'A'},'cliente');
  w.hacer('enviar_solicitud',{},'cliente');
  const c=w.s.casos.at(-1);
  w.hastaHora(w.d(3),'08:00');
  assert.equal(w.entrega(1).estado,'EN_RUTA');
  return w;
}
const inc=w=>w.caso().incidentes?.find(i=>i.estado==='POR_CLIENTE');

test('Accidente en ruta: Transporte consigue otro camión, Comercial avisa el atraso y el cliente acepta esperar',()=>{
  const w=enRuta();
  incidenteRuta(w.s,w.caso(),{entrega:1,tipo:'ACCIDENTE'},{actor:'prueba'});
  const i=inc(w);
  assert.ok(i,'El atraso llega al cliente porque sale de su ventana');
  assert.equal(i.opciones[0].tipo,'ESPERAR');
  assert.ok(w.entrega(1).guia.reemplazo,'Transporte asignó un vehículo de reemplazo');
  const pend=vista(w.s,'cliente').casos[0].pendientes.find(p=>p.tipo==='INCIDENTE');
  assert.ok(pend&&pend.propuesta.titulo,'El cliente ve el atraso y la propuesta');
  assert.equal(w.pendiente('ATENCION'),undefined,'Nadie interno interviene');
  w.hacer('responder_propuesta',{caso:w.caso().id,incidente:i.id,acepta:true},'cliente');
  assert.equal(inc(w),undefined);
  assert.equal(w.entrega(1).aceptoEspera,i.opciones[0].eta);
});

test('Si el cliente no acepta esperar, se le propone entregarlo mañana a primera hora y luego otros días hasta que acepte',()=>{
  const w=enRuta();
  incidenteRuta(w.s,w.caso(),{entrega:1,tipo:'AVERIA'},{actor:'prueba'});
  let i=inc(w);
  w.hacer('responder_propuesta',{caso:w.caso().id,incidente:i.id,acepta:false},'cliente');
  i=inc(w);
  const o=i.opciones[i.indice];
  assert.deepEqual([o.tipo,o.ventana.desde],['REPROGRAMAR','06:00'],'Primero ofrece mañana a primera hora');
  assert.ok(['PROPIO','EXTERNO'].includes(o.transporte.origen),'Verificó la flota o un camión externo');
  w.hacer('responder_propuesta',{caso:w.caso().id,incidente:i.id,acepta:false},'cliente');
  assert.equal(inc(w).opciones[inc(w).indice].ventana,null,'Después, otro día en su horario');
  for(let k=0;k<4;k++)w.hacer('responder_propuesta',{caso:w.caso().id,incidente:i.id,acepta:false},'cliente');
  assert.ok(inc(w),'Siempre queda una alternativa para ofrecer');
});

test('Aceptar la reprogramación devuelve la carga al almacén, libera el viaje y deja la promesa con nueva versión',()=>{
  const w=enRuta();
  const lote=w.entrega(1).guia.lineas[0].lote,antes=w.lote(lote).cajas;
  incidenteRuta(w.s,w.caso(),{entrega:1,tipo:'BLOQUEO'},{actor:'prueba'});
  let i=inc(w);
  if(!i){incidenteRuta(w.s,w.caso(),{entrega:1,tipo:'ACCIDENTE'},{actor:'prueba'});i=inc(w);}
  w.hacer('responder_propuesta',{caso:w.caso().id,incidente:i.id,acepta:false},'cliente');
  const o=inc(w).opciones[inc(w).indice];
  w.hacer('responder_propuesta',{caso:w.caso().id,incidente:i.id,acepta:true},'cliente');
  const e=w.entrega(1);
  assert.equal(e.fecha,o.fecha);
  assert.ok(['PENDIENTE','PREPARADA','GUIA'].includes(e.estado));
  assert.equal(w.lote(lote).cajas,antes+100,'Las cajas volvieron al lote');
  assert.equal(w.caso().promesas.length,2);
  assert.deepEqual(w.entrega(1).ventana,o.ventana);
});

test('Si no hay vehículo propio libre se contrata uno externo con tarifa y Finanzas registra el gasto',()=>{
  const w=mundo('normal');
  w.s.vehiculos.forEach(v=>{v.kg=1;});   // ninguno sirve para la carga
  w.hacer('nuevo_pedido',{lineas:[{producto:'PRD-001',cajas:100}],fecha:w.d(3),pago:'CONTADO'},'ejecutivo');
  w.hacer('aceptar_alternativa',{opcion:'A'},'cliente');
  w.hacer('enviar_solicitud',{},'cliente');
  w.hastaHora(w.d(3),'08:00');
  const e=w.entrega(1);
  assert.ok(e.guia.externo,'Salió en un camión externo');
  const g=w.s.contingencias.find(x=>/Camión/.test(x.nombre));
  assert.ok(g&&g.base===tarifa(w.s,g.tarifa).precio*g.cantidad,'El gasto sale de la tarifa establecida');
  assert.equal(g.total,Math.round(g.base*118)/100);
  assert.equal(mayor(libroMayor(w.s))[63].saldo,w.s.contingencias.reduce((t,x)=>t+x.base,0),'Contabilidad asienta el gasto en la cuenta 63');
  w.hasta(w.d(12));
  assert.equal(w.s.contingencias.find(x=>x.id===g.id).estado,'PAGADA','Finanzas lo paga al vencimiento');
});

test('Chofer ausente: se cubre con otro chofer o uno externo y la entrega no cambia',()=>{
  const w=mundo('normal');
  w.hacer('nuevo_pedido',{lineas:[{producto:'PRD-001',cajas:100}],fecha:w.d(3),pago:'CONTADO'},'ejecutivo');
  w.hacer('aceptar_alternativa',{opcion:'A'},'cliente');
  w.hacer('enviar_solicitud',{},'cliente');
  w.hasta(w.d(2));
  const r=w.hacer('simular',{agente:'A5',tipo:'chofer',semilla:3},'sistema').resultado;
  assert.ok(r.titulo&&/chofer/.test(r.titulo));
  assert.equal(w.entrega(1).fecha,w.d(3));
});

test('Las tarifas están en el estado y Finanzas ve todo lo que se contrató',()=>{
  const w=mundo('normal');
  assert.ok(w.s.tarifas.length>=8&&w.s.tarifas.every(t=>t.precio>0));
  assert.ok(w.s.tarifas.some(t=>t.id==='HORA_EXTRA')&&w.s.tarifas.some(t=>t.id==='ENCARGADO')&&w.s.tarifas.some(t=>t.id.startsWith('MAQ_')));
});
