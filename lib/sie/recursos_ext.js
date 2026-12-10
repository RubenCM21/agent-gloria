// A3 Abastecimiento · recursos externos de emergencia.
// Proveedores simulados con capacidad limitada, disponibilidad, costo y tiempo de movilización. Un recurso se contrata solo para resolver una
// emergencia temporal: al terminar el servicio deja de aparecer como disponible y queda el contrato con sus trabajos, cantidades y costos.
import {registrar,siguienteId,exigir,fd,sumarDias,dinero,soles} from './base.js';
import {absDe,hhmm,duracionTexto,fechaDeAbs,MIN_DIA} from './reloj.js';
import {agendar,alLlegar} from './wes.js';
import {contratar,tarifa} from './terceros.js';

export const AUTO_EXT='Agente de Abastecimiento';
// Catálogo. «capacidad» = unidades que el proveedor puede tener en servicio a la vez; «movilizacionMin» = tiempo hasta llegar a planta.
export const RECURSOS_EXTERNOS=[
  {id:'EXT-TEC',categoria:'Técnicos especializados',nombre:'Técnico especializado',proveedor:'Servicios Técnicos Andinos S.A.C. (ficticio)',tarifa:'TECNICO_EXT',capacidad:3,movilizacionMin:120,minimoHoras:4},
  {id:'EXT-OPE',categoria:'Operadores temporales',nombre:'Operario temporal',proveedor:'Personal Industrial Lima S.A.C. (ficticio)',tarifa:'OPERARIO_TEMP',capacidad:6,movilizacionMin:180,minimoHoras:8},
  {id:'EXT-REP',categoria:'Repuestos',nombre:'Repuesto compatible',proveedor:'Repuestos Industriales del Centro E.I.R.L. (ficticio)',tarifa:'REPUESTO',capacidad:10,movilizacionMin:1440,minimoHoras:0,precioLibre:true},
  {id:'EXT-MAQ-UHT',categoria:'Máquinas de respaldo',nombre:'Máquina de respaldo UHT',proveedor:'Alquiler de Plantas Lácteas S.A.C. (ficticio)',tarifa:'MAQ_L-UHT',capacidad:1,movilizacionMin:1440,minimoHoras:8,linea:'L-UHT'},
  {id:'EXT-MAQ-EVA',categoria:'Máquinas de respaldo',nombre:'Máquina de respaldo de evaporada',proveedor:'Alquiler de Plantas Lácteas S.A.C. (ficticio)',tarifa:'MAQ_L-EVA',capacidad:1,movilizacionMin:1440,minimoHoras:8,linea:'L-EVA'},
  {id:'EXT-MAQ-FRE',categoria:'Máquinas de respaldo',nombre:'Máquina de respaldo de fresca',proveedor:'Alquiler de Plantas Lácteas S.A.C. (ficticio)',tarifa:'MAQ_L-FRE',capacidad:1,movilizacionMin:1440,minimoHoras:8,linea:'L-FRE'},
  {id:'EXT-AUX',categoria:'Equipos auxiliares',nombre:'Equipo auxiliar (bomba, generador, mesa de transferencia)',proveedor:'Equipos y Servicios Huachipa S.A.C. (ficticio)',tarifa:'EQUIPO_AUX',capacidad:2,movilizacionMin:240,minimoHoras:24},
  {id:'EXT-PRO-01',categoria:'Capacidad productiva tercerizada',nombre:'Fabricación tercerizada UHT',proveedor:'Maquila Láctea del Norte S.A.C. (ficticio)',tarifa:'MAQ_PRO_PRD-001',capacidad:3000,movilizacionMin:1440,minimoHoras:0,porCaja:true,producto:'PRD-001'},
  {id:'EXT-PRO-02',categoria:'Capacidad productiva tercerizada',nombre:'Fabricación tercerizada de evaporada',proveedor:'Maquila Láctea del Norte S.A.C. (ficticio)',tarifa:'MAQ_PRO_PRD-002',capacidad:1500,movilizacionMin:1440,minimoHoras:0,porCaja:true,producto:'PRD-002'},
  {id:'EXT-PRO-03',categoria:'Capacidad productiva tercerizada',nombre:'Fabricación tercerizada de fresca',proveedor:'Maquila Láctea del Norte S.A.C. (ficticio)',tarifa:'MAQ_PRO_PRD-003',capacidad:3000,movilizacionMin:1440,minimoHoras:0,porCaja:true,producto:'PRD-003'},
  {id:'EXT-CAM-3T',categoria:'Camiones y conductores',nombre:'Camión de 3 t con chofer',proveedor:'Transportes Rápidos del Este S.A.C. (ficticio)',tarifa:'CAM_3T',capacidad:2,movilizacionMin:120,minimoHoras:8},
  {id:'EXT-CAM-8T',categoria:'Camiones y conductores',nombre:'Camión de 8 t con chofer',proveedor:'Transportes Rápidos del Este S.A.C. (ficticio)',tarifa:'CAM_8T',capacidad:1,movilizacionMin:180,minimoHoras:8},
  {id:'EXT-CAM-FRIO',categoria:'Camiones y conductores',nombre:'Frigorífico de 3 t con chofer',proveedor:'Frío Móvil Perú S.A.C. (ficticio)',tarifa:'FRIO_3T',capacidad:1,movilizacionMin:180,minimoHoras:8},
  {id:'EXT-MON',categoria:'Montacargas',nombre:'Montacargas con operador',proveedor:'Elevadores y Montacargas Lima S.A.C. (ficticio)',tarifa:'ALQ_EQUIPO',capacidad:2,movilizacionMin:180,minimoHoras:24},
  {id:'EXT-SRV',categoria:'Servicios de instalación y mantenimiento',nombre:'Servicio de instalación o mantenimiento',proveedor:'Servicios Técnicos Andinos S.A.C. (ficticio)',tarifa:'MANT_EQUIPO',capacidad:2,movilizacionMin:240,minimoHoras:0}
];
export const recursoExt=id=>RECURSOS_EXTERNOS.find(r=>r.id===id);
// Solo lectura: consultar no crea nada en el estado. La lista se crea al registrar el primer contrato.
export const contratosExt=s=>s.recursosExt||[];
const abiertos=s=>contratosExt(s).filter(c=>c.estado!=='FINALIZADO'&&c.estado!=='CANCELADO');

