// A4 WMS autónomo: pruebas de la sección 22 de la especificación.
// Las cotas usan los porcentajes de la especificación (no los de calidad_cfg.js), así que cambiar la configuración rompe la prueba.
// Las probabilidades se prueban por separado, con la semilla del estado y muestras grandes: el resultado es el mismo en cada corrida
// y las cotas son de ±3 desviaciones estándar (las semillas son fijas: no hay corridas distintas), de modo que una regla mal configurada (por ejemplo 90/10 en lugar de 95/5) siempre las rompe.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mundo,PEDIDO_300} from './sie_mundo.mjs';
import {ejecutar} from '../lib/sie/motor.js';
import {avanzarReloj,ponerReloj,tick,automatizar} from '../lib/sie/orquestador.js';
import {empezarCuarentena,abrirExtraordinaria,bloqueoDirecto} from '../lib/sie/calidad.js';
import {CALIDAD_CFG,cuarentenaMin,inspeccionMin} from '../lib/sie/calidad_cfg.js';
import {fijarSemilla} from '../lib/sie/azar.js';
import {absDe,absDeFecha,MIN_DIA} from '../lib/sie/reloj.js';
import {registrarParada,ventanaOP} from '../lib/sie/planta.js';
import {sanitariaMin} from '../lib/sie/mantenimiento.js';
import {wes,lugarRack,ocupacionRack,ALMACENES_ACTIVOS} from '../lib/sie/wes.js';
import {abrirIncidente,CATALOGO,menuIncidentes} from '../lib/sie/incidentes_wms.js';
import {estadosFinancieros} from '../lib/sie/contabilidad.js';
import {vistaWMS} from '../lib/sie/wms.js';
import {vistaA4} from '../lib/sie/vista_a4.js';
import {conteo} from '../lib/sie/logistica.js';

// ---------- Utilidades ----------
// Lotes de prueba en un almacén archivado (sin paletas ni tareas de piso): solo ejercitan el motor de calidad.
function lotes(w,n,{prefijo='T',producto='PRD-001',maquinas=['M05']}={}){
  const ids=[];
  for(let i=0;i<n;i++){
    const l={id:`LT-${prefijo}-${i}`,producto,almacen:'ALM-AQP',cajas:60,estado:'EN_INSPECCION',vence:'2027-06-09',producido:w.s.hoy,origen:'Prueba',equipo:null,ubicacion:'Q-INSP',historial:[],maquinas:[...maquinas]};
    w.s.lotes.push(l);empezarCuarentena(w.s,l);ids.push(l.id);
  }
  return ids;
}
const cuenta=(w,ids,f)=>ids.filter(id=>f(w.lote(id))).length;
const evalMin=cuarentenaMin(60);                          // cuarentena de un lote de 60 cajas
// Cota de ±3 desviaciones estándar para una proporción p sobre n sorteos.
const cota=(n,p)=>{const m=n*p,d=3*Math.sqrt(n*p*(1-p));return [Math.max(0,Math.floor(m-d)),Math.ceil(m+d)];};
const dentro=(x,[a,b],msg)=>assert.ok(x>=a&&x<=b,`${msg}: ${x} fuera de [${a}, ${b}]`);
const logDe=(w,ids,esc)=>w.s.calidadLog.filter(x=>ids.includes(x.lote)&&(!esc||x.escenario===esc));

// ---------- 1. Funcionamiento normal ----------
test('Normal: 95 % de liberación directa y 5 % de inspección de rutina; la rutina termina siempre en liberación',()=>{
  const w=mundo('normal'),N=600,ids=lotes(w,N);
  avanzarReloj(w.s,evalMin+5);
  const rutina=cuenta(w,ids,l=>l.fase==='INSPECCION'),libres=cuenta(w,ids,l=>l.estado==='LIBERADO');
  assert.equal(rutina+libres,N,'Todo lote termina su evaluación en liberación directa o en rutina');
  dentro(rutina,cota(N,0.05),'Inspecciones de rutina (5 %)');
  assert.equal(cuenta(w,ids,l=>l.estado==='RETENIDO'),0,'En el escenario normal el bloqueo es 0 %');
  const log=logDe(w,ids,'NORMAL');
  assert.equal(log.length,N,'Un solo sorteo por lote, registrado con escenario, evento, lote, probabilidades y resultado');
  for(const x of log){assert.equal(x.evento,'Fin de la evaluación');assert.ok(x.hora&&x.fecha&&x.u>=0&&x.u<1);assert.ok(Math.abs(Object.values(x.probabilidades).reduce((a,b)=>a+b,0)-1)<1e-9);}
  avanzarReloj(w.s,inspeccionMin(60)+5);
  assert.equal(cuenta(w,ids,l=>l.estado==='LIBERADO'),N,'El 100 % de las inspecciones de rutina sin incidencias termina liberado');
  assert.equal(cuenta(w,ids,l=>l.fase),0);
});

