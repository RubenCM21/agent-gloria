// Finanzas completa (A6): cuentas de tesorería, gastos por centro de costo, activos fijos y depreciación, tributos,
// cobranza automática, notas de crédito y cierres. Todo es determinista y sale de datos reales del caso; lo que
// necesita un parámetro (sueldos, vida útil) usa PARAM_FIN, declarado como ACADÉMICO: no son datos reales de Gloria.
// El estado vive en s.fin (solo existe en sesiones con actividad automática; las demás sesiones no cambian).
import {dinero,suma,sumarDias,diasEntre,soles,fd,registrar,siguienteId,exigir,ReglaError,esHabil,IGV} from './base.js';
import {asiento,ganchoAsientos,estadosFinancieros} from './contabilidad.js';
import {actualizarEstadoFactura} from './finanzas.js';
import {hhmm,INICIO_TURNO} from './reloj.js';

export const PARAM_FIN={
  nota:'Parámetros académicos del caso (no son datos reales de Gloria): sueldos y servicios mensuales por centro, vida útil de las máquinas y tasas de impuestos.',
  vidaUtilAnios:10,residual:0.10,valorHistorico:0.85,rentaPagoACuenta:0.015,diaPlanilla:5,diaServicios:10,diaTributos:14,
  reservaMinima:50000,cajaChica:10000,
  reparto:{REC:0.28,PAG:0.48,RES:0.20,CHI:0.04}
};
// Los 10 centros de costo. Producción ya incluye su mano de obra en el costo estándar, por eso su planilla propia es 0.
export const CENTROS=[
  {id:'ADM',nombre:'Administración',planilla:9500,servicios:1800},
  {id:'COM',nombre:'Comercial y ventas',planilla:5200,servicios:900},
  {id:'FIN',nombre:'Finanzas y cobranza',planilla:3800,servicios:300},
  {id:'SIS',nombre:'Sistemas',planilla:3200,servicios:1400},
  {id:'ABA',nombre:'Compras y abastecimiento',planilla:3000,servicios:150},
  {id:'ALM',nombre:'Almacén',planilla:4300,servicios:250},
  {id:'CAL',nombre:'Calidad',planilla:3000,servicios:350},
  {id:'MAN',nombre:'Mantenimiento',planilla:3500,servicios:400},
  {id:'TRA',nombre:'Distribución y transporte',planilla:2500,servicios:200},
  {id:'PRO',nombre:'Producción',planilla:0,servicios:0}
];
export const NOMBRE_CENTRO=Object.fromEntries(CENTROS.map(c=>[c.id,c.nombre]));
export const SUBCUENTAS={REC:'Cuenta recaudadora',PAG:'Cuenta de pagos operativos',RES:'Reserva de liquidez',CHI:'Caja chica'};
const centroDeTarifa=t=>/CAM_|FRIO_|CHOFER|CISTERNA|RECOLECTOR|EXT_AUX/.test(t)?'TRA':/HORA_EXTRA|MAQ_|ENCARGADO/.test(t)?'PRO':/MANT|REPARACION|TECNICO|REPUESTO|SERVICIO_FRIO|ALQ_EQUIPO|EQUIPO_AUX/.test(t)?'MAN':/OPERARIO/.test(t)?'ALM':'TRA';
export const centroDeContingencia=g=>centroDeTarifa(String(g.tarifa||''));

const HORA_PROCESO='08:00';   // los procesos diarios de Finanzas corren a las 08:00
const mesDe=f=>f.slice(0,7);
const diasDelMes=m=>new Date(Date.UTC(+m.slice(0,4),+m.slice(5,7),0)).getUTCDate();
export const finMes=m=>`${m}-${String(diasDelMes(m)).padStart(2,'0')}`;
const sigMes=m=>{const d=new Date(Date.UTC(+m.slice(0,4),+m.slice(5,7),1));return d.toISOString().slice(0,7);};
const mesesEntre=(a,b)=>{const r=[];for(let m=a;m<=b;m=sigMes(m))r.push(m);return r;};
const iniMes=m=>`${m}-01`;

