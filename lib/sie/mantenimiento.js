// PM/EAM · Gestión de activos. Mantenimiento decide solo (sin autorizaciones de rutina):
//   · Horas de uso acumuladas por máquina, tomadas de lo que realmente produjo cada orden.
//   · Preventivo por horas de funcionamiento, con técnicos disponibles, repuestos y el programa de producción.
//   · Condición: sensores IoT simulados con rangos normal, advertencia y crítico. Nada falla por sí solo: las anomalías las provoca el usuario.
//   · Correctivo: severidad, diagnóstico, espera de recursos (técnicos externos, repuestos), reparación, pruebas técnicas y liberación sanitaria de Calidad.
// Los estados técnico, sanitario y de utilización se mantienen separados. MTBF y MTTR se calculan solo con lo observado; sin historial suficiente se muestra la referencia.
import {registrar,siguienteId,exigir,sumarDias,siguienteHabil,esHabil,fd,dinero,soles,suma,activoDe} from './base.js';
import {absDe,absDeFecha,fechaDeAbs,hhmm,duracionTexto,horaAbs,INICIO_TURNO,MIN_DIA} from './reloj.js';
import {agendar,alLlegar,wes} from './wes.js';
import {elegir} from './azar.js';
import {FAMILIAS,SEVERIDADES,gravedadDeHoras,SANITARIA,CONDICION,DETERIORO,REEMPLAZO,MANT_CFG,EXTERNOS,PERSONAL_CFG} from './planta_cfg.js';
import {contratar} from './terceros.js';
import {registrarContratoExterno} from './recursos_ext.js';
import {ganchosPlan} from './planeamiento.js';
import {revisarCompromisos} from './cambios.js';

export const AUTO_MANT='Agente de Mantenimiento';
const r2=n=>Math.round(n*100)/100;
const ABIERTA=o=>o.estado==='PROGRAMADA';

// ---------- Estado ----------
export function mant(s){
  return s.mant||(s.mant={ultimo:null,uso:{},hist:{},anom:{},evals:{},repuestos:{},sanitarias:[],iot:{},reemplazos:[],inversiones:[],vot:[],n:0});
}
export const refDe=a=>FAMILIAS[a.familia];
export const contactoConProducto=a=>!MANT_CFG.sinContactoConProducto.includes(a.slot||a.id);
export const componentesDe=a=>MANT_CFG.componentes[a.familia]||['Componente principal'];

// Liberación sanitaria de una máquina tras una intervención: 15 min de revisión + 45 de limpieza (si corresponde) + 15 de verificación final.
export function sanitariaMin(a,{limpieza=null}={}){
  const conLimpieza=limpieza===null?contactoConProducto(a):limpieza;
  const limp=conLimpieza?(SANITARIA.cipMin[a.slot||a.id]??SANITARIA.porFamilia[a.familia]??SANITARIA.limpiezaAdicionalMin):0;
  return {revision:SANITARIA.revisionInicialMin,limpieza:limp,verificacion:SANITARIA.verificacionFinalMin,total:SANITARIA.revisionInicialMin+limp+SANITARIA.verificacionFinalMin};
}

// ---------- Horas de funcionamiento ----------
// Se suman a partir de lo que cada máquina realmente procesó (los tramos de producción de las órdenes), no de un calendario teórico.
export function acumularHoras(s){
  const M=mant(s),ahora=absDe(s);
  if(M.ultimo==null){M.ultimo=ahora;M.inicio=ahora;return false;}
  if(ahora<=M.ultimo)return false;
  const k=ganchosPlan.calendarioMaquinas(s,{desde:M.ultimo,dias:Math.ceil((ahora-M.ultimo)/MIN_DIA)+1});
  let cambio=false;
  for(const f of k.filas){
    const a=s.activos.find(x=>x.id===f.id);if(!a)continue;
    for(const b of f.barras.filter(x=>x.tipo==='PRODUCCION'||x.tipo==='INTERRUMPIDA')){
      let i=Math.max(b.ini,M.ultimo);const e=Math.min(b.fin,ahora);
      while(i<e){                                                  // se reparte por día para poder graficar el uso
        const finDia=(Math.floor(i/MIN_DIA)+1)*MIN_DIA,tramo=Math.min(e,finDia)-i,h=tramo/60;
        a.horasOperacion=r2((a.horasOperacion||0)+h);a.horasDesdePrev=r2((a.horasDesdePrev||0)+h);
        const dia=fechaDeAbs(s,i),u=M.uso[a.id]||(M.uso[a.id]={});u[dia]=r2((u[dia]||0)+h);cambio=true;i+=tramo;
      }
    }
  }
  M.ultimo=ahora;
  return cambio;
}
// Horas que cada máquina usará en los próximos días según las órdenes programadas.
export function usoPrevisto(s,{dias=14}={}){
  const k=ganchosPlan.calendarioMaquinas(s,{dias}),res={};
  for(const f of k.filas){
    const porDia={};
    for(const b of f.barras.filter(x=>x.tipo==='PRODUCCION')){
      let i=Math.max(b.ini,absDe(s));
      while(i<b.fin){const fin=(Math.floor(i/MIN_DIA)+1)*MIN_DIA,t=Math.min(b.fin,fin)-i,d=fechaDeAbs(s,i);porDia[d]=(porDia[d]||0)+t/60;i+=t;}
    }
    res[f.id]=porDia;
  }
  return res;
}
// Fecha estimada en que una máquina alcanzará su intervalo de preventivo, con las órdenes ya programadas.
export function proximoPreventivoEstimado(s,a,uso=null){
  const faltan=Math.max(0,a.intervaloHoras-(a.horasDesdePrev||0));
  if(faltan<=0)return s.hoy;
  const u=(uso||usoPrevisto(s,{dias:30}))[a.id]||{};
  let acum=0;
  for(let d=0;d<=30;d++){const f=sumarDias(s.hoy,d);acum+=u[f]||0;if(acum>=faltan)return f;}
  return null;                                                      // más allá del horizonte de las órdenes programadas
}

// ---------- Técnicos y recursos ----------
// Los técnicos propios también atienden la flota: las órdenes de vehículos (M.vot) cuentan igual que las de las máquinas.
export const tecnicosOcupados=(s,desde,hasta)=>[...s.ordenesTrabajo,...(mant(s).vot||[])].filter(o=>(o.estado==='PROGRAMADA'||o.estado==='EN_CURSO')&&o.tecnicos&&(o.ventana?.[0]??o.iniAbs??0)<hasta&&(o.ventana?.[1]??o.finAbs??0)>desde).reduce((t,o)=>t+(o.tecnicos.internos||0),0);
const pagarExterno=(s,{tarifa,cantidad,precio,motivo,detalle})=>contratar(s,{tarifa,cantidad,agente:'PM',motivo,detalle,precio});

