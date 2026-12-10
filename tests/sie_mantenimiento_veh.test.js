// Mantenimiento de vehículos (§56 y §57): camiones, cisternas y recolectores con kilometraje, horas, condición, ventanas de indisponibilidad,
// avería con recursos, liberación sanitaria, reemplazo económico y respeto a los vehículos de proveedores.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mundo} from './sie_mundo.mjs';
import {sumarDias} from '../lib/rules.js';
import {tms,vehiculoUtilizable,intervalosOcupados} from '../lib/sie/tms_flota.js';
import {simularIncidencia} from '../lib/sie/tms_inc.js';
import {acopio} from '../lib/sie/acopio.js';
import {mant} from '../lib/sie/mantenimiento.js';
import {absDe,absDeFecha,hhmm,MIN_DIA} from '../lib/sie/reloj.js';
import {ACOPIO,VEH_CFG,VEHICULOS_MANT} from '../lib/sie/planta_cfg.js';
import {unidades,unidad,fichaVeh,resumenFlota,estadosVeh,estadisticasVeh,mantenimientoVehiculos,programarPreventivoVeh,abrirFallaVeh,provocarCondicionVeh,otAbierta,restantes,disparadores,
  evaluarReemplazoVeh,sincronizarUso,kmTotal,horasTotal,otDe} from '../lib/sie/mantenimiento_veh.js';

const CLIENTE_A='CLI-LA-001';
function pedido(w,lineas,{fecha=w.d(3)}={}){
  w.hacer('nuevo_pedido',{lineas,fecha,pago:'CONTADO'},'ejecutivo');
  w.hacer('aceptar_alternativa',{opcion:'A'},'cliente');
  const r=w.hacer('enviar_solicitud',{},'cliente');
  return {caso:w.caso(),r};
}
const programado=(w,lineas=[{producto:'PRD-001',cajas:100}])=>{
  const p=pedido(w,lineas);
  w.hasta(sumarDias(p.caso.entregas[0].fecha,-1));
  return {...p,t:tms(w.s).viajes[0]};
};
const camion=(w,id)=>w.s.vehiculos.find(v=>v.id===id);
const U=(w,id)=>unidad(w.s,id);
const ot=(w,id)=>otDe(w.s,id);

test('V1. Cada vehículo propio lleva km, horas de motor, consumo, frenos, neumáticos, frío, próximo mantenimiento, MTTR, edad y costos',()=>{
  const w=mundo('normal');
  const lista=resumenFlota(w.s);
  assert.deepEqual(lista.map(x=>x.id),['CAM-001','CAM-002','CAM-003','CAM-004','CAM-005','CIS-01','CIS-02','REC-01','REC-02'],'camiones, cisternas y recolectores');
  for(const r of lista){
    const f=fichaVeh(w.s,r.id);
    assert.ok(f.estadisticas.km>0&&f.estadisticas.horasMotor>0,`${r.id} tiene kilometraje y horas de motor`);
    assert.ok(f.estadisticas.consumo.lPor100km>0&&f.estadisticas.consumo.litrosAcumulados>0,'consumo');
    assert.ok(f.condicion.some(c=>c.componente==='frenos')&&f.condicion.some(c=>c.componente==='neumaticos'),'frenos y neumáticos');
    assert.ok(f.restantes.km!=null&&f.restantes.dias!=null,'mantenimiento próximo');
    assert.equal(f.estadisticas.mttr.fuente,'referencia','sin fallas observadas se muestra la referencia, no un número inventado');
    assert.equal(f.estadisticas.mtbf.observado,null);
    assert.ok(f.estadisticas.edad>=0&&f.estadisticas.costos.total===0);
  }
  for(const id of ['CAM-004','CAM-005','CIS-01','CIS-02','REC-01','REC-02'])assert.ok(fichaVeh(w.s,id).condicion.some(c=>c.componente==='frio'),`${id} tiene sistema frigorífico`);
  assert.ok(!fichaVeh(w.s,'CAM-001').condicion.some(c=>c.componente==='frio'),'el furgón seco no tiene frío');
});

