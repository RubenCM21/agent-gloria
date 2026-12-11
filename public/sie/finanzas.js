// Finanzas (A6). Día a día: resumen, cobros y clientes, pagos y proveedores, tesorería, costos e inventarios, contabilidad y activos, historial y documentos.
// Para decidir (gerencia): panel gerencial, estados financieros, rentabilidad y costos, presupuesto y proyecciones, inversiones y escenarios, decisiones y desempeño.
// Todo sale de v.fin.completa (estado real). Un cobro mueve la caja, no la utilidad; ninguna cifra la inventa un modelo y lo que no tiene datos dice ND con su motivo.
import {esc,soles,num,fecha,estado,tabla,barra,medidor} from './ui.js';
import {tabDocumentos,tabHistorial} from './documentos.js';

const PRINCIPALES=[['resumen','Resumen'],['pedidos','Pago y entrega'],['cobros','Por cobrar'],['pagos','Por pagar'],['fijos','Gastos fijos'],['imprevistos','Imprevistos'],['presupuesto','Presupuesto']];
const DETALLE=[['tesoreria','Tesorería'],['costos','Costos e inventarios'],['contabilidad','Contabilidad y activos'],['docs','Historial y documentos']];
const GERENCIALES=[['panel','Panel gerencial'],['estados','Estados financieros'],['rentab','Rentabilidad y costos'],['presup','Presupuesto y proyecciones'],['inversion','Inversiones y escenarios'],['decisiones','Decisiones y desempeño']];
const sec=(t,c,nota='')=>`<section><h2>${esc(t)}</h2>${nota?`<p class="nota-panel">${esc(nota)}</p>`:''}${c}</section>`;
const cifras=l=>`<dl class="cifras chicas">${l.map(([t,val,nota,tono])=>`<div class="${tono||''}"><dt>${esc(t)}</dt><dd>${esc(val)}</dd>${nota?`<p>${esc(nota)}</p>`:''}</div>`).join('')}</dl>`;
const nd=(x,f=v=>v)=>x===null||x===undefined?'ND':f(x);
const pct=x=>x===null||x===undefined?'ND':`${num(x)} %`;
const ir=(tab,txt)=>`<button class="boton suave chico" data-tab="agA6:${tab}">${esc(txt)}</button>`;
const sub=(ui,clave,def,opciones)=>{const act=ui[clave]||def;return {act,html:`<div class="sub-pestanas" role="tablist">${opciones.map(([k,t])=>`<button type="button" role="tab" class="${k===act?'act':''}" data-ui="${clave}:${k}" aria-selected="${k===act}" ${k===act?'data-fijo="1"':''}>${esc(t)}</button>`).join('')}</div>`};};
// data-ui alterna (vuelve a vacío si se pulsa el mismo): para las sub-pestañas se ignora ese efecto porque siempre hay una activa por defecto.

const ETIQ_PAGO={PENDIENTE:['PENDIENTE','Pendiente'],PARCIAL:['PARCIAL','Pago parcial'],PAGADA:['CUMPLIDO','Pagada'],ANULADA:['BLOQUEADA','Anulada']};
const ETIQ_VENC={VENCIDA:['BLOQUEADA','Vencida'],POR_VENCER:['PENDIENTE','Vence en 7 días o menos'],NO_VENCIDA:['CUMPLIDO','Dentro del plazo']};
const ETIQ_GEST={EN_COBRANZA:['PENDIENTE','En cobranza'],DUDOSA:['BLOQUEADA','Cobranza dudosa']};
const ETIQ_CONC={CONCILIADO:['CUMPLIDO','Conciliado'],EN_VERIFICACION:['PENDIENTE','En verificación'],PENDIENTE:['PENDIENTE','Pendiente'],CON_DIFERENCIA:['BLOQUEADA','Con diferencia'],REVERTIDO:['BLOQUEADA','Revertido'],RECHAZADO:['BLOQUEADA','Rechazado']};
const et=(m,k)=>m[k]?estado(m[k][0],m[k][1]):esc(k||'—');
const CAL={A:['CUMPLIDO','A · Excelente pagador'],B:['CUMPLIDO','B · Buen pagador'],C:['PENDIENTE','C · Riesgo medio'],D:['BLOQUEADA','D · Riesgo alto'],SIN_HISTORIAL:['PENDIENTE','Sin historial todavía'],SIN_CREDITO:['PENDIENTE','Sin crédito']};
const PRIO={CRITICA:['BLOQUEADA','Crítica'],ALTA:['BLOQUEADA','Alta'],MEDIA:['PENDIENTE','Media'],BAJA:['CUMPLIDO','Baja']};
const DOC={SIN_FACTURA:['PENDIENTE','Falta la factura'],CON_DIFERENCIAS:['BLOQUEADA','Con diferencias'],COTEJADA:['CUMPLIDO','Coincide con lo recibido']};
const PAGO={PAGADO:['CUMPLIDO','Pagado'],PROGRAMADO:['PENDIENTE','Programado'],POR_PAGAR_HOY:['PENDIENTE','Se paga hoy'],RETENIDO:['BLOQUEADA','Retenido hasta aclarar'],SIN_PROGRAMAR:['PENDIENTE','Sin programar']};
const hora=h=>h||'—';

// ---------- Gráfico de líneas (un solo eje, leyenda si hay 2 o más series, valor final rotulado) ----------
function lineas(series,{titulo,formato=num,alto=190}={}){
  const pts=series.flatMap(s=>s.puntos).filter(p=>p.y!==null&&p.y!==undefined);
  if(pts.length<2)return '<p class="vacio">Todavía hay muy pocos datos para dibujar la evolución.</p>';
  const W=640,H=alto,M={l:56,r:70,t:10,b:24},xs=[...new Set(series.flatMap(s=>s.puntos.map(p=>p.x)))].sort();
  const ys=pts.map(p=>p.y);let lo=Math.min(...ys),hi=Math.max(...ys);if(lo===hi){lo-=1;hi+=1;}const pad=(hi-lo)*.08;lo-=pad;hi+=pad;
  const X=x=>M.l+(xs.length>1?xs.indexOf(x)/(xs.length-1):0)*(W-M.l-M.r),Y=y=>M.t+(1-(y-lo)/(hi-lo))*(H-M.t-M.b);
  const grid=[0,1,2,3].map(i=>{const y=lo+(hi-lo)*i/3;return `<line x1="${M.l}" x2="${W-M.r}" y1="${Y(y)}" y2="${Y(y)}" class="g-reja"/><text x="${M.l-6}" y="${Y(y)+4}" text-anchor="end" class="g-eje">${esc(formato(y))}</text>`;}).join('');
  const ejeX=[xs[0],xs[Math.floor(xs.length/2)],xs.at(-1)].filter((x,i,a)=>a.indexOf(x)===i).map(x=>`<text x="${X(x)}" y="${H-6}" text-anchor="middle" class="g-eje">${esc(String(x).slice(5))}</text>`).join('');
  const cols=['var(--s1)','var(--s2)','var(--s3)','var(--s4)'];
  const trazos=series.map((s,i)=>{
    const p=s.puntos.filter(q=>q.y!==null&&q.y!==undefined),d=p.map((q,j)=>`${j?'L':'M'}${X(q.x).toFixed(1)},${Y(q.y).toFixed(1)}`).join(' '),u=p.at(-1);
    return `<path d="${d}" fill="none" stroke="${cols[i%4]}" stroke-width="2" stroke-linejoin="round"/>${p.map(q=>`<circle cx="${X(q.x).toFixed(1)}" cy="${Y(q.y).toFixed(1)}" r="${p.length>25?2:3.5}" fill="${cols[i%4]}" stroke="var(--nata)" stroke-width="2"><title>${esc(s.nombre)} · ${esc(q.x)}: ${esc(formato(q.y))}</title></circle>`).join('')}
      <text x="${X(u.x)+8}" y="${Y(u.y)+4}" class="g-valor">${esc(formato(u.y))}</text>`;
  }).join('');
  const leyenda=series.length>1?`<ul class="leyenda">${series.map((s,i)=>`<li><i style="background:${cols[i%4]}"></i>${esc(s.nombre)}</li>`).join('')}</ul>`:'';
  return `<figure class="grafico-linea"><figcaption>${esc(titulo||'')}</figcaption>${leyenda}<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(titulo||'Gráfico de líneas')}">${grid}${ejeX}${trazos}</svg></figure>`;
}
const cascada=(pasos)=>{ // barras horizontales simples: cada paso suma o resta; el último es el total
  const max=Math.max(...pasos.map(p=>Math.abs(p.v)),1);
  return `<ul class="cascada">${pasos.map(p=>`<li class="${p.total?'total':p.v<0?'resta':'suma'}"><span>${esc(p.t)}</span><i style="width:${Math.max(2,Math.abs(p.v)/max*100)}%"></i><strong>${soles(p.v)}</strong></li>`).join('')}</ul>`;
};
const nada=t=>`<p class="vacio">${esc(t)}</p>`;
const simular=(lista)=>`<div class="en-linea">${lista.map(([t,k])=>`<button class="boton suave" data-simular-tipo="A6:${k}">${esc(t)}</button>`).join('')}</div>`;

