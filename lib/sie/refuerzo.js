// Soluciones internas cuando falla algo de la operación (máquina, lote, línea): el sistema busca solo cómo mantener la promesa
// reforzando la producción, sin avisar al cliente ni pedir nada a una persona. Siempre se puede terciarizar: si la planta no alcanza,
// se contrata horas extra, una máquina tercerizada o una orden externa, y cada servicio queda como gasto en Finanzas.
import {sumarDias,siguienteHabil,suma,fd,producto,registrar,siguienteId} from './base.js';
import {cobertura,fechasPlan} from './planeamiento.js';
import {contratar,HORAS_EXTRA_MAX} from './terceros.js';

const MAX_EXTRA_DIA=16;

// Cajas que no llegan a la fecha prometida con lo que hay (stock liberado y producción que se libera a tiempo).
const faltante=(cob,fecha)=>cob.map(x=>({producto:x.producto,falta:x.pedido-x.deStock-suma(x.futuro.filter(f=>f.fecha<=fecha),f=>f.cajas)})).filter(x=>x.falta>0);

// Prueba, sobre una copia, qué refuerzo cubre las líneas para una fecha. No toca el estado real.
export function planearRefuerzo(trial,lineas,fecha){
  const horasPor=new Map(),nuevas=new Map();
  for(let i=0;i<8;i++){
    const falta=faltante(cobertura(trial,lineas,fecha,null),fecha);
    if(!falta.length)return {ok:true,acciones:[...horasPor.values(),...nuevas.values()]};
    const f=falta[0],p=producto(trial,f.producto),linea=trial.lineas.find(l=>l.id===p.linea);
    let fila=trial.plan.filter(x=>x.producto===f.producto&&x.estado==='PROGRAMADO'&&x.fecha>=trial.hoy&&fechasPlan(trial,x).entrega<=fecha&&(x.extraHoras||0)<MAX_EXTRA_DIA).sort((a,b)=>a.fecha.localeCompare(b.fecha)||a.id.localeCompare(b.id))[0];
    let externa=false;
    if(!fila){
      const dia=siguienteHabil(sumarDias(trial.hoy,1));
      const t={id:`TEMP-${trial.plan.length}`,producto:f.producto,linea:p.linea,fecha:dia,horas:0,extraHoras:0,comprometido:0,estado:'PROGRAMADO',lote:null,externa:true};
      if(fechasPlan(trial,t).entrega>fecha)return {ok:false,acciones:[]};
      trial.plan.push(t);fila=t;externa=true;
    }
    const horas=Math.max(0.5,Math.ceil(f.falta/linea.velocidad*2)/2);
    const antes=fila.extraHoras||0;
    fila.extraHoras=Math.min(MAX_EXTRA_DIA,antes+horas);
    if(fila.extraHoras===antes)return {ok:false,acciones:[]};   // no mejora (límite de horas o de materiales)
    const dado=fila.extraHoras-antes;
    const clave=fila.id,mapa=externa||fila.externa?nuevas:horasPor;
    const acc=mapa.get(clave)||{plan:fila.id,fecha:fila.fecha,producto:f.producto,linea:p.linea,horas:0,externa:!!(externa||fila.externa),existente:!externa&&!fila.externa};
    acc.horas+=dado;mapa.set(clave,acc);
  }
  return {ok:false,acciones:[]};
}

// Primera fecha (desde la prometida) para la que algún refuerzo alcanza. Devuelve null si ninguna sirve en 30 días.
export function buscarRefuerzo(s,lineas,desde,{prueba}){
  let fecha=desde;
  for(let k=0;k<30;k++){
    const r=planearRefuerzo(prueba(),lineas,fecha);
    if(r.ok)return {fecha,acciones:r.acciones};
    fecha=siguienteHabil(sumarDias(fecha,1));
  }
  return null;
}

// Aplica el refuerzo al estado real: las horas suben a la capacidad de la orden y cada servicio queda registrado como gasto.
export function aplicarRefuerzo(s,acciones,{caso,causa,fechaPrometida}){
  const resumen=[];
  registrar(s,{caso:caso.id,agente:'A1',para:'A2',nivel:'consulta',titulo:'Pide a Planeamiento cómo mantener la entrega prometida',detalle:`${causa}. Antes de avisar al cliente se busca una solución con los recursos propios y de terceros.`,
    regla:'COM-06 Un problema interno se resuelve primero; al cliente se le avisa solo si la promesa no se puede sostener.'});
  for(const a of acciones){
    let pl=s.plan.find(x=>x.id===a.plan);
    const prod=producto(s,a.producto),linea=s.lineas.find(l=>l.id===a.linea);
    if(!pl){
      pl={id:siguienteId(s,'OPX'),producto:a.producto,linea:a.linea,fecha:a.fecha,horas:0,extraHoras:0,comprometido:0,estado:'PROGRAMADO',lote:null,externa:true};
      s.plan.push(pl);
    }
    const cuadrilla=pl.externa?0:Math.max(0,Math.min(a.horas,HORAS_EXTRA_MAX-(pl.horasCuadrilla||0)));
    const tercero=a.horas-cuadrilla;
    pl.extraHoras=(pl.extraHoras||0)+a.horas;pl.horasCuadrilla=(pl.horasCuadrilla||0)+cuadrilla;pl.horasTercero=(pl.horasTercero||0)+tercero;
    const partes=[];
    if(cuadrilla>0){contratar(s,{tarifa:'HORA_EXTRA',cantidad:cuadrilla,caso:caso.id,agente:'A2',motivo:`Horas extra en ${linea.nombre.toLowerCase()} el ${fd(s,pl.fecha)}`});partes.push(`${cuadrilla} h extra de la cuadrilla`);}
    if(tercero>0){contratar(s,{tarifa:`MAQ_${linea.id}`,cantidad:tercero,caso:caso.id,agente:'A2',motivo:`${pl.externa?'Orden externa':'Máquina tercerizada'} de ${prod.corto.toLowerCase()} el ${fd(s,pl.fecha)}`});partes.push(`${tercero} h de máquina tercerizada`);}
    if(!pl.encargado){contratar(s,{tarifa:'ENCARGADO',cantidad:1,caso:caso.id,agente:'A2',motivo:`Encargado temporal del turno reforzado de ${linea.nombre.toLowerCase()}`});pl.encargado='Encargado temporal (externo)';partes.push('encargado temporal');}
    resumen.push(`${linea.nombre} el ${fd(s,pl.fecha)}: ${partes.join(', ')}`);
  }
  registrar(s,{caso:caso.id,agente:'A2',para:'A1',nivel:'ejecuta',titulo:`Refuerza la producción: ${resumen.join(' · ')}`,
    detalle:fechaPrometida?`La entrega comprometida el ${fd(s,fechaPrometida)} se sostiene o se recorta lo mínimo. Los gastos quedaron en Finanzas.`:'Los gastos quedaron en Finanzas.',
    regla:'PLA-05 Si la planta no alcanza, se refuerza con horas extra, máquina tercerizada u orden externa; siempre hay una salida y cada una tiene tarifa.'});
  return resumen;
}