// Decide qué recursos necesita una reparación y cuánto se tarda en conseguirlos. Todo queda en la orden para que Planeamiento vea la indisponibilidad completa.
export function planRecursos(s,a,{gravedad,horas,inicio,sinDiagnostico=false,ocupadosExtra=null}){
  const sev=SEVERIDADES.find(x=>x.id===gravedad),diag=sinDiagnostico?0:sev.diagnosticoMin,necesarios=MANT_CFG.tecnicosPorGravedad[gravedad];
  const ocupados=tecnicosOcupados(s,inicio,inicio+(diag+horas*60))+(ocupadosExtra?ocupadosExtra(inicio,inicio+diag+horas*60):0);
  let internos=Math.min(Math.max(0,MANT_CFG.tecnicosInternos-ocupados),necesarios),faltan=necesarios-internos,espera=0,costoExterno=0;
  const externos=[],notas=[];
  // Repuesto: las fallas leves y moderadas usan stock propio; las graves o críticas, y todo lo que no tenga stock, se piden a Abastecimiento.
  const M=mant(s),stock=M.repuestos[a.familia]??MANT_CFG.stockRepuestos,especial=MANT_CFG.repuestoEspecial.includes(gravedad);
  const costoRep=dinero((a.costoReposicion||0)*MANT_CFG.repuestoPct[gravedad]);
  const repuesto=!especial&&stock>0?{fuente:'STOCK',costo:costoRep,esperaMin:0}:{fuente:'COMPRA',costo:costoRep,esperaMin:EXTERNOS.repuestos.plazoH*60};
  for(const e of [...EXTERNOS.tecnicos].sort((x,y)=>x.tarifaHora-y.tarifaHora)){
    if(faltan<=0)break;
    const usar=Math.min(e.capacidad,faltan),costo=dinero(usar*e.tarifaHora*(horas+diag/60));
    externos.push({id:e.id,nombre:e.nombre,tecnicos:usar,movilizacionMin:e.movilizacionMin,tarifaHora:e.tarifaHora,costo});
    espera=Math.max(espera,e.movilizacionMin);costoExterno+=costo;faltan-=usar;
  }
  if(repuesto.fuente==='COMPRA')espera=Math.max(espera,repuesto.esperaMin);
  // Facultad económica de Mantenimiento: lo que supera el tope no se contrata; se trabaja con lo propio y un repuesto reacondicionado.
  let sinPresupuesto=false;
  if(costoExterno+(repuesto.fuente==='COMPRA'?repuesto.costo:0)>MANT_CFG.autoMax){
    sinPresupuesto=true;externos.length=0;costoExterno=0;faltan=necesarios-internos;espera=0;
    if(repuesto.fuente==='COMPRA'){repuesto.esperaMin=MANT_CFG.reacondicionadoH*60;repuesto.costo=dinero(costoRep*0.5);repuesto.reacondicionado=true;espera=repuesto.esperaMin;}
    notas.push(`El gasto externo superaba ${soles(MANT_CFG.autoMax)}: se trabaja con técnicos propios${repuesto.reacondicionado?' y un repuesto reacondicionado':''}.`);
  }
  let reparMin=Math.round(horas*60);
  const dispuestos=internos+externos.reduce((t,e)=>t+e.tecnicos,0);
  if(dispuestos===0){internos=1;espera=Math.max(espera,240);notas.push('No hay técnicos libres: se espera a que se libere uno propio.');}
  else if(dispuestos<necesarios){reparMin=Math.round(reparMin*necesarios/dispuestos);notas.push(`Faltan ${necesarios-dispuestos} técnico(s): la reparación avanza con los disponibles y se alarga.`);}
  espera=Math.max(0,espera-diag);                                    // el pedido de recursos corre mientras se diagnostica
  const costoRepFinal=repuesto.costo,manoObra=dinero(Math.max(internos,1)*MANT_CFG.tecnicoHora*(reparMin/60+diag/60));
  return {gravedad,diagMin:diag,esperaMin:Math.round(espera),reparMin,pruebasMin:MANT_CFG.pruebasTecnicasMin,tecnicosNecesarios:necesarios,internos,externos,repuesto,
    costos:{manoObra,externos:dinero(costoExterno),repuestos:costoRepFinal,total:dinero(manoObra+costoExterno+costoRepFinal)},sinPresupuesto,notas};
}
// Registra los gastos externos y el consumo de repuestos de un plan ya aceptado.
export function ejecutarCompras(s,a,plan,{ot,causa}){
  const M=mant(s);
  for(const e of plan.externos){
    const g=pagarExterno(s,{tarifa:'TECNICO_EXT',cantidad:dinero(e.tecnicos*(plan.reparMin/60+plan.diagMin/60)),precio:e.tarifaHora,motivo:`${ot}: refuerzo técnico por ${causa}`,detalle:`${e.nombre}: ${e.tecnicos} técnico(s), movilización ${duracionTexto(e.movilizacionMin)}.`});
    const ini=absDe(s)+e.movilizacionMin;
    registrarContratoExterno(s,{recurso:'EXT-TEC',unidades:e.tecnicos,desdeAbs:ini,hastaAbs:ini+plan.reparMin,gasto:g,agente:'PM',motivo:`${ot}: refuerzo técnico por ${causa}`,ref:ot});
  }
  if(plan.repuesto.fuente==='STOCK'){
    M.repuestos[a.familia]=(M.repuestos[a.familia]??MANT_CFG.stockRepuestos)-1;
    agendar(s,absDe(s)+EXTERNOS.repuestos.plazoH*60,'REPUESTO_REPUESTO',{familia:a.familia});
  }else{
    const g=pagarExterno(s,{tarifa:'REPUESTO',cantidad:1,precio:plan.repuesto.costo,motivo:`${ot}: repuesto para ${a.nombre}`,detalle:`Abastecimiento lo consigue en ${duracionTexto(plan.repuesto.esperaMin)}.`});
    const ini=absDe(s)+Math.max(1,plan.repuesto.esperaMin);
    registrarContratoExterno(s,{recurso:'EXT-REP',unidades:1,desdeAbs:ini,hastaAbs:ini+1,gasto:g,agente:'PM',motivo:`${ot}: repuesto para ${a.nombre}`,ref:ot});
  }
}
alLlegar('REPUESTO_REPUESTO',(s,ev)=>{const M=mant(s);M.repuestos[ev.familia]=(M.repuestos[ev.familia]??MANT_CFG.stockRepuestos)+1;});

// ---------- Fases de una intervención ----------
// Cada fase es un tramo del reloj global: así la máquina aparece en el calendario y Planeamiento ve cuándo recupera su capacidad.
export function fasesCorrectiva(a,{ini,plan,limpieza=null}){
  const san=sanitariaMin(a,{limpieza}),f=[];let t=ini;
  const push=(fase,min)=>{if(min>0){f.push({fase,ini:t,fin:t+min});t+=min;}};
  push('DIAGNOSTICO',plan.diagMin);push('ESPERA_RECURSOS',plan.esperaMin);push('REPARACION',plan.reparMin);push('PRUEBAS_TECNICAS',plan.pruebasMin);
  if(contactoConProducto(a))f.push({fase:'LIBERACION_SANITARIA',ini:t,fin:t+san.total,sanitaria:san});
  return f;
}
export function fasesPreventiva(a,{ini,horas}){
  const f=[{fase:'MANTENIMIENTO',ini,fin:ini+horas*60}];
  if(contactoConProducto(a)){const san=sanitariaMin(a);f.push({fase:'LIBERACION_SANITARIA',ini:f[0].fin,fin:f[0].fin+san.total,sanitaria:san});}
  return f;
}
// Minutos totales de indisponibilidad que ve Planeamiento.
export const indisponibilidadMin=fases=>fases.length?fases.at(-1).fin-fases[0].ini:0;

// ---------- Historial y costos ----------
export function registrarHistoria(s,a,h){
  const M=mant(s),lista=M.hist[a.id]||(M.hist[a.id]=[]);
  const r={id:`HIS-${String(++M.n).padStart(4,'0')}`,activo:a.id,fecha:s.hoy,...h};
  lista.push(r);a.costosAcumulados=dinero((a.costosAcumulados||0)+(h.costo?.total||0));
  return r;
}

// ---------- Utilidades ----------
const hash=str=>{let h=2166136261;for(const c of String(str)){h^=c.charCodeAt(0);h=Math.imul(h,16777619);}return h>>>0;};
const ruido=clave=>((hash(clave)%2001)/1000)-1;                    // -1 … 1, siempre igual para la misma clave (leer sensores no altera el azar)
const r1=n=>Math.round(n*10)/10;
const lineasDe=a=>a.lineas||(a.linea?[a.linea]:[]);
export const componenteDe=(a,clave)=>{const c=componentesDe(a);return c[hash(`${a.id}|${clave}`)%c.length];};

// Cuántas horas de cada día de turno quedan sin la máquina. Así la capacidad de cada fecha se descuenta con lo que realmente se pierde ese día.
export function paradasPorDia(s,{desde,hasta}){
  const turno=(s.lineas[0]?.turnoHoras||8)*60,res=[];
  let d=fechaDeAbs(s,desde);
  while(absDeFecha(s,d,0)<hasta){
    const ini=absDeFecha(s,d,INICIO_TURNO),o=Math.max(0,Math.min(ini+turno,hasta)-Math.max(ini,desde));
    if(o>0)res.push({fecha:d,horas:r2(o/60)});
    d=sumarDias(d,1);
  }
  return res;
}

// ---------- Orden correctiva ----------
export function crearOrdenCorrectiva(s,a,{plan,fases,horas,gravedad,causa,origen,desde,hasta}){
  const aviso=siguienteId(s,'AVI'),pruebas=fases.find(f=>f.fase==='PRUEBAS_TECNICAS'),tecnicas=fases.filter(f=>f.fase!=='LIBERACION_SANITARIA'&&f.fase!=='REVISION');
  const finTec=(pruebas||tecnicas.at(-1)).fin,ext=plan.externos.reduce((t,e)=>t+e.tecnicos,0);
  const ot={id:siguienteId(s,'OT'),activo:a.id,tipo:'CORRECTIVA',estado:'PROGRAMADA',fecha:fechaDeAbs(s,desde),horas,aviso,tecnico:`${plan.internos} interno(s)${ext?` y ${ext} externo(s)`:''}`,
    repuesto:plan.repuesto.fuente==='STOCK'?'Stock propio':'Compra especial',origen:`Aviso ${aviso}: ${causa}`,iniAbs:desde,finAbs:finTec,auto:true,origenAuto:origen,gravedad,plan,
    fases:tecnicas,ventana:[desde,hasta],tecnicos:{internos:plan.internos,externos:ext},costos:plan.costos,componente:componenteDe(a,aviso)};
  s.ordenesTrabajo.push(ot);
  for(const l of lineasDe(a))for(const p of paradasPorDia(s,{desde,hasta}))
    s.paradas.push({id:siguienteId(s,'PAR'),linea:l,activo:a.id,fecha:p.fecha,horas:p.horas,tipo:'NO_PLANIFICADA',estado:'REAL',motivo:causa,ot:ot.id});
  a.fallas+=1;a.horasReparacion=r2((a.horasReparacion||0)+horas);
  ejecutarCompras(s,a,plan,{ot:ot.id,causa});
  agendar(s,finTec,'OT_FIN',{ot:ot.id});
  return ot;
}
// Una falla de una máquina: Mantenimiento decide técnicos, repuestos y plazos; la intervención del reloj la crea Calidad al llegar el evento.
export function abrirFalla(s,a,{horas,gravedad=null,causa,origen='SIMULACION',desde=null,componente=null,evaluar=true}){
  const g=gravedad||gravedadDeHoras(horas),ini=desde??absDe(s);
  const plan=planRecursos(s,a,{gravedad:g,horas,inicio:ini}),fases=fasesCorrectiva(a,{ini,plan}),hasta=fases.at(-1).fin;
  const ot=crearOrdenCorrectiva(s,a,{plan,fases,horas,gravedad:g,causa,origen,desde:ini,hasta});
  if(componente)ot.componente=componente;
  agendar(s,ini,'FALLA_MAQUINA',{activo:a.id,horas:r2((hasta-ini)/60),repar:horas,ot:ot.id,causa,fases,gravedad:g,hasta,origen});
  if(evaluar&&plan.costos.total>=a.costoReposicion*DETERIORO.reparacionSobreReposicion)
    evaluarReemplazo(s,a,[`La reparación estimada (${soles(plan.costos.total)}) supera el ${Math.round(DETERIORO.reparacionSobreReposicion*100)} % del costo de reposición`]);
  return ot;
}