test('Semilla: la misma semilla repite los sorteos y otra semilla los cambia',()=>{
  const corre=semilla=>{const w=mundo('normal');fijarSemilla(w.s,semilla);const ids=lotes(w,150);avanzarReloj(w.s,evalMin+5);return logDe(w,ids,'NORMAL').map(x=>`${x.lote}:${x.u}:${x.resultado}`).join('|');};
  const a=corre(777),b=corre(777),c=corre(778);
  assert.equal(a,b,'Misma semilla, mismo resultado');
  assert.notEqual(a,c,'Otra semilla, otros sorteos');
});

// ---------- 2. Falla de máquina ----------
test('Falla no grave sobre lotes en cuarentena: 95 % de bloqueo y 5 % de liberación; la evaluación normal se cancela',()=>{
  const w=mundo('normal'),N=600,ids=lotes(w,N,{prefijo:'F'});
  for(const id of ids)assert.ok(abrirExtraordinaria(w.s,w.lote(id),{escenario:'FALLA_MAQUINA',causa:'Falla no grave de prueba'}));
  avanzarReloj(w.s,inspeccionMin(60)+5);
  const bloqueados=cuenta(w,ids,l=>l.estado==='RETENIDO'),liberados=cuenta(w,ids,l=>l.estado==='LIBERADO');
  assert.equal(bloqueados+liberados,N);
  dentro(liberados,cota(N,0.05),'Liberaciones tras falla no grave (5 %)');
  const log=logDe(w,ids,'FALLA_MAQUINA_NO_GRAVE');
  assert.equal(log.length,N,'Cada lote tiene su sorteo registrado');
  assert.deepEqual(Object.keys(log[0].probabilidades).sort(),['BLOQUEAR','LIBERAR']);
  // Cancelación de liberaciones normales incompatibles: al vencer la evaluación normal no se sortea nada más.
  avanzarReloj(w.s,evalMin);
  assert.equal(logDe(w,ids,'NORMAL').length,0,'La evaluación normal quedó cancelada por la causa extraordinaria');
  assert.equal(cuenta(w,ids,l=>l.estado==='RETENIDO'),bloqueados,'Un lote bloqueado no se vuelve a decidir');
});

test('Falla sobre un lote que ya está en inspección: 100 % de bloqueo',()=>{
  const w=mundo('normal'),N=500,ids=lotes(w,N,{prefijo:'I'});
  avanzarReloj(w.s,evalMin+5);
  const enInspeccion=ids.filter(id=>w.lote(id).fase==='INSPECCION');
  assert.ok(enInspeccion.length>=10,`Hace falta una muestra de lotes en inspección (hay ${enInspeccion.length})`);
  for(const id of enInspeccion)assert.ok(abrirExtraordinaria(w.s,w.lote(id),{escenario:'FALLA_MAQUINA',causa:'Falla sobre lote en inspección'}));
  avanzarReloj(w.s,inspeccionMin(60)+5);
  assert.equal(cuenta(w,enInspeccion,l=>l.estado==='RETENIDO'),enInspeccion.length,'Todos bloqueados: la rutina ya no puede liberar');
});

