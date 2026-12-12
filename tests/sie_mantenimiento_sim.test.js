// Simulaciones de Producción y Mantenimiento: cada una la provoca el usuario y el resto lo resuelve el sistema solo.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mundo} from './sie_mundo.mjs';
import {ejecutar} from '../lib/sie/motor.js';
import {estadoCorrida,menuSimular} from '../lib/sie/simulador.js';
import {mant,provocarAnomalia,evaluacionSemanal,indicadoresDeterioro,historiaDe,bloquearPorSeguridad} from '../lib/sie/mantenimiento.js';
import {activoDe,sumarDias} from '../lib/sie/base.js';
import {absDe,MIN_DIA} from '../lib/sie/reloj.js';
import {acopio} from '../lib/sie/acopio.js';
import {unidad,otAbierta} from '../lib/sie/mantenimiento_veh.js';
import {SEVERIDADES} from '../lib/sie/planta_cfg.js';

const sim=(w,tipo,semilla=7)=>w.hacer('simular',{agente:'PM',tipo,semilla},'sistema').resultado;
const ultimaOT=w=>w.s.ordenesTrabajo.at(-1);
const maquina=(w,id)=>activoDe(w.s,id);

test('S1. La falla aleatoria sortea la gravedad con 50/35/14/1 % y la duración cae en el rango de su gravedad',()=>{
  const base=mundo('normal'),n=240,cuenta={LEVE:0,MODERADA:0,GRAVE:0,CRITICA:0};
  for(let i=1;i<=n;i++){
    const r=ejecutar(base.s,{accion:'simular',params:{agente:'PM',semilla:i*97},rol:'sistema'});
    assert.ok(r.ok,r.error);
    const ot=r.estado.ordenesTrabajo.at(-1),sev=SEVERIDADES.find(x=>x.id===ot.gravedad);
    cuenta[ot.gravedad]++;
    assert.ok(ot.horas>=sev.horas[0]&&ot.horas<=sev.horas[1],`${ot.gravedad}: ${ot.horas} h fuera de ${sev.horas}`);
  }
  const pct=k=>cuenta[k]/n*100;
  assert.ok(pct('LEVE')>40&&pct('LEVE')<60,`Leve ${pct('LEVE')} %`);
  assert.ok(pct('MODERADA')>26&&pct('MODERADA')<44,`Moderada ${pct('MODERADA')} %`);
  assert.ok(pct('GRAVE')>7&&pct('GRAVE')<22,`Grave ${pct('GRAVE')} %`);
  assert.ok(pct('CRITICA')<5,`Crítica ${pct('CRITICA')} %`);
});

test('S2. Se puede elegir la gravedad: duración y diagnóstico salen de su fila y la orden queda abierta con sus fases',()=>{
  const esperado={falla_leve:['LEVE',[1,1.5],15],falla_moderada:['MODERADA',[1.5,3],30],falla_grave:['GRAVE',[3,4.5],45],falla_critica:['CRITICA',[4.5,5],60]};
  for(const [tipo,[g,[min,max],diag]] of Object.entries(esperado)){
    const w=mundo('normal'),r=sim(w,tipo,11),ot=ultimaOT(w),c=w.s.sim.corridas.at(-1);w.minutos(5);
    assert.equal(r.aplicado,true);assert.equal(ot.gravedad,g);
    assert.ok(ot.horas>=min&&ot.horas<=max,`${g}: ${ot.horas} h`);
    assert.equal(ot.plan.diagMin,diag,`Diagnóstico de ${g}`);
    assert.equal(c.ref.id,ot.id);assert.equal(estadoCorrida(w.s,c),'ABIERTO');
    const fases=maquina(w,ot.activo).intervencion?.fases.map(f=>f.fase)||[];
    assert.ok(fases[0]==='DIAGNOSTICO'&&fases.includes('REPARACION')&&fases.includes('PRUEBAS_TECNICAS'),`Fases de ${g}: ${fases}`);
  }
});

test('S3. Anomalía de sensor en advertencia: la máquina sigue produciendo, se adelanta el preventivo y no se abre un correctivo',()=>{
  const w=mundo('normal'),r=sim(w,'sensor_adv',3),c=w.s.sim.corridas.at(-1);w.minutos(5);
  assert.equal(r.aplicado,true);assert.equal(c.ref.tipo,'anomalia');
  const a=maquina(w,c.ref.id);
  assert.ok(!a.intervencion||a.intervencion.origen==='PREVENTIVO','No se detiene por una advertencia');
  assert.ok(!w.s.ordenesTrabajo.some(o=>o.activo===a.id&&o.tipo==='CORRECTIVA'));
  assert.ok(mant(w.s).tecnicas.some(t=>t.activo===a.id&&t.disparador==='SENSOR'),'Queda la evaluación técnica');
  assert.equal(estadoCorrida(w.s,c),'ABIERTO');
  sim(w,'sensor_adv',3);                                              // otra simulación con la misma semilla elige otra máquina: no se duplica la anomalía
  assert.notEqual(w.s.sim.corridas.at(-1).ref.id,c.ref.id);
  assert.throws(()=>provocarAnomalia(w.s,{activo:a.id,sensor:0,nivel:'ADVERTENCIA'}),/ya tiene una anomalía/);
});

