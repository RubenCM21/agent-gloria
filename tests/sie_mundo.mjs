// Utilidades de prueba del Centro SIE.
import assert from 'node:assert/strict';
import {estadoInicial} from '../lib/sie/maestro.js';
import {ejecutar} from '../lib/sie/motor.js';
import {sumarDias} from '../lib/rules.js';

export function mundo(escenario='faltante'){
  const w={s:estadoInicial(escenario)};
  w.d=n=>sumarDias(w.s.d0,n);
  w.hacer=(accion,params,rol)=>{
    const r=ejecutar(w.s,{accion,params,rol});w.s=r.estado;
    assert.ok(r.ok,`${accion}: ${r.error}`);return r;
  };
  w.falla=(accion,params,rol,patron)=>{
    const r=ejecutar(w.s,{accion,params,rol});w.s=r.estado;
    assert.equal(r.ok,false,`${accion} debía bloquearse`);
    if(patron)assert.match(r.error,patron);return r;
  };
  w.pendiente=(tipo)=>w.s.aprobaciones.find(a=>a.estado==='PENDIENTE'&&a.tipo===tipo);
  w.decidir=(tipo,decision,motivo='Sustento de prueba',extra={})=>{
    const a=w.pendiente(tipo);assert.ok(a,`Debe existir una decisión ${tipo}`);
    return w.hacer('decidir',{aprobacion:a.id,decision,motivo,...extra},a.rol);
  };
  w.caso=()=>w.s.casos.at(-1);
  w.hasta=fecha=>{if(fecha>w.s.hoy)w.hacer('avanzar',{hasta:fecha},'sistema');};
  return w;
}
export const PEDIDO_300=w=>({lineas:[{producto:'PRD-001',cajas:300}],fecha:w.d(3),descuento:8,pago:'CREDITO'});