test('Falla grave: bloquea el 100 % de los lotes afectados que aún no se liberaron; un lote liberado o de otra máquina conserva su estado; la máquina vuelve sola',()=>{
  const w=mundo('normal'),N=120,ids=lotes(w,N,{prefijo:'G'}),[otra]=lotes(w,1,{prefijo:'GO',maquinas:['ACT-OTRA']}),[liberado]=lotes(w,1,{prefijo:'GL'});
  w.lote(liberado).estado='LIBERADO';w.lote(liberado).fase=null;
  const ot=registrarParada(w.s,{activo:'M05',horas:4,motivo:'Falla grave de prueba'},{actor:'Prueba'});
  avanzarReloj(w.s,1);
  const a=w.s.activos.find(x=>x.id==='M05');
  assert.equal(a.intervencion.gravedad,'GRAVE');
  avanzarReloj(w.s,inspeccionMin(60)+5);
  assert.equal(cuenta(w,ids,l=>l.estado==='RETENIDO'),N,'Falla grave: bloqueo seguro');
  assert.ok(logDe(w,ids,'FALLA_MAQUINA').every(x=>x.probabilidades.bloquear===1&&x.resultado==='bloquear'));
  assert.equal(w.lote(liberado).estado,'LIBERADO');
  assert.notEqual(w.lote(otra).estado,'RETENIDO','Una máquina distinta no bloquea el lote (sigue su ciclo normal)');
  assert.deepEqual(a.intervencion.fases.map(f=>f.fase),['DIAGNOSTICO','ESPERA_RECURSOS','REPARACION','PRUEBAS_TECNICAS','LIBERACION_SANITARIA'],'Falla grave: el repuesto especial se consigue con Abastecimiento');
  // Recuperación técnica y sanitaria: diagnóstico + espera de recursos + reparación + pruebas + liberación sanitaria (75 min con limpieza), sin intervención de nadie.
  const fs=Object.fromEntries(a.intervencion.fases.map(f=>[f.fase,f.fin-f.ini]));
  assert.equal(fs.DIAGNOSTICO,45);assert.equal(fs.REPARACION,4*60);assert.equal(fs.PRUEBAS_TECNICAS,30);assert.equal(fs.LIBERACION_SANITARIA,sanitariaMin(a,{limpieza:true}).total);
  avanzarReloj(w.s,a.intervencion.hasta-absDe(w.s)+5);
  assert.equal(a.intervencion,null,'La máquina vuelve a servicio sola');
  assert.equal(w.s.ordenesTrabajo.find(o=>o.id===ot.id).estado,'CERRADA');
});

test('Falla de máquina durante la fabricación: la orden se interrumpe y lo incompleto queda bloqueado, sin lote en el WMS',()=>{
  const w=mundo('normal');
  const pl=w.s.plan.find(x=>x.estado==='PROGRAMADO'&&!x.iniciada);
  assert.ok(pl,'Hay una orden por fabricar');
  const v=ventanaOP(w.s,pl);
  avanzarReloj(w.s,Math.max(1,v.inicio+(v.fin-v.inicio)*0.5-absDe(w.s)));
  assert.ok(pl.iniciada,'La orden ya está en fabricación');
  const a=w.s.activos.find(x=>x.linea===pl.linea),lotesAntes=w.s.lotes.length;
  registrarParada(w.s,{activo:a.id,horas:3,motivo:'Falla durante la fabricación'},{actor:'Prueba'});
  avanzarReloj(w.s,1);
  assert.equal(pl.estado,'INTERRUMPIDA');
  assert.ok(pl.incompleto.bloqueado&&pl.incompleto.cajas>=0,'Lo incompleto queda bloqueado en Producción');
  assert.equal(pl.lote,null,'Una orden interrumpida no genera lote');
  assert.equal(w.s.lotes.length,lotesAntes);
});