// ---------- Preventivo por horas ----------
const preventivaAbierta=(s,a)=>s.ordenesTrabajo.find(o=>o.activo===a.id&&o.tipo==='PREVENTIVA'&&o.estado==='PROGRAMADA');
export function programarPreventiva(s,a,{motivo,urgente=false}={}){
  if(preventivaAbierta(s,a))return null;
  const uso=usoPrevisto(s,{dias:35}),lim=proximoPreventivoEstimado(s,a,uso)||sumarDias(s.hoy,14);
  const san=contactoConProducto(a)?sanitariaMin(a).total:0,horasTot=a.horasPrev+san/60;
  const cupo=d=>s.ordenesTrabajo.filter(o=>o.tipo==='PREVENTIVA'&&o.estado==='PROGRAMADA'&&o.fecha===d).length;
  const dias=[];
  for(let i=1;i<=35;i++){const d=sumarDias(s.hoy,i);if(esHabil(d)&&cupo(d)<PERSONAL_CFG.paradasPreventivasPorDia)dias.push({d,uso:(uso[a.id]||{})[d]||0});}
  if(!dias.length)return null;
  let elegido;
  if(urgente)elegido=dias[0];
  else{
    const validos=dias.filter(x=>x.d<=lim),libres=validos.filter(x=>x.uso===0);
    elegido=libres[0]||[...validos].sort((x,y)=>x.uso-y.uso||x.d.localeCompare(y.d))[0]||dias[0];
  }
  const fecha=elegido.d,ini=absDeFecha(s,fecha,INICIO_TURNO);
  const ot={id:siguienteId(s,'OT'),activo:a.id,tipo:'PREVENTIVA',estado:'PROGRAMADA',fecha,horas:a.horasPrev,tecnico:'Técnico de turno',repuesto:'Kit de mantenimiento',origen:motivo,
    porHoras:true,sanitariaMin:san,horasAlProgramar:r1(a.horasDesdePrev||0),ventana:[ini,ini+horasTot*60],tecnicos:{internos:1,externos:0},agendada:true};
  s.ordenesTrabajo.push(ot);
  for(const l of lineasDe(a))for(const p of paradasPorDia(s,{desde:ini,hasta:ini+horasTot*60}))
    s.paradas.push({id:siguienteId(s,'PAR'),linea:l,activo:a.id,fecha:p.fecha,horas:p.horas,tipo:'PREVENTIVA',estado:'PLANIFICADA',motivo,ot:ot.id});
  agendar(s,ini,'PREV_INICIO',{ot:ot.id,fecha});
  const ref=refDe(a);
  registrar(s,{agente:'PM',para:'A2',nivel:'ejecuta',actor:AUTO_MANT,titulo:`Programa el preventivo de ${a.nombre}: ${fd(s,fecha)}, ${duracionTexto(horasTot*60)}`,detalle:`${ot.id}. ${motivo}. ${elegido.uso===0?'Se elige un día sin producción en esta máquina.':'No hay un día libre antes del límite: se elige el de menor uso.'}`,
    regla:'MAN-01 El preventivo se programa por horas de funcionamiento, con técnico disponible y evitando la producción.',
    datos:[['Intervalo',`${a.intervaloHoras} h de funcionamiento`,'PM'],['Horas desde el último',`${r1(a.horasDesdePrev||0)} h`,'PM'],['Duración',`${duracionTexto(a.horasPrev*60)}${san?` + ${duracionTexto(san)} de liberación sanitaria`:''}`,'PM'],
      ['Uso previsto ese día',`${r1(elegido.uso)} h`,'Planeamiento'],['Efecto en la capacidad',lineasDe(a).length?`−${r1(horasTot)} h en ${lineasDe(a).join(', ')}`:'No toca una línea','PP']]});
  revisarCompromisos(s,'Se programó un mantenimiento preventivo');
  return ot;
}
// Mueve un preventivo ya programado a la primera fecha posible (cuando un sensor advierte).
export function adelantarPreventiva(s,a,{motivo}){
  const ot=preventivaAbierta(s,a);
  if(!ot)return programarPreventiva(s,a,{motivo,urgente:true});
  const prox=siguienteHabil(sumarDias(s.hoy,1));
  if(ot.fecha<=prox)return ot;
  const ini=absDeFecha(s,prox,INICIO_TURNO),dur=ot.ventana[1]-ot.ventana[0];
  for(const p of s.paradas.filter(x=>x.ot===ot.id))p.estado='ANULADA';
  ot.fecha=prox;ot.ventana=[ini,ini+dur];ot.origen=`${ot.origen}; adelantado: ${motivo}`;
  for(const l of lineasDe(a))for(const p of paradasPorDia(s,{desde:ini,hasta:ini+dur}))s.paradas.push({id:siguienteId(s,'PAR'),linea:l,activo:a.id,fecha:p.fecha,horas:p.horas,tipo:'PREVENTIVA',estado:'PLANIFICADA',motivo,ot:ot.id});
  agendar(s,ini,'PREV_INICIO',{ot:ot.id,fecha:prox});
  registrar(s,{agente:'PM',para:'A2',nivel:'ejecuta',actor:AUTO_MANT,titulo:`Adelanta el preventivo de ${a.nombre} al ${fd(s,prox)}`,detalle:`${ot.id}. ${motivo}.`,regla:'MAN-06 Una advertencia de condición adelanta el preventivo dentro de las 24 horas hábiles.'});
  revisarCompromisos(s,'Se adelantó un mantenimiento preventivo');
  return ot;
}
// Arranca un preventivo en su fecha: la máquina se detiene, se mantiene y pasa por la liberación sanitaria.
export function iniciarPreventiva(s,idOT,fecha=null){
  const ot=s.ordenesTrabajo.find(o=>o.id===idOT);
  if(!ot||ot.estado!=='PROGRAMADA'||ot.iniciada||(fecha&&ot.fecha!==fecha))return false;
  const a=activoDe(s,ot.activo);if(!a)return false;
  const ahora=absDe(s),deseado=Math.max(ahora,absDeFecha(s,ot.fecha,INICIO_TURNO));
  const enCurso=s.plan.some(p=>!p.maquila&&p.iniciada&&p.estado==='PROGRAMADO'&&lineasDe(a).includes(p.linea));
  const bloqueo=a.intervencion&&ahora<a.intervencion.hasta?a.intervencion.hasta:enCurso?ahora+60:null;
  if(bloqueo!==null){                                              // la máquina está ocupada: el preventivo espera su turno
    ot.postergada=(ot.postergada||0)+1;
    agendar(s,bloqueo+1,'PREV_INICIO',{ot:ot.id,fecha:ot.fecha});
    return false;
  }
  const fases=fasesPreventiva(a,{ini:deseado,horas:ot.horas}),hasta=fases.at(-1).fin;
  a.intervencion={origen:'PREVENTIVO',causa:`Mantenimiento preventivo ${ot.id}`,gravedad:null,desde:deseado,hasta,fases,lote:null,ot:ot.id};
  ot.iniciada=true;ot.iniAbs=deseado;ot.finAbs=fases[0].fin;ot.ventana=[deseado,hasta];ot.fases=[fases[0]];
  agendar(s,ot.finAbs,'OT_FIN',{ot:ot.id});agendar(s,hasta,'MAQ_LISTA',{activo:a.id,desde:deseado});
  registrar(s,{agente:'PM',para:'QM',nivel:'ejecuta',actor:AUTO_MANT,titulo:`Inicia el preventivo ${ot.id}: ${a.nombre}`,detalle:`Mantenimiento hasta ${hhmm(fases[0].fin)} y liberación sanitaria hasta ${hhmm(hasta)}.`,
    regla:'MAN-01 El equipo no vuelve a producir hasta terminar el mantenimiento y la liberación sanitaria.'});
  return true;
}
alLlegar('PREV_INICIO',(s,ev)=>{iniciarPreventiva(s,ev.ot,ev.fecha);});

