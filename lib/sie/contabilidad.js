// Contabilidad de partida doble, inspirada en el PCGE (simplificada; no es contabilidad tributaria completa).
// El libro mayor se DERIVA del estado empresarial (facturas, cobros, pagos, compras, producción) en orden cronológico:
// por eso nunca queda desfasado de las operaciones, y cada asiento se rechaza si el debe no es igual al haber.
// Nada aquí escribe en el estado: solo lee. Una reversión sería un asiento relacionado, no una edición.
import {dinero,suma,soles,sumarDias,producto,exigir} from './base.js';

export const CUENTAS={
  10:{nombre:'Efectivo y equivalentes de efectivo',tipo:'ACTIVO'},
  12:{nombre:'Cuentas por cobrar comerciales',tipo:'ACTIVO'},
  21:{nombre:'Productos terminados',tipo:'ACTIVO'},
  24:{nombre:'Materias primas y auxiliares',tipo:'ACTIVO'},
  40:{nombre:'Tributos por pagar (IGV)',tipo:'PASIVO'},
  42:{nombre:'Cuentas por pagar comerciales',tipo:'PASIVO'},
  46:{nombre:'Anticipos de clientes',tipo:'PASIVO'},
  50:{nombre:'Capital',tipo:'PATRIMONIO'},
  63:{nombre:'Servicios prestados por terceros',tipo:'GASTO'},
  69:{nombre:'Costo de ventas',tipo:'GASTO'},
  70:{nombre:'Ventas',tipo:'INGRESO'},
  79:{nombre:'Cargas imputables a cuentas de costos',tipo:'INGRESO'},
  // Cuentas que solo usa Finanzas completa (sesiones con s.fin): activos fijos, personal, gastos de gestión, depreciación e impuesto a la renta.
  33:{nombre:'Maquinaria y equipo',tipo:'ACTIVO'},
  39:{nombre:'Depreciación acumulada',tipo:'ACTIVO'},
  41:{nombre:'Remuneraciones por pagar',tipo:'PASIVO'},
  62:{nombre:'Cargas de personal',tipo:'GASTO'},
  65:{nombre:'Otros gastos de gestión',tipo:'GASTO'},
  68:{nombre:'Depreciación del ejercicio',tipo:'GASTO'},
  88:{nombre:'Impuesto a la renta',tipo:'GASTO'}
};
// Asientos adicionales de otros módulos (Finanzas completa): se registran al cargar y solo aportan si la sesión los activó.
const EXTRA=[];
export const ganchoAsientos=f=>{EXTRA.push(f);};

// Un asiento es válido solo si cuadra al céntimo y usa cuentas del plan.
export function asiento({fecha,fuente,ref,glosa,lineas}){
  const l=lineas.filter(x=>Math.abs(x.debe||0)+Math.abs(x.haber||0)>0).map(x=>({cuenta:x.cuenta,debe:dinero(x.debe||0),haber:dinero(x.haber||0)}));
  for(const x of l)exigir(CUENTAS[x.cuenta],`Cuenta ${x.cuenta} fuera del plan de cuentas.`);
  const D=dinero(suma(l,x=>x.debe)),H=dinero(suma(l,x=>x.haber));
  exigir(l.length>=2&&D===H,`El asiento ${ref} no cuadra: debe ${soles(D)} y haber ${soles(H)}.`,{regla:'El total del debe es igual al total del haber'});
  return {fecha,fuente,ref,glosa,lineas:l,total:D};
}

// Venta a crédito con la regla de reconocimiento de la teoría S14: ingreso y costo al transferir el control; el cobro viene después.
export const asientosVenta=({fecha,ref,subtotal,igv=0,costo,anticipo=0})=>[
  asiento({fecha,fuente:'Factura',ref,glosa:'Transferencia de control y factura',lineas:[
    {cuenta:12,debe:dinero(subtotal+igv-anticipo)},{cuenta:46,debe:anticipo},{cuenta:70,haber:subtotal},{cuenta:40,haber:igv}]}),
  asiento({fecha,fuente:'Costo',ref,glosa:'Costo de lo entregado',lineas:[{cuenta:69,debe:costo},{cuenta:21,haber:costo}]})
];

