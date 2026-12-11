// Vista de Finanzas completa. Solo lee el estado: cada cifra sale de facturas, cobros, compras, asientos y activos reales.
// Lo que no tiene datos se muestra como ND con su motivo; nada se inventa.
import {dinero,suma,sumarDias,diasEntre,IGV} from './base.js';
import {estadosFinancieros,CUENTAS,proyeccionCaja} from './contabilidad.js';
import {wes} from './wes.js';
import {hhmm,fechaDeAbs,minDeAbs} from './reloj.js';
import {medioDePago,abonoPendiente} from './finanzas.js';
import {clientes as clientesFicha,aging,rentabilidad,alertas,escenarios,proveedores as provVista} from './finanzas_vista.js';
import {vistaPrincipal} from './fin_principal.js';
import {saldosCuentas,pagosProximos,calendarioPagosFijos,activosFijos,devengoMes,ejecucionCentros,finMes,CENTROS,NOMBRE_CENTRO,SUBCUENTAS,PARAM_FIN,ETAPAS_COBRANZA,rentaMes,subDe} from './fin_ops.js';

const r1=(x,n=1)=>x===null||x===undefined||!Number.isFinite(x)?null:Math.round(x*10**n)/10**n;
const ND=motivo=>({nd:motivo});
const limpia=t=>String(t||'').replace(/ \(ficticio[^)]*\)/,'');
const nomCli=(s,id)=>s.clientes.find(c=>c.id===id)?.nombre||id;
const ABIERTA=f=>f.saldo>0.004&&!f.anticipo;
const estConc=(s,m)=>m.revertido?'REVERTIDO':m.diferencia?'CON_DIFERENCIA':m.conciliado?'CONCILIADO':(s.sistemas.BANCO&&s.banco.some(b=>b.ref===m.ref)?'EN_VERIFICACION':'PENDIENTE');

// ---------- Cuentas por cobrar ----------
function proximoCobro(s,idFactura){
  const ev=wes(s).agenda.find(e=>e.tipo==='SIM_COBRO'&&e.factura===idFactura);
  return ev?{fecha:fechaDeAbs(s,ev.t),hora:hhmm(minDeAbs(ev.t)),monto:ev.monto==='SALDO'?null:ev.monto}:null;
}
function cobrosDe(s,f){
  let saldo=dinero(f.subtotal+f.igv-(f.anticipoAplicado||0));
  const out=[];
  for(const m of s.movimientos.filter(x=>x.doc===f.id&&x.tipo==='INGRESO')){
    const antes=saldo;saldo=dinero(saldo-m.importe);
    out.push({id:m.id,ref:m.ref,fecha:m.fecha,hora:m.hora||null,importe:m.importe,antes,despues:saldo,medio:m.medio||medioDePago(m.ref),modalidad:saldo<=0.004?'Total':'Parcial',banco:'BCP',cuenta:s.fin?SUBCUENTAS.REC:'Cuenta bancaria única',conciliacion:estConc(s,m),revertido:!!m.revertido});
  }
  return out;
}
function filaCxc(s,f){
  const importe=dinero(f.subtotal+f.igv),cobros=cobrosDe(s,f),dias=diasEntre(f.vence,s.hoy),plazo=diasEntre(f.emitida,f.vence);
  const caso=f.caso?s.casos.find(c=>c.id===f.caso):null;
  const origen=f.anticipo?'Anticipo del pedido':f.caso?`Pedido ${f.caso}${f.entrega?`, entrega ${f.entrega}`:''}`:'Saldo inicial de la empresa';
  const estadoPago=f.saldo<=0.004?'PAGADA':(f.cobrado>0||f.nc)?'PARCIAL':'PENDIENTE';
  const vencimiento=f.saldo<=0.004?null:dias>0?'VENCIDA':dias>=-7?'POR_VENCER':'NO_VENCIDA';
  const gestion=f.saldo<=0.004?null:dias>60?'DUDOSA':dias>=15?'EN_COBRANZA':null;
  return {id:f.id,cliente:f.cliente,clienteNombre:nomCli(s,f.cliente),caso:f.caso||null,origen,pedido:caso?.pedido?.id||null,importe,anticipoAplicado:f.anticipoAplicado||0,nc:f.nc||0,cobrado:f.cobrado,saldo:f.saldo,
    condicion:plazo<=0?'Contado':`Crédito a ${plazo} días`,emitida:f.emitida,vence:f.vence,diasAtraso:Math.max(0,dias),diasPorVencer:dias<=0?-dias:0,
    ultimoCobro:cobros.filter(c=>!c.revertido).at(-1)?.fecha||null,proximo:f.saldo>0.004?proximoCobro(s,f.id):null,estadoPago,vencimiento,gestion,cobros,
    cobranza:(s.fin?.cobranza||[]).filter(c=>c.factura===f.id).slice(-4).map(c=>({fecha:c.fecha,hora:c.hora,accion:c.accion})),
    anticipo:!!f.anticipo,notas:(s.fin?.notas||[]).filter(n=>n.factura===f.id).map(n=>({id:n.id,fecha:n.fecha,total:n.total,motivo:n.motivo}))};
}
function vistaCxc(s){
  const fs=[...s.cxc].sort((a,b)=>a.vence.localeCompare(b.vence));
  const abiertas=fs.filter(ABIERTA),pagadas=fs.filter(f=>!ABIERTA(f)&&!f.anticipo).slice(-25);
  const anticipos=fs.filter(f=>f.anticipo);
  const todas=s.movimientos.filter(m=>m.tipo==='INGRESO').slice(-40).reverse().map(m=>{
    const f=s.cxc.find(x=>x.id===m.doc),c=f?cobrosDe(s,f).find(x=>x.id===m.id):null;
    return {id:m.id,ref:m.ref,fecha:m.fecha,hora:m.hora||null,cliente:f?nomCli(s,f.cliente):'—',factura:m.doc,anticipo:!!f?.anticipo,importe:m.importe,medio:m.medio||medioDePago(m.ref),modalidad:c?.modalidad||'—',antes:c?.antes??null,despues:c?.despues??null,
      cuenta:s.fin?SUBCUENTAS.REC:'Cuenta bancaria única',conciliacion:estConc(s,m),revertido:!!m.revertido};
  });
  const sinId=s.banco.filter(b=>b.sinIdentificar).map(b=>({id:b.id,fecha:b.fecha,ref:b.ref,importe:b.importe,glosa:b.glosa}));
  const cl=clientesFicha(s);
  const prom=ficha=>{const pagadas=s.cxc.filter(f=>f.cliente===ficha.id&&f.pagadaEn&&!f.anticipo);return pagadas.length?r1(suma(pagadas,f=>diasEntre(f.emitida,f.pagadaEn))/pagadas.length):null;};
  const total=dinero(suma(abiertas,f=>f.saldo)),vencido=dinero(suma(abiertas.filter(f=>f.vence<s.hoy),f=>f.saldo));
  return {
    total,vencido,facturasAbiertas:abiertas.length,porVencer7:dinero(suma(abiertas.filter(f=>f.vence>=s.hoy&&f.vence<=sumarDias(s.hoy,7)),f=>f.saldo)),
    anticipos:{pendientes:dinero(suma(anticipos.filter(f=>f.saldo>0.004),f=>f.saldo)),filas:anticipos.filter(f=>f.saldo>0.004).map(f=>({id:f.id,caso:f.caso,cliente:nomCli(s,f.cliente),total:f.total,saldo:f.saldo,emitida:f.emitida})),
      recibidos:dinero(suma(anticipos,f=>f.cobrado))},
    facturas:[...abiertas.slice(0,70),...pagadas].map(f=>filaCxc(s,f)),aging:aging(s,abiertas),cobros:todas,sinIdentificar:sinId,
    clientes:cl.map(c=>({...c,...fichaCrediticia(s,c,c),historial:historialCliente(s,c.id).slice(0,50),diasPagoPromedio:prom(c),facturas:undefined,ultimoCobro:s.movimientos.filter(m=>m.tipo==='INGRESO'&&!m.revertido&&s.cxc.some(f=>f.id===m.doc&&f.cliente===c.id)).at(-1)?.fecha||null})),
    cobranza:(s.fin?.cobranza||[]).slice(-30).reverse().map(c=>({...c,clienteNombre:nomCli(s,c.cliente)})),
    etapas:ETAPAS_COBRANZA.map(([d,t])=>({dias:d,accion:t})),
    notas:(s.fin?.notas||[]).slice(-15).reverse()
  };
}


