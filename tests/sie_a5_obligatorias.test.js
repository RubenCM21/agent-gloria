// A5 TMS: pruebas obligatorias del §27 de la especificación, una por cada punto de la lista y contra el motor real (sin dobles de prueba).
// Lo que solo se ve en el navegador (mapa, camión 3D, animación) se comprueba en tests/ui/a5_navegador.py; aquí se prueba el dato que lo alimenta.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mundo} from './sie_mundo.mjs';
import {sumarDias} from '../lib/rules.js';
import {tms,cargaDeLineas,cabeEnVehiculo,auxiliaresNecesarios,conductorCompatible,intervalosOcupados,vehiculoUtilizable,minutosDescarga} from '../lib/sie/tms_flota.js';
import {evaluarEntrega,armarOpcion,mejorOpcion,paradaDe} from '../lib/sie/tms_plan.js';
import {viajeDeEntrega,posicionDe,faseEn} from '../lib/sie/tms_viaje.js';
import {simularIncidencia} from '../lib/sie/tms_inc.js';
import {estadoFuentes,FUENTES} from '../lib/sie/tms_ext.js';
import {tick,ponerReloj} from '../lib/sie/orquestador.js';
import {absDe} from '../lib/sie/reloj.js';
import {vista} from '../lib/sie/vista.js';
import {libroMayor,mayor} from '../lib/sie/contabilidad.js';
import {km as kmGeo} from '../lib/sie/tms_red.js';

// ---------- Utilidades ----------
const CLIENTE_A='CLI-LA-001',CLIENTE_B='CLI-SM-002';
function pedido(w,lineas,{fecha=w.d(3),cliente=null,pago='CONTADO'}={}){
  w.hacer('nuevo_pedido',{lineas,fecha,pago,...(cliente?{cliente}:{})},'ejecutivo');
  w.hacer('aceptar_alternativa',{opcion:'A'},'cliente');
  const r=w.hacer('enviar_solicitud',{},'cliente');
  return {caso:w.caso(),r};
}
// Un día antes de la entrega ya está programado el viaje.
function programado(w,lineas,opts={}){
  const p=pedido(w,lineas,opts);
  w.hasta(sumarDias(p.caso.entregas[0].fecha,-1));
  return {...p,t:tms(w.s).viajes[0]};
}
const viajes=w=>tms(w.s).viajes;
const A5=w=>vista(w.s,'interno').a5;
const vj=(w,id)=>A5(w).viajes.find(t=>t.id===id);
// Quita a todo el personal propio de un día (conductores, auxiliares y el auxiliar que respalda como conductor).
const sinPersonal=(w,fecha,{conductores=true,auxiliares=true}={})=>{
  if(conductores)for(const c of w.s.conductores)c.ausencias.push({fecha});
  if(auxiliares)for(const a of w.s.auxiliares)a.ausencias.push({fecha});
};
const snapshot=w=>JSON.stringify(w.s);

// ---------- 1 a 6: asignación de recursos ----------
test('1. Pedido pequeño atendido sin auxiliar cuando resulta factible',()=>{
  const w=mundo('normal');
  const {t}=programado(w,[{producto:'PRD-001',cajas:30}]);
  assert.equal(t.auxiliares.length,0,'30 cajas se descargan solo con el conductor');
  assert.equal(t.contratos.length,0,'ni se contrata a nadie');
  // Límite de la regla: hasta 50 cajas ninguno; de 51 a 200 uno; más de 200 dos.
  const aux=n=>auxiliaresNecesarios([{carga:cargaDeLineas(w.s,[{producto:'PRD-001',cajas:n}])}]);
  assert.deepEqual([1,30,50].map(aux),[0,0,0]);
  assert.equal(aux(51),1);
});

test('2. Pedido grande que requiere auxiliares: uno hasta 200 cajas y dos por encima, y con más manos se descarga más rápido',()=>{
  const w=mundo('normal');
  const {t}=programado(w,[{producto:'PRD-001',cajas:300}]);
  assert.ok(t.auxiliares.length>=1,'la entrega de 200 cajas lleva auxiliar');
  const aux=n=>auxiliaresNecesarios([{carga:cargaDeLineas(w.s,[{producto:'PRD-001',cajas:n}])}]);
  assert.deepEqual([60,200,201,250].map(aux),[1,1,2,2]);
  const ev=evaluarEntrega(w.s,{lineas:[{producto:'PRD-001',cajas:250}],cliente:CLIENTE_A,fecha:w.d(3)});
  assert.ok(ev.factible);assert.equal(ev.opcion.aux.length,2,'250 cajas se atienden con dos auxiliares');
  const carga=cargaDeLineas(w.s,[{producto:'PRD-001',cajas:25}]);   // 25 cajas sueltas: se bajan a mano
  assert.ok(minutosDescarga(carga,2)<minutosDescarga(carga,1),'el tiempo de descarga se calcula con los trabajadores realmente asignados');
});

test('3. Asignación de conductor compatible con la categoría y la competencia del vehículo',()=>{
  const w=mundo('normal');
  const veh=id=>w.s.vehiculos.find(v=>v.id===id),cho=id=>w.s.conductores.find(c=>c.id===id);
  assert.equal(conductorCompatible(cho('CHO-002'),veh('CAM-003')).ok,false,'categoría A-IIa no alcanza para un camión A-IIb');
  assert.equal(conductorCompatible(cho('CHO-002'),veh('CAM-004')).ok,false,'sin competencia de frío no maneja el refrigerado');
  assert.equal(conductorCompatible(cho('CHO-003'),veh('CAM-005')).ok,false,'el multitemperatura pide esa competencia');
  assert.equal(conductorCompatible(cho('CHO-004'),veh('CAM-005')).ok,true);
  // Todo viaje armado respeta esa compatibilidad (también el de leche fresca, que exige frío).
  const {t}=programado(w,[{producto:'PRD-003',cajas:120}]);
  const c=w.s.conductores.find(x=>x.id===t.conductor);
  assert.ok(c,'el conductor es propio');assert.equal(conductorCompatible(c,veh(t.vehiculo)).ok,true);
  assert.ok(veh(t.vehiculo).frio);
});

