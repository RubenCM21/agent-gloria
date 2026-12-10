// QM Calidad automática. Cada lote que llega entra en cuarentena y el motor decide solo, con las probabilidades de calidad_cfg.js:
//   · Normal: al terminar su evaluación se libera directo (95 %) o pasa a una inspección de rutina que siempre termina en liberación (5 %).
//   · Falla de máquina (A): afecta solo a los lotes de esa máquina que aún no se decidieron. Si no es grave, inspección extraordinaria 95 % bloqueo / 5 % liberación.
//     Si es grave o crítica, o el lote ya estaba en inspección, el bloqueo es seguro. Un lote ya liberado conserva su estado.
//   · Bloqueo directo (B): un lote de cuarentena pasa a inspección extraordinaria y se bloquea; sus máquinas se revisan y las que tengan problema se reparan.
// Prioridad: falla de máquina > bloqueo directo > otra causa extraordinaria > normal. Gana la decisión más restrictiva y se guardan todas las causas.
// Cada sorteo se hace una sola vez y queda en el registro con escenario, evento, lote, hora, probabilidades y resultado.
import {registrar,siguienteId,producto,cambiarEstadoLote,suma,fd} from './base.js';
import {absDe,absDeFecha,fechaDeAbs,hhmm,duracionTexto,horaAbs,MIN_DIA} from './reloj.js';
import {agendar,alLlegar,alTerminar,wes,alertar,cerrarAlerta} from './wes.js';
import {elegir} from './azar.js';
import {CALIDAD_CFG,gravedadDe,esGrave} from './calidad_cfg.js';
import {revisarCompromisos} from './cambios.js';
import {ganchosPlan} from './planeamiento.js';
import {interrumpirOrden,abrirCorrectiva,cerrarCorrectiva,ventanaOP,lineasDeActivo} from './planta.js';
import {planRecursos,fasesCorrectiva,referencias} from './mantenimiento.js';
import {activoDe} from './base.js';
import {RUTAS} from './planta_cfg.js';

const ACTOR='Agente de Calidad';
const lote=(s,id)=>s.lotes.find(x=>x.id===id);
const Q=l=>l.calidad||(l.calidad={ruta:'NORMAL',causas:[],token:0});
const pct=x=>`${Math.round(x*1000)/10} %`;
const sinDecidir=l=>l.estado==='EN_INSPECCION'&&l.cajas>0;

function sorteo(s,{escenario,evento,l,pesos}){
  const r=elegir(s,pesos);
  (s.calidadLog||(s.calidadLog=[])).push({n:s.calidadLog.length+1,escenario,evento,lote:l?.id||null,abs:absDe(s),fecha:s.hoy,hora:hhmm(s.min),probabilidades:pesos,u:Math.round(r.u*1e6)/1e6,resultado:r.clave});
  return r.clave;
}

// ---------- Ciclo normal ----------
const evaluacionMin=(s,l)=>CALIDAD_CFG.evaluacionNormalMin[l.producto]??producto(s,l.producto).liberacionDias*MIN_DIA;

export function empezarCuarentena(s,l,{desde=absDe(s)}={}){
  const q=Q(l);
  l.fase='CUARENTENA';l.recibido=desde;
  q.evalAbs=desde+evaluacionMin(s,l);q.token++;
  (l.historial||(l.historial=[])).push({fecha:s.hoy,estado:'EN_INSPECCION',detalle:`Recibido físicamente y en cuarentena: evaluación hasta ${hhmm(q.evalAbs)} del ${fechaDeAbs(s,q.evalAbs)}`});
  agendar(s,Math.max(q.evalAbs,absDe(s)),'EVAL_NORMAL',{lote:l.id,token:q.token});
  registrar(s,{agente:'QM',para:'A4',nivel:'ejecuta',actor:ACTOR,titulo:`Lote ${l.id} en cuarentena`,detalle:`${l.cajas} cajas de ${producto(s,l.producto).corto}. La evaluación termina en ${duracionTexto(evaluacionMin(s,l))}.`,
    regla:'CAL-01 Todo lote entra en cuarentena y se evalúa solo; no cuenta como disponible hasta que se libera.',datos:[['Lote',l.id,'WMS'],['Evaluación hasta',horaAbs(s,q.evalAbs),'Calidad']]});
}
// Lotes que ya existían al empezar (saldo inicial) o que llegaron por otra vía: se les abre su ciclo de evaluación.
export function asegurarLotes(s){
  let cambio=false;
  for(const l of s.lotes.filter(x=>x.estado==='EN_INSPECCION'&&x.cajas>0&&!x.fase)){
    const q=Q(l);
    l.maquinas=l.maquinas||RUTAS[producto(s,l.producto).linea].etapas.slice();
    l.fase='CUARENTENA';l.recibido=absDeFecha(s,l.producido||s.hoy,14*60);
    q.evalAbs=l.recibido+evaluacionMin(s,l);q.token++;
    agendar(s,Math.max(q.evalAbs,absDe(s)),'EVAL_NORMAL',{lote:l.id,token:q.token});cambio=true;
  }
  return cambio;
}
export const calidadAutomatica=s=>asegurarLotes(s);