test('V2. Los kilómetros salen de lo que cada vehículo hizo: un viaje de TMS y los viajes de la cisterna y del recolector',()=>{
  const w=mundo('normal');
  mantenimientoVehiculos(w.s);
  const cam0=Object.fromEntries(['CAM-001','CAM-002','CAM-003','CAM-004','CAM-005'].map(id=>[id,kmTotal(w.s,U(w,id))]));
  const cis0=kmTotal(w.s,U(w,'CIS-01')),rec0=kmTotal(w.s,U(w,'REC-01')),prev0=U(w,'CIS-01').desdePrev.km;
  const {t}=programado(w);
  w.hasta(sumarDias(t.fecha,1));
  mantenimientoVehiculos(w.s);
  const usado=tms(w.s).viajes.map(v=>v.vehiculo)[0];
  assert.ok(kmTotal(w.s,U(w,usado))>cam0[usado],'el camión que hizo el viaje suma sus kilómetros');
  assert.equal(Object.keys(cam0).filter(id=>kmTotal(w.s,U(w,id))!==cam0[id]).length,1,'solo el que viajó');
  assert.ok(kmTotal(w.s,U(w,'CIS-01'))>cis0,'la cisterna suma los kilómetros de sus viajes de acopio');
  assert.ok(kmTotal(w.s,U(w,'REC-01'))>rec0,'el recolector suma kilómetros por cada recojo con entrega');
  assert.ok(U(w,'CIS-01').desdePrev.km>prev0,'el kilometraje cuenta para el preventivo');
  const dias=Object.values(U(w,'CIS-01').uso).reduce((t,x)=>t+x.km,0);
  assert.ok(Math.abs(dias-(U(w,'CIS-01').desdePrev.km-prev0))<0.1,'el detalle diario coincide con el acumulado');
});

test('V3. Preventivo por kilometraje: se programa en una ventana sin viajes, TMS no asigna el camión en esa ventana y vuelve a servicio solo',()=>{
  const w=mundo('normal');
  U(w,'CAM-002').desdePrev.km=9500;                      // a 500 km del límite de 10 000
  w.minutos(5);
  const o=otAbierta(w.s,'CAM-002','PREVENTIVA');
  assert.ok(o,'Mantenimiento programó el preventivo sin que nadie lo pidiera');
  assert.ok(disparadores(w.s,U(w,'CAM-002')).some(d=>d.tipo==='KM'));
  assert.ok(o.causa.includes('Kilometraje'));
  assert.deepEqual(o.tecnicos,{internos:1,externos:0});
  const [ini,fin]=o.bloqueo,fecha=o.fecha;
  const dia=absDeFecha(w.s,fecha,0);
  assert.ok(ini-dia>=360&&fin-dia<=1200,'dentro de la jornada de reparto, fuera de lo que ya estaba programado');
  assert.equal(fin-ini,VEHICULOS_MANT.horasPrevMin,'3 h de preventivo; el furgón seco no necesita liberación sanitaria');
  const cam=camion(w,'CAM-002');
  assert.ok(cam.mantenimiento.calendario.some(x=>x.ot===o.id&&x.fecha===fecha),'TMS recibe la ventana de indisponibilidad');
  assert.equal(vehiculoUtilizable(w.s,cam,fecha,ini,fin).ok,false);
  assert.equal(vehiculoUtilizable(w.s,cam,fecha,fin+1,fin+30).ok,true,'fuera de la ventana sigue disponible');
  assert.equal(cam.estado,'DISPONIBLE','todavía en servicio hasta que empiece la ventana');
  w.hastaHora(fecha,hhmm(ini+1).slice(0,5));
  assert.equal(camion(w,'CAM-002').estado,'EN_TALLER');
  assert.equal(estadosVeh(w.s,U(w,'CAM-002')).tecnico,'EN_PREVENTIVO');
  assert.equal(estadosVeh(w.s,U(w,'CAM-002')).utilizacion,'EN_TALLER');
  w.hastaHora(fecha,hhmm(fin+2));
  assert.equal(camion(w,'CAM-002').estado,'DISPONIBLE');
  assert.equal(ot(w,o.id).estado,'CERRADA');
  const u=U(w,'CAM-002');
  assert.equal(u.desdePrev.km<500,true,'el contador del preventivo se reinició');
  assert.equal(u.hist.at(-1).tipo,'PREVENTIVA');assert.ok(u.costos.preventivo>0);
  assert.equal(camion(w,'CAM-002').mantenimiento.ultimoKm,camion(w,'CAM-002').km,'TMS ve el último preventivo');
});

