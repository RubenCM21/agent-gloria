// Indicadores (BI): solo lee y calcula. Cada indicador declara su fórmula y fuente. Sin datos = ND.
import {dinero,suma,soles} from './base.js';
import {otif} from '../otif.js';
import {atp,capacidad,mrp,balanceMateriales} from './planeamiento.js';
import {indicadoresActivo} from './planta.js';
import {diasCobro} from './finanzas.js';

const entregasReales=c=>(c.entregas||[]).filter(e=>e.pod).map(e=>({fecha:e.pod.fecha,cajas:suma(e.pod.lineas,l=>l.recibidas)})).filter(e=>e.cajas>0);

// OTIF contra la solicitud del cliente, la promesa original aceptada y la vigente. Sin tolerancia de días.
export function cumplimiento(s,c){
  if(!c.pedido||!c.promesas?.length)return null;
  const reales=entregasReales(c);
  const cierre=s.hoy;
  const solicitada={partes:[{fecha:c.fechaSolicitada,cajas:suma(c.lineasSolicitadas,l=>l.cajas)}]};
  const medir=p=>otif(p,reales,{cierre});
  // Una parte que vence hoy todavía puede cumplirse hasta el final del día.
  const ajustar=r=>{for(const x of r.partes)if(x.estado==='INCUMPLIDA'&&x.fecha===cierre)x.estado='PENDIENTE';
    r.estado=r.partes.some(x=>x.estado==='INCUMPLIDA')?'INCUMPLIDO':r.partes.some(x=>x.estado==='PENDIENTE')?'PENDIENTE':'CUMPLIDO';return r;};
  // Por producto: no basta el total de cajas, cada leche debe llegar completa.
  const porProducto=c.lineasSolicitadas.map(l=>{const recibido=suma((c.entregas||[]).filter(e=>e.pod),e=>suma(e.pod.lineas.filter(x=>x.producto===l.producto),x=>x.recibidas));
    return {producto:l.producto,pedido:l.cajas,recibido};});
  const vigente=c.promesas.at(-1),original=c.promesas[0];
  return {solicitud:ajustar(medir(solicitada)),original:ajustar(medir({partes:original.partes})),vigente:ajustar(medir({partes:vigente.partes})),versiones:c.promesas.length,porProducto};
}