alLlegar('EVAL_NORMAL',(s,ev)=>{
  const l=lote(s,ev.lote);if(!l||!sinDecidir(l)||l.fase!=='CUARENTENA')return;
  const q=Q(l);if(ev.token!==q.token)return;                       // una causa extraordinaria invalidó esta evaluación
  const c=CALIDAD_CFG.normal,r=sorteo(s,{escenario:'NORMAL',evento:'Fin de la evaluación',l,pesos:{liberar:c.liberacionDirecta,rutina:c.inspeccionRutina,bloquear:c.bloqueo}});
  if(r==='liberar')return decidir(s,l,'LIBERAR',{escenario:'NORMAL',causa:'Controles conformes al terminar la evaluación'});
  if(r==='bloquear')return decidir(s,l,'BLOQUEAR',{escenario:'NORMAL',causa:'Controles no conformes'});
  l.fase='INSPECCION';q.ruta='RUTINA';q.token++;q.inspDesde=absDe(s);q.inspHasta=absDe(s)+CALIDAD_CFG.inspeccionRutinaMin;q.previsto='LIBERAR';
  agendar(s,q.inspHasta,'INSP_FIN',{lote:l.id,token:q.token});
  (l.historial||(l.historial=[])).push({fecha:s.hoy,estado:'EN_INSPECCION',detalle:'Pasa a inspección de rutina (no reinicia la evaluación)'});
  registrar(s,{agente:'QM',para:'A4',nivel:'ejecuta',actor:ACTOR,titulo:`Lote ${l.id}: inspección de rutina`,detalle:`Termina a las ${hhmm(q.inspHasta)}. Una inspección de rutina concluye en liberación.`,regla:'CAL-02 En el escenario normal el bloqueo es 0 %: la rutina termina liberando.',datos:[['Duración',duracionTexto(CALIDAD_CFG.inspeccionRutinaMin),'Calidad']]});
});

alLlegar('INSP_FIN',(s,ev)=>{
  const l=lote(s,ev.lote);if(!l||!sinDecidir(l)||l.fase!=='INSPECCION')return;
  const q=Q(l);if(ev.token!==q.token)return;
  decidir(s,l,q.previsto==='BLOQUEAR'?'BLOQUEAR':'LIBERAR',{escenario:q.ruta==='EXTRA'?q.causas.at(-1)?.escenario||'EXTRAORDINARIO':'NORMAL',causa:q.ruta==='EXTRA'?'Inspección extraordinaria concluida':'Inspección de rutina concluida'});
});

