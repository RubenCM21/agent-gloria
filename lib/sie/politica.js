// Política comercial de descuentos: un solo lugar para criterios, pesos, intervalos y límites.
// El descuento comercial máximo (%) = puntaje total / PUNTOS_POR_PUNTO_PORCENTUAL, y nunca pasa del límite institucional ni del margen mínimo de cada producto.
// Toda cotización guarda la evaluación que usó, con la versión de la política vigente ese día.
import {dinero,suma,sumarDias,producto,cliente} from './base.js';

export const POLITICA_DESCUENTOS={
  version:'2026-12-v1',
  vigenteDesde:'2026-12-01',
  puntosMaximos:100,
  puntosPorPorcentaje:10,        // 100 puntos = 10 %
  limiteInstitucional:10,        // %
  limiteAgente:5,                // hasta aquí lo aplica el ejecutivo (el agente comercial); de aquí al límite decide Jefatura
  ventanas:{mensualDias:30,frecuenciaDias:90,fidelidadMeses:6},
  variedad:{minimoPctPedido:10},
  // Cada tabla: desde este valor (inclusive) corresponden esos puntos.
  criterios:{
    cantidad:{nombre:'Cantidad del pedido',max:30,tramos:[[0,0],[50,5],[100,10],[150,15],[200,20],[250,25],[300,30]]},
    volumen:{nombre:'Volumen del mes',max:10,tramos:[[0,0],[100,3],[200,6],[300,10]]},
    variedad:{nombre:'Variedad de productos',max:10,tramos:[[0,0],[2,5],[3,10]]},
    frecuencia:{nombre:'Frecuencia de compra',max:15,tramos:[[0,0],[1,5],[3,10],[6,15]]},
    fidelidad:{nombre:'Fidelidad comercial',max:15,tramos:[[0,0],[1,3],[2,6],[3,9],[4,12],[6,15]]},
    financiero:{nombre:'Historial de pagos',max:20,
      vencida:0,puntualidadBaja:{bajoPct:80,puntos:5},nuevo:{minimoCanceladas:3,puntos:10},
      tramos:[[80,10],[95,15],[100,20]]}
  }
};
export const VERSIONES_POLITICA=[POLITICA_DESCUENTOS];
export const politicaVigente=()=>VERSIONES_POLITICA.at(-1);
export const redondear2=n=>Math.round(n*100)/100;
const piso2=n=>Math.floor(n*100+1e-9)/100;
const puntosDe=(tramos,valor)=>tramos.reduce((p,[desde,pts])=>valor>=desde?pts:p,0);

// ---------- Historial del cliente: sale del simulador y de lo que el cliente ya traía en el CRM ----------
const mesDe=f=>f.slice(0,7);
function restaMeses(fecha,meses){const d=new Date(`${fecha.slice(0,7)}-01T00:00:00Z`);d.setUTCMonth(d.getUTCMonth()-meses);return d.toISOString().slice(0,7);}

export function historialCliente(s,idCliente,{excluirCaso=null}={}){
  const cl=cliente(s,idCliente);
  const entregas=[],obligaciones=[];
  // Lo que el CRM ya traía antes de la simulación (pedidos entregados y obligaciones ya cerradas).
  for(const h of cl.historial||[]){
    for(const e of h.entregas)entregas.push({pedido:h.pedido,fecha:e.fecha,cajas:e.cajas});
    for(const o of h.obligaciones||[])obligaciones.push({id:o.id,vence:o.vence,pagada:o.pagada||null});
  }
  // Lo que ocurre en la simulación: solo cuenta lo efectivamente entregado; anulados y rechazados no suman.
  for(const c of s.casos){
    if(c.cliente!==idCliente||c.id===excluirCaso||!c.pedido||c.estado==='ANULADO')continue;
    for(const e of c.entregas||[]){
      if(!['ENTREGADA','ENTREGA_PARCIAL'].includes(e.estado)||!e.pod)continue;
      const cajas=suma(e.pod.lineas,l=>l.recibidas);
      if(cajas>0)entregas.push({pedido:c.id,fecha:e.pod.fecha,cajas});
    }
  }
  for(const f of s.cxc){
    if(f.cliente!==idCliente||f.anticipo)continue;
    obligaciones.push({id:f.id,vence:f.vence,pagada:f.saldo<=0?(f.pagadaEn||f.vence):null,saldo:f.saldo});
  }
  return {entregas,obligaciones};
}

