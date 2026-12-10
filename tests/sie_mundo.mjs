// Utilidades de prueba del Centro SIE.
import assert from 'node:assert/strict';
import {nuevaSesion,automatizar} from '../lib/sie/orquestador.js';
import {ejecutar} from '../lib/sie/motor.js';
import {sumarDias} from '../lib/rules.js';

export function mundo(escenario='faltante'){
  const w={s:nuevaSesion(escenario)};
  w.d=n=>sumarDias(w.s.d0,n);
  w.hacer=(accion,params,rol)=>{
    const r=ejecutar(w.s,{accion,params,rol});w.s=r.estado;
    assert.ok(r.ok,`${accion}: ${r.error}`);
    automatizar(w.s,{forzarPiso:true});   // en las pruebas el trabajo de piso ya terminó cuando se mira el resultado
    return r;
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
  // Decisión de un control concreto (por ejemplo, un lote entre varios pendientes).
  w.decidirRef=(tipo,ref,decision,motivo='Sustento de prueba')=>{
    const a=w.s.aprobaciones.find(x=>x.estado==='PENDIENTE'&&x.tipo===tipo&&x.ref===ref);assert.ok(a,`Debe existir ${tipo} ${ref}`);
    return w.hacer('decidir',{aprobacion:a.id,decision,motivo},a.rol);
  };
  w.caso=()=>w.s.casos.at(-1);
  w.lote=id=>w.s.lotes.find(l=>l.id===id);
  w.entrega=n=>w.caso().entregas.find(e=>e.n===n);
  w.hasta=fecha=>{if(fecha>w.s.hoy)w.hacer('avanzar',{hasta:fecha},'sistema');};
  // Reloj fino: llega a una fecha y hora exactas sin pasar de largo (por ejemplo, justo después de que sale el camión).
  w.hastaHora=(fecha,hora)=>w.hacer('reloj_hasta',{fecha,hora},'sistema');
  w.minutos=m=>w.hacer('reloj_avanzar',{minutos:m},'sistema');
  return w;
}
export const PEDIDO_300=w=>({lineas:[{producto:'PRD-001',cajas:300}],fecha:w.d(3),descuento:8,pago:'CREDITO'});