// ---------- Historial crediticio por cliente ----------
// Es de Finanzas: Comercial solo recibe el resultado (cuánto crédito tiene disponible y si el abono inicial ya se confirmó).
const TIPOS_HIST={FACTURA:'Factura a crédito',ANTICIPO_FACTURA:'Anticipo pedido',COBRO_PARCIAL:'Abono',COBRO_TOTAL:'Pago total',VENCIDA:'Vencimiento sin pago',NOTA_CREDITO:'Nota de crédito',ABONO_SOLICITADO:'Abono inicial pedido',ANTICIPO_SOLICITADO:'Anticipo pedido',ABONO_RECIBIDO:'Abono inicial pagado',ABONO_NO_PAGADO:'Abono inicial no pagado',CAMBIO_SIN_CREDITO:'Cambio a pago sin crédito',RESTRICCION:'Restricción de crédito',RESTRICCION_LEVANTADA:'Restricción levantada'};
function historialCliente(s,id){
  const ev=[],fs=s.cxc.filter(f=>f.cliente===id);
  for(const h of s.historialCredito||[])if(h.cliente===id)ev.push({fecha:h.fecha,hora:h.hora,tipo:h.tipo,detalle:h.detalle,monto:h.monto,factura:h.factura,caso:h.caso});
  for(const f of fs){
    const importe=dinero(f.subtotal+f.igv);
    ev.push({fecha:f.emitida,hora:null,tipo:f.anticipo?'ANTICIPO_FACTURA':'FACTURA',detalle:f.anticipo?`Anticipo ${f.id} por ${importe} para el pedido ${f.caso}.`:`Factura ${f.id} por ${importe}${f.anticipoAplicado?` (descuenta anticipo de ${f.anticipoAplicado})`:''}; ${diasEntre(f.emitida,f.vence)>0?`plazo de ${diasEntre(f.emitida,f.vence)} días, vence ${f.vence}`:'pago sin crédito, vence el mismo día'}.`,monto:f.total,factura:f.id,caso:f.caso});
    for(const c of cobrosDe(s,f)){
      if(c.revertido)continue;
      const tarde=!f.anticipo&&c.despues<=0.004?diasEntre(f.vence,c.fecha):null;
      ev.push({fecha:c.fecha,hora:c.hora,tipo:c.despues<=0.004?'COBRO_TOTAL':'COBRO_PARCIAL',monto:c.importe,factura:f.id,caso:f.caso,
        detalle:c.despues<=0.004?`Pagó ${c.importe} y canceló ${f.id}${tarde===null?'':tarde<=0?` (${-tarde} día(s) antes de vencer)`:` (${tarde} día(s) después del vencimiento)`}. Finanzas confirmó el pago.`:`Abonó ${c.importe} a ${f.id}; le queda ${c.despues}. Pago por ${c.medio.toLowerCase()}.`});
    }
    if(!f.anticipo&&f.saldo>0.004&&f.vence<s.hoy)ev.push({fecha:f.vence,hora:null,tipo:'VENCIDA',detalle:`${f.id} venció el ${f.vence} y sigue con saldo de ${f.saldo}.`,monto:f.saldo,factura:f.id,caso:f.caso});
  }
  for(const n of s.fin?.notas||[])if(n.cliente===id)ev.push({fecha:n.fecha,hora:null,tipo:'NOTA_CREDITO',detalle:`${n.motivo}: se descuentan ${n.total} de ${n.factura}.`,monto:n.total,factura:n.factura});
  for(const r of s.fin?.restricciones||[])if(r.cliente===id){ev.push({fecha:r.desde,hora:null,tipo:'RESTRICCION',detalle:`Línea de ${r.lineaAntes} baja a ${r.lineaNueva} hasta el ${r.hasta}.`,monto:r.lineaNueva});if(r.levantada)ev.push({fecha:r.levantada,hora:'08:00',tipo:'RESTRICCION_LEVANTADA',detalle:`La línea vuelve a ${r.lineaAntes}.`,monto:r.lineaAntes});}
  return ev.sort((a,b)=>`${b.fecha} ${b.hora||'99'}`.localeCompare(`${a.fecha} ${a.hora||'99'}`)).map(e=>({...e,etiqueta:TIPOS_HIST[e.tipo]}));
}
function fichaCrediticia(s,cl,base){
  const fs=s.cxc.filter(f=>f.cliente===cl.id&&!f.anticipo),pagadas=fs.filter(f=>f.saldo<=0.004&&f.pagadaEn),h=s.historialCredito||[];
  const TOL=3;   // hasta 3 días de atraso se tolera: los pagos suelen llegar con la transferencia del día siguiente
  const aTiempo=pagadas.filter(f=>diasEntre(f.vence,f.pagadaEn)<=TOL),tarde=pagadas.filter(f=>diasEntre(f.vence,f.pagadaEn)>TOL);
  const puntualidad=pagadas.length?r1(aTiempo.length/pagadas.length*100,0):null;
  const atrasoMedio=tarde.length?r1(suma(tarde,f=>diasEntre(f.vence,f.pagadaEn))/tarde.length):0;
  const diasPago=pagadas.length?r1(suma(pagadas,f=>diasEntre(f.emitida,f.pagadaEn))/pagadas.length):null;
  const vencidas=fs.filter(f=>f.saldo>0.004&&diasEntre(f.vence,s.hoy)>TOL),maxMora=vencidas.length?Math.max(...vencidas.map(f=>diasEntre(f.vence,s.hoy))):0;
  const abonos=s.movimientos.filter(m=>m.tipo==='INGRESO'&&!m.revertido&&fs.some(f=>f.id===m.doc)&&fs.find(f=>f.id===m.doc).total>m.importe+0.004).length;
  const cnt=t=>h.filter(x=>x.cliente===cl.id&&x.tipo===t).length;
  const pedidos=s.casos.filter(c=>c.cliente===cl.id&&c.pedido).length,aCredito=s.casos.filter(c=>c.cliente===cl.id&&c.pedido&&(c.pago==='CREDITO')).length;
  let cal,motivo;
  if(!cl.linea)cal={id:'SIN_CREDITO',texto:'Sin crédito'},motivo='Este cliente no tiene línea de crédito: paga en la entrega o con anticipo.';
  else if(!pagadas.length&&!vencidas.length)cal={id:'SIN_HISTORIAL',texto:'Sin historial'},motivo='Aún no cancela ninguna factura a crédito; la calificación se arma con sus pagos.';
  else if(maxMora>30||(puntualidad!==null&&puntualidad<50))cal={id:'D',texto:'Riesgo alto'},motivo=maxMora>30?`Tiene facturas vencidas hace más de 30 días (${maxMora}).`:`Solo ${puntualidad} % de sus facturas se pagó a tiempo.`;
  else if(maxMora>15||(puntualidad!==null&&puntualidad<70))cal={id:'C',texto:'Riesgo medio'},motivo=maxMora>15?`Tiene mora de ${maxMora} días.`:`${puntualidad} % de pagos a tiempo.`;
  else if(maxMora>0||cnt('ABONO_NO_PAGADO')||(puntualidad!==null&&puntualidad<90))cal={id:'B',texto:'Buen pagador'},motivo=maxMora>0?`Tiene una factura vencida (${maxMora} días).`:cnt('ABONO_NO_PAGADO')?'Dejó de pagar un abono inicial en el plazo.':`${puntualidad} % de pagos a tiempo.`;
  else cal={id:'A',texto:'Excelente pagador'},motivo=`${puntualidad} % de pagos a tiempo y sin deuda vencida.`;
  const pendientes=s.casos.filter(c=>c.cliente===cl.id&&c.estado==='ABIERTO'&&!c.pedido&&c.credito?.abonoMinimo&&abonoPendiente(s,c)>0).map(c=>({caso:c.id,monto:abonoPendiente(s,c),desde:c.credito.fecha}));
  const condicion=cl.linea?`Línea de ${cl.linea}, plazo de ${cl.plazo} días: paga por abonos en cualquier momento o el total antes de vencer.`:'Sin crédito: paga en la entrega o con anticipo.';
  return {calificacion:cal,motivo,puntualidad,atrasoMedio,diasPagoPromedio:diasPago,maxMora,facturasPagadas:pagadas.length,facturasAbiertas:fs.filter(f=>f.saldo>0.004).length,abonos,pedidos,pedidosACredito:aCredito,
    abonosIniciales:{pedidos:cnt('ABONO_SOLICITADO')+cnt('ANTICIPO_SOLICITADO'),pagados:cnt('ABONO_RECIBIDO'),noPagados:cnt('ABONO_NO_PAGADO'),cambiosASinCredito:cnt('CAMBIO_SIN_CREDITO')},pendientes,condicion,tolerancia:TOL,
    comercial:cl.linea?`Comercial ve: disponible ${base.disponible}${pendientes.length?`; hay un abono inicial pendiente que detiene el pedido`:''}.`:'Comercial ve: sin crédito.'};
}

