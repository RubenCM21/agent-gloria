import test from 'node:test';
import assert from 'node:assert/strict';
import {escenarioOperativo,hayEscenarioGuardado,REFERENCIAS,dowDe} from '../lib/sie/escenario.js';
import {tareas,avanzarReloj} from '../lib/sie/orquestador.js';
import {vista} from '../lib/sie/vista.js';
import {VERSION} from '../lib/sie/maestro.js';
import {vistaWMS} from '../lib/sie/wms.js';
import {tms} from '../lib/sie/tms_flota.js';

const DIAS=['2026-12-13','2026-12-14','2026-12-15','2026-12-16','2026-12-17','2026-12-18','2026-12-19'];

test('Escenario fijo: existe y está vigente para cada día de la semana',()=>{
  for(let d=0;d<7;d++)assert.ok(hayEscenarioGuardado(d),`falta data/escenario/base-${d}.json.gz (o su versión es antigua: regenerar con scripts/generar-escenario.mjs)`);
});

test('Escenario fijo: mismo día de la semana = mismos datos con fechas corridas',()=>{
  const a=escenarioOperativo({hoy:'2026-12-14',minuto:540});
  const b=escenarioOperativo({hoy:'2026-12-21',minuto:540});
  const resumen=s=>({casos:s.casos.length,lotes:s.lotes.length,cxc:s.cxc.length,entregas:s.casos.reduce((n,c)=>n+(c.entregas?.length||0),0),clientes:s.clientes.length});
  assert.deepEqual(resumen(a),resumen(b));
  assert.equal(a.min,b.min);
  assert.notEqual(a.hoy,b.hoy);
});

test('Escenario fijo: nada se entrega hoy, ≥5 clientes, almacén más de la mitad, varios camiones con viaje y otros libres, sin tareas de otros clientes',()=>{
  for(const hoy of DIAS){
    const s=escenarioOperativo({hoy,minuto:540});
    assert.equal(s.hoy,hoy);
    assert.ok(s.clientes.length>=10);
    const hoyEntregas=s.casos.flatMap(c=>c.entregas||[]).filter(e=>e.fecha===hoy&&e.estado!=='ENTREGADA');
    assert.equal(hoyEntregas.length,0,`no debe haber entregas pendientes hoy (${hoy})`);
    assert.equal(tareas(s).length,0,'los clientes automáticos no piden nada a nadie');
    assert.equal(s.aprobaciones.filter(a=>a.estado==='PENDIENTE').length,0);
    const v=vista(s,'ejecutivo');
    const alm=vistaWMS(s).almacenes;
    assert.ok(alm.length>=2&&alm.every(a=>a.ocupacion>=0.5||a.ocupacion>=50),'cada almacén está a más de la mitad');
    const T=tms(s);
    const manana=T.viajes.filter(x=>x.fecha>hoy);
    const usados=new Set(manana.map(x=>x.vehiculo||x.veh));
    assert.ok(usados.size>=2,'al menos dos camiones tienen viaje programado y los demás quedan libres');
    assert.ok(JSON.stringify(v).length<4_000_000,'la vista cabe en la respuesta de la función');
  }
});

test('Escenario fijo: «Reiniciar» y avanzar el reloj no mezclan días reales con días del sistema',()=>{
  const s=escenarioOperativo({hoy:'2026-12-14',minuto:600});
  const real=s.base.diaReal;
  avanzarReloj(s,3*1440);
  assert.equal(s.base.diaReal,real,'adelantar el reloj no cambia el día real del escenario');
  assert.notEqual(s.hoy,real);
  assert.equal(s.version,VERSION);
});
