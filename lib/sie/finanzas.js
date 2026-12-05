// A9 Finanzas operativas: crédito, facturación, cuentas por cobrar y pagar, cotejo a tres vías y conciliación bancaria.
import {IGV,dinero,soles,suma,sumarDias,diasEntre,fd,producto,cliente,registrar,siguienteId,pedirAprobacion,exigir,numero,texto,esFecha,ReglaError,ROLES} from './base.js';

export function exposicion(s,idCliente,excluirCaso=null){
  const cl=cliente(s,idCliente);
  const deuda=dinero(suma(s.cxc.filter(f=>f.cliente===idCliente),f=>f.saldo));
  const comprometido=dinero(suma(s.casos.filter(c=>c.cliente===idCliente&&c.pedido&&c.pago==='CREDITO'&&c.id!==excluirCaso&&c.estado!=='ANULADO'),c=>{
    const facturado=suma(s.cxc.filter(f=>f.caso===c.id&&!f.anticipo),f=>f.total+(f.anticipoAplicado||0));
    // El anticipo aún no descontado ya está pagado o ya figura como deuda: no se cuenta dos veces.
    const porAplicar=suma(s.cxc.filter(f=>f.caso===c.id&&f.anticipo),f=>f.total)-suma(s.cxc.filter(f=>f.caso===c.id&&!f.anticipo),f=>f.anticipoAplicado||0);
    return Math.max(0,c.pedido.total-facturado-porAplicar);
  }));
  return {linea:cl.linea,deuda,comprometido,disponible:dinero(cl.linea-deuda-comprometido),plazo:cl.plazo};
}

const numeroFactura=s=>{s.seq.F=(s.seq.F||90)+1;return `F001-${String(s.seq.F).padStart(6,'0')}`;};

// Cuánto falta del abono que Créditos pidió antes de confirmar (0 si no hay nada pendiente).
export function abonoPendiente(s,c){
  if(!c.credito?.abonoMinimo||c.pedido)return 0;
  const abonado=suma(s.movimientos.filter(m=>m.tipo==='INGRESO'&&m.fecha>=c.credito.fecha&&s.cxc.some(f=>f.id===m.doc&&f.cliente===c.cliente)),m=>m.importe);
  return Math.max(0,dinero(c.credito.abonoMinimo-abonado));
}

// Anticipo por porcentaje (forma de pago) o por importe (exceso de crédito sin deuda a la cual abonar).
export function emitirAnticipo(s,c,porcentaje,monto=null){
  const total=dinero(monto??c.pedido.total*porcentaje/100),sub=dinero(total/(1+IGV));
  const f={id:numeroFactura(s),caso:c.id,cliente:c.cliente,lineas:[],subtotal:sub,igv:dinero(total-sub),total,emitida:s.hoy,vence:s.hoy,cobrado:0,saldo:total,estado:'PENDIENTE',entrega:null,anticipo:true};
  s.cxc.push(f);
  registrar(s,{caso:c.id,agente:'A9',nivel:'propone',titulo:`Comprobante de anticipo ${f.id}: ${soles(total)}`,detalle:`${monto===null?`Anticipo del ${porcentaje} %`:'Anticipo del exceso de crédito que pidió Créditos'}. La preparación espera el cobro.`,
    regla:'Con anticipo, no se prepara ni despacha sin el cobro; la factura final descuenta el anticipo.'});
  return f;
}
export const anticipoPendiente=(s,c)=>s.cxc.find(f=>f.caso===c.id&&f.anticipo&&f.saldo>0);

