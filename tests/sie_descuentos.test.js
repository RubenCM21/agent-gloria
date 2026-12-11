// Política inteligente de descuentos: puntaje por cliente y pedido, tope por margen, facultades y contraoferta.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mundo} from './sie_mundo.mjs';
import {evaluarDescuento,topeMargen,POLITICA_DESCUENTOS,decisorDe} from '../lib/sie/politica.js';
import {vista} from '../lib/sie/vista.js';

const LA='CLI-LA-001';
const ev=(w,lineas,cliente=LA)=>evaluarDescuento(w.s,{cliente,lineas});
const pts=(e,id)=>e.criterios.find(c=>c.id===id).puntos;
const UHT=cajas=>[{producto:'PRD-001',cajas}];

test('Cliente recurrente y fidelizado: cada criterio suma lo que le corresponde y 300 cajas llegan a 8,5 %',()=>{
  const w=mundo('normal'),e=ev(w,UHT(300));
  assert.deepEqual(['cantidad','volumen','variedad','frecuencia','fidelidad','financiero'].map(k=>pts(e,k)),[30,10,0,10,15,20]);
  assert.equal(e.puntos,85);
  assert.equal(e.descuentoComercial,8.5);
  assert.equal(e.maximoPermitido,8.5);
  assert.equal(e.politica,POLITICA_DESCUENTOS.version);
});

test('Cliente nuevo: sin historial solo cuentan el pedido y 10 puntos financieros',()=>{
  const w=mundo('normal');
  w.s.clientes.push({...w.s.clientes[0],id:'CLI-NUEVO',historial:[]});
  const e=ev(w,UHT(100),'CLI-NUEVO');
  assert.deepEqual([pts(e,'frecuencia'),pts(e,'fidelidad'),pts(e,'financiero')],[0,0,10]);
  assert.equal(e.puntos,10+3+10,'100 cajas: 10 por cantidad y 3 por volumen mensual');
});

test('Pedidos pequeños y grandes: la cantidad sube por tramos y nunca pasa del 10 %',()=>{
  const w=mundo('normal');
  const esperado={20:0,50:5,100:10,150:15,200:20,250:25,300:30,5000:30};
  for(const [c,p] of Object.entries(esperado))assert.equal(pts(ev(w,UHT(Number(c))),'cantidad'),p,`${c} cajas`);
  assert.ok(ev(w,UHT(20)).maximoPermitido<ev(w,UHT(300)).maximoPermitido);
  assert.ok(ev(w,UHT(5000)).maximoPermitido<=10);
});

test('Cliente con deuda vencida: el historial financiero vale 0 aunque pague bien en lo demás',()=>{
  const w=mundo('normal');
  const sinDeuda=ev(w,UHT(300));
  w.s.cxc.push({id:'F001-000099',caso:null,cliente:LA,lineas:[],subtotal:100,igv:18,total:118,emitida:w.d(-60),vence:w.d(-30),cobrado:0,saldo:118,estado:'VENCIDA'});
  const e=ev(w,UHT(300));
  assert.equal(pts(e,'financiero'),0);
  assert.equal(e.puntos,sinDeuda.puntos-20);
  assert.match(e.criterios.find(c=>c.id==='financiero').detalle,/vencida/);
});

test('Historial financiero: puntualidad baja 5, buena 15 y perfecta con 3 obligaciones canceladas 20',()=>{
  const w=mundo('normal');
  const cl=w.s.clientes.find(c=>c.id===LA);
  const con=obl=>{cl.historial=[{pedido:'P',entregas:[{fecha:w.d(-10),cajas:10}],obligaciones:obl}];w.s.cxc=[];return pts(ev(w,UHT(10)),'financiero');};
  const ok=i=>({id:`O${i}`,vence:w.d(-30),pagada:w.d(-31)}),tarde=i=>({id:`T${i}`,vence:w.d(-30),pagada:w.d(-20)});
  assert.equal(con([tarde(1),tarde(2),tarde(3)]),5,'0 % de puntualidad');
  assert.equal(con([ok(1),ok(2),ok(3),ok(4),tarde(5)]),10,'80 % de puntualidad');
  assert.equal(con([...Array(19).keys()].map(ok).concat(tarde(20))),15,'95 % de puntualidad');
  assert.equal(con([ok(1),ok(2),ok(3)]),20);
  assert.equal(con([ok(1),ok(2)]),10,'menos de 3 canceladas, sin mora');
});