export function activarFinanzas(s){
  if(s.fin)return s.fin;
  const caja=estadosFinancieros(s).mayor.find(c=>c.cuenta===10)?.saldo||0,R=PARAM_FIN.reparto;
  const REC=Math.round(caja*R.REC/100)*100,RES=Math.round(caja*R.RES/100)*100,CHI=Math.round(caja*R.CHI/100)*100,PAG=dinero(caja-REC-RES-CHI);
  s.fin={version:1,desde:s.hoy,movIni:s.movimientos.length,apertura:{REC,PAG,RES,CHI},traslados:[],cobranza:[],notas:[],cierres:[],reasignaciones:[],restricciones:[],extras:[],pagos:{},etapas:{},ultimoDia:null,decisiones:[]};
  return s.fin;
}

// ---------- Activos fijos y depreciación (lineal, mensual) ----------
export function activosFijos(s){
  const P=PARAM_FIN;
  return s.activos.filter(a=>a.costoReposicion>0).map(a=>{
    const valor=dinero(a.costoReposicion*P.valorHistorico),residual=dinero(valor*P.residual),base=dinero(valor-residual);
    const mensual=dinero(base/(P.vidaUtilAnios*12)),acumAper=dinero(Math.min(base,base*Math.min(1,(a.edad||0)/P.vidaUtilAnios)));
    return {id:a.id,nombre:a.nombre,familia:a.familia,edad:a.edad||0,valor,residual,vidaUtil:P.vidaUtilAnios,mensual,depAperturaAcum:acumAper,costoHora:a.costoHora??null};
  });
}
// Depreciación del mes (o de la parte del mes transcurrida). Un mes completo es mensual; el mes de apertura y el actual se prorratean por días.
function factorMes(s,m){
  const ini=iniMes(m)<(s.fin?.desde||s.hoy)?(s.fin?.desde||s.hoy):iniMes(m),fin=finMes(m)<s.hoy?finMes(m):s.hoy;
  if(fin<ini)return 0;return (diasEntre(ini,fin)+1)/diasDelMes(m);
}
const mesesActivos=s=>mesesEntre(mesDe(s.fin.desde),mesDe(s.hoy));
const fechaAsiento=(s,m)=>finMes(m)<s.hoy?finMes(m):s.hoy;
export function devengoMes(s,m){
  const f=factorMes(s,m),porCentro=CENTROS.map(c=>({id:c.id,planilla:dinero(c.planilla*f),servicios:dinero(c.servicios*f)}));
  const dep=dinero(suma(activosFijos(s),a=>a.mensual)*f);
  return {mes:m,factor:f,porCentro,planilla:dinero(suma(porCentro,x=>x.planilla)),servicios:dinero(suma(porCentro,x=>x.servicios)),depreciacion:dep,parcial:finMes(m)>=s.hoy};
}
const baseRenta=(s,m)=>dinero(suma(s.cxc.filter(f=>f.caso&&!f.anticipo&&mesDe(f.emitida)===m),f=>f.subtotal));
export const rentaMes=(s,m)=>dinero(baseRenta(s,m)*PARAM_FIN.rentaPagoACuenta);