// Estima cuándo toca el próximo preventivo y mantiene la fecha visible de cada máquina.
function actualizarProximos(s){
  const uso=usoPrevisto(s,{dias:30});
  for(const a of s.activos){
    const est=proximoPreventivoEstimado(s,a,uso),faltan=Math.max(0,a.intervaloHoras-(a.horasDesdePrev||0)),dias=Math.max(1,Math.ceil(faltan/8));
    a.proximoPreventivo=est||sumarDias(s.hoy,dias);a.proximoPor=est?'PROGRAMA':'REFERENCIA';
  }
}
// Se ejecuta en cada ciclo del orquestador: suma horas, programa los preventivos que se acercan y arranca los que ya tienen fecha.
export function mantenimientoPorHoras(s){
  let cambio=acumularHoras(s);
  const uso=usoPrevisto(s,{dias:30}),horizonte=sumarDias(s.hoy,s.politicas.horizontePreventivoDias||7);
  for(const a of s.activos){
    if(preventivaAbierta(s,a)||a.intervencion)continue;
    const lim=proximoPreventivoEstimado(s,a,uso),faltan=a.intervaloHoras-(a.horasDesdePrev||0);
    if(M_anom(s,a))continue;                                     // una anomalía de sensor tiene su propia respuesta
    const toca=faltan<=0||(lim&&lim<=horizonte);
    if(toca&&programarPreventiva(s,a,{motivo:faltan<=0?`Se cumplieron las ${a.intervaloHoras} h de funcionamiento`:`Faltan ${r1(Math.max(0,faltan))} h para las ${a.intervaloHoras} h de funcionamiento`}))cambio=true;
  }
  // Órdenes preventivas que ya existían sin su arranque programado (datos iniciales): quedan en la agenda.
  for(const ot of s.ordenesTrabajo.filter(o=>o.tipo==='PREVENTIVA'&&o.estado==='PROGRAMADA'&&!o.agendada)){
    const a=activoDe(s,ot.activo);if(!a)continue;
    ot.agendada=true;ot.horasAlProgramar=r1(a.horasDesdePrev||0);ot.sanitariaMin=contactoConProducto(a)?sanitariaMin(a).total:0;
    const ini=absDeFecha(s,ot.fecha,INICIO_TURNO);
    if(ini<=absDe(s)){if(iniciarPreventiva(s,ot.id))cambio=true;}else agendar(s,ini,'PREV_INICIO',{ot:ot.id,fecha:ot.fecha});
  }
  actualizarProximos(s);
  return cambio;
}
const M_anom=(s,a)=>!!mant(s).anom[a.id];

// ---------- Condición: sensores IoT simulados ----------
export function lecturas(s,a){
  const M=mant(s),prog=Math.min(1.2,(a.horasDesdePrev||0)/Math.max(1,a.intervaloHoras)),an=M.anom[a.id],hora=Math.floor(absDe(s)/60);
  return (a.sensores||[]).map((sn,i)=>{
    const {nombre,unidad,base,aviso,critico}=sn,span=aviso-base;
    let v=base+span*(0.25+0.4*Math.min(1,prog))+span*0.08*ruido(`${a.id}|${nombre}|${hora}`);
    if(an&&an.sensor===i)v=an.nivel==='CRITICO'?critico+(critico-aviso)*0.08:aviso+(critico-aviso)*0.35;
    const dir=Math.sign(critico-base)||1,estado=dir*(v-critico)>=0?'CRITICO':dir*(v-aviso)>=0?'ADVERTENCIA':'NORMAL';
    return {i,nombre,unidad,valor:Math.round(v*100)/100,base,aviso,critico,estado,pct:Math.max(0,Math.min(1.2,(v-base)/(critico-base)))};
  });
}
export function estadoCondicion(s,a){
  const L=lecturas(s,a);
  return L.some(x=>x.estado==='CRITICO')?'CRITICO':L.some(x=>x.estado==='ADVERTENCIA')?'ADVERTENCIA':'NORMAL';
}
export function provocarAnomalia(s,{activo,sensor=0,nivel='ADVERTENCIA'},{actor}={}){
  const a=activoDe(s,activo);exigir(a,'Activo no encontrado.',{status:404});
  exigir(['ADVERTENCIA','CRITICO'].includes(nivel),'El nivel debe ser ADVERTENCIA o CRITICO.');
  const M=mant(s),i=Number.isInteger(Number(sensor))?Number(sensor):0;
  exigir(a.sensores?.[i],'Esa máquina no tiene ese sensor.');
  exigir(!M.anom[a.id],`${a.nombre} ya tiene una anomalía en curso.`,{regla:'Una anomalía a la vez por máquina'});
  exigir(!a.intervencion||absDe(s)>=a.intervencion.hasta,`${a.nombre} está en intervención.`);
  M.anom[a.id]={sensor:i,nivel,desde:absDe(s),fecha:s.hoy,actor:actor||'Simulación'};
  agendar(s,absDe(s),'SENSOR_ANOMALIA',{activo:a.id,sensor:i,nivel});
  return {activo:a.id,sensor:a.sensores[i].nombre,nivel};
}
alLlegar('SENSOR_ANOMALIA',(s,ev)=>{
  const a=activoDe(s,ev.activo);if(!a)return;
  const M=mant(s),L=lecturas(s,a)[ev.sensor];if(!L||!M.anom[a.id])return;
  const txt=`${L.nombre}: ${L.valor} ${L.unidad} (normal hasta ${L.aviso}, crítico desde ${L.critico})`;
  if(ev.nivel==='ADVERTENCIA'){
    const ot=adelantarPreventiva(s,a,{motivo:`Sensor en advertencia: ${txt}`});
    M.tecnicas=M.tecnicas||[];
    M.tecnicas.push({id:`EVT-${String(M.tecnicas.length+1).padStart(3,'0')}`,activo:a.id,fecha:s.hoy,disparador:'SENSOR',sensor:L.nombre,lectura:L.valor,resultado:ot?`Preventivo ${ot.id} el ${ot.fecha}`:'Sin cupo de técnicos: se mantiene vigilancia'});
    registrar(s,{agente:'PM',para:'A2',nivel:'alerta',actor:AUTO_MANT,titulo:`Advertencia de condición en ${a.nombre}`,detalle:`${txt}. Evaluación técnica automática: ${ot?`preventivo ${ot.id} para el ${fd(s,ot.fecha)}`:'sin cupo, se vigila'}. Sigue produciendo hasta entonces.`,
      regla:'MAN-06 Advertencia: se evalúa y se programa una intervención; la máquina sigue operando.',datos:[['Sensor',L.nombre,'IoT (sintético)'],['Lectura',`${L.valor} ${L.unidad}`,'IoT (sintético)'],['Umbral de advertencia',`${L.aviso} ${L.unidad}`,'Configuración']]});
  }else{
    if(a.intervencion&&absDe(s)<a.intervencion.hasta||s.ordenesTrabajo.some(o=>o.activo===a.id&&o.tipo==='CORRECTIVA'&&o.estado==='PROGRAMADA')){
      registrar(s,{agente:'PM',para:'A2',nivel:'alerta',actor:AUTO_MANT,titulo:`Sensor crítico en ${a.nombre}, ya en intervención`,detalle:`${txt}. Se atiende dentro de la intervención en curso.`,regla:'MAN-07 Una máquina detenida no abre una segunda orden.'});
      return;
    }
    const g=elegir(s,Object.fromEntries(SEVERIDADES.map(x=>[x.id,x.prob]))),sev=SEVERIDADES.find(x=>x.id===g.clave),u=elegir(s,{a:1}).u;
    const horas=Math.round((sev.horas[0]+u*(sev.horas[1]-sev.horas[0]))*4)/4;
    registrar(s,{agente:'PM',para:'A2',nivel:'alerta',actor:AUTO_MANT,titulo:`Sensor crítico: se detiene ${a.nombre}`,detalle:`${txt}. Mantenimiento detiene el recurso y abre una orden por condición (${sev.id.toLowerCase()}).`,
      regla:'MAN-07 Condición crítica: se detiene el recurso afectado y se activa el procedimiento correctivo.',datos:[['Sensor',L.nombre,'IoT (sintético)'],['Lectura',`${L.valor} ${L.unidad}`,'IoT (sintético)'],['Gravedad',sev.id,'Sorteo registrado']]});
    abrirFalla(s,a,{horas,gravedad:sev.id,causa:`Sensor ${L.nombre} en nivel crítico`,origen:'CONDICION'});
  }
});
export function limpiarAnomalia(s,a){delete mant(s).anom[a.id];}

