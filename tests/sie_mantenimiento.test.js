// Mantenimiento (PM/EAM): horas reales de uso, preventivo por horas, sensores IoT, correctivo con recursos, estadísticas y reemplazo de activos.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mundo,PEDIDO_300} from './sie_mundo.mjs';
import {avanzarReloj} from '../lib/sie/orquestador.js';
import {absDe,MIN_DIA} from '../lib/sie/reloj.js';
import {registrarParada} from '../lib/sie/planta.js';
import {mant,acumularHoras,lecturas,estadoCondicion,provocarAnomalia,estadisticas,serieMaquina,serieIoT,sanitariaMin,planRecursos,indicadoresDeterioro,evaluarReemplazo,capacidadDeInversion,referencias,programarPreventiva,iniciarPreventiva} from '../lib/sie/mantenimiento.js';
import {activoDe,sumarDias} from '../lib/sie/base.js';
import {REEMPLAZO,MANT_CFG,EXTERNOS} from '../lib/sie/planta_cfg.js';

const pedido300=()=>{
  const w=mundo();
  w.hacer('nuevo_pedido',PEDIDO_300(w),'ejecutivo');
  w.decidir('DESCUENTO','APROBAR');
  w.hacer('aceptar_alternativa',{opcion:'A'},'cliente');
  let r=w.hacer('enviar_solicitud',{},'cliente');
  if(r.resultado.codigo==='ABONO_REQUERIDO')r=w.hacer('pagar_abono',{caso:w.caso().id},'cliente');
  assert.equal(r.resultado.codigo,'ACEPTADA');
  return w;
};
const maquina=(w,id)=>activoDe(w.s,id);
const fasesDe=a=>a.intervencion.fases.map(f=>f.fase);

test('Las horas de funcionamiento salen de lo que la máquina produjo, no del calendario',()=>{
  const w=pedido300();
  const antes=maquina(w,'M05').horasOperacion;
  assert.equal(antes,0,'Nada se inventa antes de que corra el simulador');
  w.hasta(w.d(5));
  const m05=maquina(w,'M05'),m13=maquina(w,'M13');
  assert.ok(m05.horasOperacion>0,'M05 produjo en esos días');
  const uso=Object.values(mant(w.s).uso.M05||{}).reduce((t,x)=>t+x,0);
  assert.ok(Math.abs(uso-m05.horasOperacion)<0.05,'Las horas acumuladas coinciden con el detalle diario');
  assert.ok(m13.horasOperacion>=0);
  const cerrado=mant(w.s).hist.M05?.some(h=>h.tipo==='PREVENTIVA');
  assert.ok(cerrado?m05.horasDesdePrev<=m05.horasOperacion+0.01:m05.horasDesdePrev>=62,'El contador del preventivo sigue su ciclo: parte de su valor inicial o se reinició al ejecutarse');
});

test('Preventivo por horas: se programa cuando se acerca el intervalo, evita la producción y se ejecuta con liberación sanitaria',()=>{
  const w=mundo();
  maquina(w,'M14').horasDesdePrev=99;                         // a 1 h de su preventivo (100 h en llenadoras)
  w.minutos(5);
  const a=maquina(w,'M14');
  const ot=w.s.ordenesTrabajo.find(o=>o.activo==='M14'&&o.tipo==='PREVENTIVA'&&o.porHoras);
  assert.ok(ot,'Mantenimiento programó el preventivo por horas sin pedir nada');
  assert.ok(!w.s.aprobaciones.some(x=>x.tipo==='OT'));
  const san=sanitariaMin(a);
  assert.equal(san.total,120,'Llenadora: revisión 30 + limpieza 60 + verificación 30');
  assert.equal(ot.sanitariaMin,120);
  assert.deepEqual(ot.tecnicos,{internos:1,externos:0});
  const paradas=w.s.paradas.filter(p=>p.ot===ot.id&&p.estado!=='ANULADA');
  assert.ok(paradas.length>0&&paradas.every(p=>p.tipo==='PREVENTIVA'),'La ventana de indisponibilidad llega a Planeamiento');
  w.hastaHora(ot.fecha,'06:05');
  const a2=maquina(w,'M14');
  assert.deepEqual(fasesDe(a2),['MANTENIMIENTO','LIBERACION_SANITARIA']);
  const dur=a2.intervencion.fases.map(f=>f.fin-f.ini);
  assert.deepEqual(dur,[120,120],'Llenadora: 2 h de preventivo y 2 h de liberación sanitaria');
  w.hasta(sumarDias(ot.fecha,1));
  const a3=maquina(w,'M14');
  assert.ok(!a3.intervencion,'La máquina vuelve a servicio sola');
  const o2=w.s.ordenesTrabajo.find(o=>o.id===ot.id);
  assert.equal(o2.estado,'CERRADA');
  assert.ok(a3.horasDesdePrev<20,'El contador se reinicia');
  assert.ok(!a3.reforzada,'Un preventivo no refuerza la inspección del lote');
  assert.ok(mant(w.s).hist.M14.some(h=>h.tipo==='PREVENTIVA'&&h.costo.total>0),'Queda su costo y su historial');
});