// ---------- Asientos de Finanzas completa (se suman al libro derivado) ----------
function asientosFin(s){
  if(!s.fin)return [];
  const L=[],F=s.fin,aF=activosFijos(s);
  const valor=dinero(suma(aF,a=>a.valor)),acum=dinero(suma(aF,a=>a.depAperturaAcum));
  if(valor>0)L.push(asiento({fecha:F.desde,fuente:'Apertura',ref:'APERTURA-AF',glosa:'Maquinaria y equipo de apertura a su valor histórico (parámetro académico)',lineas:[{cuenta:33,debe:valor},{cuenta:39,haber:acum},{cuenta:50,haber:dinero(valor-acum)}]}));
  for(const m of mesesActivos(s)){
    const d=devengoMes(s,m);if(d.factor<=0)continue;const fecha=fechaAsiento(s,m);
    if(d.planilla>0)L.push(asiento({fecha,fuente:'Planilla',ref:`PLN-${m}`,glosa:`Planilla devengada ${m}${d.parcial?' (a la fecha)':''}`,lineas:[{cuenta:62,debe:d.planilla},{cuenta:41,haber:d.planilla}]}));
    if(d.servicios>0){const igv=dinero(d.servicios*IGV);L.push(asiento({fecha,fuente:'Servicios',ref:`SRV-${m}`,glosa:`Servicios de oficina, sistemas y comunicaciones ${m}`,lineas:[{cuenta:65,debe:d.servicios},{cuenta:40,debe:igv},{cuenta:42,haber:dinero(d.servicios+igv)}]}));}
    if(d.depreciacion>0)L.push(asiento({fecha,fuente:'Depreciación',ref:`DEP-${m}`,glosa:`Depreciación lineal de maquinaria ${m}`,lineas:[{cuenta:68,debe:d.depreciacion},{cuenta:39,haber:d.depreciacion}]}));
    const renta=rentaMes(s,m);
    if(renta>0)L.push(asiento({fecha,fuente:'Tributos',ref:`RTA-${m}`,glosa:`Pago a cuenta del impuesto a la renta ${m} (${PARAM_FIN.rentaPagoACuenta*100} % de las ventas)`,lineas:[{cuenta:88,debe:renta},{cuenta:40,haber:renta}]}));
  }
  for(const x of F.extras){
    L.push(asiento({fecha:x.fecha,fuente:'Obligación',ref:x.id,glosa:x.concepto,lineas:[{cuenta:65,debe:x.base},{cuenta:40,debe:x.igv},{cuenta:42,haber:x.total}]}));
  }
  for(const n of F.notas){
    const lin=[{cuenta:70,debe:n.base},{cuenta:40,debe:n.igv},{cuenta:12,haber:n.total}];
    L.push(asiento({fecha:n.fecha,fuente:'Nota de crédito',ref:n.id,glosa:`${n.motivo} (${n.factura})`,lineas:lin}));
    if(n.costo>0)L.push(asiento({fecha:n.fecha,fuente:'Devolución',ref:`${n.id}-INV`,glosa:`Mercadería devuelta de ${n.factura}`,lineas:[{cuenta:21,debe:n.costo},{cuenta:69,haber:n.costo}]}));
  }
  for(const m of s.movimientos){
    if(m.tipo!=='EGRESO')continue;
    if(m.gasto)L.push(asiento({fecha:m.fecha,fuente:'Pago',ref:m.ref,glosa:m.gasto.concepto,lineas:[{cuenta:m.gasto.contra,debe:m.importe},{cuenta:10,haber:m.importe}]}));
    else if(m.reversa){const f=s.cxc.find(x=>x.id===m.doc);L.push(asiento({fecha:m.fecha,fuente:'Reversión',ref:m.ref,glosa:`Cobro devuelto por el banco (${m.doc})`,lineas:[{cuenta:f?.anticipo?46:12,debe:m.importe},{cuenta:10,haber:m.importe}]}));}
  }
  return L;
}
ganchoAsientos(asientosFin);

