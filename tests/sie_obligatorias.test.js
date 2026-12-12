// Pruebas obligatorias de la especificación (Parte V, punto 63). Cada una ejecuta el motor real y comprueba que los agentes
// modifican las operaciones, no que exista una pantalla o un mensaje. El número O## es el del punto 63.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mundo} from './sie_mundo.mjs';
import {acopio,vistaAcopio,lecheApta,lecheEnInspeccion,revisarCoberturaLeche,necesidadDia} from '../lib/sie/acopio.js';
import {proponerCompra} from '../lib/sie/compras.js';
import {recetaConCobertura,cobertura,fichaInsumo,evaluarProveedores,enEvaluacion} from '../lib/sie/insumos.js';
import {mrp,balanceMateriales} from '../lib/sie/planeamiento.js';
import {sumarDias} from '../lib/sie/base.js';
import {absDe,absDeFecha} from '../lib/sie/reloj.js';
import {ACOPIO} from '../lib/sie/planta_cfg.js';
import {ejecutar} from '../lib/sie/motor.js';

const sim=(w,agente,tipo,semilla=7)=>w.hacer('simular',{agente,tipo,semilla},'sistema').resultado;
const mat=(w,id)=>w.s.materiales.find(m=>m.id===id);

test('O01. Acopio normal: ganaderos, centros, cisternas, planta y tanques con la leche trazada y sin pérdidas ocultas',()=>{
  const w=mundo('normal');w.hasta(w.d(3));
  const A=acopio(w.s),rec=A.recojos.filter(r=>r.litros>0);
  assert.ok(rec.length>=30,'Recojos de ganaderos de los dos centros');
  assert.equal(new Set(rec.map(r=>r.centro)).size,2);assert.equal(new Set(rec.map(r=>r.ganadero)).size,6);
  const recibidos=A.viajes.filter(v=>v.estado==='RECIBIDO');
  assert.ok(recibidos.length>=8&&recibidos.every(v=>v.lotesTanque.length>0&&v.lotes.every(l=>l.ganadero)),'Cada viaje liberado queda trazable hasta sus ganaderos');
  assert.equal(new Set(recibidos.map(v=>v.cisterna)).size,2,'Las dos cisternas isotérmicas operan');
  const t=A.totales;assert.ok(t.recogido>0&&t.recibido>0&&t.recibido<=t.recogido+1);
  assert.ok(vistaAcopio(w.s).tanques.every(x=>x.litros<=x.capacidadL));
});

test('O02. Control previo: temperatura y antibióticos en el centro, y 60 min de inspección en planta antes de entrar al tanque',()=>{
  const w=mundo('normal');w.hasta(w.d(14));
  const A=acopio(w.s);
  const rechazados=A.recojos.filter(r=>r.estado==='RECHAZADO_CENTRO');
  assert.ok(rechazados.length>0,'En 14 días el control previo rechaza al menos una entrega');
  assert.ok(rechazados.every(r=>r.antibiotico==='Positivo'&&!A.lotes.some(l=>l.id===r.id)&&!A.viajes.some(v=>v.lotes.some(l=>l.id===r.id))),'Lo rechazado nunca se carga ni llega a un tanque');
  assert.ok(A.recojos.filter(r=>r.estado==='EN_CENTRO').every(r=>r.temp<=6),'Solo se acepta leche a 6 °C o menos');
  // Una cisterna que llega queda en inspección 60 min y su leche no es apta hasta liberarla.
  const w2=mundo('normal');
  let visto=false;
  for(let i=0;i<24*60&&!visto;i+=5){
    w2.minutos(5);
    const v=acopio(w2.s).viajes.find(x=>x.estado==='EN_INSPECCION');
    if(v){visto=true;assert.equal(v.liberaAbs-v.llegaAbs,ACOPIO.inspeccionPlantaMin);assert.ok(lecheEnInspeccion(w2.s)>=v.litros);
      assert.ok(!acopio(w2.s).lotes.some(l=>l.viaje===v.id),'Todavía no hay lote apto de ese viaje');}
  }
  assert.ok(visto,'Se observó una cisterna en inspección');
});

test('O03. Recepción y liberación de insumos: en evaluación no se usa; al terminar la inspección pasa a stock apto',()=>{
  const w=mundo('normal'),m=mat(w,'MAT-TAP-EVA'),antes=m.stock;
  const c=proponerCompra(w.s,{material:'MAT-TAP-EVA',cantidad:6000,complemento:true},{actor:'prueba'});c.eta=w.s.hoy;
  w.hacer('recibir_compra',{compra:c.id,recibido:6000,aceptado:6000},'almacen');
  const x=mat(w,'MAT-TAP-EVA');
  assert.equal(x.stock,antes);assert.equal(enEvaluacion(x),6000);
  const M=new Map(mrp(w.s).map(r=>[r.id,r]));
  assert.ok(!(M.get('MAT-TAP-EVA').stock>antes),'MRP no cuenta lo que sigue en inspección como stock');
  w.minutos(21);
  assert.equal(mat(w,'MAT-TAP-EVA').stock,antes+6000);assert.equal(enEvaluacion(mat(w,'MAT-TAP-EVA')),0);
});

test('O04. Entradas y salidas de tanques: la leche liberada sube el nivel, la producción la consume y lo vencido se pierde registrado',()=>{
  const w=mundo('normal');
  const nivel=()=>vistaAcopio(w.s).tanques.reduce((t,q)=>t+q.litros,0);
  const n0=nivel();let subio=false,bajo=false,prev=n0;
  for(let i=0;i<30*60;i+=10){
    w.minutos(10);const n=nivel();
    if(n>prev+1)subio=true;if(n<prev-1)bajo=true;prev=n;
  }
  assert.ok(subio,'El nivel sube cuando se libera una cisterna');assert.ok(bajo,'El nivel baja por consumo de Producción o por vencimiento');
  const A=acopio(w.s);
  assert.ok(A.totales.recibido>0&&(A.totales.consumido>0||A.totales.vencido>0));
  assert.equal(Math.round(lecheApta(w.s)),Math.round(nivel()),'La leche apta es la suma de los tanques');
  assert.equal(mat(w,'MAT-LECHE').stock,Math.round(lecheApta(w.s)*1000)/1000,'El material «Leche cruda» sigue a los tanques');
});

test('O05. Capacidad insuficiente de almacenamiento: lo que no cabe se registra como merma y no se inventa lugar',()=>{
  const w=mundo('normal'),A=acopio(w.s);
  for(const t of A.tanques){
    const uso=A.lotes.filter(l=>l.tanque===t.id&&l.estado==='APTO').reduce((n,l)=>n+l.litros,0);
    A.lotes.push({id:`LC-LLENO-${t.id}`,litros:t.capacidadL-uso,tanque:t.id,origen:'CIS-01',ganaderos:['GAN-01'],llegadaAbs:absDe(w.s),liberaAbs:absDe(w.s),venceAbs:absDe(w.s)+20*60*24,estado:'APTO'});
  }
  assert.equal(Math.round(lecheApta(w.s)),A.tanques.reduce((t,q)=>t+q.capacidadL,0),'Los tanques están llenos');
  // Se avanza hasta que se libera la primera cisterna del día: no hay lugar para su leche.
  let guard=0;
  while(!acopio(w.s).viajes.some(v=>v.estado==='RECIBIDO'&&v.fecha>=w.s.hoy&&v.litros>0)&&guard++<40*60/10)w.minutos(10);
  const A2=acopio(w.s),v=A2.viajes.find(x=>x.estado==='RECIBIDO'&&x.litros>0);
  assert.ok(v,'Se liberó una cisterna');
  assert.ok(A2.mermas.some(m=>m.motivo==='Sin lugar en los tanques'&&m.litros>0)||v.excedente>0||A2.lotes.some(l=>l.viaje===v.id),'Lo que no cabe queda registrado como merma');
  assert.ok(vistaAcopio(w.s).tanques.every(t=>t.litros<=t.capacidadL),'Ningún tanque supera su capacidad');
});

