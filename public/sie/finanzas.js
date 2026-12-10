// Finanzas (A6): operativas (cobranza, pagos, tesorería, contabilidad) y gerenciales (rentabilidad, indicadores, presupuesto, escenarios).
// Todo sale de v.fin (estado real). Un cobro mueve la caja, no la utilidad; ningún monto lo inventa un modelo.
import {esc,soles,num,fecha,estado,tabla,barra} from './ui.js';
import {tabDocumentos,tabHistorial} from './documentos.js';

const TABS=[['resumen','Resumen'],['cobranza','Cobranza'],['pagos','Pagos a proveedores'],['tesoreria','Tesorería y banco'],['contabilidad','Contabilidad'],['rentabilidad','Rentabilidad e indicadores'],['proyeccion','Presupuesto y escenarios'],['docs','Documentos e historial']];
const sec=(t,c,nota='')=>`<section><h2>${esc(t)}</h2>${nota?`<p class="nota-panel">${esc(nota)}</p>`:''}${c}</section>`;
const cifras=l=>`<dl class="cifras chicas">${l.map(([t,val,nota,tono])=>`<div class="${tono||''}"><dt>${esc(t)}</dt><dd>${esc(val)}</dd>${nota?`<p>${esc(nota)}</p>`:''}</div>`).join('')}</dl>`;
const RIESGO={BAJO:['CUMPLIDO','Bajo'],MEDIO:['PENDIENTE','Medio'],ALTO:['BLOQUEADA','Alto']};
const tr=(ag,f=soles)=>[['alDia','Al día'],['t1','1–30'],['t2','31–60'],['t3','61–90'],['t4','+90']].map(([k,n])=>`${n}: ${f(ag[k]||0)}`).join(' · ');
const pct=x=>x===null||x===undefined?'—':`${(x*100).toFixed(1)} %`;
const pctN=x=>x===null||x===undefined?'—':`${x.toFixed(1)} %`;
const barraAging=(ag,titulo)=>{const T=['alDia','t1','t2','t3','t4'],N=['Al día','1–30 días','31–60','61–90','+90'],C=['a1','a2','a3','a4','a5'];
  const total=T.reduce((a,k)=>a+(ag[k]||0),0);
  return total>0?barra(T.map((k,i)=>({t:N[i],v:ag[k]||0,c:C[i]})),{total,unidad:'soles',titulo}):'<p class="vacio">No hay saldos abiertos.</p>';};
const alertas=r=>r.alertas.length?`<ul class="alertas-fin">${r.alertas.map(a=>`<li class="n-${esc(a.nivel)}">${esc(a.texto)}</li>`).join('')}</ul>`:'<p class="vacio">Sin alertas financieras.</p>';

function resumen(v,B){
  const r=v.fin.resumen;
  return `${cifras([['Caja',soles(r.caja),r.cuadra.caja?'cuadra con el libro':'no cuadra','bien'],['Por cobrar',soles(r.porCobrar),`${soles(r.vencido)} vencido`,r.vencido>0?'aviso':''],['Anticipos recibidos',soles(r.anticipos)],
      ['Por pagar',soles(r.porPagar),`${soles(r.comprometido)} comprometido`],['Mínimo proyectado',soles(r.minimoProyectado),r.deficit?'déficit en las próximas semanas':'sin déficit',r.deficit?'mal':'bien'],
      ['Libro y balance',r.cuadra.libro&&r.cuadra.balance?'Cuadran':'No cuadran','',r.cuadra.libro&&r.cuadra.balance?'bien':'mal']])}
    ${B.controles}
    ${sec('Alertas',alertas(r))}
    ${sec('Decisiones recientes de Finanzas',tabla([{t:'Fecha'},{t:'Qué se decidió'},{t:'Regla'},{t:'Quién'}],r.decisiones.slice(0,8).map(d=>[fecha(d.fecha),`${esc(d.titulo)}<br><small>${esc(d.detalle)}</small>`,`<small>${esc(d.regla)}</small>`,esc(d.actor)]),{vacio:'Aún no hay decisiones.'}),
      'Cobros y pagos que coinciden con sus documentos se aplican solos; las personas intervienen solo en excepciones.')}
    ${sec('Cobros automáticos',`<p>${r.cobrosAutomaticos.activos?`Los clientes pagan según su conducta de pago (perfil de cada cliente). Programados: <strong>${r.cobrosAutomaticos.programados}</strong>. Aplicados: <strong>${r.cobrosAutomaticos.cobros}</strong>.`:'La actividad automática está en pausa: los cobros no se generan solos.'}</p>`)}`;
}