test('Un equipo sin contacto con el producto (servicios de vapor) no pasa por liberación sanitaria',()=>{
  const w=mundo();
  const a=maquina(w,'M17');
  assert.equal(sanitariaMin(a,{limpieza:null}).limpieza,0);
  const ot=programarPreventiva(w.s,a,{motivo:'Prueba'});
  assert.equal(ot.sanitariaMin,0);
  w.hastaHora(ot.fecha,'06:05');
  assert.deepEqual(fasesDe(maquina(w,'M17')),['MANTENIMIENTO'],'Sin contacto con el producto no hay liberación sanitaria');
});

test('El CIP usa su propio tiempo de liberación (60 min de limpieza) y no el estándar',()=>{
  const w=mundo();
  assert.equal(sanitariaMin(maquina(w,'M16')).limpieza,60);
  assert.equal(sanitariaMin(maquina(w,'M16')).total,120);
});

test('Sensores IoT: una lectura normal no genera nada; la advertencia adelanta el preventivo; nada falla solo',()=>{
  const w=mundo();
  const a=maquina(w,'M07');
  assert.equal(estadoCondicion(w.s,a),'NORMAL');
  assert.ok(lecturas(w.s,a).every(l=>l.estado==='NORMAL'&&l.valor>=l.base&&l.valor<l.aviso));
  w.hasta(w.d(20));
  assert.ok(!w.s.ordenesTrabajo.some(o=>o.tipo==='CORRECTIVA'),'Sin simulación no hay fallas extraordinarias');
  const b=maquina(w,'M07');
  w.s.ordenesTrabajo.filter(o=>o.activo==='M07'&&o.tipo==='PREVENTIVA'&&o.estado==='PROGRAMADA').forEach(o=>{o.estado='CANCELADA';});
  provocarAnomalia(w.s,{activo:'M07',sensor:0,nivel:'ADVERTENCIA'});
  assert.equal(estadoCondicion(w.s,b),'ADVERTENCIA');
  avanzarReloj(w.s,1);
  const ot=w.s.ordenesTrabajo.find(o=>o.activo==='M07'&&o.tipo==='PREVENTIVA'&&o.estado==='PROGRAMADA');
  assert.ok(ot,'La advertencia programa o adelanta un preventivo');
  assert.ok(ot.fecha<=sumarDias(w.s.hoy,4),'Dentro de las primeras fechas hábiles');
  assert.ok(!b.intervencion,'En advertencia la máquina sigue operando');
  assert.ok(mant(w.s).tecnicas.some(e=>e.activo==='M07'&&e.disparador==='SENSOR'),'Queda la evaluación técnica');
  w.hasta(sumarDias(ot.fecha,1));
  assert.equal(mant(w.s).anom.M07,undefined,'El preventivo normaliza el sensor');
  assert.equal(estadoCondicion(w.s,maquina(w,'M07')),'NORMAL');
});

test('Sensor crítico: detiene la máquina y abre un correctivo por condición con sus fases',()=>{
  const w=mundo();
  provocarAnomalia(w.s,{activo:'M05',sensor:0,nivel:'CRITICO'});
  avanzarReloj(w.s,1);
  const a=maquina(w,'M05');
  assert.ok(a.intervencion,'La máquina se detiene');
  assert.equal(a.intervencion.origen,'FALLA');
  const ot=w.s.ordenesTrabajo.find(o=>o.id===a.intervencion.ot);
  assert.equal(ot.origenAuto,'CONDICION');
  assert.match(ot.origen,/crítico/);
  assert.equal(fasesDe(a)[0],'DIAGNOSTICO');
  assert.equal(fasesDe(a).at(-1),'LIBERACION_SANITARIA');
  w.falla('registrar_falla',{activo:'M05',horas:1,motivo:'x'},'mantenimiento',/ya tiene una orden correctiva/);
});