export function libroMayor(s){
  const ap=s.apertura;
  const L=[];
  if(ap)L.push(asiento({fecha:ap.fecha,fuente:'Apertura',ref:'APERTURA',glosa:ap.nota,lineas:[
    {cuenta:10,debe:ap.caja},{cuenta:12,debe:ap.cxc},{cuenta:24,debe:ap.materiales},{cuenta:21,debe:ap.productos},{cuenta:40,haber:ap.igvPorPagar},{cuenta:50,haber:ap.capital}]}));
  const mat=id=>s.materiales.find(m=>m.id===id);
  const costoCaja=id=>producto(s,id).costo;
  // Producción: el producto terminado entra a costo estándar; los materiales consumidos salen a su precio y el resto son cargas imputables.
  for(const l of s.lotes.filter(x=>x.consumos&&x.cajas>0)){   // un lote aún en proceso (sin cajas terminadas) no genera asiento todavía
    const total=dinero(l.cajas*costoCaja(l.producto)),mats=dinero(suma(l.consumos,c=>c.cantidad*(mat(c.material)?.precio||0)));
    L.push(asiento({fecha:l.producido,fuente:'Producción',ref:l.id,glosa:`Lote ${l.id}: ${l.cajas} cajas a costo estándar`,lineas:[{cuenta:21,debe:total},{cuenta:24,haber:Math.min(mats,total)},{cuenta:79,haber:dinero(total-Math.min(mats,total))}]}));
  }
  // Compras: la recepción aceptada entra al inventario; la factura aprobada reconoce la deuda y el IGV; el pago la cancela.
  for(const c of s.compras){
    (c.recepciones||[]).forEach((r,i)=>{const v=dinero(r.aceptada*c.precio);
      if(v>0)L.push(asiento({fecha:r.fecha,fuente:'Recepción',ref:`${c.id}-R${i+1}`,glosa:`Recepción aceptada de ${c.id}: ${r.aceptada} de ${r.recibida} recibidas`,lineas:[{cuenta:24,debe:v},{cuenta:42,haber:v}]}));});
    const f=c.factura;
    if(f&&['APROBADA','PAGADA'].includes(f.estado)){
      L.push(asiento({fecha:f.fecha,fuente:'Factura de proveedor',ref:f.id,glosa:`Factura ${f.id} cotejada a tres vías`,lineas:[{cuenta:42,debe:f.base},{cuenta:40,debe:f.igv},{cuenta:42,haber:f.total}]}));
    }
    if(c.pago)L.push(asiento({fecha:c.pago.fecha,fuente:'Pago',ref:c.pago.ref,glosa:`Pago de ${f.id}`,lineas:[{cuenta:42,debe:c.pago.monto},{cuenta:10,haber:c.pago.monto}]}));
  }
  // Mermas del almacén (producto dañado, diferencias de inventario): salen del producto terminado a costo estándar y van a costo de ventas.
  for(const m of s.mermas||[])L.push(asiento({fecha:m.fecha,fuente:'Merma',ref:m.id,glosa:m.motivo,lineas:[{cuenta:69,debe:m.costo},{cuenta:21,haber:m.costo}]}));
  // Servicios de terceros contratados por contingencias: gasto con IGV, deuda y, al pagar, salida de caja.
  for(const g of s.contingencias||[]){
    L.push(asiento({fecha:g.fecha,fuente:'Servicio de terceros',ref:g.id,glosa:`${g.nombre}: ${g.motivo}`,lineas:[{cuenta:63,debe:g.base},{cuenta:40,debe:g.igv},{cuenta:42,haber:g.total}]}));
    if(g.pago)L.push(asiento({fecha:g.pago.fecha,fuente:'Pago',ref:g.pago.ref,glosa:`Pago de ${g.id}`,lineas:[{cuenta:42,debe:g.pago.monto},{cuenta:10,haber:g.pago.monto}]}));
  }
  // Ventas, anticipos y cobros.
  for(const f of s.cxc){
    // El comprobante de anticipo (se asienta al cobrarse) y las facturas históricas de apertura no generan asiento de venta.
    if(f.anticipo||!f.caso)continue;
    const costo=dinero(suma(f.lineas,x=>x.costo));
    L.push(...asientosVenta({fecha:f.emitida,ref:f.id,subtotal:f.subtotal,igv:f.igv,costo,anticipo:f.anticipoAplicado||0}));
  }
  for(const m of s.movimientos){
    const f=s.cxc.find(x=>x.id===m.doc);
    if(m.tipo==='INGRESO')L.push(asiento({fecha:m.fecha,fuente:'Cobro',ref:m.ref,glosa:`Cobro aplicado a ${m.doc}`,lineas:[{cuenta:10,debe:m.importe},{cuenta:f?.anticipo?46:12,haber:m.importe}]}));
  }
  for(const f of EXTRA)L.push(...f(s));
  L.sort((a,b)=>a.fecha<b.fecha?-1:a.fecha>b.fecha?1:0);   // estable: dentro de un día se conserva el orden de generación
  L.forEach((a,i)=>{a.id=`ASI-${String(i+1).padStart(4,'0')}`;});
  return L;
}