function cobranza(v,ui,B){
  const F=v.fin,sel=F.clientes.find(c=>c.id===ui.finCliente)||F.clientes.find(c=>c.vencido>0)||F.clientes[0];
  return `${sec('Antigüedad de saldos',`${barraAging(F.aging.total,'Antigüedad de la cartera')}<p class="totales">${tr(F.aging.total)}</p>`)}
    ${(()=>{const an=v.cxc.filter(x=>x.anticipo&&x.saldo>0.004);return an.length?`<p class="nota">Hay ${an.length} anticipo(s) por depositar (${soles(an.reduce((a,x)=>a+x.saldo,0))}). No cuentan en la antigüedad porque no vencen: son el depósito previo para preparar el pedido. La exposición de crédito sí los suma a la deuda.</p>`:'';})()}
    ${sec('Clientes: línea, deuda y conducta de pago',tabla([{t:'Cliente'},{t:'Línea',n:1},{t:'Deuda',n:1},{t:'Vencido',n:1},{t:'Pago promedio'},{t:'A tiempo'},{t:'Riesgo'},{t:''}],
      F.clientes.map(c=>[`${esc(c.nombre)}<br><small>${esc(c.segmento||'')} · ${c.plazo} días</small>`,soles(c.linea),soles(c.deuda),soles(c.vencido),c.conducta.n?`${c.conducta.promedio>0?'+':''}${num(c.conducta.promedio)} d vs. vencimiento`:'—',c.conducta.n?`${Math.round(c.conducta.aTiempo)} %`:'—',
        estado(...(RIESGO[c.riesgo]||['PENDIENTE',c.riesgo])),`<button class="boton suave chico" data-ui="finCliente:${esc(c.id)}">Detalle</button>`]),{vacio:'No hay clientes a crédito.'}))}
    ${sel?sec(`Detalle: ${sel.nombre}`,`${barraAging(sel.aging,`Antigüedad de ${sel.nombre}`)}
      ${tabla([{t:'Factura'},{t:'Emitida'},{t:'Vence'},{t:'Saldo',n:1},{t:'Estado'},{t:'Días vencida',n:1}],sel.facturas.map(x=>[esc(x.id),fecha(x.emitida),fecha(x.vence),soles(x.saldo),estado(x.estado),x.diasVencida>0?String(x.diasVencida):'—']),{vacio:'Sin facturas abiertas.'})}`):''}
    ${B.credito}
    <details class="asiento"><summary>Cuentas por cobrar: todos los documentos</summary>${B.cxc}</details>
    <div class="en-linea"><button class="boton suave" data-simular-tipo="A6:moroso">Simular cliente moroso</button><button class="boton suave" data-simular-tipo="A6:liquidez">Simular crisis de liquidez</button></div>`;
}

function pagos(v,ui,B){
  const P=v.fin.proveedores;
  return `${cifras([['Por pagar',soles(P.porPagar)],['Comprometido (sin factura aún)',soles(P.comprometido)]])}
    ${sec('Pagos programados',tabla([{t:'Pago'},{t:'Orden'},{t:'Proveedor'},{t:'Vence'},{t:'Monto',n:1},{t:'Estado'},{t:'Qué pasará'}],P.programacion.map(x=>[esc(x.ref),esc(x.compra),esc(x.proveedor),fecha(x.vence),soles(x.monto),estado(x.estado),esc(x.accion||'')]),{vacio:'Ninguna factura de proveedor por pagar.'}),
      'Orden, recepción y factura coinciden → se paga sola al vencimiento. Si no coinciden, se bloquea y se pide al proveedor corregir.')}
    ${sec('Antigüedad de lo que debemos',barraAging(P.aging,'Antigüedad de cuentas por pagar'))}
    ${P.compromisos.length?sec('Compras en camino (compromisos)',tabla([{t:'Orden'},{t:'Proveedor'},{t:'Llega'},{t:'Monto',n:1}],P.compromisos.map(x=>[esc(x.ref),esc(x.proveedor),fecha(x.eta),soles(x.monto)]))):''}
    ${B.gasto}${B.cxp}`;
}

function tesoreria(v,ui,B){
  const F=v.fin,e=F.escenarios[0];
  return `${cifras([['Caja',soles(F.resumen.caja)],['Mínimo proyectado (5 semanas)',soles(F.resumen.minimoProyectado),F.resumen.deficit?'revisar':'', F.resumen.deficit?'mal':'bien']])}
    ${sec('Proyección de caja, escenario base',tabla([{t:'Semana desde'},{t:'Cobros',n:1},{t:'Pagos',n:1},{t:'Caja al final',n:1}],e.semanas.map(w=>[fecha(w.desde),soles(w.cobros),soles(w.pagos),soles(w.final)])),'Solo con facturas y pagos ya registrados; no se inventan ingresos futuros.')}
    ${B.banco}`;
}

const contabilidad=(v,ui,B)=>`${B.contable}`;