// ---------- 3. Bloqueo directo ----------
test('Bloqueo directo: el lote se bloquea al 100 %; máquinas con problema 5 % / 94 % / 1 % (0, 1 y 3), nunca 2 ni más de 3',()=>{
  const w=mundo('normal'),N=300;
  const cuatro=w.s.activos.slice(0,4).map(a=>a.id);
  const ids=lotes(w,N,{prefijo:'B',maquinas:cuatro});
  for(const l of w.s.lotes.filter(x=>!ids.includes(x.id)))l.calidad&&(l.calidad.extraordinario=true);   // solo se elige entre los lotes de la muestra
  const elegidos=[];
  for(let i=0;i<N;i++){const r=bloqueoDirecto(w.s);assert.ok(r.ok,r.mensaje);elegidos.push(r.lote);}
  assert.equal(new Set(elegidos).size,N,'Cada lote se elige una sola vez');
  avanzarReloj(w.s,inspeccionMin(60)+5);
  assert.equal(cuenta(w,elegidos,l=>l.estado==='RETENIDO'),N,'Bloqueo directo: 100 %');
  const dist={};for(const x of logDe(w,elegidos,'BLOQUEO_DIRECTO').filter(x=>x.evento==='Máquinas con problema'))dist[x.resultado]=(dist[x.resultado]||0)+1;
  const c={0:0.05,1:0.94,3:0.01};                      // valores de la especificación, no de la configuración
  assert.equal(Object.values(dist).reduce((a,b)=>a+b,0),N);
  dentro(dist[0]||0,cota(N,c[0]),'Ninguna máquina con problema (5 %)');
  dentro(dist[1]||0,cota(N,c[1]),'Una máquina con problema (94 %)');
  dentro(dist[3]||0,cota(N,c[3]),'Tres máquinas con problema (1 %)');
  assert.equal(dist[2]||0,0,'Dos máquinas: 0 %');
  assert.equal(dist[4]||0,0,'Más de tres: 0 %');
});

test('Bloqueo directo: solo se revisan las máquinas de la ruta del lote y cada una se recupera sola (revisión, reparación, limpieza y liberación sanitaria)',()=>{
  const w=mundo('normal');
  for(const l of w.s.lotes)if(l.calidad)l.calidad.extraordinario=true;
  const [id]=lotes(w,1,{prefijo:'R',maquinas:['M05']});
  const r=bloqueoDirecto(w.s);
  assert.equal(r.lote,id);
  assert.deepEqual(r.revisadas,['M05']);
  const tocadas=w.s.activos.filter(a=>a.intervencion&&a.intervencion.lote===id).map(a=>a.id);
  assert.deepEqual(tocadas,['M05'],'Ninguna máquina ajena al lote se detiene');
  const a=w.s.activos.find(x=>x.id==='M05'),fases=a.intervencion.fases.map(f=>f.fase);
  assert.equal(fases[0],'REVISION');assert.equal(fases.at(-1),'LIBERACION_SANITARIA');
  assert.equal(a.intervencion.fases[0].fin-a.intervencion.fases[0].ini,CALIDAD_CFG.revisionMaquinaMin,'Revisión de 30 minutos por máquina');
  if(a.intervencion.problema)assert.deepEqual(fases.filter(f=>f!=='ESPERA_RECURSOS'),['REVISION','REPARACION','PRUEBAS_TECNICAS','LIBERACION_SANITARIA']);
  avanzarReloj(w.s,3*MIN_DIA);
  assert.equal(a.intervencion,null,'La máquina se recuperó sola');
  assert.equal(w.s.ordenesTrabajo.filter(o=>o.activo===a.id&&o.tipo==='CORRECTIVA'&&o.estado!=='CERRADA').length,0);
  assert.equal(w.lote(id).estado,'RETENIDO','El lote sigue bloqueado aunque las máquinas estén bien');
});

// ---------- 4. Prioridades ----------
test('Una causa extraordinaria manda sobre el flujo normal y gana la decisión más restrictiva',()=>{
  const w=mundo('normal'),ids=lotes(w,300,{prefijo:'P'});
  for(const id of ids)abrirExtraordinaria(w.s,w.lote(id),{escenario:'FALLA_MAQUINA',causa:'Falla no grave'});
  const aLiberar=ids.filter(id=>w.lote(id).calidad.previsto==='LIBERAR');
  assert.ok(aLiberar.length>=3,`Hace falta una muestra de lotes que iban a liberarse (hay ${aLiberar.length})`);
  for(const id of aLiberar)assert.ok(abrirExtraordinaria(w.s,w.lote(id),{escenario:'FALLA_MAQUINA',causa:'Segunda causa grave',grave:true}));
  avanzarReloj(w.s,inspeccionMin(60)+5);
  assert.equal(cuenta(w,aLiberar,l=>l.estado==='RETENIDO'),aLiberar.length,'La causa grave vuelve restrictiva la decisión final');
  for(const id of aLiberar)assert.ok(w.lote(id).calidad.causas.length===2,'Se guardan todas las causas');
  // Un lote ya decidido no se vuelve a sortear.
  const decidido=aLiberar[0];assert.equal(abrirExtraordinaria(w.s,w.lote(decidido),{escenario:'FALLA_MAQUINA',causa:'Otra'}),false);
});