test('Multiproducto: la variedad exige al menos 10 % del pedido por producto',()=>{
  const w=mundo('normal');
  const tres=[{producto:'PRD-001',cajas:180},{producto:'PRD-002',cajas:60},{producto:'PRD-003',cajas:120}];
  assert.equal(pts(ev(w,tres),'variedad'),10);
  assert.equal(pts(ev(w,[{producto:'PRD-001',cajas:180},{producto:'PRD-002',cajas:60}]),'variedad'),5);
  assert.equal(pts(ev(w,[{producto:'PRD-001',cajas:295},{producto:'PRD-002',cajas:5}]),'variedad'),0,'5 cajas de 300 no cuentan como producto distinto');
});

test('Márgenes: el tope sale de la fórmula y la fresca (margen 25 %) tiene su propio tope por línea',()=>{
  const w=mundo('normal'),p=id=>w.s.productos.find(x=>x.id===id);
  assert.equal(topeMargen(p('PRD-001')),11.75,'11,76 % dejaría el margen en 14,998 % ya redondeado: se baja un centésimo');
  assert.equal(topeMargen(p('PRD-002')),10.36);
  assert.equal(topeMargen(p('PRD-003')),13.58);
  // Con un costo más alto la evaporada no admite 10 %: cada línea recibe su propio descuento.
  p('PRD-002').costo=140;
  assert.ok(topeMargen(p('PRD-002'))<5);
  const e=ev(w,[{producto:'PRD-001',cajas:200},{producto:'PRD-002',cajas:100}]);
  assert.ok(e.productos[1].maximo<e.productos[0].maximo);
  w.hacer('nuevo_pedido',{lineas:[{producto:'PRD-001',cajas:200},{producto:'PRD-002',cajas:100}],fecha:w.d(3),descuento:7,pago:'CONTADO'},'ejecutivo');
  const q=w.caso().cotizacion;
  assert.ok(q.lineas[1].descuentoLinea<q.lineas[0].descuentoLinea,'La evaporada recibe menos descuento que la UHT');
  for(const l of q.lineas)assert.ok(l.margen>=l.margenMin,'El margen resultante respeta el mínimo después de redondear');
});

test('Un producto que no cumple su margen mínimo ni sin descuento no se cotiza',()=>{
  const w=mundo('normal');
  w.s.productos.find(p=>p.id==='PRD-003').costo=45;
  w.falla('nuevo_pedido',{lineas:UHT(10).concat([{producto:'PRD-003',cajas:10}]),fecha:w.d(3),descuento:0,pago:'CONTADO'},'ejecutivo',/margen mínimo/);
});

test('Ejecutivo: hasta 5 % se aplica solo, con decimales, y no abre ninguna autorización',()=>{
  const w=mundo('normal');
  w.hacer('nuevo_pedido',{lineas:UHT(300),fecha:w.d(3),descuento:0,pago:'CONTADO'},'ejecutivo');
  w.hacer('recotizar',{descuento:4.75},'ejecutivo');
  const q=w.caso().cotizacion;
  assert.equal(q.descuento,4.75);assert.equal(q.estado,'VIGENTE');assert.equal(q.decide,'ejecutivo');
  assert.ok(q.aprobacion.automatica);
  assert.equal(w.pendiente('DESCUENTO'),undefined);
});