// =====================================================================
// DÍA A DÍA
// =====================================================================
function resumen(v,B){
  const C=v.fin.completa,R=C.resumen,P=C.principal,r=v.fin.resumen,K=P.confirmar.resumen,I=P.imprevistos,F=P.fijos,Pr=P.presupuesto;
  const mayor=I.porCategoria.find(c=>c.costoMes>0)||null;
  const ficha=(tab,titulo,cifra,lineas,tono='')=>`<article class="ficha-fin ${tono}"><h3>${esc(titulo)}</h3><p class="grande">${esc(cifra)}</p><ul>${lineas.map(l=>`<li>${esc(l)}</li>`).join('')}</ul><button class="boton suave chico" data-tab="agA6:${tab}">Ver y gestionar</button></article>`;
  const fichas=[
    ficha('pedidos','Confirmar pago y entrega',`${K.faltaPago} esperan pago`,[`${soles(K.porCobrarEntregado)} entregado y aún sin cobrar`,K.vencido>0?`${soles(K.vencido)} ya vencido`:'Nada vencido',`${K.enCamino} en camino · ${K.cerrados} ventas cerradas`],K.vencido>0?'aviso':''),
    ficha('cobros','Cuentas por cobrar',soles(R.porCobrar),[R.vencido>0?`${soles(R.vencido)} vencido`:'Nada vencido',`${soles(R.porVencer7)} vence en 7 días`,`${C.cxc.facturasAbiertas} factura(s) abiertas`],R.vencido>0?'aviso':''),
    ficha('pagos','Cuentas por pagar',soles(R.porPagar),[R.vencidoPagar>0?`${soles(R.vencidoPagar)} vencido`:'Nada vencido',`${soles(R.vence7)} vence en 7 días`,`${C.cxp.filas.filter(f=>f.saldo>0).length} documento(s) pendientes`],R.vencidoPagar>0?'aviso':''),
    ficha('fijos','Gastos fijos del mes',F?soles(F.total):'ND',F?[`Planilla ${soles(F.lineas[0].mes)}`,`Servicios ${soles(F.lineas[1].mes)}`,`Depreciación ${soles(F.lineas[3].mes)} (no sale dinero)`]:['Se activan con la actividad automática']),
    ficha('imprevistos','Gastos imprevistos del mes',soles(I.totalMes),[I.vecesMes?`${I.vecesMes} problema(s) con costo`:'Ningún problema con costo',mayor?`El que más pesa: ${mayor.categoria.toLowerCase()} (${soles(mayor.costoMes)})`:'Cada problema queda registrado con su costo',`Por pagar a terceros: ${soles(I.porPagar)}`],I.totalMes>0?'aviso':''),
    ficha('presupuesto','Presupuesto del mes',Pr?`${num(Pr.total.vigente?Pr.total.gastado/Pr.total.vigente*100:0)} % usado`:'ND',Pr?[`Gastado ${soles(Pr.total.gastado)} de ${soles(Pr.total.vigente)}`,`Disponible ${soles(Pr.total.disponible)}`,`Los imprevistos pesan ${num(Pr.pesoImprevistos)} % del gasto`]:['Se activa con la actividad automática'])
  ].join('');
  return `${cifras([['Dinero disponible',soles(R.caja),R.cuentas?`en ${Object.keys(R.cuentas).length} cuentas propias`:'cuenta bancaria única','bien'],['Nos deben',soles(R.porCobrar),R.vencido>0?`${soles(R.vencido)} ya vencido`:'nada vencido',R.vencido>0?'aviso':'bien'],['Debemos',soles(R.porPagar),R.vence7>0?`${soles(R.vence7)} vence en 7 días`:'nada vence esta semana'],
      ['Gastado en el mes',Pr?soles(Pr.total.gastado):'ND',Pr?`${soles(Pr.total.fijos)} fijos · ${soles(Pr.total.imprevistos)} imprevistos`:'']])}
    <div class="tablero-fin">${fichas}</div>
    ${/Nada pendiente/.test(B.controles||'')?'':B.controles}
    ${r.alertas.length?sec('Qué requiere atención',`<ul class="alertas-fin">${r.alertas.map(a=>`<li class="n-${esc(a.nivel)}">${esc(a.texto)}</li>`).join('')}</ul>`):''}
    ${sec('Lo que Finanzas resolvió sola',tabla([{t:'Cuándo'},{t:'Qué hizo'},{t:'Resultado'}],C.ger.decisiones.slice(0,5).map(d=>[`${fecha(d.fecha)} ${esc(hora(d.hora))}`,`<strong>${esc(d.tipo)}</strong><br><small>${esc(d.detalle)}</small>`,esc(d.resultado)]),{vacio:'Todavía no hubo gestiones automáticas.'}),'Cobros y pagos que coinciden con sus documentos se aplican solos; la persona solo interviene en excepciones.')}
    ${C.activa?'':'<p class="nota aviso">Activa la actividad automática en el Orquestador para ver las cuatro cuentas de tesorería, la planilla, los servicios y los impuestos.</p>'}`;
}

// ---------- Confirmar pago y entrega de cada pedido ----------
const PASOS_CIERRE=[['EN_CAMINO','Falta entregar'],['FALTA_FACTURA','Falta la factura'],['FALTA_PAGO','Falta el pago'],['FALTA_CONCILIAR','Falta cuadrar con el banco'],['CERRADO','Venta cerrada']];
function pedidos(v,ui){
  const X=v.fin.completa.principal.confirmar,K=X.resumen,N={EN_CAMINO:K.enCamino,FALTA_FACTURA:K.faltaFactura,FALTA_PAGO:K.faltaPago,FALTA_CONCILIAR:K.faltaConciliar,CERRADO:K.cerrados};
  const filtro=ui.finConf||'FALTA_PAGO',lista=X.filas.filter(f=>filtro==='TODOS'||f.estado===filtro);
  const E={EN_CAMINO:['PENDIENTE','Falta entregar'],FALTA_FACTURA:['PENDIENTE','Falta la factura'],FALTA_PAGO:['PENDIENTE','Falta el pago'],FALTA_CONCILIAR:['PENDIENTE','Falta cuadrar con el banco'],CERRADO:['CUMPLIDO','Venta cerrada']};
  const pasos=`<ol class="pasos-cierre">${PASOS_CIERRE.map(([k,t],i)=>`<li><button type="button" class="${filtro===k?'act':''}" data-ui="finConf:${k}"><span class="n">${N[k]}</span><span>${esc(t)}</span></button></li>`).join('')}<li><button type="button" class="${filtro==='TODOS'?'act':''}" data-ui="finConf:TODOS"><span class="n">${X.filas.length}</span><span>Todos</span></button></li></ol>`;
  return `<section><h2>Confirmar pago y entrega de pedidos</h2><p class="regla-cierre">${esc(X.regla)}</p>${pasos}
    ${tabla([{t:'Pedido'},{t:'Cliente'},{t:'Entrega'},{t:'Factura'},{t:'Importe',n:1},{t:'Cobrado',n:1},{t:'Saldo',n:1},{t:'Vence / próximo cobro'},{t:'Situación'},{t:''}],
      lista.map(f=>[`${esc(f.caso)}<br><small>${esc(f.pedido)}</small>`,esc(f.cliente),f.entregas?`${f.entregadas} de ${f.entregas}${f.fechaEntrega?`<br><small>${fecha(f.fechaEntrega)}</small>`:''}`:'—',f.facturas.length?f.facturas.map(esc).join('<br>'):'—',
        soles(f.importe),soles(f.cobrado),soles(f.saldo),f.vence?`${fecha(f.vence)}${f.vencida?' <span class="vencida">vencida</span>':''}${f.proximo?`<br><small>Próximo cobro: ${fecha(f.proximo.fecha)}${f.proximo.monto?` · ${soles(f.proximo.monto)}`:' · el saldo'}</small>`:''}`:'—',
        estado(E[f.estado][0],E[f.estado][1]),f.tarea&&(v.tareas||[]).some(x=>x.id===f.tarea)?`<button class="boton suave chico" data-tarea="${esc(f.tarea)}">Registrar depósito</button>`:'']),
      {vacio:'Ningún pedido en esta situación.'})}
    <p class="nota">Cada depósito que llega se aplica solo a la factura que corresponde y baja el saldo del pedido. Cuando el saldo llega a cero y el banco lo confirma, el pedido se cierra solo. Registrar un depósito a mano solo hace falta si el cliente paga antes de lo previsto.</p></section>`;
}

// ---------- Gastos fijos ----------
function fijos(v){
  const F=v.fin.completa.principal.fijos;
  if(!F)return '<p class="nota aviso">Los gastos fijos (planilla, servicios, impuestos y depreciación) se activan con la actividad automática en el Orquestador.</p>';
  return `<section><h2>Gastos fijos de ${esc(F.mes)}</h2><p class="nota-panel">Son los que se repiten todos los meses aunque no pase ningún problema.</p>
    ${tabla([{t:'Concepto'},{t:'Este mes',n:1},{t:'Próximo pago'},{t:'Cuándo se paga'}],F.lineas.map(l=>[`<strong>${esc(l.nombre)}</strong>`,l.mes===null?'—':soles(l.mes),l.proximo?`${fecha(l.proximo.fecha)}${l.proximo.monto?` · ${soles(l.proximo.monto)}${l.proximo.estimado?' (estimado)':''}`:''}`:'No sale dinero',esc(l.regla)]))}
    <p class="nota">Total de gastos fijos del mes: <strong>${soles(F.total)}</strong>${F.lineas[2].mes>0?' (incluye el IGV acumulado por pagar)':''}.</p></section>
    ${sec('Gastos fijos por área',tabla([{t:'Área'},{t:'Planilla',n:1},{t:'Servicios',n:1},{t:'Depreciación',n:1},{t:'Total',n:1}],F.porArea.map(a=>[esc(a.nombre),soles(a.planilla),soles(a.servicios),soles(a.depreciacion),`<strong>${soles(a.total)}</strong>`])))}`;
}