export function facturar(s,c,n){
  const e=c.entregas.find(x=>x.n===n);
  exigir(e?.pod,'No hay prueba de entrega: no se factura lo que el cliente no recibió.',{regla:'La factura se sustenta en la entrega'});
  exigir(!e.factura,`La entrega ${n} ya tiene factura ${e.factura}.`);
  const lineas=e.pod.lineas.filter(l=>l.recibidas>0).map(l=>{
    const q=c.cotizacion.lineas.find(x=>x.producto===l.producto);
    return {producto:l.producto,cajas:l.recibidas,neto:q.neto,subtotal:dinero(l.recibidas*q.neto),costo:dinero(l.recibidas*producto(s,l.producto).costo)};
  });
  exigir(lineas.length,'El cliente rechazó toda la entrega: no corresponde factura.');
  let subtotal=dinero(suma(lineas,l=>l.subtotal)),igv=dinero(subtotal*IGV),total=dinero(subtotal+igv);
  const anticipo=s.cxc.find(f=>f.caso===c.id&&f.anticipo);
  let anticipoAplicado=0;
  if(anticipo){
    const usado=suma(s.cxc.filter(f=>f.caso===c.id&&!f.anticipo),f=>f.anticipoAplicado||0);
    anticipoAplicado=dinero(Math.min(anticipo.total-usado,total*anticipo.total/c.pedido.total));
    total=dinero(total-anticipoAplicado);
  }
  const plazo=c.pago==='CREDITO'?(cliente(s,c.cliente).plazo||30):0;
  const f={id:numeroFactura(s),caso:c.id,cliente:c.cliente,entrega:n,lineas,subtotal,igv,total,anticipoAplicado,emitida:s.hoy,vence:sumarDias(s.hoy,plazo),cobrado:0,saldo:total,estado:'PENDIENTE'};
  s.cxc.push(f);e.factura=f.id;
  const costo=dinero(suma(lineas,l=>l.costo));
  f.asiento=[['Cuentas por cobrar (debe)',total],['Ventas (haber)',subtotal],['IGV por pagar (haber)',igv],...(anticipoAplicado?[['Anticipo aplicado (debe)',anticipoAplicado]]:[]),['Costo de ventas (debe)',costo],['Inventario de productos (haber)',costo]];
  registrar(s,{caso:c.id,agente:'A9',nivel:'autoriza',actor:ROLES.facturacion,titulo:`Factura ${f.id}: ${soles(total)}, vence ${fd(s,f.vence)}`,
    detalle:`Entrega ${n} aceptada por ${e.pod.receptor}.`,regla:'La factura se emite al entregar o al cobrar, lo primero (SUNAT); solo por lo entregado.',
    datos:[['Subtotal',soles(subtotal),'Prueba de entrega × precio'],['IGV',soles(igv),'18 %'],...(anticipoAplicado?[['Anticipo descontado',soles(anticipoAplicado),'Comprobante de anticipo']]:[]),['Total',soles(total)],
      ['Efecto contable','Sube CxC e ingreso; baja inventario por el costo','Asiento'],['Margen bruto',soles(dinero(subtotal-costo)),'Ventas − costo']]});
  return f;
}

function actualizarEstadoFactura(s,f){
  f.saldo=dinero(f.total-f.cobrado);
  f.estado=f.saldo<=0?'PAGADA':f.vence<s.hoy?'VENCIDA':f.cobrado>0?'PARCIAL':'PENDIENTE';
}
export function refrescarCartera(s){for(const f of s.cxc){const antes=f.estado;actualizarEstadoFactura(s,f);
  if(f.estado==='VENCIDA'&&antes!=='VENCIDA')registrar(s,{caso:f.caso,agente:'A9',nivel:'alerta',titulo:`Factura ${f.id} vencida con saldo ${soles(f.saldo)}`,detalle:`Venció el ${fd(s,f.vence)}. Sigue en cobranza.`,regla:'La mora se comunica a Créditos y al ejecutivo.'});}}

const refBanco=(s,prefijo)=>siguienteId(s,prefijo);