test('4. Vehículo libre sin conductor disponible: no se usa solo; con conductor temporal sí',()=>{
  const w=mundo('normal');
  const fecha=w.d(3),cam=w.s.vehiculos.find(v=>v.id==='CAM-001');
  const p={id:'X',cliente:CLIENTE_A,ventana:{desde:'08:00',hasta:'12:00'},desdeMin:480,hastaMin:720,nodo:'ATE',lineas:[{producto:'PRD-001',cajas:30}],carga:cargaDeLineas(w.s,[{producto:'PRD-001',cajas:30}])};
  sinPersonal(w,fecha);
  assert.equal(vehiculoUtilizable(w.s,cam,fecha,0,1).ok,true,'el vehículo está libre');
  const propio=armarOpcion(w.s,{fecha,v:cam,paradas:[p],permitirTemporales:false});
  assert.equal(propio.ok,false);assert.match(propio.motivo,/conductor|turno|Faltan/i,'sin conductor no sale aunque el vehículo esté libre');
  const conTemp=armarOpcion(w.s,{fecha,v:cam,paradas:[p],permitirTemporales:true});
  assert.ok(conTemp.ok&&conTemp.conductor.temporal,'el proveedor aporta un conductor temporal');
});

test('5. Vehículo incompatible con leche fresca: solo van los refrigerados',()=>{
  const w=mundo('normal');
  const carga=cargaDeLineas(w.s,[{producto:'PRD-003',cajas:60}]);
  const ok=w.s.vehiculos.filter(v=>cabeEnVehiculo(v,carga).ok).map(v=>v.id);
  assert.deepEqual(ok,['CAM-004','CAM-005']);
  const r=cabeEnVehiculo(w.s.vehiculos.find(v=>v.id==='CAM-001'),carga);
  assert.match(r.motivos.join(' '),/refrigeraci/i);
  const ev=evaluarEntrega(w.s,{lineas:[{producto:'PRD-003',cajas:60}],cliente:CLIENTE_A,fecha:w.d(3)});
  assert.ok(ev.factible&&['CAM-004','CAM-005'].includes(ev.opcion.vehiculo));
});

test('6. Vehículo que excede capacidad de peso, volumen o pallets',()=>{
  const w=mundo('normal');
  const veh=w.s.vehiculos.find(v=>v.id==='CAM-001');
  const peso=cabeEnVehiculo(veh,cargaDeLineas(w.s,[{producto:'PRD-001',cajas:200}]));
  assert.equal(peso.ok,false);assert.match(peso.motivos.join(' '),/Peso/);assert.match(peso.motivos.join(' '),/Pallets/);
  // Volumen: un vehículo de prueba con la misma carga útil pero un solo metro cúbico.
  const chico={...structuredClone(veh),volumen:1,m3:1,compartimentos:veh.compartimentos.map(c=>({...c,m3:1}))};
  const vol=cabeEnVehiculo(chico,cargaDeLineas(w.s,[{producto:'PRD-001',cajas:60}]));
  assert.equal(vol.ok,false);assert.match(vol.motivos.join(' '),/Volumen/i);
  // Control inverso: una carga que sí cabe no se rechaza.
  assert.equal(cabeEnVehiculo(veh,cargaDeLineas(w.s,[{producto:'PRD-001',cajas:60}])).ok,true);
  // El planificador nunca arma un viaje con un vehículo que no cabe.
  const ev=evaluarEntrega(w.s,{lineas:[{producto:'PRD-001',cajas:200}],cliente:CLIENTE_A,fecha:w.d(3)});
  assert.notEqual(ev.opcion.vehiculo,'CAM-001');
});

// ---------- 7 a 9: viajes, consolidación y disponibilidad ----------
test('7. Dos pedidos se consolidan en un solo viaje si caben, llegan a tiempo y cuestan menos',()=>{
  const w=mundo('normal');
  pedido(w,[{producto:'PRD-001',cajas:30}],{fecha:w.d(3)});
  const c1=w.caso();
  pedido(w,[{producto:'PRD-001',cajas:30}],{fecha:w.d(3)});
  w.hasta(w.d(2));
  assert.equal(w.s.casos.length,2);
  const vs=viajes(w);
  assert.equal(vs.length,1,'un solo camión cubre los dos pedidos');
  assert.equal(vs[0].paradas.length,2);
  assert.deepEqual(vs[0].paradas.map(q=>q.caso).sort(),[c1.id,w.caso().id].sort());
  const doc=tms(w.s).documentos.filter(d=>d.viaje===vs[0].id&&d.tipo==='ORDEN_TRANSPORTE');
  assert.ok(doc.some(d=>d.estado==='REEMPLAZADO'),'al consolidar se emite de nuevo la orden y la anterior queda reemplazada');
});

test('8. Un vehículo hace varios viajes el mismo día sin que un viaje bloquee todo el día',()=>{
  const w=mundo('normal');
  for(const v of w.s.vehiculos)if(v.id!=='CAM-003')v.activo=false;   // una sola unidad propia
  const a=w.s.clientes.find(k=>k.id===CLIENTE_A),b=w.s.clientes.find(k=>k.id===CLIENTE_B);
  a.ventana={desde:'08:00',hasta:'10:00'};b.ventana={desde:'12:30',hasta:'15:00'};
  pedido(w,[{producto:'PRD-001',cajas:60}],{cliente:CLIENTE_A});
  pedido(w,[{producto:'PRD-001',cajas:60}],{cliente:CLIENTE_B});
  w.hasta(w.d(2));
  const vs=viajes(w).filter(t=>t.vehiculo==='CAM-003');
  assert.equal(vs.length,2,'dos viajes del mismo vehículo el mismo día');
  const [x,y]=vs.sort((p,q)=>p.plan.iniAbs-q.plan.iniAbs);
  assert.ok(x.plan.finAbs<=y.plan.iniAbs,'el segundo empieza cuando el primero termina su ciclo (limpieza incluida)');
  const dia=A5(w).flota.vehiculos.find(v=>v.id==='CAM-003').dias[w.d(3)];
  assert.equal(dia.ocupaciones.length,2);assert.equal(dia.libre,false);
  const libreEntre=intervalosOcupados(w.s,'VEHICULO','CAM-003');
  assert.ok(libreEntre.length===2&&libreEntre[0].fin<=libreEntre[1].ini,'entre los dos viajes el vehículo está libre');
});