// ---------- Cuentas por pagar ----------
function vistaCxp(s){
  const F=s.fin,hoy=s.hoy,filas=[];
  const prio=(vence,critica=false,retenida=false)=>critica?'CRITICA':retenida?'ALTA':vence<=sumarDias(hoy,3)?'ALTA':vence<=sumarDias(hoy,10)?'MEDIA':'BAJA';
  for(const c of s.compras){
    if(c.estado==='ANULADA'||!(c.aceptada>0||c.factura))continue;
    const f=c.factura,val=dinero(c.aceptada*c.precio*(1+IGV)),importe=f?f.total:val;
    const documental=!f?'SIN_FACTURA':f.estado==='BLOQUEADA'?'CON_DIFERENCIAS':'COTEJADA';
    const contable=f?.estado==='PAGADA'?'PAGADA':f&&f.estado==='APROBADA'?'FACTURA_RECONOCIDA':'PROVISIONADA';
    const vence=f?.vence||sumarDias(c.recibida?c.recepciones?.at(-1)?.fecha||hoy:hoy,15);
    const pagoEstado=f?.estado==='PAGADA'?'PAGADO':f?.estado==='BLOQUEADA'?'RETENIDO':f?(f.vence<=hoy?'POR_PAGAR_HOY':'PROGRAMADO'):'SIN_PROGRAMAR';
    filas.push({id:f?.id||`${c.id} (sin factura)`,acreedor:limpia(c.proveedorNombre),tipo:'Compra de materiales',oc:c.id,recepcion:`${c.aceptada} de ${c.cantidad} aceptadas`,factura:f?.id||null,estadoDocumental:documental,estadoContable:contable,
      importe,condicion:limpia(s.proveedores.find(p=>p.id===c.proveedor)?.pago||'15 días'),vence,programado:f&&f.estado==='APROBADA'?vence:null,pagado:c.pago?.monto||0,pagadoEl:c.pago?.fecha||null,saldo:f?.estado==='PAGADA'?0:importe,
      prioridad:f?.estado==='PAGADA'?null:prio(vence,false,f?.estado==='BLOQUEADA'),estadoPago:pagoEstado,diferencias:(f?.diferencias||[]).map(d=>d.texto),detalle:{orden:`${c.cantidad} × ${c.precio}`,recibido:c.aceptada,facturado:f?`${f.cantidad} × ${f.precio}`:null}});
  }
  for(const g of s.contingencias||[])filas.push({id:g.id,acreedor:'Servicio de terceros',tipo:g.nombre,oc:null,recepcion:g.motivo,factura:null,estadoDocumental:'COTEJADA',estadoContable:g.pago?'PAGADA':'FACTURA_RECONOCIDA',importe:g.total,condicion:'7 días',vence:g.vence,programado:g.pago?null:g.vence,
    pagado:g.pago?.monto||0,pagadoEl:g.pago?.fecha||null,saldo:g.pago?0:g.total,prioridad:g.pago?null:prio(g.vence),estadoPago:g.pago?'PAGADO':g.vence<=hoy?'POR_PAGAR_HOY':'PROGRAMADO',diferencias:[],detalle:{}});
  for(const x of F?.extras||[])filas.push({id:x.id,acreedor:x.acreedor,tipo:'Obligación extraordinaria',oc:null,recepcion:x.concepto,factura:null,estadoDocumental:'COTEJADA',estadoContable:x.estado==='PAGADA'?'PAGADA':'FACTURA_RECONOCIDA',importe:x.total,condicion:'2 días',vence:x.vence,programado:x.estado==='PAGADA'?null:x.vence,
    pagado:x.pago?x.total:0,pagadoEl:x.pago?.fecha||null,saldo:x.pago?0:x.total,prioridad:x.pago?null:'ALTA',estadoPago:x.pago?'PAGADO':'PROGRAMADO',diferencias:[],detalle:{}});
  if(F)for(const [clave,fecha,concepto,monto,tipo] of calendarioPagosFijos(s).slice(-9)){
    const pagado=!!F.pagos[clave];
    filas.push({id:clave,acreedor:tipo==='PLANILLA'?'Personal':tipo==='TRIBUTOS'?'SUNAT':'Proveedores de servicios',tipo:tipo==='PLANILLA'?'Planilla':tipo==='TRIBUTOS'?'Tributos (IGV y renta)':'Servicios',oc:null,recepcion:concepto,factura:null,estadoDocumental:'COTEJADA',estadoContable:pagado?'PAGADA':'FACTURA_RECONOCIDA',
      importe:monto,condicion:`Día ${fecha.slice(8)} del mes siguiente`,vence:fecha,programado:pagado?null:fecha,pagado:pagado?monto:0,pagadoEl:pagado?s.movimientos.find(m=>m.ref===F.pagos[clave])?.fecha:null,saldo:pagado?0:monto,prioridad:pagado?null:(tipo==='SERVICIOS'?prio(fecha):'CRITICA'),estadoPago:pagado?'PAGADO':fecha<=hoy?'POR_PAGAR_HOY':'PROGRAMADO',diferencias:[],detalle:{}});
  }
  const abiertas=filas.filter(f=>f.saldo>0);
  const necesidad7=dinero(suma(pagosProximos(s,7),x=>x.monto)),S=saldosCuentas(s);
  const prog=pagosProximos(s,14).map(p=>({...p,estado:'PROGRAMADO'}));
  const liquidez=S?{necesidad7,pagos:S.PAG,alcanza:S.PAG+S.REC>=necesidad7,
    texto:S.PAG>=necesidad7?`La cuenta de pagos cubre los ${prog.filter(x=>x.fecha<=sumarDias(hoy,7)).length} pago(s) de los próximos 7 días.`:S.PAG+S.REC>=necesidad7?`Faltan ${dinero(necesidad7-S.PAG)} en la cuenta de pagos: Tesorería los traslada hoy desde la cuenta recaudadora.`:`No alcanza ni con la recaudadora: se usaría la reserva (${S.RES}).`}:null;
  const pagados=s.movimientos.filter(m=>m.tipo==='EGRESO'&&!m.reversa).slice(-40).reverse().map(m=>({id:m.id,ref:m.ref,fecha:m.fecha,hora:m.hora||null,concepto:m.gasto?.concepto||(m.doc?`Pago de ${m.doc}`:'Pago'),importe:m.importe,desde:S?SUBCUENTAS[subDe(m)]:'Cuenta bancaria única',conciliacion:estConc(s,m)}));
  return {
    porPagar:dinero(suma(abiertas,f=>f.saldo)),vencido:dinero(suma(abiertas.filter(f=>f.vence<hoy),f=>f.saldo)),vence7:dinero(suma(abiertas.filter(f=>f.vence<=sumarDias(hoy,7)),f=>f.saldo)),retenidas:filas.filter(f=>f.estadoPago==='RETENIDO').length,
    sinFactura:dinero(suma(filas.filter(f=>f.estadoDocumental==='SIN_FACTURA'),f=>f.importe)),
    filas:[...abiertas.sort((a,b)=>a.vence.localeCompare(b.vence)),...filas.filter(f=>f.saldo<=0).slice(-20).reverse()],programacion:prog,liquidez,pagados,
    aging:aging(s,abiertas.map(f=>({vence:f.vence,saldo:f.saldo}))),compromisos:provVista(s).compromisos
  };
}

