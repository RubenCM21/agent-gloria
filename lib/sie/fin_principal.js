// Lo principal de Finanzas, junto y a la vista: confirmación de pago y entrega, gastos fijos, gastos imprevistos con el costo de cada problema y su efecto en el presupuesto.
// Solo lee el estado. Cada importe sale de un registro real (servicios de terceros, mermas, órdenes de mantenimiento, viajes); nada lo inventa un modelo.
import {dinero,suma} from './base.js';
import {fechaDeAbs} from './reloj.js';
import {TARIFAS} from './terceros.js';
import {NOMBRE_CENTRO,PARAM_FIN,calendarioPagosFijos,ejecucionCentros,centroDeContingencia} from './fin_ops.js';

const CAT_TERCEROS=[
  [/^CAM_|^FRIO_|^CHOFER|^EXT_/,'Transporte tercerizado (camión o chofer externo)'],
  [/CISTERNA|RECOLECTOR/,'Recojo de leche con terceros'],
  [/HORA_EXTRA|ENCARGADO|OPERARIO/,'Turnos y personal adicional'],
  [/^MAQ_/,'Máquina o fabricación tercerizada'],
  [/MANT_|REPARACION|TECNICO|REPUESTO|SERVICIO_FRIO|ALQ_EQUIPO|EQUIPO_AUX/,'Mantenimiento y reparaciones con terceros']
];
export const categoriaDeTarifa=id=>CAT_TERCEROS.find(([r])=>r.test(String(id||'')))?.[1]||'Otros servicios de terceros';
const AREA={A1:'Comercial',A2:'Planta',A3:'Abastecimiento',A4:'Almacén',A5:'Transporte',A6:'Finanzas',PM:'Mantenimiento'};
const ESTADO_FIN={
  EN_CAMINO:{orden:1,texto:'Falta entregar'},
  FALTA_FACTURA:{orden:2,texto:'Entregado: falta la factura'},
  FALTA_PAGO:{orden:3,texto:'Entregado y facturado: falta el pago'},
  FALTA_CONCILIAR:{orden:4,texto:'Pagado: falta cuadrar con el banco'},
  CERRADO:{orden:5,texto:'Pago y entrega confirmados: venta cerrada'}
};
const mesDe=f=>String(f).slice(0,7);

// ---------- 1. Confirmar pago y entrega de cada pedido ----------
// Regla del caso (ORQ-05): la venta se cierra sola cuando el pedido está entregado, facturado, cobrado y conciliado. Finanzas confirma el pago; la persona solo adelanta un depósito si hace falta.
function confirmaciones(s,proximoCobro,nomCli){
  const filas=[];
  for(const c of s.casos.filter(x=>x.pedido)){
    const vivas=(c.entregas||[]).filter(e=>e.estado!=='ANULADA');
    const hechas=vivas.filter(e=>['ENTREGADA','ENTREGA_PARCIAL','RECHAZADA'].includes(e.estado));
    const entregado=vivas.length>0&&hechas.length===vivas.length;
    const facturas=s.cxc.filter(f=>f.caso===c.id&&!f.anticipo);
    const anticipos=s.cxc.filter(f=>f.caso===c.id&&f.anticipo);
    const importe=dinero(suma(facturas,f=>f.subtotal+f.igv-(f.anticipoAplicado||0)));
    const saldo=dinero(suma(facturas,f=>f.saldo));
    const cobrado=dinero(suma(facturas,f=>f.cobrado));
    const movs=s.movimientos.filter(m=>m.caso===c.id);
    const conciliado=movs.length>0&&movs.every(m=>m.conciliado);
    let est='EN_CAMINO';
    if(c.estado==='CERRADO')est='CERRADO';
    else if(!entregado)est='EN_CAMINO';
    else if(!facturas.length)est='FALTA_FACTURA';
    else if(saldo>0.004)est='FALTA_PAGO';
    else est='FALTA_CONCILIAR';
    const abierta=facturas.find(f=>f.saldo>0.004);
    const prox=abierta?proximoCobro(s,abierta.id):null;
    const fechaEntrega=vivas.map(e=>e.fecha||e.fechaEntrega||e.fechaPrometida).filter(Boolean).sort().at(-1)||null;
    filas.push({caso:c.id,pedido:c.pedido.id,cliente:nomCli(s,c.cliente),entregas:vivas.length,entregadas:hechas.length,fechaEntrega,
      facturas:facturas.map(f=>f.id),importe,cobrado,saldo,vence:abierta?abierta.vence:null,vencida:!!abierta&&abierta.vence<s.hoy,
      anticipo:dinero(suma(anticipos,f=>f.cobrado)),estado:est,estadoTexto:ESTADO_FIN[est].texto,orden:ESTADO_FIN[est].orden,
      proximo:prox,tarea:abierta&&c.estado==='ABIERTO'?`cobrar:${c.id}:${abierta.id}`:null,cerrado:c.cerrado||null});
  }
  // Primero lo que espera pago (lo que Finanzas tiene que mirar), después lo demás; lo cerrado al final.
  filas.sort((a,b)=>(a.estado==='CERRADO')-(b.estado==='CERRADO')||(b.estado==='FALTA_PAGO')-(a.estado==='FALTA_PAGO')||(b.vencida-a.vencida)||String(a.vence||'9').localeCompare(String(b.vence||'9')));
  const cuenta=k=>filas.filter(f=>f.estado===k).length;
  return {
    regla:'Una venta se cierra sola cuando el pedido está entregado, facturado, cobrado y cuadrado con el banco. Finanzas confirma el pago; si un cliente deposita antes de lo previsto, se registra el depósito y el pedido sigue.',
    resumen:{enCamino:cuenta('EN_CAMINO'),faltaFactura:cuenta('FALTA_FACTURA'),faltaPago:cuenta('FALTA_PAGO'),faltaConciliar:cuenta('FALTA_CONCILIAR'),cerrados:cuenta('CERRADO'),
      porCobrarEntregado:dinero(suma(filas.filter(f=>['FALTA_PAGO'].includes(f.estado)),f=>f.saldo)),vencido:dinero(suma(filas.filter(f=>f.vencida),f=>f.saldo))},
    filas:filas.slice(0,80)};
}

