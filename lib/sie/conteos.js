// A4 Control de inventario: conteo cíclico automático. Cada día a las 17:00 el WMS cuenta un lote liberado (rotación entre Huachipa y la cámara fría).
// Lo que se registra en cada conteo: esperado, encontrado, responsable, fecha, ubicación e investigación.
//   · Sin diferencia (90 %): solo queda el registro.
//   · Diferencia dentro de la tolerancia (8 %): se ajusta sola (ALM-04) y queda el movimiento de ajuste.
//   · Diferencia mayor (2 %): primero se recuenta con otro operario. Si el reconteo la descarta, no se toca el saldo;
//     si la confirma, sigue la regla existente (ALM-04: la decide el Jefe de Almacén). Nunca se crea inventario para tapar un faltante.
import {registrar,fd} from './base.js';
import {absDe,absDeFecha,fechaDeAbs,hhmm} from './reloj.js';
import {agendar,alLlegar,wes,ALMACENES_ACTIVOS} from './wes.js';
import {mulberry} from './azar.js';
import {conteo} from './logistica.js';

export const CONTEO_CFG={horaMin:17*60,pesos:{sin:0.90,menor:0.08,mayor:0.02},reconteoConfirma:0.7,maxHistorial:60};
const ACTOR='Agente de Almacén';
// Secuencia propia (semilla distinta y contador propio): los conteos no corren la secuencia de los sorteos de calidad.
function elegir(s,pesos){
  const E=wes(s);E.azarN=(E.azarN||0)+1;
  const u=mulberry(((s.azar?.semilla??s.politicas?.semilla??20261215)^0x5bd1e995)+Math.imul(E.azarN,2654435761)>>>0)(),total=Object.values(pesos).reduce((a,b)=>a+b,0);
  let acum=0,ultima=null;
  for(const [k,p] of Object.entries(pesos)){if(p<=0)continue;acum+=p/total;ultima=k;if(u<acum)return {clave:k,u};}
  return {clave:ultima,u};
}

const responsable=(s,min)=>{
  const op=wes(s).recursos.filter(r=>r.tipo==='OPERARIO'&&r.turno&&min>=r.turno[0]&&min<r.turno[1]);
  return op[0]?.nombre||'Operario de inventarios';
};
const candidatos=s=>s.lotes.filter(l=>l.estado==='LIBERADO'&&l.cajas>0&&ALMACENES_ACTIVOS.includes(l.almacen)).sort((a,b)=>a.id.localeCompare(b.id));

// Deja agendado el próximo conteo si no hay uno pendiente. Devuelve true si agendó.
export function asegurarConteos(s){
  const E=wes(s);
  if(E.agenda.some(x=>x.tipo==='CONTEO_CICLICO'))return false;
  const ahora=absDe(s),hoy=absDeFecha(s,s.hoy,CONTEO_CFG.horaMin);
  agendar(s,hoy>ahora?hoy:hoy+1440,'CONTEO_CICLICO',{});
  return true;
}

alLlegar('CONTEO_CICLICO',(s,ev)=>{
  const E=wes(s),lista=candidatos(s);
  agendar(s,ev.t+1440,'CONTEO_CICLICO',{});
  if(!lista.length)return;
  const k=(E.conteoIdx||0)%lista.length;E.conteoIdx=(E.conteoIdx||0)+1;
  const l=lista[k],abs=absDe(s),min=abs-absDeFecha(s,fechaDeAbs(s,abs),0);
  const reg={id:`CC-${String((E.conteosTotal||0)+1).padStart(4,'0')}`,lote:l.id,producto:l.producto,almacen:l.almacen,ubicacion:l.ubicacion||l.almacen,esperado:l.cajas,encontrado:l.cajas,
    responsable:responsable(s,((min%1440)+1440)%1440),fecha:fechaDeAbs(s,abs),hora:hhmm(s.min),abs,investigacion:'Sin diferencia',reconteo:null,resultado:'SIN_DIFERENCIA',u:null};
  E.conteosTotal=(E.conteosTotal||0)+1;
  const r=elegir(s,CONTEO_CFG.pesos);reg.u=Math.round(r.u*1e6)/1e6;
  if(r.clave==='menor'){
    const dif=elegir(s,{'-1':3,'-2':3,'1':2,'2':2}),n=Number(dif.clave);
    reg.encontrado=Math.max(0,l.cajas+n);reg.resultado='AJUSTADO';reg.investigacion=`Diferencia de ${Math.abs(n)} caja(s) dentro de la tolerancia: ajuste automático`;
    conteo(s,{lote:l.id,contado:reg.encontrado},{actor:ACTOR});
  }else if(r.clave==='mayor'){
    const n=-Number(elegir(s,{'3':3,'4':3,'6':2,'8':1}).clave);
    const encontrado=Math.max(0,l.cajas+n),rc=elegir(s,{confirma:CONTEO_CFG.reconteoConfirma,error:1-CONTEO_CFG.reconteoConfirma});
    reg.encontrado=encontrado;reg.reconteo={responsable:'Segundo operario',resultado:rc.clave==='confirma'?encontrado:l.cajas,u:Math.round(rc.u*1e6)/1e6};
    if(rc.clave==='confirma'){
      reg.resultado='ESCALADO';reg.investigacion=`Diferencia de ${Math.abs(n)} caja(s) confirmada por reconteo: fuera de la tolerancia, la decide el Jefe de Almacén`;
      conteo(s,{lote:l.id,contado:encontrado},{actor:ACTOR});
    }else{
      reg.resultado='DESCARTADO';reg.investigacion='El reconteo coincide con el sistema: el primer conteo estaba equivocado; no se ajusta nada';
      registrar(s,{agente:'A4',nivel:'ejecuta',actor:ACTOR,titulo:`Reconteo de ${l.id}: el sistema tenía razón`,detalle:`Primer conteo ${encontrado}, reconteo ${l.cajas}. No se modifica el saldo.`,regla:'ALM-04 Una diferencia grande se recuenta antes de ajustar; nunca se crea inventario para tapar un faltante.'});
    }
  }else{
    registrar(s,{agente:'A4',nivel:'ejecuta',actor:ACTOR,titulo:`Conteo cíclico ${l.id}: sin diferencia`,detalle:`${l.cajas} cajas en ${reg.ubicacion}, contadas por ${reg.responsable}.`,regla:'ALM-04 Conteo cíclico diario de un lote liberado.'});
  }
  E.conteos.push(reg);
  if(E.conteos.length>CONTEO_CFG.maxHistorial)E.conteos.splice(0,E.conteos.length-CONTEO_CFG.maxHistorial);
});
