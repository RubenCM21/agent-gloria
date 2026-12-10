// El orquestador, los 6 controles, las vistas por rol y el tiempo real.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mundo,PEDIDO_300} from './sie_mundo.mjs';
import {CONTROLES,AGENTES,ATENCIONES,esControl,controlDe} from '../lib/sie/base.js';
import {vista} from '../lib/sie/vista.js';
import {etapas,tareas,tick,automatizar,ponerReloj} from '../lib/sie/orquestador.js';
import {posicionViaje} from '../lib/sie/logistica.js';

const confirmado=(cajas=100,opts={})=>{
  const w=mundo(opts.escenario||'normal');
  w.hacer('nuevo_pedido',{lineas:[{producto:'PRD-001',cajas}],fecha:w.d(opts.dias||3),pago:opts.pago||'CONTADO'},'ejecutivo');
  w.hacer('aceptar_alternativa',{opcion:'A'},'cliente');
  assert.equal(w.hacer('enviar_solicitud',{},'cliente').resultado.codigo,'ACEPTADA');
  return w;
};

test('Hay seis agentes, dos módulos especializados, el orquestador y cinco controles (Calidad ya no pide aprobación humana)',()=>{
  assert.deepEqual(AGENTES.map(a=>a.id),['A0','A1','A2','A3','PM','QM','A4','A5','A6']);
  assert.equal(AGENTES.find(a=>a.id==='A0').nombre.includes('Orquestador'),true);
  assert.deepEqual(CONTROLES.map(c=>c.id),['C1','C2','C4','C5','C6']);
  for(const a of AGENTES.filter(x=>x.id!=='A0')){
    assert.ok(a.reglas?.length&&a.entradas?.length,`${a.id} declara reglas y entradas`);
    assert.ok(a.nunca?.length,`${a.id} declara lo que nunca hace`);
  }
  // Las atenciones personales no son controles.
  for(const t of ATENCIONES)assert.equal(esControl(t.id||t),false);
  assert.equal(controlDe('PAGO').id,'C4');
  assert.equal(controlDe('ABONO').id,'C4');
});

test('Todo lo que el sistema pide a una persona es un control o una atención declarada',()=>{
  const w=mundo();
  w.hacer('nuevo_pedido',PEDIDO_300(w),'cliente');
  w.decidir('DESCUENTO','APROBAR');
  w.hacer('aceptar_alternativa',{opcion:'A'},'cliente');
  w.hacer('enviar_solicitud',{},'cliente');
  w.hasta(w.d(5));
  const conocidos=new Set([...CONTROLES.flatMap(c=>c.tipos),...ATENCIONES.map(a=>a.id||a)]);
  for(const a of w.s.aprobaciones)assert.ok(conocidos.has(a.tipo),`${a.tipo} debe ser un control o una atención`);
});

test('El orquestador entrega trabajo entre agentes: cada traspaso queda con origen, destino y regla',()=>{
  const w=confirmado(100);
  w.hasta(w.d(4));
  const traspasos=w.s.eventos.filter(e=>e.para);
  assert.ok(traspasos.length>=8);
  const rutas=new Set(traspasos.map(e=>`${e.agente}>${e.para}`));
  for(const r of ['A1>A2','A4>A5','A5>A6'])assert.ok([...rutas].some(x=>x===r||x.startsWith(r.slice(0,2))),`Falta el traspaso ${r}`);
  assert.ok(traspasos.every(e=>e.ts&&e.regla),'Todo traspaso tiene hora y regla');
  const o=vista(w.s,'ejecutivo').orquestador;
  assert.ok(o.mensajes.length&&o.reglas.length&&o.total>=traspasos.length);
});