test('Correctivo: gravedad, diagnóstico, espera de recursos, pruebas y liberación suman la indisponibilidad que ve Planeamiento',()=>{
  const w=pedido300();
  const casos=[['LEVE',1,15],['MODERADA',2,30],['GRAVE',4,45],['CRITICA',5,60]];
  for(const [g,h,diag] of casos){
    const w2=mundo();
    const ot=registrarParada(w2.s,{activo:'M05',horas:h,motivo:`Prueba ${g}`,gravedad:g},{actor:'Prueba'});
    avanzarReloj(w2.s,1);
    const a=maquina(w2,'M05'),f=Object.fromEntries(a.intervencion.fases.map(x=>[x.fase,x.fin-x.ini]));
    assert.equal(ot.gravedad,g);
    assert.equal(f.DIAGNOSTICO,diag,`${g}: diagnóstico de ${diag} min`);
    assert.equal(f.REPARACION,h*60);
    assert.equal(f.PRUEBAS_TECNICAS,30);
    assert.equal(f.LIBERACION_SANITARIA,sanitariaMin(a,{limpieza:true}).total);
    const total=a.intervencion.hasta-a.intervencion.desde;
    assert.equal(total,Object.values(f).reduce((t,x)=>t+x,0),'La indisponibilidad total es la suma de todas las fases');
    assert.equal(w2.s.paradas.filter(p=>p.ot===ot.id).reduce((t,p)=>t+p.horas,0)>0,true);
    if(g==='GRAVE'||g==='CRITICA')assert.ok(f.ESPERA_RECURSOS>0,`${g}: espera del repuesto especial`);
    else assert.equal(f.ESPERA_RECURSOS,undefined,`${g}: se repara con stock propio`);
  }
  void w;
});

test('Falla crítica: faltan técnicos propios, Abastecimiento contrata externos y repuesto, y el gasto queda registrado',()=>{
  const w=mundo();
  const antes=w.s.contingencias?.length||0;
  const ot=registrarParada(w.s,{activo:'M04',horas:10,motivo:'Prueba crítica',gravedad:'CRITICA'},{actor:'Prueba'});
  assert.equal(ot.plan.tecnicosNecesarios,3);
  assert.equal(ot.plan.internos,MANT_CFG.tecnicosInternos);
  assert.equal(ot.plan.externos.reduce((t,e)=>t+e.tecnicos,0),1,'Falta un técnico: se contrata uno externo');
  assert.ok(EXTERNOS.tecnicos.some(e=>e.id===ot.plan.externos[0].id));
  assert.equal(ot.plan.repuesto.fuente,'COMPRA','Repuesto especial por Abastecimiento');
  const nuevos=w.s.contingencias.slice(antes);
  assert.ok(nuevos.some(g=>g.tarifa==='TECNICO_EXT')&&nuevos.some(g=>g.tarifa==='REPUESTO'),'Gastos de técnico y repuesto en Finanzas');
  assert.ok(nuevos.every(g=>g.estado==='POR_PAGAR'&&g.total>g.base));
  avanzarReloj(w.s,1);
  const a=maquina(w,'M04');
  const f=Object.fromEntries(a.intervencion.fases.map(x=>[x.fase,x.fin-x.ini]));
  assert.ok(f.ESPERA_RECURSOS>=EXTERNOS.repuestos.plazoH*60-60,'No termina la reparación mientras falte el repuesto');
  const rep=a.intervencion.fases.find(x=>x.fase==='REPARACION'),espera=a.intervencion.fases.find(x=>x.fase==='ESPERA_RECURSOS');
  assert.equal(rep.ini,espera.fin,'La reparación empieza cuando llegan los recursos');
});

test('Repuestos propios: una falla leve usa stock y lo repone; sin stock se compra',()=>{
  const w=mundo();
  const M=mant(w.s);
  const a=maquina(w,'M05');
  const plan=planRecursos(w.s,a,{gravedad:'LEVE',horas:0.5,inicio:absDe(w.s)});
  assert.equal(plan.repuesto.fuente,'STOCK');
  registrarParada(w.s,{activo:'M05',horas:0.5,motivo:'Prueba',gravedad:'LEVE'},{actor:'Prueba'});
  assert.equal(M.repuestos[a.familia],MANT_CFG.stockRepuestos-1);
  avanzarReloj(w.s,EXTERNOS.repuestos.plazoH*60+5);
  assert.equal(M.repuestos[a.familia],MANT_CFG.stockRepuestos,'El stock se repone');
});