// ---------- Condiciones extraordinarias que provoca el usuario ----------
// Obsolescencia o ausencia de repuestos indispensables: activa la comparación de alternativas; no es una orden de compra.
export function marcarObsolescencia(s,a,{actor}={}){
  exigir(a,'Activo no encontrado.',{status:404});
  exigir(!a.obsoleto,`${a.nombre} ya está marcada como obsoleta.`);
  a.obsoleto=true;
  registrar(s,{agente:'PM',para:'A3',nivel:'alerta',actor:actor||AUTO_MANT,titulo:`${a.nombre}: sin repuestos indispensables`,detalle:'El fabricante dejó de proveer un repuesto indispensable. Mantenimiento compara conservar y reparar frente a reemplazar; la máquina sigue operando mientras sea segura.',
    regla:'MAN-09 La obsolescencia activa la comparación de alternativas; no constituye por sí sola una orden de compra.',datos:[['Máquina',a.id,'PM'],['Vida útil restante',`${Math.max(0,Math.round((referencias(a).vida-(a.edad||0))*10)/10)} años`,'Ficha']]});
  return evaluarReemplazo(s,a,['Obsolescencia o ausencia de repuestos indispensables']);
}
// Condición irreparable o incompatible con la seguridad: se bloquea de inmediato, no vuelve a servicio sin reemplazo y se compara reemplazar con las alternativas.
export function bloquearPorSeguridad(s,a,{motivo=null,actor}={}){
  exigir(a,'Activo no encontrado.',{status:404});
  exigir(!a.bloqueoSeguridad,`${a.nombre} ya está bloqueada por seguridad.`);
  const m=motivo||'Daño estructural que no permite recuperar una condición técnica segura';
  a.bloqueoSeguridad={desde:s.hoy,hora:hhmm(s.min??INICIO_TURNO),motivo:m,actor:actor||'Simulación'};
  const ot=abrirFalla(s,a,{horas:24,gravedad:'CRITICA',causa:`Condición insegura: ${m}`,origen:'SEGURIDAD',evaluar:false});
  registrar(s,{agente:'PM',para:'A2',nivel:'alerta',actor:AUTO_MANT,titulo:`${a.nombre} bloqueada por seguridad`,detalle:`${m}. Se detiene de inmediato y no vuelve a servicio mientras no exista una condición segura: se evalúa su reemplazo.`,
    regla:'MAN-11 Una condición irreparable o incompatible con la seguridad bloquea el activo de inmediato.',datos:[['Orden de evaluación',ot.id,'PM'],['Criticidad',a.criticidad,'PM']]});
  const evaluacion=evaluarReemplazo(s,a,[`Condición irreparable o incompatible con la seguridad: ${m}`],{forzar:true});
  return {ot,evaluacion};
}
// Fallas repetitivas: máquinas cuya última falla cerrada fue de un componente que ya falló dentro de las últimas 200 horas de funcionamiento.
export function candidatasRepetitiva(s){
  return s.activos.map(a=>{
    const corr=historiaDe(s,a,'CORRECTIVA'),u=corr.at(-1);
    if(!u||a.bloqueoSeguridad||s.ordenesTrabajo.some(o=>o.activo===a.id&&o.tipo==='CORRECTIVA'&&o.estado==='PROGRAMADA')||(a.intervencion&&absDe(s)<a.intervencion.hasta))return null;
    const previas=corr.filter(x=>x.componente===u.componente&&(a.horasOperacion||0)-(x.horasOp||0)<=DETERIORO.ventanaRepetitivasHoras).length;
    return previas?{a,componente:u.componente,previas}:null;
  }).filter(Boolean);
}

// Foto diaria de cada máquina para los gráficos de condición.
export function registrarIoT(s){
  const M=mant(s);
  for(const a of s.activos){
    const lista=M.iot[a.id]||(M.iot[a.id]=[]);
    if(lista.at(-1)?.fecha===s.hoy)continue;
    lista.push({fecha:s.hoy,horas:a.horasOperacion,desdePrev:r1(a.horasDesdePrev||0),sensores:Object.fromEntries(lecturas(s,a).map(l=>[l.nombre,l.valor])),uso:Math.round(a.condicion.valor/a.condicion.limite*100)});
    if(lista.length>420)lista.shift();
  }
}

// ---------- Cierre de órdenes: historial, costos y reinicio de contadores ----------
export function alCerrarOrden(s,a,ot){
  const M=mant(s);limpiarAnomalia(s,a);
  if(ot.tipo==='PREVENTIVA'){
    const kit=dinero((a.costoReposicion||0)*MANT_CFG.kitPreventivoPct),mano=dinero(MANT_CFG.tecnicoHora*ot.horas),costo={manoObra:mano,repuestos:kit,externos:0,total:dinero(mano+kit)};
    registrarHistoria(s,a,{tipo:'PREVENTIVA',ot:ot.id,causa:ot.origen,duracionH:ot.horas,sanitariaMin:ot.sanitariaMin||0,costo,horasOp:a.horasOperacion,desdePrev:r1(a.horasDesdePrev||0)});
    a.horasDesdePrev=0;a.ultimoPreventivo=ot.fecha;
    return;
  }
  const p=ot.plan||{};
  registrarHistoria(s,a,{tipo:'CORRECTIVA',ot:ot.id,gravedad:ot.gravedad||gravedadDeHoras(ot.horas),causa:ot.origen,origen:ot.origenAuto||'MANUAL',componente:ot.componente||componenteDe(a,ot.id),
    reparH:ot.horas,diagMin:p.diagMin||0,esperaMin:p.esperaMin||0,pruebasMin:p.pruebasMin||0,sanitariaMin:contactoConProducto(a)?sanitariaMin(a).total:0,costo:ot.costos||{total:0,manoObra:0,repuestos:0,externos:0},horasOp:a.horasOperacion,
    tecnicos:ot.tecnicos||null,externos:(p.externos||[]).map(e=>e.nombre),repuesto:p.repuesto?.fuente||null,inicio:ot.iniAbs,fin:ot.finAbs});
}

// ---------- Estadísticas por máquina ----------
export function referencias(a){
  const f=refDe(a),alta=a.criticidad>=40,baja=a.criticidad<=24;
  return {mtbf:Math.round(f.mtbf*(alta?1.1:baja?0.9:1)),mttr:r1(f.mttr*(alta?0.9:baja?1.1:1)),vida:f.vida,ajuste:alta?'Criticidad alta: referencia más exigente':baja?'Criticidad baja: referencia más flexible':'Criticidad media: referencia de la familia'};
}
export const historiaDe=(s,a,tipo=null)=>(mant(s).hist[a.id]||[]).filter(h=>!tipo||h.tipo===tipo);
const enVentana=(s,f,dias)=>f>=sumarDias(s.hoy,-dias)&&f<=s.hoy;
export function horasDeUso(s,a,{desde=null,hasta=null}={}){
  const u=mant(s).uso[a.id]||{};
  return r2(Object.entries(u).filter(([f])=>(!desde||f>=desde)&&(!hasta||f<=hasta)).reduce((t,[,h])=>t+h,0));
}
// Lo que cada máquina no pudo producir por culpa propia: solo cuentan las órdenes que ella misma interrumpió.
export function rendimientoDe(s,a,{desde=null,hasta=null}={}){
  let teorico=0,efectivo=0;
  for(const pl of s.plan.filter(x=>!x.maquila&&['TERMINADO','INTERRUMPIDA'].includes(x.estado)&&lineasDe(a).includes(x.linea))){
    const f=pl.finReal!=null?fechaDeAbs(s,pl.finReal):pl.fecha;
    if((desde&&f<desde)||(hasta&&f>hasta))continue;
    const plan=pl.estado==='INTERRUMPIDA'?(pl.incompleto?.planificadas??0):(pl.q??0);
    if(!plan)continue;
    teorico+=plan;efectivo+=pl.estado==='INTERRUMPIDA'&&pl.incompleto?.activo===a.id?(pl.incompleto.cajas||0):plan;
  }
  return teorico?{pct:Math.round(efectivo/teorico*1000)/10,efectivo,teorico}:{pct:null,efectivo:0,teorico:0};
}
export function intervencionesMin(s,a,{desde=null,hasta=null}={}){
  const h=historiaDe(s,a).filter(x=>(!desde||x.fecha>=desde)&&(!hasta||x.fecha<=hasta));
  let tecnica=0,sanitaria=0;
  for(const x of h){
    if(x.tipo==='CORRECTIVA')tecnica+=(x.diagMin||0)+(x.esperaMin||0)+(x.reparH||0)*60+(x.pruebasMin||0);
    else tecnica+=(x.duracionH||0)*60;
    sanitaria+=x.sanitariaMin||0;
  }
  return {tecnica,sanitaria};
}
export function estadisticas(s,a){
  const M=mant(s),ref=referencias(a),corr=historiaDe(s,a,'CORRECTIVA'),horas=a.horasOperacion||0,reps=corr.length;
  const horasRep=suma(corr,x=>x.reparH),mtbf=a.fallas>0?horas/a.fallas:null,mttr=reps?horasRep/reps:null;
  const suficiente=horas>=DETERIORO.horasMinimas&&reps>=DETERIORO.reparacionesMinimas;
  const inicio=M.inicio??absDe(s),considerado=Math.max(24,(absDe(s)-inicio)/60),im=intervencionesMin(s,a);
  const disp=Math.max(0,1-im.tecnica/60/considerado),dispOp=Math.max(0,1-(im.tecnica+im.sanitaria)/60/considerado);
  const rend=rendimientoDe(s,a);
  const costos=dinero(suma(historiaDe(s,a),x=>x.costo?.total));
  const reincidencias=Object.values(corr.reduce((m,x)=>{m[x.componente]=(m[x.componente]||0)+1;return m;},{})).filter(n=>n>1).length;
  return {id:a.id,referencia:{mtbf:ref.mtbf,mttr:ref.mttr,vidaAnios:ref.vida,ajuste:ref.ajuste},
    observado:{horas:r2(horas),fallas:a.fallas,reparaciones:reps,mtbf:mtbf===null?null:r1(mtbf),mttr:mttr===null?null:r2(mttr),suficiente,
      nota:suficiente?'Calculado con la actividad observada del simulador.':`Sin historial suficiente (hacen falta ${DETERIORO.horasMinimas} h y ${DETERIORO.reparacionesMinimas} reparaciones): se usa la referencia académica.`},
    disponibilidadTecnica:r1(disp*100),disponibilidadOperativa:r1(dispOp*100),rendimiento:rend.pct,
    horasParada:r2(im.tecnica/60),horasSanitarias:r2(im.sanitaria/60),intervenciones:historiaDe(s,a).length,reincidencias,costosAcumulados:costos,
    edad:a.edad,vidaAnios:ref.vida,horasAcumuladas:r2(horas),proximoMantenimiento:a.proximoPreventivo,horasHastaPreventivo:r1(Math.max(0,a.intervaloHoras-(a.horasDesdePrev||0))),
    costoReposicion:a.costoReposicion,consideradoH:r1(considerado)};
}