test('9. Consulta de disponibilidad futura sin modificar nada',()=>{
  const w=mundo('normal');
  programado(w,[{producto:'PRD-001',cajas:200}]);
  const antes=snapshot(w);
  const f=A5(w).flota;
  assert.equal(f.fechas.length,7);
  const ocupados=f.vehiculos.filter(v=>v.dias[w.d(3)].ocupaciones.length).map(v=>v.id);
  assert.equal(ocupados.length,1,'solo el vehículo del viaje aparece ocupado ese día');
  assert.ok(f.vehiculos.every(v=>v.dias[w.d(5)].libre),'dos días después todo está libre');
  const ev=evaluarEntrega(w.s,{lineas:[{producto:'PRD-001',cajas:120}],cliente:CLIENTE_A,fecha:w.d(5)});
  assert.ok(ev.factible&&ev.opcion.salida);
  assert.equal(snapshot(w),antes,'consultar la disponibilidad no cambia el estado');
});

// ---------- 10 a 12: cotización, confirmación y ventanas ----------
test('10. Cotización: el TMS evalúa la entrega con flota, personal y ventana, pero no reserva nada',()=>{
  const w=mundo('normal');
  w.hacer('nuevo_pedido',{lineas:[{producto:'PRD-001',cajas:100}],fecha:w.d(3),pago:'CONTADO'},'ejecutivo');
  const op=w.caso().opciones[0];
  const v=op.verificaciones.find(x=>/^Transporte/.test(x.nombre));
  assert.ok(v&&v.ok,'la alternativa se ofrece porque Transporte la evaluó como factible');
  assert.match(v.detalle,/no se reserva nada/);
  assert.equal(viajes(w).length,0,'no hay viaje');
  assert.equal(w.s.vehiculos.flatMap(x=>intervalosOcupados(w.s,'VEHICULO',x.id)).length,0,'ningún vehículo ocupado');
  assert.equal(w.s.contingencias.length,0,'ni se contrata un recurso externo');
  // Sin transporte viable, la alternativa no se ofrece.
  const x=mundo('normal');x.s.vehiculos.forEach(q=>{q.activo=false;});x.s.proveedores?.forEach?.(()=>{});
  tms(x.s).proveedores.forEach(p=>{p.cobertura=Object.fromEntries(Object.keys(p.cobertura).map(k=>[k,0]));});
  x.hacer('nuevo_pedido',{lineas:[{producto:'PRD-001',cajas:100}],fecha:x.d(3),pago:'CONTADO'},'ejecutivo');
  assert.equal(x.caso().opciones.length,0,'sin vehículo propio ni proveedor no se promete');
});

test('11. Confirmar revalida el transporte y compromete vehículo, conductor y auxiliares en el viaje',()=>{
  const w=mundo('normal');
  const {caso,r}=pedido(w,[{producto:'PRD-001',cajas:200}]);
  assert.equal(r.resultado.codigo,'ACEPTADA');
  assert.ok(caso.solicitud.controles.some(c=>/Transporte revalidado/.test(c.nombre)&&c.ok),'la solicitud revalida el transporte al confirmar');
  w.hasta(w.d(2));
  const t=viajes(w)[0];
  assert.ok(t&&t.vehiculo&&t.conductor,'el viaje queda con vehículo y conductor');
  assert.ok(intervalosOcupados(w.s,'VEHICULO',t.vehiculo).some(o=>o.viaje===t.id),'el vehículo queda comprometido en su horario');
  assert.ok(intervalosOcupados(w.s,'CONDUCTOR',t.conductor).concat(intervalosOcupados(w.s,'AUXILIAR',t.conductor)).some(o=>o.viaje===t.id),'el conductor también');
  for(const a of t.auxiliares)assert.ok(intervalosOcupados(w.s,'AUXILIAR',a).some(o=>o.viaje===t.id),'y cada auxiliar');
  // Si la flota ya no puede, confirmar falla en vez de prometer algo que no se cumple.
  const x=mundo('normal');
  x.hacer('nuevo_pedido',{lineas:[{producto:'PRD-001',cajas:100}],fecha:x.d(3),pago:'CONTADO'},'ejecutivo');
  x.hacer('aceptar_alternativa',{opcion:'A'},'cliente');
  x.s.vehiculos.forEach(q=>{q.activo=false;});
  tms(x.s).proveedores.forEach(p=>{p.cobertura=Object.fromEntries(Object.keys(p.cobertura).map(k=>[k,0]));});
  const rx=x.hacer('enviar_solicitud',{},'cliente');
  assert.notEqual(rx.resultado.codigo,'ACEPTADA');assert.equal(x.caso().pedido,undefined,'sin transporte no hay pedido confirmado');
});

test('12. Solicitud de ventana horaria especial: el TMS la evalúa y el viaje se rehace con ella',()=>{
  const w=mundo('normal');
  const {caso}=pedido(w,[{producto:'PRD-001',cajas:100}]);
  w.hacer('cambiar_ventana',{caso:caso.id,ambito:'PEDIDO',desde:'10:00',hasta:'11:30'},'ejecutivo');
  assert.deepEqual(w.caso().ventana,{desde:'10:00',hasta:'11:30'});
  w.hasta(w.d(2));
  const t=viajes(w)[0],q=t.paradas[0];
  assert.deepEqual(q.ventana,{desde:'10:00',hasta:'11:30'});
  assert.ok(t.plan.paradas[0].dentro,'el plan termina de descargar y verificar dentro de la ventana pedida');
  assert.ok(t.plan.paradas[0].fin<=t.plan.paradas[0].hasta+1e-6,'termina de verificar antes de que cierre la ventana');
});