function financiero(s,obligaciones,hoy,cfg){
  const vencidas=obligaciones.filter(o=>!o.pagada&&o.vence<hoy);
  const canceladas=obligaciones.filter(o=>o.pagada);
  const puntuales=canceladas.filter(o=>o.pagada<=o.vence);
  const pct=canceladas.length?Math.floor(puntuales.length/canceladas.length*10000)/100:null;
  const base={canceladas:canceladas.length,puntuales:puntuales.length,vencidas:vencidas.length,puntualidad:pct};
  if(vencidas.length)return {...base,puntos:cfg.vencida,detalle:`${vencidas.length} ${vencidas.length===1?'obligación vencida':'obligaciones vencidas'}`};
  if(pct!==null&&pct<cfg.puntualidadBaja.bajoPct)return {...base,puntos:cfg.puntualidadBaja.puntos,detalle:`Puntualidad ${pct} %`};
  if(canceladas.length<cfg.nuevo.minimoCanceladas)return {...base,puntos:cfg.nuevo.puntos,detalle:canceladas.length?`${canceladas.length} ${canceladas.length===1?'obligación cancelada':'obligaciones canceladas'}, todas al día`:'Cliente nuevo, sin deuda vencida'};
  return {...base,puntos:puntosDe(cfg.tramos,pct),detalle:`Puntualidad ${pct} % en ${canceladas.length} obligaciones`};
}

// Descuento máximo por margen de un producto: D = 100 × [1 − costo / (precio × (1 − margen mínimo))], validado ya redondeado.
export function topeMargen(p){
  const crudo=100*(1-p.costo/(p.precio*(1-p.margenMin/100)));
  if(!(crudo>0))return 0;
  let d=piso2(crudo);
  const margen=x=>{const neto=dinero(p.precio*(1-x/100));return (neto-p.costo)/neto*100;};
  while(d>0&&margen(d)<p.margenMin-1e-9)d=redondear2(d-0.01);
  return Math.max(0,d);
}
export const margenSinDescuento=p=>(p.precio-p.costo)/p.precio*100;

// ---------- Evaluación ----------
export function evaluarDescuento(s,{cliente:idCliente,lineas,excluirCaso=null,solicitado=null}){
  const pol=politicaVigente(),hoy=s.hoy,cl=cliente(s,idCliente),k=pol.criterios;
  const h=historialCliente(s,idCliente,{excluirCaso});
  const cajas=suma(lineas,l=>l.cajas);
  const diferentes=lineas.filter(l=>cajas>0&&l.cajas/cajas*100>=pol.variedad.minimoPctPedido).length;
  const desdeMes=sumarDias(hoy,-pol.ventanas.mensualDias),desdeFrec=sumarDias(hoy,-pol.ventanas.frecuenciaDias);
  const delMes=suma(h.entregas.filter(e=>e.fecha>desdeMes&&e.fecha<=hoy),e=>e.cajas);
  const pedidos=new Set(h.entregas.filter(e=>e.fecha>desdeFrec&&e.fecha<=hoy).map(e=>e.pedido)).size;
  const primerMes=restaMeses(hoy,pol.ventanas.fidelidadMeses-1);
  const meses=new Set(h.entregas.filter(e=>e.fecha<=hoy&&mesDe(e.fecha)>=primerMes).map(e=>mesDe(e.fecha))).size;
  const fin=financiero(s,h.obligaciones,hoy,k.financiero);
  const criterios=[
    {id:'cantidad',nombre:k.cantidad.nombre,max:k.cantidad.max,valor:cajas,puntos:puntosDe(k.cantidad.tramos,cajas),detalle:`${cajas} cajas en este pedido`},
    {id:'volumen',nombre:k.volumen.nombre,max:k.volumen.max,valor:delMes+cajas,puntos:puntosDe(k.volumen.tramos,delMes+cajas),detalle:`${delMes+cajas} cajas entre lo entregado en ${pol.ventanas.mensualDias} días y este pedido`},
    {id:'variedad',nombre:k.variedad.nombre,max:k.variedad.max,valor:diferentes,puntos:puntosDe(k.variedad.tramos,diferentes),detalle:`${diferentes} ${diferentes===1?'producto':'productos'} con al menos ${pol.variedad.minimoPctPedido} % del pedido`},
    {id:'frecuencia',nombre:k.frecuencia.nombre,max:k.frecuencia.max,valor:pedidos,puntos:puntosDe(k.frecuencia.tramos,pedidos),detalle:`${pedidos} ${pedidos===1?'pedido entregado':'pedidos entregados'} en ${pol.ventanas.frecuenciaDias} días`},
    {id:'fidelidad',nombre:k.fidelidad.nombre,max:k.fidelidad.max,valor:meses,puntos:puntosDe(k.fidelidad.tramos,meses),detalle:`${meses} de los últimos ${pol.ventanas.fidelidadMeses} meses con compras`},
    {id:'financiero',nombre:k.financiero.nombre,max:k.financiero.max,valor:fin.puntualidad,puntos:fin.puntos,detalle:fin.detalle}
  ];
  const puntos=Math.min(pol.puntosMaximos,suma(criterios,c=>c.puntos));
  const comercial=redondear2(puntos/pol.puntosPorPorcentaje);
  const techo=Math.min(comercial,pol.limiteInstitucional);
  const productos=lineas.map(l=>{
    const p=producto(s,l.producto),tope=topeMargen(p);
    return {producto:l.producto,cajas:l.cajas,margenOriginal:redondear2(margenSinDescuento(p)),margenMinimo:p.margenMin,topeMargen:tope,
      viable:margenSinDescuento(p)>=p.margenMin,maximo:Math.min(techo,tope)};
  });
  return {politica:pol.version,fecha:hoy,cliente:idCliente,segmento:cl.segmento,cajas,
    historial:{entregadoMes:delMes,pedidos90:pedidos,meses6:meses,...fin},
    criterios,puntos,descuentoComercial:comercial,limiteInstitucional:pol.limiteInstitucional,limiteAgente:pol.limiteAgente,
    maximoPermitido:redondear2(Math.max(0,...productos.map(x=>x.maximo))),productos,solicitado};
}

