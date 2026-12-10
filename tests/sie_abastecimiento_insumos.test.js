// Abastecimiento · insumos: inspección al recibir, estados de cantidad, recetas con cobertura, proveedores y simulaciones.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mundo} from './sie_mundo.mjs';
import {ejecutar} from '../lib/sie/motor.js';
import {proponerCompra} from '../lib/sie/compras.js';
import {recetaConCobertura,cobertura,fichaInsumo,cantidades,evaluarProveedores,enEvaluacion,bloqueada,minutosInspeccion} from '../lib/sie/insumos.js';
import {acopio,factorOferta} from '../lib/sie/acopio.js';
import {estadoCorrida,menuSimular} from '../lib/sie/simulador.js';
import {CALIDAD_INSUMOS} from '../lib/sie/planta_cfg.js';
import {sumarDias} from '../lib/sie/base.js';
import {absDe} from '../lib/sie/reloj.js';

const mat=(w,id)=>w.s.materiales.find(m=>m.id===id);
const sim=(w,tipo,semilla=7)=>w.hacer('simular',{agente:'A3',tipo,semilla},'sistema').resultado;
// Una compra ya enviada y vencida, lista para recibir en el andén.
function compraLista(w,material='MAT-ENV-UHT',cantidad=4000){
  const c=proponerCompra(w.s,{material,cantidad,complemento:true},{actor:'prueba'});
  assert.equal(c.estado,'ENVIADA');c.eta=w.s.hoy;return c;
}

test('I1. Lo recibido entra a inspección según su categoría y solo pasa a stock apto cuando Calidad termina; Producción no puede usarlo antes',()=>{
  const w=mundo('normal'),m=mat(w,'MAT-ENV-UHT'),c=compraLista(w);
  const antes=m.stock;
  w.hacer('recibir_compra',{compra:c.id,recibido:4000,aceptado:4000},'almacen');
  assert.equal(mat(w,'MAT-ENV-UHT').stock,antes,'Todavía no es stock apto');
  assert.equal(enEvaluacion(mat(w,'MAT-ENV-UHT')),4000);
  const ficha=fichaInsumo(w.s,'MAT-ENV-UHT');
  assert.equal(ficha.enEvaluacion,4000);assert.equal(ficha.apta,antes);assert.equal(ficha.fisica,antes+4000);
  assert.equal(ficha.lotes[0].estado,'EN_EVALUACION');assert.equal(ficha.inspeccionMin,30);
  w.minutos(29);assert.equal(mat(w,'MAT-ENV-UHT').stock,antes,'A los 29 min sigue en evaluación');
  w.minutos(2);
  assert.equal(mat(w,'MAT-ENV-UHT').stock,antes+4000,'Al terminar la inspección pasa a stock apto');
  assert.equal(enEvaluacion(mat(w,'MAT-ENV-UHT')),0);
  const tipos=fichaInsumo(w.s,'MAT-ENV-UHT').movimientos.map(x=>x.tipo);
  assert.ok(tipos.includes('RECIBIDO')&&tipos.includes('HABILITADO'),'Queda el historial de entradas');
});

test('I2. Cada categoría tiene su propio tiempo de evaluación (60, 30, 30, 20, 15 min…)',()=>{
  const w=mundo('normal'),esp={'MAT-ENV-UHT':30,'MAT-ENV-EVA':30,'MAT-ENV-FRE':30,'MAT-TAP-EVA':20,'MAT-CAJ-12':15,'MAT-ETQ':15,'MAT-DET-CIP':30};
  for(const [id,min] of Object.entries(esp))assert.equal(minutosInspeccion(mat(w,id)),min,id);
  assert.equal(CALIDAD_INSUMOS.porCategoria['Materia prima'],60,'La leche mantiene sus 60 min de evaluación en planta');
});