test('V4. Preventivo por horas, por calendario y por condición: cada disparador lo programa y el motivo queda escrito',()=>{
  const w=mundo('normal');
  U(w,'CAM-001').desdePrev.horas=VEHICULOS_MANT.preventivoHoras-10;
  U(w,'CAM-003').ultimoPrev.fecha=sumarDias(w.s.hoy,-(VEHICULOS_MANT.preventivoDias-4));
  w.minutos(5);
  assert.match(otAbierta(w.s,'CAM-001','PREVENTIVA').causa,/Horas de motor/);
  assert.match(otAbierta(w.s,'CAM-003','PREVENTIVA').causa,/Calendario/);
  assert.equal(otAbierta(w.s,'CAM-004','PREVENTIVA'),null,'lo que no está cerca de su límite no se programa');
  // Condición en advertencia: adelanta el preventivo, la unidad sigue en servicio y queda la evaluación técnica
  const c=provocarCondicionVeh(w.s,{unidad:'CAM-004',componente:'frenos',nivel:'ADVERTENCIA'});
  assert.equal(c.estado,'ADVERTENCIA');
  const o=otAbierta(w.s,'CAM-004','PREVENTIVA');
  assert.ok(o&&/Condición en advertencia/.test(o.causa)&&o.origenAuto==='CONDICION');
  assert.equal(camion(w,'CAM-004').estado,'DISPONIBLE');
  assert.ok(mant(w.s).veh.tecnicas.some(e=>e.unidad==='CAM-004'&&e.componente==='Frenos'),'evaluación técnica registrada');
  // Al ejecutarse, el componente en advertencia se atiende
  w.hasta(sumarDias(o.fecha,1));
  assert.equal(U(w,'CAM-004').comp.frenos.km,0,'los frenos se cambian durante el preventivo');
  assert.ok(U(w,'CAM-004').hist.at(-1).componentes.includes('Frenos'));
});

test('V5. Condición crítica: se retira la unidad y se abre un correctivo por condición con severidad, diagnóstico y pruebas',()=>{
  const w=mundo('normal');
  provocarCondicionVeh(w.s,{unidad:'CAM-005',componente:'neumaticos',nivel:'CRITICO'});
  const o=otAbierta(w.s,'CAM-005','CORRECTIVA');
  assert.ok(o,'orden por condición');assert.equal(o.origenAuto,'CONDICION');assert.equal(o.componente,'Neumáticos');
  assert.equal(camion(w,'CAM-005').estado,'EN_TALLER');
  const fases=o.fases.map(f=>f.fase);
  assert.ok(fases.includes('DIAGNOSTICO')&&fases.includes('REPARACION')&&fases.includes('PRUEBAS_TECNICAS'));
  assert.equal(fases.at(-1),'LIBERACION_SANITARIA','CAM-005 lleva compartimento refrigerado: Calidad lo libera');
  assert.equal(o.fases.at(-1).fin-o.fases.at(-1).ini,75,'revisión 15 + limpieza 45 + verificación 15');
  provocarCondicionVeh(w.s,{unidad:'CAM-005',componente:'frio',nivel:'ADVERTENCIA'});
  assert.equal(otAbierta(w.s,'CAM-005','PREVENTIVA'),null,'con un correctivo en curso no se abre otra orden sobre la misma unidad');
});