// ---------- 5. Reloj, pausa, aceleración y persistencia ----------
test('Avanzar de una vez o en pasos pequeños da exactamente el mismo resultado: ningún acontecimiento se pierde',()=>{
  const a=mundo('normal'),ids=lotes(a,150,{prefijo:'C'}),b={s:structuredClone(a.s)};
  const total=evalMin+inspeccionMin(60)+30;
  avanzarReloj(a.s,total);
  for(let t=0;t<total;t+=180)avanzarReloj(b.s,Math.min(180,total-t));
  const firma=w=>JSON.stringify({log:w.s.calidadLog.map(x=>[x.lote,x.escenario,x.resultado,x.abs,x.u]),lotes:ids.map(id=>{const l=w.s.lotes.find(x=>x.id===id);return [l.estado,l.fase];}),abs:absDe(w.s)});
  assert.equal(firma(b),firma(a));
});

test('Pausa y aceleración: en pausa no avanza nada; al reanudar no se salta el tiempo en pausa; ×1800 equivale a avanzar esos minutos',()=>{
  const w=mundo('normal'),T=1_800_000_000_000;
  ponerReloj(w.s,{corriendo:true,vel:60},T);
  const a0=absDe(w.s);
  tick(w.s,T+10_000);                                    // 10 s reales a ×60 = 10 min simulados
  assert.ok(Math.abs(absDe(w.s)-a0-10)<1e-6,`avanzó ${absDe(w.s)-a0} min`);
  ponerReloj(w.s,{corriendo:false},T+10_000);
  const pausa=absDe(w.s);
  tick(w.s,T+3_600_000);
  assert.equal(absDe(w.s),pausa,'En pausa el reloj no avanza');
  ponerReloj(w.s,{corriendo:true,vel:1800},T+3_600_000);
  tick(w.s,T+3_600_000+2_000);                           // 2 s reales a ×1800 = 60 min simulados
  assert.ok(Math.abs(absDe(w.s)-pausa-60)<1e-6,'Reanuda desde donde quedó y a la nueva velocidad');
  // Equivalencia: lo acelerado deja el mismo estado que avanzar directamente esos minutos.
  const x=mundo('normal'),y={s:structuredClone(x.s)};
  ponerReloj(x.s,{corriendo:true,vel:1800},T);tick(x.s,T+20_000);avanzarReloj(y.s,600);
  assert.equal(absDe(x.s),absDe(y.s));
  assert.deepEqual(x.s.lotes.map(l=>[l.id,l.estado,l.cajas]),y.s.lotes.map(l=>[l.id,l.estado,l.cajas]));
});

test('Persistencia: ubicaciones, tareas, agenda y secuencia de sorteos sobreviven a guardar y recargar, y el futuro es idéntico',()=>{
  const a=mundo('normal');
  a.hacer('nuevo_pedido',PEDIDO_300(a),'ejecutivo');a.decidir('DESCUENTO','APROBAR','Volumen');a.hacer('aceptar_alternativa',{opcion:'A'},'cliente');
  const ids=lotes(a,60,{prefijo:'S'});
  avanzarReloj(a.s,evalMin-10);
  const copia=JSON.parse(JSON.stringify(a.s)),b={s:copia};
  for(const k of ['palets','movimientos'])assert.deepEqual(copia.wms[k],a.s.wms[k],`wms.${k} se conserva`);
  assert.deepEqual(wes(copia).tareas,wes(a.s).tareas);assert.deepEqual(wes(copia).agenda,wes(a.s).agenda);
  assert.deepEqual(copia.azar,a.s.azar,'La secuencia de sorteos continúa donde iba');
  avanzarReloj(a.s,3*MIN_DIA);avanzarReloj(b.s,3*MIN_DIA);
  assert.deepEqual(b.s.calidadLog,a.s.calidadLog);
  assert.deepEqual(b.s.wms.palets,a.s.wms.palets);
  assert.deepEqual(copia.lotes.map(l=>[l.id,l.estado,l.cajas]),a.s.lotes.map(l=>[l.id,l.estado,l.cajas]));
});

