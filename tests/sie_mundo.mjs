// Utilidades de prueba del Centro SIE.
import assert from 'node:assert/strict';
import {nuevaSesion,automatizar} from '../lib/sie/orquestador.js';
import {ejecutar} from '../lib/sie/motor.js';
import {sumarDias} from '../lib/rules.js';
import {tms} from '../lib/sie/tms_flota.js';
import {confirmarFinalDelegado} from '../lib/sie/comercial.js';

export function mundo(escenario='faltante'){
  const w={s:nuevaSesion(escenario)};
  w.d=n=>sumarDias(w.s.d0,n);
  // En el producto, el cliente solo registra con su aceptación del resumen en el chat. Las pruebas que no pasan por el chat dejan esa constancia aparte.
  const conConstancia=(accion,params,rol)=>{if(accion==='enviar_solicitud'&&rol==='cliente'){const c=w.s.casos.find(x=>x.id===params?.caso)||w.s.casos.at(-1);if(c?.cotizacion&&!c.pedido)confirmarFinalDelegado(w.s,c,'prueba (en lugar del chat)');}};
  w.hacer=(accion,params,rol)=>{
    conConstancia(accion,params,rol);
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
  // Avanza el reloj fino hasta el instante en que la entrega sale de la planta (la salida la decide el viaje, no una hora fija).
  // Avanza el reloj fino hasta que el viaje de la entrega entra en la fase indicada (por ejemplo DESCARGA).
  w.hastaFase=(tipo,n=1,{tope=1500}={})=>{
    const fase=()=>{const t=tms(w.s).viajes.find(v=>v.paradas.some(q=>q.id===`${w.caso().id}:${n}`));return t?.plan.fases[Math.min(t.cursor,t.plan.fases.length-1)]?.tipo;};
    for(let i=0;i<tope&&fase()!==tipo;i++)w.minutos(1);
    assert.equal(fase(),tipo,`El viaje debía llegar a ${tipo}`);
  };
  w.salida=(n=1,{tope=900}={})=>{
    const previo=sumarDias(w.entrega(n).fecha,-1);if(previo>w.s.hoy)w.hasta(previo);   // llega al día anterior y de ahí avanza en minutos
    for(let i=0;i<tope&&w.entrega(n)?.estado!=='EN_RUTA';i++)w.minutos(5);
    assert.equal(w.entrega(n)?.estado,'EN_RUTA',`La entrega ${n} debía salir`);
    return w.entrega(n);
  };
  return w;
}
export const PEDIDO_300=w=>({lineas:[{producto:'PRD-001',cajas:300}],fecha:w.d(2),descuento:8,pago:'CREDITO'});