test('V6. Avería de un camión en ruta: TMS transborda, el camión pasa a taller con una orden de Mantenimiento y vuelve cuando termina',()=>{
  const w=mundo('normal');
  pedido(w,[{producto:'PRD-001',cajas:200}]);w.salida(1);
  const t=tms(w.s).viajes[0],averiado=t.vehiculo;
  const inc=simularIncidencia(w.s,{tipo:'AVERIA',viajeId:t.id,actor:'prueba'});
  const o=otAbierta(w.s,averiado,'CORRECTIVA');
  assert.ok(o,'Mantenimiento abrió la orden del vehículo averiado');
  assert.equal(o.origenAuto,'TMS');assert.equal(o.viaje,t.id);
  assert.equal(camion(w,averiado).estado,'EN_TALLER');
  assert.match(inc.pasos.find(p=>p.n===12).detalle,new RegExp(o.id),'el cierre de la incidencia nombra la orden');
  assert.notEqual(tms(w.s).viajes[0].vehiculo,averiado);
  const ahora=absDe(w.s);
  assert.equal(vehiculoUtilizable(w.s,camion(w,averiado),w.s.hoy,ahora,ahora+60).ok,false,'TMS no lo asigna mientras está en taller');
  assert.equal(estadosVeh(w.s,U(w,averiado)).utilizacion,'EN_TALLER');
  w.hasta(sumarDias(w.s.hoy,3));
  assert.equal(camion(w,averiado).estado,'DISPONIBLE','termina su reparación y vuelve a estar disponible');
  assert.equal(ot(w,o.id).estado,'CERRADA');
  const u=U(w,averiado);
  assert.equal(u.fallas.length,1);assert.equal(u.hist.at(-1).tipo,'CORRECTIVA');assert.ok(u.costos.correctivo>0);
  assert.equal(estadisticasVeh(w.s,u).fallas,1);
});

test('V7. Falla programada de un camión con un viaje por salir: el viaje pasa a otro vehículo y la reparación incluye diagnóstico, recursos y pruebas',()=>{
  const w=mundo('normal');
  const {t}=programado(w);
  const id=t.vehiculo,o=abrirFallaVeh(w.s,id,{gravedad:'CRITICA',causa:'Falla de prueba'});
  assert.ok(o.efectos.some(x=>/TMS reasigna/.test(x)));
  const t2=tms(w.s).viajes[0];
  assert.notEqual(t2.vehiculo,id,'el viaje cambia de camión');
  assert.equal(t2.estado,'PROGRAMADO','el viaje sigue programado, no se cancela');
  assert.equal(o.fases[0].fase,'DIAGNOSTICO');
  assert.deepEqual(o.fases.map(f=>f.fase).slice(0,4),['DIAGNOSTICO','ESPERA_RECURSOS','REPARACION','PRUEBAS_TECNICAS']);
  assert.ok(o.plan.costos.total>0&&o.plan.repuesto,'costos y repuesto planificados');
  assert.equal(intervalosOcupados(w.s,'VEHICULO',id).length,0,'el camión averiado ya no tiene viajes en la ventana');
  assert.ok(w.s.eventos.some(b=>b.agente==='PM'&&/averiado/.test(b.titulo)&&b.para==='A5'),'TMS es avisado de inmediato');
});