export function indicadores(s){
  const conPedido=s.casos.filter(c=>c.pedido&&c.estado!=='ANULADO');
  const medidos=conPedido.map(c=>cumplimiento(s,c)).filter(Boolean);
  const partes=medidos.flatMap(m=>m.original.partes).filter(p=>p.estado!=='PENDIENTE');
  const otifPct=partes.length?Math.round(partes.filter(p=>p.estado==='CUMPLIDA').length/partes.length*1000)/10:null;
  const pedidas=suma(conPedido,c=>suma(c.lineasSolicitadas,l=>l.cajas));
  const entregadas=suma(conPedido,c=>suma(entregasReales(c),e=>e.cajas));
  const facturas=s.cxc.filter(f=>f.caso);
  const ventas=dinero(suma(facturas.filter(f=>!f.anticipo),f=>f.subtotal));
  const costo=dinero(suma(facturas.filter(f=>!f.anticipo),f=>suma(f.lineas,l=>l.costo)));
  const caja=dinero(suma(s.movimientos,m=>m.tipo==='INGRESO'?m.importe:-m.importe));
  const cartera=diasCobro(s);
  const stock=s.productos.map(p=>{const a=atp(s,p.id,s.hoy);return {producto:p.id,nombre:p.corto,disponible:a.disponible,reservado:a.reservado,retenido:a.retenido,sinVida:a.sinVida,fisico:a.fisico};});
  const balGer=balanceMateriales(s);
  const planes=s.plan.map(p=>({...capacidad(s,p,balGer),fecha:p.fecha,producto:p.producto,estado:p.estado,producido:p.producido??null}));
  const activos=s.activos.map(a=>({id:a.id,nombre:a.nombre,...indicadoresActivo(a),criticidad:a.criticidad}));
  const compras=s.compras.filter(c=>!['ANULADA'].includes(c.estado));
  const porPagar=dinero(suma(compras.filter(c=>c.factura&&c.factura.estado!=='PAGADA'&&c.factura.estado!=='BLOQUEADA'),c=>c.factura.total));
  const kpi=(id,nombre,valor,formula,fuente,tono='neutro')=>({id,nombre,valor:valor===null||valor===undefined?'ND':valor,formula,fuente,tono});
  const tarjetas=[
    kpi('otif','OTIF contra promesa original',otifPct===null?null:`${otifPct} %`,'Partes cumplidas completas y a tiempo ÷ partes vencidas (tolerancia 0 días). Meta 98 %.','Promesas y pruebas de entrega',otifPct===null?'neutro':otifPct>=98?'bien':'mal'),
    kpi('fill','Cajas entregadas / solicitadas',pedidas?`${entregadas} / ${pedidas}`:null,'Cajas recibidas por el cliente ÷ cajas solicitadas.','Pruebas de entrega'),
    kpi('ventas','Ventas facturadas',facturas.length?soles(ventas):null,'Suma de subtotales facturados, sin IGV.','Finanzas'),
    kpi('margen','Margen bruto',ventas?`${Math.round((ventas-costo)/ventas*1000)/10} %`:null,'(Ventas − costo de lo entregado) ÷ ventas.','Finanzas y costos PC2'),
    kpi('porcobrar','Por cobrar',soles(cartera.porCobrar),`${cartera.facturas} facturas con saldo.`,'Cuentas por cobrar'),
    kpi('vencido','Cartera vencida',soles(cartera.vencido),`${cartera.vencidas} facturas pasaron su vencimiento.`,'Cuentas por cobrar',cartera.vencido>0?'mal':'bien'),
    kpi('caja','Flujo de caja del periodo',s.movimientos.length?soles(caja):null,'Cobros − pagos registrados desde el inicio de la simulación.','Tesorería'),
    kpi('porpagar','Por pagar a proveedores',soles(porPagar),'Facturas cotejadas o aprobadas sin pagar.','Cuentas por pagar')
  ];
  const excepciones=s.aprobaciones.filter(a=>a.estado==='PENDIENTE').map(a=>({id:a.id,titulo:a.titulo,rol:a.rol,plazo:a.plazo,prioridad:a.prioridad,vencida:a.plazo<s.hoy,caso:a.caso}));
  const perdidas=[];
  for(const c of conPedido)for(const e of c.entregas||[]){
    if(e.bloqueada)perdidas.push({tipo:'Entrega bloqueada',detalle:`${c.id} · entrega ${e.n}: ${e.bloqueada}`});
    if(e.faltante&&!e.saldoResuelto)perdidas.push({tipo:'Saldo sin entregar',detalle:`${c.id} · entrega ${e.n}`});
  }
  for(const c of s.compras)if(c.factura?.estado==='BLOQUEADA')perdidas.push({tipo:'Factura de proveedor bloqueada',detalle:`${c.factura.id}: ${c.factura.diferencias.map(d=>d.texto).join(' ')}`});
  for(const m of mrp(s))if(m.sugerido&&!s.compras.some(c=>c.material===m.id&&['PROPUESTA','ENVIADA','PARCIAL'].includes(c.estado)))perdidas.push({tipo:'Material bajo punto de reorden',detalle:`${m.nombre}: proyectado ${m.proyectado} ${m.unidad} (reorden ${m.reorden}).`});
  for(const a of activos)if(a.uso>=90)perdidas.push({tipo:'Equipo cerca de su límite',detalle:`${a.nombre}: condición al ${a.uso} % del límite.`});
  return {tarjetas,stock,planes,activos,excepciones,riesgos:perdidas,cartera,porPagar,caja};
}