// ---------- Tesorería ----------
function vistaTesoreria(s){
  const F=s.fin,S=saldosCuentas(s),necesidad=dinero(suma(pagosProximos(s,7),x=>x.monto));
  const noConc=s.movimientos.slice(F?.movIni||0).filter(m=>!m.conciliado);
  const bancarioAjuste=sub=>dinero(suma(noConc.filter(m=>subDe(m)===sub),m=>m.tipo==='INGRESO'?-m.importe:m.importe));
  const cuentas=S?Object.keys(SUBCUENTAS).map(id=>{
    const contable=S[id],comprometido=id==='PAG'?necesidad:0,restringido=id==='RES'?Math.min(contable,PARAM_FIN.reservaMinima):0;
    return {id,nombre:SUBCUENTAS[id],contable,bancario:dinero(contable+bancarioAjuste(id)),comprometido,restringido,disponible:dinero(contable-comprometido-restringido),
      uso:{REC:'Recibe los cobros de clientes',PAG:'Paga proveedores, planilla, servicios y tributos',RES:'Último recurso para pagar a tiempo (no se toca si hay otra salida)',CHI:'Gastos menores en efectivo'}[id]};
  }):[];
  const estados={};for(const m of s.movimientos.slice(F?.movIni||0))estados[estConc(s,m)]=(estados[estConc(s,m)]||0)+1;
  const pendientes=s.movimientos.slice(F?.movIni||0).filter(m=>estConc(s,m)!=='CONCILIADO').slice(-15).reverse().map(m=>({id:m.id,fecha:m.fecha,ref:m.ref,tipo:m.tipo,importe:m.importe,estado:estConc(s,m)}));
  const esc=escenarios(s);
  return {cuentas,total:dinero(suma(cuentas,c=>c.contable)),traslados:(F?.traslados||[]).slice(-25).reverse().map(t=>({...t,deNombre:SUBCUENTAS[t.de],aNombre:SUBCUENTAS[t.a]})),
    conciliacion:{estados,pendientes},proximos:pagosProximos(s,14),necesidad7:necesidad,semanas:esc[0].semanas,
    nota:'Un traslado entre cuentas propias no es ingreso ni gasto: la caja total no cambia.'};
}

// ---------- Costos e inventarios ----------
function vistaCostos(s){
  const mat=id=>s.materiales.find(m=>m.id===id),prod=id=>s.productos.find(p=>p.id===id);
  const hojas=s.lotes.filter(l=>l.consumos&&l.cajas>0).slice(-14).reverse().map(l=>{
    const p=prod(l.producto),materiales=l.consumos.map(c=>({id:c.material,nombre:mat(c.material)?.nombre||c.material,cantidad:r1(c.cantidad,2),precio:mat(c.material)?.precio||0,monto:dinero(c.cantidad*(mat(c.material)?.precio||0))}));
    const total=dinero(l.cajas*p.costo),crudo=suma(materiales,x=>x.monto),factor=crudo>total&&crudo>0?total/crudo:1;
    // El costo estándar manda: si los materiales consumidos a precio de hoy lo superan, se muestran a escala para que la hoja sume el costo del lote.
    if(factor<1)for(const m of materiales)m.monto=dinero(m.monto*factor);
    const mats=dinero(suma(materiales,x=>x.monto));
    return {lote:l.id,producto:p.corto,fecha:l.producido,cajas:l.cajas,materiales,escalado:factor<1,totalMateriales:mats,conversion:dinero(total-mats),total,unitario:p.costo,precioVenta:p.precio,margenEstandar:r1((p.precio-p.costo)/p.precio*100),
      linea:l.equipo||null,estado:'Costo cerrado'};
  });
  const enCurso=s.plan.filter(o=>o.iniciada&&o.estado!=='TERMINADO'&&o.consumido).slice(-6).map(o=>({op:o.id,producto:prod(o.producto)?.corto,estado:o.estado,materialesALaFecha:dinero(suma(Object.entries(o.consumido),([k,q])=>q*(mat(k)?.precio||0))),cantidad:o.cantidad}));
  const viajes=(s.tms?.viajes||[]).filter(v=>v.costo?.efectivo).slice(-12).reverse().map(v=>{
    const total=v.costo.efectivo.total,kg=suma(v.paradas,p=>p.carga?.kg||0);
    let asign=v.paradas.map(p=>({caso:p.caso,cliente:p.nombreCliente,kg:p.carga?.kg||0,monto:kg>0?dinero(total*(p.carga?.kg||0)/kg):dinero(total/v.paradas.length)}));
    const dif=dinero(total-suma(asign,a=>a.monto));if(asign.length)asign[asign.length-1].monto=dinero(asign[asign.length-1].monto+dif);
    return {id:v.id,fecha:v.fecha,total,previsto:v.costo.previsto?.total??null,items:v.costo.efectivo.items.map(i=>({concepto:i.concepto,monto:i.monto})),asignado:asign};
  });
  const invMat=s.materiales.map(m=>({id:m.id,nombre:m.nombre,unidad:m.unidad,stock:r1(m.stock,2),precio:m.precio,valor:dinero(m.stock*m.precio)}));
  const stockProd=id=>s.lotes.filter(l=>l.producto===id&&!['RECHAZADO','AGOTADO'].includes(l.estado)).reduce((t,l)=>t+l.cajas,0);
  const invProd=s.productos.map(p=>({id:p.id,nombre:p.corto,cajas:stockProd(p.id),costo:p.costo,valor:dinero(stockProd(p.id)*p.costo)}));
  const E=estadosFinancieros(s),libroMat=E.mayor.find(c=>c.cuenta===24)?.saldo||0,libroProd=E.mayor.find(c=>c.cuenta===21)?.saldo||0;
  // Kardex: movimientos reales de cada artículo; el saldo se reconstruye hacia atrás desde el stock actual.
  const kardex=[];
  for(const m of s.materiales){
    const mov=[];
    for(const c of s.compras.filter(c=>c.material===m.id))for(const r of c.recepciones||[])if(r.aceptada>0)mov.push({fecha:r.fecha,doc:c.id,tipo:'Entrada',cantidad:r.aceptada,precio:c.precio});
    for(const l of s.lotes)for(const c of l.consumos||[])if(c.material===m.id)mov.push({fecha:l.producido,doc:l.id,tipo:'Salida',cantidad:-c.cantidad,precio:m.precio});
    kardex.push(kardexDe(m.id,m.nombre,mov.sort((a,b)=>a.fecha.localeCompare(b.fecha)),m.stock));
  }
  for(const p of s.productos){
    const mov=[];
    for(const l of s.lotes.filter(l=>l.producto===p.id&&l.consumos))mov.push({fecha:l.producido,doc:l.id,tipo:'Entrada',cantidad:l.cajas,precio:p.costo});
    for(const f of s.cxc)for(const l of f.lineas||[])if(l.producto===p.id)mov.push({fecha:f.emitida,doc:f.id,tipo:'Salida',cantidad:-l.cajas,precio:p.costo});
    kardex.push(kardexDe(p.id,p.corto,mov.sort((a,b)=>a.fecha.localeCompare(b.fecha)),stockProd(p.id)));
  }
  return {hojas,enCurso,viajes,inventario:{materiales:invMat,productos:invProd,totalMateriales:dinero(suma(invMat,x=>x.valor)),totalProductos:dinero(suma(invProd,x=>x.valor)),libroMateriales:libroMat,libroProductos:libroProd,
    nota:'El almacén se valoriza a precio de lista; el libro lleva el costo estándar. La diferencia se muestra tal cual: no se ajusta a la fuerza.'},kardex,
    metodo:'Costo estándar por producto; los materiales salen al precio vigente; el costo logístico de cada viaje se reparte entre sus pedidos por peso y la suma siempre da el total del viaje.'};
}
function kardexDe(id,nombre,mov,stockActual){
  const ult=mov.slice(-12);let saldo=stockActual;
  const filas=[];
  for(let i=ult.length-1;i>=0;i--){filas.unshift({...ult[i],saldo:r1(saldo,2)});saldo=saldo-ult[i].cantidad;}
  // costo promedio móvil hacia adelante
  let q=Math.max(0,saldo),c=filas[0]?.precio||0;
  for(const f of filas){if(f.cantidad>0){c=(q*c+f.cantidad*f.precio)/(q+f.cantidad);q+=f.cantidad;}else q+=f.cantidad;f.promedio=r1(c,3);f.valor=dinero(f.saldo*c);}
  return {id,nombre,stock:r1(stockActual,2),movimientos:filas,omitidos:mov.length-ult.length};
}