// ---------- Decisión (siempre automática) ----------
export function decidir(s,l,decision,{escenario,causa}){
  const q=Q(l),p=producto(s,l.producto),motivos=[...new Set([causa,...q.causas.map(c=>c.detalle)])].filter(Boolean).join(' · ');
  l.fase=null;q.decision=decision;q.decididoAbs=absDe(s);q.escenarioFinal=escenario;
  if(decision==='LIBERAR'){
    cambiarEstadoLote(s,l,'LIBERADO',motivos||'Resultados conformes');
    registrar(s,{agente:'QM',para:'A4',nivel:'autoriza',actor:ACTOR,titulo:`Lote ${l.id} liberado (${l.cajas} cajas de ${p.corto})`,detalle:motivos,regla:'CAL-04 La liberación es automática cuando los controles terminan conformes.',
      datos:[['Escenario',escenario,'Calidad'],['Causas registradas',q.causas.length,'Calidad'],['Hora',`${hhmm(s.min)} del ${fd(s,s.hoy)}`,'Reloj']]});
    registrar(s,{agente:'A4',para:'A2',nivel:'ejecuta',actor:'Agente de Almacén',titulo:`Lote ${l.id} disponible: el WMS lo lleva a su ubicación definitiva`,detalle:`${l.cajas} cajas de ${p.corto} pasan de cuarentena al rack.`,
      regla:'ALM-02 Solo se prepara stock liberado, reservado, vigente y con el pago requerido.',datos:[['Lote',l.id,'WMS']]});
    cerrarAlerta(s,`bloqueo:${l.id}`);
  }else{
    cambiarEstadoLote(s,l,'RETENIDO',motivos||'Bloqueado por Calidad');
    alertar(s,{clave:`bloqueo:${l.id}`,nivel:'alta',lote:l.id,titulo:`Lote ${l.id} bloqueado`,detalle:`${l.cajas} cajas de ${p.corto}. ${motivos}`});
    registrar(s,{agente:'QM',para:'A4',nivel:'rechaza',actor:ACTOR,titulo:`Lote ${l.id} bloqueado (${l.cajas} cajas de ${p.corto})`,detalle:motivos,regla:'CAL-05 Un lote bloqueado libera sus reservas y obliga a replanificar; bloqueado no es pérdida definitiva.',
      datos:[['Escenario',escenario,'Calidad'],...q.causas.map(c=>[c.escenario,c.detalle,'Calidad'])]});
    registrar(s,{agente:'A4',para:'A2',nivel:'alerta',actor:'Agente de Almacén',titulo:`Lote ${l.id} a la zona de bloqueo`,detalle:'El WMS lo traslada y lo marca no disponible. Planeamiento recalcula coberturas.',regla:'Lo bloqueado no se vende ni se reserva.'});
    revisarBloqueo(s,l,`Calidad bloqueó el lote ${l.id}`);
  }
}

function revisarBloqueo(s,l,causa){
  const inc=ganchosPlan.abrirBloqueo?.(s,{lote:l,causa});
  revisarCompromisos(s,causa);
  if(inc)ganchosPlan.cerrarBloqueo?.(s,inc.id);
}