test('Jefatura: de 5 % hasta el máximo calculado decide una sola autorización, sin exponer el cálculo',()=>{
  const w=mundo('normal');
  w.hacer('nuevo_pedido',{lineas:UHT(300),fecha:w.d(3),descuento:8,pago:'CONTADO'},'ejecutivo');
  const a=w.pendiente('DESCUENTO'),q=w.caso().cotizacion;
  assert.equal(a.rol,'jefatura');assert.equal(q.estado,'EN_APROBACION');
  assert.equal(q.evaluacion.puntos,85);assert.equal(q.evaluacion.maximoPermitido,8.5);
  assert.equal(a.ficha,undefined,'El cálculo no se muestra en el portal interno');assert.ok(!/Máximo permitido/.test(a.detalle+JSON.stringify(a.datos)));
  assert.ok(a.opciones.map(o=>o.id).join()==='APROBAR,CONTRAOFERTA,RECHAZAR');
  w.falla('decidir',{aprobacion:a.id,decision:'APROBAR',motivo:'Prueba'},'ejecutivo',/Solo Jefatura/);
  w.hacer('decidir',{aprobacion:a.id,decision:'APROBAR',motivo:'Cliente fiel y buen pagador'},'jefatura');
  const f=w.caso().cotizacion;
  assert.equal(f.estado,'VIGENTE');
  assert.deepEqual([f.aprobacion.responsable,f.aprobacion.fecha,f.aprobacion.cotizacion,f.aprobacion.porcentaje],['Jefatura Comercial',w.s.hoy,`${f.id} v${f.version}`,8]);
});

test('Jefatura contraoferta con un porcentaje decimal, nunca por encima del máximo; el cliente debe aceptar de nuevo',()=>{
  const w=mundo('normal');
  w.hacer('nuevo_pedido',{lineas:UHT(300),fecha:w.d(3),descuento:8,pago:'CONTADO'},'ejecutivo');
  const a=w.pendiente('DESCUENTO');
  w.falla('decidir',{aprobacion:a.id,decision:'CONTRAOFERTA',porcentaje:9,motivo:'Prueba'},'jefatura',/máximo calculado/);
  w.hacer('decidir',{aprobacion:a.id,decision:'CONTRAOFERTA',porcentaje:6.35,motivo:'Sube el volumen y vuelve'},'jefatura');
  const q=w.caso().cotizacion;
  assert.equal(q.descuento,6.35);assert.equal(q.estado,'VIGENTE');assert.equal(q.aprobacion.decision,'CONTRAOFERTA');
  assert.equal(w.caso().aceptacion,null);
  assert.equal(w.pendiente('DESCUENTO'),undefined,'La contraoferta no abre otra autorización');
});

test('Jefatura rechaza: queda el descuento del ejecutivo o el máximo si es menor',()=>{
  const w=mundo('normal');
  w.hacer('nuevo_pedido',{lineas:UHT(300),fecha:w.d(3),descuento:8,pago:'CONTADO'},'ejecutivo');
  w.decidir('DESCUENTO','RECHAZAR','No corresponde');
  assert.equal(w.caso().cotizacion.descuento,5);assert.equal(w.pendiente('DESCUENTO'),undefined);
});