// Cobro identificado: aplica a la factura, deja el movimiento en el ERP y (si el banco responde) en el extracto.
export function cobrar(s,{factura,monto,referencia},{actor=ROLES.tesoreria}={}){
  const f=s.cxc.find(x=>x.id===factura);
  exigir(f,'Factura no encontrada.',{status:404});
  const m=dinero(numero(monto,'Monto',{min:0.01}));
  exigir(m<=f.saldo+1e-9,`El cobro (${soles(m)}) supera el saldo (${soles(f.saldo)}). Un excedente se registra como abono por identificar.`);
  const ref=referencia?texto(referencia,'Referencia',40):refBanco(s,'OP');
  exigir(!s.movimientos.some(x=>x.ref===ref&&x.tipo==='INGRESO'),`La referencia ${ref} ya fue aplicada (posible duplicado).`,{regla:'No se aplica dos veces el mismo abono'});
  f.cobrado=dinero(f.cobrado+m);actualizarEstadoFactura(s,f);
  s.movimientos.push({id:siguienteId(s,'MOV'),fecha:s.hoy,ref,tipo:'INGRESO',importe:m,cuenta:s.cuentaBancaria,moneda:s.moneda,doc:f.id,caso:f.caso});
  if(s.sistemas.BANCO)s.banco.push({id:siguienteId(s,'BCO'),fecha:s.hoy,ref,tipo:'INGRESO',importe:m,cuenta:s.cuentaBancaria,moneda:s.moneda,glosa:`Abono ${cliente(s,f.cliente).nombre}`});
  registrar(s,{caso:f.caso,agente:'A9',nivel:'autoriza',actor,titulo:`Cobro ${ref} aplicado a ${f.id}: ${soles(m)}`,detalle:f.saldo>0?`Queda saldo ${soles(f.saldo)}.`:'Factura cancelada.',
    regla:'El cobro parcial mantiene el saldo; sube caja y baja cuentas por cobrar.',datos:[['Saldo',soles(f.saldo),'FI'],['Estado',f.estado]]});
  return f;
}

// Abono que llegó al banco sin identificar: no se aplica hasta que Tesorería lo identifique.
export function abonoSinIdentificar(s,{monto,referencia,glosa}){
  const m=dinero(numero(monto,'Monto',{min:0.01}));
  const ref=referencia?texto(referencia,'Referencia',40):refBanco(s,'DEP');
  const mov={id:siguienteId(s,'BCO'),fecha:s.hoy,ref,tipo:'INGRESO',importe:m,cuenta:s.cuentaBancaria,moneda:s.moneda,glosa:glosa||'Depósito sin referencia de cliente',sinIdentificar:true};
  s.banco.push(mov);
  pedirAprobacion(s,{agente:'A9',tipo:'ABONO',rol:'tesoreria',ref:mov.id,titulo:`Depósito sin identificar ${ref}: ${soles(m)}`,detalle:'No se aplica a ninguna factura hasta identificar al cliente.',
    regla:'Un abono no identificado se escala antes de aplicarlo.',prioridad:'alta',datos:[['Glosa',mov.glosa,'Banco'],['Cuenta',mov.cuenta,'Banco']],
    opciones:[{id:'APLICAR',texto:'Identificar y aplicar a una factura'},{id:'MANTENER',texto:'Mantener en suspenso'}]});
  return mov;
}
export function aplicarAbono(s,idBanco,idFactura,{actor}){
  const mov=s.banco.find(x=>x.id===idBanco);exigir(mov?.sinIdentificar,'Ese abono no está pendiente de identificar.');
  const f=s.cxc.find(x=>x.id===idFactura);exigir(f,'Elige la factura del cliente identificado.');
  exigir(mov.importe<=f.saldo+1e-9,`El abono (${soles(mov.importe)}) supera el saldo de ${f.id}.`);
  f.cobrado=dinero(f.cobrado+mov.importe);actualizarEstadoFactura(s,f);mov.sinIdentificar=false;mov.glosa+=` · aplicado a ${f.id}`;
  s.movimientos.push({id:siguienteId(s,'MOV'),fecha:s.hoy,ref:mov.ref,tipo:'INGRESO',importe:mov.importe,cuenta:mov.cuenta,moneda:mov.moneda,doc:f.id,caso:f.caso});
  registrar(s,{caso:f.caso,agente:'A9',nivel:'autoriza',actor,titulo:`Tesorería identificó ${mov.ref} y lo aplicó a ${f.id}`,detalle:`Saldo ${soles(f.saldo)}.`,regla:'Solo Tesorería aplica un abono no identificado.'});
}