// ---------- Gastos imprevistos y cuánto cuesta cada problema ----------
const EFECTO={presupuesto:'Gasta presupuesto del área',resultado:'Pérdida: baja la utilidad',interno:'Costo propio',compras:'Compra más cara'};
function imprevistos(v){
  const P=v.fin.completa.principal,I=P.imprevistos,T=P.tarifario;
  return `${cifras([['Problemas con costo este mes',num(I.vecesMes),'cada uno queda registrado con su causa'],['Costo del mes',soles(I.totalMes),`en total desde el inicio: ${soles(I.total)}`,I.totalMes>0?'aviso':''],['Sale de caja este mes',soles(I.saleDeCajaMes),'servicios de terceros, con IGV'],['Por pagar a terceros',soles(I.porPagar),'se paga a los 7 días']])}
    ${sec('Cuánto costó cada tipo de problema',tabla([{t:'Tipo de problema'},{t:'Veces',n:1},{t:'Costo total',n:1},{t:'Este mes',n:1}],I.porCategoria.map(c=>[esc(c.categoria),num(c.veces),soles(c.costo),soles(c.costoMes)]),{vacio:'Todavía no pasó ningún problema con costo. Se registran solos cuando ocurren o al simularlos.'}),I.nota)}
    ${sec('Cada problema, con su costo',(()=>{const fila=f=>[fecha(f.fecha),esc(f.categoria),`${esc(f.concepto)}${f.detalle?`<br><small>${esc(f.detalle)}</small>`:''}`,esc(f.origen),f.caso?esc(f.caso):'—',`<strong>${soles(f.costo)}</strong>${f.conIgv!==f.costo?`<br><small>${soles(f.conIgv)} con IGV</small>`:''}`,esc(f.centroNombre),esc(EFECTO[f.efecto]||''),esc(f.estadoPago)];
      const col=[{t:'Fecha'},{t:'Tipo'},{t:'Qué pasó'},{t:'Origen'},{t:'Pedido'},{t:'Costo',n:1},{t:'Área'},{t:'Efecto'},{t:'Pago'}],vac={vacio:'Sin problemas con costo todavía.'};
      return `${tabla(col,I.filas.slice(0,10).map(fila),vac)}${I.filas.length>10?`<details class="asiento"><summary>Ver los ${I.filas.length-10} anteriores</summary>${tabla(col,I.filas.slice(10).map(fila),vac)}</details>`:''}`;})())}
    ${I.retenidos.lotes.length?sec('Lotes retenidos por Calidad',tabla([{t:'Lote'},{t:'Producto'},{t:'Cajas',n:1},{t:'Valor retenido',n:1}],I.retenidos.lotes.map(l=>[esc(l.lote),esc(l.producto),num(l.cajas),soles(l.valor)])),`Es dinero inmovilizado, no gasto: solo se pierde si el lote se descarta. Total retenido: ${soles(I.retenidos.valor)}.`):''}
    ${sec('Mantenimiento de máquinas, por tipo',tabla([{t:'Tipo de máquina'},{t:'Preventivos',n:1},{t:'Costo preventivo',n:1},{t:'Correctivos',n:1},{t:'Costo correctivo',n:1},{t:'Costo medio por avería',n:1},{t:'Reparaciones con terceros',n:1},{t:'Total',n:1}],P.mantenimiento.map(m=>[esc(m.familia),num(m.preventivas),soles(m.costoPreventivo),num(m.correctivas),soles(m.costoCorrectivo),m.costoMedio===null?'—':soles(m.costoMedio),soles(m.externo),`<strong>${soles(m.total)}</strong>`]),{vacio:'Todavía no hubo mantenimientos.'}))}
    <details class="asiento"><summary>Cuánto cuesta cada problema: tarifas y reglas (${T.lista.length} servicios)</summary>
      ${tabla([{t:'Servicio'},{t:'Se usa en'},{t:'Tarifa (sin IGV)',n:1},{t:'Unidad'},{t:'Veces usado',n:1},{t:'Gastado',n:1}],T.lista.map(t=>[esc(t.nombre),esc(t.categoria),t.precio===null?'Según cotización':soles(t.precio),esc(t.unidad),num(t.veces),soles(t.gastado)]))}
      <ul class="lista-simple">${T.reglas.map(r=>`<li><strong>${esc(r.tema)}:</strong> ${esc(r.regla)}${r.detalle?` <small>${esc(r.detalle)}</small>`:''}</li>`).join('')}</ul></details>
    ${sec('Simular un problema con costo',simular([['Obligaciones simultáneas','obligaciones'],['Incremento de costos de materiales','incremento_costos'],['Factura de proveedor inconsistente','factura_inconsistente']]),'Los problemas de planta, almacén y transporte se simulan desde su agente; su costo aparece aquí solo.')}`;
}

// ---------- Presupuesto del mes y efecto de los problemas ----------
function presupuesto(v){
  const P=v.fin.completa.principal.presupuesto,G=v.fin.completa.ger;
  if(!P)return '<p class="nota aviso">El presupuesto por área se activa con la actividad automática en el Orquestador.</p>';
  const T=P.total;
  return `${cifras([['Presupuesto del mes',soles(T.vigente),'suma de todas las áreas'],['Gastado',soles(T.gastado),`${num(T.vigente?T.gastado/T.vigente*100:0)} % del presupuesto`],['Disponible',soles(T.disponible),'lo que queda por usar','bien'],['Efecto de los imprevistos',soles(T.imprevistos),`${num(P.pesoImprevistos)} % de lo gastado`,T.imprevistos>0?'aviso':'']])}
    ${sec(`Presupuesto de ${P.mes} por área`,tabla([{t:'Área'},{t:'Presupuesto',n:1},{t:'Gastos fijos',n:1},{t:'Operación normal',n:1},{t:'Imprevistos',n:1},{t:'Gastado',n:1},{t:'Disponible',n:1},{t:'Uso del presupuesto'},{t:'Sin los imprevistos'}],
      P.areas.map(a=>[esc(a.nombre),soles(a.vigente),soles(a.fijos),soles(a.rutina),a.imprevistos>0?`<strong class="aviso-t">${soles(a.imprevistos)}</strong>`:soles(0),soles(a.gastado),soles(a.disponible),a.uso===null?'—':`${medidor(a.gastado,a.vigente,{etiqueta:`${a.nombre} usó ${a.uso} %`,tono:a.uso>100?'mal':a.uso>85?'aviso':'bien'})}<small>${num(a.uso)} %</small>`,a.usoSinImprevistos===null?'—':`${num(a.usoSinImprevistos)} %`])),P.nota)}
    ${sec('Cómo se reparte lo gastado',barra([{t:'Gastos fijos',v:T.fijos,c:'s1'},{t:'Operación normal (compras y viajes)',v:T.rutina,c:'s3'},{t:'Imprevistos',v:T.imprevistos,c:'s2'}],{unidad:'soles',titulo:'Reparto del gasto del mes'}))}
    ${sec('Presupuesto movido entre áreas',tabla([{t:'Cuándo'},{t:'De'},{t:'A'},{t:'Importe',n:1},{t:'Por qué'}],G.reasignaciones.map(r=>[fecha(r.fecha),esc(r.deNombre),esc(r.aNombre),soles(r.monto),esc(r.motivo)]),{vacio:'Todavía no hizo falta mover presupuesto de un área a otra.'}))}
    <p class="en-linea">${ir('presup','Ver proyección de caja y capital de trabajo (para decidir)')}</p>`;
}