export function mayor(libro){
  const m={};
  for(const a of libro)for(const l of a.lineas){const c=m[l.cuenta]||(m[l.cuenta]={cuenta:Number(l.cuenta),nombre:CUENTAS[l.cuenta].nombre,tipo:CUENTAS[l.cuenta].tipo,debe:0,haber:0});c.debe=dinero(c.debe+l.debe);c.haber=dinero(c.haber+l.haber);}
  for(const c of Object.values(m))c.saldo=['ACTIVO','GASTO'].includes(c.tipo)?dinero(c.debe-c.haber):dinero(c.haber-c.debe);
  return m;
}

export function estadosFinancieros(s,{hasta=null}={}){
  const libro=hasta?libroMayor(s).filter(a=>a.fecha<=hasta):libroMayor(s),M=mayor(libro),saldo=c=>M[c]?.saldo||0;
  const ventas=saldo(70),costo=saldo(69),otros=saldo(79);
  const utilidadBruta=dinero(ventas-costo);
  // 79 es una cuenta de absorción de costos de conversión: se compensa con la parte del costo que no son materiales.
  const gastos=dinero(suma(Object.values(M).filter(c=>c.tipo==='GASTO'&&c.cuenta!==69),c=>c.saldo));
  const resultado=dinero(utilidadBruta+otros-gastos);
  const igvNeto=saldo(40);
  const activos=[10,12,21,24,33,39].filter(c=>c<=24||M[c]).map(c=>({cuenta:c,v:saldo(c)}));
  const creditoFiscal=igvNeto<0?dinero(-igvNeto):0,igvPorPagar=igvNeto>0?igvNeto:0;
  const totalActivo=dinero(suma(activos,x=>x.v)+creditoFiscal);
  const pasivos=[{cuenta:42,v:saldo(42)},{cuenta:46,v:saldo(46)},{cuenta:40,v:igvPorPagar},...(M[41]?[{cuenta:41,v:saldo(41)}]:[])];
  const totalPasivo=dinero(suma(pasivos,x=>x.v));
  const patrimonio=dinero(saldo(50)+resultado);
  const movs=hasta?s.movimientos.filter(m=>m.fecha<=hasta):s.movimientos;
  const caja0=s.apertura?.caja||0,cobros=dinero(suma(movs.filter(m=>m.tipo==='INGRESO'),m=>m.importe)),pagos=dinero(suma(movs.filter(m=>m.tipo==='EGRESO'),m=>m.importe));
  const hayVentas=ventas>0||s.cxc.some(f=>f.caso);
  return {
    libro,mayor:Object.values(M).sort((a,b)=>a.cuenta-b.cuenta),
    resultados:{ventas,costoVentas:costo,utilidadBruta,margenBruto:ventas?Math.round(utilidadBruta/ventas*1000)/10:null,cargasImputadas:otros,gastosOperativos:(s.contingencias||[]).length||s.fin?gastos:null,resultado,
      nota:'Venta neta sin IGV. Los gastos operativos no tienen partidas registradas: se muestran como ND y no se inventan.'},
    situacion:{activos,creditoFiscal,totalActivo,pasivos,totalPasivo,capital:saldo(50),resultadoPeriodo:resultado,patrimonio,totalPasivoPatrimonio:dinero(totalPasivo+patrimonio),cuadra:totalActivo===dinero(totalPasivo+patrimonio)},
    flujo:{inicial:caja0,cobros,pagos,operacion:dinero(cobros-pagos),inversion:0,financiacion:0,variacion:dinero(cobros-pagos),final:dinero(caja0+cobros-pagos),cuadra:dinero(caja0+cobros-pagos)===saldo(10),
      nota:'Solo cobros y pagos efectivamente registrados; la proyección va aparte.'},
    patrimonio:{inicial:s.apertura?.capital||0,resultado,aportes:0,dividendos:0,final:patrimonio},
    cuadra:{libro:libro.every(a=>dinero(suma(a.lineas,l=>l.debe))===dinero(suma(a.lineas,l=>l.haber))),balance:totalActivo===dinero(totalPasivo+patrimonio),caja:dinero(caja0+cobros-pagos)===saldo(10)},
    hayVentas
  };
}