test('I3. Un insumo no conforme en la inspección queda bloqueado, Planeamiento y Abastecimiento reciben el aviso y solo lo aceptado entra al stock',()=>{
  const w=mundo('normal'),m=mat(w,'MAT-ENV-EVA'),c=compraLista(w,'MAT-ENV-EVA',8000),antes=m.stock;
  c.noConforme=0.25;
  w.hacer('recibir_compra',{compra:c.id,recibido:8000,aceptado:8000},'almacen');
  const n0=w.s.eventos.length;
  w.minutos(35);
  const x=mat(w,'MAT-ENV-EVA');
  assert.equal(x.stock,antes+6000);assert.equal(bloqueada(x),2000);
  const e=w.s.eventos.slice(n0);
  assert.ok(e.some(k=>k.agente==='QM'&&/no conformes/.test(k.titulo)),'Calidad informa');
  assert.ok(e.some(k=>k.agente==='A3'&&k.para==='A2'),'Abastecimiento avisa a Planeamiento');
  assert.equal(cantidades(w.s,x).bloqueada,2000);
});

test('I4. La receta muestra los materiales por caja y la cobertura de cualquier cantidad sin crear compras ni órdenes',()=>{
  const w=mundo('normal');
  const antes=JSON.stringify({c:w.s.compras,p:w.s.plan,a:w.s.aprobaciones,e:w.s.eventos.length,r:w.s.reservas});
  const r=recetaConCobertura(w.s,'PRD-002');
  const comp=Object.fromEntries(r.componentes.map(f=>[f.material,f.porCaja]));
  assert.equal(comp['MAT-LECHE'],40);assert.equal(comp['MAT-ENV-EVA'],48);assert.equal(comp['MAT-CAJ-48'],1);assert.equal(comp['MAT-ETQ'],1);
  assert.equal(r.version,'R1');assert.ok(r.balanceMasa&&r.balanceMasa.aguaEliminadaPct>0,'La evaporada distingue el agua eliminada de la merma');
  const u=recetaConCobertura(w.s,'PRD-001');
  assert.equal(u.componentes.find(f=>f.material==='MAT-LECHE').porCaja,12.4);assert.equal(u.componentes.find(f=>f.material==='MAT-ENV-UHT').porCaja,12);
  const chico=cobertura(u,10),enorme=cobertura(u,500000);
  assert.equal(chico.filas.find(f=>f.material==='MAT-ENV-UHT').requerido,120);
  assert.ok(chico.filas.every(f=>['SUFICIENTE','PENDIENTE','INSUFICIENTE'].includes(f.estado)));
  assert.ok(enorme.filas.some(f=>f.estado==='INSUFICIENTE')&&!enorme.completo,'Una cantidad enorme muestra faltantes');
  assert.equal(JSON.stringify({c:w.s.compras,p:w.s.plan,a:w.s.aprobaciones,e:w.s.eventos.length,r:w.s.reservas}),antes,'Consultar no cambia nada');
});

test('I5. Los proveedores que no cumplen se descartan con su motivo y entre los factibles gana el de menor costo efectivo',()=>{
  const w=mundo('normal');
  let ev=evaluarProveedores(w.s,{material:'MAT-ENV-UHT',cantidad:4000});
  assert.equal(ev.reparto[0].proveedor,'PRV-ENV-01','El mejor proveedor gana en condiciones normales');
  assert.equal(ev.opciones.length,2);
  w.s.proveedores.find(p=>p.id==='PRV-ENV-01').indisponibleHasta=sumarDias(w.s.hoy,3);
  ev=evaluarProveedores(w.s,{material:'MAT-ENV-UHT',cantidad:4000});
  assert.equal(ev.reparto[0].proveedor,'PRV-ENV-02');assert.match(ev.descartados[0].motivo,/No disponible hasta/);
  const tarde=evaluarProveedores(w.s,{material:'MAT-ENV-UHT',cantidad:4000,limite:sumarDias(w.s.hoy,1)});
  assert.equal(tarde.reparto.length,0,'Ninguno llega en un día');assert.ok(tarde.descartados.every(d=>/Llegaría|No disponible/.test(d.motivo)));
});

test('I6. Si ningún proveedor cubre solo, la compra se divide entre varios y cada orden conserva la comparación',()=>{
  const w=mundo('normal');
  const c=proponerCompra(w.s,{material:'MAT-ETQ',cantidad:25000,complemento:true},{actor:'prueba'});
  const grupo=w.s.compras.filter(x=>x.grupo&&x.grupo===c.grupo);
  assert.equal(grupo.length,2,'Dos proveedores');
  assert.equal(grupo.reduce((t,x)=>t+x.cantidad,0),25000);
  assert.ok(grupo.every(x=>x.comparacion.dividida&&x.comparacion.opciones.length===2));
  assert.equal(new Set(grupo.map(x=>x.proveedor)).size,2);
});