// ---------- Cobros y clientes ----------
function detalleFactura(f){
  return `<div class="detalle-fin"><h3>Factura ${esc(f.id)} · ${esc(f.clienteNombre)}</h3>
    ${cifras([['Importe',soles(f.importe),f.anticipoAplicado?`descuenta anticipo de ${soles(f.anticipoAplicado)}`:'IGV incluido'],['Cobrado',soles(f.cobrado),f.ultimoCobro?`último cobro ${fecha(f.ultimoCobro)}`:'sin cobros todavía'],['Saldo',soles(f.saldo),f.saldo>0.004?(f.diasAtraso>0?`${f.diasAtraso} días de atraso`:`vence el ${fecha(f.vence)}`):'cancelada',f.diasAtraso>0?'mal':'']])}
    <p><strong>De dónde viene:</strong> ${esc(f.origen)}${f.pedido?` (${esc(f.pedido)})`:''}. <strong>Condición:</strong> ${esc(f.condicion)}, emitida el ${fecha(f.emitida)}, vence el ${fecha(f.vence)}. ${f.condicion!=='Contado'?'El cliente puede pagar por abonos en cualquier momento o el total antes de vencer.':'Se paga el mismo día de la entrega.'}</p>
    ${f.nc?`<p><strong>Notas de crédito:</strong> ${f.notas.map(n=>`${esc(n.id)} ${soles(n.total)} (${esc(n.motivo)})`).join('; ')}.</p>`:''}
    ${f.proximo?`<p><strong>Próximo cobro programado:</strong> ${fecha(f.proximo.fecha)} a las ${esc(f.proximo.hora)}${f.proximo.monto?` por ${soles(f.proximo.monto)}`:' por el saldo'}.</p>`:''}
    ${tabla([{t:'Fecha'},{t:'Hora'},{t:'Medio'},{t:'Tipo'},{t:'Pagó',n:1},{t:'Saldo antes',n:1},{t:'Saldo después',n:1},{t:'Banco'},{t:'Cuenta que recibe'},{t:'Estado'}],f.cobros.map(c=>[fecha(c.fecha),esc(hora(c.hora)),esc(c.medio),esc(c.modalidad==='Total'?'Pago total':'Abono'),soles(c.importe),soles(c.antes),soles(c.despues),esc(c.banco),esc(c.cuenta),c.revertido?et(ETIQ_CONC,'REVERTIDO'):et(ETIQ_CONC,c.conciliacion)]),{vacio:'Esta factura todavía no tiene cobros.'})}
    ${f.cobranza.length?`<h4>Gestión de cobranza</h4><ul class="lista-simple">${f.cobranza.map(c=>`<li>${fecha(c.fecha)} ${esc(hora(c.hora))}: ${esc(c.accion)}</li>`).join('')}</ul>`:''}
    <p class="en-linea"><button class="boton suave chico" data-traza="pedido:${esc(f.caso||'')}" ${f.caso?'':'disabled'}>Ver el pedido completo</button></p></div>`;
}
function fichaCliente(c){
  const A=c.abonosIniciales;
  return `<div class="detalle-fin"><h3>Historial crediticio · ${esc(c.nombre)}</h3>
    <p>${estado(CAL[c.calificacion.id][0],CAL[c.calificacion.id][1])} ${esc(c.motivo)}</p>
    <p><strong>Condición:</strong> ${esc(c.condicion)}</p>
    ${cifras([['Línea de crédito',c.linea?soles(c.linea):'Sin crédito',`plazo ${c.plazo||0} días`],['Deuda abierta',soles(c.deuda),c.vencido>0?`${soles(c.vencido)} vencido`:'nada vencido',c.vencido>0?'mal':''],['Pedidos aprobados sin facturar',soles(c.comprometido),'cuentan contra la línea'],['Crédito disponible',soles(c.disponible),c.uso!==null?`${c.uso} % de la línea en uso`:'',c.disponible<0?'mal':'bien'],
      ['Pagos a tiempo',c.puntualidad===null?'ND':`${c.puntualidad} %`,`${c.facturasPagadas} factura(s) canceladas; se toleran ${c.tolerancia} días de atraso`],['Días promedio de pago',nd(c.diasPagoPromedio),c.atrasoMedio?`cuando se atrasa, ${c.atrasoMedio} días`:'sin atrasos'],['Abonos hechos',c.abonos,'pagos parciales de facturas'],['Mayor mora actual',`${c.maxMora} días`,'',c.maxMora>0?'mal':'bien']])}
    <p><strong>Abono inicial (cuando el pedido pasa su línea):</strong> pedido ${A.pedidos} vez/veces, pagado ${A.pagados}, no pagado ${A.noPagados}, cambió a pago sin crédito ${A.cambiosASinCredito}. <small>${esc(c.comercial)}</small></p>
    ${c.pendientes.length?`<p class="nota aviso">Pedido detenido: falta el abono de ${soles(c.pendientes[0].monto)} (${esc(c.pendientes[0].caso)}).</p>`:''}
    <h4>Línea de tiempo del crédito</h4>
    ${tabla([{t:'Cuándo'},{t:'Qué pasó'},{t:'Detalle'},{t:'Importe',n:1}],c.historial.map(h=>[`${fecha(h.fecha)}<br><small>${esc(hora(h.hora))}</small>`,`<strong>${esc(h.etiqueta||h.tipo)}</strong>`,esc(h.detalle),h.monto?soles(h.monto):'—']),{vacio:'Este cliente todavía no tiene movimientos de crédito.'})}</div>`;
}
function cobros(v,ui){
  const X=v.fin.completa.cxc,S=sub(ui,'finCobros','facturas',[['facturas','Facturas por cobrar'],['abonos','Cobros recibidos'],['clientes','Clientes y crédito'],['cobranza','Cobranza automática'],['anticipos','Anticipos y depósitos']]);
  let cuerpo='';
  if(S.act==='facturas'){
    const sel=ui.finFactura&&X.facturas.find(f=>f.id===ui.finFactura);
    cuerpo=`${cifras([['Total por cobrar',soles(X.total),`${X.facturasAbiertas} factura(s) abiertas`],['Vencido',soles(X.vencido),X.vencido>0?'se está cobrando':'nada vencido',X.vencido>0?'aviso':'bien'],['Vence en 7 días',soles(X.porVencer7),'']])}
      ${sec('Edad de la deuda',X.total>0?barra([{t:'Dentro del plazo',v:X.aging.alDia,c:'seg-a1'},{t:'1–30 días',v:X.aging.t1,c:'seg-a2'},{t:'31–60',v:X.aging.t2,c:'seg-a3'},{t:'61–90',v:X.aging.t3,c:'seg-a4'},{t:'Más de 90',v:X.aging.t4,c:'seg-a5'}],{total:X.total,unidad:'soles',titulo:'Edad de la deuda'}):nada('No hay deuda abierta.'))}
      ${sec('Facturas',`${tabla([{t:'Factura'},{t:'Cliente'},{t:'Importe',n:1},{t:'Abonado',n:1},{t:'Saldo',n:1},{t:'Vence'},{t:'Pago'},{t:'Plazo'},{t:'Gestión'},{t:''}],X.facturas.map(f=>[esc(f.id),esc(f.clienteNombre),soles(f.importe),soles(f.cobrado),soles(f.saldo),fecha(f.vence),et(ETIQ_PAGO,f.estadoPago),f.vencimiento?(f.vencimiento==='VENCIDA'?estado('BLOQUEADA',`Vencida hace ${f.diasAtraso} d`):et(ETIQ_VENC,f.vencimiento)):'—',f.gestion?et(ETIQ_GEST,f.gestion):'—',`<button class="boton suave chico" data-ui="finFactura:${esc(f.id)}">${ui.finFactura===f.id?'Ocultar':'Ver detalle'}</button>`]))}${sel?detalleFactura(sel):''}`,'Pulsa «Ver detalle» para ver todos los cobros de la factura, con fecha, hora, medio de pago, saldo antes y después.')}`;
  }else if(S.act==='abonos'){
    cuerpo=sec('Cobros recibidos (los más recientes)',tabla([{t:'Fecha'},{t:'Hora'},{t:'Cliente'},{t:'Factura'},{t:'Medio'},{t:'Tipo'},{t:'Importe',n:1},{t:'Saldo antes',n:1},{t:'Saldo después',n:1},{t:'Cuenta'},{t:'Estado'}],X.cobros.map(c=>[fecha(c.fecha),esc(hora(c.hora)),esc(c.cliente),esc(c.factura)+(c.anticipo?' <small>anticipo</small>':''),esc(c.medio),esc(c.modalidad),soles(c.importe),c.antes===null?'—':soles(c.antes),c.despues===null?'—':soles(c.despues),esc(c.cuenta),et(ETIQ_CONC,c.revertido?'REVERTIDO':c.conciliacion)])),
      'Un cobro mueve la caja, no la utilidad. Si el banco rechaza una transferencia, el cobro se revierte con un movimiento relacionado y la factura vuelve a tener saldo.')
      +(X.sinIdentificar.length?sec('Depósitos sin identificar',tabla([{t:'Fecha'},{t:'Referencia'},{t:'Importe',n:1},{t:'Glosa'}],X.sinIdentificar.map(b=>[fecha(b.fecha),esc(b.ref),soles(b.importe),esc(b.glosa)])),'Esperan que se identifique al cliente antes de aplicarse a una factura.'):'')
      +sec('Simular un problema',simular([['Abono incompleto de un cliente','abono_incompleto'],['Transferencia rechazada por el banco','transferencia_rechazada'],['Cliente moroso','moroso'],['Depósito sin identificar','abono_sin_identificar'],['Devolución de un cliente','devolucion']]));
  }else if(S.act==='clientes'){
    const sel=X.clientes.find(c=>c.id===(ui.finCliente||X.clientes[0]?.id));
    cuerpo=`${sec('Cómo funciona el crédito',`<ol class="lista-simple"><li>Si el pedido cabe en la línea del cliente, avanza solo.</li><li>Si pasa la línea, el cliente debe pagar un <strong>abono inicial</strong> antes de que el pedido continúe (si no tiene deuda a la cual abonar, es un anticipo).</li><li>Cuando Finanzas confirma el abono, avisa a Comercial y el pedido sigue.</li><li>Si el cliente no paga el abono, el pedido no avanza, salvo que cambie a <strong>pago sin crédito</strong> y pague todo en la entrega.</li><li>Ya con crédito, el cliente paga por abonos cuando quiera o el total antes de que se cumpla su plazo.</li><li>Finanzas confirma cada pago antes de cerrar la venta, y todo queda en el historial del cliente.</li></ol>`)}
      ${sec('Clientes',tabla([{t:'Cliente'},{t:'Calificación'},{t:'Línea',n:1},{t:'Deuda',n:1},{t:'Disponible',n:1},{t:'Pagos a tiempo',n:1},{t:'Abono inicial'},{t:''}],X.clientes.map(c=>[esc(c.nombre),estado(CAL[c.calificacion.id][0],CAL[c.calificacion.id][1]),c.linea?soles(c.linea):'Sin crédito',soles(c.deuda),c.linea?soles(c.disponible):'—',c.puntualidad===null?'ND':`${c.puntualidad} %`,c.pendientes.length?estado('PENDIENTE','Esperando abono'):`${c.abonosIniciales.pagados} pagado(s)`,`<button class="boton suave chico" data-ui="finCliente:${esc(c.id)}">Ver historial</button>`])))}
      ${sel?fichaCliente(sel):''}
      ${sec('Simular un problema',simular([['Restricción de crédito a un cliente','restriccion'],['Cliente moroso','moroso']]))}`;
  }else if(S.act==='cobranza'){
    cuerpo=sec('Cobranza automática',`<p>Cuando se acerca o pasa el vencimiento, Finanzas avisa sola al cliente:</p><ul class="lista-simple">${X.etapas.map(e=>`<li><strong>${e.dias<0?`${-e.dias} días antes`:e.dias===0?'El día del vencimiento':`${e.dias} días después`}:</strong> ${esc(e.accion)}</li>`).join('')}</ul>
      ${tabla([{t:'Cuándo'},{t:'Factura'},{t:'Cliente'},{t:'Acción'},{t:'Saldo',n:1}],X.cobranza.map(c=>[`${fecha(c.fecha)} ${esc(hora(c.hora))}`,esc(c.factura),esc(c.clienteNombre),esc(c.accion),soles(c.saldo)]),{vacio:'Aún no hay gestiones de cobranza: ninguna factura se acerca a su vencimiento.'})}`);
  }else{
    cuerpo=sec('Anticipos pendientes de depósito',tabla([{t:'Comprobante'},{t:'Pedido'},{t:'Cliente'},{t:'Importe',n:1},{t:'Saldo',n:1},{t:'Emitido'}],X.anticipos.filas.map(a=>[esc(a.id),esc(a.caso),esc(a.cliente),soles(a.total),soles(a.saldo),fecha(a.emitida)]),{vacio:'No hay anticipos esperando depósito.'}),`Anticipos ya recibidos: ${soles(X.anticipos.recibidos)}. Con anticipo, el pedido no se prepara hasta recibir el dinero; la factura final lo descuenta.`);
  }
  return `${S.html}${cuerpo}`;
}