test('Por el chat el agente no decide descuentos: calcula el tope y responde una persona dentro de su rango, con justificación',()=>{
  const w=mundo('normal');
  w.hacer('nuevo_pedido',{lineas:UHT(20),fecha:w.d(3),descuento:9,pago:'CONTADO'},'cliente');
  let q=w.caso().cotizacion;
  assert.equal(q.descuento,0,'la cotización queda sin descuento hasta que una persona responde');
  const a=w.pendiente('DESCUENTO_OFERTA');assert.ok(a);
  const n=w.caso().negDescuento,max=n.maximo;
  assert.equal(a.rol,max>5?'jefatura':'ejecutivo','responde Jefatura solo si el máximo calculado pasa de 5 %');
  // Fuera de rango o sin justificación se rechaza.
  w.falla('decidir',{aprobacion:a.id,decision:'OFRECER',motivo:'Ok',porcentaje:n.rango.max},a.rol,/motivo/i);
  w.falla('decidir',{aprobacion:a.id,decision:'OFRECER',motivo:'Justificación suficiente',porcentaje:n.rango.max+0.5},a.rol,/rango/i);
  w.falla('decidir',{aprobacion:a.id,decision:'OFRECER',motivo:'Justificación suficiente',porcentaje:n.rango.min+0.25},a.rol,/0.5/);
  w.decidir('DESCUENTO_OFERTA','OFRECER','Por tu volumen del mes te doy este porcentaje.',{porcentaje:n.rango.max});
  q=w.caso().cotizacion;
  assert.equal(q.descuento,n.rango.max);assert.equal(w.caso().negDescuento.estado,'OFERTADO');
  assert.equal(w.caso().negDescuento.oferta.justificacion,'Por tu volumen del mes te doy este porcentaje.');
  assert.ok(q.descuento<=max);
  // El cliente pide más: nueva ronda; al aceptar queda confirmado.
  w.hacer('pedir_descuento',{caso:w.caso().id,porcentaje:9.5},'cliente');
  assert.equal(w.caso().negDescuento.ronda,2);assert.ok(w.pendiente('DESCUENTO_OFERTA'));
});

test('Con un máximo de 5 % o menos responde el ejecutivo aunque el cliente pida más; con más de 5 % responde Jefatura aunque pida menos',()=>{
  const w=mundo('normal');
  w.s.clientes.push({...w.s.clientes[0],id:'CLI-NUEVO',historial:[]});
  w.hacer('nuevo_pedido',{cliente:'CLI-NUEVO',lineas:UHT(20),fecha:w.d(3),descuento:0,pago:'CONTADO',canal:'Chat'},'cliente');
  assert.equal(w.pendiente('DESCUENTO_OFERTA'),undefined,'sin pedido de descuento no se consulta a nadie');
  w.hacer('pedir_descuento',{caso:w.caso().id,porcentaje:10},'cliente');
  let n=w.caso().negDescuento;
  assert.ok(n.maximo<=5);assert.equal(n.rol,'ejecutivo');assert.equal(n.rango.min,0);assert.ok(n.rango.max<=5);
  w.hacer('nuevo_pedido',{lineas:UHT(300),fecha:w.d(3),descuento:0,pago:'CONTADO'},'cliente');
  w.hacer('pedir_descuento',{caso:w.caso().id,porcentaje:3},'cliente');
  n=w.caso().negDescuento;
  assert.ok(n.maximo>5);assert.equal(n.rol,'jefatura','más de 5 % de máximo: responde Jefatura aunque el cliente pida 3 %');
  assert.equal(n.rango.min,5.5);
  w.hacer('pedir_descuento',{caso:w.caso().id},'cliente');
  assert.equal(w.caso().negDescuento.pedido,null,'solo dijo que quiere descuento: igual se calcula y se pasa a la persona');assert.equal(w.caso().negDescuento.rol,'jefatura');
});

test('Cambiar cantidades recalcula; la autorización vigente se conserva si el máximo calculado la sigue cubriendo',()=>{
  const w=mundo('normal');
  w.hacer('nuevo_pedido',{lineas:UHT(300),fecha:w.d(3),descuento:6,pago:'CONTADO'},'ejecutivo');
  w.decidir('DESCUENTO','APROBAR','Cliente fiel');
  w.hacer('cambiar_cantidad',{lineas:UHT(280),fecha:w.d(3)},'ejecutivo');
  let q=w.caso().cotizacion;
  assert.equal(q.estado,'VIGENTE');assert.ok(q.aprobacion.conservada,'280 cajas siguen sustentando 6 %');assert.equal(w.pendiente('DESCUENTO'),undefined);
  w.hacer('cambiar_cantidad',{lineas:UHT(40),fecha:w.d(3)},'ejecutivo');
  q=w.caso().cotizacion;
  assert.ok(q.descuento<=q.evaluacion.maximoPermitido,'Con 40 cajas ya no se sostiene y se recalcula dentro del máximo');
});