test('S15. Ganadero con suministro insuficiente: entrega menos, Planeamiento recibe el aviso y Abastecimiento evalúa leche externa',()=>{
  const w=mundo('normal'),n0=w.s.eventos.length,r=sim(w,'ganadero',3),c=w.s.sim.corridas.at(-1);
  assert.equal(r.aplicado,true);assert.equal(c.ref.tipo,'reduccion');
  const red=acopio(w.s).reducciones.at(-1);assert.ok(red.factor<1);
  assert.ok(w.s.eventos.slice(n0).some(e=>e.agente==='A3'&&e.para==='A2'&&/entregará solo/.test(e.titulo)),'Aviso inmediato a Planeamiento');
  assert.equal(estadoCorrida(w.s,c),'ABIERTO');
  w.hasta(sumarDias(red.hasta,1));
  const rec=acopio(w.s).recojos.filter(x=>x.ganadero===red.ganadero&&x.fecha>=red.desde&&x.fecha<=red.hasta&&x.litros>0);
  assert.ok(rec.length>0);
  assert.equal(estadoCorrida(w.s,c),'RESUELTO');
});

test('S16. Falta de leche cruda en un centro: la oferta baja, Abastecimiento anticipa el faltante y no genera leche ilimitada',()=>{
  const w=mundo('normal'),r=sim(w,'falta_leche',2),c=w.s.sim.corridas.at(-1);
  assert.equal(r.aplicado,true);
  const red=acopio(w.s).reducciones.at(-1);
  assert.ok(red.centro&&red.factor<=0.4);
  const g=acopio(w.s)&&{id:'x',centro:red.centro};
  assert.ok(factorOferta(acopio(w.s),g,red.desde)<=0.4);
  w.hasta(sumarDias(red.hasta,1));
  assert.equal(estadoCorrida(w.s,c),'RESUELTO');
});

test('S17. Faltante de envases: el stock baja por un conteo registrado y Abastecimiento repone con el proveedor elegido',()=>{
  const w=mundo('normal'),r=sim(w,'faltante_envases',5),c=w.s.sim.corridas.at(-1);
  assert.equal(r.aplicado,true);assert.equal(c.ref,null);
  const m=w.s.materiales.find(x=>/faltante/i.test(c.titulo)&&c.titulo.toLowerCase().includes(x.nombre.toLowerCase()));
  assert.ok(m,'El material afectado está en el título');
  assert.ok(m.mov.some(x=>x.tipo==='AJUSTE'&&x.cantidad<0),'El ajuste queda en el historial');
  assert.ok(w.s.eventos.some(e=>e.agente==='A3'&&e.para==='A2'&&/Faltan/.test(e.titulo)));
});

test('S18. Material no conforme: lo bloqueado sale del stock apto, queda en el historial y Calidad, Abastecimiento y Planeamiento lo saben',()=>{
  const w=mundo('normal'),n0=w.s.eventos.length,r=sim(w,'no_conforme',4);
  assert.equal(r.aplicado,true);
  const c=w.s.sim.corridas.at(-1),m=w.s.materiales.find(x=>x.id===c.ref.material);
  assert.ok(bloqueada(m)>0);assert.ok(m.mov.some(x=>x.tipo==='BLOQUEADO'));
  const e=w.s.eventos.slice(n0);
  assert.ok(e.some(k=>k.agente==='QM'&&k.para==='A3')&&e.some(k=>k.agente==='A3'&&k.para==='A2'));
});

test('S19. Incremento de precio: sube el precio del proveedor y las próximas compras comparan con el nuevo precio',()=>{
  const w=mundo('normal'),r=sim(w,'incremento_precio',8);
  assert.equal(r.aplicado,true);
  const p=w.s.proveedores.find(x=>x.precioFactor>1);assert.ok(p);
  const m=w.s.materiales.find(x=>(x.proveedores||[]).includes(p.id)),ev=evaluarProveedores(w.s,{material:m.id,cantidad:m.loteCompra||m.minimoCompra||1000});
  const op=ev.opciones.find(o=>o.proveedor===p.id);
  if(op)assert.ok(op.precio>m.precio*(1+(p.sobreprecio||0))-0.0001,'El precio comparado ya incluye el aumento');
  assert.ok(w.s.eventos.some(e=>e.agente==='A3'&&e.para==='A2'&&/sube sus precios/.test(e.titulo)));
});