// ---------- Tesorería: cuatro cuentas propias ----------
export const subDe=m=>m.sub||(m.tipo==='INGRESO'?'REC':'PAG');
export function saldosCuentas(s,hasta=null){
  const F=s.fin;if(!F)return null;
  const S={...F.apertura};
  for(const m of s.movimientos.slice(F.movIni||0)){if(hasta&&m.fecha>hasta)continue;S[subDe(m)]=dinero(S[subDe(m)]+(m.tipo==='INGRESO'?m.importe:-m.importe));}
  for(const t of F.traslados){if(hasta&&t.fecha>hasta)continue;S[t.de]=dinero(S[t.de]-t.monto);S[t.a]=dinero(S[t.a]+t.monto);}
  return S;
}
// Lo que hay que pagar en los próximos días, con su fecha: facturas de proveedores, servicios de terceros, obligaciones y los pagos del calendario fijo.
export function pagosProximos(s,dias=7){
  const lim=sumarDias(s.hoy,dias),L=[],F=s.fin;
  for(const c of s.compras)if(c.factura?.estado==='APROBADA'&&c.factura.vence<=lim)L.push({fecha:c.factura.vence<s.hoy?s.hoy:c.factura.vence,concepto:`Factura ${c.factura.id}`,acreedor:(c.proveedorNombre||'').replace(/ \(ficticio[^)]*\)/,''),monto:c.factura.total,tipo:'PROVEEDOR',ref:c.factura.id});
  for(const g of s.contingencias||[])if(g.estado!=='PAGADA'&&!g.pago&&g.vence<=lim)L.push({fecha:g.vence<s.hoy?s.hoy:g.vence,concepto:g.nombre,acreedor:'Servicio de terceros',monto:g.total,tipo:'TERCEROS',ref:g.id});
  for(const x of F?.extras||[])if(x.estado!=='PAGADA'&&x.vence<=lim)L.push({fecha:x.vence<s.hoy?s.hoy:x.vence,concepto:x.concepto,acreedor:x.acreedor,monto:x.total,tipo:'OBLIGACION',ref:x.id});
  if(F)for(const [clave,fecha,concepto,monto,tipo] of calendarioFijo(s))if(!F.pagos[clave]&&fecha<=lim)L.push({fecha:fecha<s.hoy?s.hoy:fecha,concepto,acreedor:tipo==='PLANILLA'?'Personal':tipo==='TRIBUTOS'?'SUNAT':'Proveedores de servicios',monto,tipo,ref:clave});
  return L.sort((a,b)=>a.fecha.localeCompare(b.fecha));
}
// Calendario fijo de pagos: planilla (día 5), servicios (día 10) y tributos (día 14) del mes anterior.
function calendarioFijo(s){
  const F=s.fin,r=[];
  for(const m of mesesActivos(s)){
    const sig=sigMes(m),d=devengoMes(s,m);if(finMes(m)>=s.hoy)continue;     // el mes aún no terminó
    const p=PARAM_FIN;
    if(d.planilla>0)r.push([`PLN:${m}`,`${sig}-${String(p.diaPlanilla).padStart(2,'0')}`,`Planilla de ${m}`,d.planilla,'PLANILLA']);
    if(d.servicios>0)r.push([`SRV:${m}`,`${sig}-${String(p.diaServicios).padStart(2,'0')}`,`Servicios de ${m}`,dinero(d.servicios*(1+IGV)),'SERVICIOS']);
    r.push([`TRB:${m}`,`${sig}-${String(p.diaTributos).padStart(2,'0')}`,`IGV y renta de ${m}`,null,'TRIBUTOS']);
  }
  return r.map(x=>{if(x[4]==='TRIBUTOS'&&!F.pagos[x[0]]){const m=x[0].slice(4),E=estadosFinancieros(s,{hasta:finMes(m)}),igv=E.mayor.find(c=>c.cuenta===40)?.saldo||0;x[3]=dinero(Math.max(0,igv));}return x;}).filter(x=>x[3]>0||F.pagos[x[0]]);
}
export const calendarioPagosFijos=calendarioFijo;

