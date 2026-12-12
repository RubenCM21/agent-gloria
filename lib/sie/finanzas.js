// A6 Finanzas operativas: crédito, facturación, cuentas por cobrar y pagar, cotejo a tres vías y conciliación bancaria.
import {pagarTerceros} from './terceros.js';
import {hhmm,INICIO_TURNO} from './reloj.js';
import {IGV,dinero,soles,suma,sumarDias,diasEntre,fd,fechaCorta,producto,cliente,registrar,siguienteId,pedirAprobacion,exigir,numero,texto,esFecha,ReglaError,ROLES} from './base.js';
import {escribirChat} from './conversaciones.js';

export function exposicion(s,idCliente,excluirCaso=null){
  const cl=cliente(s,idCliente);
  // El anticipo aún no depositado de un pedido a crédito cuenta como deuda (el pedido no avanza sin él), pero solo si ese pedido también se cuenta como comprometido:
  // el anticipo del caso que se está reevaluando, o de un pedido ya anulado o cambiado a pago sin crédito, no debe agrandar la exigencia del siguiente.
  const cuentaComprometido=c=>c.cliente===idCliente&&c.pedido&&c.pago==='CREDITO'&&c.id!==excluirCaso&&c.estado!=='ANULADO';
  const deuda=dinero(suma(s.cxc.filter(f=>f.cliente===idCliente&&(!f.anticipo||s.casos.some(c=>c.id===f.caso&&cuentaComprometido(c)))),f=>f.saldo));
  const comprometido=dinero(suma(s.casos.filter(cuentaComprometido),c=>{
    const facturado=suma(s.cxc.filter(f=>f.caso===c.id&&!f.anticipo),f=>f.total+(f.anticipoAplicado||0));
    // El anticipo aún no descontado ya está pagado o ya figura como deuda: no se cuenta dos veces.
    const porAplicar=suma(s.cxc.filter(f=>f.caso===c.id&&f.anticipo),f=>f.total)-suma(s.cxc.filter(f=>f.caso===c.id&&!f.anticipo),f=>f.anticipoAplicado||0);
    return Math.max(0,c.pedido.total-facturado-porAplicar);
  }));
  return {linea:cl.linea,deuda,comprometido,disponible:dinero(cl.linea-deuda-comprometido),plazo:cl.plazo};
}

// Medio de pago de un cobro sintético: se decide por la referencia, así el mismo cobro siempre muestra el mismo medio.
export const MEDIOS=['Transferencia','Transferencia','Transferencia','Depósito en cuenta','Cheque'];
export const medioDePago=ref=>{let h=0;for(const c of String(ref))h=(h*31+c.charCodeAt(0))>>>0;return MEDIOS[h%MEDIOS.length];};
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
  registrar(s,{caso:c.id,agente:'A6',nivel:'propone',titulo:`Comprobante de anticipo ${f.id}: ${soles(total)}`,detalle:`${monto===null?`Anticipo del ${porcentaje} %`:'Anticipo del exceso de crédito que pidió Créditos'}. La preparación espera el cobro.`,
    regla:'Con anticipo, no se prepara ni despacha sin el cobro; la factura final descuenta el anticipo.'});
  return f;
}
export const anticipoPendiente=(s,c)=>s.cxc.find(f=>f.caso===c.id&&f.anticipo&&f.saldo>0);

export function facturar(s,c,n,{actor=AUTO_FIN}={}){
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
  registrar(s,{caso:c.id,agente:'A6',para:'Cliente',nivel:'ejecuta',actor,titulo:`Factura ${f.id}: ${soles(total)}, vence ${fd(s,f.vence)}`,
    detalle:`Entrega ${n} aceptada por ${e.pod.receptor}.`,regla:'FIN-02 La factura se emite por lo recibido y con su prueba de entrega (SUNAT: al entregar o al cobrar, lo primero).',
    datos:[['Subtotal',soles(subtotal),'Prueba de entrega × precio'],['IGV',soles(igv),'18 %'],...(anticipoAplicado?[['Anticipo descontado',soles(anticipoAplicado),'Comprobante de anticipo']]:[]),['Total',soles(total)],
      ['Efecto contable','Sube CxC e ingreso; baja inventario por el costo','Asiento'],['Margen bruto',soles(dinero(subtotal-costo)),'Ventas − costo']]});
  return f;
}