// ---------- 6. Inventario ----------
test('Selección automática de ubicaciones y saturación: lo que rota rápido va cerca del despacho y abajo; sin lugar no se inventan posiciones',()=>{
  const w=mundo('normal'),s=w.s;
  const fresca=lugarRack(s,'ALM-FRIO','PRD-003'),uht=lugarRack(s,'ALM-HUA','PRD-001'),evap=lugarRack(s,'ALM-HUA','PRD-002');
  assert.ok(fresca&&uht&&evap);
  assert.equal(lugarRack(s,'ALM-HUA','PRD-003'),null,'Lo refrigerado no entra a un rack seco');
  assert.equal(lugarRack(s,'ALM-FRIO','PRD-001'),null,'Lo seco no entra a la cámara fría');
  const nivel=u=>Number(u.split('-').at(-1));
  assert.equal(nivel(fresca),1,'La leche fresca (rotación rápida) va en el nivel más bajo');
  // Saturación: se ocupan todas las posiciones; el WMS dice que no hay lugar y el total de posiciones no cambia.
  const antes=ocupacionRack(s,'ALM-HUA');
  const E=s.wms;let n=0;
  while(true){const u=lugarRack(s,'ALM-HUA','PRD-001');if(!u)break;E.palets.push({id:`HU-SAT-${n++}`,lote:'LT-X',producto:'PRD-001',almacen:'ALM-HUA',ubicacion:u,cajas:1});if(n>5000)assert.fail('Debe agotarse el rack');}
  const lleno=ocupacionRack(s,'ALM-HUA');
  assert.equal(lleno.total,antes.total,'No se crean posiciones nuevas');
  assert.equal(lleno.usados,lleno.total);
  assert.equal(lugarRack(s,'ALM-HUA','PRD-002'),null);
});

test('Conteo cíclico automático: queda registrado con esperado, encontrado, responsable, fecha, ubicación e investigación, y nunca crea inventario',()=>{
  const w=mundo('normal');
  avanzarReloj(w.s,45*MIN_DIA);
  const E=wes(w.s);
  assert.ok(E.conteos.length>=40,`Un conteo por día (hay ${E.conteos.length})`);
  for(const c of E.conteos){
    for(const k of ['lote','ubicacion','esperado','encontrado','responsable','fecha','investigacion','resultado'])assert.notEqual(c[k],undefined,`Falta ${k}`);
    if(c.resultado==='SIN_DIFERENCIA')assert.equal(c.esperado,c.encontrado);
    if(c.resultado==='DESCARTADO')assert.equal(c.reconteo.resultado,c.esperado,'El reconteo descartó la diferencia: el saldo no cambia');
    if(c.resultado==='ESCALADO')assert.ok(Math.abs(c.encontrado-c.esperado)>w.s.politicas.toleranciaAjusteCajas);
  }
  assert.ok(E.conteos.filter(c=>c.resultado==='SIN_DIFERENCIA').length>=E.conteos.length*0.7,'La mayoría de los conteos no encuentra diferencia');
  assert.ok(w.s.lotes.every(l=>l.cajas>=0));
  const v=vistaWMS(w.s);
  for(const l of w.s.lotes.filter(x=>!w.s.almacenes.find(a=>a.id===x.almacen)?.archivado))assert.equal(v.palets.filter(p=>p.lote===l.id).reduce((t,p)=>t+p.cajas,0),l.cajas,`Paletas de ${l.id}`);
});

test('Diferencia mayor que la tolerancia: no se ajusta sola; hasta 2 cajas sí y queda registrado',()=>{
  const w=mundo('normal'),l=w.s.lotes.find(x=>x.almacen==='ALM-HUA'&&x.estado==='LIBERADO'&&x.cajas>10);
  const c0=l.cajas;
  conteo(w.s,{lote:l.id,contado:c0-2},{actor:'Prueba'});
  assert.equal(l.cajas,c0-2);
  conteo(w.s,{lote:l.id,contado:c0-8},{actor:'Prueba'});
  assert.equal(l.cajas,c0-2,'La diferencia mayor queda pendiente de la regla ALM-04');
  assert.ok(w.s.aprobaciones.some(a=>a.estado==='PENDIENTE'&&a.tipo==='AJUSTE'));
});