// Quién decide un porcentaje: el ejecutivo hasta su límite; Jefatura Comercial de ahí al límite institucional.
export const decisorDe=(porcentaje,pol=politicaVigente())=>porcentaje>pol.limiteAgente?'jefatura':'ejecutivo';

// Los descuentos se ofrecen de 0.5 en 0.5. El máximo que calcula el agente se baja al paso anterior: nunca se ofrece más de lo calculado.
export const PASO_DESCUENTO=0.5;
export const enPasos=x=>Math.floor(Math.max(0,x)/PASO_DESCUENTO+1e-9)*PASO_DESCUENTO;
// Quién responde una solicitud de descuento: lo decide el máximo calculado para ese cliente y pedido, no lo que pide el cliente.
// Con un máximo de 5 % o menos responde el ejecutivo; con más de 5 % responde Jefatura (su piso es 5.5 %).
export const quienResponde=(maximo,pol=politicaVigente())=>enPasos(maximo)>pol.limiteAgente?'jefatura':'ejecutivo';
export function rangoOferta(maximo,rol,pol=politicaVigente()){
  const tope=enPasos(maximo);
  return rol==='jefatura'?{min:Math.min(tope,pol.limiteAgente+PASO_DESCUENTO),max:tope}:{min:0,max:Math.min(tope,pol.limiteAgente)};
}

// Rentabilidad estimada del pedido ya con descuento (margen bruto sobre ventas).
export function rentabilidad(s,detalle){
  const venta=suma(detalle,l=>l.subtotal),utilidad=suma(detalle,l=>dinero((l.neto-producto(s,l.producto).costo)*l.cajas));
  return {venta:dinero(venta),utilidad:dinero(utilidad),pct:venta?redondear2(utilidad/venta*100):0};
}

// Lo que el CRM sabe del cliente para la política: historial y lo que ese historial ya aporta al puntaje.
export function perfilCliente(s,idCliente){
  const ev=evaluarDescuento(s,{cliente:idCliente,lineas:[]});
  return {...ev.historial,criterios:ev.criterios.filter(c=>['frecuencia','fidelidad','financiero'].includes(c.id)).map(({id,nombre,puntos,max,detalle})=>({id,nombre,puntos,max,detalle}))};
}