// ---------- Causas extraordinarias ----------
// Abre (o endurece) la inspección extraordinaria de un lote. Devuelve true si el lote quedó afectado.
export function abrirExtraordinaria(s,l,{escenario,causa,grave=false,forzarBloqueo=false}){
  if(!sinDecidir(l))return false;                                 // lo ya liberado o bloqueado conserva su estado: no se vuelve a sortear
  const q=Q(l),ahora=absDe(s),exigeBloqueo=grave||forzarBloqueo;
  q.causas.push({escenario,detalle:causa,abs:ahora,bloquea:exigeBloqueo});q.extraordinario=true;
  if(l.fase==='INSPECCION'&&q.ruta==='RUTINA'){                    // ya estaba inspeccionándose: el bloqueo es seguro
    q.previsto='BLOQUEAR';q.ruta='EXTRA';q.token++;q.inspHasta=Math.max(ahora,q.inspHasta);
    agendar(s,q.inspHasta,'INSP_FIN',{lote:l.id,token:q.token});
    registrar(s,{agente:'QM',para:'A4',nivel:'alerta',actor:ACTOR,titulo:`Lote ${l.id}: la inspección de rutina se vuelve extraordinaria`,detalle:`${causa}. El lote ya estaba en inspección: se bloqueará.`,regla:'CAL-06 Una causa extraordinaria invalida la liberación de rutina; gana la decisión más restrictiva.'});
    return true;
  }
  if(l.fase==='INSPECCION'&&q.ruta==='EXTRA'){                    // ya hay una extraordinaria en curso: se suma la causa y manda la más restrictiva
    if(exigeBloqueo)q.previsto='BLOQUEAR';
    else{const r=sorteo(s,{escenario,evento:'Causa adicional',l,pesos:{bloquear:CALIDAD_CFG.fallaNoGrave.bloqueo,liberar:CALIDAD_CFG.fallaNoGrave.liberacion}});if(r==='bloquear')q.previsto='BLOQUEAR';}
    return true;
  }
  l.fase='INSPECCION';q.ruta='EXTRA';q.token++;q.inspDesde=ahora;q.inspHasta=ahora+CALIDAD_CFG.inspeccionExtraordinariaMin;
  if(exigeBloqueo){q.previsto='BLOQUEAR';sorteoFijo(s,{escenario,l,resultado:'bloquear',motivo:grave?'Falla grave o crítica: bloqueo seguro':'Bloqueo directo: seguro'});}
  else q.previsto=sorteo(s,{escenario:'FALLA_MAQUINA_NO_GRAVE',evento:'Inspección extraordinaria',l,pesos:{BLOQUEAR:CALIDAD_CFG.fallaNoGrave.bloqueo,LIBERAR:CALIDAD_CFG.fallaNoGrave.liberacion}});
  agendar(s,q.inspHasta,'INSP_FIN',{lote:l.id,token:q.token});
  (l.historial||(l.historial=[])).push({fecha:s.hoy,estado:'EN_INSPECCION',detalle:`Inspección extraordinaria: ${causa}`});
  registrar(s,{agente:'QM',para:'A4',nivel:'alerta',actor:ACTOR,titulo:`Lote ${l.id}: inspección extraordinaria`,detalle:`${causa}. Termina a las ${hhmm(q.inspHasta)}.`,
    regla:'CAL-06 Una causa extraordinaria invalida la evaluación normal y manda sobre ella.',datos:[['Escenario',escenario,'Calidad'],['Duración',duracionTexto(CALIDAD_CFG.inspeccionExtraordinariaMin),'Calidad'],['Resultado previsto',exigeBloqueo?'Bloqueo seguro':`${pct(CALIDAD_CFG.fallaNoGrave.bloqueo)} bloqueo / ${pct(CALIDAD_CFG.fallaNoGrave.liberacion)} liberación`,'Calidad']]});
  alertar(s,{clave:`insp:${l.id}`,nivel:'alta',lote:l.id,titulo:`Inspección extraordinaria del lote ${l.id}`,detalle:causa});
  return true;
}
function sorteoFijo(s,{escenario,l,resultado,motivo}){
  (s.calidadLog||(s.calidadLog=[])).push({n:(s.calidadLog?.length||0)+1,escenario,evento:motivo,lote:l.id,abs:absDe(s),fecha:s.hoy,hora:hhmm(s.min),probabilidades:{[resultado]:1},u:null,resultado});
}
alTerminar('VERIFICACION',(s,t)=>{
  const l=lote(s,t.lote);if(!l||l.fase!=='RECEPCION')return;
  const E=wes(s);if(E.tareas.some(x=>x.tipo==='VERIFICACION'&&x.lote===l.id&&x.estado!=='COMPLETADA'&&x.estado!=='CANCELADA'))return;
  empezarCuarentena(s,l);
});