// Series para los gráficos: semanal, mensual, trimestral o anual.
export const PERIODOS={semana:{dias:7,n:12,texto:'Semanal'},mes:{dias:30,n:12,texto:'Mensual'},trimestre:{dias:91,n:8,texto:'Trimestral'},anio:{dias:365,n:5,texto:'Anual'}};
export function serieMaquina(s,a,periodo='semana'){
  const P=PERIODOS[periodo]||PERIODOS.semana,M=mant(s),corr=historiaDe(s,a,'CORRECTIVA'),todas=historiaDe(s,a),pts=[];
  const inicio=M.inicio!=null?fechaDeAbs(s,M.inicio):s.hoy;
  for(let k=P.n-1;k>=0;k--){
    const fin=sumarDias(s.hoy,-k*P.dias),ini=sumarDias(fin,-(P.dias-1));
    const tiene=fin>=inicio;                                       // antes de que existiera el simulador no se inventa nada
    const c=corr.filter(x=>x.fecha>=ini&&x.fecha<=fin),h=horasDeUso(s,a,{desde:ini,hasta:fin}),im=intervencionesMin(s,a,{desde:ini,hasta:fin});
    const tiempo=Math.max(24,(Math.min(absDeFecha(s,fin,MIN_DIA),absDe(s))-Math.max(absDeFecha(s,ini,0),M.inicio??0))/60);
    const costoAcum=dinero(suma(todas.filter(x=>x.fecha<=fin),x=>x.costo?.total));
    const iot=(M.iot[a.id]||[]).filter(x=>x.fecha>=ini&&x.fecha<=fin),rend=rendimientoDe(s,a,{desde:ini,hasta:fin});
    pts.push({fin,ini,etiqueta:fin.slice(5),horas:tiene?h:null,fallas:tiene?c.length:null,mtbf:tiene&&c.length?r1(h/c.length):null,mttr:tiene&&c.length?r2(suma(c,x=>x.reparH)/c.length):null,
      disponibilidad:tiene?r1(Math.max(0,1-im.tecnica/60/tiempo)*100):null,rendimiento:tiene?rend.pct:null,costoAcumulado:tiene?costoAcum:null,
      condicion:iot.length?Math.round(iot.reduce((t,x)=>t+x.uso,0)/iot.length):null});
  }
  return {periodo,texto:P.texto,puntos:pts};
}
export const serieIoT=(s,a)=>(mant(s).iot[a.id]||[]).slice(-60);

// ---------- Evaluación de deterioro (semanal) ----------
const estadoDe3=(v,{normal,aviso},mayorEsPeor=true)=>v===null?'N/D':mayorEsPeor?(v<=normal?'NORMAL':v<=aviso?'ADVERTENCIA':'CRITICO'):(v>=normal?'NORMAL':v>=aviso?'ADVERTENCIA':'CRITICO');
export function indicadoresDeterioro(s,a){
  const ref=referencias(a),V=DETERIORO.ventanaDias,ini=sumarDias(s.hoy,-V),corr=historiaDe(s,a,'CORRECTIVA').filter(x=>x.fecha>=ini);
  const horas=horasDeUso(s,a,{desde:ini}),reps=corr.length,suf=horas>=DETERIORO.horasMinimas&&reps>=DETERIORO.reparacionesMinimas;
  const mtbfR=suf?(horas/reps)/ref.mtbf:null,mttrR=suf?(suma(corr,x=>x.reparH)/reps)/ref.mttr:null;
  const im=intervencionesMin(s,a,{desde:ini}),M=mant(s),dias=Math.min(V,Math.max(0,(absDe(s)-(M.inicio??absDe(s)))/MIN_DIA));
  const disp=dias>=7?Math.max(0,1-im.tecnica/60/(dias*24))*100:null,rend=rendimientoDe(s,a,{desde:ini}).pct;
  // Fallas repetitivas: el mismo componente dentro de 200 h de funcionamiento.
  const todas=historiaDe(s,a,'CORRECTIVA');let rep=0;
  for(const x of todas){const n=todas.filter(y=>y.componente===x.componente&&Math.abs(y.horasOp-x.horasOp)<=DETERIORO.ventanaRepetitivasHoras).length;rep=Math.max(rep,n);}
  const c12=suma(historiaDe(s,a,'CORRECTIVA').filter(x=>x.fecha>=sumarDias(s.hoy,-365)),x=>x.costo?.total),costoPct=a.costoReposicion?c12/a.costoReposicion:0;
  const ind=[
    {id:'mtbf',nombre:'MTBF observado / referencia',valor:mtbfR===null?null:Math.round(mtbfR*100),unidad:'%',estado:mtbfR===null?'N/D':estadoDe3(mtbfR,{normal:DETERIORO.mtbf.normal,aviso:DETERIORO.mtbf.aviso},false)},
    {id:'mttr',nombre:'MTTR observado / referencia',valor:mttrR===null?null:Math.round(mttrR*100),unidad:'%',estado:mttrR===null?'N/D':estadoDe3(mttrR,{normal:DETERIORO.mttr.normal,aviso:DETERIORO.mttr.aviso})},
    {id:'disp',nombre:'Disponibilidad técnica del período',valor:disp===null?null:r1(disp),unidad:'%',estado:disp===null?'N/D':estadoDe3(disp,{normal:DETERIORO.disponibilidad.normal,aviso:DETERIORO.disponibilidad.aviso},false)},
    {id:'rend',nombre:'Rendimiento atribuible al equipo',valor:rend,unidad:'%',estado:rend===null?'N/D':estadoDe3(rend,{normal:DETERIORO.rendimiento.normal,aviso:DETERIORO.rendimiento.aviso},false)},
    {id:'rep',nombre:'Fallas repetitivas del mismo componente',valor:rep,unidad:'',estado:rep<=DETERIORO.repetitivas.normal?'NORMAL':rep===DETERIORO.repetitivas.aviso?'ADVERTENCIA':'CRITICO'},
    {id:'costo',nombre:'Correctivos / costo de reposición (12 meses)',valor:Math.round(costoPct*1000)/10,unidad:'%',estado:costoPct<DETERIORO.costoCorrectivo.normal?'NORMAL':costoPct<DETERIORO.costoCorrectivo.aviso?'ADVERTENCIA':'CRITICO'}];
  return {indicadores:ind,suficiente:suf,criticos:ind.filter(x=>x.estado==='CRITICO').length,avisos:ind.filter(x=>x.estado==='ADVERTENCIA').length,
    nota:suf?null:'Sin historial suficiente para MTBF y MTTR: la máquina no se declara deteriorada por esos indicadores.'};
}
export function evaluacionSemanal(s){
  const M=mant(s);
  if(M.ultimaEval&&absDe(s)-M.ultimaEval<MANT_CFG.evaluacionDias*MIN_DIA-1)return false;
  M.ultimaEval=absDe(s);
  for(const a of s.activos){
    const e=indicadoresDeterioro(s,a),lista=M.evals[a.id]||(M.evals[a.id]=[]),previa=lista.at(-1);
    const estado=e.criticos?'CRITICO':e.avisos?'ADVERTENCIA':'NORMAL';
    lista.push({fecha:s.hoy,estado,criticos:e.criticos,avisos:e.avisos,indicadores:e.indicadores.map(x=>({id:x.id,estado:x.estado,valor:x.valor}))});
    if(lista.length>26)lista.shift();
    if(estado==='NORMAL'&&!a.obsoleto&&!a.bloqueoSeguridad)continue;
    M.tecnicas=M.tecnicas||[];
    const ya=M.tecnicas.some(x=>x.activo===a.id&&x.disparador==='DETERIORO'&&x.fecha>=sumarDias(s.hoy,-6));
    if(!ya&&estado!=='NORMAL'){
      const ot=preventivaAbierta(s,a)||programarPreventiva(s,a,{motivo:`Evaluación técnica por deterioro (${e.criticos} crítico(s), ${e.avisos} advertencia(s))`,urgente:estado==='CRITICO'});
      M.tecnicas.push({id:`EVT-${String(M.tecnicas.length+1).padStart(3,'0')}`,activo:a.id,fecha:s.hoy,disparador:'DETERIORO',resultado:ot?`Preventivo ${ot.id} el ${ot.fecha}`:'Se mantiene vigilancia',estado});
      registrar(s,{agente:'PM',para:'A2',nivel:'alerta',actor:AUTO_MANT,titulo:`Evaluación técnica semanal: ${a.nombre} en ${estado.toLowerCase()}`,detalle:`${e.indicadores.filter(x=>x.estado==='ADVERTENCIA'||x.estado==='CRITICO').map(x=>`${x.nombre}: ${x.valor}${x.unidad}`).join('; ')}. ${ot?`Se revisa su preventivo: ${ot.id} el ${fd(s,ot.fecha)}.`:''}`,
        regla:'MAN-08 Advertencia de deterioro: evaluación técnica y revisión del preventivo (mismos umbrales para todos los activos).'});
    }
    const persistente=e.criticos>=2&&previa&&previa.criticos>=2,repetitivas=e.indicadores.find(x=>x.id==='rep').valor>=DETERIORO.repetitivas.aviso+1;
    const motivos=[];
    if(persistente)motivos.push('Dos o más indicadores críticos durante dos evaluaciones semanales seguidas');
    if(repetitivas)motivos.push('Tres fallas repetitivas del mismo componente dentro de 200 h de funcionamiento');
    if(a.obsoleto)motivos.push('Obsolescencia o ausencia de repuestos indispensables');
    if(a.bloqueoSeguridad)motivos.push('Condición irreparable o incompatible con la seguridad');
    if(motivos.length)evaluarReemplazo(s,a,motivos);
  }
  return true;
}

