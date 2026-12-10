// Soluciones internas cuando falla algo de la operación (máquina, lote, línea): Planeamiento busca solo cómo mantener la promesa sin avisar al cliente
// ni pedir nada a una persona. Sigue la jerarquía de decisiones del APS (ver aps.js): primero lo que ya existe (stock, lotes por liberar, órdenes con cantidad libre),
// luego producción adicional en turno ordinario, ampliación de horario con personal habilitado y, al final, fabricación externa. Cada servicio queda como gasto.
import {sumarDias,siguienteHabil,suma,fd,producto,registrar} from './base.js';
import {cobertura,ganchosPlan} from './planeamiento.js';

// Los lotes en cuarentena normal cuentan como suministro futuro (nunca como stock actual) cuando se resuelve una incidencia.
export const OPCIONES_INCIDENCIA={cuarentena:true};

// Cajas que no llegan a la fecha prometida con lo que hay (stock liberado, lotes que se liberan a tiempo y producción que llega a tiempo).
const faltante=(cob,fecha)=>cob.map(x=>({producto:x.producto,falta:x.pedido-x.deStock-suma(x.futuro.filter(f=>f.fecha<=fecha),f=>f.cajas)})).filter(x=>x.falta>0);
export const cubiertoSinRefuerzo=(s,lineas,fecha)=>!faltante(cobertura(s,lineas,fecha,null,OPCIONES_INCIDENCIA),fecha).length;

// Prueba, sobre una copia, qué producción adicional cubre las líneas para una fecha. No toca el estado real.
export function planearRefuerzo(trial,lineas,fecha){
  const falta=faltante(cobertura(trial,lineas,fecha,null,OPCIONES_INCIDENCIA),fecha);
  if(!falta.length)return {ok:true,acciones:[]};
  const acciones=[];
  for(const f of falta){
    const pr=ganchosPlan.ctp(trial,f.producto,f.falta,{fechaMax:fecha});
    if(!pr?.ok||pr.tardia)return {ok:false,acciones:[]};
    // Se aplica en la copia para que el siguiente producto vea el personal, la línea y los insumos que ya usó este.
    ganchosPlan.aplicarPlan(trial,pr,{tipo:'EMERGENCIA',justificacion:'prueba',caso:null});
    acciones.push({producto:f.producto,cajas:f.falta,nivel:pr.nivel,costo:pr.costo});
  }
  return {ok:true,acciones};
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

// Aplica el refuerzo al estado real: crea las órdenes de recuperación o emergencia, amplía horarios, contrata lo externo y deja cada gasto en Finanzas con su caso.
export function aplicarRefuerzo(s,acciones,{caso,causa,fechaPrometida}){
  const resumen=[],tipo=/falla|interrump|parada|retras/i.test(causa||'')?'RECUPERACION':'EMERGENCIA';
  registrar(s,{caso:caso.id,agente:'A1',para:'A2',nivel:'consulta',titulo:'Pide a Planeamiento cómo mantener la entrega prometida',detalle:`${causa}. Antes de avisar al cliente se busca una solución con los recursos propios y de terceros.`,
    regla:'COM-06 Un problema interno se resuelve primero; al cliente se le avisa solo si la promesa no se puede sostener.'});
  for(const a of acciones){
    const pr=ganchosPlan.ctp(s,a.producto,a.cajas,{fechaMax:fechaPrometida,caso:caso.id});
    if(!pr?.ok)continue;
    const ops=ganchosPlan.aplicarPlan(s,pr,{tipo,caso:caso.id,causa,justificacion:`${causa}. ${pr.justificacion}`});
    resumen.push(`${producto(s,a.producto).corto}: ${pr.nivelTexto.toLowerCase()} (${ops.join(', ')})`);
  }
  if(resumen.length)registrar(s,{caso:caso.id,agente:'A2',para:'A1',nivel:'ejecuta',titulo:`Refuerza la producción: ${resumen.join(' · ')}`,
    detalle:fechaPrometida?`La entrega comprometida el ${fd(s,fechaPrometida)} se sostiene o se recorta lo mínimo. Los gastos quedaron en Finanzas.`:'Los gastos quedaron en Finanzas.',
    regla:'PLA-05 Si la planta no alcanza, se amplía el horario con personal habilitado o se fabrica con un proveedor externo; siempre queda la causa y el costo.'});
  return resumen;
}