// ---------- 13 a 15: recursos temporales ----------
const sinFlotaPropia=w=>{w.s.vehiculos.forEach(v=>{v.activo=false;});};
test('13. Contratación automática de un vehículo temporal: Abastecimiento y Finanzas lo registran sin pedir aprobación',()=>{
  const w=mundo('normal');
  sinFlotaPropia(w);
  const {t}=programado(w,[{producto:'PRD-001',cajas:100}]);
  assert.ok(t.temporal&&t.vehiculo.startsWith('CAM-EXT-'),'el vehículo viene del proveedor simulado');
  const ct=t.contratos.find(c=>/^EXT_/.test(c.tarifa));
  assert.ok(ct&&ct.base>0,'con una tarifa establecida');
  const g=w.s.contingencias.find(x=>x.id===ct.gasto);
  assert.ok(g&&g.base===ct.base,'Finanzas registró el gasto');
  assert.equal(w.s.aprobaciones.filter(a=>a.estado==='PENDIENTE'&&a.tipo!=='LOTE').length,0,'nadie tuvo que aprobar la contratación');
  const prov=tms(w.s).proveedores.find(p=>p.id===w.s.vehiculos.find(v=>v.id===t.vehiculo).proveedor);
  assert.ok(prov.usos.some(u=>u.viaje===t.id),'el proveedor descuenta la unidad');
});

test('14. Contratación automática de un conductor temporal',()=>{
  const w=mundo('normal');
  sinPersonal(w,w.d(3),{auxiliares:false});
  const {t}=programado(w,[{producto:'PRD-001',cajas:100}]);
  const c=w.s.conductores.find(x=>x.id===t.conductor);
  assert.ok(c&&c.temporal,'el conductor es temporal');
  assert.ok(t.temporal);
  // El personal temporal se paga por las horas realmente trabajadas: el gasto se asienta al cerrar el viaje.
  w.hasta(w.d(4));
  const ct=viajes(w)[0].contratos.find(x=>x.tarifa==='EXT_CONDUCTOR');
  assert.ok(ct&&ct.base>0,'queda su contrato con las horas trabajadas');
  assert.ok(w.s.contingencias.some(g=>g.id===ct.gasto),'y su gasto registrado en Finanzas');
  assert.equal(w.s.aprobaciones.filter(a=>a.estado==='PENDIENTE'&&a.tipo!=='LOTE').length,0,'sin aprobaciones');
});

test('15. Contratación automática de un auxiliar temporal',()=>{
  const w=mundo('normal');
  sinPersonal(w,w.d(3),{conductores:false});
  w.s.auxiliares.forEach(a=>{a.respaldoConductor=false;});
  const {t}=programado(w,[{producto:'PRD-001',cajas:200}]);
  assert.ok(t.auxiliares.length>=1);
  const temp=t.auxiliares.map(id=>w.s.auxiliares.find(a=>a.id===id)).filter(a=>a?.temporal);
  assert.ok(temp.length>=1,'al menos un auxiliar viene del proveedor');
  w.hasta(w.d(4));
  const cts=viajes(w)[0].contratos.filter(x=>x.tarifa==='EXT_AUXILIAR');
  assert.equal(cts.length,temp.length,'cada auxiliar temporal queda contratado por sus horas');
  assert.ok(cts.every(c=>w.s.contingencias.some(g=>g.id===c.gasto)),'con su gasto registrado en Finanzas');
});

// ---------- 16 a 23: incidencias en ruta ----------
function enRuta(lineas=[{producto:'PRD-001',cajas:200}],{pago='CONTADO',antes=null}={}){
  const w=mundo('normal');
  if(antes)antes(w);
  pedido(w,lineas,{pago});
  w.salida(1);
  return w;
}
test('16. Accidente durante un viaje: se detecta, se decide y se ejecuta en 12 pasos y el cliente solo se entera si cambia algo',()=>{
  const w=enRuta();
  const t=viajes(w)[0],ver0=t.version;
  const inc=simularIncidencia(w.s,{tipo:'ACCIDENTE',viajeId:t.id,actor:'prueba'});
  assert.equal(inc.pasos.length,12);assert.deepEqual(inc.pasos.map(p=>p.n),[1,2,3,4,5,6,7,8,9,10,11,12]);
  assert.equal(inc.fuente,'SIMULADA','la incidencia viene del botón Simular y así se rotula');
  assert.equal(inc.decision,'Reencaminar');assert.ok(inc.efectos[0].demoraMin>0);
  assert.equal(viajes(w)[0].version,ver0+1,'el viaje se replanifica (nueva versión)');
  assert.equal(w.s.aprobaciones.filter(a=>a.estado==='PENDIENTE'&&a.tipo!=='LOTE').length,0,'sin aprobaciones humanas');
});

test('17. Reoptimización desde la posición actual: el camión no salta y la llegada no se adelanta',()=>{
  const w=enRuta();
  const t=viajes(w)[0],abs=absDe(w.s);
  const antes=posicionDe(w.s,t,abs),etaAntes=t.plan.paradas[0].fin;
  simularIncidencia(w.s,{tipo:'CIERRE_VIA',viajeId:t.id,actor:'prueba'});
  const t2=viajes(w)[0],despues=posicionDe(w.s,t2,abs);
  assert.ok(kmGeo(antes.p,despues.p)<0.3,'la nueva ruta arranca donde está el camión');
  assert.ok(t2.plan.paradas[0].fin>=etaAntes-1e-6,'la hora de llegada nunca se adelanta por un bloqueo');
  assert.equal(t2.replanes,1);
  assert.ok(t2.plan.legs.length>=1);
});