// ---------- Escenario A: falla de máquina ----------
export function diagnosticar(s,a){
  // La duración la decide Mantenimiento con datos: tiempo medio de reparación histórico y qué tan cerca del límite está la condición de la máquina.
  const mttr=a.fallas?a.horasReparacion/a.fallas:referencias(a).mttr,carga=Math.min(1.1,a.condicion.valor/a.condicion.limite);
  return Math.max(0.5,Math.round(mttr*(0.55+0.85*carga)*4)/4);
}
alLlegar('FALLA_MAQUINA',(s,ev)=>{
  const a=activoDe(s,ev.activo);if(!a)return;
  // Mantenimiento ya decidió las fases (diagnóstico, espera de recursos, reparación, pruebas) y Calidad agrega la liberación sanitaria.
  const ahora=absDe(s),horas=ev.repar??ev.horas,g=ev.gravedad||gravedadDe(horas),total=ev.horas;
  const fases=ev.fases||[{fase:'REPARACION',ini:ahora,fin:ahora+horas*60},{fase:'LIMPIEZA_PRUEBAS',ini:ahora+horas*60,fin:ahora+horas*60+CALIDAD_CFG.limpiezaPruebasMin},
    {fase:'LIBERACION_SANITARIA',ini:ahora+horas*60+CALIDAD_CFG.limpiezaPruebasMin,fin:ahora+horas*60+CALIDAD_CFG.limpiezaPruebasMin+CALIDAD_CFG.liberacionPostMantenimientoMin}];
  a.intervencion={origen:'FALLA',causa:ev.causa,gravedad:g,desde:fases[0].ini,hasta:fases.at(-1).fin,fases,lote:null,ot:ev.ot||null};
  agendar(s,a.intervencion.hasta,'MAQ_LISTA',{activo:a.id,desde:a.intervencion.desde});
  const afectados=[];let interrumpida=null;
  // 1) La orden que se estaba fabricando se interrumpe: queda en Producción como producto incompleto bloqueado.
  for(const pl of s.plan.filter(x=>x.estado==='PROGRAMADO'&&lineasDeActivo(s,a).includes(x.linea)&&x.iniciada)){
    const v=ventanaOP(s,pl);if(ahora>=v.inicio&&ahora<v.fin){interrumpirOrden(s,pl,{causa:`Falla de ${a.nombre}`,abs:ahora,activo:a.id});interrumpida=pl.id;}
  }
  // 2) Los lotes de esa máquina que siguen sin decidirse pasan a inspección extraordinaria.
  for(const l of s.lotes.filter(x=>sinDecidir(x)&&(x.maquinas||[]).includes(a.id)))
    if(abrirExtraordinaria(s,l,{escenario:'FALLA_MAQUINA',causa:`Falla de ${a.nombre} (${g.toLowerCase()}, ${duracionTexto(horas*60)} de reparación)`,grave:esGrave(g)}))afectados.push(l.id);
  registrar(s,{agente:'QM',para:'A0',nivel:'alerta',actor:ACTOR,titulo:`Falla de ${a.nombre}: ${afectados.length} lote(s) a inspección${interrumpida?` y ${interrumpida} interrumpida`:''}`,
    detalle:`Gravedad ${g.toLowerCase()}. ${afectados.length?`Lotes: ${afectados.join(', ')}.`:'No hay lotes sin decidir de esa máquina.'} Los lotes ya liberados conservan su estado.`,
    regla:'CAL-07 La falla de máquina afecta solo a los lotes de esa máquina y de ese intervalo; el resto sigue su ciclo normal.',datos:[['Gravedad',g,'Mantenimiento'],['Reparación',duracionTexto(horas*60),'Mantenimiento'],['Indisponibilidad total',duracionTexto(total*60),'Mantenimiento'],['Máquina disponible',horaAbs(s,a.intervencion.hasta),'Reloj']]});
  const inc=ganchosPlan.abrirFalla?.(s,{activo:a,ot:ev.ot,horas:total,causa:ev.causa,gravedad:g});
  if(inc)ganchosPlan.actualizarFalla?.(s,inc.id,{interrumpida,lotes:afectados});
  revisarCompromisos(s,`Falla de ${a.nombre}`);
  if(inc)ganchosPlan.cerrarFalla?.(s,inc.id);
});
alLlegar('MAQ_LISTA',(s,ev)=>{
  const a=activoDe(s,ev.activo);if(!a||!a.intervencion||a.intervencion.desde!==ev.desde)return;
  if(a.bloqueoSeguridad){a.intervencion.hasta=absDe(s)+MIN_DIA;agendar(s,a.intervencion.hasta,'MAQ_LISTA',{activo:a.id,desde:ev.desde});return;}   // MAN-11: bloqueada por seguridad, no vuelve sin reemplazo
  const iv=a.intervencion;a.intervencion=null;
  if(!['PREVENTIVO','REEMPLAZO'].includes(iv.origen))a.reforzada=true;
  const que={PREVENTIVO:'Mantenimiento preventivo y liberación sanitaria completos',REEMPLAZO:'Instalación, pruebas técnicas y liberación sanitaria completas'}[iv.origen]||`Diagnóstico, reparación, pruebas técnicas y liberación sanitaria completos${iv.lote?` (revisión por el lote ${iv.lote})`:''}`;
  registrar(s,{agente:'PM',para:'A2',nivel:'ejecuta',actor:'Agente de Mantenimiento',titulo:`${a.nombre} vuelve a servicio`,detalle:`${que}.`,
    regla:'MAN-04 La máquina vuelve cuando terminan los requisitos técnicos y la liberación sanitaria.'});
  ganchosPlan.recalcularFalla?.(s,{activo:a.id,motivo:'Calidad liberó la máquina (liberación sanitaria)'});
  ganchosPlan.cerrarIncidencia?.(s,a.id,'La máquina volvió a servicio');
});
alLlegar('OT_FIN',(s,ev)=>{
  const ot=s.ordenesTrabajo.find(x=>x.id===ev.ot);if(ot&&ot.estado==='PROGRAMADA'){
    if(ot.tipo==='CORRECTIVA')ganchosPlan.recalcularFalla?.(s,{activo:ot.activo,motivo:'Reparación y pruebas técnicas confirmadas por Mantenimiento',detalle:`${ot.id}: la reparación técnica terminó; falta la liberación sanitaria de Calidad`});
    cerrarCorrectiva(s,ot);
  }
});