// ---------- Pagos y proveedores ----------
function detallePago(f){
  return `<div class="detalle-fin"><h3>${esc(f.tipo)} · ${esc(f.id)}</h3>
    <p><strong>A quién se paga:</strong> ${esc(f.acreedor)}. <strong>Condición:</strong> ${esc(f.condicion)}. <strong>Vence:</strong> ${fecha(f.vence)}.</p>
    ${f.oc?`<p><strong>Orden de compra:</strong> ${esc(f.oc)} (${esc(f.detalle.orden||'')}). <strong>Recibido:</strong> ${esc(f.recepcion)}. ${f.detalle.facturado?`<strong>Facturado:</strong> ${esc(f.detalle.facturado)}.`:'Todavía no llega la factura: se registra una provisión por lo recibido.'}</p>`:`<p>${esc(f.recepcion||'')}</p>`}
    ${f.diferencias.length?`<p class="nota aviso">Diferencias: ${f.diferencias.map(esc).join('; ')}. Se retiene el pago de lo no sustentado hasta aclararlo.</p>`:''}
    <p>${f.pagadoEl?`Pagado el ${fecha(f.pagadoEl)}: ${soles(f.pagado)}.`:`Saldo por pagar: <strong>${soles(f.saldo)}</strong>. ${f.programado?`Programado para el ${fecha(f.programado)}.`:''}`}</p></div>`;
}
function pagos(v,ui,B){
  const P=v.fin.completa.cxp,S=sub(ui,'finPagos','pendientes',[['pendientes','Por pagar'],['programados','Próximos pagos'],['realizados','Pagos realizados'],['terceros','Servicios de terceros'],['registro','Registrar factura']]);
  let c='';
  if(S.act==='pendientes'){
    const sel=ui.finPago&&P.filas.find(f=>f.id===ui.finPago);
    c=`${cifras([['Total por pagar',soles(P.porPagar),'compras, servicios, planilla e impuestos'],['Vencido',soles(P.vencido),P.vencido>0?'se paga hoy si hay fondos':'nada vencido',P.vencido>0?'mal':'bien'],['Vence en 7 días',soles(P.vence7),''],['Recibido sin factura',soles(P.sinFactura),'se registra como provisión',P.sinFactura>0?'aviso':'']])}
      ${P.liquidez?`<p class="nota ${P.liquidez.alcanza?'bien':'mal'}">${esc(P.liquidez.texto)}</p>`:''}
      ${sec('Cuentas por pagar',`${tabla([{t:'Documento'},{t:'A quién'},{t:'Tipo'},{t:'Importe',n:1},{t:'Saldo',n:1},{t:'Vence'},{t:'Prioridad'},{t:'Documentos'},{t:'Pago'},{t:''}],P.filas.map(f=>[esc(f.id),esc(f.acreedor),esc(f.tipo),soles(f.importe),soles(f.saldo),fecha(f.vence),f.prioridad?et(PRIO,f.prioridad):'—',et(DOC,f.estadoDocumental),et(PAGO,f.estadoPago),`<button class="boton suave chico" data-ui="finPago:${esc(f.id)}">${ui.finPago===f.id?'Ocultar':'Ver detalle'}</button>`]))}${sel?detallePago(sel):''}`,'Una factura de proveedor solo se paga si coincide con la orden de compra y lo recibido. Planilla e impuestos tienen prioridad crítica.')}
      ${sec('Edad de la deuda con proveedores',P.porPagar>0?barra([{t:'Dentro del plazo',v:P.aging.alDia,c:'seg-a1'},{t:'1–30 días',v:P.aging.t1,c:'seg-a2'},{t:'31–60',v:P.aging.t2,c:'seg-a3'},{t:'Más de 60',v:(P.aging.t3||0)+(P.aging.t4||0),c:'seg-a5'}],{total:P.porPagar,unidad:'soles',titulo:'Edad de la deuda'}):nada('No hay deuda con proveedores.'))}`;
  }else if(S.act==='programados'){
    c=sec('Pagos de los próximos 14 días',`${P.liquidez?`<p class="nota ${P.liquidez.alcanza?'bien':'mal'}">${esc(P.liquidez.texto)}</p>`:''}${tabla([{t:'Fecha'},{t:'Concepto'},{t:'A quién'},{t:'Importe',n:1},{t:'Tipo'}],P.programacion.map(p=>[fecha(p.fecha),esc(p.concepto),esc(p.acreedor),soles(p.monto),esc(p.tipo.toLowerCase())]),{vacio:'No hay pagos próximos.'})}`,'Si la cuenta de pagos no alcanza, Tesorería traslada fondos desde la recaudadora (y usa la reserva solo si hace falta). Un traslado entre cuentas propias no es gasto.')
      +sec('Simular un problema',simular([['Obligaciones simultáneas','obligaciones'],['Factura de proveedor inconsistente','factura_inconsistente'],['Incremento de costos de materiales','incremento_costos'],['Crisis de liquidez','liquidez']]));
  }else if(S.act==='realizados'){
    c=sec('Pagos realizados',tabla([{t:'Fecha'},{t:'Hora'},{t:'Concepto'},{t:'Importe',n:1},{t:'Salió de'},{t:'Banco'}],P.pagados.map(p=>[fecha(p.fecha),esc(hora(p.hora)),esc(p.concepto),soles(p.importe),esc(p.desde),et(ETIQ_CONC,p.conciliacion)]),{vacio:'Todavía no se hizo ningún pago.'}));
  }else if(S.act==='terceros'){
    c=B.gasto;
  }else{
    c=B.cxp;
  }
  return `${S.html}${c}`;
}

// ---------- Tesorería ----------
function tesoreria(v,ui,B){
  const T=v.fin.completa.tes,S=sub(ui,'finTes','cuentas',[['cuentas','Cuentas y traslados'],['conciliacion','Conciliación con el banco'],['proyeccion','Próximas semanas']]);
  let c='';
  if(S.act==='cuentas'){
    c=`${T.cuentas.length?`<div class="cuentas-fin">${T.cuentas.map(x=>`<article class="cuenta-fin"><h3>${esc(x.nombre)}</h3><p class="grande">${soles(x.contable)}</p><p><small>${esc(x.uso)}</small></p>
        <dl><div><dt>Según el banco</dt><dd>${soles(x.bancario)}</dd></div><div><dt>Comprometido</dt><dd>${soles(x.comprometido)}</dd></div><div><dt>Restringido</dt><dd>${soles(x.restringido)}</dd></div><div><dt>Libre para usar</dt><dd>${soles(x.disponible)}</dd></div></dl></article>`).join('')}</div>
      <p class="nota">Total en cuentas: <strong>${soles(T.total)}</strong>. ${esc(T.nota)}</p>`:'<p class="nota aviso">Las cuatro cuentas se activan con la actividad automática.</p>'}
      ${sec('Traslados entre cuentas propias',tabla([{t:'Fecha'},{t:'Hora'},{t:'De'},{t:'A'},{t:'Importe',n:1},{t:'Motivo'}],T.traslados.map(t=>[fecha(t.fecha),esc(hora(t.hora)),esc(t.deNombre),esc(t.aNombre),soles(t.monto),esc(t.motivo)]),{vacio:'Todavía no hizo falta ningún traslado.'}),'Tesorería los hace sola cada día para que la cuenta de pagos cubra lo que vence en 7 días.')}
      ${sec('Simular un problema',simular([['Crisis de liquidez','liquidez'],['Obligaciones simultáneas','obligaciones']]))}`;
  }else if(S.act==='conciliacion'){
    const e=T.conciliacion.estados,N={CONCILIADO:'Conciliados',EN_VERIFICACION:'En verificación',PENDIENTE:'Pendientes',CON_DIFERENCIA:'Con diferencia',REVERTIDO:'Revertidos',RECHAZADO:'Rechazados'};
    c=`${cifras(Object.keys(N).map(k=>[N[k],e[k]||0,'movimientos',k==='CONCILIADO'?'bien':(e[k]?'aviso':'')]))}
      ${sec('Movimientos sin conciliar',tabla([{t:'Fecha'},{t:'Referencia'},{t:'Tipo'},{t:'Importe',n:1},{t:'Estado'}],T.conciliacion.pendientes.map(m=>[fecha(m.fecha),esc(m.ref),esc(m.tipo==='INGRESO'?'Cobro':'Pago'),soles(m.importe),et(ETIQ_CONC,m.estado)]),{vacio:'Todo está conciliado con el banco.'}),'La conciliación se hace sola: cada movimiento del ERP se compara con el extracto del banco.')}
      <details class="asiento"><summary>Detalle del extracto y las conciliaciones</summary>${B.banco}</details>`;
  }else{
    c=sec('Caja por semana (estimación de lo ya facturado y comprado)',tabla([{t:'Semana desde'},{t:'Cobros',n:1},{t:'Pagos',n:1},{t:'Caja al final',n:1}],T.semanas.map(s=>[fecha(s.desde),soles(s.cobros),soles(s.pagos),soles(s.final)])),'Solo incluye documentos ya emitidos; la proyección con ventas nuevas está en Presupuesto y proyecciones.');
  }
  return `${S.html}${c}`;
}

// ---------- Costos e inventarios ----------
function costos(v,ui){
  const K=v.fin.completa.costos,S=sub(ui,'finCostos','hojas',[['hojas','Costo de cada lote'],['logistica','Costo de entregar'],['inventario','Inventario valorizado'],['kardex','Entradas y salidas']]);
  let c='';
  if(S.act==='hojas'){
    const sel=K.hojas.find(h=>h.lote===(ui.finLote||K.hojas[0]?.lote));
    c=`${sec('Lotes producidos',tabla([{t:'Lote'},{t:'Producto'},{t:'Fecha'},{t:'Cajas',n:1},{t:'Costo total',n:1},{t:'Costo por caja',n:1},{t:'Precio de venta',n:1},{t:'Margen'},{t:''}],K.hojas.map(h=>[esc(h.lote),esc(h.producto),fecha(h.fecha),num(h.cajas),soles(h.total),soles(h.unitario),soles(h.precioVenta),`${h.margenEstandar} %`,`<button class="boton suave chico" data-ui="finLote:${esc(h.lote)}">Ver cómo se compone</button>`])),K.metodo)}
      ${sel?`<div class="detalle-fin"><h3>Costo del lote ${esc(sel.lote)} · ${esc(sel.producto)}</h3>${cascada([...sel.materiales.map(m=>({t:`${m.nombre} (${num(m.cantidad)})`,v:m.monto})),{t:'Mano de obra, energía y demás costos de conversión',v:sel.conversion},{t:'Costo total del lote',v:sel.total,total:true}])}</div>`:''}
      ${K.enCurso.length?sec('Órdenes en proceso (costo a la fecha)',tabla([{t:'Orden'},{t:'Producto'},{t:'Estado'},{t:'Cajas',n:1},{t:'Materiales consumidos',n:1}],K.enCurso.map(o=>[esc(o.op),esc(o.producto),estado(o.estado),num(o.cantidad),soles(o.materialesALaFecha)])),'El costo se va acumulando a medida que se consumen materiales; se cierra al terminar el lote.'):''}`;
  }else if(S.act==='logistica'){
    c=sec('Costo real de cada viaje y cuánto le toca a cada pedido',K.viajes.length?K.viajes.map(vj=>`<div class="detalle-fin"><h3>${esc(vj.id)} · ${fecha(vj.fecha)} · ${soles(vj.total)}</h3>${tabla([{t:'Pedido'},{t:'Cliente'},{t:'Peso (kg)',n:1},{t:'Le toca',n:1}],vj.asignado.map(a=>[esc(a.caso),esc(a.cliente),num(a.kg),soles(a.monto)]))}<small>Combustible, peaje, chofer y demás: ${vj.items.map(i=>`${esc(i.concepto)} ${soles(i.monto)}`).join(' · ')}. Lo asignado suma exactamente el costo del viaje.</small></div>`).join(''):nada('Todavía no hay viajes con costo real.'));
  }else if(S.act==='inventario'){
    const I=K.inventario;
    c=`${cifras([['Materiales en almacén',soles(I.totalMateriales),`libro: ${soles(I.libroMateriales)}`],['Productos terminados',soles(I.totalProductos),`libro: ${soles(I.libroProductos)}`]])}<p class="nota">${esc(I.nota)}</p>
      ${sec('Materiales',tabla([{t:'Material'},{t:'Cantidad',n:1},{t:'Precio',n:1},{t:'Valor',n:1}],I.materiales.map(m=>[esc(m.nombre),`${num(m.stock)} ${esc(m.unidad)}`,soles(m.precio),soles(m.valor)])))}
      ${sec('Productos terminados',tabla([{t:'Producto'},{t:'Cajas',n:1},{t:'Costo por caja',n:1},{t:'Valor',n:1}],I.productos.map(p=>[esc(p.nombre),num(p.cajas),soles(p.costo),soles(p.valor)])))}`;
  }else{
    const sel=K.kardex.find(k=>k.id===(ui.finKardex||K.kardex[0]?.id));
    c=`<div class="chips">${K.kardex.map(k=>`<button class="boton suave chico ${sel?.id===k.id?'act':''}" data-ui="finKardex:${esc(k.id)}">${esc(k.nombre)}</button>`).join('')}</div>
      ${sel?sec(`Kardex de ${sel.nombre} (stock ${num(sel.stock)})`,tabla([{t:'Fecha'},{t:'Documento'},{t:'Movimiento'},{t:'Cantidad',n:1},{t:'Precio',n:1},{t:'Saldo',n:1},{t:'Costo promedio',n:1},{t:'Valor',n:1}],sel.movimientos.map(m=>[fecha(m.fecha),esc(m.doc),esc(m.tipo),num(m.cantidad),soles(m.precio),num(m.saldo),soles(m.promedio),soles(m.valor)]),{vacio:'Este artículo no tuvo movimientos.'}),sel.omitidos?`Se muestran los últimos 12 movimientos; hay ${sel.omitidos} anteriores.`:''):''}`;
  }
  return `${S.html}${c}`;
}

