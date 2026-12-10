// Vista de Finanzas Operativas y Gerenciales. Solo lee el estado: cada cifra sale de facturas, cobros, compras y asientos reales.
// Lo que no tiene datos se muestra como «ND»; nada se inventa ni se completa con promedios supuestos.
import {suma,dinero,sumarDias,fd} from './base.js';
import {estadosFinancieros,proyeccionCaja,presupuesto} from './contabilidad.js';
import {exposicion,diasCobro} from './finanzas.js';
import {vistaFinanzasCompleta} from './fin_vista2.js';

const dias=(a,b)=>Math.round((Date.parse(b+'T12:00:00Z')-Date.parse(a+'T12:00:00Z'))/864e5);
const redondeo=(x,n=1)=>x===null||x===undefined||!Number.isFinite(x)?null:Math.round(x*10**n)/10**n;
const TRAMOS=[['alDia','Al día',d=>d<=0],['t1','1–30 días',d=>d>=1&&d<=30],['t2','31–60 días',d=>d>=31&&d<=60],['t3','61–90 días',d=>d>=61&&d<=90],['t4','Más de 90 días',d=>d>90]];
export const aging=(s,facturas)=>{
  const o=Object.fromEntries(TRAMOS.map(([k])=>[k,0]));
  for(const f of facturas){const d=dias(f.vence,s.hoy);const t=TRAMOS.find(x=>x[2](d));if(t)o[t[0]]=dinero(o[t[0]]+f.saldo);}
  return o;
};