// ---------- Conciliación bancaria (función pura; también la usa el laboratorio con datos pegados). ----------
// Se cruza por referencia, sentido, cuenta y moneda; tolerancia de importe y de días. Solo coincidir el importe no concilia.
export function conciliarBanco(erp,banco,{toleranciaImporte=0,toleranciaDias=2}={}){
  const clave=m=>[String(m.ref).trim().toUpperCase(),m.tipo,m.cuenta,m.moneda].join('|');
  const usados=new Set();
  const filas=[];
  const vistas=new Map();
  banco.forEach((b,i)=>{const k=clave(b)+'|'+dinero(b.importe);if(vistas.has(k))b._dup=true;else vistas.set(k,i);});
  for(const e of erp){
    const candidatos=banco.map((b,i)=>({b,i})).filter(({b,i})=>!usados.has(i)&&!b._dup&&clave(b)===clave(e));
    if(!candidatos.length){filas.push({ref:e.ref,erp:e,banco:null,estado:'SOLO_ERP',causa:'Registrado en el ERP y sin movimiento en el banco con la misma referencia, sentido, cuenta y moneda.'});continue;}
    const mejor=candidatos.sort((x,y)=>Math.abs(x.b.importe-e.importe)-Math.abs(y.b.importe-e.importe)||Math.abs(diasEntre(e.fecha,x.b.fecha))-Math.abs(diasEntre(e.fecha,y.b.fecha)))[0];
    usados.add(mejor.i);
    const dif=dinero(mejor.b.importe-e.importe),dias=Math.abs(diasEntre(e.fecha,mejor.b.fecha));
    if(Math.abs(dif)>toleranciaImporte+1e-9)filas.push({ref:e.ref,erp:e,banco:mejor.b,estado:'IMPORTE_DISTINTO',diferencia:dif,causa:`Difiere ${soles(dif)} (tolerancia ${soles(toleranciaImporte)}).`});
    else if(dias>toleranciaDias)filas.push({ref:e.ref,erp:e,banco:mejor.b,estado:'FECHA_FUERA',dias,causa:`${dias} días de diferencia (tolerancia ${toleranciaDias}).`});
    else filas.push({ref:e.ref,erp:e,banco:mejor.b,estado:'CONCILIADO',causa:'Coinciden referencia, sentido, cuenta, moneda, importe y fecha.'});
  }
  banco.forEach((b,i)=>{
    if(usados.has(i))return;
    filas.push({ref:b.ref,erp:null,banco:b,estado:b._dup?'DUPLICADO_BANCO':'SOLO_BANCO',causa:b._dup?'El banco repite la misma referencia e importe.':'Movimiento bancario sin registro en el ERP.'});
  });
  for(const b of banco)delete b._dup;
  const signo=m=>m.tipo==='INGRESO'?m.importe:-m.importe;
  const saldoErp=dinero(suma(erp,signo)),saldoBanco=dinero(suma(banco,signo));
  const explicado=dinero(suma(filas.filter(f=>f.estado!=='CONCILIADO'&&f.estado!=='FECHA_FUERA'),f=>(f.banco?signo(f.banco):0)-(f.erp?signo(f.erp):0)));
  const resumen=filas.reduce((m,f)=>(m[f.estado]=(m[f.estado]||0)+1,m),{});
  return {filas,resumen,saldoErp,saldoBanco,diferencia:dinero(saldoBanco-saldoErp),explicado,control:dinero(saldoBanco-saldoErp-explicado)};
}
export function conciliar(s,{actor}={}){
  const r=conciliarBanco(s.movimientos.map(x=>({...x})),s.banco.map(x=>({...x})),{toleranciaImporte:s.politicas.toleranciaImporte,toleranciaDias:s.politicas.toleranciaDias});
  s.conciliaciones.push({fecha:s.hoy,resumen:r.resumen,saldoErp:r.saldoErp,saldoBanco:r.saldoBanco,control:r.control,filas:r.filas.map(f=>({ref:f.ref,estado:f.estado,causa:f.causa,erp:f.erp?.importe??null,banco:f.banco?.importe??null}))});
  for(const m of s.movimientos)m.conciliado=r.filas.some(f=>f.estado==='CONCILIADO'&&f.erp?.id===m.id);
  const pendientes=r.filas.filter(f=>f.estado!=='CONCILIADO');
  registrar(s,{agente:'A9',nivel:pendientes.length?'alerta':'ejecuta',actor,titulo:pendientes.length?`Conciliación con ${pendientes.length} partidas por resolver`:'Conciliación sin diferencias',
    detalle:Object.entries(r.resumen).map(([k,v])=>`${k.replaceAll('_',' ').toLowerCase()}: ${v}`).join(' · ')||'Sin movimientos.',
    regla:'Referencia + sentido + cuenta + moneda, con tolerancia de importe y días.',datos:[['Saldo ERP',soles(r.saldoErp),'FI'],['Saldo banco',soles(r.saldoBanco),'Extracto'],['Diferencia sin explicar',soles(r.control),'Control']]});
  return s.conciliaciones.at(-1);
}
export function conciliarCasoCompleto(s,c){
  const facturas=s.cxc.filter(f=>f.caso===c.id);
  return facturas.length>0&&facturas.every(f=>f.saldo<=0)&&s.movimientos.filter(m=>m.caso===c.id).every(m=>m.conciliado);
}