// ---------- 2. Gastos fijos ----------
const sigMes=m=>new Date(Date.UTC(+m.slice(0,4),+m.slice(5,7),1)).toISOString().slice(0,7);
function fijos(s,gastos,igvPorPagar){
  const F=s.fin;if(!F||!gastos)return null;
  const m=gastos.mes,cal=calendarioPagosFijos(s);
  const suma_=k=>dinero(suma(gastos.centros,c=>c[k]));
  const dia={PLANILLA:PARAM_FIN.diaPlanilla,SERVICIOS:PARAM_FIN.diaServicios,TRIBUTOS:PARAM_FIN.diaTributos};
  // Próximo pago: el ya calendarizado de un mes cerrado o, si no hay, el del mes en curso (estimado con lo devengado hasta hoy).
  const proxima=(t,estimado)=>{const x=cal.filter(c=>c[4]===t&&!F.pagos[c[0]]).sort((a,b)=>a[1].localeCompare(b[1]))[0];
    return x?{fecha:x[1],monto:x[3],estimado:false}:{fecha:`${sigMes(m)}-${String(dia[t]).padStart(2,'0')}`,monto:estimado,estimado:true};};
  const pagado=t=>cal.filter(c=>c[4]===t&&F.pagos[c[0]]).sort((a,b)=>b[1].localeCompare(a[1]))[0]||null;
  const lineas=[
    {id:'PLANILLA',nombre:'Planilla (sueldos y cargas)',mes:suma_('planilla'),regla:`Se devenga cada día y se paga el día ${PARAM_FIN.diaPlanilla} del mes siguiente.`,proximo:proxima('PLANILLA',suma_('planilla')),ultimoPago:pagado('PLANILLA')?.[1]||null},
    {id:'SERVICIOS',nombre:'Servicios (luz, agua, internet y otros)',mes:suma_('servicios'),regla:`Se pagan el día ${PARAM_FIN.diaServicios} del mes siguiente, con IGV.`,proximo:proxima('SERVICIOS',dinero(suma_('servicios')*1.18)),ultimoPago:pagado('SERVICIOS')?.[1]||null},
    {id:'TRIBUTOS',nombre:'Impuestos (IGV y renta)',mes:Math.max(0,igvPorPagar||0),regla:`Se pagan el día ${PARAM_FIN.diaTributos} del mes siguiente, sobre lo vendido y comprado.`,proximo:proxima('TRIBUTOS',Math.max(0,igvPorPagar||0)),ultimoPago:pagado('TRIBUTOS')?.[1]||null},
    {id:'DEPRECIACION',nombre:'Depreciación de máquinas',mes:suma_('depreciacion'),regla:'No sale dinero: es el desgaste de las máquinas repartido en su vida útil.',proximo:null,ultimoPago:null}
  ];
  const total=dinero(suma(lineas,l=>l.mes||0));
  return {mes:m,lineas,total,porArea:gastos.centros.map(c=>({id:c.id,nombre:c.nombre,planilla:c.planilla,servicios:c.servicios,depreciacion:c.depreciacion,total:dinero(c.planilla+c.servicios+c.depreciacion)})).filter(c=>c.total>0)};
}