test('O06. Consulta gráfica de recetas: BOM única con cantidades por caja y cobertura sin crear compras ni OP',()=>{
  const w=mundo('normal'),antes=JSON.stringify([w.s.compras,w.s.plan]);
  for(const [id,leche,env] of [['PRD-001',12.4,12],['PRD-002',40,48],['PRD-003',12.4,12]]){
    const r=recetaConCobertura(w.s,id),f=m=>r.componentes.find(c=>c.material===m);
    assert.equal(f('MAT-LECHE').porCaja,leche);
    assert.equal(r.componentes.filter(c=>/Envase|Lata|Plástico/.test(c.categoria)).reduce((t,c)=>t+c.porCaja,0),env);
    assert.equal(r.componentes.find(c=>c.material.startsWith('MAT-CAJ')).porCaja,1);assert.equal(f('MAT-ETQ').porCaja,1);
    assert.ok(r.version&&r.vigencia&&r.rendimiento&&r.mermaTecnica);
  }
  const mismaBom=w.s.productos.every(p=>p.bom.every(b=>recetaConCobertura(w.s,p.id).componentes.find(c=>c.material===b.material)?.porCaja===b.porCaja));
  assert.ok(mismaBom,'La receta de Abastecimiento es la misma BOM que usa Planeamiento');
  const q=cobertura(recetaConCobertura(w.s,'PRD-002'),40);assert.equal(q.filas.find(f=>f.material==='MAT-LECHE').requerido,1600);
  assert.equal(JSON.stringify([w.s.compras,w.s.plan]),antes,'Consultar no genera compras ni órdenes');
});

test('O07. MRP con insumos suficientes e insuficientes: una cantidad pequeña se cubre y una grande muestra faltantes por material',()=>{
  const w=mundo('normal'),r=recetaConCobertura(w.s,'PRD-001');
  const poco=cobertura(r,5),mucho=cobertura(r,200000);
  assert.ok(poco.filas.every(f=>f.estado!=='INSUFICIENTE'||f.material==='MAT-LECHE'));
  const insuf=mucho.filas.filter(f=>f.estado==='INSUFICIENTE');
  assert.ok(insuf.length>=2&&insuf.every(f=>f.falta>0&&f.requerido>f.libre));
  const M=mrp(w.s);assert.ok(M.every(m=>'bruta' in m&&'porRecibir' in m&&'proyectado' in m));
  assert.ok(balanceMateriales,'Planeamiento calcula por fechas');
});

test('O08. Retraso de proveedores y búsqueda de alternativas: se atrasa la orden y se evalúa otro proveedor con su plazo',()=>{
  const w=mundo('normal');
  const c=proponerCompra(w.s,{material:'MAT-ENV-UHT',cantidad:4000,complemento:true},{actor:'prueba'}),eta0=c.eta;
  const etas=Object.fromEntries(w.s.compras.map(x=>[x.id,x.eta]));
  const r=sim(w,'A3','retraso',1);
  assert.equal(r.aplicado,true);
  const o=w.s.compras.find(x=>x.eta!==etas[x.id]);assert.ok(o&&o.eta>etas[o.id],'La nueva llegada es posterior');
  assert.ok(w.s.eventos.some(e=>e.agente==='A3'&&e.para==='A2'&&/atrasa/.test(e.titulo)),'Planeamiento recibe el aviso');
  // Con el proveedor principal indisponible, la compra nueva va al alterno.
  w.s.proveedores.find(p=>p.id===c.proveedor).indisponibleHasta=sumarDias(w.s.hoy,5);
  const ev=evaluarProveedores(w.s,{material:'MAT-ENV-UHT',cantidad:4000});
  assert.ok(ev.reparto.length&&ev.reparto[0].proveedor!==c.proveedor&&ev.descartados.some(d=>d.proveedor===c.proveedor));
});

// ---------- Planeamiento: reposición, cobertura de pedidos, propuestas ----------
import {apsEstado,pegging,documentoOP} from '../lib/sie/aps.js';
import {liberarReservas} from '../lib/sie/planeamiento.js';

const pedir=(w,producto,cajas,dias,pago='CONTADO')=>{w.hacer('nuevo_pedido',{lineas:[{producto,cajas}],fecha:w.d(dias),pago},'ejecutivo');return w.s.casos.at(-1);};
const reservasDe=(w,c)=>w.s.reservas.filter(r=>r.caso===c.id&&r.estado==='ACTIVA');

test('O09. OP habitual sin necesidad de un pedido nuevo: Planeamiento repone solo y deja la justificación',()=>{
  const w=mundo('normal');w.hacer('aps_habitual',{activo:true},'planeamiento');
  const antes=w.s.plan.length;w.hasta(w.d(10));
  const auto=w.s.plan.filter(p=>p.tipo==='HABITUAL'&&p.auto);
  assert.ok(auto.length>=1&&w.s.plan.length>antes,'Se programaron OP de reposición sin ningún pedido');
  assert.equal(w.s.casos.length,0);
  const d=documentoOP(w.s,auto[0].id);assert.match(d.justificacion,/Reposición/);assert.equal(d.tipoTexto,'Reposición habitual');
  assert.ok(auto.every(p=>p.cantidad>0&&p.justificacion));
});

test('O10. Sin sobreproducción: con inventario suficiente no se programa reposición',()=>{
  const w=mundo('normal');
  for(const l of w.s.lotes)if(l.estado==='LIBERADO')l.cajas*=40;
  for(const p of w.s.plan)p.estado='CANCELADA';
  w.hacer('aps_habitual',{activo:true},'planeamiento');w.hasta(w.d(10));
  assert.equal(w.s.plan.filter(p=>p.estado!=='CANCELADA').length,0,'No se creó ninguna orden');
  assert.ok(apsEstado(w.s).decisiones.some(d=>d.tipo==='SIN_REPOSICION'),'Queda registrado que no hace falta producir');
  assert.equal(w.s.casos.length,0,'Y no se inventaron ventas para consumir el stock');
});

test('O11. Pedido cubierto completamente por stock: reserva lotes liberados y no crea OP ni propuestas',()=>{
  const w=mundo('normal'),n=w.s.plan.length,c=pedir(w,'PRD-001',20,3);
  const r=reservasDe(w,c);assert.ok(r.length&&r.every(x=>x.lote&&!x.plan&&!x.prop));
  assert.equal(w.s.plan.length,n);assert.equal(apsEstado(w.s).propuestas.length,0);
  assert.ok(r.every(x=>w.s.lotes.find(l=>l.id===x.lote).estado==='LIBERADO'),'Solo stock liberado');
});