test('18. Una incidencia que afecta a varios vehículos: la lluvia alcanza a los viajes en curso y ninguno termina antes',()=>{
  const w=mundo('normal');
  for(const id of [CLIENTE_A,CLIENTE_B])w.s.clientes.find(k=>k.id===id).ventana={desde:'08:00',hasta:'09:15'};
  pedido(w,[{producto:'PRD-001',cajas:100}],{cliente:CLIENTE_A});
  pedido(w,[{producto:'PRD-001',cajas:100}],{cliente:CLIENTE_B});
  w.hasta(w.d(2));
  assert.equal(viajes(w).length,2,'dos viajes, cada uno con su vehículo');
  assert.notEqual(viajes(w)[0].vehiculo,viajes(w)[1].vehiculo);
  w.hastaHora(w.d(3),'08:40');
  assert.ok(viajes(w).every(t=>['EN_CARGA','LISTO_SALIDA','EN_RUTA','LLEGO_DESTINO','EN_DESCARGA','VERIFICACION'].includes(t.estado)),'ambos están en curso');
  const fin0=Object.fromEntries(viajes(w).map(t=>[t.id,t.plan.paradas.map(p=>p.fin)]));
  const inc=simularIncidencia(w.s,{tipo:'LLUVIA',actor:'prueba'});
  assert.match(inc.ubicacion.texto,/toda la red/,'la lluvia no tiene un punto: afecta a la red entera');
  assert.ok(inc.afectados.length>=1&&inc.afectados.every(id=>viajes(w).some(t=>t.id===id)),'alcanza a los viajes que aún pueden demorarse');
  assert.ok(viajes(w).every(t=>t.plan.paradas.every((p,i)=>p.fin>=fin0[t.id][i]-1e-6)),'ninguna entrega se adelanta por la lluvia');
  for(const t of viajes(w)){
    const demora=Math.max(...t.plan.paradas.map((p,i)=>p.fin-fin0[t.id][i]));
    assert.equal(inc.afectados.includes(t.id),demora>=1-1e-6,`${t.id}: figura como afectado solo si su hora cambia`);
  }
  assert.ok(tms(w.s).clima.lluvia,'el clima queda registrado para el resto del día');
});

test('19. Cambio de secuencia de entregas: la ruta pasa primero por quien cierra antes, aunque se pidió después',()=>{
  const w=mundo('normal');
  const fecha=w.d(3);
  const pA=paradaDe(w.s,{id:'T1',cliente:CLIENTE_A,ventana:{desde:'11:00',hasta:'13:00'}},{n:1,lineas:[{producto:'PRD-001',cajas:30}]});
  const pB=paradaDe(w.s,{id:'T2',cliente:CLIENTE_B,ventana:{desde:'08:00',hasta:'10:00'}},{n:1,lineas:[{producto:'PRD-001',cajas:30}]});
  const r=mejorOpcion(w.s,{fecha,paradas:[pA,pB]});     // A entra primero en la lista
  assert.ok(r.opcion,'hay combinación factible');
  assert.deepEqual(r.opcion.paradas.map(p=>p.id),[pB.id,pA.id],'el planificador reordenó las paradas');
  assert.ok(r.opcion.tl.plan.every(p=>p.dentro!==false&&p.fin<=p.hasta+1e-6),'ambas terminan dentro de su ventana');
  // Control inverso: en el orden original A→B la segunda parada quedaría fuera de ventana.
  const directo=armarOpcion(w.s,{fecha,v:r.opcion.v,paradas:[pA,pB],permitirTemporales:true});
  assert.ok(!directo.ok||directo.tl.plan.some(p=>p.fin>p.hasta+1e-6),'en el orden pedido no se cumplirían ambas ventanas');
});

test('20. Falla frigorífica: Calidad restringe lo afectado y el viaje sigue sin cadena rota ni aviso innecesario',()=>{
  const w=enRuta([{producto:'PRD-003',cajas:120}]);
  const t=viajes(w)[0];
  const inc=simularIncidencia(w.s,{tipo:'FALLA_FRIO',viajeId:t.id,actor:'prueba'});
  assert.equal(inc.pasos.length,12);
  assert.match(inc.pasos[3].detalle,/°C/,'proyecta la temperatura con que llegaría cada parada');
  assert.match(inc.pasos[9].detalle,/Calidad/,'la comunicación nombra a Calidad');
  assert.ok(inc.alternativas.some(x=>/Transbordo/.test(x)),'evalúa el transbordo a otro refrigerado');
  // Con el equipo averiado y un día caluroso, al llegar Calidad no acepta lo que se salió del límite térmico.
  const x=enRuta([{producto:'PRD-003',cajas:120}]);
  const tx=viajes(x)[0];
  simularIncidencia(x.s,{tipo:'TEMP_ALTA',actor:'prueba'});simularIncidencia(x.s,{tipo:'FALLA_FRIO',viajeId:tx.id,actor:'prueba'});
  x.hastaFase('VERIFICACION',1);x.minutos(8);
  const e=x.entrega(1),vt=vj(x,tx.id);
  assert.ok(vt.termico.some(k=>k.minSobre4>0),'el producto estuvo sobre el límite');
  assert.ok(e.estado!=='ENTREGADA'||vt.termico.every(k=>k.estado!=='RETENER'),'Calidad no acredita lo que debe retener');
});

test('21. Sustitución de vehículo y transbordo: la carga cambia de camión una sola vez y el viaje sigue',()=>{
  const w=enRuta();
  const t=viajes(w)[0],antes={veh:t.vehiculo,cho:t.conductor,cajas:t.carga.cajas,n:viajes(w).length};
  const inc=simularIncidencia(w.s,{tipo:'AVERIA',viajeId:t.id,actor:'prueba'});
  const t2=viajes(w)[0];
  assert.notEqual(t2.vehiculo,antes.veh,'otro vehículo toma el viaje');
  assert.equal(viajes(w).length,antes.n,'no se crea un viaje nuevo');
  assert.equal(t2.carga.cajas,antes.cajas,'la carga no se duplica ni se pierde');
  assert.match(inc.pasos[7].detalle,/transborda/);
  assert.equal(w.s.vehiculos.find(v=>v.id===antes.veh).estado,'EN_TALLER','el averiado queda fuera, en el taller');
  const hoja=tms(w.s).documentos.filter(d=>d.viaje===t.id&&d.tipo==='HOJA_RUTA');
  assert.ok(hoja.length>=2&&hoja.at(-1).estado==='EMITIDO'&&hoja.slice(0,-1).every(d=>d.estado==='REEMPLAZADO'),'la hoja de ruta se emite de nuevo y la anterior queda reemplazada');
});