// ---------- 3. Gastos imprevistos: cada problema con su costo ----------
function mantenimiento(s){
  const hist=s.mant?.hist||{},nombres=Object.fromEntries((s.activos||[]).map(a=>[a.id,a]));
  const filas=[];
  for(const [id,lista] of Object.entries(hist)){
    const a=nombres[id];
    for(const h of lista)filas.push({activo:id,nombre:a?.nombre||id,familia:a?.familia||'Otras',tipo:h.tipo,fecha:h.fecha,causa:h.causa,gravedad:h.gravedad||null,horas:h.reparH||h.duracionH||0,
      propio:dinero((h.costo?.manoObra||0)+(h.costo?.repuestos||0)),externo:dinero(h.costo?.externos||0),ot:h.ot});
  }
  return filas;
}
export function imprevistos(s){
  const m=mesDe(s.hoy),filas=[];
  const centroNombre=c=>NOMBRE_CENTRO[c]||c;
  for(const g of s.contingencias||[]){
    const centro=centroDeContingencia(g);
    filas.push({id:g.id,fecha:g.fecha,categoria:categoriaDeTarifa(g.tarifa),concepto:g.nombre,detalle:g.motivo,origen:AREA[g.agente]||g.agente||'—',caso:g.caso||null,cantidad:g.cantidad,unidad:g.unidad,
      costo:g.base,conIgv:g.total,centro,centroNombre:centroNombre(centro),estadoPago:g.estado==='PAGADA'?'Pagado':'Por pagar',vence:g.vence,efecto:'presupuesto',propio:false});
  }
  for(const x of s.fin?.extras||[])filas.push({id:x.id,fecha:x.fecha,categoria:'Obligación extraordinaria',concepto:x.concepto,detalle:x.acreedor||'',origen:'Finanzas',caso:null,cantidad:1,unidad:'servicio',costo:x.base,conIgv:x.total,
    centro:x.centro,centroNombre:centroNombre(x.centro),estadoPago:x.estado==='PAGADA'?'Pagado':'Por pagar',vence:x.vence,efecto:'presupuesto',propio:false});
  for(const x of s.mermas||[])filas.push({id:x.id,fecha:x.fecha,categoria:'Producto dañado o perdido',concepto:`Merma del lote ${x.lote}`,detalle:x.motivo,origen:'Almacén',caso:null,cantidad:x.cajas,unidad:'caja',costo:x.costo,conIgv:x.costo,
    centro:'ALM',centroNombre:centroNombre('ALM'),estadoPago:'Pérdida valorizada a costo',vence:null,efecto:'resultado',propio:true});
  for(const x of s.acopio?.mermas||[])filas.push({id:`LCH-${x.viaje||x.lote||x.fecha}`,fecha:x.fecha,categoria:'Leche perdida',concepto:`${Math.round(x.litros).toLocaleString('es-PE')} L perdidos`,detalle:x.motivo,origen:'Abastecimiento',caso:null,cantidad:x.litros,unidad:'litro',costo:x.costo,conIgv:x.costo,
    centro:'ABA',centroNombre:centroNombre('ABA'),estadoPago:'Pérdida valorizada a costo',vence:null,efecto:'resultado',propio:true});
  for(const t of s.tms?.incidencias||[])for(const c of t.costos||[]){
    if(/^Reemplazo/.test(c.concepto))continue;                // el reemplazo ya está en servicios de terceros
    const retenido=/retenido/i.test(c.concepto);
    filas.push({id:`${t.id}`,fecha:fechaDe(s,t),categoria:retenido?'Producto retenido en transporte':'Incidencia de viaje',concepto:`${t.nombre}: ${c.concepto}`,detalle:t.viaje?`Viaje ${t.viaje}`:'',origen:'Transporte',caso:null,cantidad:1,unidad:'incidencia',costo:c.monto,conIgv:c.monto,
      centro:'TRA',centroNombre:centroNombre('TRA'),estadoPago:retenido?'Pérdida valorizada a costo':'Parte del costo del viaje',vence:null,efecto:retenido?'resultado':'presupuesto',propio:retenido});
  }
  for(const h of mantenimiento(s).filter(x=>x.tipo==='CORRECTIVA'&&x.propio>0))filas.push({id:h.ot,fecha:h.fecha,categoria:'Mantenimiento correctivo propio',concepto:`${h.nombre} (${h.familia})`,detalle:h.causa||'',origen:'Mantenimiento',caso:null,cantidad:h.horas,unidad:'hora',costo:h.propio,conIgv:h.propio,
    centro:'MAN',centroNombre:centroNombre('MAN'),estadoPago:'Técnicos y repuestos propios',vence:null,efecto:'interno',propio:true});
  // Sobrecosto de insumos: lo que se paga de más por comprar a un proveedor alterno o con precio subido.
  for(const c of s.compras||[]){
    const mat=s.materiales.find(x=>x.id===c.material),extra=mat?dinero((c.precio-mat.precio)*c.cantidad):0;
    if(extra>0.5)filas.push({id:c.id,fecha:c.creada,categoria:'Sobrecosto de insumos',concepto:`${mat.nombre}: ${c.proveedorNombre.replace(/ \(ficticio[^)]*\)/,'')}`,detalle:`Precio ${c.precio} frente a ${mat.precio} de referencia`,origen:'Abastecimiento',caso:null,cantidad:c.cantidad,unidad:mat.unidad,costo:extra,conIgv:extra,
      centro:'ABA',centroNombre:centroNombre('ABA'),estadoPago:'Parte de la compra',vence:null,efecto:'compras',propio:false});
  }
  filas.sort((a,b)=>String(b.fecha).localeCompare(String(a.fecha))||String(b.id).localeCompare(String(a.id)));
  const delMes=filas.filter(f=>mesDe(f.fecha)===m);
  const porCategoria=[...new Set(filas.map(f=>f.categoria))].map(cat=>{
    const x=filas.filter(f=>f.categoria===cat),y=x.filter(f=>mesDe(f.fecha)===m);
    return {categoria:cat,veces:x.length,costo:dinero(suma(x,f=>f.costo)),vecesMes:y.length,costoMes:dinero(suma(y,f=>f.costo))};
  }).sort((a,b)=>b.costo-a.costo);
  const retenidos=(s.lotes||[]).filter(l=>l.estado==='RETENIDO').map(l=>{const p=s.productos.find(x=>x.id===l.producto);return {lote:l.id,producto:p?.corto||l.producto,cajas:l.cajas,valor:dinero(l.cajas*(p?.costo||0))};});
  return {mes:m,filas:filas.slice(0,60),total:dinero(suma(filas,f=>f.costo)),totalMes:dinero(suma(delMes,f=>f.costo)),vecesMes:delMes.length,
    saleDeCajaMes:dinero(suma(delMes.filter(f=>f.efecto==='presupuesto'),f=>f.conIgv)),porPagar:dinero(suma((s.contingencias||[]).filter(g=>g.estado==='POR_PAGAR'),g=>g.total)),
    porCategoria,retenidos:{lotes:retenidos,valor:dinero(suma(retenidos,r=>r.valor))},
    nota:'Cada fila es un problema que ya pasó y tiene su costo. «Presupuesto» significa que el gasto se descuenta del presupuesto de esa área; «resultado» es una pérdida de producto que reduce la utilidad; «interno» son técnicos y repuestos propios.'};
}
const fechaDe=(s,t)=>t.fecha||(Number.isFinite(t.desde)?fechaDeAbs(s,t.desde):s.hoy);