// ---------- Cuentas por pagar: cotejo OC – recepción – factura del proveedor. ----------
export function cotejo({cantidadOC,precioOC,recibida,facturada,precioFactura},{toleranciaCantidad=0,toleranciaImporte=0}={}){
  const diferencias=[];
  if(facturada>recibida+toleranciaCantidad)diferencias.push({tipo:'CANTIDAD',texto:`Se facturan ${facturada-recibida} unidades sin recepción aceptada.`,monto:dinero((facturada-recibida)*precioFactura)});
  if(facturada>cantidadOC+toleranciaCantidad)diferencias.push({tipo:'SOBRE_OC',texto:`Se factura más que la orden de compra (${facturada} vs ${cantidadOC}).`,monto:dinero((facturada-cantidadOC)*precioFactura)});
  if(Math.abs(precioFactura-precioOC)*facturada>toleranciaImporte+1e-9)diferencias.push({tipo:'PRECIO',texto:`El precio facturado (${soles(precioFactura)}) difiere del de la orden (${soles(precioOC)}).`,monto:dinero((precioFactura-precioOC)*facturada)});
  const pagable=Math.min(facturada,recibida,cantidadOC);
  return {diferencias,ok:!diferencias.length,pagable,montoPagableSinIgv:dinero(pagable*precioOC),montoFacturaSinIgv:dinero(facturada*precioFactura)};
}
export function registrarFacturaProveedor(s,compra,{cantidad,precio},{actor}){
  exigir(!compra.factura||compra.factura.estado==='BLOQUEADA',`Esa orden ya tiene la factura ${compra.factura?.id} en curso.`,{regla:'Una factura por cotejo; evita pagar dos veces'});
  exigir(compra.aceptada>0,'No hay recepción aceptada: sin recepción no se valida ni se paga.');
  const facturada=numero(cantidad,'Cantidad facturada',{min:1}),precioFactura=numero(precio??compra.precio,'Precio',{min:0.0001});
  const r=cotejo({cantidadOC:compra.cantidad,precioOC:compra.precio,recibida:compra.aceptada,facturada,precioFactura},{toleranciaCantidad:s.politicas.toleranciaCantidad,toleranciaImporte:s.politicas.toleranciaImporte});
  const base=dinero(facturada*precioFactura),igv=dinero(base*IGV);
  compra.factura={id:`FP-${compra.id.slice(3)}-${(compra.facturasPrevias||0)+1}`,cantidad:facturada,precio:precioFactura,base,igv,total:dinero(base+igv),estado:r.ok?'COTEJADA':'BLOQUEADA',diferencias:r.diferencias,fecha:s.hoy,vence:sumarDias(s.hoy,15)};
  compra.facturasPrevias=(compra.facturasPrevias||0)+1;
  registrar(s,{caso:null,agente:'A9',nivel:r.ok?'ejecuta':'alerta',actor,titulo:r.ok?`Factura ${compra.factura.id} cotejada`:`Factura ${compra.factura.id} bloqueada`,
    detalle:r.ok?'Orden, recepción y factura coinciden.':r.diferencias.map(d=>d.texto).join(' '),regla:'Cotejo a tres vías: sin recepción o con diferencia no se paga.',
    datos:[['Orden',`${compra.cantidad} × ${soles(compra.precio)}`,'MM'],['Recibido y aceptado',compra.aceptada,'WMS/QM'],['Facturado',`${facturada} × ${soles(precioFactura)}`,'Proveedor'],...r.diferencias.map(d=>['Diferencia',soles(d.monto),d.tipo])]});
  if(r.ok)pedirAprobacion(s,{agente:'A9',tipo:'FACTURA_PROV',rol:'cxp',ref:compra.id,titulo:`Aprobar ${compra.factura.id} por ${soles(compra.factura.total)}`,detalle:`Proveedor ${compra.proveedorNombre}. Coincide con ${compra.id}.`,regla:'Cuentas por pagar valida; Tesorería autoriza el pago.'});
  return compra.factura;
}
export function pagarProveedor(s,compra,{actor}){
  exigir(compra.factura?.estado==='APROBADA','Solo se paga una factura cotejada y aprobada por Cuentas por pagar.',{regla:'Doble autorización'});
  const ref=siguienteId(s,'PAG');
  const monto=compra.factura.total;
  s.movimientos.push({id:siguienteId(s,'MOV'),fecha:s.hoy,ref,tipo:'EGRESO',importe:monto,cuenta:s.cuentaBancaria,moneda:s.moneda,doc:compra.factura.id,caso:null});
  if(s.sistemas.BANCO)s.banco.push({id:siguienteId(s,'BCO'),fecha:s.hoy,ref,tipo:'EGRESO',importe:monto,cuenta:s.cuentaBancaria,moneda:s.moneda,glosa:`Pago ${compra.proveedorNombre}`});
  compra.factura.estado='PAGADA';compra.pago={ref,monto,fecha:s.hoy};
  registrar(s,{agente:'A9',nivel:'autoriza',actor,titulo:`Tesorería pagó ${compra.factura.id}: ${soles(monto)}`,detalle:`Referencia ${ref}.`,regla:'El pago baja caja y cuentas por pagar.'});
}

export function diasCobro(s){
  const abiertas=s.cxc.filter(f=>f.saldo>0),vencidas=abiertas.filter(f=>f.vence<s.hoy);
  const ventas=suma(s.cxc,f=>f.total);
  return {porCobrar:dinero(suma(abiertas,f=>f.saldo)),vencido:dinero(suma(vencidas,f=>f.saldo)),facturas:abiertas.length,vencidas:vencidas.length,
    dso:ventas?Math.round(suma(abiertas,f=>f.saldo)/ventas*30):null};
}
export function validarFechaMov(s,f){if(!esFecha(f))throw new ReglaError('Fecha inválida (AAAA-MM-DD).');return f;}