export function actualizarEstadoFactura(s,f){
  f.saldo=dinero(f.total-f.cobrado-(f.nc||0));
  if(f.saldo<=0&&!f.pagadaEn)f.pagadaEn=s.hoy;
  if(f.saldo>0)delete f.pagadaEn;
  f.estado=f.saldo<=0?'PAGADA':f.vence<s.hoy?'VENCIDA':f.cobrado>0?'PARCIAL':'PENDIENTE';
}
export function refrescarCartera(s){for(const f of s.cxc){const antes=f.estado;actualizarEstadoFactura(s,f);
  if(f.estado==='VENCIDA'&&antes!=='VENCIDA')registrar(s,{caso:f.caso,agente:'A6',nivel:'alerta',titulo:`Factura ${f.id} vencida con saldo ${soles(f.saldo)}`,detalle:`Venció el ${fd(s,f.vence)}. Sigue en cobranza.`,regla:'La mora se comunica a Créditos y al ejecutivo.'});}}

const refBanco=(s,prefijo)=>siguienteId(s,prefijo);

// Cobro identificado: aplica a la factura, deja el movimiento en el ERP y (si el banco responde) en el extracto.
// El cliente paga un abono en línea: se aplica a sus facturas abiertas, de la más antigua a la más nueva, y queda registrado en banco.
export function pagarAbono(s,c,{monto}){
  const cl=s.cxc.filter(f=>f.cliente===c.cliente&&!f.anticipo&&f.saldo>0).sort((a,b)=>a.vence.localeCompare(b.vence));
  let resto=dinero(monto);
  exigir(resto>0,'El abono debe ser mayor que cero.');
  exigir(cl.length,'No tienes deuda abierta a la cual abonar.');
  const total=dinero(cl.reduce((t,f)=>t+f.saldo,0));
  exigir(resto<=total,`El abono no puede pasar de tu deuda abierta (${soles(total)}).`);
  const aplicados=[];
  for(const f of cl){if(resto<=0)break;const q=dinero(Math.min(resto,f.saldo));const n=s.movimientos.filter(m=>m.doc===f.id&&String(m.ref).startsWith('ABONO-')).length+1;
    cobrar(s,{factura:f.id,monto:q,referencia:`ABONO-${f.id.slice(-6)}-${n}`},{actor:'Cliente (pago en línea)'});aplicados.push({factura:f.id,monto:q,saldo:f.saldo,vence:f.vence});resto=dinero(resto-q);}
  for(const a of aplicados)registrarHistorial(s,{cliente:c.cliente,caso:s.cxc.find(f=>f.id===a.factura)?.caso||null,tipo:'ABONO',monto:a.monto,factura:a.factura,detalle:`Abono de ${soles(a.monto)} a ${a.factura}; saldo ${soles(a.saldo)}.`});
  return {aplicados,deuda:dinero(s.cxc.filter(f=>f.cliente===c.cliente&&!f.anticipo&&f.saldo>0).reduce((t,f)=>t+f.saldo,0))};
}
export function cobrar(s,{factura,monto,referencia},{actor=ROLES.tesoreria}={}){
  const f=s.cxc.find(x=>x.id===factura);
  exigir(f,'Factura no encontrada.',{status:404});
  const m=dinero(numero(monto,'Monto',{min:0.01}));
  exigir(m<=f.saldo+1e-9,`El cobro (${soles(m)}) supera el saldo (${soles(f.saldo)}). Un excedente se registra como abono por identificar.`);
  const ref=referencia?texto(referencia,'Referencia',40):refBanco(s,'OP');
  exigir(!s.movimientos.some(x=>x.ref===ref&&x.tipo==='INGRESO'),`La referencia ${ref} ya fue aplicada (posible duplicado).`,{regla:'No se aplica dos veces el mismo abono'});
  f.cobrado=dinero(f.cobrado+m);actualizarEstadoFactura(s,f);
  s.movimientos.push({id:siguienteId(s,'MOV'),fecha:s.hoy,ref,tipo:'INGRESO',importe:m,cuenta:s.cuentaBancaria,moneda:s.moneda,doc:f.id,caso:f.caso,...(s.fin?{hora:hhmm(s.min??INICIO_TURNO),medio:medioDePago(ref)}:{})});
  if(s.sistemas.BANCO)s.banco.push({id:siguienteId(s,'BCO'),fecha:s.hoy,ref,tipo:'INGRESO',importe:m,cuenta:s.cuentaBancaria,moneda:s.moneda,glosa:`Abono ${cliente(s,f.cliente).nombre}`});
  registrar(s,{caso:f.caso,agente:'A6',nivel:'autoriza',actor,titulo:`Cobro ${ref} aplicado a ${f.id}: ${soles(m)}`,detalle:f.saldo>0?`Queda saldo ${soles(f.saldo)}.`:'Factura cancelada.',
    regla:'El cobro parcial mantiene el saldo; sube caja y baja cuentas por cobrar.',datos:[['Saldo',soles(f.saldo),'FI'],['Estado',f.estado]]});
  return f;
}