// ---------- 4. Cuánto cuesta cada problema (tarifario y reglas de valorización) ----------
function tarifario(s){
  const usados={};
  for(const g of s.contingencias||[]){const u=usados[g.tarifa]||(usados[g.tarifa]={veces:0,base:0});u.veces++;u.base=dinero(u.base+g.base);}
  const lista=(s.tarifas||TARIFAS).map(t=>({id:t.id,nombre:t.nombre,unidad:t.unidad,precio:t.id==='REPUESTO'?null:t.precio,categoria:categoriaDeTarifa(t.id),veces:usados[t.id]?.veces||0,gastado:usados[t.id]?.base||0,
    centro:NOMBRE_CENTRO[centroDeContingencia({tarifa:t.id})]||'—'}));
  const reglas=[
    {tema:'Producto dañado, lote perdido o diferencia de inventario',regla:'Se valoriza al costo estándar de cada caja y baja el inventario; la pérdida va al costo de ventas.',detalle:s.productos.map(p=>`${p.corto}: ${p.costo.toFixed(2)} por caja`).join(' · ')},
    {tema:'Leche perdida (acidez, tanque lleno o más de 24 h guardada)',regla:'Se valoriza a S/ 1.62 por litro.',detalle:''},
    {tema:'Lote retenido por Calidad',regla:'No es gasto mientras está retenido: es dinero inmovilizado. Si se descarta, pasa a pérdida al costo estándar.',detalle:''},
    {tema:'Mantenimiento correctivo propio',regla:'Horas del técnico más repuestos; si falta personal o repuesto se contrata a un tercero (tarifario).',detalle:''},
    {tema:'Servicios de terceros',regla:'Cada servicio tiene su tarifa, lleva IGV 18 % y se paga a los 7 días.',detalle:''}
  ];
  return {lista,reglas};
}
function mantPorTipo(s){
  const por={};
  for(const h of mantenimiento(s)){
    const f=por[h.familia]||(por[h.familia]={familia:h.familia,preventivas:0,costoPreventivo:0,correctivas:0,costoCorrectivo:0,externo:0,horas:0});
    if(h.tipo==='PREVENTIVA'){f.preventivas++;f.costoPreventivo=dinero(f.costoPreventivo+h.propio);}
    else{f.correctivas++;f.costoCorrectivo=dinero(f.costoCorrectivo+h.propio);f.horas=Math.round((f.horas+h.horas)*10)/10;}
  }
  for(const g of s.contingencias||[]){
    if(categoriaDeTarifa(g.tarifa)!=='Mantenimiento y reparaciones con terceros')continue;
    const ot=/OT-\d+/.exec(g.motivo||'')?.[0],a=ot?(s.ordenesTrabajo||[]).find(o=>o.id===ot):null,fam=a?(s.activos.find(x=>x.id===a.activo)?.familia||'Otras'):'Otras';
    const f=por[fam]||(por[fam]={familia:fam,preventivas:0,costoPreventivo:0,correctivas:0,costoCorrectivo:0,externo:0,horas:0});f.externo=dinero(f.externo+g.base);
  }
  return Object.values(por).map(f=>({...f,costoMedio:f.correctivas?dinero(f.costoCorrectivo/f.correctivas):null,total:dinero(f.costoPreventivo+f.costoCorrectivo+f.externo)})).sort((a,b)=>b.total-a.total);
}