// Comportamiento real de pago: días de atraso (negativo = pagó antes) de cada obligación ya pagada, de las facturas del sistema y del historial.
function conducta(s,cl){
  const pagos=[];
  for(const f of s.cxc.filter(x=>x.cliente===cl.id&&x.saldo<=0.004&&x.pagadaEn&&!x.anticipo))pagos.push(dias(f.vence,f.pagadaEn));
  for(const h of cl.historial||[])for(const o of h.obligaciones||[])if(o.pagada)pagos.push(dias(o.vence,o.pagada));
  const parciales=s.movimientos.filter(m=>m.tipo==='INGRESO'&&s.cxc.some(f=>f.id===m.doc&&f.cliente===cl.id&&!f.anticipo)).length;
  if(!pagos.length)return {n:0,promedio:null,aTiempo:null,peor:null,pagosAplicados:parciales};
  return {n:pagos.length,promedio:redondeo(pagos.reduce((a,b)=>a+b,0)/pagos.length),aTiempo:redondeo(pagos.filter(d=>d<=0).length/pagos.length*100,0),peor:Math.max(...pagos),pagosAplicados:parciales};
}
export function clientes(s){
  return s.clientes.map(cl=>{
    const fs=s.cxc.filter(f=>f.cliente===cl.id&&f.saldo>0.004&&!f.anticipo),x=exposicion(s,cl.id),con=conducta(s,cl);
    const venc=fs.filter(f=>f.vence<s.hoy),v=dinero(suma(venc,f=>f.saldo));
    const riesgo=v>0&&dias(venc.map(f=>f.vence).sort()[0],s.hoy)>30||con.promedio!==null&&con.promedio>7?'ALTO':v>0||(con.promedio!==null&&con.promedio>2)||x.disponible<0?'MEDIO':'BAJO';
    return {id:cl.id,nombre:cl.nombre,segmento:cl.segmento,linea:cl.linea,plazo:cl.plazo,estado:cl.estado,deuda:x.deuda,comprometido:x.comprometido,disponible:x.disponible,
      uso:cl.linea?redondeo(Math.max(0,x.deuda+x.comprometido)/cl.linea*100,0):null,vencido:v,aging:aging(s,fs),conducta:con,riesgo,
      facturas:fs.sort((a,b)=>a.vence.localeCompare(b.vence)).slice(0,8).map(f=>({id:f.id,emitida:f.emitida,vence:f.vence,saldo:f.saldo,estado:f.estado,diasVencida:Math.max(0,dias(f.vence,s.hoy))}))};
  });
}
export function proveedores(s){
  const con=s.compras.filter(c=>c.estado!=='ANULADA'),fact=con.filter(c=>c.factura);
  const prog=fact.filter(c=>['APROBADA','BLOQUEADA'].includes(c.factura.estado)).map(c=>({ref:c.factura.id,compra:c.id,proveedor:(c.proveedorNombre||'').replace(/ \(ficticio[^)]*\)/,''),vence:c.factura.vence,monto:c.factura.total,estado:c.factura.estado,
    accion:c.factura.estado==='BLOQUEADA'?'Retenida: no coincide con la orden y la recepción':c.factura.total>s.politicas.pagoAutomaticoMax&&!c.factura.autorizado?'Espera autorización de Gerencia (supera el límite delegado)':'Se paga sola el día de su vencimiento'})).sort((a,b)=>a.vence.localeCompare(b.vence));
  const compromisos=con.filter(c=>['ENVIADA','PARCIAL'].includes(c.estado)&&!c.factura).map(c=>({ref:c.id,proveedor:(c.proveedorNombre||'').replace(/ \(ficticio[^)]*\)/,''),eta:c.eta,monto:dinero(c.subtotal*1.18)}));
  const pagadas=fact.filter(c=>c.pago).map(c=>({ref:c.pago.ref,factura:c.factura.id,proveedor:(c.proveedorNombre||'').replace(/ \(ficticio[^)]*\)/,''),fecha:c.pago.fecha,monto:c.pago.monto,vencia:c.factura.vence})).sort((a,b)=>b.fecha.localeCompare(a.fecha)).slice(0,10);
  const porPagar=dinero(suma(prog,x=>x.monto));
  return {programacion:prog,compromisos,pagadas,porPagar,comprometido:dinero(suma(compromisos,x=>x.monto)),aging:aging(s,prog.map(x=>({vence:x.vence,saldo:x.monto})))};
}
export function rentabilidad(s){
  const ventas=s.cxc.filter(f=>f.caso&&!f.anticipo);
  const productos=s.productos.map(p=>{
    const ls=ventas.flatMap(f=>f.lineas.filter(l=>l.producto===p.id));
    const cajas=suma(ls,l=>l.cajas),v=dinero(suma(ls,l=>l.subtotal)),c=dinero(suma(ls,l=>l.costo));
    return {id:p.id,nombre:p.nombre,corto:p.corto,precioLista:p.precio,costoEstandar:p.costo,margenUnitario:dinero(p.precio-p.costo),margenLista:redondeo((p.precio-p.costo)/p.precio*100),
      cajas,ventas:v,costoVentas:c,utilidad:dinero(v-c),margenReal:v?redondeo((v-c)/v*100):null,descuentoMedio:cajas?redondeo((1-v/suma(ls,l=>l.cajas*p.precio))*100):null};
  }).sort((a,b)=>b.utilidad-a.utilidad);
  const clientesR=s.clientes.map(cl=>{
    const fs=ventas.filter(f=>f.cliente===cl.id),v=dinero(suma(fs,f=>f.subtotal)),c=dinero(suma(fs,f=>suma(f.lineas,l=>l.costo)));
    return {id:cl.id,nombre:cl.nombre,facturas:fs.length,ventas:v,utilidad:dinero(v-c),margen:v?redondeo((v-c)/v*100):null};
  }).sort((a,b)=>b.utilidad-a.utilidad);
  return {productos,clientes:clientesR,ventasTotales:dinero(suma(productos,p=>p.ventas)),utilidadTotal:dinero(suma(productos,p=>p.utilidad))};
}
function indicadoresFin(s,E,prov){
  const A=E.situacion,saldo=c=>E.mayor.find(x=>x.cuenta===c)?.saldo||0;
  const activoCorr=dinero(saldo(10)+saldo(12)+saldo(21)+saldo(24)+A.creditoFiscal),pasivoCorr=A.totalPasivo;
  const ventas=E.resultados.ventas,costo=E.resultados.costoVentas;
  const dc=diasCobro(s);
  const periodo=Math.max(1,dias(s.apertura?.fecha||s.d0,s.hoy));
  const compras=dinero(suma(s.compras.filter(c=>c.factura&&c.estado!=='ANULADA'),c=>c.factura.base||0));
  const dso=ventas>0?redondeo(saldo(12)/ventas*periodo):null;
  const dpo=compras>0?redondeo(saldo(42)/compras*periodo):null;
  const dio=costo>0?redondeo((saldo(21)+saldo(24))/costo*periodo):null;
  const nd='ND';
  return [
    {id:'liquidez',nombre:'Liquidez corriente',valor:pasivoCorr>0?redondeo(activoCorr/pasivoCorr,2):nd,formula:'Activo corriente ÷ pasivo corriente',fuente:'Balance derivado del libro'},
    {id:'capital',nombre:'Capital de trabajo',valor:dinero(activoCorr-pasivoCorr),formula:'Activo corriente − pasivo corriente',fuente:'Balance derivado del libro',moneda:true},
    {id:'prueba',nombre:'Prueba ácida',valor:pasivoCorr>0?redondeo((saldo(10)+saldo(12)+A.creditoFiscal)/pasivoCorr,2):nd,formula:'(Caja + por cobrar) ÷ pasivo corriente',fuente:'Balance derivado del libro'},
    {id:'margenbruto',nombre:'Margen bruto',valor:E.resultados.margenBruto===null?nd:`${E.resultados.margenBruto} %`,formula:'(Ventas − costo de ventas) ÷ ventas',fuente:'Estado de resultados'},
    {id:'dso',nombre:'Días de cobro (DSO)',valor:dso===null?nd:`${dso} d`,formula:`Por cobrar ÷ ventas × ${periodo} días del periodo`,fuente:'Cuentas por cobrar'},
    {id:'dpo',nombre:'Días de pago (DPO)',valor:dpo===null?nd:`${dpo} d`,formula:`Por pagar ÷ compras × ${periodo} días del periodo`,fuente:'Cuentas por pagar'},
    {id:'dio',nombre:'Días de inventario (DIO)',valor:dio===null?nd:`${dio} d`,formula:`Inventarios ÷ costo de ventas × ${periodo} días del periodo`,fuente:'Libro mayor'},
    {id:'ciclo',nombre:'Ciclo de conversión de efectivo',valor:dso!==null&&dpo!==null&&dio!==null?`${redondeo(dso+dio-dpo)} d`:nd,formula:'DSO + DIO − DPO',fuente:'Calculado de los tres anteriores'},
    {id:'vencida',nombre:'Cartera vencida',valor:dc.vencido,moneda:true,formula:'Saldo de facturas con fecha de vencimiento pasada',fuente:'Cuentas por cobrar',tono:dc.vencido>0?'mal':'bien'}
  ];
}
export function escenarios(s){
  const def=[['base','Escenario base',{}],['cobros','Los clientes pagan 10 días más tarde',{retrasoCobros:10}],['costos','Los pagos a proveedores suben 8 %',{factorPagos:1.08}],['ambos','Cobros 10 días tarde y pagos +8 %',{retrasoCobros:10,factorPagos:1.08}]];
  return def.map(([id,nombre,op])=>{
    const p=proyeccionCaja(s,{dias:35,...op}),min=Math.min(...p.semanas.map(x=>x.final));
    return {id,nombre,cajaInicial:p.cajaHoy,final:p.semanas.at(-1)?.final??p.cajaHoy,minimo:dinero(min),deficit:p.deficit,semanas:p.semanas.map(x=>({desde:x.desde,cobros:x.cobros,pagos:x.pagos,final:x.final,deficit:x.deficit}))};
  });
}
// Decisiones que Finanzas toma sola (el pago de proveedores dentro de su política, la mora, el cierre) y alertas que requieren mirar algo.
export function alertas(s,E,cl,pr,esc){
  const a=[];
  const venc=cl.filter(c=>c.vencido>0);
  for(const c of venc)a.push({tipo:'mora',nivel:c.riesgo==='ALTO'?'alta':'media',texto:`${c.nombre} tiene S/ ${c.vencido.toFixed(2)} vencidos (riesgo ${c.riesgo.toLowerCase()}). Créditos limita sus nuevos pedidos a crédito.`});
  if(esc[0].deficit)a.push({tipo:'liquidez',nivel:'alta',texto:`La caja proyectada queda negativa (mínimo S/ ${esc[0].minimo.toFixed(2)}) en el escenario base.`});
  else if(esc[1].deficit)a.push({tipo:'liquidez',nivel:'media',texto:'Si los clientes pagan 10 días más tarde, la caja proyectada queda negativa.'});
  const bloq=pr.programacion.filter(x=>x.estado==='BLOQUEADA');if(bloq.length)a.push({tipo:'proveedor',nivel:'media',texto:`${bloq.length} factura(s) de proveedor retenida(s) por diferencias con la orden o la recepción.`});
  const exceso=pr.programacion.filter(x=>x.accion.startsWith('Espera'));if(exceso.length)a.push({tipo:'autorizacion',nivel:'media',texto:`${exceso.length} pago(s) sobre el límite delegado esperan a Gerencia.`});
  if(!E.cuadra.libro||!E.cuadra.balance||!E.cuadra.caja)a.push({tipo:'contable',nivel:'alta',texto:'El libro, el balance o la caja no cuadran.'});
  const P=presupuesto(s);for(const c of P?.centros||[])if(c.alerta)a.push({tipo:'presupuesto',nivel:c.alerta==='CRITICA'?'alta':'media',texto:`${c.nombre}: ${c.uso} % del presupuesto usado.`});
  return a;
}