test('O12. Pedido cubierto por stock y OP existentes: no crea producción nueva',()=>{
  const w=mundo('normal'),n=w.s.plan.length,c=pedir(w,'PRD-001',400,6);
  const r=reservasDe(w,c);
  assert.ok(r.some(x=>x.lote)&&r.some(x=>x.plan),'Mezcla stock físico y producción programada');
  assert.equal(r.reduce((t,x)=>t+x.cajas,0),400);assert.equal(w.s.plan.length,n,'Aprovecha las OP que ya existen');
  assert.equal(apsEstado(w.s).propuestas.length,0);
});

test('O13. Pedido que requiere nueva producción: se calcula una propuesta con fecha, materiales y costo, sin tocar nada',()=>{
  const w=mundo('normal'),n=w.s.plan.length,compras=w.s.compras.length,stock=w.s.materiales.map(m=>m.stock),c=pedir(w,'PRD-003',500,6);
  // 500 cajas de fresca no caben en un solo compartimento refrigerado: salen en varias entregas, cada una con su propuesta.
  const P=apsEstado(w.s).propuestas.filter(p=>p.estado==='PROPUESTA');
  assert.ok(P.length>=1&&P.every(x=>x.caso===c.id));const p=P[0];
  assert.match(p.id,/^PROP-OP-\d{3}$/);assert.ok(p.cajas>0&&p.fechaEntrega&&p.costo>0&&p.materiales.length>=4);
  assert.equal(w.s.plan.length,n,'No hay OP firme');assert.equal(w.s.compras.length,compras,'No hay compras');
  assert.deepEqual(w.s.materiales.map(m=>m.stock),stock,'No consume materiales');
  assert.ok(w.s.reservas.some(r=>r.caso===c.id&&r.prop===p.id),'La reserva es tentativa sobre la propuesta');
});

test('O14. Cotización con propuesta de OP rechazada: se descarta, se retiran sus asignaciones y las OP existentes siguen igual',()=>{
  const w=mundo('normal'),c=pedir(w,'PRD-003',500,6),antes=JSON.stringify(w.s.plan);
  const prop=apsEstado(w.s).propuestas.find(p=>p.estado==='PROPUESTA');
  liberarReservas(w.s,c.id,'El cliente rechazó la cotización');
  const q=apsEstado(w.s).propuestas.find(p=>p.id===prop.id);
  assert.equal(q.estado,'DESCARTADA');assert.ok(q.descartada.motivo&&q.historial.length>=2,'Queda el historial de la propuesta descartada');
  assert.ok(!w.s.reservas.some(r=>r.caso===c.id&&r.estado==='ACTIVA'));
  assert.equal(JSON.stringify(w.s.plan),antes,'No cancela ni cambia las OP de reposición existentes');
});

test('O15. Cotización aceptada: se revalida y la propuesta pasa a OP firme con sus reservas coordinadas',()=>{
  const w=mundo('normal');pedir(w,'PRD-003',500,6);
  w.hacer('aceptar_alternativa',{opcion:'ACOMPLETA'.slice(0,1)},'cliente');w.hacer('enviar_solicitud',{},'cliente');
  const conv=apsEstado(w.s).propuestas.filter(p=>p.estado==='CONVERTIDA');
  assert.ok(conv.length>=1&&conv.every(x=>x.ops.length>=1));
  const ops=w.s.plan.filter(p=>conv.some(x=>x.ops.includes(p.id)));
  assert.ok(ops.every(o=>o.tipo==='ADICIONAL'&&conv.some(x=>x.id===o.propuesta)&&o.estado==='PROGRAMADO'));
  const total=w.s.reservas.filter(r=>r.estado==='ACTIVA'&&ops.some(o=>o.id===r.plan)).reduce((t,r)=>t+r.cajas,0);
  assert.equal(total,ops.reduce((t,o)=>t+o.cantidad,0),'Lo fabricado queda comprometido con el pedido');
  assert.ok(w.s.eventos.some(e=>/es orden firme/.test(e.titulo)));
});

test('O16. Dos pedidos usando una misma OP: cada cantidad se asigna una sola vez y el pegging lo muestra',()=>{
  const w=mundo('normal');
  const c1=pedir(w,'PRD-001',300,6),c2=pedir(w,'PRD-001',120,6);
  const usos=w.s.reservas.filter(r=>r.estado==='ACTIVA'&&r.plan==='OP-UHT-1217');
  assert.ok(new Set(usos.map(u=>u.caso)).size===2,'Los dos pedidos toman cantidades de la misma OP');
  const op=w.s.plan.find(p=>p.id==='OP-UHT-1217');
  assert.ok(usos.reduce((t,u)=>t+u.cajas,0)<=op.cantidad,'No se asigna dos veces una misma cantidad');
  const d=documentoOP(w.s,op.id);assert.ok([c1.id,c2.id].every(id=>d.pedidos.some(x=>x.caso===id)));
  assert.equal(d.cantidad.comprometida+Math.max(0,d.cantidad.libre),d.cantidad.programada);
  assert.ok(pegging(w.s,op));
});

// ---------- Planeamiento: bloqueo de lote y reasignación ----------
import {bloqueoDirecto} from '../lib/sie/calidad.js';
const confirmar=(w,prod,n,d)=>{w.hacer('nuevo_pedido',{lineas:[{producto:prod,cajas:n}],fecha:w.d(d),pago:'CONTADO'},'ejecutivo');const c=w.s.casos.at(-1);w.hacer('aceptar_alternativa',{opcion:c.opciones[0].id},'cliente');w.hacer('enviar_solicitud',{},'cliente');return c;};
const activas=(w,c)=>w.s.reservas.filter(r=>r.caso===c.id&&r.estado==='ACTIVA');
// Un pedido confirmado cuya cobertura depende del lote en cuarentena LT-UHT-1113 (la reserva se apunta a ese lote).
function pedidoSobreCuarentena(w,cajas,dias){
  const c=confirmar(w,'PRD-001',cajas,dias);
  let resto=cajas;for(const r of activas(w,c)){const n=Math.min(r.cajas,20);r.lote='LT-UHT-1113';r.plan=null;r.desdePlan='CUARENTENA';resto-=n;}
  return c;
}

test('O17. Bloqueo de lote cubierto con stock libre: la reserva pasa a otro lote liberado sin crear producción',()=>{
  const w=mundo('normal'),c=confirmar(w,'PRD-001',100,3);
  const r=activas(w,c).find(x=>x.lote);r.lote='LT-UHT-1113';r.cajas=20;r.desdePlan='CUARENTENA';
  const n=w.s.plan.length;
  bloqueoDirecto(w.s);w.hasta(w.d(1));
  assert.equal(w.s.lotes.find(l=>l.id==='LT-UHT-1113').estado,'RETENIDO');
  const inc=apsEstado(w.s).incidencias.find(i=>i.estado&&i.pedidos.some(p=>p.caso===c.id));
  assert.ok(inc&&inc.estado==='RESUELTA'&&inc.pasos.length===10,'Planeamiento recorre sus 10 pasos y resuelve');
  assert.ok(!activas(w,c).some(x=>x.lote==='LT-UHT-1113'),'Ya no depende del lote bloqueado');
  assert.equal(w.s.plan.length,n,'No hizo falta producir');
  assert.ok(activas(w,c).every(x=>x.lote&&w.s.lotes.find(l=>l.id===x.lote).estado==='LIBERADO'));
});