// ---------- 7. Incidencias ----------
function preparar(){
  const w=mundo();
  w.hacer('nuevo_pedido',PEDIDO_300(w),'ejecutivo');w.decidir('DESCUENTO','APROBAR','Volumen y potencial comercial');w.hacer('aceptar_alternativa',{opcion:'A'},'cliente');
  const f=w.s.facturas?.[0];if(f)w.hacer('cobrar',{factura:f.id},'tesoreria');
  w.hastaHora(w.d(2),'15:00');
  return w;
}
test('Los incidentes del catálogo (más de 14 tipos) se resuelven solos en 10 pasos, con verificación, costos registrados y libro cuadrado',()=>{
  assert.ok(CATALOGO.length>=14);
  const resueltos=[];
  for(const t of CATALOGO){
    const w=preparar(),m=menuIncidentes(w.s).find(x=>x.id===t.id);
    if(m.falta)continue;
    const pend=w.s.aprobaciones.filter(a=>a.estado==='PENDIENTE').length;
    const r=abrirIncidente(w.s,t.id);assert.ok(r.ok!==false,`${t.id}: ${r.mensaje}`);
    avanzarReloj(w.s,60*14);
    const inc=wes(w.s).incidencias.at(-1);
    assert.equal(inc.tipo,t.id);assert.equal(inc.estado,'CERRADO',`${t.id} debe cerrarse solo`);
    assert.equal(inc.pasos.filter(p=>p.estado==='HECHO').length,10,`${t.id}: 10 pasos`);
    assert.ok(inc.verificacion?.ok,`${t.id}: verificación final`);
    assert.ok(estadosFinancieros(w.s).cuadra,`${t.id}: el libro y el balance cuadran`);
    assert.equal(w.s.aprobaciones.filter(a=>a.estado==='PENDIENTE').length,pend,`${t.id}: no pide aprobaciones a una persona`);
    assert.ok(inc.costoTotal===undefined||inc.costoTotal>=0);
    resueltos.push(t.id);
  }
  assert.ok(resueltos.length>=10,`Se probaron ${resueltos.length} tipos sin preparación especial`);
});

test('Costos extraordinarios y replanificación: una falla de montacargas deja costo registrado y avisa a otros agentes',()=>{
  const w=preparar(),e0=w.s.eventos.length;
  abrirIncidente(w.s,'MC_FALLA');avanzarReloj(w.s,60*14);
  const inc=wes(w.s).incidencias.at(-1);
  assert.ok(inc.costoTotal>0,'Se registró el costo extraordinario');
  assert.ok(inc.costos.length>0,'Cada costo queda con su tarifa, cantidad y motivo');
  assert.ok(w.s.eventos.slice(e0).some(x=>x.agente==='A4'&&x.para&&x.para!=='A4'),'A4 coordina con otro agente');
  assert.ok(estadosFinancieros(w.s).cuadra);
});

// ---------- 8. Vista del agente ----------
test('La vista A4 trae por producto disponible, cuarentena e inspección con su peso y volumen; reservado y bloqueado viajan aparte para las fichas',()=>{
  const w=mundo('normal'),v=vistaA4(w.s);
  assert.ok(v.inventario.length>=3);
  for(const p of v.inventario){
    for(const k of ['disponible','cuarentena','inspeccion'])assert.equal(typeof p[k],'number',k);
    assert.deepEqual(Object.keys(p.kg).sort(),['cuarentena','disponible','inspeccion'],'Peso por estado');
    assert.deepEqual(Object.keys(p.m3).sort(),['cuarentena','disponible','inspeccion'],'Volumen por estado');
    assert.ok(p.kgCaja>0&&p.m3Caja>0);
    assert.equal(p.kg.disponible,p.disponible*p.kgCaja);
  }
  assert.ok(v.lotes.every(l=>l.kg>0&&l.m3>0&&['RECEPCION','CUARENTENA','INSPECCION','DISPONIBLE','BLOQUEADO'].includes(l.categoria)),'Cada lote trae peso, volumen y categoría');
  assert.ok(v.reloj&&v.reloj.hora&&v.reloj.fecha);
  assert.deepEqual(v.frio.rango,[2,5]);
});