function pagarGasto(s,{clave,concepto,monto,contra,tipo,sub='PAG',doc}){
  const ref=siguienteId(s,'PAG'),h=HORA_PROCESO;
  s.movimientos.push({id:siguienteId(s,'MOV'),fecha:s.hoy,ref,tipo:'EGRESO',importe:monto,cuenta:s.cuentaBancaria,moneda:s.moneda,doc:doc||clave,caso:null,sub,hora:h,gasto:{clave,concepto,contra,tipo}});
  if(s.sistemas.BANCO)s.banco.push({id:siguienteId(s,'BCO'),fecha:s.hoy,ref,tipo:'EGRESO',importe:monto,cuenta:s.cuentaBancaria,moneda:s.moneda,glosa:concepto});
  registrar(s,{agente:'A6',para:'Banco',nivel:'ejecuta',actor:'Agente de Finanzas operativas',titulo:`Pagó ${concepto}: ${soles(monto)}`,detalle:`Referencia ${ref}, desde la ${SUBCUENTAS[sub].toLowerCase()}.`,regla:'Los pagos del calendario fijo (planilla, servicios, tributos) y las obligaciones vencidas se pagan solos desde la cuenta de pagos.'});
  return ref;
}

// Barrido de liquidez: la cuenta de pagos operativos debe cubrir lo que vence en 7 días. Primero se traslada de la recaudadora; la reserva es el último recurso.
function trasladar(s,de,a,monto,motivo){
  monto=dinero(monto);if(monto<=0)return null;
  const t={id:siguienteId(s,'TRS'),fecha:s.hoy,hora:HORA_PROCESO,de,a,monto,motivo,auto:true};
  s.fin.traslados.push(t);
  registrar(s,{agente:'A6',nivel:'ejecuta',actor:'Agente de Tesorería',titulo:`Traslado interno de ${soles(monto)}: ${SUBCUENTAS[de]} → ${SUBCUENTAS[a]}`,detalle:motivo,regla:'Un traslado entre cuentas propias no es ingreso ni gasto: no cambia la utilidad ni la caja total.'});
  return t;
}
function barrido(s){
  const F=s.fin,S=saldosCuentas(s),necesidad=dinero(suma(pagosProximos(s,7),x=>x.monto));
  if(S.PAG<necesidad){
    let falta=Math.ceil((necesidad-S.PAG)/1000)*1000;
    const deREC=Math.min(falta,Math.max(0,Math.floor(S.REC/1000)*1000));
    if(deREC>0){trasladar(s,'REC','PAG',deREC,`Cubrir ${soles(necesidad)} de pagos de los próximos 7 días.`);falta-=deREC;}
    if(falta>0&&S.RES>0){
      const deRES=Math.min(falta,S.RES);trasladar(s,'RES','PAG',deRES,`La recaudadora no alcanzó: se usa la reserva de liquidez (${soles(deRES)}).`);
      registrar(s,{agente:'A6',nivel:'alerta',titulo:'Se usó la reserva de liquidez',detalle:`Se necesitaban ${soles(necesidad)} y la recaudadora no alcanzaba. Hay que reponer la reserva con los próximos cobros.`,regla:'La reserva es el último recurso para pagar a tiempo.'});
    }
  }else if(S.PAG>necesidad*3+60000&&S.PAG>120000){
    trasladar(s,'PAG','REC',Math.floor((S.PAG-Math.max(120000,necesidad*2))/1000)*1000,'La cuenta de pagos tenía más de lo necesario: se devuelve el excedente.');
  }
  const S2=saldosCuentas(s);
  if(S2.RES<PARAM_FIN.reservaMinima&&S2.REC>PARAM_FIN.reservaMinima*2)trasladar(s,'REC','RES',Math.min(PARAM_FIN.reservaMinima-S2.RES,S2.REC-PARAM_FIN.reservaMinima),'Reponer la reserva de liquidez hasta su mínimo.');
  if(S2.CHI<3000&&S2.PAG>20000)trasladar(s,'PAG','CHI',PARAM_FIN.cajaChica-S2.CHI,'Reponer la caja chica.');
}