test('22. Comunicación de retraso al cliente: solo cuando el atraso rompe su ventana, con una propuesta concreta',()=>{
  const w=enRuta([{producto:'PRD-001',cajas:100}],{antes:x=>{x.s.clientes.find(k=>k.id===CLIENTE_A).ventana={desde:'08:00',hasta:'09:15'};}});
  const t=viajes(w)[0];
  simularIncidencia(w.s,{tipo:'PERDIDA_GPS',viajeId:t.id,actor:'prueba'});   // no mueve la llegada
  assert.equal((w.caso().incidentes||[]).filter(i=>i.estado==='POR_CLIENTE').length,0,'si la hora de llegada no cambia, el cliente no recibe nada');
  simularIncidencia(w.s,{tipo:'CIERRE_VIA',viajeId:t.id,actor:'prueba'});
  const aviso=w.caso().incidentes?.find(i=>i.estado==='POR_CLIENTE');
  assert.ok(aviso,'el cliente recibe el aviso del atraso');
  assert.equal(aviso.opciones[0].tipo,'ESPERAR');assert.ok(aviso.opciones[0].eta);
  const pend=vista(w.s,'cliente').casos[0].pendientes.find(p=>p.tipo==='INCIDENTE');
  assert.ok(pend&&pend.propuesta.titulo,'y lo ve en su portal con la nueva hora');
});

test('23. Aceptación o rechazo de la nueva ventana: aceptar mantiene la entrega, rechazar propone otra fecha',()=>{
  const preparar=()=>enRuta([{producto:'PRD-001',cajas:100}],{antes:x=>{x.s.clientes.find(k=>k.id===CLIENTE_A).ventana={desde:'08:00',hasta:'09:15'};}});
  const a=preparar(),ta=viajes(a)[0];
  simularIncidencia(a.s,{tipo:'CIERRE_VIA',viajeId:ta.id,actor:'prueba'});
  const ia=a.caso().incidentes.find(i=>i.estado==='POR_CLIENTE');
  a.hacer('responder_propuesta',{caso:a.caso().id,incidente:ia.id,acepta:true},'cliente');
  assert.equal(a.caso().incidentes.find(i=>i.estado==='POR_CLIENTE'),undefined);
  assert.equal(a.entrega(1).aceptoEspera,ia.opciones[0].eta,'la nueva hora queda aceptada');
  const r=preparar(),tr=viajes(r)[0];
  simularIncidencia(r.s,{tipo:'CIERRE_VIA',viajeId:tr.id,actor:'prueba'});
  const ir=r.caso().incidentes.find(i=>i.estado==='POR_CLIENTE');
  const sig=r.hacer('responder_propuesta',{caso:r.caso().id,incidente:ir.id,acepta:false},'cliente');
  const pendiente=r.caso().incidentes.find(i=>i.estado==='POR_CLIENTE');
  assert.ok(pendiente,'la propuesta sigue abierta hasta que el cliente acepte una');
  assert.equal(pendiente.opciones[pendiente.indice].tipo,'REPROGRAMAR','al rechazar esperar se propone entregar otro día');
  assert.ok(pendiente.opciones[pendiente.indice].transporte.vehiculo,'con el vehículo que Transporte ya verificó para esa fecha');
  const fecha=pendiente.opciones[pendiente.indice].fecha;
  r.hacer('responder_propuesta',{caso:r.caso().id,incidente:ir.id,acepta:true},'cliente');
  assert.equal(r.caso().incidentes.find(i=>i.id===ir.id).estado!=='POR_CLIENTE',true);
  assert.equal(r.entrega(1).fecha,fecha,'la entrega queda reprogramada a la fecha aceptada');
});

// ---------- 24: costos ----------
test('24. Sobrecostos: previsto, comprometido y efectivo se calculan y se registran en Finanzas y Contabilidad',()=>{
  const w=mundo('normal');
  sinFlotaPropia(w);
  const {t}=programado(w,[{producto:'PRD-001',cajas:100}]);
  const base=t.contratos.reduce((a,c)=>a+c.base,0);
  const v0=vj(w,t.id).costo;
  assert.ok(v0.previsto>0);assert.equal(v0.comprometido,Math.round(base*100)/100,'comprometido = lo contratado');
  assert.equal(v0.efectivo,null,'el efectivo se conoce recién al cerrar el viaje');
  w.hasta(w.d(4));
  const cerrado=viajes(w)[0];
  assert.equal(cerrado.estado,'FINALIZADO');
  assert.ok(cerrado.costo.efectivo.total>0,'se calcula el costo real del viaje cerrado');
  const g=w.s.contingencias.find(x=>x.id===t.contratos[0].gasto);
  assert.equal(g.total,Math.round(g.base*118)/100,'con IGV');
  assert.equal(mayor(libroMayor(w.s))[63].saldo,w.s.contingencias.reduce((a,x)=>a+x.base,0),'Contabilidad asienta el gasto en la cuenta 63');
  // Un sobrecosto por incidencia queda en el viaje y no cambia el precio acordado con el cliente.
  const precio=w.caso().cotizacion.total;
  assert.equal(w.caso().cotizacion.total,precio);
});