// ---------- 9. Piso: varios lotes, recursos, guía ----------
const hastaAbs=(w,abs)=>{const d=abs-absDe(w.s);if(d>0)avanzarReloj(w.s,d);};
function enElPiso(cajas){
  const w=mundo('normal');
  w.hacer('nuevo_pedido',{lineas:[{producto:'PRD-001',cajas}],fecha:w.d(3),pago:'CONTADO'},'ejecutivo');
  w.hacer('aceptar_alternativa',{opcion:'A'},'cliente');
  w.hacer('enviar_solicitud',{},'cliente');
  const r=ejecutar(w.s,{accion:'reloj_hasta',params:{fecha:w.d(3),hora:'00:30'},rol:'sistema'});w.s=r.estado;assert.ok(r.ok,r.error);
  return w;
}
test('Picking de varios lotes en orden FEFO: una entrega mayor que un lote toma el que vence antes y completa con el siguiente',()=>{
  const w=enElPiso(200),e=w.entrega(1);
  const lineas=e.preparacion.lineas;
  assert.ok(new Set(lineas.map(l=>l.lote)).size>=2,'La entrega sale de más de un lote');
  assert.equal(lineas.reduce((t,l)=>t+l.cajas,0),200);
  const vence=lineas.map(l=>l.vence);
  assert.deepEqual([...vence].sort(),vence,'FEFO: primero el que vence antes');
  assert.ok(lineas.every(l=>w.lote(l.lote).estado==='LIBERADO'),'Solo se prepara stock liberado');
  hastaAbs(w,e.piso.tareas.filter(t=>t.tipo==='PICKING').at(-1).finAbs+0.5);
  const enMuelle=w.s.wms.palets.filter(p=>p.staging);
  for(const l of lineas)assert.equal(enMuelle.filter(p=>p.lote===l.lote).reduce((t,p)=>t+p.cajas,0),l.cajas,`En el muelle está lo de ${l.lote}`);
});

test('Competencia por recursos: ningún operario ni equipo hace dos tareas a la vez',()=>{
  const w=enElPiso(260);
  avanzarReloj(w.s,24*60);
  const tareas=wes(w.s).tareas.filter(t=>t.estado==='COMPLETADA');
  assert.ok(tareas.length>=10,`Hubo trabajo de piso (${tareas.length} tareas)`);
  for(const campo of ['operario','equipo']){
    const porRecurso={};
    for(const t of tareas.filter(x=>x[campo]&&x.fin>x.ini))(porRecurso[t[campo]]||(porRecurso[t[campo]]=[])).push(t);
    for(const [r,lista] of Object.entries(porRecurso)){
      lista.sort((a,b)=>a.ini-b.ini);
      for(let i=1;i<lista.length;i++)assert.ok(lista[i].ini>=lista[i-1].fin-1e-6,`${r}: ${lista[i-1].id} y ${lista[i].id} se superponen`);
    }
  }
});

test('Guía antes de la salida: el camión no parte sin guía y sin terminar la carga',()=>{
  const w=enElPiso(100),e=w.entrega(1);
  const carga=e.piso.tareas.at(-1);
  hastaAbs(w,carga.iniAbs+1);
  assert.notEqual(w.entrega(1).estado,'EN_RUTA','Con la carga en curso no sale');
  hastaAbs(w,carga.finAbs+10);   // registro del viaje (5 min) y salida
  const f=w.entrega(1);
  assert.equal(f.estado,'EN_RUTA');
  assert.match(f.guia.id,/^T001-\d{6}$/,'La guía existe y tiene numeración propia');
  assert.ok(f.guia.lineas.length>=1&&f.guia.lineas.every(l=>l.lote&&l.cajas>0),'La guía lista lotes y cantidades');
  assert.equal(f.guia.lineas.reduce((t,l)=>t+l.cajas,0),100);
});