test('Estadísticas: MTBF y MTTR solo salen de lo observado; sin historial suficiente se muestra N/D y la referencia',()=>{
  const w=mundo();
  const a=maquina(w,'M05'),st0=estadisticas(w.s,a);
  assert.equal(st0.observado.mtbf,null,'No se inventan fallas pasadas');
  assert.equal(st0.observado.suficiente,false);
  assert.ok(st0.referencia.mtbf>0&&st0.referencia.mttr>0);
  assert.match(st0.observado.nota,/referencia académica/);
  assert.equal(referencias(maquina(w,'M04')).mtbf,Math.round(800*1.1),'La criticidad alta ajusta la referencia');
  registrarParada(w.s,{activo:'M05',horas:2,motivo:'Prueba',gravedad:'MODERADA'},{actor:'Prueba'});
  avanzarReloj(w.s,a.intervencion?.hasta?(a.intervencion.hasta-absDe(w.s)):600);
  avanzarReloj(w.s,3*MIN_DIA);
  const st=estadisticas(w.s,a);
  assert.equal(st.observado.fallas,1);
  assert.equal(st.observado.mttr,2,'MTTR = tiempo efectivo de reparación');
  assert.ok(st.disponibilidadTecnica<100&&st.disponibilidadTecnica>90);
  assert.ok(st.costosAcumulados>0);
  assert.equal(st.observado.suficiente,false,'Una sola reparación no basta para evaluar MTBF y MTTR');
});

test('Series por máquina: semanal, mensual, trimestral y anual desde las intervenciones reales',()=>{
  const w=pedido300();
  registrarParada(w.s,{activo:'M05',horas:1,motivo:'Prueba',gravedad:'MODERADA'},{actor:'Prueba'});
  w.hasta(w.d(6));
  const a=maquina(w,'M05');
  for(const [periodo,n] of [['semana',12],['mes',12],['trimestre',8],['anio',5]]){
    const s=serieMaquina(w.s,a,periodo);
    assert.equal(s.puntos.length,n,periodo);
    const ultimo=s.puntos.at(-1);
    assert.ok(ultimo.horas>0,`${periodo}: horas de funcionamiento`);
    assert.equal(ultimo.fallas,1);
    assert.ok(ultimo.costoAcumulado>0);
    assert.equal(s.puntos[0].fallas===null||s.puntos[0].fallas===0,true,'Antes del simulador no se inventa nada');
  }
  assert.ok(serieIoT(w.s,a).length>=5,'Una foto de sensores por día');
});

test('Deterioro: sin historial suficiente la máquina no se declara deteriorada; con tres fallas repetitivas se evalúa el reemplazo',()=>{
  const w=mundo();
  const a=maquina(w,'M09');
  const e0=indicadoresDeterioro(w.s,a);
  assert.equal(e0.suficiente,false);
  assert.equal(e0.indicadores.find(x=>x.id==='mtbf').estado,'N/D');
  assert.ok(e0.indicadores.every(x=>x.estado!=='CRITICO'),'Sin datos no hay deterioro declarado');
  for(let i=0;i<3;i++){
    const ot=registrarParada(w.s,{activo:'M09',horas:0.5,motivo:`Rep ${i}`,gravedad:'LEVE',componente:'Cabezal de cierre'},{actor:'Prueba'});
    ot.componente='Cabezal de cierre';
    avanzarReloj(w.s,60);
    avanzarReloj(w.s,maquina(w,'M09').intervencion.hasta-absDe(w.s)+5);
  }
  const e=indicadoresDeterioro(w.s,a);
  assert.equal(e.indicadores.find(x=>x.id==='rep').estado,'CRITICO','Tres fallas del mismo componente');
});