test('S4. Anomalía crítica: se detiene el recurso, se abre una orden por condición y no hay dos órdenes por el mismo problema',()=>{
  const w=mundo('normal'),r=sim(w,'sensor_crit',5),c=w.s.sim.corridas.at(-1);
  assert.equal(r.aplicado,true);assert.equal(c.ref.tipo,'anomalia');
  w.minutos(5);
  const a=maquina(w,c.ref.id),ots=w.s.ordenesTrabajo.filter(o=>o.activo===a.id&&o.tipo==='CORRECTIVA'&&o.estado==='PROGRAMADA');
  assert.equal(ots.length,1,'Una sola orden por el mismo problema');
  assert.match(ots[0].origen||'',/crítico/i);
  assert.ok(a.intervencion&&a.intervencion.origen==='FALLA','Máquina detenida');
  assert.equal(estadoCorrida(w.s,c),'ABIERTO');
  w.hasta(sumarDias(w.s.hoy,4));
  assert.equal(estadoCorrida(w.s,c),'RESUELTO');assert.ok(!maquina(w,a.id).intervencion);
  assert.equal(w.s.ordenesTrabajo.filter(o=>o.activo===a.id&&o.tipo==='CORRECTIVA').length,1,'Nunca se duplicó');
});

test('S5. Falla de servicios compartidos: afecta a varias líneas y el vapor y el frío no pasan por liberación sanitaria',()=>{
  let visto=false;
  for(const semilla of [1,2,3,4,5,6,7,8]){
    const w=mundo('normal');sim(w,'servicio',semilla);
    const ot=ultimaOT(w),a=maquina(w,ot.activo);
    assert.equal(a.modo,'SERVICIO');assert.ok((a.lineas||[]).length>=2,'Un servicio compartido atiende varias líneas');
    for(const l of a.lineas)assert.ok(w.s.paradas.some(p=>p.linea===l&&p.ot===ot.id),`La línea ${l} recibe la parada`);
    if(['M17','M18'].includes(a.id)){visto=true;assert.ok(!(ot.sanitariaMin>0),'Sin contacto con el producto no hay liberación sanitaria');}
  }
  assert.ok(visto,'Alguna semilla toca el vapor o el frío');
});

test('S6. Falla repetitiva: solo se puede repetir un componente que ya falló y la tercera dentro de 200 h activa la evaluación de reemplazo',()=>{
  const w=mundo('normal');
  w.falla('simular',{agente:'PM',tipo:'repetitiva'},'sistema',/No se puede simular/);
  const antes=w.s.eventos.length;void antes;
  sim(w,'falla_moderada',21);
  const id=ultimaOT(w).activo,comp=()=>historiaDe(w.s,maquina(w,id),'CORRECTIVA').at(-1)?.componente;
  w.hasta(sumarDias(w.s.hoy,3));
  assert.ok(comp(),'La primera falla quedó en el historial');
  const c1=comp();
  // segunda falla del mismo componente (la simulación solo ofrece máquinas con una falla reciente)
  assert.ok(menuSimular(w.s).PM.find(x=>x.id==='repetitiva').falta===null);
  w.hacer('simular',{agente:'PM',tipo:'repetitiva',semilla:1},'sistema');
  w.hasta(sumarDias(w.s.hoy,3));
  w.hacer('simular',{agente:'PM',tipo:'repetitiva',semilla:1},'sistema');
  w.hasta(sumarDias(w.s.hoy,3));
  const hist=historiaDe(w.s,maquina(w,id),'CORRECTIVA');
  assert.ok(hist.length>=3&&hist.filter(h=>h.componente===c1).length>=3,'Tres fallas del mismo componente');
  assert.equal(indicadoresDeterioro(w.s,maquina(w,id)).indicadores.find(x=>x.id==='rep').estado,'CRITICO');
  mant(w.s).ultimaEval=null;evaluacionSemanal(w.s);
  assert.ok(mant(w.s).reemplazos.some(r=>r.slot===id&&r.motivos.some(m=>/repetitivas/.test(m))),'Se activó la comparación de alternativas, no una orden de compra directa');
});