// ---------- Reemplazo de activos ----------
const caja=s=>dinero((s.apertura?.caja||0)+suma(s.movimientos.filter(m=>m.tipo==='INGRESO'),m=>m.importe)-suma(s.movimientos.filter(m=>m.tipo==='EGRESO'),m=>m.importe));
const comprometido=s=>suma((s.inversiones||[]).filter(i=>i.estado!=='ANULADA'),i=>i.total);
// Dinero disponible para invertir: el presupuesto aprobado y la liquidez mínima mandan; nunca se crea dinero.
export function capacidadDeInversion(s){
  const usado=comprometido(s);
  return {presupuesto:REEMPLAZO.presupuestoInversion,comprometido:dinero(usado),disponible:dinero(Math.max(0,REEMPLAZO.presupuestoInversion-usado)),caja:caja(s),liquidezMinima:REEMPLAZO.liquidezMinima,
    cajaLibre:dinero(Math.max(0,caja(s)-comprometido(s)-REEMPLAZO.liquidezMinima))};
}
const valorPresente=(flujo,r)=>flujo.reduce((t,x,i)=>t+x/Math.pow(1+r,i+1),0);
export function compararAlternativas(s,a){
  const H=REEMPLAZO.horizonteAnios,r=REEMPLAZO.tasaDescuento,ref=referencias(a),st=estadisticas(s,a),hAnio=MANT_CFG.horasAnioUso;
  const desgaste=Math.min(0.5,a.edad/Math.max(1,ref.vida)),mix=SEVERIDADES.reduce((t,x)=>t+x.prob*MANT_CFG.repuestoPct[x.id],0);
  const mtbfAct=Math.max(50,st.observado.suficiente&&st.observado.mtbf?st.observado.mtbf:ref.mtbf*(1-desgaste)),mttrAct=st.observado.mttr||ref.mttr*(1+desgaste);
  const costoFalla=(mttr)=>a.costoReposicion*mix+mttr*MANT_CFG.tecnicoHora*2+(mttr+1.5)*REEMPLAZO.costoParadaHora;
  const prevAnual=hAnio/a.intervaloHoras*(a.costoReposicion*MANT_CFG.kitPreventivoPct+a.horasPrev*MANT_CFG.tecnicoHora+a.horasPrev*REEMPLAZO.costoParadaHora*0.25);
  const flujoC=[],flujoN=[];
  for(let t=0;t<H;t++){
    flujoC.push(hAnio/mtbfAct*Math.pow(1.08,t)*costoFalla(mttrAct)+prevAnual);
    flujoN.push(hAnio/ref.mtbf*(t===0?0.5:1)*costoFalla(ref.mttr)+prevAnual);
  }
  const capex=dinero(a.costoReposicion*(1+REEMPLAZO.instalacionPct+REEMPLAZO.pruebasPct)),retiro=dinero(a.costoReposicion*MANT_CFG.retiroPct*Math.max(0.2,1-a.edad/Math.max(1,ref.vida)));
  const instalacion=dinero(MANT_CFG.instalacionHoras*REEMPLAZO.costoParadaHora),residual=dinero(a.costoReposicion*REEMPLAZO.valorResidualPct);
  const vpC=dinero(valorPresente(flujoC,r)),vpN=dinero(capex-retiro+instalacion+valorPresente(flujoN,r)-residual/Math.pow(1+r,H));
  return {horizonteAnios:H,tasa:r,conservar:{vp:vpC,fallasAnio:r1(hAnio/mtbfAct),mtbfH:r1(mtbfAct),mttrH:r2(mttrAct),costoAnual:dinero(flujoC[0])},
    reemplazar:{vp:vpN,inversion:capex,retiro,instalacion,valorResidual:residual,fallasAnio:r1(hAnio/ref.mtbf),costoAnual:dinero(flujoN[1]??flujoN[0])},
    conviene:vpN<vpC,ahorro:dinero(vpC-vpN)};
}
const reemplazoAbierto=(s,a)=>mant(s).reemplazos.find(x=>(x.slot===(a.slot||a.id))&&!['COMPLETADO','CONSERVAR','NO_FACTIBLE_CERRADO'].includes(x.estado)&&!(a.bloqueoSeguridad&&x.estado==='NO_FACTIBLE'));
export function evaluarReemplazo(s,a,motivos,{forzar=false,causaForzada=null}={}){
  const M=mant(s);
  if(reemplazoAbierto(s,a))return null;
  for(const x of M.reemplazos)if(x.slot===(a.slot||a.id)&&x.estado==='NO_FACTIBLE'&&a.bloqueoSeguridad)x.estado='NO_FACTIBLE_CERRADO';
  const slot=a.slot||a.id,cmp=compararAlternativas(s,a),afectadas=s.plan.filter(x=>x.estado==='PROGRAMADO'&&!x.maquila&&lineasDe(a).includes(x.linea));
  const ev={id:`REEM-${String(M.reemplazos.length+1).padStart(3,'0')}`,activo:a.id,slot,nombre:a.nombre,fecha:s.hoy,hora:hhmm(s.min??INICIO_TURNO),motivos:[...motivos],comparacion:cmp,estado:'EVALUANDO',pasos:[],forzado:forzar,
    capacidad:{lineas:lineasDe(a),ordenesAfectadas:afectadas.length,cajasProgramadas:suma(afectadas,x=>x.cantidad||0),criticidad:a.criticidad}};
  const paso=(agente,texto)=>ev.pasos.push({n:ev.pasos.length+1,agente,texto,hora:hhmm(s.min??INICIO_TURNO),fecha:s.hoy});
  M.reemplazos.push(ev);
  paso('Mantenimiento',`Evaluación técnica: ${motivos.join('; ')}.`);
  registrar(s,{agente:'PM',para:'A0',nivel:'alerta',actor:AUTO_MANT,titulo:`Evaluación de reemplazo de ${a.nombre}`,detalle:`${motivos.join('; ')}. Se compara conservar y reparar frente a reemplazar a ${cmp.horizonteAnios} años.`,
    regla:'MAN-09 Estas condiciones activan la comparación de alternativas; no son por sí mismas una orden de compra.',datos:[['Conservar (valor presente)',soles(cmp.conservar.vp),'Cálculo'],['Reemplazar (valor presente)',soles(cmp.reemplazar.vp),'Cálculo']]});
  if(!(forzar||cmp.conviene)){
    ev.estado='CONSERVAR';ev.decision=`Conservar y reparar: cuesta ${soles(cmp.conservar.vp)} frente a ${soles(cmp.reemplazar.vp)} del reemplazo.`;
    paso('Mantenimiento',ev.decision);registrar(s,{agente:'PM',para:'A0',nivel:'ejecuta',actor:AUTO_MANT,titulo:`${a.nombre}: se conserva y se repara`,detalle:ev.decision,regla:'MAN-09 Se compara en un horizonte comparable.'});
    return ev;
  }
  paso('Planeamiento',`La máquina sostiene ${lineasDe(a).join(', ')||'servicios de planta'}${afectadas.length?` con ${afectadas.length} orden(es) programadas`:''}: se necesita su capacidad.`);
  const inv=capacidadDeInversion(s),urgente=!!(a.intervencion||s.ordenesTrabajo.some(o=>o.activo===a.id&&o.tipo==='CORRECTIVA'&&o.estado==='PROGRAMADA'));
  const ofertas=MANT_CFG.ofertas.map(o=>({...o,precio:dinero(a.costoReposicion*o.precioPct*(1+REEMPLAZO.instalacionPct+REEMPLAZO.pruebasPct)),costoDemora:urgente?o.plazoDias*REEMPLAZO.costoParadaHora*(s.lineas[0]?.turnoHoras||8)*0.2:0}));
  for(const o of ofertas)o.puntaje=o.precio+o.costoDemora;
  const factibles=ofertas.filter(o=>o.precio<=inv.disponible&&inv.cajaLibre>=o.precio).sort((x,y)=>x.puntaje-y.puntaje);
  paso('Abastecimiento',`Máquinas compatibles: ${ofertas.map(o=>`${o.marca} ${soles(o.precio)} en ${o.plazoDias} días`).join('; ')}.`);
  paso('Finanzas',`Inversión disponible ${soles(inv.disponible)} y caja libre ${soles(inv.cajaLibre)} (liquidez mínima ${soles(inv.liquidezMinima)}).`);
  ev.ofertas=ofertas;ev.inversion=inv;
  if(!factibles.length){
    ev.estado='NO_FACTIBLE';
    const alquiler=dinero(a.costoReposicion*MANT_CFG.alquilerDiaPct);
    ev.alternativas=[{id:'REPARAR',texto:'Reparar y seguir operando mientras se recupera el presupuesto',costo:cmp.conservar.costoAnual},
      {id:'ALQUILAR',texto:`Alquilar un equipo equivalente: ${soles(alquiler)} por día`,costo:alquiler},
      {id:'EXTERNA',texto:'Producir en capacidad externa (maquila) las órdenes afectadas',costo:null}];
    ev.decision=urgente?'ALQUILAR':'REPARAR';
    paso('Finanzas',`El reemplazo no es factible: ${ofertas[0].precio>inv.disponible?'excede el presupuesto de inversión':'dejaría la caja bajo la liquidez mínima'}. Nada se compra.`);
    paso('Mantenimiento',`Se evalúan alternativas: ${ev.alternativas.map(x=>x.texto).join('; ')}. Decisión: ${ev.decision==='ALQUILAR'?'alquilar mientras la máquina está detenida':'reparar y seguir operando'}.`);
    registrar(s,{agente:'PM',para:'A0',nivel:'alerta',actor:AUTO_MANT,titulo:`Reemplazo de ${a.nombre} no factible`,detalle:`No se compra: ${ofertas[0].precio>inv.disponible?`la inversión (${soles(ofertas[0].precio)}) supera lo disponible (${soles(inv.disponible)})`:'la liquidez quedaría bajo el mínimo'}. Alternativa: ${ev.decision==='ALQUILAR'?'alquiler':'reparación'}.`,
      regla:'MAN-10 No se crea dinero ni se amplía el presupuesto: si no es factible se busca reparar, alquilar o capacidad externa.'});
    return ev;
  }
  const o=factibles[0],fechaLlegada=sumarDias(s.hoy,o.plazoDias),llegada=absDeFecha(s,fechaLlegada,INICIO_TURNO);
  const invId=siguienteId(s,'INV'),oc=siguienteId(s,'OCA');
  const reg={id:invId,tipo:'MAQUINARIA',activo:a.id,slot,descripcion:`${a.nombre}: ${o.marca}`,orden:oc,proveedor:o.marca,base:dinero(o.precio/1.18),igv:dinero(o.precio-o.precio/1.18),total:o.precio,fecha:s.hoy,llegada:fechaLlegada,estado:'ORDEN_EMITIDA',tratamiento:'INVERSION',vidaAnios:referencias(a).vida};
  (s.inversiones||(s.inversiones=[])).push(reg);
  Object.assign(ev,{estado:'COMPRA_AUTOMATICA',oferta:o,inversion:reg,llegada:fechaLlegada});
  paso('Abastecimiento',`Orden de compra ${oc} a ${o.marca} por ${soles(o.precio)}; entrega ${fd(s,fechaLlegada)}.`);
  paso('Finanzas',`Se registra ${invId} como inversión (${soles(o.precio)}), no como gasto operativo.`);
  const horasInst=(MANT_CFG.instalacionHoras*60+MANT_CFG.pruebasTecnicasMin+(contactoConProducto(a)?sanitariaMin(a).total:0))/60,ini=llegada;
  for(const l of lineasDe(a))for(const p of paradasPorDia(s,{desde:ini,hasta:ini+horasInst*60}))
    s.paradas.push({id:siguienteId(s,'PAR'),linea:l,activo:a.id,fecha:p.fecha,horas:p.horas,tipo:'PREVENTIVA',estado:'PLANIFICADA',motivo:`Instalación de ${a.nombre} nuevo`,ot:invId});
  agendar(s,llegada,'REEMP_INSTALA',{reemplazo:ev.id});
  paso('Mantenimiento',`Se planifica la instalación el ${fd(s,fechaLlegada)}: ${duracionTexto(MANT_CFG.instalacionHoras*60)} de instalación, pruebas técnicas y liberación sanitaria.`);
  registrar(s,{agente:'PM',para:'A2',nivel:'ejecuta',actor:AUTO_MANT,titulo:`Compra automática de ${a.nombre}: ${soles(o.precio)}`,detalle:`${oc} dentro del presupuesto de inversión (${soles(inv.disponible)} disponibles). Llega el ${fd(s,fechaLlegada)} y se instala con liberación sanitaria.`,
    regla:'MAN-10 La compra automática solo ocurre dentro del presupuesto de inversión y la liquidez configurados.',datos:[['Orden de compra',oc,'Abastecimiento'],['Inversión',invId,'Finanzas'],['Entrega',fd(s,fechaLlegada),'Proveedor']]});
  revisarCompromisos(s,`Se compró una máquina para reemplazar ${a.nombre}`);
  return ev;
}
alLlegar('REEMP_INSTALA',(s,ev)=>{
  const M=mant(s),r=M.reemplazos.find(x=>x.id===ev.reemplazo);if(!r)return;
  const a=activoDe(s,r.activo);if(!a)return;
  const ahora=absDe(s);
  if(a.intervencion&&!a.bloqueoSeguridad&&ahora<a.intervencion.hasta){agendar(s,a.intervencion.hasta+1,'REEMP_INSTALA',{reemplazo:r.id});return;}
  const san=contactoConProducto(a)?sanitariaMin(a):null,inst=MANT_CFG.instalacionHoras*60;
  const fases=[{fase:'INSTALACION',ini:ahora,fin:ahora+inst},{fase:'PRUEBAS_TECNICAS',ini:ahora+inst,fin:ahora+inst+MANT_CFG.pruebasTecnicasMin}];
  if(san)fases.push({fase:'LIBERACION_SANITARIA',ini:fases[1].fin,fin:fases[1].fin+san.total,sanitaria:san});
  const hasta=fases.at(-1).fin;
  a.intervencion={origen:'REEMPLAZO',causa:`Instalación del equipo nuevo (${r.id})`,gravedad:null,desde:ahora,hasta,fases,lote:null,ot:null,reemplazo:r.id};
  r.estado='INSTALANDO';r.pasos.push({n:r.pasos.length+1,agente:'Mantenimiento',texto:`Llega el equipo y comienza la instalación (${duracionTexto(inst)}).`,hora:hhmm(ahora),fecha:s.hoy});
  agendar(s,fases[1].fin,'REEMP_HABILITA',{reemplazo:r.id});agendar(s,hasta,'MAQ_LISTA',{activo:a.id,desde:ahora});
});
// El equipo nuevo recibe su propio código; el anterior queda retirado con todo su historial.
alLlegar('REEMP_HABILITA',(s,ev)=>{
  const M=mant(s),r=M.reemplazos.find(x=>x.id===ev.reemplazo);if(!r||r.estado==='COMPLETADO')return;
  const vieja=activoDe(s,r.activo);if(!vieja)return;
  const n=(M.reemplazos.filter(x=>x.slot===r.slot&&x.estado==='COMPLETADO').length+1),idNuevo=`${r.slot}-N${n}`;
  const nuevo={...JSON.parse(JSON.stringify(vieja)),id:idNuevo,slot:r.slot,nombre:vieja.nombre.replace(/ \(nuevo\)$/,'')+' (nuevo)',horasOperacion:0,horasDesdePrev:0,fallas:0,horasReparacion:0,edad:0,costosAcumulados:0,
    condicion:{...vieja.condicion,valor:Math.round(vieja.condicion.limite*0.55*10)/10},intervencion:vieja.intervencion,reforzada:false,ultimoPreventivo:s.hoy,proximoPreventivo:null,obsoleto:false,bloqueoSeguridad:null,reemplaza:vieja.id,compra:r.inversion?.id};
  const iv=nuevo.intervencion;
  for(const o of s.ordenesTrabajo.filter(x=>x.activo===vieja.id&&x.estado==='PROGRAMADA')){o.estado='CANCELADA';o.motivoCancelacion=`Activo reemplazado por ${idNuevo}`;}
  for(const pa of s.paradas.filter(x=>x.activo===vieja.id&&x.estado!=='ANULADA'&&x.fecha>s.hoy))pa.estado='ANULADA';
  s.activos.splice(s.activos.findIndex(x=>x.id===vieja.id),1,nuevo);
  (s.activosRetirados||(s.activosRetirados=[])).push({...vieja,intervencion:null,estado:'RETIRADO',retiro:s.hoy,disposicion:'PENDIENTE_DE_DISPOSICION',valorVentaEstimado:r.comparacion?.reemplazar?.retiro||0,reemplazadoPor:idNuevo});
  if(M.hist[vieja.id])M.hist[idNuevo]=[];
  delete M.anom[vieja.id];
  for(const e of wes(s).agenda)if(e.activo===vieja.id)e.activo=idNuevo;
  r.estado='COMPLETADO';r.nuevo=idNuevo;r.pasos.push({n:r.pasos.length+1,agente:'Mantenimiento',texto:`Pruebas técnicas conformes. ${idNuevo} reemplaza a ${vieja.id}; ${vieja.id} queda retirado y pendiente de disposición. Falta la liberación sanitaria.`,hora:hhmm(s.min??INICIO_TURNO),fecha:s.hoy});
  if(r.inversion)r.inversion.estado='EN_SERVICIO';
  const inv=(s.inversiones||[]).find(x=>x.id===r.inversion?.id);if(inv){inv.estado='ACTIVADA';inv.activoNuevo=idNuevo;}
  registrar(s,{agente:'PM',para:'A2',nivel:'ejecuta',actor:AUTO_MANT,titulo:`${idNuevo} reemplaza a ${vieja.id}`,detalle:`${vieja.id} queda retirado (pendiente de disposición) y conserva su historial. El nuevo equipo espera la liberación sanitaria de Calidad.`,
    regla:'MAN-10 El activo nuevo tiene su propio código; el anterior no se sobrescribe.'});
  void iv;
});