// Abono que llegó al banco sin identificar: no se aplica hasta que Tesorería lo identifique.
export function abonoSinIdentificar(s,{monto,referencia,glosa}){
  const m=dinero(numero(monto,'Monto',{min:0.01}));
  const ref=referencia?texto(referencia,'Referencia',40):refBanco(s,'DEP');
  const mov={id:siguienteId(s,'BCO'),fecha:s.hoy,ref,tipo:'INGRESO',importe:m,cuenta:s.cuentaBancaria,moneda:s.moneda,glosa:glosa||'Depósito sin referencia de cliente',sinIdentificar:true};
  s.banco.push(mov);
  pedirAprobacion(s,{agente:'A6',tipo:'ABONO',rol:'tesoreria',ref:mov.id,titulo:`Depósito sin identificar ${ref}: ${soles(m)}`,detalle:'No se aplica a ninguna factura hasta identificar al cliente.',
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
  registrar(s,{caso:f.caso,agente:'A6',nivel:'autoriza',actor,titulo:`Tesorería identificó ${mov.ref} y lo aplicó a ${f.id}`,detalle:`Saldo ${soles(f.saldo)}.`,regla:'Solo Tesorería aplica un abono no identificado.'});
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
  registrar(s,{agente:'A6',nivel:pendientes.length?'alerta':'ejecuta',actor,titulo:pendientes.length?`Conciliación con ${pendientes.length} partidas por resolver`:'Conciliación sin diferencias',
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
const AUTO_FIN='Agente de Finanzas operativas';
export function registrarFacturaProveedor(s,compra,{cantidad,precio},{actor}){
  exigir(!compra.factura||compra.factura.estado==='BLOQUEADA',`Esa orden ya tiene la factura ${compra.factura?.id} en curso.`,{regla:'Una factura por cotejo; evita pagar dos veces'});
  exigir(compra.aceptada>0,'No hay recepción aceptada: sin recepción no se valida ni se paga.');
  const facturada=numero(cantidad,'Cantidad facturada',{min:1}),precioFactura=numero(precio??compra.precio,'Precio',{min:0.0001});
  const r=cotejo({cantidadOC:compra.cantidad,precioOC:compra.precio,recibida:compra.aceptada,facturada,precioFactura},{toleranciaCantidad:s.politicas.toleranciaCantidad,toleranciaImporte:s.politicas.toleranciaImporte});
  const base=dinero(facturada*precioFactura),igv=dinero(base*IGV);
  compra.factura={id:`FP-${compra.id.slice(3)}-${(compra.facturasPrevias||0)+1}`,cantidad:facturada,precio:precioFactura,base,igv,total:dinero(base+igv),estado:'BLOQUEADA',diferencias:r.diferencias,fecha:s.hoy,vence:sumarDias(s.hoy,15)};
  compra.facturasPrevias=(compra.facturasPrevias||0)+1;
  registrar(s,{caso:null,agente:'A6',nivel:r.ok?'ejecuta':'alerta',actor,titulo:r.ok?`Factura ${compra.factura.id} cotejada`:`Factura ${compra.factura.id} bloqueada`,
    detalle:r.ok?'Orden, recepción y factura coinciden.':r.diferencias.map(d=>d.texto).join(' '),regla:'Cotejo a tres vías: sin recepción o con diferencia no se paga.',
    datos:[['Orden',`${compra.cantidad} × ${soles(compra.precio)}`,'MM'],['Recibido y aceptado',compra.aceptada,'WMS/QM'],['Facturado',`${facturada} × ${soles(precioFactura)}`,'Proveedor'],...r.diferencias.map(d=>['Diferencia',soles(d.monto),d.tipo])]});
  if(r.ok){
    compra.factura.estado='APROBADA';
    registrar(s,{agente:'A6',para:'Tesorería',nivel:'ejecuta',actor:AUTO_FIN,titulo:`${compra.factura.id} aprobada para pago`,detalle:`Vence el ${fd(s,compra.factura.vence)}; se paga sola ese día.`,
      regla:'FIN-03 Cotejo a tres vías: orden, recepción y factura coinciden. FIN-04 Una factura que coincide se paga sola al vencimiento.'});
  }else pedirAprobacion(s,{agente:'A6',tipo:'PAGO',rol:'cxp',ref:compra.id,titulo:`Factura ${compra.factura.id} no coincide: ${soles(compra.factura.total)}`,detalle:`${compra.proveedorNombre}. ${r.diferencias.map(d=>d.texto).join(' ')}`,
    regla:'FIN-03 Con una diferencia fuera de tolerancia la factura no se paga sin decisión de Cuentas por pagar.',prioridad:'alta',
    datos:[['Se puede pagar',soles(dinero(r.pagable*compra.precio*(1+IGV))),'Mínimo entre orden, recepción y factura'],...r.diferencias.map(d=>['Diferencia',soles(d.monto),d.tipo])],
    opciones:[{id:'PAGAR_RECIBIDO',texto:'Pagar solo lo conforme (orden, recepción y factura)'},{id:'DEVOLVER',texto:'Devolver la factura al proveedor'}]});
  return compra.factura;
}
export function pagarProveedor(s,compra,{actor=AUTO_FIN}={}){
  exigir(compra.factura?.estado==='APROBADA','Solo se paga una factura cotejada.',{regla:'Cotejo a tres vías'});
  const ref=siguienteId(s,'PAG');
  const monto=compra.factura.total;
  s.movimientos.push({id:siguienteId(s,'MOV'),fecha:s.hoy,ref,tipo:'EGRESO',importe:monto,cuenta:s.cuentaBancaria,moneda:s.moneda,doc:compra.factura.id,caso:null});
  if(s.sistemas.BANCO)s.banco.push({id:siguienteId(s,'BCO'),fecha:s.hoy,ref,tipo:'EGRESO',importe:monto,cuenta:s.cuentaBancaria,moneda:s.moneda,glosa:`Pago ${compra.proveedorNombre}`});
  compra.factura.estado='PAGADA';compra.pago={ref,monto,fecha:s.hoy};
  registrar(s,{agente:'A6',para:'Banco',nivel:'ejecuta',actor,titulo:`Pagó ${compra.factura.id}: ${soles(monto)}`,detalle:`Referencia ${ref}. Vencía el ${fd(s,compra.factura.vence)}.`,regla:'FIN-04 Una factura que coincide se paga sola al vencimiento. El pago baja caja y cuentas por pagar.'});
}


// Control PAGO: la factura no coincide. Cuentas por pagar elige pagar solo lo conforme o devolverla.
export function decidirPago(s,aprobacion,decision,{motivo,actor}){
  const compra=s.compras.find(c=>c.id===aprobacion.ref),f=compra.factura;
  exigir(f?.estado==='BLOQUEADA','Esa factura ya no está bloqueada.');
  if(decision==='PAGAR_RECIBIDO'){
    const pagable=Math.min(f.cantidad,compra.aceptada,compra.cantidad),base=dinero(pagable*compra.precio),igv=dinero(base*IGV);
    Object.assign(f,{cantidadPagable:pagable,base,igv,total:dinero(base+igv),estado:'APROBADA',ajustada:true});
    registrar(s,{agente:'A6',para:'Tesorería',nivel:'autoriza',actor,titulo:`${f.id}: se pagará solo lo conforme (${soles(f.total)})`,detalle:`${pagable} unidades a precio de orden. Motivo: ${motivo}.`,regla:'FIN-03 Se paga lo que coincide con la orden y la recepción.'});
  }else{
    registrar(s,{agente:'A6',para:'Proveedor',nivel:'rechaza',actor,titulo:`${f.id} devuelta al proveedor`,detalle:`Motivo: ${motivo}. Se espera una factura corregida.`,regla:'Sin factura que coincida no se paga.'});
  }
}
// Pago sobre el límite delegado: Gerencia lo autoriza (control EXCESO, referencia P:<orden>).
export function decidirPagoExceso(s,aprobacion,decision,{motivo,actor}){
  const compra=s.compras.find(c=>c.id===aprobacion.ref.slice(2));
  if(decision==='APROBAR'){compra.factura.autorizado=true;registrar(s,{agente:'A6',nivel:'autoriza',actor,titulo:`Pago de ${compra.factura.id} autorizado`,detalle:motivo,regla:'Un pago sobre el límite delegado lo autoriza Gerencia.'});pagarProveedor(s,compra,{actor:AUTO_FIN});}
  else registrar(s,{agente:'A6',nivel:'rechaza',actor,titulo:`Pago de ${compra.factura.id} no autorizado`,detalle:motivo,regla:'Un pago sobre el límite delegado lo autoriza Gerencia.'});
}

// Todo lo que Finanzas hace sin que nadie lo pida: factura al proveedor registrada, pago al vencimiento, factura al cliente y conciliación.
export function finanzasAutomaticas(s,reportar){
  let cambio=false;
  for(const c of s.compras.filter(x=>x.estado==='RECIBIDA'&&!x.factura&&x.aceptada>0)){
    try{registrarFacturaProveedor(s,c,{cantidad:c.aceptada,precio:c.precio},{actor:'Proveedor (factura recibida, sintética)'});cambio=true;}
    catch(e){if(!(e instanceof ReglaError))throw e;reportar(`fp:${c.id}`,`No se pudo registrar la factura de ${c.id}`,e.message,'A6');}
  }
  for(const c of s.compras.filter(x=>x.factura?.estado==='APROBADA'&&x.factura.vence<=s.hoy)){
    if(c.factura.total>s.politicas.pagoAutomaticoMax&&!c.factura.autorizado){
      if(!s.aprobaciones.some(a=>a.tipo==='EXCESO'&&a.ref===`P:${c.id}`)){
        pedirAprobacion(s,{agente:'A6',tipo:'EXCESO',rol:'gerencia',ref:`P:${c.id}`,titulo:`Autorizar el pago de ${c.factura.id} por ${soles(c.factura.total)}`,detalle:`Supera el límite delegado de ${soles(s.politicas.pagoAutomaticoMax)}.`,
          regla:'Un pago sobre el límite delegado lo autoriza Gerencia.',datos:[['Proveedor',c.proveedorNombre,'MM'],['Vence',fd(s,c.factura.vence),'FI']]});cambio=true;
      }
      continue;
    }
    try{pagarProveedor(s,c,{actor:AUTO_FIN});cambio=true;}
    catch(e){if(!(e instanceof ReglaError))throw e;reportar(`pg:${c.id}`,`No se pudo pagar ${c.factura.id}`,e.message,'A6');}
  }
  for(const c of s.casos.filter(x=>x.estado==='ABIERTO'&&x.pedido))for(const e of c.entregas){
    if(e.pod&&!e.factura&&e.pod.lineas.some(l=>l.recibidas>0)){
      try{facturar(s,c,e.n);cambio=true;}
      catch(err){if(!(err instanceof ReglaError))throw err;reportar(`fc:${c.id}:${e.n}`,`No se pudo facturar la entrega ${e.n}`,err.message,'A6');}
      // Pago al contado (sin crédito) de La Alameda: se cobra contra la entrega, al confirmarse la recepción. Los demás clientes pagan según su conducta simulada.
      const f=e.factura&&s.cxc.find(x=>x.id===e.factura);
      if(f&&c.pago==='CONTADO'&&c.cliente===CLIENTE_PRUEBA&&f.saldo>0){
        try{cobrar(s,{factura:f.id,monto:f.saldo,referencia:`CONTADO-${f.id}`},{actor:'Tesorería (cobro contra entrega)'});cambio=true;}
        catch(err){if(!(err instanceof ReglaError))throw err;}
      }
    }
  }
  if(recordatoriosCobranza(s))cambio=true;
  if(pagarTerceros(s))cambio=true;
  const pend=s.movimientos.filter(m=>!m.conciliado).map(m=>m.id).join(',');
  const clave=`${pend}|${s.banco.length}|${s.sistemas.BANCO}`;
  if(pend&&s.sistemas.BANCO&&s.auto.conc!==clave){
    conciliar(s,{actor:AUTO_FIN});
    s.auto.conc=`${s.movimientos.filter(m=>!m.conciliado).map(m=>m.id).join(',')}|${s.banco.length}|${s.sistemas.BANCO}`;cambio=true;
  }
  return cambio;
}

// Crédito de La Alameda: al facturar se le avisa el plazo; durante los últimos días antes del vencimiento recibe un recordatorio DIARIO en su chat
// con el saldo, hasta que pague todo (cada abono se registra y baja el saldo). Si vence con saldo, se le avisa cada día que está vencida.
export const CLIENTE_PRUEBA='CLI-LA-001';
export const DIAS_RECORDATORIO=7;
export function recordatoriosCobranza(s){
  let cambio=false;
  for(const f of s.cxc.filter(x=>x.cliente===CLIENTE_PRUEBA&&!x.anticipo&&x.saldo>0&&x.vence>x.emitida)){
    const faltan=diasEntre(s.hoy,f.vence);
    if(faltan>DIAS_RECORDATORIO||(f.recordatorios||[]).includes(s.hoy)||s.hoy===f.emitida)continue;
    (f.recordatorios||(f.recordatorios=[])).push(s.hoy);
    const texto=faltan>0?`Recordatorio de pago: tu factura ${f.id} vence el ${fechaCorta(f.vence)} (${faltan===1?'mañana':`en ${faltan} días`}). Saldo pendiente: ${soles(f.saldo)}${f.cobrado>0?` (ya abonaste ${soles(f.cobrado)})`:''}. Puedes pagar en uno o varios abonos.`
      :faltan===0?`Hoy vence tu factura ${f.id}. Saldo pendiente: ${soles(f.saldo)}. Si ya pagaste, avísanos para registrarlo.`
      :`Tu factura ${f.id} venció el ${fechaCorta(f.vence)} y tiene un saldo de ${soles(f.saldo)}. Por favor regulariza el pago.`;
    escribirChat(s,f.cliente).push({rol:'agente',texto,fecha:s.hoy,sugerencias:['Quiero abonar'],aviso:true,recordatorio:f.id});
    registrar(s,{caso:f.caso,agente:'A6',para:'Cliente',nivel:faltan<0?'alerta':'ejecuta',actor:AUTO_FIN,titulo:`Recordatorio de pago a ${cliente(s,f.cliente).nombre}: ${f.id}, saldo ${soles(f.saldo)}`,
      detalle:faltan>=0?`Vence el ${fd(s,f.vence)} (${faltan} día(s)).`:`Vencida desde el ${fd(s,f.vence)}.`,regla:`FIN-08 En los últimos ${DIAS_RECORDATORIO} días del plazo se envía un recordatorio diario hasta que se pague todo.`});
    cambio=true;
  }
  return cambio;
}

export function diasCobro(s){
  const abiertas=s.cxc.filter(f=>f.saldo>0),vencidas=abiertas.filter(f=>f.vence<s.hoy);
  const ventas=suma(s.cxc,f=>f.total);
  return {porCobrar:dinero(suma(abiertas,f=>f.saldo)),vencido:dinero(suma(vencidas,f=>f.saldo)),facturas:abiertas.length,vencidas:vencidas.length,
    dso:ventas?Math.round(suma(abiertas,f=>f.saldo)/ventas*30):null};
}
export function validarFechaMov(s,f){if(!esFecha(f))throw new ReglaError('Fecha inválida (AAAA-MM-DD).');return f;}

// Un cobro rechazado por el banco (transferencia devuelta): se reversa con un movimiento relacionado, nunca se borra el original.
export function revertirCobro(s,mov,{motivo,actor='Banco (transferencia rechazada)'}){
  exigir(mov?.tipo==='INGRESO'&&!mov.revertido,'Ese cobro no se puede revertir.');
  const f=s.cxc.find(x=>x.id===mov.doc);exigir(f,'El cobro no tiene factura asociada.');
  mov.revertido=true;
  f.cobrado=dinero(f.cobrado-mov.importe);actualizarEstadoFactura(s,f);
  const ref=`REV-${mov.ref}`;
  s.movimientos.push({id:siguienteId(s,'MOV'),fecha:s.hoy,ref,tipo:'EGRESO',importe:mov.importe,cuenta:mov.cuenta,moneda:mov.moneda,doc:f.id,caso:f.caso,reversa:true,revierte:mov.id,sub:'REC',...(s.fin?{hora:hhmm(s.min??INICIO_TURNO)}:{})});
  if(s.sistemas.BANCO)s.banco.push({id:siguienteId(s,'BCO'),fecha:s.hoy,ref,tipo:'EGRESO',importe:mov.importe,cuenta:mov.cuenta,moneda:mov.moneda,glosa:`Devolución de transferencia ${mov.ref}`});
  registrar(s,{caso:f.caso,agente:'A6',nivel:'alerta',actor,titulo:`Cobro ${mov.ref} revertido: ${soles(mov.importe)}`,detalle:`${motivo}. La factura ${f.id} vuelve a tener saldo ${soles(f.saldo)} y se reanuda su cobranza.`,
    regla:'Una reversión es un movimiento relacionado: el cobro original no se borra.',datos:[['Factura',f.id,'FI'],['Saldo',soles(f.saldo),'FI']]});
  return f;
}

// Historial crediticio: hechos explícitos del cliente (abono inicial pedido, recibido o no pagado, cambio a pago sin crédito, restricciones).
// Los cobros, facturas, vencimientos y notas de crédito no se copian aquí: salen de sus propios registros al armar la ficha.
export function registrarHistorial(s,{cliente,caso=null,tipo,detalle,monto=null,factura=null}){
  const H=s.historialCredito||(s.historialCredito=[]);
  if(H.some(h=>h.cliente===cliente&&h.caso===caso&&h.tipo===tipo&&h.monto===monto))return;   // la misma exigencia no se anota dos veces
  H.push({id:siguienteId(s,'HCR'),fecha:s.hoy,hora:hhmm(s.min??INICIO_TURNO),cliente,caso,tipo,detalle,monto,factura});
}