export function vistaFinanzas(s){
  const E=estadosFinancieros(s),dc=diasCobro(s),cl=clientes(s),pr=proveedores(s),esc=escenarios(s),rent=rentabilidad(s);
  const caja=E.mayor.find(c=>c.cuenta===10)?.saldo||0;
  const anticipos=s.cxc.filter(f=>f.anticipo&&f.saldo>0.004);
  const decisiones=s.eventos.filter(e=>e.agente==='A6'&&['autoriza','ejecuta'].includes(e.nivel)).slice(-12).reverse().map(e=>({fecha:e.fecha,titulo:e.titulo,detalle:e.detalle,regla:e.regla,actor:e.actor||null}));
  const agingTotal=aging(s,s.cxc.filter(f=>f.saldo>0.004&&!f.anticipo));
  const A=s.actividad;
  return {
    resumen:{caja,porCobrar:dc.porCobrar,vencido:dc.vencido,anticipos:dinero(suma(anticipos,f=>f.saldo)),porPagar:pr.porPagar,comprometido:pr.comprometido,
      minimoProyectado:esc[0].minimo,deficit:esc[0].deficit,alertas:alertas(s,E,cl,pr,esc),decisiones,cuadra:E.cuadra,
      cobrosAutomaticos:A?{programados:Object.keys(A.pendientes||{}).length,cobros:A.cont.cobros,activos:!!A.activo}:null},
    clientes:cl,aging:{total:agingTotal,tramos:TRAMOS.map(([k,n])=>({id:k,nombre:n}))},proveedores:pr,
    completa:vistaFinanzasCompleta(s),
    rentabilidad:rent,indicadores:indicadoresFin(s,E,pr),escenarios:esc,presupuesto:presupuesto(s),
    reemplazos:(s.mant?.reemplazos||[]).slice(-6).reverse().map(r=>({id:r.id,activo:r.activo||r.equipo||null,estado:r.estado,decision:r.decision||null,motivo:r.motivo||r.resumen||null,costoReparar:r.costoReparar??null,costoReemplazo:r.costoReemplazo??null}))
  };
}