test('S7. Obsolescencia: se evalúa conservar o reemplazar; no es una compra automática y queda registrada la comparación',()=>{
  const w=mundo('normal'),r=sim(w,'obsolescencia',4),c=w.s.sim.corridas.at(-1);
  assert.equal(r.aplicado,true);assert.equal(c.ref.tipo,'reemplazo');
  const ev=mant(w.s).reemplazos.find(x=>x.id===c.ref.id);
  assert.ok(ev.motivos.some(m=>/Obsolescencia/.test(m)));
  assert.ok(ev.comparacion.conservar.vp>0&&ev.comparacion.reemplazar.vp>0);
  assert.ok(['CONSERVAR','COMPRA_AUTOMATICA','NO_FACTIBLE'].includes(ev.estado));
  assert.equal(maquina(w,ev.activo).obsoleto,true);
  if(ev.estado==='COMPRA_AUTOMATICA')assert.ok(ev.inversion.total>0&&w.s.inversiones.some(i=>i.id===ev.inversion.id));
  else assert.equal(w.s.inversiones?.length||0,0,'Sin conveniencia o sin presupuesto no se compra nada');
});

test('S8. Condición irreparable o insegura: se bloquea de inmediato, no vuelve a servicio por reparación y solo la reemplazo la libera',()=>{
  const w=mundo('normal'),a0=maquina(w,'M06');
  const r=bloquearPorSeguridad(w.s,a0,{motivo:'Fisura estructural en el bastidor'});
  w.minutos(5);
  assert.equal(r.evaluacion.estado,'COMPRA_AUTOMATICA','M06 cabe en el presupuesto: se compra');
  assert.ok(maquina(w,'M06').bloqueoSeguridad&&maquina(w,'M06').intervencion,'Bloqueada de inmediato');
  assert.equal(r.evaluacion.forzado,true);
  // pasa la reparación "de evaluación" y la máquina sigue bloqueada
  w.hasta(sumarDias(w.s.hoy,2));
  if(r.evaluacion.llegada>w.s.hoy){
    const a=maquina(w,'M06');
    assert.ok(a.bloqueoSeguridad&&a.intervencion&&absDe(w.s)<a.intervencion.hasta,'Sigue bloqueada hasta que llegue el equipo nuevo');
  }
  w.hasta(sumarDias(r.evaluacion.llegada,3));
  const nuevo=w.s.activos.find(x=>x.slot==='M06');
  assert.equal(nuevo.id,'M06-N1');assert.ok(!nuevo.bloqueoSeguridad&&!nuevo.intervencion,'El equipo nuevo entra limpio y liberado');
  assert.equal(w.s.activosRetirados.find(x=>x.id==='M06').estado,'RETIRADO');
});

test('S9. Condición insegura sin presupuesto: no se compra nada, la máquina sigue bloqueada y se proponen alternativas; al recuperar presupuesto se vuelve a evaluar',()=>{
  const w=mundo('normal');
  w.s.inversiones=[{id:'INV-X',tipo:'MAQUINARIA',total:99999999,estado:'ORDEN_EMITIDA'}];
  const r=bloquearPorSeguridad(w.s,maquina(w,'M06'),{});
  assert.equal(r.evaluacion.estado,'NO_FACTIBLE');assert.equal(w.s.inversiones.length,1);
  w.hasta(sumarDias(w.s.hoy,6));
  assert.ok(maquina(w,'M06').intervencion&&maquina(w,'M06').bloqueoSeguridad,'Bloqueada: no hay equipo nuevo ni reparación posible');
  w.s.inversiones=[];                                                  // vuelve el presupuesto
  mant(w.s).ultimaEval=null;
  w.hasta(sumarDias(w.s.hoy,8));
  const evs=mant(w.s).reemplazos.filter(x=>x.slot==='M06');
  assert.ok(evs.length>=2&&evs.some(x=>x.estado==='NO_FACTIBLE_CERRADO'),'La evaluación anterior quedó cerrada y se hizo otra');
  assert.ok(['COMPRA_AUTOMATICA','COMPLETADO','INSTALANDO'].includes(evs.at(-1).estado),'Con presupuesto se compra');
});

test('S10. No se duplican incidencias: una máquina con falla abierta no recibe otra y, sin máquinas libres, el menú dice qué falta',()=>{
  const w=mundo('normal');
  const n=w.s.activos.filter(a=>a.modo!=='SERVICIO').length;
  for(let i=0;i<n;i++)sim(w,'falla_leve',i+1);
  const abiertas=w.s.ordenesTrabajo.filter(o=>o.tipo==='CORRECTIVA'&&o.estado==='PROGRAMADA');
  assert.equal(new Set(abiertas.map(o=>o.activo)).size,abiertas.length,'Una orden por máquina');
  assert.match(menuSimular(w.s).PM.find(x=>x.id==='falla').falta,/ya tienen una falla/);
  w.falla('simular',{agente:'PM',tipo:'falla_grave'},'sistema',/No se puede simular/);
});