test('V8. Cisterna averiada: la leche en espera pasa a la otra cisterna sin cruzar sus viajes y la ventana llega a Abastecimiento',()=>{
  const w=mundo('normal');
  w.hastaHora(w.d(1),'05:30');                                   // ya hubo recojo: hay leche esperando en los centros
  const A=()=>acopio(w.s);
  assert.ok(A().centros.find(c=>c.id==='CA-02').lotes.reduce((t,l)=>t+l.litros,0)>0);
  const o=abrirFallaVeh(w.s,'CIS-02',{gravedad:'GRAVE',causa:'Falla de prueba'});
  assert.equal(A().cisternas.find(c=>c.id==='CIS-02').estado,'AVERIADA');
  assert.ok(o.efectos.some(x=>/Abastecimiento/.test(x)),'Abastecimiento recibe la ventana');
  const cancelados=A().viajes.filter(v=>v.cisterna==='CIS-02'&&v.estado==='CANCELADO'&&v.fecha===w.s.hoy);
  assert.equal(cancelados.length,2,'los dos viajes del día de la cisterna averiada se cancelan');
  const apoyo=A().viajes.find(v=>cancelados.some(c=>c.id===v.reasignado)&&v.cisterna==='CIS-01');
  assert.ok(apoyo,'la otra cisterna recoge la leche del centro');
  // Una cisterna no hace dos viajes a la vez: los viajes vigentes de CIS-01 no se cruzan
  const propios=A().viajes.filter(v=>v.cisterna==='CIS-01'&&v.estado!=='CANCELADO').sort((a,b)=>a.saleAbs-b.saleAbs);
  for(let i=1;i<propios.length;i++)assert.ok(propios[i].saleAbs>=propios[i-1].saleAbs+2*propios[i-1].viajeMin,`${propios[i].id} sale después de que ${propios[i-1].id} regrese`);
  assert.equal(o.fases.at(-1).fase,'LIBERACION_SANITARIA');
  assert.equal(o.fases.at(-1).fin-o.fases.at(-1).ini,75,'la cisterna toca la leche: revisión, limpieza y verificación de 75 min');
  assert.equal(estadosVeh(w.s,U(w,'CIS-02')).sanitario,'PENDIENTE_DE_LIBERACION');
  const lib=o.fases.at(-1);
  w.hastaHora(w.s.hoy,'12:00');
  assert.notEqual(A().viajes.find(v=>v.id===apoyo.id).estado,'PROGRAMADO','la cisterna de apoyo salió con la leche');
  w.hasta(sumarDias(fechaDe(w,lib.fin),1));
  assert.equal(A().cisternas.find(c=>c.id==='CIS-02').estado,'OPERATIVA','vuelve a servicio al terminar la liberación sanitaria');
});
const fechaDe=(w,abs)=>sumarDias(w.s.d0,Math.floor(abs/MIN_DIA));

test('V9. Sin otra cisterna propia se contrata una temporal con su tarifa; la leche no se pierde y el gasto queda registrado',()=>{
  const w=mundo('normal');
  w.hastaHora(w.d(1),'05:30');
  const A=()=>acopio(w.s);
  abrirFallaVeh(w.s,'CIS-02',{gravedad:'GRAVE',causa:'Falla de prueba'});
  const gastos0=(w.s.contingencias||[]).filter(g=>g.tarifa==='CISTERNA_TEMP').length;
  abrirFallaVeh(w.s,'CIS-01',{gravedad:'GRAVE',causa:'Falla de prueba'});
  const gastos=(w.s.contingencias||[]).filter(g=>g.tarifa==='CISTERNA_TEMP');
  assert.ok(gastos.length>gastos0,'se contrató una cisterna temporal');
  assert.equal(gastos[0].estado,'POR_PAGAR');assert.ok(gastos[0].total>0);
  const temp=A().viajes.find(v=>v.temporal&&v.cisterna.startsWith('CIS-TMP'));
  assert.ok(temp,'hay un viaje con la cisterna temporal');
  const tu=A().cisternas.find(c=>c.id===temp.cisterna);
  assert.equal(tu.propiedad,'TERCERIZADO');
  w.hastaHora(w.s.hoy,'12:30');
  assert.ok(['EN_RUTA','EN_INSPECCION','RECIBIDO'].includes(A().viajes.find(v=>v.id===temp.id).estado),'la cisterna temporal hizo el viaje');
  assert.ok(!A().incidencias.some(i=>i.tipo==='SIN_CISTERNA'&&i.fecha===w.s.hoy),'la leche no quedó sin cisterna');
});