// ---------- Contabilidad, activos y tributos ----------
function vistaContabilidad(s,E){
  const F=s.fin,libro=E.libro;
  const diario=libro.slice(-60).reverse().map(a=>({id:a.id,fecha:a.fecha,fuente:a.fuente,ref:a.ref,glosa:a.glosa,total:a.total,lineas:a.lineas.map(l=>({cuenta:l.cuenta,nombre:CUENTAS[l.cuenta].nombre,debe:l.debe,haber:l.haber}))}));
  const comprobacion=E.mayor.map(m=>({cuenta:m.cuenta,nombre:m.nombre,tipo:m.tipo,debe:m.debe,haber:m.haber,saldo:m.saldo}));
  const af=activosFijos(s),dMes=F?devengoMes(s,s.hoy.slice(0,7)):null;
  const dias=F?Math.max(0,diasEntre(F.desde,s.hoy)):0;
  const acum=a=>dinero(a.depAperturaAcum+(F?a.mensual*Math.max(0,dias)/30:0));
  const activos=af.map(a=>({...a,acumulada:Math.min(a.valor-a.residual,acum(a)),enLibros:dinero(a.valor-Math.min(a.valor-a.residual,acum(a)))}));
  const reemplazos=(s.mant?.reemplazos||[]).filter(r=>r.costoReemplazo!==undefined||r.costo!==undefined);
  const meses=[...new Set(s.cxc.filter(f=>f.caso&&!f.anticipo).map(f=>f.emitida.slice(0,7)))].sort();
  const igv=meses.map(m=>{
    const ventas=s.cxc.filter(f=>f.caso&&!f.anticipo&&f.emitida.slice(0,7)===m),base=dinero(suma(ventas,f=>f.subtotal)),igvV=dinero(suma(ventas,f=>f.igv)-suma((F?.notas||[]).filter(n=>n.fecha.slice(0,7)===m),n=>n.igv));
    const compras=s.compras.filter(c=>c.factura&&['APROBADA','PAGADA'].includes(c.factura.estado)&&c.factura.fecha.slice(0,7)===m);
    const igvC=dinero(suma(compras,c=>c.factura.igv)+suma((s.contingencias||[]).filter(g=>g.fecha.slice(0,7)===m),g=>g.igv)+(F?devengoMes(s,m).servicios*IGV:0));
    return {mes:m,ventasBase:base,igvVentas:igvV,igvCompras:dinero(igvC),igvNeto:dinero(igvV-igvC),renta:F?rentaMes(s,m):null,pagado:F?!!F.pagos[`TRB:${m}`]:null};
  });
  const regVentas=s.cxc.filter(f=>f.caso&&!f.anticipo).slice(-25).reverse().map(f=>({fecha:f.emitida,doc:f.id,cliente:nomCli(s,f.cliente),ruc:s.clientes.find(c=>c.id===f.cliente)?.ruc||'',base:f.subtotal,igv:f.igv,total:dinero(f.subtotal+f.igv)}));
  const regCompras=s.compras.filter(c=>c.factura&&['APROBADA','PAGADA'].includes(c.factura.estado)).slice(-25).reverse().map(c=>({fecha:c.factura.fecha,doc:c.factura.id,proveedor:limpia(c.proveedorNombre),base:c.factura.base,igv:c.factura.igv,total:c.factura.total}));
  return {diario,comprobacion,cuadra:E.cuadra,cierres:(F?.cierres||[]).slice(-12).reverse(),activos,
    totalActivos:{valor:dinero(suma(activos,a=>a.valor)),acumulada:dinero(suma(activos,a=>a.acumulada)),enLibros:dinero(suma(activos,a=>a.enLibros)),mensual:dinero(suma(activos,a=>a.mensual))},
    depreciacionMes:dMes?.depreciacion??null,capex:reemplazos.map(r=>({activo:r.activo||r.equipo||'—',estado:r.estado,monto:r.costoReemplazo??r.costo??null})),
    vehiculos:{n:(s.vehiculos||[]).length,nota:'Los vehículos no tienen valor de adquisición registrado: no se deprecian (ND) hasta cargarlo.'},
    parametros:PARAM_FIN.nota,igv,regVentas,regCompras,
    notasCredito:(F?.notas||[]).length,planCuentas:Object.entries(CUENTAS).map(([k,v])=>({cuenta:Number(k),nombre:v.nombre,tipo:v.tipo}))};
}
function vistaGastos(s){
  const F=s.fin;if(!F)return null;
  const m=s.hoy.slice(0,7),E=ejecucionCentros(s,m),prev=sumarDias(m+'-01',-1).slice(0,7);
  const planillaPagada=!!F.pagos[`PLN:${prev}`];
  return {mes:m,centros:Object.values(E).map(c=>({id:c.id,nombre:c.nombre,planilla:c.planilla,servicios:c.servicios,terceros:c.terceros,compras:c.compras,viajes:c.viajes,depreciacion:c.depreciacion,total:c.ejecutado})),
    planilla:{devengada:dinero(suma(Object.values(E),c=>c.planilla)),mesAnteriorPagada:planillaPagada,nota:'La planilla se devenga cada día y se paga el día 5 del mes siguiente: devengar no es pagar.'}};
}

// ---------- Gerencial ----------
function serieDiaria(libro,desde,hasta){
  const por={};
  for(const a of libro){
    if(a.fecha<desde||a.fecha>hasta)continue;
    const d=por[a.fecha]||(por[a.fecha]={fecha:a.fecha,ventas:0,costo:0,cargas:0,gastos:0,caja:0});
    for(const l of a.lineas){
      const c=CUENTAS[l.cuenta];
      if(l.cuenta===70)d.ventas+=l.haber-l.debe;else if(l.cuenta===69)d.costo+=l.debe-l.haber;else if(l.cuenta===79)d.cargas+=l.haber-l.debe;else if(c.tipo==='GASTO')d.gastos+=l.debe-l.haber;
      if(l.cuenta===10)d.caja+=l.debe-l.haber;
    }
  }
  return Object.values(por).sort((a,b)=>a.fecha.localeCompare(b.fecha)).map(d=>({...d,ventas:dinero(d.ventas),costo:dinero(d.costo),cargas:dinero(d.cargas),gastos:dinero(d.gastos),caja:dinero(d.caja),resultado:dinero(d.ventas-d.costo+d.cargas-d.gastos)}));
}
const sumaPeriodo=(serie,desde,hasta)=>{const x=serie.filter(d=>d.fecha>=desde&&d.fecha<=hasta);return {ventas:dinero(suma(x,d=>d.ventas)),costo:dinero(suma(x,d=>d.costo)),utilidadBruta:dinero(suma(x,d=>d.ventas-d.costo)),cargas:dinero(suma(x,d=>d.cargas)),gastos:dinero(suma(x,d=>d.gastos)),resultado:dinero(suma(x,d=>d.resultado)),caja:dinero(suma(x,d=>d.caja)),dias:x.length};};

function proyeccionCompleta(s,dias,{retraso=0,factorPagos=1,factorVentas=1}={}){
  const base=proyeccionCaja(s,{dias,retrasoCobros:retraso,factorPagos}),F=s.fin;
  const ult14=s.cxc.filter(f=>f.caso&&!f.anticipo&&f.emitida>sumarDias(s.hoy,-14)),ventaDia=suma(ult14,f=>f.total)/14*factorVentas;
  const plazoMedio=ult14.length?suma(ult14,f=>diasEntre(f.emitida,f.vence))/ult14.length:15;
  const comprasDia=suma(s.compras.flatMap(c=>(c.recepciones||[]).filter(r=>r.fecha>sumarDias(s.hoy,-14)).map(r=>r.aceptada*c.precio*(1+IGV))),x=>x)/14*factorPagos;
  const fijoMes=F?dinero(suma(CENTROS,c=>c.planilla+c.servicios*(1+IGV))):0;
  let saldo=base.cajaHoy;const filas=[];
  base.semanas.forEach((w,i)=>{
    const nuevosCobros=Math.max(0,(i*7+7)-(plazoMedio+retraso))>0?ventaDia*Math.min(7,(i*7+7)-(plazoMedio+retraso)):0;
    const nuevosPagos=Math.max(0,(i*7+7)-30)>0?comprasDia*Math.min(7,(i*7+7)-30):0;
    const fijos=fijoMes/30*7*factorPagos;
    const cob=dinero(w.cobros+nuevosCobros),pag=dinero(w.pagos+nuevosPagos+fijos);saldo=dinero(saldo+cob-pag);
    filas.push({desde:w.desde,cobros:cob,pagos:pag,final:saldo});
  });
  return {filas,minimo:Math.min(...filas.map(f=>f.final)),final:filas.at(-1)?.final??base.cajaHoy,ventaDia:dinero(ventaDia),plazoMedio:r1(plazoMedio)};
}