// ---------- Cobranza automática ----------
export const ETAPAS_COBRANZA=[[-7,'Recordatorio amable de vencimiento próximo (correo)'],[-3,'Aviso de vencimiento (correo y llamada)'],[0,'Vence hoy: se pide confirmar la fecha de pago'],[3,'Primer aviso de mora'],[7,'Segundo aviso y llamada de cobranza'],[15,'Carta de cobranza y revisión de la línea de crédito'],[30,'Cobranza formal y bloqueo de nuevos créditos'],[60,'Se evalúa provisión por cobranza dudosa']];
function cobranza(s){
  const F=s.fin;
  for(const f of s.cxc){
    if(f.saldo<=0.004||f.anticipo)continue;
    const d=diasEntre(f.vence,s.hoy),plazo=diasEntre(f.vence,f.emitida);
    const alcanzadas=ETAPAS_COBRANZA.filter(([e])=>d>=e&&e>=plazo);
    if(!alcanzadas.length)continue;
    const [e,accion]=alcanzadas.at(-1),clave=`${f.id}:${e}`;
    if(F.etapas[clave])continue;
    for(const [x] of alcanzadas)F.etapas[`${f.id}:${x}`]=true;
    F.cobranza.push({id:siguienteId(s,'COB'),fecha:s.hoy,hora:HORA_PROCESO,factura:f.id,cliente:f.cliente,dias:e,accion,saldo:f.saldo});
    if(e>=15)registrar(s,{caso:f.caso,agente:'A6',nivel:'alerta',actor:'Agente de Cobranza',titulo:`Cobranza de ${f.id}: ${accion}`,detalle:`Saldo ${soles(f.saldo)}, ${e} días después del vencimiento.`,regla:'Cobranza escalonada: recordatorio, aviso, llamada, carta, cobranza formal y provisión.'});
  }
  if(F.cobranza.length>400)F.cobranza.splice(0,F.cobranza.length-400);
}

// ---------- Proceso diario de Finanzas (se llama al cambiar de día) ----------
export function finanzasDia(s){
  const F=s.fin;if(!F||F.ultimoDia===s.hoy)return;F.ultimoDia=s.hoy;
  // 1) Pagos del calendario fijo y obligaciones: planilla, servicios, tributos.
  for(const [clave,fecha,concepto,monto,tipo] of calendarioFijo(s)){
    if(F.pagos[clave]||fecha>s.hoy||monto<=0)continue;
    barrido(s);
    F.pagos[clave]=pagarGasto(s,{clave,concepto,monto,contra:tipo==='PLANILLA'?41:tipo==='SERVICIOS'?42:40,tipo});
  }
  for(const x of F.extras)if(x.estado!=='PAGADA'&&x.vence<=s.hoy){barrido(s);x.pago={ref:pagarGasto(s,{clave:x.id,concepto:x.concepto,monto:x.total,contra:42,tipo:'OBLIGACION'}),fecha:s.hoy};x.estado='PAGADA';}
  // 2) Cobranza, restricciones que vencen y barrido de liquidez.
  cobranza(s);
  for(const r of F.restricciones)if(!r.levantada&&r.hasta<=s.hoy){const cl=s.clientes.find(c=>c.id===r.cliente);if(cl){cl.linea=r.lineaAntes;}r.levantada=s.hoy;
    registrar(s,{agente:'A6',nivel:'ejecuta',titulo:`Se levantó la restricción de crédito de ${cl?.nombre||r.cliente}`,detalle:`La línea vuelve a ${soles(r.lineaAntes)}.`,regla:'La restricción era temporal.'});}
  barrido(s);
  // 3) Cierre mensual: primer día del mes, se cierra el mes anterior.
  if(s.hoy.slice(8)==='01'){
    const m=mesDe(sumarDias(s.hoy,-1));
    if(!F.cierres.some(c=>c.periodo===m)&&m>=mesDe(F.desde)){
      const E=estadosFinancieros(s,{hasta:finMes(m)});
      F.cierres.push({periodo:m,fecha:s.hoy,estado:'CERRADO',cuadra:E.cuadra.libro&&E.cuadra.balance&&E.cuadra.caja,resultado:E.resultados.resultado,caja:E.mayor.find(c=>c.cuenta===10)?.saldo||0,asientos:E.libro.length});
      reasignarPresupuesto(s,m);
    }
  }
}