test('V10. Cisterna averiada en ruta con leche a bordo: se rescata con otra unidad y la llegada se retrasa sin perder la leche',()=>{
  const w=mundo('normal');
  w.hastaHora(w.d(1),'06:00');
  const A=()=>acopio(w.s),v=A().viajes.find(x=>x.cisterna==='CIS-01'&&x.estado==='EN_RUTA'&&x.fecha===w.s.hoy);
  assert.ok(v,'la cisterna 1 va en camino con leche');
  const llega0=v.llegaAbs,litros=v.litros;
  abrirFallaVeh(w.s,'CIS-01',{gravedad:'MODERADA',causa:'Falla en ruta'});
  assert.ok(v.llegaAbs>llega0&&v.retraso>0,'el transbordo retrasa la llegada');
  assert.ok(v.rescate.por.length>0);
  assert.equal(v.litros,litros,'la leche a bordo no se pierde');
  assert.ok(A().incidencias.some(i=>i.tipo==='CISTERNA_AVERIADA_EN_RUTA'));
  w.hastaHora(w.s.hoy,hhmm(v.liberaAbs+5));
  assert.ok(['EN_INSPECCION','RECIBIDO'].includes(A().viajes.find(x=>x.id===v.id).estado),'llega en la nueva hora y pasa a inspección de 60 min');
});

test('V11. Recolector en taller: el recojo se hace con uno temporal contratado, una sola vez por centro y vuelta',()=>{
  const w=mundo('normal');
  w.hastaHora(w.d(1),'03:00');
  abrirFallaVeh(w.s,'REC-01',{gravedad:'GRAVE',causa:'Falla de prueba'});
  w.hastaHora(w.d(1),'07:30');
  const A=()=>acopio(w.s);
  const rec=A().recojos.filter(r=>r.centro==='CA-01'&&r.fecha===w.s.hoy);
  assert.ok(rec.length>0&&rec.every(r=>r.recolector==='TEMPORAL'),'los recojos del centro 1 usan el recolector temporal');
  assert.ok(A().recojos.filter(r=>r.centro==='CA-02'&&r.fecha===w.s.hoy).every(r=>r.recolector!=='TEMPORAL'),'el otro centro no se afecta');
  const gastos=(w.s.contingencias||[]).filter(g=>g.tarifa==='RECOLECTOR_TEMP');
  assert.ok(gastos.length>=1&&gastos.length<=2,'un gasto por vuelta, no uno por ganadero');
  assert.equal(estadosVeh(w.s,U(w,'REC-01')).utilizacion,'EN_TALLER');
});

test('V12. MTTR y distancia entre fallas se calculan solo con lo observado; con menos de 3 reparaciones se muestra la referencia',()=>{
  const w=mundo('normal');
  const id='CAM-003';
  for(let i=0;i<3;i++){
    abrirFallaVeh(w.s,id,{gravedad:'LEVE',causa:`Falla ${i+1}`});
    if(i<2)assert.equal(estadisticasVeh(w.s,U(w,id)).mttr.fuente,'referencia','con menos de 3 reparaciones no se inventa un MTTR');
    w.hasta(sumarDias(w.s.hoy,2));
  }
  const u=U(w,id),st=estadisticasVeh(w.s,u);
  assert.equal(u.fallas.length,3);
  assert.equal(st.mttr.fuente,'observado');
  assert.equal(st.mttr.observado,Math.round(u.horasReparacion/3*10)/10,'MTTR = horas efectivas de reparación / número de reparaciones');
  assert.equal(st.mtbf.fuente,'observado');assert.ok(st.distanciaEntreFallas>0);
  assert.equal(st.costos.total,st.costos.correctivo+st.costos.preventivo);assert.ok(st.costos.correctivo>0,'costos acumulados');
});