test('El orquestador no inventa pasos: cada etapa del pedido tiene su dueño y, si espera, dice a quién',()=>{
  const w=confirmado(100,{pago:'ANTICIPO'});
  w.hastaHora(w.d(3),'08:00');
  const lista=etapas(w.s,w.caso());
  assert.deepEqual(lista.map(e=>e.agente),['A1','A1','A2','A6','A0','A4','A5','A5','A6','A6','A6']);
  const espera=lista.find(e=>e.espera);
  assert.equal(espera.agente,'A4');
  assert.ok(espera.espera.quien&&espera.espera.que);
});

test('Cada consulta es un pulso del reloj: si el camión llega mientras corre, el servidor registra la entrega y no repite',()=>{
  const w=confirmado(100);
  w.hastaHora(w.d(3),'08:00');
  assert.equal(w.entrega(1).estado,'EN_RUTA');
  const T=1e12,antes=w.s.eventos.length;
  assert.equal(tick(w.s,T),false,'El reloj está en pausa: no avanza nada');
  ponerReloj(w.s,{corriendo:true,vel:60},T);w.s.reloj.guardado=T;
  assert.equal(tick(w.s,T+5000),false,'Cinco minutos simulados: el camión sigue en camino');
  assert.equal(w.s.eventos.length,antes);
  assert.equal(w.entrega(1).estado,'EN_RUTA');
  ponerReloj(w.s,{vel:1800},T+5000);
  assert.equal(tick(w.s,T+25000),true,'Diez horas simuladas: llegó y se registró');
  assert.equal(w.entrega(1).estado,'ENTREGADA');
  ponerReloj(w.s,{vel:1},T+25000);
  assert.equal(tick(w.s,T+26000),false,'La entrega no se registra dos veces');
  assert.equal(w.s.cxc.filter(f=>f.entrega===1).length,1,'Con la prueba de entrega sale una sola factura');
});

test('La posición del camión avanza con el tiempo, nunca retrocede y termina en el destino',()=>{
  const w=confirmado(100);
  w.hastaHora(w.d(3),'08:00');
  const e=w.entrega(1),tr=e.viaje.tramos[0],dur=tr.minutos*60000/e.viaje.escala;
  let previo=-1;
  for(const f of [0,.1,.3,.5,.8,1,1.5]){
    const p=posicionViaje(e,tr.desde+dur*f);
    assert.ok(p.progreso>=previo);previo=p.progreso;
  }
  assert.equal(posicionViaje(e,tr.desde+dur*2).progreso,100);
  assert.equal(posicionViaje(e,tr.desde+dur*2).llegado,true);
});

test('Vista del cliente: ve su pedido y el seguimiento, nunca márgenes, costos, stock ni controles internos',()=>{
  const w=confirmado(100);
  w.hastaHora(w.d(3),'08:00');
  const v=vista(w.s,'cliente',{ahora:Date.now()});
  assert.equal(v.soloCliente,true);
  const texto=JSON.stringify(v);
  for(const prohibido of ['margen','costo','"stock"','aprobaciones','orquestador','maquinas','lotes','exposicion','LT-UHT','OP-UHT'])assert.ok(!texto.includes(prohibido),`El cliente no debe recibir «${prohibido}»`);
  const e=v.casos[0].entregas[0];
  assert.equal(e.seguimiento.estado,'En camino');
  assert.ok(e.seguimiento.eta&&e.seguimiento.progreso>=0);
  assert.equal(v.casos[0].entregas[0].lote,undefined);
});

test('Vista interna: trae las máquinas, los lotes con su ubicación, la flota y los viajes en tiempo real',()=>{
  const w=confirmado(100);
  w.hastaHora(w.d(3),'08:00');
  const v=vista(w.s,'ejecutivo',{ahora:Date.now()});
  assert.ok(v.maquinas.length>=6&&v.maquinas.every(m=>m.estado&&m.indicadores&&m.proximoPreventivo!==undefined));
  assert.ok(v.lotes.every(l=>l.ubicacion&&Array.isArray(l.historial)));
  assert.equal(v.flota.length,w.s.vehiculos.length);
  const viaje=v.viajes[0];
  assert.ok(viaje.rastreo.punto&&viaje.sensores.gps&&viaje.vehiculo.placa&&viaje.lineas.every(l=>l.lote));
  assert.ok(v.mapa.planta&&v.mapa.rutas['CLI-LA-001'].length>=2,'Hay más de una opción de ruta por cliente');
  assert.equal(v.controles.length,4,'C2 (crédito) y C3 (lotes) ya no son controles humanos: se resuelven por regla');
});