// ---------- Presupuesto por centro (mensual) y reasignación automática ----------
export const PRESUPUESTO_BASE={ABA:150000,TRA:12000,MAN:20000,PRO:30000};
export function presupuestoBase(s,centro){
  if(PRESUPUESTO_BASE[centro]!==undefined){const c=s.presupuesto?.centros?.find(x=>x.id===centro);return c?.autorizado??PRESUPUESTO_BASE[centro];}
  const c=CENTROS.find(x=>x.id===centro);return Math.round((c.planilla+c.servicios*(1+IGV))*1.1/100)*100;
}
// Ejecutado real del mes en un centro: planilla y servicios devengados, terceros, compras recibidas, viajes y depreciación.
export function ejecucionCentros(s,m){
  const d=devengoMes(s,m),ini=iniMes(m),fin=finMes(m);
  const enMes=f=>f>=ini&&f<=fin;
  const out={};
  for(const c of CENTROS){const x=d.porCentro.find(y=>y.id===c.id);out[c.id]={id:c.id,nombre:c.nombre,planilla:x.planilla,servicios:dinero(x.servicios*(1+IGV)),terceros:0,compras:0,viajes:0,depreciacion:0};}
  for(const g of s.contingencias||[])if(enMes(g.fecha))out[centroDeContingencia(g)].terceros=dinero(out[centroDeContingencia(g)].terceros+g.base);
  for(const x of s.fin?.extras||[])if(enMes(x.fecha))out[x.centro].terceros=dinero(out[x.centro].terceros+x.base);
  for(const c of s.compras)for(const r of c.recepciones||[])if(enMes(r.fecha))out.ABA.compras=dinero(out.ABA.compras+r.aceptada*c.precio);
  for(const v of s.tms?.viajes||[])if(enMes(v.fecha)&&v.costo?.efectivo)out.TRA.viajes=dinero(out.TRA.viajes+v.costo.efectivo.total);
  out.PRO.depreciacion=d.depreciacion;
  const reas=(s.fin?.reasignaciones||[]).filter(r=>r.mes===m);
  for(const o of Object.values(out)){
    o.ejecutado=dinero(o.planilla+o.servicios+o.terceros+o.compras+o.viajes+o.depreciacion);
    const base=presupuestoBase(s,o.id),delta=dinero(suma(reas.filter(r=>r.a===o.id),r=>r.monto)-suma(reas.filter(r=>r.de===o.id),r=>r.monto));
    o.original=base;o.vigente=dinero(base+delta);o.reasignado=delta;
    o.porcentaje=o.vigente>0?Math.round(o.ejecutado/o.vigente*1000)/10:null;
  }
  return out;
}
// Al cerrar el mes, un centro que se pasó recibe presupuesto de uno que usó menos del 70 % (hasta el 20 % de lo que le sobra al donante); queda registrado.
function reasignarPresupuesto(s,m){
  const E=ejecucionCentros(s,m),F=s.fin,pasados=Object.values(E).filter(c=>c.porcentaje!==null&&c.porcentaje>100),donantes=Object.values(E).filter(c=>c.porcentaje!==null&&c.porcentaje<70&&c.vigente-c.ejecutado>0);
  const sig=sigMes(m);
  for(const p of pasados){
    let falta=dinero(p.ejecutado-p.vigente);
    for(const d of donantes){
      if(falta<=0)break;
      const disp=dinero((d.vigente-d.ejecutado)*0.2),mov=dinero(Math.min(falta,disp));if(mov<=0)continue;
      d.vigente=dinero(d.vigente-mov);falta=dinero(falta-mov);
      const r={id:siguienteId(s,'RPR'),mes:sig,fecha:s.hoy,de:d.id,a:p.id,monto:mov,motivo:`${p.nombre} se pasó ${(p.porcentaje-100).toFixed(1)} % en ${m}; ${d.nombre} usó ${d.porcentaje} %.`};
      F.reasignaciones.push(r);
      registrar(s,{agente:'A6',nivel:'ejecuta',actor:'Agente de Presupuesto',titulo:`Reasignó ${soles(mov)} de ${d.nombre} a ${p.nombre} para ${sig}`,detalle:r.motivo,regla:'Un centro que se pasó recibe presupuesto de uno que usó menos del 70 % (hasta el 20 % de su saldo); queda registrado.'});
    }
  }
}