// ---------- 5. Presupuesto del mes y cuánto lo mueven los imprevistos ----------
function presupuesto(s,imp){
  const F=s.fin;if(!F)return null;
  const m=mesDe(s.hoy),E=ejecucionCentros(s,m);
  const impPorCentro={};
  for(const f of imp.filas.filter(x=>mesDe(x.fecha)===m&&x.efecto==='presupuesto'&&x.categoria!=='Incidencia de viaje'))impPorCentro[f.centro]=dinero((impPorCentro[f.centro]||0)+f.costo);
  const areas=Object.values(E).map(c=>{
    const fijo=dinero(c.planilla+c.servicios+c.depreciacion),imprev=impPorCentro[c.id]||0,rutina=dinero(c.compras+c.viajes+Math.max(0,c.terceros-imprev));
    const sin=dinero(c.ejecutado-imprev);
    return {id:c.id,nombre:c.nombre,original:c.original,vigente:c.vigente,reasignado:c.reasignado,fijos:fijo,rutina,imprevistos:imprev,gastado:c.ejecutado,disponible:dinero(c.vigente-c.ejecutado),
      uso:c.vigente>0?Math.round(c.ejecutado/c.vigente*1000)/10:null,usoSinImprevistos:c.vigente>0?Math.round(sin/c.vigente*1000)/10:null};
  }).filter(c=>c.gastado>0||c.imprevistos>0);
  const tot=k=>dinero(suma(areas,a=>a[k]));
  return {mes:m,areas,total:{vigente:tot('vigente'),fijos:tot('fijos'),rutina:tot('rutina'),imprevistos:tot('imprevistos'),gastado:tot('gastado'),disponible:tot('disponible')},
    pesoImprevistos:tot('gastado')>0?Math.round(tot('imprevistos')/tot('gastado')*1000)/10:0,
    nota:'Gastos fijos: planilla, servicios y depreciación. Operación normal: compras y viajes. Imprevistos: servicios extra de terceros por un problema. Si un área se pasa, Finanzas le mueve presupuesto de otra que usó menos del 70 %.'};
}

export function vistaPrincipal(s,{gastos,proximoCobro,nomCli,igvPorPagar}){
  const imp=imprevistos(s);
  return {confirmar:confirmaciones(s,proximoCobro,nomCli),fijos:fijos(s,gastos,igvPorPagar),imprevistos:imp,tarifario:tarifario(s),mantenimiento:mantPorTipo(s),presupuesto:presupuesto(s,imp)};
}