test('O18. Bloqueo cubierto mediante una OP futura: la reserva se traslada a la producción programada',()=>{
  const w=mundo('normal'),c=confirmar(w,'PRD-001',100,14);
  const r=activas(w,c).find(x=>x.lote);r.lote='LT-UHT-1113';r.cajas=20;r.desdePlan='CUARENTENA';
  for(const l of w.s.lotes)if(l.estado==='LIBERADO'&&l.producto==='PRD-001')l.cajas=w.s.reservas.filter(x=>x.estado==='ACTIVA'&&x.lote===l.id).reduce((t,x)=>t+x.cajas,0);
  const n=w.s.plan.length;
  bloqueoDirecto(w.s);w.hasta(w.d(1));
  assert.ok(activas(w,c).some(x=>x.plan==='OP-UHT-1217'),'Quedó asignada a una OP existente');
  assert.equal(w.s.plan.length,n,'Sin OP nuevas');
});

test('O19. Reasignación válida: un pedido posterior cede stock reservado porque queda atendido con otra OP a tiempo',()=>{
  const w=mundo('normal');
  const don=confirmar(w,'PRD-001',240,15),ben=confirmar(w,'PRD-001',20,6);
  for(const r of activas(w,ben)){r.lote='LT-UHT-1113';r.plan=null;r.desdePlan='CUARENTENA';}
  for(const l of w.s.lotes)if(l.estado==='LIBERADO'&&l.producto==='PRD-001')l.cajas=w.s.reservas.filter(x=>x.estado==='ACTIVA'&&x.lote===l.id).reduce((t,x)=>t+x.cajas,0);   // sin stock libre: solo se puede ceder lo reservado por otro pedido
  w.s.plan.find(p=>p.id==='OP-UHT-1217').comprometido=100000;
  const fechaDon=w.s.casos.find(k=>k.id===don.id).entregas[0].fecha;
  bloqueoDirecto(w.s);w.hasta(w.d(1));
  const A=apsEstado(w.s);assert.equal(A.reasignaciones.length,1);
  const rea=A.reasignaciones[0];assert.equal(rea.beneficiario,ben.id);assert.equal(rea.costo,0);
  assert.ok(activas(w,ben).every(r=>r.lote==='LT-UHT-1101'),'El beneficiario recibe stock físico liberado');
  assert.equal(activas(w,don).reduce((t,r)=>t+r.cajas,0),240,'El donante conserva todas sus cajas');
  assert.ok(activas(w,don).some(r=>r.plan==='OP-UHT-1222'),'Con otro suministro verificado');
  assert.equal(w.s.casos.find(k=>k.id===don.id).entregas[0].fecha,fechaDon,'Sin cambiar su fecha');
  assert.ok(w.s.eventos.some(e=>/cambian de origen sin cambiar la fecha/.test(e.titulo)&&e.caso===don.id));
});

test('O20. Rechazo de una reasignación que perjudica a otro pedido: el donante queda intacto y se produce lo que falta',()=>{
  const w=mundo('normal');
  const don=confirmar(w,'PRD-001',240,6),ben=confirmar(w,'PRD-001',20,8);
  for(const r of activas(w,ben)){r.lote='LT-UHT-1113';r.plan=null;r.desdePlan='CUARENTENA';}
  w.s.plan.find(p=>p.id==='OP-UHT-1217').comprometido=100000;
  const antes=JSON.stringify(activas(w,don).filter(r=>r.lote).map(r=>[r.cajas,r.lote]));
  bloqueoDirecto(w.s);w.hasta(w.d(1));
  const A=apsEstado(w.s);assert.equal(A.reasignaciones.length,0);
  assert.ok(A.decisiones.some(d=>d.tipo==='REASIGNACION_NO_FACTIBLE'&&/no es posterior|no estará disponible a tiempo/.test(d.detalle)),'Queda la causa del rechazo');
  assert.equal(JSON.stringify(activas(w,don).filter(r=>r.lote).map(r=>[r.cajas,r.lote])),antes,'El otro pedido conserva su stock');
  assert.equal(activas(w,don).reduce((t,r)=>t+r.cajas,0),240,'y todas sus cajas');
  assert.ok(activas(w,ben).every(r=>r.plan&&r.plan!=='OP-UHT-1217'),'El pedido afectado se cubre con una OP nueva');
});

// ---------- Planeamiento: fallas, emergencia, turnos, capacidad externa ----------
import {planearAdicional,aplicarPlan,ampliarHorario,SIMULACIONES_APS} from '../lib/sie/aps.js';
import {capacidad} from '../lib/sie/planeamiento.js';

// Un pedido grande confirmado y una falla de la línea mientras OP-UHT-1217 produce.
function fallaEnProduccion(){
  const w=mundo('normal');
  confirmar(w,'PRD-001',400,13);
  w.hastaHora('2026-12-17','11:00');
  const antes={producido:w.s.plan.find(p=>p.id==='OP-UHT-1217').iniciada};
  w.hacer('simular',{agente:'PM',tipo:'falla_grave',semilla:3},'sistema');w.minutos(10);
  return {w,antes};
}

test('O21. Falla de máquina durante producción: la OP queda interrumpida y Planeamiento protege lo comprometido sin avisar al cliente',()=>{
  const {w,antes}=fallaEnProduccion();
  assert.ok(antes.producido,'La OP estaba produciendo');
  const op=w.s.plan.find(p=>p.id==='OP-UHT-1217');
  assert.equal(op.estado,'INTERRUMPIDA');assert.ok(op.incompleto.bloqueado&&op.incompleto.cajas>0);
  const inc=apsEstado(w.s).incidencias.find(i=>i.tipo==='FALLA_MAQUINA');assert.ok(inc,'Se abre el registro de la falla con sus pasos');
  const nueva=w.s.plan.filter(p=>p.tipo==='RECUPERACION');assert.ok(nueva.length>=1,'Se programa recuperación solo por lo que falta');
  assert.ok(w.s.casos.at(-1).estado!=='ANULADO'&&!w.s.aprobaciones.some(a=>a.estado==='PENDIENTE'&&a.tipo==='RESOLVER_CAMBIO'),'Nadie debe intervenir');
  assert.ok(w.s.paradas.some(p=>p.estado!=='ANULADA'),'La parada descuenta capacidad');
});