// Proyección de caja: lo cobrado y pagado ya está en el libro; aquí solo lo que vence. No genera asientos.
export function proyeccionCaja(s,{dias=35,retrasoCobros=0,factorPagos=1}={}){
  const caja=estadosFinancieros(s).mayor.find(c=>c.cuenta===10)?.saldo||0;
  const sem=[];let saldo=caja;
  const entradas=s.cxc.filter(f=>f.saldo>0&&!f.anticipo).map(f=>({fecha:sumarDias(f.vence<s.hoy?sumarDias(s.hoy,1):f.vence,retrasoCobros),monto:f.saldo,tipo:'cobro',ref:f.id,vencida:f.vence<s.hoy}));
  const salidas=[];
  for(const c of s.compras){
    if(c.factura?.estado==='APROBADA')salidas.push({fecha:c.factura.vence<s.hoy?s.hoy:c.factura.vence,monto:dinero(c.factura.total*factorPagos),tipo:'pago',ref:c.factura.id});
    else if(['ENVIADA','PARCIAL'].includes(c.estado)&&!c.factura)salidas.push({fecha:sumarDias(c.eta,15),monto:dinero(c.subtotal*1.18*factorPagos),tipo:'compromiso',ref:c.id});
  }
  for(let i=0;i*7<dias;i++){
    const d0=sumarDias(s.hoy,i*7),d1=sumarDias(s.hoy,i*7+6);
    const cob=dinero(suma(entradas.filter(e=>e.fecha>=d0&&e.fecha<=d1),e=>e.monto)),pag=dinero(suma(salidas.filter(e=>e.fecha>=d0&&e.fecha<=d1),e=>e.monto));
    const ini=saldo;saldo=dinero(saldo+cob-pag);
    sem.push({desde:d0,hasta:d1,inicial:dinero(ini),cobros:cob,pagos:pag,final:saldo,deficit:saldo<0});
  }
  return {cajaHoy:caja,semanas:sem,deficit:sem.some(x=>x.deficit),
    riesgo:entradas.filter(e=>e.vencida).map(e=>`${e.ref} está vencida: se proyecta su cobro, pero es un riesgo.`),
    nota:'Es una proyección, no un hecho: no modifica caja ni deuda.'};
}

// Presupuesto: autorizado − ejecutado − comprometido. Un gasto que pasa de ejecutado a comprometido no se cuenta dos veces.
export function presupuesto(s){
  const P=s.presupuesto;if(!P)return null;
  const compras=s.compras.filter(c=>c.estado!=='ANULADA');
  const ejecutadoABA=dinero(suma(compras,c=>(c.aceptada||0)*c.precio));
  const comprometidoABA=dinero(suma(compras.filter(c=>['PROPUESTA','ENVIADA','PARCIAL'].includes(c.estado)),c=>Math.max(0,c.cantidad-(c.aceptada||0))*c.precio));
  const viajes=s.casos.flatMap(c=>(c.entregas||[]).filter(e=>e.viaje).map(e=>e.viaje));
  const ejecutadoTRA=viajes.some(v=>v.costo!==undefined)?dinero(suma(viajes,v=>v.costo||0)):null;
  const ejec={ABA:ejecutadoABA,TRA:ejecutadoTRA,MAN:null,PRO:null},comp={ABA:comprometidoABA,TRA:0,MAN:0,PRO:0};
  return {periodo:P.periodo,centros:P.centros.map(c=>{
    const e=ejec[c.id],cm=comp[c.id]||0,disp=e===null?null:dinero(c.autorizado-e-cm),uso=e===null?null:Math.round((e+cm)/c.autorizado*1000)/10;
    return {...c,ejecutado:e,comprometido:cm,disponible:disp,uso,alerta:uso===null?null:uso>=P.alerta2*100?'CRITICA':uso>=P.alerta1*100?'ALTA':null};
  })};
}
export const presupuestoDisponible=(s,centro)=>presupuesto(s)?.centros.find(c=>c.id===centro)?.disponible??null;