test('S20. Proveedor indisponible: las órdenes abiertas se reasignan a otro que cumpla o se informa la nueva llegada; Planeamiento lo sabe',()=>{
  const w=mundo('normal');
  const c=proponerCompra(w.s,{material:'MAT-ENV-UHT',cantidad:4000,complemento:true},{actor:'prueba'});
  const prov=w.s.proveedores.find(p=>p.id===c.proveedor);
  // fuerza que el elegido sea ese proveedor: se prueba con la semilla que lo toque
  let ok=false;
  for(const semilla of [1,2,3,4,5,6,7,8,9,10]){
    const x=mundo('normal');proponerCompra(x.s,{material:'MAT-ENV-UHT',cantidad:4000,complemento:true},{actor:'prueba'});
    sim(x,'proveedor_indisponible',semilla);
    const p=x.s.proveedores.find(k=>k.indisponibleHasta);
    if(p.id!==prov.id)continue;
    ok=true;
    const orig=x.s.compras.find(k=>k.proveedor===p.id&&k.material==='MAT-ENV-UHT');
    assert.equal(orig.estado,'ANULADA');
    const nueva=x.s.compras.find(k=>k.material==='MAT-ENV-UHT'&&k.id!==orig.id&&k.estado!=='ANULADA');
    assert.ok(nueva&&nueva.proveedor!==p.id,'La compra pasó a otro proveedor');
    assert.ok(x.s.eventos.some(e=>e.agente==='A3'&&e.para==='A2'&&/no está disponible/.test(e.titulo)));
    break;
  }
  assert.ok(ok,'Alguna semilla elige al proveedor de la orden');
});

test('S21. El menú de Abastecimiento ofrece los diez problemas de la especificación',()=>{
  const w=mundo('normal'),ids=menuSimular(w.s).A3.map(x=>x.id);
  for(const id of ['ganadero','falta_leche','retraso','faltante_envases','entrega','no_conforme','rec_averia','cis_indisponible','incremento_precio','proveedor_indisponible'])assert.ok(ids.includes(id),id);
});

// ---------- Recursos externos, vista y documentos ----------
import {RECURSOS_EXTERNOS,contratarRecurso,unidadesLibres,contratosExt,registrarTrabajoExterno,vistaRecursosExternos} from '../lib/sie/recursos_ext.js';
import {vistaA3} from '../lib/sie/vista_a3.js';
import {documentos} from '../lib/sie/documentos.js';
import {vista} from '../lib/sie/vista.js';

test('E1. El catálogo externo cubre los nueve tipos de recurso con capacidad limitada, movilización y costo',()=>{
  const cats=new Set(RECURSOS_EXTERNOS.map(r=>r.categoria));
  for(const c of ['Técnicos especializados','Operadores temporales','Repuestos','Máquinas de respaldo','Equipos auxiliares','Capacidad productiva tercerizada','Camiones y conductores','Montacargas','Servicios de instalación y mantenimiento'])assert.ok(cats.has(c),c);
  const w=mundo('normal'),v=vistaRecursosExternos(w.s);
  assert.ok(v.catalogo.every(r=>r.capacidad>0&&r.movilizacionMin>0&&r.precio>0&&r.libres===r.capacidad));
  assert.equal(v.vigentes.length,0);
});