// ---------- Escenario B: bloqueo directo de un lote en cuarentena ----------
export function lotesElegiblesParaBloqueo(s){return s.lotes.filter(l=>sinDecidir(l)&&l.fase==='CUARENTENA'&&!Q(l).extraordinario);}
export function bloqueoDirecto(s){
  const elegibles=lotesElegiblesParaBloqueo(s);
  if(!elegibles.length)return {ok:false,mensaje:'No hay un lote en cuarentena que se pueda bloquear ahora.'};
  const l=elegirLote(s,elegibles);
  sorteoFijo(s,{escenario:'BLOQUEO_DIRECTO',l,resultado:l.id,motivo:`Elección del lote entre ${elegibles.length} en cuarentena`});
  abrirExtraordinaria(s,l,{escenario:'BLOQUEO_DIRECTO',causa:'Bloqueo directo de lote (simulado)',forzarBloqueo:true});
  // Máquinas de su ruta: cuántas tienen problema se decide con la distribución configurada, sin repetir y sin pasar de las elegibles.
  const ruta=(l.maquinas||[]).map(id=>activoDe(s,id)).filter(Boolean);
  const cfg=CALIDAD_CFG.maquinasConProblema;
  const n=Math.min(ruta.length,Number(sorteo(s,{escenario:'BLOQUEO_DIRECTO',evento:'Máquinas con problema',l,pesos:cfg}))||0);
  const elegidasConProblema=[],libres=[...ruta];
  for(let i=0;i<n;i++){const pick=elegir(s,Object.fromEntries(libres.map(a=>[a.id,1]))).clave;elegidasConProblema.push(pick);libres.splice(libres.findIndex(a=>a.id===pick),1);}
  // Revisión de todas las máquinas involucradas: 30 min cada una, en paralelo mientras haya técnicos.
  const ahora=absDe(s),tec=Array(CALIDAD_CFG.tecnicos).fill(ahora),resumen=[],planes=[];
  for(const a of ruta){
    const k=tec.indexOf(Math.min(...tec)),ini=tec[k],finRev=ini+CALIDAD_CFG.revisionMaquinaMin,conProblema=elegidasConProblema.includes(a.id);
    const fases=[{fase:'REVISION',ini,fin:finRev}];
    let hasta=finRev;
    if(conProblema){
      // La revisión de 30 min de Calidad ya identifica el problema: Mantenimiento no repite el diagnóstico, planifica técnicos, repuestos, reparación y pruebas.
      const h=diagnosticar(s,a),g=gravedadDe(h);
      const plan=planRecursos(s,a,{gravedad:g,horas:h,inicio:finRev,sinDiagnostico:true,ocupadosExtra:(i,f)=>planes.filter(x=>x.ini<f&&x.fin>i).reduce((n,x)=>n+x.internos,0)});
      const rep=fasesCorrectiva(a,{ini:finRev,plan});fases.push(...rep);
      hasta=fases.at(-1).fin;
      const fTec=rep.find(x=>x.fase==='PRUEBAS_TECNICAS')||rep.at(-2);tec[k]=fTec.fin;planes.push({ini:finRev,fin:fTec.fin,internos:plan.internos});
      agendar(s,finRev,'MAQ_HALLAZGO',{activo:a.id,lote:l.id,horas:h,plan,fases:rep,gravedad:g});
      resumen.push(`${a.nombre}: problema, reparación ${duracionTexto(h*60)}${plan.esperaMin?` tras ${duracionTexto(plan.esperaMin)} de espera de recursos`:''}`);
    }else{
      fases.push({fase:'LIBERACION_SANITARIA',ini:finRev,fin:finRev+CALIDAD_CFG.liberacionSanitariaMin});hasta=finRev+CALIDAD_CFG.liberacionSanitariaMin;tec[k]=finRev;
      resumen.push(`${a.nombre}: sin problema, liberación sanitaria ${duracionTexto(CALIDAD_CFG.liberacionSanitariaMin)}`);
    }
    a.intervencion={origen:'BLOQUEO_LOTE',causa:`Revisión por el bloqueo del lote ${l.id}`,gravedad:null,desde:ini,hasta,fases,lote:l.id,problema:conProblema,ot:null};
    agendar(s,hasta,'MAQ_LISTA',{activo:a.id,desde:ini});
  }
  registrar(s,{agente:'QM',para:'A0',nivel:'alerta',actor:ACTOR,titulo:`Bloqueo directo del lote ${l.id}`,detalle:`${ruta.length} máquina(s) revisadas: ${resumen.join('; ')||'ninguna en su ruta'}. El lote seguirá bloqueado aunque las máquinas estén bien.`,
    regla:'CAL-08 Un bloqueo directo revisa todas las máquinas de la ruta; las con problema se reparan y todas se liberan sanitariamente.',
    datos:[['Máquinas con problema',n,'Sorteo de calidad'],['Máquinas revisadas',ruta.length,'Calidad']]});
  revisarBloqueo(s,l,`Bloqueo del lote ${l.id}`);
  return {ok:true,lote:l.id,maquinasConProblema:n,revisadas:ruta.map(a=>a.id),mensaje:`Se bloquea el lote ${l.id}: inspección extraordinaria y revisión de ${ruta.length} máquina(s).`};
}
function elegirLote(s,lista){return lista[Math.floor(elegir(s,{a:1}).u*lista.length)%lista.length];}
alLlegar('MAQ_HALLAZGO',(s,ev)=>{
  const a=activoDe(s,ev.activo);if(!a)return;
  const ot=abrirCorrectiva(s,a,{horas:ev.horas,causa:`Hallazgo en la revisión del lote ${ev.lote}`,desde:absDe(s),origen:'CALIDAD',plan:ev.plan,fases:ev.fases,gravedad:ev.gravedad});
  if(a.intervencion)a.intervencion.ot=ot.id;
  registrar(s,{agente:'PM',para:'QM',nivel:'alerta',actor:'Agente de Mantenimiento',titulo:`Orden correctiva ${ot.id}: ${a.nombre}`,detalle:`Diagnóstico por el lote ${ev.lote}: ${duracionTexto(ev.horas*60)} de reparación (${gravedadDe(ev.horas).toLowerCase()}).`,
    regla:'MAN-02 La falla abre una orden correctiva de inmediato; Mantenimiento estima la duración con su historial.',datos:[['Orden',ot.id,'PM'],['Duración',duracionTexto(ev.horas*60),'PM']]});
});