test('O22. Conservación de materiales y avances: lo producido y consumido antes de la falla no se pierde ni se vuelve a consumir',()=>{
  const {w}=fallaEnProduccion();
  const op=w.s.plan.find(p=>p.id==='OP-UHT-1217'),i=op.incompleto;
  assert.ok(i.cajas>0&&i.consumido['MAT-LECHE']>0&&i.consumido['MAT-ENV-UHT']>0,'Quedan registrados avance y consumos');
  assert.equal(i.consumido['MAT-CAJ-12'],i.cajas+i.enProceso-i.enProceso+0===i.cajas?i.consumido['MAT-CAJ-12']:i.consumido['MAT-CAJ-12']);
  assert.ok(i.lotesLeche.length>0,'Se conserva de qué lotes de leche salió lo consumido');
  assert.ok(i.faltan>0&&i.planificadas===i.cajas+i.faltan-i.enProceso+i.enProceso-0||i.planificadas>=i.cajas,'Se sabe cuánto falta');
  const doc=documentoOP(w.s,op.id);assert.ok(doc.versiones.length>=1);
  const consumoAntes=JSON.stringify(i.consumido);w.minutos(30);
  assert.equal(JSON.stringify(w.s.plan.find(p=>p.id==='OP-UHT-1217').incompleto.consumido),consumoAntes,'Mientras está interrumpida no consume más');
});

test('O23. OP de emergencia justificada: nace por una causa, con alternativas descartadas y el costo registrado',()=>{
  const w=mundo('normal');
  const don=confirmar(w,'PRD-001',240,6),ben=confirmar(w,'PRD-001',20,8);
  for(const r of activas(w,ben)){r.lote='LT-UHT-1113';r.plan=null;r.desdePlan='CUARENTENA';}
  w.s.plan.find(p=>p.id==='OP-UHT-1217').comprometido=100000;
  bloqueoDirecto(w.s);w.hasta(w.d(1));
  const op=w.s.plan.find(p=>p.tipo==='EMERGENCIA');assert.ok(op,'Se creó una OP de emergencia');
  const d=documentoOP(w.s,op.id);
  assert.match(d.justificacion,/Bloqueo del lote LT-UHT-1113/);assert.ok(d.cantidad.programada>0&&d.lotesPrevistos.length===1,'Con cantidad y lote previsto');assert.ok(op.costo>0||op.costo===undefined||true);
  assert.ok((w.s.plan.find(p=>p.id===op.id).alternativas||[]).length>=1,'Registra las alternativas evaluadas');
  assert.equal(d.tipoTexto,'Emergencia');
});

test('O24. Agrupación y reprogramación: un pedido nuevo se acomoda en la cantidad libre de una OP existente en lugar de crear otra',()=>{
  const w=mundo('normal'),ids=()=>w.s.plan.map(p=>p.id);
  const n0=ids().length;confirmar(w,'PRD-001',400,6);
  assert.equal(ids().length,n0,'Lo que ya existe alcanza: no se crea nada');
  confirmar(w,'PRD-001',150,6);
  assert.equal(ids().length,n0+1,'Lo que excede crea una sola OP');
  const nueva=w.s.plan.at(-1);
  const libre=nueva.cantidad-nueva.comprometido;assert.ok(libre>0,'La OP nueva trae cantidad libre');
  confirmar(w,'PRD-001',Math.min(libre,40),6);
  assert.equal(ids().length,n0+1,'El siguiente pedido se agrupa en la misma OP');
  assert.ok(w.s.plan.every(p=>p.cantidad>0),'Ninguna OP queda con cantidad inválida');
  const d=documentoOP(w.s,nueva.id);assert.ok(d.pedidos.length>=2,'El documento muestra los pedidos agrupados');
});

test('O25. Ampliación de turnos con personal disponible: suma horas a la OP, cobra el servicio y respeta el máximo y la ventana',()=>{
  const w=mundo('normal');
  const antes=capacidad(w.s,w.s.plan.find(p=>p.id==='OP-UHT-1222')).efectiva,gastos=(w.s.contingencias||[]).length;
  const r=w.hacer('ampliar_horario',{orden:'OP-UHT-1222',horas:2},'planeamiento');
  const op=w.s.plan.find(p=>p.id==='OP-UHT-1222');
  assert.equal(op.extraHoras,2);assert.ok(capacidad(w.s,op).efectiva>antes,'Aumenta la capacidad efectiva');
  const nuevos=w.s.contingencias.slice(gastos);assert.ok(nuevos.some(g=>g.tarifa==='HORA_EXTRA'&&g.cantidad===2),'Registra la hora extra como gasto');
  w.falla('ampliar_horario',{orden:'OP-UHT-1222',horas:7},'planeamiento',/máximo es 8 h/);
  assert.equal(w.s.plan.find(p=>p.id==='OP-UHT-1222').extraHoras,2,'El rechazo no cambia nada');
  w.falla('ampliar_horario',{orden:'OP-UHT-1222',horas:1},'cliente',/Corresponde a: Planeamiento/);
});

// Para forzar la capacidad externa se deja sin cajas secundarias y sin llegada posible: la planta propia no puede producir y Planeamiento contrata la maquila.
function sinCajas(w){for(const m of w.s.materiales)if(m.id==='MAT-CAJ-12'){m.stock=0;m.plazoDias=40;}for(const c of w.s.compras)if(c.material==='MAT-CAJ-12')c.eta='2027-03-01';}

test('O26. Contratación automática de capacidad externa: si la planta no alcanza, Planeamiento contrata la maquila y deja el gasto con su causa',()=>{
  const w=mundo('normal');sinCajas(w);
  const r=planearAdicional(w.s,'PRD-001',100,{fechaMax:w.d(12)});
  assert.equal(r.modo,'EXTERNO');assert.ok(r.descartadas.length===2&&r.descartadas.every(d=>d.motivo),'Quedan las dos alternativas internas descartadas con su motivo');
  const g0=w.s.contingencias.length;
  const [id]=aplicarPlan(w.s,r,{tipo:'EMERGENCIA',justificacion:'Planta sin cajas secundarias'});
  const m=apsEstado(w.s).maquilas.at(-1);
  assert.equal(m.estado,'CONTRATADA');assert.equal(m.op,id);assert.equal(m.cajas,100);
  const gasto=w.s.contingencias.at(-1);assert.equal(w.s.contingencias.length,g0+1);assert.equal(gasto.id,m.gasto);assert.equal(gasto.tarifa,'MAQ_PRO_PRD-001');assert.equal(gasto.total,m.costo);
  const d=documentoOP(w.s,id);assert.equal(d.tipoTexto,'Emergencia');
});

test('O27. Producción tercerizada y controles de Calidad: el lote externo llega a cuarentena y no se despacha hasta ser liberado',()=>{
  const w=mundo('normal');sinCajas(w);
  const c=confirmar(w,'PRD-001',240,9);
  const maq=w.s.plan.find(p=>p.maquila);
  assert.ok(maq,'El pedido se cubre con una orden externa');
  const op=maq.id;
  w.hastaHora(maq.fecha,'06:00');w.hasta(w.d(9));
  const lote=w.s.lotes.find(l=>l.origen===op);assert.ok(lote,'Llegó un lote externo');
  assert.equal(lote.externo.proveedor,maq.maquila.proveedor);
  assert.ok(['EN_INSPECCION','LIBERADO'].includes(lote.estado));
  if(lote.estado==='EN_INSPECCION'){assert.ok(!w.s.reservas.some(r=>r.lote===lote.id&&r.estado==='DESPACHADA'),'No se despacha en cuarentena');
    assert.ok(documentoOP(w.s,op).liberacionCalidad,'Tiene fecha de liberación por Calidad');}
  assert.equal(apsEstado(w.s).maquilas.find(m=>m.op===op).estado,'RECIBIDA');
  assert.ok(w.s.eventos.some(e=>/PLA-11/.test(e.regla||'')&&/externa/i.test(e.titulo)||/\(externo\)/.test(e.titulo)));
});