function rentabilidad(v){
  const R=v.fin.rentabilidad;
  return `${cifras([['Ventas facturadas',soles(R.ventasTotales)],['Utilidad bruta',soles(R.utilidadTotal)],['Margen',R.ventasTotales?pctN(R.utilidadTotal/R.ventasTotales*100):'—']])}
    ${sec('Indicadores',tabla([{t:'Indicador'},{t:'Valor',n:1},{t:'Cómo se calcula'},{t:'Fuente'}],v.fin.indicadores.map(i=>[esc(i.nombre),i.moneda?soles(i.valor):i.unidad==='%'?pctN(i.valor):num(i.valor),`<small>${esc(i.formula)}</small>`,`<small>${esc(i.fuente)}</small>`])))}
    ${sec('Por producto',tabla([{t:'Producto'},{t:'Cajas',n:1},{t:'Ventas',n:1},{t:'Costo',n:1},{t:'Utilidad',n:1},{t:'Margen real',n:1},{t:'Dscto. medio',n:1}],R.productos.map(p=>[esc(p.nombre),num(p.cajas),soles(p.ventas),soles(p.costoVentas),soles(p.utilidad),p.cajas?pctN(p.margenReal):'—',p.cajas?pctN(p.descuentoMedio):'—']),{vacio:'Sin ventas facturadas.'}),'Costo estándar por caja de la ficha del producto; el margen real descuenta lo realmente facturado.')}
    ${sec('Por cliente',tabla([{t:'Cliente'},{t:'Facturas',n:1},{t:'Ventas',n:1},{t:'Utilidad',n:1},{t:'Margen',n:1}],R.clientes.map(c=>[esc(c.nombre),num(c.facturas),soles(c.ventas),soles(c.utilidad),pctN(c.margen)]),{vacio:'Sin ventas facturadas.'}))}`;
}

function proyeccion(v){
  const F=v.fin;
  return `${sec('Escenarios de caja',tabla([{t:'Escenario'},{t:'Caja inicial',n:1},{t:'Caja final',n:1},{t:'Mínimo',n:1},{t:'Resultado'}],F.escenarios.map(e=>[esc(e.nombre),soles(e.cajaInicial),soles(e.final),soles(e.minimo),e.deficit?estado('BLOQUEADA','Déficit'):estado('CUMPLIDO','Sin déficit')])),
      'Cada escenario recalcula la proyección con los mismos documentos: cobros más tarde, pagos más caros o ambos. No cambia ningún dato real.')}
    ${sec(`Presupuesto ${esc(F.presupuesto.periodo||'')}`,tabla([{t:'Centro'},{t:'Autorizado',n:1},{t:'Ejecutado',n:1},{t:'Comprometido',n:1},{t:'Disponible',n:1},{t:'Uso',n:1}],F.presupuesto.centros.map(c=>[esc(c.nombre),soles(c.autorizado),soles(c.ejecutado),soles(c.comprometido),soles(c.disponible),c.uso===null?'—':`${c.uso} %${c.alerta?' '+estado(c.alerta==='CRITICA'?'BLOQUEADA':'PENDIENTE',c.alerta==='CRITICA'?'90 %':'80 %'):''}`])))}
    ${sec('Reparar o reemplazar',F.reemplazos.length?tabla([{t:'Activo'},{t:'Estado'},{t:'Decisión'},{t:'Motivo'},{t:'Reparar',n:1},{t:'Reemplazar',n:1}],F.reemplazos.map(r=>[esc(r.activo||'—'),estado(r.estado),esc(r.decision||'—'),esc(r.motivo||''),r.costoReparar===null?'—':soles(r.costoReparar),r.costoReemplazo===null||r.costoReemplazo===undefined?'—':soles(r.costoReemplazo)])):'<p class="vacio">Mantenimiento no ha evaluado reemplazos todavía. Cuando lo haga, aquí se compara el costo de reparar contra el de reemplazar.</p>')}`;
}

export function panelFinanzas(v,ui,B){
  const act=(ui.tab||{}).agA6||'resumen';
  const nav=`<nav class="pestanas" role="tablist" aria-label="Finanzas">${TABS.map(([k,t])=>`<button role="tab" data-tab="agA6:${k}" aria-selected="${k===act}">${esc(t)}</button>`).join('')}</nav>`;
  const cuerpo={resumen:()=>resumen(v,B),cobranza:()=>cobranza(v,ui,B),pagos:()=>pagos(v,ui,B),tesoreria:()=>tesoreria(v,ui,B),contabilidad:()=>contabilidad(v,ui,B),rentabilidad:()=>rentabilidad(v),proyeccion:()=>proyeccion(v),
    docs:()=>`${tabDocumentos(v,ui,'A6')}${tabHistorial(v,ui,'A6')}`}[act]();
  return nav+cuerpo;
}