// ---------- Contabilidad y activos ----------
function contabilidad(v,ui){
  const K=v.fin.completa.cont,G=v.fin.completa.gastos,S=sub(ui,'finCont','activos',[['activos','Máquinas y depreciación'],['gastos','Gastos por área'],['impuestos','Impuestos'],['diario','Libro diario'],['balance','Balance de comprobación'],['cierres','Cierre de meses']]);
  let c='';
  if(S.act==='activos'){
    c=`${cifras([['Valor de compra',soles(K.totalActivos.valor),`${K.activos.length} máquinas`],['Depreciación acumulada',soles(K.totalActivos.acumulada),'lo que ya se «gastó» de su vida útil'],['Valor en libros',soles(K.totalActivos.enLibros),'valor de compra menos depreciación'],['Depreciación por mes',soles(K.totalActivos.mensual),K.depreciacionMes!==null?`en lo que va del mes: ${soles(K.depreciacionMes)}`:'']])}
      <p class="nota">${esc(K.parametros)} Depreciación lineal; el valor de compra se estima en 85 % del costo de reposición. ${esc(K.vehiculos.nota)}</p>
      ${sec('Máquinas',tabla([{t:'Máquina'},{t:'Familia'},{t:'Edad',n:1},{t:'Valor de compra',n:1},{t:'Depreciación por mes',n:1},{t:'Depreciación acumulada',n:1},{t:'Valor en libros',n:1}],K.activos.map(a=>[`${esc(a.id)} ${esc(a.nombre)}`,esc(a.familia||'—'),`${a.edad} años`,soles(a.valor),soles(a.mensual),soles(a.acumulada),soles(a.enLibros)])))}
      ${K.capex.length?sec('Inversiones (reemplazos)',tabla([{t:'Activo'},{t:'Estado'},{t:'Monto',n:1}],K.capex.map(x=>[esc(x.activo),esc(x.estado||'—'),x.monto===null?'ND':soles(x.monto)])),'Una inversión (CAPEX) aumenta el activo; un gasto de mantenimiento (OPEX) va al resultado.'):''}`;
  }else if(S.act==='gastos'){
    c=G?`${sec(`Gastos de ${G.mes} por área`,tabla([{t:'Área'},{t:'Planilla',n:1},{t:'Servicios',n:1},{t:'Terceros',n:1},{t:'Compras',n:1},{t:'Viajes',n:1},{t:'Depreciación',n:1},{t:'Total',n:1}],G.centros.map(x=>[esc(x.nombre),soles(x.planilla),soles(x.servicios),soles(x.terceros),soles(x.compras),soles(x.viajes),soles(x.depreciacion),`<strong>${soles(x.total)}</strong>`])),G.planilla.nota)}`:'<p class="nota aviso">Los gastos por área se registran con la actividad automática.</p>';
  }else if(S.act==='impuestos'){
    c=`${sec('IGV y renta por mes',tabla([{t:'Mes'},{t:'Ventas (sin IGV)',n:1},{t:'IGV de ventas',n:1},{t:'IGV de compras',n:1},{t:'IGV a pagar',n:1},{t:'Renta (pago a cuenta)',n:1},{t:'Pagado'}],K.igv.map(m=>[esc(m.mes),soles(m.ventasBase),soles(m.igvVentas),soles(m.igvCompras),soles(m.igvNeto),m.renta===null?'ND':soles(m.renta),m.pagado===null?'—':m.pagado?estado('CUMPLIDO','Pagado'):estado('PENDIENTE','Por pagar')])),'El IGV de ventas menos el IGV de compras se paga el día 14 del mes siguiente; la renta es un pago a cuenta de 1.5 % de las ventas.')}
      ${sec('Registro de ventas',tabla([{t:'Fecha'},{t:'Documento'},{t:'Cliente'},{t:'Base',n:1},{t:'IGV',n:1},{t:'Total',n:1}],K.regVentas.map(r=>[fecha(r.fecha),esc(r.doc),esc(r.cliente),soles(r.base),soles(r.igv),soles(r.total)])))}
      ${sec('Registro de compras',tabla([{t:'Fecha'},{t:'Documento'},{t:'Proveedor'},{t:'Base',n:1},{t:'IGV',n:1},{t:'Total',n:1}],K.regCompras.map(r=>[fecha(r.fecha),esc(r.doc),esc(r.proveedor),soles(r.base),soles(r.igv),soles(r.total)])))}`;
  }else if(S.act==='diario'){
    c=sec('Libro diario (últimos asientos)',K.diario.map(a=>`<details class="asiento"><summary>${fecha(a.fecha)} · ${esc(a.fuente)} · ${esc(a.glosa)} <strong>${soles(a.total)}</strong></summary>${tabla([{t:'Cuenta'},{t:'Debe',n:1},{t:'Haber',n:1}],a.lineas.map(l=>[`${l.cuenta} ${esc(l.nombre)}`,l.debe?soles(l.debe):'',l.haber?soles(l.haber):'']))}</details>`).join(''),'Cada hecho del negocio genera su asiento solo; el libro nunca se edita a mano.');
  }else if(S.act==='balance'){
    c=`${sec('Balance de comprobación',tabla([{t:'Cuenta'},{t:'Tipo'},{t:'Debe',n:1},{t:'Haber',n:1},{t:'Saldo',n:1}],K.comprobacion.map(m=>[`${m.cuenta} ${esc(m.nombre)}`,esc(m.tipo.toLowerCase()),soles(m.debe),soles(m.haber),soles(m.saldo)])))}
      <p class="nota ${K.cuadra.libro&&K.cuadra.balance&&K.cuadra.caja?'bien':'mal'}">${K.cuadra.libro&&K.cuadra.balance&&K.cuadra.caja?'El libro, el balance y la caja cuadran.':'Hay una descuadre: revisar antes de cerrar el mes.'}</p>
      <details class="asiento"><summary>Plan de cuentas (${K.planCuentas.length})</summary>${tabla([{t:'Cuenta'},{t:'Nombre'},{t:'Tipo'}],K.planCuentas.map(p=>[p.cuenta,esc(p.nombre),esc(p.tipo.toLowerCase())]))}</details>`;
  }else{
    c=sec('Cierre de meses',tabla([{t:'Mes'},{t:'Cerrado el'},{t:'Estado'},{t:'Resultado',n:1},{t:'Caja al cierre',n:1},{t:'Cuadra'}],K.cierres.map(x=>[esc(x.periodo),fecha(x.fecha),estado('CUMPLIDO',x.estado==='CERRADO'?'Cerrado':x.estado),soles(x.resultado),soles(x.caja),x.cuadra?estado('CUMPLIDO','Sí'):estado('BLOQUEADA','No')]),{vacio:'Todavía no se cerró ningún mes: el primero se cierra el día 1 del mes siguiente.'}),'Al cerrar un mes se verifica que todo cuadre; las correcciones posteriores se hacen con asientos del mes abierto, nunca reescribiendo el mes cerrado.');
  }
  return `${S.html}${c}`;
}