// ---------- Notas de crédito ----------
export function emitirNotaCredito(s,{factura,base,motivo,devolucion=false}){
  activarFinanzas(s);
  const f=s.cxc.find(x=>x.id===factura);exigir(f&&!f.anticipo&&f.caso,'Solo se emite nota de crédito sobre una factura de venta.');
  const b=dinero(base),igv=dinero(b*IGV),total=dinero(b+igv);
  exigir(b>0&&total<=f.saldo+1e-9,`La nota de crédito (${soles(total)}) no puede pasar del saldo de la factura (${soles(f.saldo)}).`,{regla:'La nota de crédito reduce una deuda abierta; no genera devolución de dinero'});
  const parte=b/f.subtotal,costo=devolucion?dinero(suma(f.lineas,l=>l.costo)*parte):0;
  const n={id:siguienteId(s,'NC'),fecha:s.hoy,factura:f.id,cliente:f.cliente,base:b,igv,total,motivo,devolucion,costo};
  s.fin.notas.push(n);f.nc=dinero((f.nc||0)+total);actualizarEstadoFactura(s,f);
  registrar(s,{caso:f.caso,agente:'A6',nivel:'ejecuta',actor:'Agente de Finanzas operativas',titulo:`Nota de crédito ${n.id} sobre ${f.id}: ${soles(total)}`,detalle:`${motivo}. Saldo de la factura: ${soles(f.saldo)}.`,regla:'La nota de crédito reduce ventas e IGV y la deuda del cliente; si hubo devolución, la mercadería vuelve al inventario.'});
  return n;
}
export function crearObligacion(s,{concepto,centro,base,acreedor,diasPlazo=2}){
  activarFinanzas(s);
  const b=dinero(base),igv=dinero(b*IGV),x={id:siguienteId(s,'OBL'),fecha:s.hoy,concepto,centro,acreedor,base:b,igv,total:dinero(b+igv),vence:sumarDias(s.hoy,diasPlazo),estado:'PENDIENTE'};
  s.fin.extras.push(x);return x;
}
export function restringirCredito(s,{cliente,dias=15,factor=0.5}){
  activarFinanzas(s);
  const cl=s.clientes.find(c=>c.id===cliente);exigir(cl,'Cliente no encontrado.');
  const r={id:siguienteId(s,'RST'),cliente,desde:s.hoy,hasta:sumarDias(s.hoy,dias),lineaAntes:cl.linea,lineaNueva:dinero(cl.linea*factor)};
  s.fin.restricciones.push(r);cl.linea=r.lineaNueva;return r;
}
export function simularRechazoMasReciente(s){return [...s.movimientos].reverse().find(m=>m.tipo==='INGRESO'&&!m.revertido&&!m.sinIdentificar&&s.cxc.some(f=>f.id===m.doc&&!f.anticipo));}
export function ReglaFin(msg){return new ReglaError(msg);}