test('Compra sobre el límite delegado: no sale sola, la autoriza Gerencia (control EXCESO)',()=>{
  const w=mundo('normal');
  w.hacer('proponer_compra',{material:'MAT-ENV-EVA',cantidad:50000},'compras');
  const oc=w.s.compras.at(-1);
  assert.equal(oc.estado,'PROPUESTA');
  const a=w.pendiente('EXCESO');
  assert.equal(a.rol,'gerencia');
  assert.equal(controlDe('EXCESO').id,'C6');
  w.falla('decidir',{aprobacion:a.id,decision:'APROBAR',motivo:'Prueba'},'jefatura',/Solo/);
  w.decidir('EXCESO','APROBAR','Compra de temporada autorizada');
  assert.equal(w.s.compras.at(-1).estado,'ENVIADA');
});

test('Compra dentro del límite: sale sola y no deja ninguna decisión pendiente',()=>{
  const w=mundo('normal');
  const antes=w.s.compras.length;
  w.hacer('proponer_compra',{material:'MAT-ENV-FRE',cantidad:8000},'compras');
  assert.equal(w.s.compras.length,antes+1);
  assert.equal(w.s.compras.at(-1).estado,'ENVIADA');
  assert.equal(w.pendiente('EXCESO'),undefined);
});

test('Pago al proveedor sobre el límite: espera a Gerencia y no sale solo en su vencimiento',()=>{
  const w=mundo('normal');
  w.hacer('proponer_compra',{material:'MAT-ENV-EVA',cantidad:48000},'compras');
  w.decidir('EXCESO','APROBAR','Compra de temporada autorizada');
  const id=w.s.compras.at(-1).id;
  // El proveedor entrega en su fecha, el almacén recibe y Cuentas por pagar registra la factura sin intervención.
  w.hasta(w.d(21));
  assert.equal(w.s.compras.find(c=>c.id===id).aceptada,48000);
  const pago=w.s.aprobaciones.find(a=>a.estado==='PENDIENTE'&&a.tipo==='EXCESO'&&a.ref===`P:${id}`);
  assert.ok(pago,'El pago grande espera al control EXCESO');
  assert.notEqual(w.s.compras.find(c=>c.id===id).factura.estado,'PAGADA');
  w.decidirRef('EXCESO',`P:${id}`,'APROBAR','Pago autorizado por Gerencia');
  assert.equal(w.s.compras.find(c=>c.id===id).factura.estado,'PAGADA');
});

test('Un orden de trabajo preventivo se programa y se ejecuta solo en su fecha, sin pedir nada',()=>{
  const w=mundo();
  const ot=w.s.ordenesTrabajo.find(o=>o.id==='OT-UHT-014');
  assert.equal(ot.tipo,'PREVENTIVA');
  assert.ok(!w.s.aprobaciones.some(a=>a.tipo==='OT'));
  w.hasta(ot.fecha);
  assert.equal(w.s.ordenesTrabajo.find(o=>o.id===ot.id).estado,'CERRADA');
});

test('Tareas: lo que queda para personas son datos externos, no pasos del flujo',()=>{
  const w=confirmado(100);
  w.hastaHora(w.d(3),'08:00');
  const manuales=tareas(w.s).map(t=>t.accion||t.ref);
  for(const interna of ['preparar','emitir_guia','despachar','facturar','conciliar'])assert.ok(!manuales.includes(interna),`${interna} lo hace el agente`);
});