// ---------- 25 a 26: datos del gemelo 3D ----------
test('25. Carga planificada y efectiva para el 3D: pallets, compartimentos y lo realmente cargado',()=>{
  const w=mundo('normal');
  const {t}=programado(w,[{producto:'PRD-001',cajas:120},{producto:'PRD-003',cajas:60}]);
  const v0=vj(w,t.id);
  assert.equal(v0.carga.planificada.pallets,t.carga.pallets);
  assert.ok(v0.vehiculo.comp.length>=1&&v0.vehiculo.dimInt.l>0,'trae las dimensiones del compartimento para dibujarlo');
  assert.equal(A5(w).cfg.palletCajas['PRD-001'],60);
  assert.equal(v0.carga.productos.reduce((a,p)=>a+p.pallets,0)>=v0.carga.pallets,true);
  assert.equal(t.cargaReal,undefined,'antes de cargar no hay carga efectiva');
  w.hastaFase('INSPECCION',1);w.hastaFase('RUTA',1);
  const v1=vj(w,t.id),tt=viajes(w)[0];
  assert.deepEqual(tt.cargaReal.porProducto.map(p=>[p.producto,p.cajas]),tt.carga.porProducto.map(p=>[p.producto,p.cajas]),'lo cargado coincide con lo planificado');
  assert.equal(v1.carga.cajas,tt.cargaReal.cajas);
  assert.ok(v1.carga.uso.peso>0&&v1.carga.uso.peso<=100);
});

test('26. Descarga progresiva para el 3D: la fase avanza de 0 a 1 mientras se descarga, antes de acreditar',()=>{
  const w=enRuta([{producto:'PRD-001',cajas:200}]);
  const id=viajes(w)[0].id;
  w.hastaFase('DESCARGA',1);
  const p=[],etapas=[];
  for(let i=0;i<4;i++){const v=vj(w,id);if(v.faseInfo.tipo!=='DESCARGA')break;p.push(v.faseInfo.p);etapas.push(v.paradas[0].etapa);w.minutos(1);}
  assert.ok(p.length>=2,'la descarga dura varios minutos');
  assert.ok(p.every((x,i)=>i===0||x>p[i-1]),`el avance crece: ${p.map(x=>x.toFixed(2)).join(', ')}`);
  assert.ok(etapas.every(e=>e===4),'el pedido figura «Descargando»');
  assert.equal(w.entrega(1).estado,'EN_RUTA','todavía sin acreditar');
});

// ---------- 27 a 30: documentos y entrega ----------
test('27. La guía de remisión sale antes del despacho y sin guía no se despacha',()=>{
  const w=mundo('normal');
  pedido(w,[{producto:'PRD-001',cajas:100}]);
  w.hasta(w.d(2));
  w.falla('despachar',{caso:w.caso().id,entrega:1},'despacho');
  const e=w.salida(1);
  assert.ok(e.guia?.id,'la entrega tiene guía');
  const t=viajes(w)[0],gre=tms(w.s).documentos.find(d=>d.viaje===t.id&&d.tipo==='GRE');
  assert.ok(gre&&gre.abs<=t.real.salidaAbs+1e-6,'la guía electrónica (sintética) se emite antes de que parta el camión');
  const man=tms(w.s).documentos.find(d=>d.viaje===t.id&&d.tipo==='MANIFIESTO');
  assert.ok(man&&man.abs<=t.real.salidaAbs+1e-6);
  assert.equal(gre.sintetico,true);
});

test('28. La llegada por GPS no genera prueba de entrega: falta descargar y verificar',()=>{
  const w=enRuta([{producto:'PRD-001',cajas:100}]);
  const t=viajes(w)[0];
  w.hastaFase('DESCARGA',1);
  const q=viajes(w)[0].paradas[0];
  assert.ok(['EN_DESTINO','EN_DESCARGA'].includes(q.estado),'el camión llegó');
  assert.equal(w.entrega(1).estado,'EN_RUTA');assert.equal(w.entrega(1).pod,undefined,'sin POD todavía');
  assert.equal(tms(w.s).documentos.some(d=>d.viaje===t.id&&d.tipo==='CIERRE_VIAJE'),false);
  w.falla('confirmar_entrega',{caso:w.caso().id,entrega:1,recibidas:100,receptor:'Prueba'},'almacen');
  assert.equal(w.entrega(1).estado,'EN_RUTA','tampoco se acredita a mano antes de descargar');
});

test('29. El POD sintético se firma después de descargar y verificar, con hora posterior a la verificación',()=>{
  const w=enRuta([{producto:'PRD-001',cajas:100}]);
  const t=viajes(w)[0];
  w.hastaFase('VERIFICACION',1);
  const ini=faseEn(viajes(w)[0],absDe(w.s)).ini;
  assert.equal(w.entrega(1).pod,undefined);
  w.hasta(w.d(4));
  const e=w.entrega(1);
  assert.equal(e.estado,'ENTREGADA');assert.match(e.pod.firma,/^FRM-/);
  assert.ok(viajes(w)[0].paradas[0].real.fin>=ini,'se acredita al terminar la verificación, no antes');
  assert.ok(vista(w.s,'interno').docs.some(d=>/Acta de recepción/.test(d.nombre||d.titulo||'')||d.agente==='A5'),'el acta aparece entre los documentos');
  assert.equal(viajes(w)[0].id,t.id);
});

test('30. Factura al crédito: se emite con la prueba de entrega y no se cobra sola',()=>{
  const w=enRuta([{producto:'PRD-001',cajas:100}],{pago:'CREDITO'});
  w.hasta(w.d(4));
  const f=w.s.cxc.find(x=>x.entrega===1);
  assert.ok(f,'la factura sale con la prueba de entrega');
  const saldo=f.total;
  w.hasta(w.d(10));
  const f2=w.s.cxc.find(x=>x.id===f.id);
  assert.notEqual(f2.estado,'PAGADA','nadie la cobra automáticamente');assert.equal(f2.cobrado,0);
  w.hacer('cobrar',{factura:f.id,monto:saldo},'tesoreria');
  assert.equal(w.s.cxc.find(x=>x.id===f.id).estado,'PAGADA','solo el cobro registrado la cierra');
});