test('V13. Preventivo de la cisterna: 3 h de mantenimiento y 30 min de liberación sanitaria, en la tarde para no cruzar los viajes de acopio',()=>{
  const w=mundo('normal');
  const o=programarPreventivoVeh(w.s,'CIS-01',{motivo:'Prueba de calendario'});
  assert.ok(o);
  const [ini,fin]=o.bloqueo,dia=absDeFecha(w.s,o.fecha,0);
  assert.deepEqual(o.fases.map(f=>f.fase),['MANTENIMIENTO','LIBERACION_SANITARIA']);
  assert.equal(o.fases[1].fin-o.fases[1].ini,30,'sin limpieza adicional: revisión 15 + verificación 15');
  assert.ok(ini-dia>=720,'después de los viajes de la mañana');
  const viajes=acopio(w.s).viajes.filter(v=>v.cisterna==='CIS-01'&&v.estado==='PROGRAMADO');
  assert.ok(viajes.every(v=>v.liberaAbs<=ini||v.saleAbs>=fin),'ningún viaje de acopio queda dentro de la ventana');
  assert.ok(acopio(w.s).cisternas.find(c=>c.id==='CIS-01').ventanas.some(x=>x.ot===o.id),'Abastecimiento tiene la ventana');
  w.hastaHora(o.fecha,hhmm(ini+5));
  assert.equal(acopio(w.s).cisternas.find(c=>c.id==='CIS-01').estado,'MANTENIMIENTO');
  assert.equal(estadosVeh(w.s,U(w,'CIS-01')).tecnico,'EN_PREVENTIVO');
  w.hastaHora(o.fecha,hhmm(o.fases[0].fin+5));
  assert.equal(estadosVeh(w.s,U(w,'CIS-01')).tecnico,'OPERATIVO','el técnico terminó');
  assert.equal(estadosVeh(w.s,U(w,'CIS-01')).sanitario,'EN_LIBERACION_SANITARIA','pero Calidad todavía no la libera: los tres estados se mantienen separados');
  assert.equal(acopio(w.s).cisternas.find(c=>c.id==='CIS-01').estado,'MANTENIMIENTO','no sale a recoger leche hasta liberarse');
  w.hastaHora(o.fecha,hhmm(fin+5));
  assert.equal(acopio(w.s).cisternas.find(c=>c.id==='CIS-01').estado,'OPERATIVA');
  assert.equal(estadosVeh(w.s,U(w,'CIS-01')).sanitario,'LIBERADO');
});

test('V14. Los técnicos propios son los mismos para máquinas y vehículos: una reparación grave no deja técnicos para otra',()=>{
  const w=mundo('normal');
  const a=abrirFallaVeh(w.s,'CAM-001',{gravedad:'GRAVE',causa:'Falla grave 1'});
  assert.equal(a.plan.internos,2,'una reparación grave necesita 2 técnicos y hay 2');
  const b=abrirFallaVeh(w.s,'CAM-002',{gravedad:'GRAVE',causa:'Falla grave 2'});
  assert.ok(b.plan.internos<2,'la segunda no encuentra 2 técnicos propios libres');
  assert.ok(b.plan.externos.length>0||b.plan.esperaMin>0||b.plan.notas.length>0,'contrata técnicos externos, espera o trabaja con menos gente (queda escrito)');
  const prev=programarPreventivoVeh(w.s,'CAM-003',{motivo:'Prueba',urgente:true});
  assert.ok(!prev||prev.bloqueo[0]>=Math.min(a.finAbs,b.finAbs)-1||prev.bloqueo[1]<=a.bloqueo[0],'el preventivo no se programa donde no hay técnico libre');
});