test('Frecuencia, fidelidad y volumen se actualizan con lo entregado; los anulados y las entregas parciales no inflan nada',()=>{
  const w=mundo('normal');
  const antes=ev(w,UHT(10)).historial;
  const caso=(id,estado,entregas)=>({id,cliente:LA,estado,pedido:{id:`PED-${id}`},entregas});
  const entrega=(n,fecha,cajas)=>({n,estado:'ENTREGADA',pod:{fecha,lineas:[{producto:'PRD-001',recibidas:cajas}]}});
  w.s.casos.push(caso('X1','ABIERTO',[entrega(1,w.d(-3),50),{...entrega(2,w.d(-2),30),estado:'ENTREGA_PARCIAL'}]));
  w.s.casos.push(caso('X2','ANULADO',[entrega(1,w.d(-3),500)]));
  w.s.casos.push(caso('X3','ABIERTO',[{n:1,estado:'RECHAZADA',pod:{fecha:w.d(-1),lineas:[{producto:'PRD-001',recibidas:0}]}}]));
  const despues=ev(w,UHT(10)).historial;
  assert.equal(despues.pedidos90,antes.pedidos90+1,'Dos entregas del mismo pedido cuentan como un solo pedido');
  assert.equal(despues.entregadoMes,antes.entregadoMes+80);
});

test('Ningún descuento aplicado supera el máximo calculado, el 10 % ni el margen mínimo',()=>{
  const w=mundo('normal');
  const pedidos=[UHT(10),UHT(120),UHT(300),[{producto:'PRD-002',cajas:90},{producto:'PRD-003',cajas:40}],[{producto:'PRD-001',cajas:180},{producto:'PRD-002',cajas:60},{producto:'PRD-003',cajas:120}]];
  for(const lineas of pedidos)for(const d of [0,2.5,5,5.01,7.77,10,12,40]){
    const w2=mundo('normal');
    const r=w2.hacer('nuevo_pedido',{lineas,fecha:w2.d(3),descuento:d,pago:'CONTADO'},'cliente');
    const q=w2.caso().cotizacion;
    assert.ok(q.descuento<=q.evaluacion.maximoPermitido+1e-9&&q.descuento<=10,`${d} % en ${JSON.stringify(lineas)}`);
    for(const l of q.lineas)assert.ok(l.margen>=l.margenMin&&l.descuentoLinea<=10);
    assert.ok(r.ok);
  }
  void w;
});

test('Cada cotización guarda la política y la evaluación usadas, también las versiones anteriores',()=>{
  const w=mundo('normal');
  w.hacer('nuevo_pedido',{lineas:UHT(300),fecha:w.d(3),descuento:3,pago:'CONTADO'},'ejecutivo');
  w.hacer('recotizar',{descuento:4},'ejecutivo');
  const c=w.caso();
  assert.equal(c.cotizacion.evaluacion.politica,'2026-12-v1');
  assert.equal(c.historialCotizaciones.length,1);
  assert.equal(c.historialCotizaciones[0].version,1);assert.equal(c.historialCotizaciones[0].evaluacion.aplicado,3);
});

test('El cliente nunca ve puntajes, márgenes ni datos de otros clientes',()=>{
  const w=mundo('normal');
  w.hacer('nuevo_pedido',{lineas:UHT(300),fecha:w.d(3),descuento:8,pago:'CONTADO'},'cliente');
  const texto=JSON.stringify(vista(w.s,'cliente'));
  assert.ok(!/evaluacion|puntos|margen|HIS-|CLI-SM|CLI-NC|perfil/i.test(texto));
  const interna=vista(w.s,'ejecutivo');
  assert.ok(interna.clientes[0].perfil&&!interna.clientes[0].historial);
});

test('Quién decide: ejecutivo hasta 5 %, Jefatura de ahí al límite institucional',()=>{
  assert.equal(decisorDe(5),'ejecutivo');assert.equal(decisorDe(5.01),'jefatura');assert.equal(decisorDe(10),'jefatura');
});