test('Reemplazo automático factible: compara, compra dentro del presupuesto, instala, retira el equipo anterior y registra la inversión',()=>{
  const w=mundo();
  const a=maquina(w,'M06');
  const ev=evaluarReemplazo(w.s,a,['Prueba de reemplazo'],{forzar:true});
  assert.equal(ev.estado,'COMPRA_AUTOMATICA');
  assert.ok(ev.comparacion.conservar.vp>0&&ev.comparacion.reemplazar.vp>0);
  assert.deepEqual(ev.pasos.map(p=>p.agente),['Mantenimiento','Planeamiento','Abastecimiento','Finanzas','Abastecimiento','Finanzas','Mantenimiento']);
  const inv=w.s.inversiones.find(i=>i.id===ev.inversion.id);
  assert.equal(inv.tratamiento,'INVERSION');
  assert.ok(inv.total<=REEMPLAZO.presupuestoInversion);
  assert.ok(!w.s.contingencias?.some(g=>g.motivo?.includes(inv.id)),'No se contabiliza como gasto operativo');
  assert.ok(capacidadDeInversion(w.s).comprometido>=inv.total,'Lo comprometido reduce lo disponible');
  w.hastaHora(ev.llegada,'06:05');
  const a2=maquina(w,'M06');
  assert.equal(a2.intervencion.origen,'REEMPLAZO');
  assert.deepEqual(fasesDe(a2),['INSTALACION','PRUEBAS_TECNICAS','LIBERACION_SANITARIA']);
  w.hasta(sumarDias(ev.llegada,2));
  const nuevo=w.s.activos.find(x=>x.slot==='M06');
  assert.ok(nuevo&&nuevo.id==='M06-N1','La máquina nueva tiene su propio código');
  assert.ok(!w.s.activos.some(x=>x.id==='M06'));
  const retirado=w.s.activosRetirados.find(x=>x.id==='M06');
  assert.equal(retirado.estado,'RETIRADO');assert.equal(retirado.disposicion,'PENDIENTE_DE_DISPOSICION');
  assert.equal(activoDe(w.s,'M06').id,'M06-N1','La ruta sigue resolviendo la posición M06');
  assert.equal(nuevo.horasOperacion===0||nuevo.horasOperacion>=0,true);
  assert.ok(!nuevo.intervencion,'Ya pasó la liberación sanitaria');
  assert.equal(w.s.inversiones.find(i=>i.id===inv.id).estado,'ACTIVADA');
});

test('Reemplazo no factible: sin presupuesto no se compra ni se crea dinero; se evalúan reparar, alquilar o capacidad externa',()=>{
  const w=mundo();
  w.s.inversiones=[{id:'INV-X',tipo:'MAQUINARIA',total:REEMPLAZO.presupuestoInversion-1000,estado:'ORDEN_EMITIDA'}];
  const a=maquina(w,'M04');
  const ev=evaluarReemplazo(w.s,a,['Prueba sin presupuesto'],{forzar:true});
  assert.equal(ev.estado,'NO_FACTIBLE');
  assert.equal(w.s.inversiones.length,1,'No se emitió ninguna compra');
  assert.deepEqual(ev.alternativas.map(x=>x.id),['REPARAR','ALQUILAR','EXTERNA']);
  assert.ok(['REPARAR','ALQUILAR'].includes(ev.decision));
  assert.equal(w.s.activos.some(x=>x.id==='M04'),true,'La máquina sigue siendo la misma');
  assert.equal(capacidadDeInversion(w.s).disponible,1000);
});

test('Reemplazo no conveniente: si conservar sale más barato se sigue reparando',()=>{
  const w=mundo();
  const a=maquina(w,'M17');
  a.costoReposicion=100000000;a.edad=0;                          // reemplazar sería carísimo frente a reparar
  const ev=evaluarReemplazo(w.s,a,['Prueba'],{forzar:false});
  assert.equal(ev.estado,'CONSERVAR');
  assert.equal(w.s.inversiones?.length||0,0);
});

test('Una reparación que supera el 60 % del costo de reposición activa la evaluación de reemplazo',()=>{
  const w=mundo();
  const a=maquina(w,'M06');a.costoReposicion=4000;              // la reparación crítica cuesta más del 60 %
  registrarParada(w.s,{activo:'M06',horas:12,motivo:'Prueba',gravedad:'CRITICA'},{actor:'Prueba'});
  const ev=mant(w.s).reemplazos.find(r=>r.slot==='M06');
  assert.ok(ev,'Se activó la evaluación');
  assert.match(ev.motivos[0],/60 %/);
});

test('La falla de una máquina ya reemplazada y las órdenes abiertas del equipo viejo se cancelan sin dejar trabajo colgado',()=>{
  const w=mundo();
  const a=maquina(w,'M01');
  const ev=evaluarReemplazo(w.s,a,['Prueba'],{forzar:true});
  assert.equal(ev.estado,'COMPRA_AUTOMATICA');
  w.hasta(sumarDias(ev.llegada,3));
  assert.equal(w.s.ordenesTrabajo.filter(o=>o.activo==='M01'&&o.estado==='PROGRAMADA').length,0);
  assert.equal(activoDe(w.s,'M01').id,'M01-N1');
});