function vistaGer(s,E,cxc,cxp,tes,costos,cont){
  const F=s.fin,libro=E.libro,desde=F?.desde||s.apertura?.fecha||s.d0;
  const serie=serieDiaria(libro,desde,s.hoy);
  const saldo=c=>E.mayor.find(x=>x.cuenta===c)?.saldo||0;
  const mesIni=`${s.hoy.slice(0,7)}-01`,trimIni=`${s.hoy.slice(0,4)}-${String(Math.floor((+s.hoy.slice(5,7)-1)/3)*3+1).padStart(2,'0')}-01`,anioIni=`${s.hoy.slice(0,4)}-01-01`;
  const hoyR=sumaPeriodo(serie,s.hoy,s.hoy),sem=sumaPeriodo(serie,sumarDias(s.hoy,-6),s.hoy),mes=sumaPeriodo(serie,mesIni,s.hoy),trim=sumaPeriodo(serie,trimIni,s.hoy),anio=sumaPeriodo(serie,anioIni,s.hoy),acum=sumaPeriodo(serie,desde,s.hoy);
  const meses=[...new Set(serie.map(d=>d.fecha.slice(0,7)))].map(m=>({mes:m,...sumaPeriodo(serie,`${m}-01`,finMes(m))}));
  const ult=serie.slice(-14).map(d=>({fecha:d.fecha,ventas:d.ventas,resultado:d.resultado,caja:d.caja}));
  let cajaAcum=E.flujo.inicial;const cajaSerie=serie.map(d=>{cajaAcum=dinero(cajaAcum+d.caja);return {fecha:d.fecha,caja:cajaAcum};});
  // Balance a fechas de corte
  const cortes=[...new Set([s.hoy,sumarDias(s.hoy,-7),sumarDias(s.hoy.slice(0,7)+'-01',-1),desde].filter(f=>f>=desde))].sort().reverse();
  const balances=cortes.map(f=>{const e=f===s.hoy?E:estadosFinancieros(s,{hasta:f});return {fecha:f,activos:e.situacion.activos.map(a=>({cuenta:a.cuenta,nombre:CUENTAS[a.cuenta].nombre,v:a.v})).concat(e.situacion.creditoFiscal>0?[{cuenta:40,nombre:'Crédito fiscal (IGV a favor)',v:e.situacion.creditoFiscal}]:[]),totalActivo:e.situacion.totalActivo,
    pasivos:e.situacion.pasivos.filter(p=>p.v!==0).map(p=>({cuenta:p.cuenta,nombre:CUENTAS[p.cuenta].nombre,v:p.v})),totalPasivo:e.situacion.totalPasivo,capital:e.situacion.capital,resultado:e.situacion.resultadoPeriodo,patrimonio:e.situacion.patrimonio,cuadra:e.situacion.cuadra};});
  const activoCorr=dinero(saldo(10)+saldo(12)+saldo(21)+saldo(24)+E.situacion.creditoFiscal),pasivoCorr=E.situacion.totalPasivo;
  const periodo=Math.max(1,diasEntre(desde,s.hoy)),ventas=E.resultados.ventas,costo=E.resultados.costoVentas;
  const compras=dinero(suma(s.compras.filter(c=>c.factura&&c.estado!=='ANULADA'),c=>c.factura.base||0));
  const gastosFijosMes=F?dinero(suma(CENTROS,c=>c.planilla+c.servicios)):null;
  const margenContrib=ventas>0?(ventas-costo)/ventas:null;
  const dso=ventas>0?r1(saldo(12)/ventas*periodo):null,dpo=compras>0?r1(saldo(42)/compras*periodo):null,dio=costo>0?r1((costos.inventario.totalMateriales+costos.inventario.totalProductos)/costo*periodo):null;
  const pagadas=s.cxc.filter(f=>f.pagadaEn&&!f.anticipo&&f.caso),aTiempo=pagadas.length?r1(pagadas.filter(f=>f.pagadaEn<=f.vence).length/pagadas.length*100,0):null;
  const gastoDiario=F?suma(E.mayor.filter(c=>c.tipo==='GASTO'&&c.cuenta!==69),c=>c.saldo)/periodo:null;
  const viajesTot=costos.viajes.reduce((t,v)=>t+v.total,0),cajasEntregadas=suma(s.cxc.filter(f=>f.caso&&!f.anticipo),f=>suma(f.lineas,l=>l.cajas));
  const ebitda=dinero(E.resultados.resultado+saldo(68)+saldo(88));
  const ind=[
    ['liquidez','Liquidez corriente',pasivoCorr>0?r1(activoCorr/pasivoCorr,2):ND('No hay deudas de corto plazo'),'veces','Activo corriente ÷ pasivo corriente','contabilidad'],
    ['prueba','Prueba ácida',pasivoCorr>0?r1((saldo(10)+saldo(12)+E.situacion.creditoFiscal)/pasivoCorr,2):ND('No hay deudas de corto plazo'),'veces','(Caja + por cobrar) ÷ pasivo corriente','contabilidad'],
    ['capital','Capital de trabajo',dinero(activoCorr-pasivoCorr),'S/','Activo corriente − pasivo corriente','contabilidad'],
    ['mbruto','Margen bruto',E.resultados.margenBruto??ND('Sin ventas'),'%','(Ventas − costo de ventas) ÷ ventas','rentabilidad'],
    ['moper','Margen operativo',ventas>0?r1((E.resultados.resultado+saldo(88))/ventas*100):ND('Sin ventas'),'%','Resultado antes de impuesto ÷ ventas','estados'],
    ['mneto','Margen neto',ventas>0?r1(E.resultados.resultado/ventas*100):ND('Sin ventas'),'%','Resultado ÷ ventas','estados'],
    ['ebitda','EBITDA',F?ebitda:ND('Requiere depreciación e impuesto registrados'),'S/','Resultado + depreciación + impuesto a la renta','estados'],
    ['roa','Rentabilidad sobre activos',E.situacion.totalActivo>0&&periodo>=28?r1(E.resultados.resultado/E.situacion.totalActivo*100):ND('Se calcula con al menos 28 días de historia'),'% del período','Resultado ÷ total de activos (no anualizado)','estados'],
    ['roe','Rentabilidad sobre patrimonio',E.situacion.patrimonio>0&&periodo>=28?r1(E.resultados.resultado/E.situacion.patrimonio*100):ND('Se calcula con al menos 28 días de historia'),'% del período','Resultado ÷ patrimonio (no anualizado)','estados'],
    ['endeud','Endeudamiento',E.situacion.totalActivo>0?r1(pasivoCorr/E.situacion.totalActivo*100):ND('Sin activos'),'%','Pasivo total ÷ activo total','contabilidad'],
    ['dso','Días de cobro (DSO)',dso??ND('Sin ventas'),'días',`Por cobrar ÷ ventas × ${periodo} días`,'cobros'],
    ['dpo','Días de pago (DPO)',dpo??ND('Sin compras facturadas'),'días',`Por pagar ÷ compras × ${periodo} días`,'pagos'],
    ['dio','Días de inventario (DIO)',dio??ND('Sin costo de ventas'),'días',`Inventarios ÷ costo de ventas × ${periodo} días`,'costos'],
    ['ciclo','Ciclo de conversión del efectivo',dso!==null&&dpo!==null&&dio!==null?r1(dso+dio-dpo):ND('Falta alguno de los tres días'),'días','DSO + DIO − DPO','costos'],
    ['rotinv','Rotación de inventarios',costo>0&&costos.inventario.totalProductos+costos.inventario.totalMateriales>0?r1(costo/(costos.inventario.totalProductos+costos.inventario.totalMateriales),2):ND('Sin inventario o sin costo de ventas'),'veces','Costo de ventas ÷ inventario','costos'],
    ['vencida','Cartera vencida',cxc.total>0?r1(cxc.vencido/cxc.total*100):ND('No hay cartera abierta'),'%','Vencido ÷ total por cobrar','cobros'],
    ['atiempo','Cobros a tiempo',aTiempo??ND('Aún no hay facturas cobradas'),'%','Facturas cobradas dentro de su plazo ÷ cobradas','cobros'],
    ['cobertura','Cobertura de caja',gastoDiario>0?r1(saldo(10)/gastoDiario):ND('Sin gastos operativos registrados'),'días','Caja ÷ gasto operativo diario','tesoreria'],
    ['equilibrio','Punto de equilibrio mensual',gastosFijosMes&&margenContrib>0?dinero(gastosFijosMes/margenContrib):ND('Requiere gastos fijos y margen'),'S/ de ventas','Gastos fijos del mes ÷ margen bruto %','estados'],
    ['logistica','Costo logístico por caja',cajasEntregadas>0&&viajesTot>0?r1(viajesTot/cajasEntregadas,2):ND('Sin viajes con costo real'),'S/ por caja','Costo de viajes ÷ cajas entregadas','costos']
  ].map(([id,nombre,valor,unidad,formula,fuente])=>({id,nombre,valor:typeof valor==='object'?null:valor,nd:typeof valor==='object'?valor.nd:null,unidad,formula,fuente}));

  const rent=rentabilidad(s);
  // Margen de contribución por pedido: ventas − costo de lo vendido − logística asignada al pedido.
  const logPorCaso={};for(const v of costos.viajes)for(const a of v.asignado)logPorCaso[a.caso]=dinero((logPorCaso[a.caso]||0)+a.monto);
  const pedidos=[...new Set(s.cxc.filter(f=>f.caso&&!f.anticipo).map(f=>f.caso))].slice(-15).reverse().map(id=>{
    const fs=s.cxc.filter(f=>f.caso===id&&!f.anticipo),v=dinero(suma(fs,f=>f.subtotal)),c=dinero(suma(fs,f=>suma(f.lineas,l=>l.costo))),lg=logPorCaso[id]??null;
    return {caso:id,cliente:nomCli(s,fs[0].cliente),ventas:v,costo:c,logistica:lg,margenBruto:dinero(v-c),contribucion:lg===null?null:dinero(v-c-lg),margen:v?r1((v-c)/v*100):null};
  });
  const rutas=costos.viajes.slice(0,8).map(v=>{const ing=dinero(suma(v.asignado,a=>suma(s.cxc.filter(f=>f.caso===a.caso&&!f.anticipo),f=>f.subtotal)/Math.max(1,(s.cxc.filter(g=>g.caso===a.caso&&!g.anticipo).length))));return {viaje:v.id,fecha:v.fecha,costo:v.total,paradas:v.asignado.length,ingresos:ing,resultado:dinero(ing-v.total)};});
  const precios={productos:s.productos.map(p=>({id:p.id,nombre:p.corto,costo:p.costo,lista:p.precio,puntos:s.cxc.filter(f=>(f.lineas||[]).some(l=>l.producto===p.id)).map(f=>({fecha:f.emitida,neto:f.lineas.find(l=>l.producto===p.id).neto})).slice(-30)})),
    materiales:s.materiales.map(m=>({id:m.id,nombre:m.nombre,actual:m.precio,puntos:s.compras.filter(c=>c.material===m.id&&c.estado!=='ANULADA').map(c=>({fecha:c.creada,precio:c.precio})).slice(-20)})).filter(m=>m.puntos.length)};
  // Presupuesto
  const mActual=s.hoy.slice(0,7),ej=F?ejecucionCentros(s,mActual):null,fm=F?devengoMes(s,mActual).factor:0,diasMes=new Date(Date.UTC(+mActual.slice(0,4),+mActual.slice(5,7),0)).getUTCDate();
  const trans=Math.max(1,+s.hoy.slice(8));
  const pres=ej?Object.values(ej).map(c=>{
    const comprometido=c.id==='ABA'?dinero(suma(s.compras.filter(x=>['ENVIADA','PARCIAL'].includes(x.estado)),x=>Math.max(0,x.cantidad-(x.aceptada||0))*x.precio)):0;
    const fijo=c.planilla+c.servicios,variable=c.ejecutado-fijo,proyeccion=dinero(fijo/(fm||1)+variable/(trans/diasMes)),prorr=dinero(c.vigente*trans/diasMes),desvio=prorr>0?r1((c.ejecutado-prorr)/prorr*100):null;
    const comp=[['planilla',c.planilla],['servicios',c.servicios],['terceros',c.terceros],['compras de materiales',c.compras],['viajes',c.viajes],['depreciación',c.depreciacion]].sort((a,b)=>b[1]-a[1])[0];
    return {id:c.id,nombre:c.nombre,original:c.original,vigente:c.vigente,reasignado:c.reasignado,ejecutado:c.ejecutado,comprometido,disponible:dinero(c.vigente-c.ejecutado-comprometido),porcentaje:c.porcentaje,prorrateado:prorr,desvio,
      semaforo:desvio===null?null:Math.abs(desvio)<=5?'NORMAL':desvio<0?'FAVORABLE':desvio<=10?'ALERTA':'CRITICO',proyeccion,causa:c.ejecutado>0?`Lo que más pesa: ${comp[0]} (${Math.round(comp[1]/c.ejecutado*100)} %)`:'Sin gasto aún'};
  }):null;
  // Proyecciones y liquidez
  const esc=[['conservador','Conservador: los clientes pagan 10 días tarde y los pagos suben 8 %',{retraso:10,factorPagos:1.08,factorVentas:0.9}],['esperado','Esperado: todo ocurre en su fecha',{}],['favorable','Favorable: los clientes pagan 3 días antes y las ventas suben 5 %',{retraso:-3,factorVentas:1.05}]]
    .map(([id,nombre,o])=>({id,nombre,...proyeccionCompleta(s,91,o)}));
  const resCaja=(lista,d)=>{const n=Math.min(lista.length,Math.ceil(d/7));return lista[n-1]?.final??null;};
  const proy={escenarios:esc.map(e=>({id:e.id,nombre:e.nombre,d7:resCaja(e.filas,7),d30:resCaja(e.filas,30),d90:resCaja(e.filas,90),minimo:dinero(e.minimo),semanas:e.filas.slice(0,13)})),
    reservaMinima:PARAM_FIN.reservaMinima,meses12:ND(periodo<90?`Hay ${periodo} días de historia; se necesitan al menos 90 para proyectar 12 meses sin inventar`:'Disponible'),
    metodo:'Lo ya facturado y comprado a su vencimiento + el promedio diario de los últimos 14 días de ventas y compras + gastos fijos del mes. Es una estimación y no cambia datos.'};
  const inmovilizado={porCobrar:dinero(saldo(12)),inventarios:dinero(costos.inventario.totalMateriales+costos.inventario.totalProductos),porPagar:dinero(saldo(42)),neto:dinero(saldo(12)+costos.inventario.totalMateriales+costos.inventario.totalProductos-saldo(42)),
    vencido:cxc.vencido,lectura:`Hay ${dinero(saldo(12))} en cobranza y ${dinero(costos.inventario.totalMateriales+costos.inventario.totalProductos)} en almacén; los proveedores financian ${dinero(saldo(42))}.`};
  // Escenarios «¿y si…?»: puros, a partir del último mes de resultados reales (se escala a 30 días).
  const base30=sumaPeriodo(serie,sumarDias(s.hoy,-29),s.hoy),esc30=30/Math.max(1,base30.dias);
  const bv=base30.ventas*esc30,bc=base30.costo*esc30,bg=base30.gastos*esc30,planillaMes=F?dinero(suma(CENTROS,c=>c.planilla)):0;
  const hipotesis=bv>0?[
    ['precio','El precio de venta baja 5 %',-0.05*bv,'Menos ingreso con el mismo costo'],
    ['costo','El costo de los materiales sube 8 %',-0.08*bc*0.6,'Se asume que 60 % del costo de ventas son materiales'],
    ['volumen','El volumen vendido baja 10 %',-0.10*(bv-bc),'Se pierde el margen de lo no vendido'],
    ['planilla','La planilla sube 10 %',-0.10*planillaMes,'Aumento de sueldos'],
    ['cobros','Los clientes pagan 10 días más tarde',0,'No cambia la utilidad; cambia la caja'],
    ['combinado','Precio −5 % y costo de materiales +8 %',-0.05*bv-0.08*bc*0.6,'Los dos a la vez']
  ].map(([id,nombre,dUtil,nota])=>({id,nombre,deltaUtilidad:dinero(dUtil),utilidadNueva:dinero(bv-bc-bg+dUtil),margenNuevo:r1((bv-bc-bg+dUtil)/(bv+(id==='precio'?-0.05*bv:id==='combinado'?-0.05*bv:id==='volumen'?-0.1*bv:0))*100),
    deltaCaja30:id==='cobros'?dinero(-Math.min(bv,esc[1].ventaDia*10)):dinero(dUtil),nota}))
    :[];
  const base={ventas30:dinero(bv),costo30:dinero(bc),gastos30:dinero(bg),utilidad30:dinero(bv-bc-bg)};
  // Reparar o reemplazar
  const reparar=(s.mant?.reemplazos||[]).slice(-6).reverse().map(r=>({id:r.id,activo:r.activo||r.equipo||null,estado:r.estado,decision:r.decision||null,reparar:r.costoReparar??null,reemplazar:r.costoReemplazo??r.costo??null,motivo:r.motivo||r.resumen||null}));
  const cae=cont.activos.map(a=>{const rem=Math.max(1,a.vidaUtil-a.edad),i=0.10,costo=s.activos.find(x=>x.id===a.id).costoReposicion;return {id:a.id,nombre:a.nombre,edad:a.edad,enLibros:a.enLibros,reposicion:costo,cae:dinero(costo*i/(1-(1+i)**-rem)),vidaRestante:rem};}).sort((x,y)=>y.edad-x.edad).slice(0,8);
  // Decisiones automáticas registradas
  const dec=[
    ...(F?.traslados||[]).slice(-8).map(t=>({fecha:t.fecha,hora:t.hora,tipo:'Traslado entre cuentas',detalle:`${SUBCUENTAS[t.de]} → ${SUBCUENTAS[t.a]}: ${t.monto}. ${t.motivo}`,resultado:'Ejecutado'})),
    ...(F?.reasignaciones||[]).slice(-6).map(r=>({fecha:r.fecha,hora:null,tipo:'Reasignación de presupuesto',detalle:`${NOMBRE_CENTRO[r.de]} → ${NOMBRE_CENTRO[r.a]}: ${r.monto}. ${r.motivo}`,resultado:'Ejecutada y registrada'})),
    ...(F?.cobranza||[]).slice(-8).map(c=>({fecha:c.fecha,hora:c.hora,tipo:'Cobranza escalonada',detalle:`${c.factura}: ${c.accion}`,resultado:'Enviada'})),
    ...(F?.restricciones||[]).slice(-4).map(r=>({fecha:r.desde,hora:null,tipo:'Restricción de crédito',detalle:`${nomCli(s,r.cliente)}: línea de ${r.lineaAntes} a ${r.lineaNueva} hasta el ${r.hasta}`,resultado:r.levantada?`Levantada el ${r.levantada}`:'Vigente'}))
  ].sort((a,b)=>`${b.fecha} ${b.hora||''}`.localeCompare(`${a.fecha} ${a.hora||''}`)).slice(0,20);
  const oportunidades=[];
  for(const p of rent.productos)if(p.margenReal!==null&&p.margenReal<p.margenLista-3)oportunidades.push(`${p.corto}: el margen real (${p.margenReal} %) está por debajo del de lista (${p.margenLista} %). Hay descuentos de ${p.descuentoMedio ?? 0} % de media.`);
  for(const c of cxc.clientes.filter(c=>c.vencido>0))oportunidades.push(`${c.nombre} debe ${c.vencido} vencidos: cobrarlos libera caja sin vender más.`);
  if(tes.cuentas[0]&&tes.cuentas[0].contable>tes.necesidad7*10&&tes.necesidad7>0)oportunidades.push(`La cuenta recaudadora acumula ${tes.cuentas[0].contable}, más de 10 veces lo que se paga en una semana. Es caja ociosa: conviene definir un destino (reserva, inversión de corto plazo o pago anticipado con descuento).`);
  const terc=suma(s.contingencias||[],g=>g.base);if(terc>0)oportunidades.push(`Los servicios de terceros suman ${dinero(terc)} desde el inicio: revisar si conviene más capacidad propia.`);
  return {ejecutivo:{caja:saldo(10),porCobrar:cxc.total,porPagar:cxp.porPagar,capital:dinero(activoCorr-pasivoCorr),resultadoMes:mes.resultado,ventasMes:mes.ventas,margenBruto:E.resultados.margenBruto,liquidez:ind[0].valor,vencido:cxc.vencido},
    resultados:{hoy:hoyR,semana:sem,mes,trimestre:trim,anio,acumulado:acum,meses,ultimosDias:ult,desde,
      notas:['Los períodos se calculan sobre los asientos reales, por fecha del asiento.',anio.dias<365?`El año en curso tiene ${anio.dias} día(s) de actividad: no es un año completo.`:'']},
    balances,flujo:{...E.flujo,operacion:dinero(E.flujo.cobros-E.flujo.pagos),cajaSerie:cajaSerie.slice(-30)},patrimonio:{...E.patrimonio,inicial:E.situacion.capital},
    coherencia:[
      ['El libro cuadra (debe = haber en cada asiento)',E.cuadra.libro],['El balance cuadra (activo = pasivo + patrimonio)',E.cuadra.balance],['La caja del libro coincide con cobros y pagos',E.cuadra.caja],
      ['Las 4 cuentas de tesorería suman la caja del libro',tes.cuentas.length?Math.abs(tes.total-saldo(10))<0.01:null],
      ['Por cobrar del libro = suma de facturas abiertas',Math.abs(saldo(12)-cxc.total)<0.05]
    ].map(([t,ok])=>({texto:t,ok})),
    indicadores:ind,rentabilidad:{...rent,pedidos,rutas,lotes:costos.hojas.slice(0,8).map(h=>({lote:h.lote,producto:h.producto,cajas:h.cajas,costo:h.total,ventaEstandar:dinero(h.cajas*h.precioVenta),margen:h.margenEstandar})),
      centros:ej?Object.values(ej).map(c=>({id:c.id,nombre:c.nombre,gasto:c.ejecutado})):null},precios,presupuesto:pres,reasignaciones:(F?.reasignaciones||[]).slice(-10).reverse().map(r=>({...r,deNombre:NOMBRE_CENTRO[r.de],aNombre:NOMBRE_CENTRO[r.a]})),
    proyeccion:proy,inmovilizado,hipotesis,base,reparar:{lista:reparar,cae,nota:'No hay costos de reparación registrados en las órdenes de trabajo: sin ellos la comparación (VAN, TIR, ROI) queda ND. Se muestra el costo anual equivalente de reponer cada máquina (tasa 10 % académica).'},
    decisiones:dec,oportunidades};
}

export function vistaFinanzasCompleta(s){
  const E=estadosFinancieros(s),cxc=vistaCxc(s),cxp=vistaCxp(s),tes=vistaTesoreria(s),costos=vistaCostos(s),cont=vistaContabilidad(s,E);
  const dc=cxc.total,S=saldosCuentas(s);
  const resumen={caja:E.mayor.find(c=>c.cuenta===10)?.saldo||0,porCobrar:dc,vencido:cxc.vencido,porVencer7:cxc.porVencer7,anticiposPorDepositar:cxc.anticipos.pendientes,porPagar:cxp.porPagar,vence7:cxp.vence7,vencidoPagar:cxp.vencido,
    cuentas:S,activo:!!s.fin};
  const ger=vistaGer(s,E,cxc,cxp,tes,costos,cont);
  const gastos=vistaGastos(s);
  return {activa:!!s.fin,resumen,cxc,cxp,tes,costos,cont,gastos,ger,principal:vistaPrincipal(s,{gastos,proximoCobro,nomCli,igvPorPagar:E.mayor.find(c=>c.cuenta===40)?.saldo||0})};
}