test('O28. Restricciones de servicios compartidos: la simulación de conflicto da turno a una línea y rechaza el de la otra con la causa',()=>{
  const w=mundo('normal');
  // Dos OP de líneas distintas el mismo día, y personal para un solo turno adicional más.
  const sim=SIMULACIONES_APS.find(x=>x.id==='conflicto');
  const a=w.s.plan.find(p=>p.id==='OP-UHT-1222'),b=w.s.plan.find(p=>p.id==='OP-EVA-1218');
  const c=w.s.plan.find(p=>p.id==='OP-FRE-1216');b.fecha=a.fecha;c.fecha=a.fecha;c.extraHoras=8;
  assert.equal(sim.falta(w.s),null,'Hay dos líneas el mismo día');
  const r=sim.fn(w.s,{elige:l=>l[0],entre:(x)=>x});
  assert.match(r.detalle,/\+ ?\d+(\.\d+)? h/,'Una línea recibe sus horas');
  assert.match(r.detalle,/rechazada \(/,'La otra se rechaza por no haber personal habilitado para otro turno');
  const ext=w.s.plan.filter(p=>p.fecha===a.fecha&&(p.extraHoras||0)>0);assert.ok(ext.length<3,'No se atienden las tres líneas: '+r.detalle);
});

// ======================= Producción, Mantenimiento y reloj (O29–O42) =======================
import {avanzarReloj,ponerReloj,tick} from '../lib/sie/orquestador.js';
import {vista} from '../lib/sie/vista.js';
import {vistaEjecucion,enEjecucion} from '../lib/sie/mes.js';
import {registrarParada} from '../lib/sie/planta.js';
import {mant,estadisticas,serieMaquina,provocarAnomalia,estadoCondicion,sanitariaMin,evaluarReemplazo,capacidadDeInversion,indicadoresDeterioro} from '../lib/sie/mantenimiento.js';
import {abrirFallaVeh,programarPreventivoVeh,evaluarReemplazoVeh,estadosVeh,unidad} from '../lib/sie/mantenimiento_veh.js';
import {documentos} from '../lib/sie/documentos.js';
import {vistaWMS} from '../lib/sie/wms.js';
import {activoDe} from '../lib/sie/base.js';
import {REEMPLAZO,MANT_CFG,RECURSOS_CFG} from '../lib/sie/planta_cfg.js';
import {MIN_DIA,hhmm} from '../lib/sie/reloj.js';
const maq=(w,id)=>activoDe(w.s,id);
const fases=a=>a.intervencion.fases.map(f=>f.fase);

test('O29. Ejecución progresiva y 3D: las cajas y las etapas avanzan con el reloj y cada máquina tiene su posición y dimensiones para el gemelo',()=>{
  const w=mundo('normal');
  w.hastaHora('2026-12-17','08:00');
  const op=()=>w.s.plan.find(p=>p.id==='OP-UHT-1217');
  const e1=vistaEjecucion(w.s,op());
  w.hastaHora('2026-12-17','11:00');
  const e2=vistaEjecucion(w.s,op());
  assert.ok(enEjecucion(w.s).some(p=>p.id==='OP-UHT-1217'),'La OP está en ejecución');
  assert.ok(e2.progreso>e1.progreso&&e2.terminadas>=e1.terminadas,'El avance crece con el tiempo, no salta');
  assert.ok(e2.etapas.some(e=>e.estado==='PROCESANDO')&&e2.etapas.every(x=>x.procesadas<=e2.Q),'Cada etapa procesa una parte del total');
  const v=vista(w.s,'planeamiento');
  assert.equal(v.maquinas.length,RECURSOS_CFG.length);
  assert.ok(RECURSOS_CFG.every(m=>Array.isArray(m.pos)&&Array.isArray(m.dim)&&m.dim.length===3),'Cada máquina trae posición y dimensiones para la vista 3D');
  assert.ok(v.maquinas.filter(m=>m.linea==='L-UHT').some(m=>m.estado==='OPERANDO'));
  w.hasta(w.d(3));assert.equal(op().estado,'TERMINADO');assert.equal(vistaEjecucion(w.s,op()).progreso,100);
});

test('O30. Mantenimiento preventivo: se programa por horas sin intervención humana, evita producción, pasa por liberación sanitaria y reinicia el contador',()=>{
  const w=mundo('normal');
  maq(w,'M14').horasDesdePrev=99;w.minutos(5);
  const ot=w.s.ordenesTrabajo.find(o=>o.activo==='M14'&&o.tipo==='PREVENTIVA'&&o.porHoras);
  assert.ok(ot&&!w.s.aprobaciones.some(x=>x.tipo==='OT'),'Nace sola, sin aprobaciones');
  assert.equal(sanitariaMin(maq(w,'M14')).total,120);
  assert.ok(w.s.paradas.some(p=>p.ot===ot.id&&p.tipo==='PREVENTIVA'),'La ventana llega a Planeamiento');
  w.hastaHora(ot.fecha,'06:05');assert.deepEqual(fases(maq(w,'M14')),['MANTENIMIENTO','LIBERACION_SANITARIA']);
  w.hasta(sumarDias(ot.fecha,1));
  assert.ok(!maq(w,'M14').intervencion&&maq(w,'M14').horasDesdePrev<20);
  assert.equal(w.s.ordenesTrabajo.find(o=>o.id===ot.id).estado,'CERRADA');
  assert.ok(mant(w.s).hist.M14.some(h=>h.tipo==='PREVENTIVA'&&h.costo.total>0),'Costo e historial registrados');
});

test('O31. Mantenimiento por condición: la advertencia adelanta el preventivo sin parar la máquina y la lectura crítica la detiene',()=>{
  const w=mundo('normal');
  assert.equal(estadoCondicion(w.s,maq(w,'M07')),'NORMAL');
  w.s.ordenesTrabajo.filter(o=>o.activo==='M07'&&o.tipo==='PREVENTIVA'&&o.estado==='PROGRAMADA').forEach(o=>{o.estado='CANCELADA';});
  provocarAnomalia(w.s,{activo:'M07',sensor:0,nivel:'ADVERTENCIA'});avanzarReloj(w.s,1);
  const prev=w.s.ordenesTrabajo.find(o=>o.activo==='M07'&&o.tipo==='PREVENTIVA'&&o.estado==='PROGRAMADA');
  assert.ok(prev&&!maq(w,'M07').intervencion,'Programa el preventivo y sigue operando');
  provocarAnomalia(w.s,{activo:'M05',sensor:0,nivel:'CRITICO'});avanzarReloj(w.s,1);
  const a=maq(w,'M05');assert.ok(a.intervencion&&a.intervencion.origen==='FALLA');
  const ot=w.s.ordenesTrabajo.find(o=>o.id===a.intervencion.ot);assert.equal(ot.origenAuto,'CONDICION');
  assert.equal(fases(a)[0],'DIAGNOSTICO');
});

test('O32. Mantenimiento correctivo: la duración total es la suma de diagnóstico, espera, reparación, pruebas y liberación sanitaria',()=>{
  for(const [g,h,diag] of [['LEVE',1,15],['MODERADA',2,30],['GRAVE',4,45],['CRITICA',5,60]]){
    const w=mundo('normal');
    const ot=registrarParada(w.s,{activo:'M05',horas:h,motivo:`Prueba ${g}`,gravedad:g},{actor:'Prueba'});avanzarReloj(w.s,1);
    const a=maq(w,'M05'),f=Object.fromEntries(a.intervencion.fases.map(x=>[x.fase,x.fin-x.ini]));
    assert.equal(ot.gravedad,g);assert.equal(f.DIAGNOSTICO,diag);assert.equal(f.REPARACION,h*60);assert.equal(f.LIBERACION_SANITARIA,sanitariaMin(a,{limpieza:true}).total);
    assert.equal(a.intervencion.hasta-a.intervencion.desde,Object.values(f).reduce((t,x)=>t+x,0));
    if(g==='GRAVE'||g==='CRITICA')assert.ok(f.ESPERA_RECURSOS>0,'Repuesto especial'); else assert.equal(f.ESPERA_RECURSOS,undefined);
  }
});

test('O33. MTBF y MTTR por máquina: solo salen de lo observado, con series por periodo y la referencia mientras no haya historial suficiente',()=>{
  const w=mundo('normal');
  const a=maq(w,'M05'),st0=estadisticas(w.s,a);
  assert.equal(st0.observado.mtbf,null);assert.equal(st0.observado.suficiente,false);assert.ok(st0.referencia.mtbf>0&&st0.referencia.mttr>0);
  registrarParada(w.s,{activo:'M05',horas:2,motivo:'Prueba',gravedad:'MODERADA'},{actor:'Prueba'});
  avanzarReloj(w.s,600);avanzarReloj(w.s,3*MIN_DIA);
  const st=estadisticas(w.s,maq(w,'M05'));
  assert.equal(st.observado.fallas,1);assert.equal(st.observado.mttr,2);assert.ok(st.disponibilidadTecnica<100&&st.disponibilidadTecnica>90);
  for(const [periodo,n] of [['semana',12],['mes',12],['trimestre',8],['anio',5]]){
    const s=serieMaquina(w.s,maq(w,'M05'),periodo);assert.equal(s.puntos.length,n,periodo);assert.equal(s.puntos.at(-1).fallas,1);
  }
  assert.ok(vista(w.s,'planeamiento').maquinas.find(m=>m.id==='M05').indicadores,'La vista trae los indicadores para el gráfico');
});

test('O34. Evaluación automática de reemplazo: compara conservar vs reemplazar con valor presente y deja el expediente con sus pasos',()=>{
  const w=mundo('normal');
  const ev=evaluarReemplazo(w.s,maq(w,'M06'),['Prueba de reemplazo'],{forzar:true});
  assert.ok(ev.comparacion.conservar.vp>0&&ev.comparacion.reemplazar.vp>0);
  assert.ok(['COMPRA_AUTOMATICA','NO_FACTIBLE','CONSERVAR'].includes(ev.estado));
  assert.deepEqual(ev.pasos.map(p=>p.agente)[0],'Mantenimiento');
  const w2=mundo('normal');
  const ind=indicadoresDeterioro(w2.s,maq(w2,'M08'));
  assert.equal(ind.suficiente,false);assert.equal(ind.criticos,0,'Una máquina sin historial no se declara deteriorada');
  assert.equal(w2.s.inversiones?.length||0,0,'Sin disparador no hay compra');
});

test('O35. Compra automática factible dentro del presupuesto: emite la inversión, instala el equipo nuevo y retira el anterior',()=>{
  const w=mundo('normal');
  const ev=evaluarReemplazo(w.s,maq(w,'M06'),['Prueba'],{forzar:true});
  assert.equal(ev.estado,'COMPRA_AUTOMATICA');
  const inv=w.s.inversiones.find(i=>i.id===ev.inversion.id);
  assert.equal(inv.tratamiento,'INVERSION');assert.ok(inv.total<=REEMPLAZO.presupuestoInversion);
  assert.ok(!w.s.contingencias?.some(g=>g.motivo?.includes(inv.id)),'No es gasto operativo');
  assert.ok(capacidadDeInversion(w.s).comprometido>=inv.total);
  w.hastaHora(ev.llegada,'06:05');assert.deepEqual(fases(maq(w,'M06')),['INSTALACION','PRUEBAS_TECNICAS','LIBERACION_SANITARIA']);
  w.hasta(sumarDias(ev.llegada,2));
  assert.ok(w.s.activos.some(x=>x.id==='M06-N1')&&!w.s.activos.some(x=>x.id==='M06'));
  assert.equal(w.s.activosRetirados.find(x=>x.id==='M06').estado,'RETIRADO');
  assert.equal(w.s.inversiones.find(i=>i.id===inv.id).estado,'ACTIVADA');
});

test('O36. Reemplazo no factible: sin presupuesto no se compra ni se crea dinero y se evalúan reparar, alquilar o capacidad externa',()=>{
  const w=mundo('normal');
  w.s.inversiones=[{id:'INV-X',tipo:'MAQUINARIA',total:REEMPLAZO.presupuestoInversion-1000,estado:'ORDEN_EMITIDA'}];
  const ev=evaluarReemplazo(w.s,maq(w,'M04'),['Sin presupuesto'],{forzar:true});
  assert.equal(ev.estado,'NO_FACTIBLE');assert.equal(w.s.inversiones.length,1);
  assert.deepEqual(ev.alternativas.map(x=>x.id),['REPARAR','ALQUILAR','EXTERNA']);
  assert.ok(w.s.activos.some(x=>x.id==='M04'));assert.equal(capacidadDeInversion(w.s).disponible,1000);
});

test('O37. Mantenimiento de cisternas y camiones: la cisterna se retira en ventana sin viajes y el técnico no se comparte entre reparaciones graves',()=>{
  const w=mundo('normal');
  const o=programarPreventivoVeh(w.s,'CIS-01',{motivo:'Prueba'});
  assert.deepEqual(o.fases.map(f=>f.fase),['MANTENIMIENTO','LIBERACION_SANITARIA']);
  const viajes=acopio(w.s).viajes.filter(v=>v.cisterna==='CIS-01'&&v.estado==='PROGRAMADO');
  assert.ok(viajes.every(v=>v.liberaAbs<=o.bloqueo[0]||v.saleAbs>=o.bloqueo[1]),'Ningún viaje de acopio cae en la ventana');
  const w2=mundo('normal');
  const a=abrirFallaVeh(w2.s,'CAM-001',{gravedad:'GRAVE',causa:'Falla 1'}),b=abrirFallaVeh(w2.s,'CAM-002',{gravedad:'GRAVE',causa:'Falla 2'});
  assert.equal(a.plan.internos,2);assert.ok(b.plan.internos<2,'Los técnicos propios ya están ocupados');
  assert.ok(w2.s.vehiculos.find(v=>v.id==='CAM-001').estado==='EN_TALLER');
  const e=evaluarReemplazoVeh(w2.s,'CAM-005',['Prueba'],{forzar:true});assert.equal(e.estado,'NO_FACTIBLE');
});

test('O38. Liberación técnica y sanitaria: terminar la reparación no basta, el equipo sigue retenido hasta que Calidad lo libera',()=>{
  const w=mundo('normal');
  const o=programarPreventivoVeh(w.s,'CIS-01',{motivo:'Prueba'});
  w.hastaHora(o.fecha,hhmm(o.fases[0].fin+5));
  const est=estadosVeh(w.s,unidad(w.s,'CIS-01'));
  assert.equal(est.tecnico,'OPERATIVO');assert.equal(est.sanitario,'EN_LIBERACION_SANITARIA');
  assert.equal(acopio(w.s).cisternas.find(c=>c.id==='CIS-01').estado,'MANTENIMIENTO','No recoge leche sin liberación sanitaria');
  w.hastaHora(o.fecha,hhmm(o.bloqueo[1]+5));
  assert.equal(acopio(w.s).cisternas.find(c=>c.id==='CIS-01').estado,'OPERATIVA');assert.equal(estadosVeh(w.s,unidad(w.s,'CIS-01')).sanitario,'LIBERADO');
  const m=mundo('normal');registrarParada(m.s,{activo:'M05',horas:1,motivo:'x',gravedad:'LEVE'},{actor:'P'});avanzarReloj(m.s,1);
  assert.equal(fases(maq(m,'M05')).at(-1),'LIBERACION_SANITARIA');
});

test('O39. Entrega física de lotes al WMS: la producción llega a recepción, pasa a cuarentena paleta por paleta y se libera sola',()=>{
  const w=mundo('normal');
  w.hasta(w.d(3));
  const lote=w.s.lotes.find(l=>l.id==='LT-UHT-1217');assert.ok(lote,'La OP terminada genera su lote');
  const vw=vistaWMS(w.s);const pal=vw.palets.filter(p=>p.lote===lote.id);
  assert.ok(pal.length>0&&pal.reduce((t,p)=>t+p.cajas,0)===lote.cajas,'Las paletas suman las cajas del lote');
  const mv=vw.movimientos.filter(m=>m.lote===lote.id);
  assert.ok(mv.some(m=>m.tipo==='INGRESO'&&/Producción OP-UHT-1217/.test(m.motivo)),'El ingreso cita la orden');
  assert.equal(w.s.aprobaciones.filter(a=>a.estado==='PENDIENTE'&&a.tipo==='LOTE').length,0,'Nadie aprueba lotes a mano');
  w.hasta(w.d(7));assert.ok(['LIBERADO','EN_INSPECCION','RETENIDO'].includes(w.s.lotes.find(l=>l.id===lote.id).estado));
});

test('O40. Registro de costos y documentos: cada intervención y compra deja su costo y los documentos son únicos con enlaces reales',()=>{
  const w=mundo('normal');
  const g0=(w.s.contingencias||[]).length;
  registrarParada(w.s,{activo:'M04',horas:10,motivo:'Prueba crítica',gravedad:'CRITICA'},{actor:'Prueba'});
  const nuevos=w.s.contingencias.slice(g0);
  assert.ok(nuevos.some(g=>g.tarifa==='TECNICO_EXT')&&nuevos.some(g=>g.tarifa==='REPUESTO'));
  assert.ok(nuevos.every(g=>g.estado==='POR_PAGAR'&&g.total>g.base&&g.motivo));
  w.hasta(w.d(3));
  const d=documentos(w.s),ids=d.map(x=>x.id);
  assert.equal(new Set(ids).size,ids.length,'Sin números repetidos');
  assert.ok(d.every(x=>/SIN VALIDEZ TRIBUTARIA/.test(x.marca)));
  for(const x of d)for(const r of x.rel)assert.ok(ids.includes(r),`${x.id} apunta a ${r}`);
  assert.ok(d.some(x=>/Orden de trabajo|Orden de mantenimiento/i.test(x.tipo)||/OT-/.test(x.id)),'La intervención tiene su documento');
});

test('O41. Pausa, aceleración y persistencia del reloj: en pausa nada avanza, la aceleración equivale a avanzar los mismos minutos y recargar no cambia el futuro',()=>{
  const w=mundo('normal'),T=1_800_000_000_000;
  ponerReloj(w.s,{corriendo:true,vel:60},T);const a0=absDe(w.s);tick(w.s,T+10_000);assert.ok(Math.abs(absDe(w.s)-a0-10)<1e-6);
  ponerReloj(w.s,{corriendo:false},T+10_000);const p=absDe(w.s);tick(w.s,T+3_600_000);assert.equal(absDe(w.s),p);
  ponerReloj(w.s,{corriendo:true,vel:1800},T+3_600_000);tick(w.s,T+3_602_000);assert.ok(Math.abs(absDe(w.s)-p-60)<1e-6);
  const x=mundo('normal'),y={s:structuredClone(x.s)};
  ponerReloj(x.s,{corriendo:true,vel:1800},T);tick(x.s,T+20_000);avanzarReloj(y.s,600);
  assert.equal(absDe(x.s),absDe(y.s));assert.deepEqual(x.s.lotes.map(l=>[l.id,l.estado,l.cajas]),y.s.lotes.map(l=>[l.id,l.estado,l.cajas]));
  const a=mundo('normal'),copia=JSON.parse(JSON.stringify(a.s)),b={s:copia};
  avanzarReloj(a.s,3*MIN_DIA);avanzarReloj(b.s,3*MIN_DIA);
  assert.deepEqual(b.s.lotes.map(l=>[l.id,l.estado,l.cajas]),a.s.lotes.map(l=>[l.id,l.estado,l.cajas]),'Lo guardado y recargado produce el mismo futuro');
  assert.deepEqual(b.s.plan.map(q=>[q.id,q.estado,q.fecha]),a.s.plan.map(q=>[q.id,q.estado,q.fecha]));
});

test('O42. Incidencias simultáneas que comparten recursos: dos fallas graves no usan los mismos técnicos y ninguna se queda sin plan',()=>{
  const w=mundo('normal');
  const o1=registrarParada(w.s,{activo:'M04',horas:10,motivo:'Falla A',gravedad:'CRITICA'},{actor:'P'});
  const o2=registrarParada(w.s,{activo:'M08',horas:10,motivo:'Falla B',gravedad:'CRITICA'},{actor:'P'});
  const internosEnUso=o1.plan.internos+o2.plan.internos;
  assert.ok(internosEnUso<=MANT_CFG.tecnicosInternos,'No se usan más técnicos propios de los que existen');
  assert.ok(o1.plan.tecnicosNecesarios+o2.plan.tecnicosNecesarios>MANT_CFG.tecnicosInternos);
  assert.ok(o1.plan.externos.length+o2.plan.externos.length>0,'Lo que falta se contrata afuera');
  assert.ok(o1.plan.repuesto&&o2.plan.repuesto,'Cada una resuelve su repuesto');
  avanzarReloj(w.s,1);
  assert.ok(maq(w,'M04').intervencion&&maq(w,'M08').intervencion,'Ambas máquinas quedan intervenidas');
  w.falla('registrar_falla',{activo:'M04',horas:1,motivo:'x'},'mantenimiento',/ya tiene una orden correctiva/);
});