// Unidades que el proveedor tiene libres en el intervalo (lo contratado sin terminar ocupa capacidad).
export function unidadesLibres(s,id,desde=absDe(s),hasta=desde+MIN_DIA){
  const r=recursoExt(id);exigir(r,'Recurso externo no encontrado.',{status:404});
  const ocupadas=abiertos(s).filter(c=>c.recurso===id&&c.desdeAbs<hasta&&c.hastaAbs>desde).reduce((t,c)=>t+c.unidades,0);
  return Math.max(0,r.capacidad-ocupadas);
}
// Cantidad que se factura según la unidad de la tarifa (horas, turnos, días, servicios o cajas).
function cantidadFacturable(r,t,{unidades,horas}){
  if(r.porCaja)return unidades;
  const h=Math.max(r.minimoHoras||0,horas||0);
  switch(t.unidad){
    case 'hora':return unidades*h;
    case 'turno':return unidades*Math.max(1,Math.ceil(h/8));
    case 'día':return unidades*Math.max(1,Math.ceil(h/24));
    default:return unidades;
  }
}
// Plazo corto por nombre de recurso para titulares.
const corto=r=>r.proveedor.replace(/ \(ficticio\)/,'');

function nuevoContrato(s,r,{unidades,horas,desdeAbs,hastaAbs,gasto,agente,motivo,ref=null,op=null,precio=null,detalle=''}){
  const c={id:siguienteId(s,'CTE'),recurso:r.id,categoria:r.categoria,nombre:r.nombre,proveedor:r.proveedor,unidades,horas,agente,motivo,ref,op,detalle,
    creadoAbs:absDe(s),fecha:s.hoy,desdeAbs,hastaAbs,llegaHora:hhmm(desdeAbs),terminaHora:hhmm(hastaAbs),llegaFecha:fechaDeAbs(s,desdeAbs),terminaFecha:fechaDeAbs(s,hastaAbs),
    estado:desdeAbs<=absDe(s)?'EN_SERVICIO':'MOVILIZANDO',gasto:gasto?.id||null,base:gasto?.base??0,total:gasto?.total??0,precio:precio??gasto?.precio??null,trabajos:[],documentos:[]};
  (s.recursosExt||(s.recursosExt=[])).push(c);
  agendar(s,desdeAbs,'RECURSO_EXT_LLEGA',{contrato:c.id});
  agendar(s,hastaAbs,'RECURSO_EXT_FIN',{contrato:c.id});
  return c;
}
// Abastecimiento formaliza la contratación sin pedir aprobaciones de rutina: solo exige que el proveedor tenga unidades libres en el intervalo.
export function contratarRecurso(s,{recurso,unidades=1,horas=8,agente='A2',motivo,ref=null,op=null,precio=null,detalle='',desdeAbs=null}){
  const r=recursoExt(recurso);exigir(r,'Recurso externo no encontrado.',{status:404});
  exigir(unidades>0,'Indica cuántas unidades contratar.');
  const t=tarifa(s,r.tarifa),llega=desdeAbs??absDe(s)+r.movilizacionMin,fin=llega+Math.round(Math.max(r.minimoHoras||0,horas||0)*60);
  const libres=unidadesLibres(s,r.id,llega,Math.max(fin,llega+1));
  exigir(libres>=unidades,`${corto(r)} solo tiene ${libres} de ${r.capacidad} unidades libres para ese intervalo.`,{status:409});
  const q=cantidadFacturable(r,t,{unidades,horas});
  const gasto=contratar(s,{tarifa:r.tarifa,cantidad:q,agente,motivo,detalle:detalle||`${r.nombre}: ${unidades} ${r.porCaja?'caja(s)':'unidad(es)'}, llega ${duracionTexto(llega-absDe(s))} después.`,precio});
  const c=nuevoContrato(s,r,{unidades,horas,desdeAbs:llega,hastaAbs:fin,gasto,agente,motivo,ref,op,precio:gasto.precio,detalle});
  registrar(s,{agente:'A3',para:agente,nivel:'ejecuta',actor:AUTO_EXT,titulo:`Contrata ${unidades} ${r.nombre.toLowerCase()} (${c.id})`,
    detalle:`${motivo}. Llega ${fd(s,c.llegaFecha)} ${c.llegaHora} y termina ${fd(s,c.terminaFecha)} ${c.terminaHora}. Costo ${soles(gasto.total)} con IGV.`,
    regla:'ABA-15 Un recurso externo se contrata solo para la emergencia; al terminar el servicio deja de estar disponible y queda su contrato.',
    datos:[['Proveedor',corto(r),'Catálogo'],['Movilización',duracionTexto(r.movilizacionMin),'Catálogo'],['Gasto',gasto.id,'Terceros'],['Unidades libres antes',libres,'Catálogo']]});
  return c;
}
// Registra el contrato de un servicio externo que otro agente ya cobró (por ejemplo el refuerzo técnico de una reparación).
export function registrarContratoExterno(s,{recurso,unidades=1,desdeAbs,hastaAbs,gasto,agente,motivo,ref=null,detalle=''}){
  const r=recursoExt(recurso);if(!r)return null;
  const fin=Math.max(hastaAbs,desdeAbs+1);
  return nuevoContrato(s,r,{unidades,horas:(fin-desdeAbs)/60,desdeAbs,hastaAbs:fin,gasto,agente,motivo,ref,detalle});
}
export function registrarTrabajoExterno(s,id,detalle,{cantidad=null}={}){
  const c=contratosExt(s).find(x=>x.id===id);exigir(c,'Contrato no encontrado.',{status:404});
  c.trabajos.push({fecha:s.hoy,hora:hhmm(absDe(s)),detalle,cantidad});
  return c;
}
alLlegar('RECURSO_EXT_LLEGA',(s,ev)=>{
  const c=contratosExt(s).find(x=>x.id===ev.contrato);if(!c||c.estado!=='MOVILIZANDO')return;
  c.estado='EN_SERVICIO';c.llegoAbs=absDe(s);
  registrar(s,{agente:'A3',para:c.agente,nivel:'ejecuta',actor:AUTO_EXT,titulo:`Llegó ${c.nombre.toLowerCase()} (${c.id})`,detalle:`${corto(recursoExt(c.recurso))} empieza el servicio: ${c.motivo}.`,regla:'ABA-15 El recurso entra en servicio cuando termina su movilización.'});
});
alLlegar('RECURSO_EXT_FIN',(s,ev)=>{
  const c=contratosExt(s).find(x=>x.id===ev.contrato);if(!c||c.estado==='FINALIZADO'||c.estado==='CANCELADO')return;
  c.estado='FINALIZADO';c.terminoAbs=absDe(s);
  if(!c.trabajos.length)c.trabajos.push({fecha:s.hoy,hora:hhmm(absDe(s)),detalle:c.motivo,cantidad:c.unidades});
  registrar(s,{agente:'A3',para:c.agente,nivel:'ejecuta',actor:AUTO_EXT,titulo:`Terminó el servicio externo ${c.id}`,detalle:`${c.nombre} deja de estar disponible. Queda el contrato con ${c.trabajos.length} trabajo(s) y costo ${soles(c.total)}.`,
    regla:'ABA-15 Al terminar el servicio el recurso deja de aparecer como disponible y se conserva su contrato.'});
});
export function cancelarContratoExterno(s,id,motivo){
  const c=contratosExt(s).find(x=>x.id===id);exigir(c,'Contrato no encontrado.',{status:404});
  exigir(c.estado==='MOVILIZANDO','Solo se cancela un recurso que todavía no llegó.',{status:409});
  c.estado='CANCELADO';c.motivoCancelacion=motivo;return c;
}