// =====================================================================
// PARA DECIDIR (GERENCIA)
// =====================================================================
const IND_FMT=i=>i.nd?`ND`:i.unidad==='S/'||i.unidad==='S/ de ventas'?soles(i.valor):i.unidad==='%'||i.unidad==='% del período'?`${num(i.valor)} %`:`${num(i.valor)} ${i.unidad}`;
function panel(v,ui){
  const G=v.fin.completa.ger,E=G.ejecutivo,sel=G.indicadores.find(i=>i.id===ui.finInd);
  return `${cifras([['Ventas del mes',soles(E.ventasMes),`utilidad del mes: ${soles(E.resultadoMes)}`],['Margen bruto',nd(E.margenBruto,x=>`${num(x)} %`),'lo que queda de cada venta tras su costo'],['Liquidez corriente',nd(E.liquidez,x=>`${num(x)} veces`),'cuánto cubre el activo de corto plazo a las deudas de corto plazo'],['Capital de trabajo',soles(E.capital),'lo que sobra después de pagar lo de corto plazo'],['Caja',soles(E.caja),''],['Nos deben',soles(E.porCobrar),E.vencido>0?`${soles(E.vencido)} vencido`:'nada vencido',E.vencido>0?'aviso':''],['Debemos',soles(E.porPagar),'']])}
    ${sec('Evolución diaria',lineas([{nombre:'Resultado del día',puntos:G.resultados.ultimosDias.map(d=>({x:d.fecha,y:d.resultado}))},{nombre:'Ventas del día',puntos:G.resultados.ultimosDias.map(d=>({x:d.fecha,y:d.ventas}))}],{titulo:'Ventas y resultado por día (S/)',formato:x=>num(Math.round(x))}))}
    ${sec('Indicadores',`<div class="indicadores">${G.indicadores.map(i=>`<button class="indicador ${ui.finInd===i.id?'act':''}" data-ui="finInd:${esc(i.id)}"><span>${esc(i.nombre)}</span><strong>${esc(IND_FMT(i))}</strong></button>`).join('')}</div>
      ${sel?`<div class="detalle-fin"><h3>${esc(sel.nombre)}: ${esc(IND_FMT(sel))}</h3><p><strong>Cómo se calcula:</strong> ${esc(sel.formula)}.</p>${sel.nd?`<p class="nota aviso">No se calcula todavía: ${esc(sel.nd)}.</p>`:''}<p>${ir(sel.fuente==='cobros'?'cobros':sel.fuente==='pagos'?'pagos':sel.fuente==='costos'?'costos':sel.fuente==='tesoreria'?'tesoreria':sel.fuente==='contabilidad'?'contabilidad':sel.fuente==='rentabilidad'?'rentab':'estados','Ver los registros que lo sustentan')}</p></div>`:'<p class="nota">Pulsa un indicador para ver cómo se calcula y dónde están los registros que lo sustentan.</p>'}`,'Solo se muestran indicadores que se pueden calcular con datos reales; el resto dice ND y por qué.')}`;
}
function estados(v,ui){
  const G=v.fin.completa.ger,S=sub(ui,'finEst','resultados',[['resultados','Estado de resultados'],['balance','Balance general'],['flujo','Flujo de efectivo'],['patrimonio','Cambios en el patrimonio'],['coherencia','Notas y coherencia']]);
  let c='';
  if(S.act==='resultados'){
    const R=G.resultados,fila=(n,x)=>[esc(n),soles(x.ventas),soles(x.costo),soles(x.utilidadBruta),soles(x.gastos),`<strong>${soles(x.resultado)}</strong>`];
    c=`${sec('Resultado por período',tabla([{t:'Período'},{t:'Ventas',n:1},{t:'Costo de ventas',n:1},{t:'Utilidad bruta',n:1},{t:'Gastos',n:1},{t:'Resultado',n:1}],[fila('Hoy',R.hoy),fila('Últimos 7 días',R.semana),fila('Mes en curso',R.mes),fila('Trimestre en curso',R.trimestre),fila('Año en curso',R.anio),fila(`Desde el inicio (${fecha(R.desde)})`,R.acumulado)]),R.notas.filter(Boolean).join(' '))}
      ${R.meses.length>1?sec('Por mes',tabla([{t:'Mes'},{t:'Ventas',n:1},{t:'Costo de ventas',n:1},{t:'Utilidad bruta',n:1},{t:'Gastos',n:1},{t:'Resultado',n:1}],R.meses.map(m=>fila(m.mes,m)))):''}
      ${sec('Cómo se llega al resultado del mes',cascada([{t:'Ventas',v:R.mes.ventas},{t:'Costo de ventas',v:-R.mes.costo},{t:'Cargas imputadas a costos',v:R.mes.cargas},{t:'Gastos (planilla, servicios, depreciación, impuesto)',v:-R.mes.gastos},{t:'Resultado',v:R.mes.resultado,total:true}]))}`;
  }else if(S.act==='balance'){
    const sel=G.balances.find(b=>b.fecha===(ui.finCorte||G.balances[0].fecha))||G.balances[0];
    c=`<div class="chips">${G.balances.map(b=>`<button class="boton suave chico ${b.fecha===sel.fecha?'act':''}" data-ui="finCorte:${esc(b.fecha)}">Al ${fecha(b.fecha)}</button>`).join('')}</div>
      <div class="dos"><div><h3>Lo que tiene (activo)</h3>${tabla([{t:'Cuenta'},{t:'Importe',n:1}],[...sel.activos.map(a=>[`${a.cuenta} ${esc(a.nombre)}`,soles(a.v)]),['<strong>Total activo</strong>',`<strong>${soles(sel.totalActivo)}</strong>`]])}</div>
      <div><h3>Lo que debe y lo que es de la empresa</h3>${tabla([{t:'Cuenta'},{t:'Importe',n:1}],[...sel.pasivos.map(a=>[`${a.cuenta} ${esc(a.nombre)}`,soles(a.v)]),['<strong>Total deudas (pasivo)</strong>',`<strong>${soles(sel.totalPasivo)}</strong>`],['Capital',soles(sel.capital)],['Resultado acumulado',soles(sel.resultado)],['<strong>Patrimonio</strong>',`<strong>${soles(sel.patrimonio)}</strong>`]])}</div></div>
      <p class="nota ${sel.cuadra?'bien':'mal'}">${sel.cuadra?'Activo = deudas + patrimonio.':'El balance no cuadra en esta fecha.'}</p>`;
  }else if(S.act==='flujo'){
    const F=G.flujo;
    c=`${cifras([['Caja al inicio',soles(F.inicial),''],['Cobros',soles(F.cobros),'dinero que entró'],['Pagos',soles(F.pagos),'dinero que salió'],['Caja ahora',soles(F.final),F.cuadra?'cuadra con el libro':'no cuadra',F.cuadra?'bien':'mal']])}
      ${cascada([{t:'Caja inicial',v:F.inicial},{t:'Actividades de operación (cobros − pagos)',v:F.operacion},{t:'Actividades de inversión',v:F.inversion},{t:'Actividades de financiamiento',v:F.financiacion},{t:'Caja actual',v:F.final,total:true}])}
      ${lineas([{nombre:'Caja',puntos:F.cajaSerie.map(d=>({x:d.fecha,y:d.caja}))}],{titulo:'Caja al cierre de cada día (S/)',formato:x=>num(Math.round(x))})}<p class="nota">${esc(F.nota)}</p>`;
  }else if(S.act==='patrimonio'){
    const P=G.patrimonio;
    c=cascada([{t:'Patrimonio inicial',v:P.inicial},{t:'Resultado del período',v:P.resultado},{t:'Aportes',v:P.aportes},{t:'Dividendos',v:-P.dividendos},{t:'Patrimonio final',v:P.final,total:true}]);
  }else{
    c=sec('Coherencia entre cifras',`<ul class="lista-simple">${G.coherencia.map(x=>`<li>${x.ok===null?'—':x.ok?'✔':'✘'} ${esc(x.texto)}</li>`).join('')}</ul>`)+sec('Notas',`<ul class="lista-simple"><li>Valorización de inventarios a costo estándar.</li><li>Depreciación lineal mensual; vida útil y valor de compra son parámetros académicos.</li><li>Ventas sin IGV; el IGV se registra aparte y se liquida cada mes.</li><li>Los anticipos de clientes son deuda con el cliente hasta que se aplican a la factura.</li><li>Un traslado entre cuentas propias no cambia el resultado ni la caja total.</li></ul>`);
  }
  return `${S.html}${c}`;
}
function rentab(v,ui){
  const G=v.fin.completa.ger,R=G.rentabilidad,S=sub(ui,'finRent','productos',[['productos','Por producto'],['clientes','Por cliente'],['pedidos','Por pedido'],['rutas','Por viaje'],['lotes','Por lote'],['areas','Por área'],['precios','Precios y costos en el tiempo']]);
  let c='';
  if(S.act==='productos')c=sec('Margen por producto',tabla([{t:'Producto'},{t:'Cajas',n:1},{t:'Ventas',n:1},{t:'Costo',n:1},{t:'Margen real'},{t:'Margen de lista'},{t:'Descuento medio'}],R.productos.map(p=>[esc(p.corto||p.nombre),num(p.cajas),soles(p.ventas),soles(p.costo),pct(p.margenReal),pct(p.margenLista),pct(p.descuentoMedio)])),'Margen bruto = ventas − costo. El margen de contribución (también resta la logística) está en «Por pedido».');
  else if(S.act==='clientes')c=sec('Resultado por cliente',tabla([{t:'Cliente'},{t:'Ventas',n:1},{t:'Costo',n:1},{t:'Margen bruto',n:1},{t:'Margen'}],(R.clientes||[]).map(x=>[esc(x.nombre),soles(x.ventas),soles(x.costo),soles(x.margen??(x.ventas-x.costo)),pct(x.ventas?(x.ventas-x.costo)/x.ventas*100:null)])));
  else if(S.act==='pedidos')c=sec('Margen de contribución por pedido',tabla([{t:'Pedido'},{t:'Cliente'},{t:'Ventas',n:1},{t:'Costo',n:1},{t:'Margen bruto',n:1},{t:'Logística',n:1},{t:'Contribución',n:1}],R.pedidos.map(p=>[esc(p.caso),esc(p.cliente),soles(p.ventas),soles(p.costo),soles(p.margenBruto),p.logistica===null?'ND':soles(p.logistica),p.contribucion===null?'ND':soles(p.contribucion)])),'Contribución = ventas − costo − logística del viaje que lo entregó. ND si el viaje aún no tiene costo real.');
  else if(S.act==='rutas')c=sec('Resultado por viaje',tabla([{t:'Viaje'},{t:'Fecha'},{t:'Paradas',n:1},{t:'Ingresos de lo entregado',n:1},{t:'Costo del viaje',n:1},{t:'Resultado',n:1}],R.rutas.map(r=>[esc(r.viaje),fecha(r.fecha),r.paradas,soles(r.ingresos),soles(r.costo),soles(r.resultado)])));
  else if(S.act==='lotes')c=sec('Margen estándar por lote',tabla([{t:'Lote'},{t:'Producto'},{t:'Cajas',n:1},{t:'Costo',n:1},{t:'Venta a precio de lista',n:1},{t:'Margen'}],R.lotes.map(l=>[esc(l.lote),esc(l.producto),num(l.cajas),soles(l.costo),soles(l.ventaEstandar),`${l.margen} %`])));
  else if(S.act==='areas')c=R.centros?sec('Gasto del mes por área',barra(R.centros.filter(x=>x.gasto>0).map((x,i)=>({t:x.nombre,v:x.gasto,c:['s1','s2','s3','s4','seg-a1','seg-a2','seg-a3','seg-a4','seg-a5','s1'][i%10]})),{unidad:'soles',titulo:'Gasto por área'})):nada('El gasto por área se registra con la actividad automática.');
  else{
    const P=G.precios;
    c=`${sec('Precio neto de venta y costo, por producto',P.productos.map(p=>lineas([{nombre:'Precio neto cobrado',puntos:p.puntos.map(q=>({x:q.fecha,y:q.neto}))},{nombre:'Costo estándar',puntos:p.puntos.map(q=>({x:q.fecha,y:p.costo}))}],{titulo:p.nombre,formato:x=>x.toFixed(2),alto:150})).join(''))}
      ${P.materiales.length?sec('Precio de compra de materiales',P.materiales.map(m=>lineas([{nombre:m.nombre,puntos:m.puntos.map(q=>({x:q.fecha,y:q.precio}))}],{titulo:m.nombre,formato:x=>x.toFixed(3),alto:130})).join('')):''}`;
  }
  return `${S.html}${c}`;
}
function presup(v,ui){
  const G=v.fin.completa.ger,P=G.presupuesto,Y=G.proyeccion,S=sub(ui,'finPres','control',[['control','Control del mes'],['proyeccion','Caja a 7, 30 y 90 días'],['capital','Capital de trabajo']]);
  const SEM={NORMAL:['CUMPLIDO','Normal'],FAVORABLE:['CUMPLIDO','Favorable'],ALERTA:['PENDIENTE','Alerta (5 a 10 % arriba)'],CRITICO:['BLOQUEADA','Crítico (más de 10 % arriba)']};
  let c='';
  if(S.act==='control'){
    c=P?`${sec('Presupuesto del mes por área',tabla([{t:'Área'},{t:'Original',n:1},{t:'Vigente',n:1},{t:'Gastado',n:1},{t:'Comprometido',n:1},{t:'Disponible',n:1},{t:'Uso'},{t:'Frente a lo esperado a hoy'},{t:'Proyección del mes',n:1},{t:'Lo que más pesa'}],P.map(p=>[esc(p.nombre),soles(p.original),soles(p.vigente)+(p.reasignado?`<br><small>${p.reasignado>0?'+':''}${soles(p.reasignado)} reasignado</small>`:''),soles(p.ejecutado),soles(p.comprometido),soles(p.disponible),pct(p.porcentaje),p.semaforo?`${estado(SEM[p.semaforo][0],SEM[p.semaforo][1])} <small>${p.desvio>0?'+':''}${p.desvio} %</small>`:'—',soles(p.proyeccion),`<small>${esc(p.causa)}</small>`])),'Se compara lo gastado con la parte del presupuesto que corresponde a los días transcurridos: hasta 5 % es normal, de 5 a 10 % alerta, más de 10 % crítico.')}
      ${sec('Reasignaciones automáticas',tabla([{t:'Cuándo'},{t:'De'},{t:'A'},{t:'Importe',n:1},{t:'Por qué'}],G.reasignaciones.map(r=>[fecha(r.fecha),esc(r.deNombre),esc(r.aNombre),soles(r.monto),esc(r.motivo)]),{vacio:'Todavía no hizo falta mover presupuesto entre áreas.'}),'Al cerrar el mes, un área que se pasó recibe presupuesto de una que usó menos del 70 %; queda registrado.')}`:'<p class="nota aviso">El presupuesto por área se activa con la actividad automática.</p>';
  }else if(S.act==='proyeccion'){
    c=`${sec('Cuánta caja habrá',tabla([{t:'Escenario'},{t:'En 7 días',n:1},{t:'En 30 días',n:1},{t:'En 90 días',n:1},{t:'Punto más bajo',n:1}],Y.escenarios.map(e=>[esc(e.nombre),nd(e.d7,soles),nd(e.d30,soles),nd(e.d90,soles),`<strong>${soles(e.minimo)}</strong>`])),Y.metodo)}
      ${lineas(Y.escenarios.map(e=>({nombre:e.id[0].toUpperCase()+e.id.slice(1),puntos:e.semanas.map(s=>({x:s.desde,y:s.final}))})),{titulo:'Caja proyectada por semana (S/)',formato:x=>num(Math.round(x))})}
      <p class="nota ${Y.escenarios[0].minimo<Y.reservaMinima?'mal':'bien'}">${Y.escenarios[0].minimo<Y.reservaMinima?`En el escenario conservador la caja baja de la reserva mínima (${soles(Y.reservaMinima)}).`:`Aun en el escenario conservador la caja se mantiene por encima de la reserva mínima (${soles(Y.reservaMinima)}).`}</p>
      <p class="nota aviso">Proyección a 12 meses: ND. ${esc(Y.meses12.nd||'')}</p>`;
  }else{
    const I=G.inmovilizado;
    c=`${cifras([['En cobranza',soles(I.porCobrar),'dinero que ya vendimos y no cobramos'],['En almacén',soles(I.inventarios),'dinero convertido en materiales y producto'],['Financiado por proveedores',soles(I.porPagar),'lo que debemos pagar'],['Dinero inmovilizado',soles(I.neto),'cobranza + almacén − proveedores']])}<p>${esc(I.lectura)}</p>
      ${I.vencido>0?`<p class="nota aviso">Cobrar los ${soles(I.vencido)} vencidos libera caja sin vender más.</p>`:''}`;
  }
  return `${S.html}${c}`;
}
function inversion(v,ui){
  const G=v.fin.completa.ger,S=sub(ui,'finInv','hipotesis',[['hipotesis','¿Y si…?'],['reparar','Reparar o reemplazar'],['oportunidades','Oportunidades']]);
  let c='';
  if(S.act==='hipotesis'){
    c=`${cifras([['Ventas de 30 días',soles(G.base.ventas30),'base real'],['Costo de ventas',soles(G.base.costo30),''],['Gastos',soles(G.base.gastos30),''],['Utilidad',soles(G.base.utilidad30),'',G.base.utilidad30>=0?'bien':'mal']])}
      ${sec('Qué pasaría con la utilidad de un mes',G.hipotesis.length?tabla([{t:'Si…'},{t:'Cambio en la utilidad',n:1},{t:'Utilidad resultante',n:1},{t:'Margen resultante'},{t:'Nota'}],G.hipotesis.map(h=>[esc(h.nombre),soles(h.deltaUtilidad),soles(h.utilidadNueva),pct(h.margenNuevo),`<small>${esc(h.nota)}</small>`])):nada('Todavía no hay ventas para evaluar escenarios.'),'Son cálculos sobre los últimos 30 días reales: no cambian ningún dato.')}`;
  }else if(S.act==='reparar'){
    c=`<p class="nota aviso">${esc(G.reparar.nota)}</p>
      ${G.reparar.lista.length?sec('Decisiones de mantenimiento registradas',tabla([{t:'Activo'},{t:'Estado'},{t:'Reparar',n:1},{t:'Reemplazar',n:1},{t:'Decisión'}],G.reparar.lista.map(r=>[esc(r.activo||'—'),esc(r.estado||'—'),nd(r.reparar,soles),nd(r.reemplazar,soles),esc(r.decision||r.motivo||'—')]))):''}
      ${sec('Máquinas más antiguas: costo anual equivalente de reponerlas',tabla([{t:'Máquina'},{t:'Edad',n:1},{t:'Valor en libros',n:1},{t:'Costo de reposición',n:1},{t:'Costo anual equivalente',n:1}],G.reparar.cae.map(a=>[`${esc(a.id)} ${esc(a.nombre)}`,`${a.edad} años`,soles(a.enLibros),soles(a.reposicion),soles(a.cae)])))}`;
  }else{
    c=sec('Oportunidades detectadas con datos reales',G.oportunidades.length?`<ul class="lista-simple">${G.oportunidades.map(o=>`<li>${esc(o)}</li>`).join('')}</ul>`:nada('Por ahora no hay oportunidades claras.'));
  }
  return `${S.html}${c}`;
}
function decisiones(v){
  const G=v.fin.completa.ger;
  return `${sec('Decisiones que Finanzas tomó sola',tabla([{t:'Cuándo'},{t:'Tipo'},{t:'Qué decidió'},{t:'Resultado'}],G.decisiones.map(d=>[`${fecha(d.fecha)} ${esc(hora(d.hora))}`,esc(d.tipo),esc(d.detalle),esc(d.resultado)]),{vacio:'Todavía no hubo decisiones automáticas.'}),'Traslados entre cuentas, reasignaciones de presupuesto, cobranza escalonada y restricciones de crédito. Cada una queda registrada con su resultado.')}
    ${sec('Simular un problema',simular([['Crisis de liquidez','liquidez'],['Obligaciones simultáneas','obligaciones'],['Incremento de costos de materiales','incremento_costos'],['Restricción de crédito a un cliente','restriccion']]))}`;
}