// ---------- Vista de calidad ----------
export function vistaCalidad(s){
  const ahora=absDe(s);
  const lotes=s.lotes.filter(l=>l.cajas>0&&(l.estado==='EN_INSPECCION'||l.estado==='RETENIDO'||l.fase==='RECEPCION')).map(l=>{
    const q=Q(l),p=producto(s,l.producto);
    const fin=l.fase==='INSPECCION'?q.inspHasta:q.evalAbs,ini=l.fase==='INSPECCION'?q.inspDesde:l.recibido;
    return {id:l.id,producto:l.producto,corto:p.corto,cajas:l.cajas,estado:l.estado,fase:l.fase||(l.estado==='RETENIDO'?'BLOQUEADO':null),ruta:l.fase?q.ruta:null,
      desde:ini??null,hasta:fin??null,progreso:fin&&ini!=null&&fin>ini?Math.max(0,Math.min(1,(ahora-ini)/(fin-ini))):null,
      causas:q.causas.map(c=>({escenario:c.escenario,detalle:c.detalle})),previsto:l.fase==='INSPECCION'?q.previsto:null,maquinas:l.maquinas||[]};
  });
  const maquinas=s.activos.filter(a=>a.intervencion).map(a=>({id:a.id,nombre:a.nombre,linea:a.linea,origen:a.intervencion.origen,causa:a.intervencion.causa,gravedad:a.intervencion.gravedad,lote:a.intervencion.lote,hasta:a.intervencion.hasta,
    fase:(a.intervencion.fases.find(f=>ahora>=f.ini&&ahora<f.fin)||a.intervencion.fases.find(f=>ahora<f.ini)||a.intervencion.fases.at(-1)).fase,fases:a.intervencion.fases}));
  return {lotes,maquinas,registro:(s.calidadLog||[]).slice(-40).reverse(),config:CALIDAD_CFG};
}