test('E2. Un recurso se contrata para el intervalo, ocupa capacidad, llega tras su movilización y al terminar deja de estar disponible pero conserva su contrato',()=>{
  const w=mundo('normal'),t0=w.s.eventos.length;
  const c=contratarRecurso(w.s,{recurso:'EXT-TEC',unidades:2,horas:6,agente:'PM',motivo:'Refuerzo para una reparación',ref:'OT-X'});
  assert.equal(c.estado,'MOVILIZANDO');assert.ok(c.total>0);
  assert.equal(unidadesLibres(w.s,'EXT-TEC',c.desdeAbs,c.hastaAbs),1,'Ocupa 2 de 3 unidades');
  assert.throws(()=>contratarRecurso(w.s,{recurso:'EXT-TEC',unidades:2,horas:6,agente:'PM',motivo:'Otro'}),/solo tiene 1 de 3/);
  assert.ok(w.s.contingencias.some(g=>g.id===c.gasto),'El costo queda como gasto para Finanzas');
  assert.ok(w.s.eventos.slice(t0).some(e=>e.agente==='A3'&&/Contrata/.test(e.titulo)));
  w.minutos(121);
  assert.equal(contratosExt(w.s).find(x=>x.id===c.id).estado,'EN_SERVICIO');
  registrarTrabajoExterno(w.s,c.id,'Cambio de rodamiento y alineación',{cantidad:1});
  w.minutos(6*60+5);
  const f=contratosExt(w.s).find(x=>x.id===c.id);
  assert.equal(f.estado,'FINALIZADO');assert.equal(f.trabajos.length,1);assert.equal(f.total,c.total);
  const v=vistaRecursosExternos(w.s);
  assert.equal(v.vigentes.length,0);assert.equal(v.historial[0].id,c.id);
  assert.equal(v.catalogo.find(r=>r.id==='EXT-TEC').libres,3,'La capacidad vuelve al proveedor');
});

test('E3. La reparación que refuerza con técnicos externos registra el contrato del servicio',()=>{
  const w=mundo('normal');
  let hubo=false;
  for(const sem of [1,2,3,4,5,6,7,8]){
    const x=mundo('normal');
    x.hacer('simular',{agente:'PM',tipo:'falla_grave',semilla:sem},'sistema');x.minutos(10);
    if((x.s.recursosExt||[]).some(c=>c.recurso==='EXT-TEC'||c.recurso==='EXT-REP')){hubo=true;const c=x.s.recursosExt[0];assert.ok(c.gasto&&c.ref&&c.ref.startsWith('OT'));break;}
  }
  assert.ok(hubo,'Alguna falla grave necesita refuerzo o repuesto externo');
});

test('V3a. La vista de Abastecimiento tiene cuatro componentes, solo operaciones actuales en Compras y lo cerrado en historial',()=>{
  const w=mundo('normal');
  const c=proponerCompra(w.s,{material:'MAT-ENV-UHT',cantidad:4000,complemento:true},{actor:'prueba'});
  contratarRecurso(w.s,{recurso:'EXT-MON',unidades:1,horas:24,agente:'A4',motivo:'Montacargas de respaldo'});
  const a=vistaA3(w.s);
  assert.ok(a.insumos.length>=9&&a.recetas.length===3&&a.acopio.tanques.length>0);
  assert.ok(a.compras.some(x=>x.tipo==='COMPRA'&&x.id===c.id)&&a.compras.some(x=>x.tipo==='CONTRATACION'));
  assert.ok(a.compras.every(x=>!['RECIBIDA','ANULADA','FINALIZADO','CANCELADO'].includes(x.estado)),'Solo actual y próximo');
  const i=a.insumos.find(x=>x.id==='MAT-ENV-UHT');assert.ok(i.ficha.proveedores.length>=2&&i.ficha.movimientos);
  assert.ok(!a.insumos.some(x=>x.id==='MAT-LECHE'),'La leche se gestiona en Acopio');
  assert.equal(JSON.stringify(vista(w.s,'operador').a3.resumen),JSON.stringify(a.resumen));
});

test('D1. Los documentos de Abastecimiento salen del estado: solicitud, inspección, contrato y orden de servicio',()=>{
  const w=mundo('normal'),c=compraLista(w);
  w.hacer('recibir_compra',{compra:c.id,recibido:4000,aceptado:4000},'almacen');
  const k=contratarRecurso(w.s,{recurso:'EXT-OPE',unidades:2,horas:8,agente:'A4',motivo:'Cobertura de turno'});
  const d=documentos(w.s),tipos=new Set(d.map(x=>x.tipo));
  for(const t of ['Solicitud de compra','Orden de compra','Registro de inspección de insumos','Contrato de servicio externo','Orden de servicio'])assert.ok(tipos.has(t),t);
  const sc=d.find(x=>x.id===`SC-${c.id}`);assert.ok(sc.tabla&&sc.rel.includes(c.id));
  assert.ok(d.find(x=>x.id===`OS-${k.id}`).rel.includes(k.id));
});