export function panelFinanzas(v,ui,B){
  const act=(ui.tab||{}).agA6||'resumen';
  const esGer=GERENCIALES.some(([k])=>k===act),enDetalle=DETALLE.some(([k])=>k===act);
  const btn=sel=>([k,t])=>`<button role="tab" data-tab="agA6:${k}" aria-selected="${k===sel}">${esc(t)}</button>`;
  const modo=`<div class="modo-fin" role="group" aria-label="Tipo de finanzas"><button type="button" ${esGer?'data-tab="agA6:resumen"':''} aria-pressed="${!esGer}"><strong>Finanzas operativas</strong><small>El día a día: pedidos, cobros, pagos y gastos</small></button>
    <button type="button" ${esGer?'':'data-tab="agA6:panel"'} aria-pressed="${esGer}"><strong>Finanzas gerenciales</strong><small>Para decidir: resultados, rentabilidad, presupuesto e inversión</small></button></div>`;
  const nav=esGer
    ?`<nav class="pestanas" role="tablist" aria-label="Finanzas gerenciales">${GERENCIALES.map(btn(act)).join('')}</nav>`
    :`<nav class="pestanas" role="tablist" aria-label="Finanzas operativas">${PRINCIPALES.map(btn(act)).join('')}<button role="tab" ${enDetalle?'':'data-tab="agA6:tesoreria"'} aria-selected="${enDetalle}">Más detalle</button></nav>${enDetalle?`<nav class="sub-pestanas" role="tablist" aria-label="Más detalle">${DETALLE.map(([k,t])=>`<button type="button" role="tab" class="${k===act?'act':''}" data-tab="agA6:${k}">${esc(t)}</button>`).join('')}</nav>`:''}`;
  const cuerpo={resumen:()=>resumen(v,B),pedidos:()=>pedidos(v,ui),cobros:()=>cobros(v,ui),pagos:()=>pagos(v,ui,B),fijos:()=>fijos(v),imprevistos:()=>imprevistos(v),presupuesto:()=>presupuesto(v),
    tesoreria:()=>tesoreria(v,ui,B),costos:()=>costos(v,ui),contabilidad:()=>contabilidad(v,ui),docs:()=>`${tabDocumentos(v,ui,'A6')}${tabHistorial(v,ui,'A6')}`,
    panel:()=>panel(v,ui),estados:()=>estados(v,ui),rentab:()=>rentab(v,ui),presup:()=>presup(v,ui),inversion:()=>inversion(v,ui),decisiones:()=>decisiones(v)}[act]||(()=>resumen(v,B));
  return modo+nav+cuerpo();
}