// ---------- Vehículos: se provocan desde TMS y Abastecimiento ----------
const simA=(w,agente,tipo,semilla=7)=>w.hacer('simular',{agente,tipo,semilla},'sistema').resultado;

test('S11. Avería de camión simulada desde TMS: orden con diagnóstico y pruebas, vehículo al taller, y se resuelve sola',()=>{
  const w=mundo('normal'),r=simA(w,'A5','veh_averia',9),c=w.s.sim.corridas.at(-1);
  assert.equal(r.aplicado,true);assert.equal(c.ref.tipo,'otv');
  const ot=mant(w.s).vot.find(o=>o.id===c.ref.id);
  assert.equal(ot.tipo,'CORRECTIVA');assert.ok(ot.fases[0].fase==='DIAGNOSTICO'&&ot.fases.some(f=>f.fase==='PRUEBAS_TECNICAS'));
  assert.equal(estadoCorrida(w.s,c),'ABIERTO');
  w.minutos(5);
  assert.equal(w.s.vehiculos.find(v=>v.id===ot.unidad).estado,'EN_TALLER');
  w.hasta(sumarDias(w.s.hoy,4));
  assert.equal(estadoCorrida(w.s,c),'RESUELTO');
  assert.notEqual(w.s.vehiculos.find(v=>v.id===ot.unidad).estado,'EN_TALLER');
});

test('S12. Falla frigorífica: solo en camiones con frío, el componente es el sistema frigorífico y exige liberación sanitaria',()=>{
  const w=mundo('normal'),r=simA(w,'A5','veh_frio',4),c=w.s.sim.corridas.at(-1);
  assert.equal(r.aplicado,true);
  const ot=mant(w.s).vot.find(o=>o.id===c.ref.id),u=w.s.vehiculos.find(v=>v.id===ot.unidad);
  assert.equal(ot.componente,'Sistema frigorífico');
  assert.ok(ot.fases.some(f=>f.fase==='LIBERACION_SANITARIA'),'Un camión frío vuelve con liberación sanitaria');
  assert.ok(u&&unidad(w.s,ot.unidad).frio,'La unidad tiene sistema frigorífico');
});

test('S13. Cisterna indisponible y recolector averiado se provocan desde Abastecimiento y el sistema reorganiza la recolección',()=>{
  const w=mundo('normal');
  const r=simA(w,'A3','cis_indisponible',2),c=w.s.sim.corridas.at(-1);
  assert.equal(r.aplicado,true);assert.match(c.titulo,/Cisterna indisponible/);
  w.minutos(5);
  const ot=mant(w.s).vot.find(o=>o.id===c.ref.id);
  assert.ok(['AVERIADA','MANTENIMIENTO'].includes(acopio(w.s).cisternas.find(x=>x.id===ot.unidad).estado));
  const r2=simA(w,'A3','rec_averia',2),c2=w.s.sim.corridas.at(-1);
  assert.equal(r2.aplicado,true);assert.match(c2.titulo,/recolector/i);
  w.hasta(sumarDias(w.s.hoy,4));
  assert.equal(estadoCorrida(w.s,c),'RESUELTO');assert.equal(estadoCorrida(w.s,c2),'RESUELTO');
});

test('S14. Condición de un componente del vehículo: la advertencia adelanta el preventivo y la crítica retira la unidad',()=>{
  const w=mundo('normal');
  simA(w,'A5','veh_cond_adv',3);const c1=w.s.sim.corridas.at(-1);
  assert.equal(c1.ref.tipo,'condicion_veh');assert.ok(!mant(w.s).vot.some(o=>o.tipo==='CORRECTIVA'));
  const u1=c1.ref.id;
  assert.ok(mant(w.s).veh.tecnicas.some(x=>x.unidad===u1&&x.disparador==='CONDICION'),'Evaluación técnica registrada');
  assert.ok(otAbierta(w.s,u1,'PREVENTIVA')||mant(w.s).veh.tecnicas.at(-1).resultado,'Preventivo adelantado o vigilancia explícita');
  const w2=mundo('normal');simA(w2,'A5','veh_cond_crit',3);const c2=w2.s.sim.corridas.at(-1);
  assert.equal(c2.ref.tipo,'otv');assert.equal(mant(w2.s).vot.find(o=>o.id===c2.ref.id).tipo,'CORRECTIVA');
});