test('V15. Reemplazo económico: el vehículo barato se compra solo, el caro no es factible, y un vehículo de proveedor jamás se compra',()=>{
  const w=mundo('normal');
  // CAM-001 (S/ 95 000): dentro del presupuesto y de la liquidez
  const ev=evaluarReemplazoVeh(w.s,'CAM-001',['Prueba de reemplazo'],{forzar:true});
  assert.equal(ev.estado,'COMPRA_AUTOMATICA');
  assert.ok(ev.inversion.id.startsWith('INV-')&&ev.inversion.tratamiento==='INVERSION','se registra como inversión, no como gasto');
  assert.ok(w.s.inversiones.some(i=>i.id===ev.inversion.id&&i.tipo==='VEHICULO'));
  assert.equal(ev.pasos.some(p=>p.agente==='Finanzas'),true);
  // CAM-005 (S/ 230 000): la caja libre no alcanza
  const caro=evaluarReemplazoVeh(w.s,'CAM-005',['Prueba de reemplazo'],{forzar:true});
  assert.equal(caro.estado,'NO_FACTIBLE');
  assert.ok(caro.alternativas.some(x=>x.id==='REPARAR')&&caro.alternativas.some(x=>x.id==='CONTRATAR'));
  assert.equal(w.s.inversiones.filter(i=>i.activo==='CAM-005').length,0,'no se compra nada');
  // Vehículo de un proveedor: no se evalúa comprarlo ni se repara por cuenta propia
  acopio(w.s).cisternas.push({id:'CIS-TMP-90',estado:'OPERATIVA',km:0,horas:0,ultimoPrev:0,intervaloKm:10000,desde:null,temporal:true,propiedad:'TERCERIZADO',nombre:'Cisterna temporal',slot:null});
  const ext=evaluarReemplazoVeh(w.s,'CIS-TMP-90',['Prueba'],{forzar:true});
  assert.equal(ext.estado,'NO_APLICA');assert.match(ext.decision,/proveedor/);
  assert.throws(()=>abrirFallaVeh(w.s,'CIS-TMP-90',{causa:'x'}),/proveedor/);
  // Llega el vehículo nuevo: código propio, el anterior queda retirado con su historial
  const viejoKm=kmTotal(w.s,U(w,'CAM-001'));
  w.hasta(ev.llegada);w.minutos(5);
  assert.ok(w.s.vehiculos.find(v=>v.id==='CAM-001-N1'),'el vehículo nuevo tiene su propio identificador');
  const viejo=camion(w,'CAM-001'),nuevo=camion(w,'CAM-001-N1');
  assert.equal(viejo.activo,false);assert.equal(viejo.estado,'RETIRADO');assert.equal(viejo.disposicion,'PENDIENTE_DE_DISPOSICION');
  assert.equal(nuevo.km,0);assert.equal(nuevo.activo,true);assert.equal(nuevo.reemplaza,'CAM-001');
  assert.equal(U(w,'CAM-001').estado,'RETIRADO');assert.equal(kmTotal(w.s,U(w,'CAM-001')),viejoKm,'el historial del anterior no se sobrescribe');
  assert.ok(U(w,'CAM-001-N1').hist.length===0&&U(w,'CAM-001-N1').fallas.length===0,'el nuevo empieza su propio historial');
  assert.equal(vehiculoUtilizable(w.s,nuevo,w.s.hoy,absDe(w.s)+60,absDe(w.s)+120).ok,true,'TMS ya puede asignarlo');
  assert.equal(unidades(w.s).filter(u=>u.slot==='CAM-001'||u.id==='CAM-001').length,2);
});

test('V16. Un vehículo externo averiado en ruta no genera una orden de mantenimiento propia: lo repara su proveedor',()=>{
  const w=mundo('normal');
  pedido(w,[{producto:'PRD-001',cajas:200}]);w.salida(1);
  const t=tms(w.s).viajes[0],id=t.vehiculo;
  const v=camion(w,id);v.propiedad='TERCERIZADO';               // el viaje va en un vehículo del proveedor
  const inc=simularIncidencia(w.s,{tipo:'AVERIA',viajeId:t.id,actor:'prueba'});
  assert.ok(!inc.ordenMant);
  assert.match(inc.pasos.find(p=>p.n===12).detalle,/proveedor/);
  assert.equal(mant(w.s).vot.length,0,'no se abre ninguna orden de trabajo propia');
});