// ---------- Vista ----------
export function vistaRecursosExternos(s){
  const ahora=absDe(s),horizonte=ahora+MIN_DIA;
  const catalogo=RECURSOS_EXTERNOS.map(r=>{const t=tarifa(s,r.tarifa);
    return {id:r.id,categoria:r.categoria,nombre:r.nombre,proveedor:corto(r),capacidad:r.capacidad,libres:unidadesLibres(s,r.id,ahora,horizonte),movilizacionMin:r.movilizacionMin,movilizacion:duracionTexto(r.movilizacionMin),
      precio:t.precio,unidadTarifa:t.unidad,minimoHoras:r.minimoHoras||0,linea:r.linea||null,producto:r.producto||null,porCaja:!!r.porCaja};});
  const vivo=c=>({id:c.id,recurso:c.recurso,nombre:c.nombre,proveedor:corto({proveedor:c.proveedor}),unidades:c.unidades,estado:c.estado,motivo:c.motivo,llega:`${fd(s,c.llegaFecha)} ${c.llegaHora}`,termina:`${fd(s,c.terminaFecha)} ${c.terminaHora}`,total:c.total,gasto:c.gasto,ref:c.ref,trabajos:c.trabajos});
  const todos=contratosExt(s);
  return {catalogo,vigentes:todos.filter(c=>['MOVILIZANDO','EN_SERVICIO'].includes(c.estado)).map(vivo),historial:todos.filter(c=>['FINALIZADO','CANCELADO'].includes(c.estado)).slice(-25).reverse().map(vivo)};
}