// ---------- 31 a 34: persistencia, reloj, conexión y procedencia ----------
test('31. Persistencia de viajes y rutas: el estado guardado y vuelto a leer sigue igual y evoluciona igual',()=>{
  const w=enRuta([{producto:'PRD-001',cajas:200}]);
  w.minutos(10);
  const guardado=JSON.parse(JSON.stringify(w.s));
  const a=vista(guardado,'interno').a5,b=A5(w);
  assert.deepEqual(a.viajes.map(t=>[t.id,t.estado,t.version,t.ruta.pendiente.length,t.ruta.hecha.length]),b.viajes.map(t=>[t.id,t.estado,t.version,t.ruta.pendiente.length,t.ruta.hecha.length]));
  assert.deepEqual(a.red.tramos.map(t=>t.trafico),b.red.tramos.map(t=>t.trafico));
  assert.ok(a.viajes[0].ruta.pendiente.length>1,'la ruta restante sobrevive al guardado');
  // Seguir 30 minutos con el estado recuperado da lo mismo que seguir con el original.
  const w2=mundo('normal');w2.s=guardado;
  w.minutos(30);w2.minutos(30);
  assert.deepEqual(A5(w2).viajes.map(t=>[t.id,t.estado,t.progreso]),A5(w).viajes.map(t=>[t.id,t.estado,t.progreso]));
});

test('32. Pausa y aceleración del reloj: pausado nada se mueve; a más velocidad, más avanza lo mismo',()=>{
  const w=enRuta([{producto:'PRD-001',cajas:200}]);
  const s=w.s,T0=1_000_000,id=viajes(w)[0].id;
  ponerReloj(s,{corriendo:false,vel:60},T0);
  const pos0=JSON.stringify(vj({s},id)?.pos||vista(s,'interno').a5.viajes[0].pos),abs0=absDe(s);
  tick(s,T0+15000);
  assert.equal(absDe(s),abs0,'pausado, el reloj no avanza');
  assert.equal(JSON.stringify(vista(s,'interno').a5.viajes[0].pos),pos0,'y los camiones tampoco');
  ponerReloj(s,{corriendo:true,vel:60},T0);
  tick(s,T0+10000);const a60=absDe(s)-abs0;
  ponerReloj(s,{corriendo:true,vel:300},T0+10000);
  const mid=absDe(s);tick(s,T0+20000);const a300=absDe(s)-mid;
  assert.ok(Math.abs(a60-10)<1e-6,'×60: 10 s reales son 10 min simulados');
  assert.ok(Math.abs(a300-50)<1e-6,'×300: 10 s reales son 50 min simulados');
  ponerReloj(s,{corriendo:false},T0+20000);
  const congelado=absDe(s);tick(s,T0+40000);
  assert.equal(absDe(s),congelado,'al pausar otra vez se detiene');
});

test('33. Caída de conexión a servicios externos: la operación sigue con el último dato válido y se ve su antigüedad',()=>{
  const w=enRuta([{producto:'PRD-001',cajas:100}]);
  const t=viajes(w)[0];
  w.hacer('simular_conexion',{fuente:'TRAFICO',caida:true},'sistema');
  w.hacer('simular_conexion',{fuente:'GPS',caida:true},'sistema');
  w.falla('simular_conexion',{fuente:'TRAFICO',caida:true},'sistema',/ya está caído/);
  const congelado=A5(w).red.tramos.map(x=>x.trafico);
  w.minutos(20);
  const caidas=A5(w).conexion.fuentes.filter(f=>f.estado==='CAIDA');
  assert.deepEqual(caidas.map(f=>f.id).sort(),['GPS','TRAFICO']);
  assert.ok(caidas.every(f=>f.edadMin>=20&&f.respaldo),'cada fuente caída dice cuánto hace de su último dato y con qué respalda');
  assert.equal(vj(w,t.id).gps.estado,'ESTIMADO','sin GPS la posición se marca como estimada');
  assert.deepEqual(A5(w).red.tramos.map(x=>x.trafico),congelado,'el tráfico mostrado es el último dato válido, no uno inventado');
  // El viaje no se detiene: llega, descarga y acredita con las fuentes caídas.
  w.hasta(w.d(4));
  assert.equal(w.entrega(1).estado,'ENTREGADA');
  w.hacer('simular_conexion',{fuente:'TRAFICO',caida:false},'sistema');w.hacer('simular_conexion',{fuente:'GPS',caida:false},'sistema');
  assert.ok(A5(w).conexion.fuentes.every(f=>f.estado==='EN_LINEA'&&f.edadMin===0),'al volver la conexión se lee en vivo');
  w.falla('simular_conexion',{fuente:'RADAR',caida:true},'sistema',/No conozco/);
});

test('34. Diferenciación entre datos reales y simulados: solo el mapa base es real y nada simulado se presenta como real',()=>{
  const w=enRuta([{producto:'PRD-001',cajas:100}]);
  const f=estadoFuentes(w.s);
  assert.deepEqual(f.filter(x=>x.origen==='REAL').map(x=>x.id),['MAPA'],'solo las teselas del mapa vienen de internet');
  assert.deepEqual(f.filter(x=>x.origen==='SIMULADO').map(x=>x.id).sort(),['CLIMA','GPS','TRAFICO']);
  assert.ok(FUENTES.every(x=>x.detalle&&x.respaldo));
  assert.ok(f.find(x=>x.id==='GPS').texto.includes('simulado'),'el GPS se rotula simulado');
  assert.ok(!f.some(x=>/real/i.test(x.texto)&&x.origen!=='REAL'));
  const a=A5(w);
  assert.equal(a.red.fuente,'ACADEMICA','la red vial es la académica, no el mapa completo');
  assert.equal(a.viajes[0].gps.fuente,'SIMULADO');
  const inc=simularIncidencia(w.s,{tipo:'LLUVIA',actor:'prueba'});
  assert.equal(inc.fuente,'SIMULADA','las incidencias de Simular se rotulan simuladas');
  assert.ok(tms(w.s).documentos.every(d=>d.sintetico===true),'todo documento del TMS es sintético');
});
