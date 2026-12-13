// Lo que cada rol puede ver. El cliente solo recibe sus propios datos: sin márgenes, costos, stock ni otros clientes.
import {perfilCliente} from './politica.js';
import {AGENTES,CONTROLES,ROLES,suma,producto,esControl,controlDe,fd,soles as fmtSoles,activoDe} from './base.js';
import {ESCENARIOS,rutasDe,PLANTA} from './maestro.js';
import {etapas,tareas,proximoHito,proximoEventoSim} from './orquestador.js';
import {resumenRecorrido} from './recorrido_pedido.js';
import {seguimientoPedidos} from './seguimiento.js';
import {atp,capacidad,mrp} from './planeamiento.js';
import {indicadores,cumplimiento} from './gerencial.js';
import {indicadoresActivo,materialesPara,estadoActivo,otAbiertas,resultadosLote,fechaResultados,lineasDeActivo} from './planta.js';
import {exposicion} from './finanzas.js';
import {vistaWMS} from './wms.js';
import {vistaA4} from './vista_a4.js';
import {vistaA3} from './vista_a3.js';
import {vistaPlanta3D} from './vista_planta3d.js';
import {vistaA5} from './vista_a5.js';
import {vistaA2} from './vista_aps.js';
import {documentos as documentosDe} from './documentos.js';
import {estadoCorrida,menuSimular} from './simulador.js';
import {estadosFinancieros,proyeccionCaja,presupuesto} from './contabilidad.js';
import {vistaTorre} from './torre.js';
import {vistaFinanzas} from './finanzas_vista.js';
import {cargaDe,vehiculoPara,posicionViaje,sensores,usoVehiculo} from './logistica.js';
import {ventanaDe} from './contingencias.js';
import {TARIFAS} from './terceros.js';
import {vistaPiso} from './tareas.js';
import {conBaseDeDatos} from './persistencia.js';
import {ahoraSim,relojVista,fechaDeAbs,hhmm} from './reloj.js';
import {idCliente,chatDe,casoAbierto,vistaMemoria,historialDe,clienteActivo} from './conversaciones.js';

export const CLIENTE_DEMO='CLI-LA-001';
const catalogo=s=>s.productos.map(({id,corto,nombre,presentacion,precio,imagen})=>({id,corto,nombre,presentacion,precio,imagen}));
const ESTADOS_ENTREGA={PENDIENTE:'En preparación',PREPARADA:'Lista para salir',GUIA:'Lista para salir',EN_RUTA:'En camino',ENTREGADA:'Entregada',ENTREGA_PARCIAL:'Entregada con diferencia',RECHAZADA:'Rechazada',ANULADA:'Anulada'};

// Seguimiento que sí puede ver el cliente: estado, hora estimada y avance. Nada de stock, lotes ni costos.
function seguimiento(s,c,e,ahora){
  const base={estado:ESTADOS_ENTREGA[e.estado]||e.estado,fecha:e.fecha};
  if(e.estado==='EN_RUTA'&&e.viaje){
    const p=posicionViaje(e,ahora),tr=e.viaje.tramos.at(-1);
    // Solo lo necesario para animar el avance: tiempos del último tramo, sin rutas ni posiciones.
    return {...base,eta:p.eta,progreso:p.progreso,restanteMin:p.restanteMin,salida:e.despacho?.hora||null,hayIncidente:e.viaje.incidentes.length>0,
      anim:{escala:e.viaje.escala,salidaMin:e.viaje.salidaMin,demoraMin:e.viaje.demoraMin||0,tramos:[{desde:tr.desde,minutos:tr.minutos,hechoMin:tr.hechoMin,puntos:null}]}};
  }
  if(e.pod)return {...base,hora:e.pod.hora,recibio:e.pod.receptor,documentos:documentos(e).filter(d=>d.id).map(d=>({tipo:d.tipo,id:d.id,detalle:d.detalle}))};
  if(e.guia)return {...base,eta:e.guia.ruta.llegada,salida:e.guia.ruta.salida};
  return base;
}
// Comprobantes de una entrega, tal como se van generando.
export function documentos(e){
  return [
    {tipo:'Guía de remisión',id:e.guia?.id||null,detalle:e.guia?`${e.guia.conductor}, ${e.guia.placa}`:'Se emite antes de salir'},
    {tipo:'Acta de recepción firmada',id:e.pod?.firma||null,detalle:e.pod?`Firmó ${e.pod.receptor} a las ${e.pod.hora}`:'Se firma al llegar'},
    {tipo:'Factura',id:e.factura||null,detalle:e.factura?'Emitida con la prueba de entrega':'Se emite al recibirse la entrega'}
  ];
}

// Nombres de las tareas de piso tal como las entiende el cliente (sin lotes, ubicaciones ni equipos).
const PASO_CLIENTE={PICKING:'Separando tu pedido',PACKING:'Embalaje y etiquetado',VERIFICACION:'Verificación de cantidades y fechas',MUELLE:'Muelle listo',CARGA:'Carga al camión'};
const dia=(s,x)=>fd(s,x).replace(/ \(D[+-]?\d+\)$/,'');
const INCIDENTE_CLIENTE={TRAFICO:'tráfico intenso',BLOQUEO:'una vía bloqueada',ACCIDENTE:'un accidente del vehículo',AVERIA:'una avería del vehículo'};

// Línea de tiempo del pedido: lo que ya pasó, con día y hora cuando se conocen. Solo datos que el cliente puede ver.
function hitosCliente(s,c,ahora){
  const H=[],q=c.cotizacion,cl=s.clientes.find(k=>k.id===c.cliente);
  const add=(fecha,hora,titulo,detalle,{tono='bien',entrega=null,doc=null}={})=>H.push({fecha,hora:hora||null,titulo,detalle:detalle||'',tono,entrega,doc});
  if(q)add(c.creado,null,`Cotización ${q.id}`,`${suma(q.lineas,l=>l.cajas)} cajas, total ${fmtSoles(q.total)} con IGV`,{doc:q.id});
  if(c.aceptacion)add(c.aceptacion.fecha,null,`Elegiste la alternativa ${c.aceptacion.opcion}`,'Reservamos lo que pediste mientras confirmas.');
  if(c.pedido)add(c.pedido.fecha||c.aceptacion?.fecha||c.creado,null,`Pedido ${c.pedido.id} confirmado`,'Separamos tu mercadería y reservamos camión y conductor.',{doc:c.pedido.id});
  for(const e of c.entregas||[]){
    const n=e.n,tag={entrega:n};
    if(e.preparacion)add(e.preparacion.fecha,null,`Entrega ${n}: mercadería separada`,'Lista para prepararse el día de la entrega.',tag);
    for(const t of e.piso?.tareas||[])if(t.hecha)add(e.fecha,t.real?.fin,`Entrega ${n}: ${PASO_CLIENTE[t.tipo]||t.nombre}`,t.real?`${t.real.ini} a ${t.real.fin}`:'',tag);
    if(e.guia)add(e.guia.fecha,null,`Entrega ${n}: guía de remisión ${e.guia.id}`,`${e.guia.nombreVehiculo} ${e.guia.placa}, conductor ${e.guia.conductor}`,{...tag,doc:e.guia.id});
    if(e.despacho)add(e.despacho.fecha,e.despacho.hora,`Entrega ${n}: salió el camión`,e.despacho.tarde?'Salió con retraso.':'Salió a la hora prevista.',{...tag,tono:e.despacho.tarde?'aviso':'bien'});
    for(const i of e.viaje?.incidentes||[])add(e.despacho?.fecha||e.fecha,i.hora,`Entrega ${n}: incidente en ruta`,`Hubo ${INCIDENTE_CLIENTE[i.tipo]||'una incidencia'}. Tomamos otra ruta; llegada estimada ${i.etaNueva||'por confirmar'}.`,{...tag,tono:'aviso'});
    for(const i of (c.incidentes||[]).filter(x=>x.entrega===n)){
      add(i.creado,null,`Entrega ${n}: ${INCIDENTE_CLIENTE[i.tipo]?`hubo ${INCIDENTE_CLIENTE[i.tipo]}`:'hubo un inconveniente'}`,i.estado==='POR_CLIENTE'?'Te propusimos una salida; espera tu respuesta.':'Lo resolvimos contigo.',{...tag,tono:'aviso'});
      if(i.estado==='ACEPTADA'){const o=i.opciones.find(x=>x.id===i.aceptada);if(o)add(i.fechaRespuesta||i.creado,null,`Entrega ${n}: aceptaste ${o.tipo==='ESPERAR'?`esperar hasta las ${o.eta}`:o.tipo==='ANULAR'?'cancelar la entrega':`recibirla el ${dia(s,o.fecha)}${o.ventana?' a primera hora':''}`}`,'',{...tag,tono:'bien'});}
    }
    if(e.pod)add(e.pod.fecha,e.pod.hora,`Entrega ${n}: recibida`,`Firmó ${e.pod.receptor}.`,{...tag,doc:e.pod.firma});
    if(e.factura){const f=s.cxc.find(x=>x.id===e.factura);if(f)add(f.emitida,null,`Entrega ${n}: factura ${f.id}`,`${fmtSoles(f.total)}${f.anticipo?'':`, vence el ${dia(s,f.vence)}`}`,{...tag,doc:f.id});}
  }
  for(const f of s.cxc.filter(x=>x.caso===c.id&&x.anticipo))add(f.emitida,null,`Comprobante de anticipo ${f.id}`,fmtSoles(f.total),{doc:f.id});
  return H.sort((a,b)=>String(a.fecha).localeCompare(String(b.fecha))||String(a.hora||'').localeCompare(String(b.hora||'')));
}

// Documentos que el cliente puede abrir antes de descargarlos: sin lotes ni datos internos.
const DOCS_CLIENTE=['Cotización','Pedido','Guía de remisión','Acta de recepción','Factura','Comprobante de anticipo'];
export function documentosCliente(s,ids){
  const base=documentosDe(s).filter(d=>DOCS_CLIENTE.includes(d.tipo)&&ids.has(d.caso));
  const ok=new Set(base.map(d=>d.id));
  return base.map(d=>{
    const i=d.tabla?d.tabla.cols.indexOf('Lote'):-1;
    const tabla=d.tabla&&i>=0?{cols:d.tabla.cols.filter((_,k)=>k!==i),filas:d.tabla.filas.map(f=>f.filter((_,k)=>k!==i))}:d.tabla;
    return {id:d.id,tipo:d.tipo,fecha:d.fecha,estado:d.estado,caso:d.caso,titulo:d.titulo,marca:d.marca,filas:d.filas,tabla,rel:(d.rel||[]).filter(x=>ok.has(x)),deSimulacion:!!d.deSimulacion};
  });
}

const INCIDENTE_AVISO={TRAFICO:'tráfico en la ruta',BLOQUEO:'vía bloqueada',ACCIDENTE:'accidente del vehículo',AVERIA:'avería del vehículo'};
export function casoCliente(s,c,ahora=Date.now()){
  const q=c.cotizacion;
  const facturas=s.cxc.filter(f=>f.caso===c.id);
  const cl=s.clientes.find(k=>k.id===c.cliente);
  // Lo que el cliente debe hacer ahora: cada cosa tiene un botón que responde por él.
  const pendientes=[];
  for(const x of c.cambios||[])if(x.estado==='POR_CLIENTE')pendientes.push({tipo:'FECHA',titulo:`Nueva fecha para la entrega ${x.entrega}`,detalle:`Tenemos un inconveniente y proponemos pasarla del ${dia(s,x.fechaActual)} al ${dia(s,x.fechaNueva)}. Tu respuesta define si se aplica.`,entrega:x.entrega,botones:[['Acepto la nueva fecha','Acepto la nueva fecha',true],['No acepto','No acepto',false]]});
  for(const i of c.incidentes||[])if(i.estado==='POR_CLIENTE'){
    const o=i.opciones[i.indice];
    pendientes.push({tipo:'INCIDENTE',incidente:i.id,entrega:i.entrega,titulo:`Entrega ${i.entrega}: ${INCIDENTE_AVISO[i.tipo]||'inconveniente'}`,detalle:`${i.causa}. ${o.tipo==='ESPERAR'?o.detalle:''}`.trim(),
      propuesta:{id:o.id,tipo:o.tipo,titulo:o.titulo,detalle:o.detalle||'',eta:o.eta||null},rechazadas:i.rechazadas.length});
  }
  return {
    id:c.id,estado:c.estado,fechaSolicitada:c.fechaSolicitada,pago:c.pago,lineas:c.lineas,
    ventanaHabitual:cl.ventana,
    destino:{direccion:c.destino?.direccion||cl.direccion,punto:c.destino?.punto||cl.punto||null,mapa:c.destino?.mapa||cl.mapa||null,referencia:c.destino?.referencia||'',confirmada:!!c.destino?.confirmada,cambiada:!!c.destino?.cambiada,ventana:cl.ventana,editable:c.estado==='ABIERTO'&&(!c.pedido||(c.entregas||[]).some(e=>!['EN_RUTA','ENTREGADA','ENTREGA_PARCIAL','RECHAZADA','ANULADA'].includes(e.estado)))},
    pendientes,hitos:hitosCliente(s,c,ahora),
    credito:c.credito?{abonoMinimo:c.credito.abonoMinimo||null,anticipo:c.credito.anticipo||null,autorizado:!!c.credito.excepcion}:null,
    pagoCliente:(()=>{
      const x=c.pago==='CREDITO'?exposicion(s,c.cliente,c.id):null,total=q?.total??c.pedido?.total??0;
      const exceso=x&&!c.pedido?Math.max(0,Math.round((total-x.disponible)*100)/100):0;
      return {forma:c.pago,plazoDias:c.pago==='CREDITO'?(cl.plazo||30):0,total,linea:x?.linea??null,disponible:x?.disponible??null,deuda:x?.deuda??null,
        abonoPrevio:c.credito?.abonoMinimo||(!c.pedido&&exceso&&x.deuda>=exceso?exceso:null),anticipo:c.credito?.anticipo||(!c.pedido&&exceso&&x.deuda<exceso?exceso:null),
        abonosPagados:c.credito?.abonoMinimo&&c.pedido?c.credito.abonoMinimo:null,
        vencimiento:s.cxc.filter(f=>f.caso===c.id&&!f.anticipo).map(f=>f.vence).sort()[0]||null,porPagar:Math.round(s.cxc.filter(f=>f.caso===c.id).reduce((a,f)=>a+f.saldo,0)*100)/100};
    })(),
    confirmado:c.pedido?null:{aceptacion:!!c.aceptacion,...(c.confirmado||{}),direccion:!!c.destino?.confirmada},
    cotizacion:q?{id:q.id,version:q.version,descuento:q.descuento,subtotal:q.subtotal,igv:q.igv,total:q.total,vigencia:q.vigencia,estado:q.estado,
      lineas:q.lineas.map(({producto,cajas,precio,neto,subtotal})=>({producto,cajas,precio,neto,subtotal}))}:null,
    opciones:(c.opciones||[]).filter(o=>o.aprobada).map(o=>({id:o.id,titulo:o.titulo,entregas:o.entregas.map(e=>({fecha:e.fecha,lineas:e.lineas.map(({producto,cajas})=>({producto,cajas}))}))})),
    aceptacion:c.aceptacion?.opcion||null,
    pedido:c.pedido?{id:c.pedido.id,total:c.pedido.total}:null,
    entregas:(c.entregas||[]).map(e=>({n:e.n,fecha:e.fecha,ventana:ventanaDe(s,c,e),estado:e.estado,lineas:e.lineas.map(({producto,cajas})=>({producto,cajas})),guia:e.guia?.id||null,
      recibidas:e.pod?suma(e.pod.lineas,l=>l.recibidas):null,detenida:!!e.bloqueada,seguimiento:seguimiento(s,c,e,ahora),
      preparacion:e.piso?vistaPiso(e,ahora).tareas.map(t=>({nombre:PASO_CLIENTE[t.tipo]||t.nombre,estado:t.estado,p:t.p,ini:t.ini,fin:t.fin})):null,
      transporte:e.guia?{vehiculo:e.guia.nombreVehiculo,placa:e.guia.placa,conductor:e.guia.conductor}:null,
      incidentes:(e.viaje?.incidentes||[]).map(i=>({hora:i.hora,motivo:INCIDENTE_CLIENTE[i.tipo]||'una incidencia',eta:i.etaNueva||null}))})),
    cambios:(c.cambios||[]).filter(x=>x.estado==='POR_CLIENTE').map(x=>({id:x.id,entrega:x.entrega,fechaActual:x.fechaActual,fechaNueva:x.fechaNueva,lineas:x.lineas.map(({producto,cajas})=>({producto,cajas}))})),
    facturas:facturas.map(f=>({id:f.id,total:f.total,saldo:f.saldo,vence:f.vence,estado:f.estado})),
    atenciones:(c.reclamos||[]).map(({id,estado,responsable,respuesta})=>({id,estado,responsable,respuesta:respuesta||null}))
  };
}

const lineaDeActivo=(s,a)=>a.linea;
function maquinas(s){
  return s.activos.map(a=>{
    const est=estadoActivo(s,a),ind=indicadoresActivo(a);
    const ordenes=s.ordenesTrabajo.filter(o=>o.activo===a.id).slice(-6).reverse();
    const impacto=lineasDeActivo(s,a).length?s.plan.filter(p=>lineasDeActivo(s,a).includes(p.linea)&&p.estado==='PROGRAMADO').map(p=>{const c=capacidad(s,p);return {orden:p.id,fecha:p.fecha,producto:p.producto,horasParada:c.horasParada,nominal:c.nominal,efectiva:c.efectiva,comprometido:c.comprometido,libre:c.libre};}):[];
    return {id:a.id,nombre:a.nombre,linea:a.linea,criticidad:a.criticidad,estado:est.estado,detalle:est.detalle,ot:est.ot,indicadores:ind,intervaloDias:a.intervaloDias,horasPrev:a.horasPrev,
      ultimoPreventivo:a.ultimoPreventivo,proximoPreventivo:a.proximoPreventivo,condicion:a.condicion,reforzada:!!a.reforzada,fallas:a.fallas,ordenes,abierta:otAbiertas(s,a.id).find(o=>o.tipo==='CORRECTIVA')||otAbiertas(s,a.id)[0]||null,impacto};
  });
}
// Calendario de la planta: cada día de las dos semanas que vienen, por línea, con su orden y sus paradas.
function calendario(s){
  const dias=[];for(let i=0;i<14;i++){const f=new Date(Date.parse(s.hoy+'T00:00:00Z')+i*86400000).toISOString().slice(0,10);dias.push(f);}
  const lineas=[...s.lineas.map(l=>({id:l.id,nombre:l.nombre})),{id:null,nombre:'Acopio'}];
  return {dias,filas:lineas.map(l=>({linea:l.id,nombre:l.nombre,celdas:dias.map(f=>({
    fecha:f,
    orden:l.id?(()=>{const p=s.plan.find(x=>x.linea===l.id&&x.fecha===f);if(!p)return null;const c=p.estado==='PROGRAMADO'?capacidad(s,p):null;return {id:p.id,producto:p.producto,estado:p.estado,efectiva:c?.efectiva??p.producido,comprometido:p.comprometido};})():null,
    ots:s.ordenesTrabajo.filter(o=>o.fecha===f&&lineaDeActivo(s,activoDe(s,o.activo))===l.id&&o.estado!=='RECHAZADA').map(o=>({id:o.id,tipo:o.tipo,estado:o.estado,horas:o.horas,activo:activoDe(s,o.activo).nombre}))
  }))}))};
}

function lotes(s){
  return s.lotes.map(l=>{
    const listo=fechaResultados(s,l);
    return {...l,historial:l.historial||[],ubicacion:l.ubicacion||null,
      resultadosEl:l.estado==='EN_INSPECCION'?listo:null,
      espera:l.estado==='EN_INSPECCION'?(s.hoy<listo?`Resultados del laboratorio el ${fd(s,listo)}`:'Resultados listos: espera la decisión de Calidad'):l.estado==='RETENIDO'?'Retenido: Calidad puede reevaluarlo':null,
      resultados:l.estado==='EN_INSPECCION'&&s.hoy>=listo||l.estado==='LIBERADO'?resultadosLote(l):null};
  });
}

// Lo que el WMS está haciendo: lotes que entran y su calidad, y el trabajo de piso de cada salida.
function procesoWMS(s,ahora){
  const orden={EN_INSPECCION:0,RETENIDO:1,RECHAZADO:2,LIBERADO:3};
  const huDe=id=>(s.wms?.palets||[]).filter(p=>p.lote===id).length;
  const entradas=[...s.lotes].sort((a,b)=>(orden[a.estado]??9)-(orden[b.estado]??9)||String(b.producido||'').localeCompare(String(a.producido||''))).slice(0,10)
    .map(l=>({id:l.id,producto:producto(s,l.producto).corto,cajas:l.cajas,almacen:s.almacenes.find(a=>a.id===l.almacen)?.nombre||l.almacen,estado:l.estado,producido:l.producido||null,origen:l.origen||null,
      resultados:l.estado==='EN_INSPECCION'?fechaResultados(s,l):null,ubicacion:l.ubicacion,hus:huDe(l.id)}));
  const salidas=[];
  for(const c of s.casos)for(const e of c.entregas||[]){
    if(!e.preparacion||!['PREPARADA','GUIA','EN_RUTA'].includes(e.estado))continue;
    const cl=s.clientes.find(k=>k.id===c.cliente);
    salidas.push({caso:c.id,n:e.n,cliente:cl.nombre,fecha:e.fecha,estado:e.estado,preparacion:e.preparacion.id,lineas:e.preparacion.lineas.map(l=>({producto:producto(s,l.producto).corto,lote:l.lote,cajas:l.cajas,ubicacion:l.ubicacion})),
      guia:e.guia?{id:e.guia.id,placa:e.guia.placa,conductor:e.guia.conductor,salida:e.guia.ruta.salida}:null,piso:vistaPiso(e,ahora)});
  }
  return {entradas,salidas};
}
// Cambia con el avance del trabajo de piso (cada 10 % de la tarea en curso), para que la pantalla lo repinte.
const pisoHuella=(s,ahora)=>s.casos.flatMap(c=>(c.entregas||[]).filter(e=>e.piso&&!e.piso.cerrado).map(e=>vistaPiso(e,ahora).tareas.map(t=>t.estado[0]+Math.floor(t.p/10)).join(''))).join(',');
function flota(s,ahora){
  const viajes=[];
  for(const c of s.casos)for(const e of c.entregas||[]){
    if(!e.guia||!['GUIA','EN_RUTA'].includes(e.estado))continue;
    viajes.push({caso:c.id,e,c});
  }
  return s.vehiculos.map(v=>{
    const x=viajes.find(({e})=>e.guia.vehiculo===v.id);
    if(!x)return {...v,estado:'LIBRE',entrega:null};
    const {c,e}=x,cl=s.clientes.find(k=>k.id===c.cliente),pos=e.estado==='EN_RUTA'&&e.viaje?posicionViaje(e,ahora):null;
    return {...v,estado:e.estado==='EN_RUTA'?'EN_RUTA':'ASIGNADO',entrega:{caso:c.id,n:e.n,cliente:cl.nombre,destino:c.destino?.direccion||cl.direccion,fecha:e.fecha,carga:e.guia?{cajas:e.guia.cajas,kg:e.guia.kg,m3:e.guia.m3,uso:e.guia.uso}:null,
      lineas:e.guia.lineas.map(l=>({producto:l.producto,lote:l.lote,cajas:l.cajas})),salida:e.guia.ruta.salida,llegada:pos?pos.eta:e.guia.ruta.llegada,ruta:e.guia.ruta.nombre,guia:e.guia.id,progreso:pos?.progreso??null}};
  });
}
function viajes(s,ahora){
  const lista=[];
  for(const c of s.casos)for(const e of c.entregas||[]){
    if(e.estado!=='EN_RUTA'||!e.viaje)continue;
    const cl=s.clientes.find(k=>k.id===c.cliente),m=rutasDe(cl.id),pos=posicionViaje(e,ahora);
    lista.push({caso:c.id,n:e.n,cliente:cl.nombre,clienteId:cl.id,rutaId:e.viaje.tramos.at(-1).ruta,direccion:c.destino?.direccion||cl.direccion,ventana:cl.ventana,vehiculo:{id:e.guia.vehiculo,nombre:e.guia.nombreVehiculo,placa:e.guia.placa,conductor:e.guia.conductor},guia:e.guia.id,
      carga:{cajas:e.guia.cajas,kg:e.guia.kg,m3:e.guia.m3,uso:e.guia.uso},lineas:e.guia.lineas.map(l=>({producto:l.producto,lote:l.lote,cajas:l.cajas})),frio:e.guia.frio,
      ruta:e.guia.ruta,viaje:e.viaje,rastreo:pos,sensores:sensores(e,pos),destino:m?.destino||null,opciones:(m?.opciones||[]).map(o=>({id:o.id,nombre:o.nombre,puntos:o.puntos,viajeMin:o.viajeMin,trafico:o.trafico})),
      enVentana:pos.eta>=cl.ventana.desde&&pos.eta<=cl.ventana.hasta});
  }
  return lista;
}
function envios(s){
  return s.casos.flatMap(c=>(c.entregas||[]).filter(e=>e.estado!=='ANULADA').map(e=>{
    const carga=cargaDe(s,e.lineas),v=vehiculoPara(s,carga,e.fecha);
    const cl=s.clientes.find(k=>k.id===c.cliente);
    return {caso:c.id,n:e.n,cliente:cl.nombre,fecha:e.fecha,estado:e.estado,carga,vehiculo:e.guia?.vehiculo||v?.id||null,placa:e.guia?.placa||null,guia:e.guia?.id||null,ruta:e.guia?.ruta?.nombre||null,
      salida:e.despacho?.hora||e.guia?.ruta?.salida||null,llegadaEstimada:e.guia?.ruta?.llegada||null,llegadaReal:e.pod?.hora||null,receptor:e.pod?.receptor||null,tarde:!!e.despacho?.tarde,
      recibidas:e.pod?suma(e.pod.lineas,l=>l.recibidas):null,temperatura:e.pod?.temperatura??null,documentos:documentos(e),bloqueada:e.bloqueada||null};
  }));
}

function orquestador(s,casos){
  const mensajes=s.eventos.filter(e=>e.para||e.agente==='A0').slice(-80).reverse()
    .map(({id,ts,fecha,caso,agente,para,nivel,titulo,detalle,regla})=>({id,ts,fecha,caso,de:agente,para,nivel,titulo,detalle,regla}));
  const esperas=[];
  for(const c of casos)if(c.estado==='ABIERTO'){const a=c.etapas.find(x=>x.espera);if(a)esperas.push({caso:c.id,etapa:a.nombre,agente:a.agente,...a.espera});}
  for(const l of s.lotes.filter(x=>x.estado==='EN_INSPECCION'&&s.hoy<fechaResultados(s,x)))esperas.push({caso:null,etapa:'Calidad',agente:'QM',quien:'Laboratorio',que:`entregar los resultados del lote ${l.id} el ${fd(s,fechaResultados(s,l))}`});
  for(const o of s.ordenesTrabajo.filter(x=>x.estado==='PROGRAMADA'&&x.tipo==='CORRECTIVA'))esperas.push({caso:null,etapa:'Mantenimiento',agente:'PM',quien:'Técnico de mantenimiento',que:`cerrar la orden ${o.id}`});
  for(const o of s.compras.filter(x=>['ENVIADA','PARCIAL'].includes(x.estado)))esperas.push({caso:null,etapa:'Abastecimiento',agente:'A3',quien:o.proveedorNombre,que:`entregar ${o.cantidad-o.aceptada} de ${s.materiales.find(m=>m.id===o.material).nombre} el ${fd(s,o.eta)}`});
  for(const x of Object.values(s.auto?.info||{}))esperas.push({caso:null,etapa:'En espera',agente:x.agente,quien:'Pendiente de resolver',que:`${x.titulo}: ${x.detalle}`});
  return {mensajes,esperas,reglas:AGENTES.find(a=>a.id==='A0').reglas,abiertos:s.casos.filter(c=>c.estado==='ABIERTO').length,cerrados:s.casos.filter(c=>c.estado==='CERRADO').length,
    total:s.eventos.length,traspasos:s.eventos.filter(e=>e.para).length};
}

// Lugar de entrega vigente del cliente (para abrir el mapa del chat centrado en él): el del pedido o negociación más reciente, o el de su ficha.
function ubicacionDe(s,cid){
  const cl=s.clientes.find(c=>c.id===cid);if(!cl)return null;
  const c=[...s.casos].reverse().find(x=>x.cliente===cid&&x.estado==='ABIERTO'&&x.destino?.punto);
  return c?{direccion:c.destino.direccion,punto:c.destino.punto,mapa:c.destino.mapa}:{direccion:cl.direccion,punto:cl.punto||null,mapa:cl.mapa||null};
}
export function vista(s,rol,{ahora=ahoraSim(s),cliente=null}={}){
  const cid=idCliente(s,cliente),chatCid=chatDe(s,cid),casoNeg=casoAbierto(s,cid);
  const comun={rol,roles:ROLES,hoy:s.hoy,d0:s.d0,reloj:{...relojVista(s),...(rol==='cliente'?{}:(()=>{const e=proximoEventoSim(s);return {proximo:e?{abs:e.abs,fecha:fechaDeAbs(s,e.abs),hora:hhmm(e.abs)}:null};})())},escenario:s.escenario,escenarios:ESCENARIOS,persistente:conBaseDeDatos(),ahora,
    ia:{deepseek:!!process.env.DEEPSEEK_API_KEY,groq:!!process.env.GROQ_API_KEY},productos:catalogo(s),chat:chatCid.slice(-200),totalMensajes:chatCid.length,reinicio:s.reinicio||null,
    conversacion:{cliente:cid,activo:clienteActivo(s),negociacion:vistaMemoria(s,casoNeg),historial:historialDe(s,cid),ubicacion:ubicacionDe(s,cid),clientes:s.clientes.filter(c=>c.estado==='HABILITADO'&&(rol!=='cliente'||c.id===cid)).map(c=>({id:c.id,nombre:c.nombre}))}};
  if(rol==='cliente'){
    const cl=s.clientes.find(c=>c.id===cid);
    const casos=s.casos.filter(c=>c.cliente===cid&&!c.simulado);
    const casosV=casos.map(c=>casoCliente(s,c,ahora));
    const huella=`${s.hoy}|${cid}|${chatCid.length}|${casoNeg?.memoria?.version||0}|${casosV.map(c=>`${c.id}:${c.estado}:${c.hitos.length}:${c.pendientes.length}:${c.destino.direccion}:${c.entregas.map(e=>e.estado+(e.seguimiento.eta||'')+(e.preparacion?e.preparacion.map(t=>t.estado[0]+Math.floor(t.p/10)).join(''):'')+e.incidentes.length).join()}`).join(';')}`;
    return {...comun,chat:comun.chat.map(({eventos,...m})=>m),docs:documentosCliente(s,new Set(casos.map(c=>c.id))),soloCliente:true,cliente:{id:cl.id,nombre:cl.nombre,direccion:cl.direccion,ventana:cl.ventana},casos:casosV,huella};
  }
  // Con la actividad automática el historial crece: los casos ya terminados y viejos viajan sin el detalle de opciones, cobertura y solicitud
  // (el estado completo sigue guardado); así la respuesta se mantiene lejos del tope de 4,5 MB de las funciones.
  const docsTodos=documentosDe(s);
  const corte=new Date(new Date(s.hoy+'T12:00:00Z').getTime()-3*86400000).toISOString().slice(0,10);
  const casos=s.casos.map(c=>{
    const base={...c,etapas:etapas(s,c),cumplimiento:cumplimiento(s,c)};
    return c.estado!=='ABIERTO'&&c.creado<corte?{...base,opciones:[],cobertura:null,solicitud:null,historialCotizaciones:[],resumido:true}:base;
  });
  // Solo los 30 casos terminados más recientes viajan en la vista; el resto sigue en el estado y se consulta con «traza».
  let viejos=0;const fuera=new Set();for(let i=casos.length-1;i>=0;i--)if(casos[i].resumido&&++viejos>30)fuera.add(i);
  const casosVisibles=casos.filter((_,i)=>!fuera.has(i));
  const lista=tareas(s);
  const pendientes=s.aprobaciones.filter(a=>a.estado==='PENDIENTE').map(a=>({...a,control:controlDe(a.tipo)?.id||null,esControl:esControl(a.tipo)}));
  const decididas=s.aprobaciones.filter(a=>a.estado!=='PENDIENTE').map(a=>({...a,control:controlDe(a.tipo)?.id||null,esControl:esControl(a.tipo)}));
  const viajesV=viajes(s,ahora);
  const a5=vistaA5(s,{ahora}),mq=maquinas(s),vA3=vistaA3(s);
  const agentes=AGENTES.map(a=>({...a,controles:pendientes.filter(p=>p.agente===a.id&&p.esControl).length,atenciones:pendientes.filter(p=>p.agente===a.id&&!p.esControl).length,tareas:lista.filter(t=>t.agente===a.id&&!t.bloqueo).length,
    eventos:s.eventos.filter(e=>e.agente===a.id).length,ultimo:s.eventos.filter(e=>e.agente===a.id).at(-1)||null}));
  return {
    ...comun,soloCliente:false,
    huella:`${cid}${chatCid.length}|${casoNeg?.memoria?.version||0}|${s.eventos.length}|${s.wms?.mov.length||0}|${pendientes.length}|${s.hoy}|${viajesV.map(v=>v.viaje.tramos.length).join()}|${pisoHuella(s,ahora)}|${a5.huella}|${Math.floor(a5.abs/3)}`,
    agentes,
    controles:CONTROLES.filter(c=>c.id!=='C2').map(c=>({...c,pendientes:pendientes.filter(p=>c.tipos.includes(p.tipo)).length,decididas:decididas.filter(p=>c.tipos.includes(p.tipo)).length})),
    clientes:s.clientes.map(({historial,...c})=>({...c,exposicion:exposicion(s,c.id),perfil:perfilCliente(s,c.id)})),
    politicas:s.politicas,sistemas:s.sistemas,cola:s.cola,casos:casosVisibles,casosTotal:casos.length,tareas:lista,aprobaciones:pendientes,
    decididas:decididas.slice(-40).reverse(),eventos:s.eventos.slice(-500),proximoHito:proximoHito(s),recorridoPedido:resumenRecorrido(s),seguimiento:seguimientoPedidos(s),
    orquestador:orquestador(s,casos),torre:vistaTorre(s,casos),fin:vistaFinanzas(s),
    disponibilidad:s.productos.map(p=>({producto:p.id,...atp(s,p.id,s.hoy)})),
    lotes:lotes(s),reservas:s.reservas.filter(r=>r.estado==='ACTIVA'),almacenes:s.almacenes,
    lineas:s.lineas,plan:s.plan.map(p=>({...p,capacidad:capacidad(s,p),materiales:materialesPara(s,p.producto,capacidad(s,p).producible)})),
    paradas:s.paradas,ordenesTrabajo:s.ordenesTrabajo,activos:s.activos.map(a=>({...a,indicadores:indicadoresActivo(a)})),maquinas:mq,p3d:vistaPlanta3D(s,{maquinas:mq,a3:vA3}),calendario:calendario(s),
    materiales:mrp(s),compras:s.compras,proveedores:s.proveedores,
    vehiculos:s.vehiculos,flota:flota(s,ahora),viajes:viajesV,envios:envios(s),mapa:{planta:PLANTA,clientes:s.clientes.map(c=>({id:c.id,nombre:c.nombre,punto:c.punto||rutasDe(c.id)?.destino||null})).filter(c=>c.punto),rutas:Object.fromEntries(s.clientes.map(c=>[c.id,(rutasDe(c.id)?.opciones||[]).map(o=>({id:o.id,nombre:o.nombre,puntos:o.puntos,principal:!!o.principal,viajeMin:o.viajeMin,km:o.km,trafico:o.trafico}))]))},
    cxc:s.cxc,contingencias:s.contingencias||[],tarifas:s.tarifas||TARIFAS,movimientos:s.movimientos,banco:s.banco,conciliaciones:s.conciliaciones.slice(-3),
    gerencial:indicadores(s),contable:contable(s),wms:{...vistaWMS(s),proceso:procesoWMS(s,ahora)},a2:vistaA2(s,{ahora}),a3:vA3,a4:vistaA4(s),a5,docs:docsTodos.slice(0,400),docsTotal:docsTodos.length,incidentes:incidentes(s),simulables:menuSimular(s),puntos:(s.puntos||[]).map(({id,nombre,hoy,eventos})=>({id,nombre,hoy,eventos})),
    nombres:Object.fromEntries(s.productos.map(p=>[p.id,producto(s,p.id).corto]))
  };
}

// Historial consolidado de incidentes: lo simulado (con su estado vivo) y lo que alertó o bloqueó en la operación.
function incidentes(s){
  const sim=(s.sim?.corridas||[]).filter(c=>c.incidente).map(c=>({id:c.id,fecha:c.fecha,agente:c.agente,titulo:c.titulo,detalle:c.detalle,origen:'SIMULADO',estado:estadoCorrida(s,c),semilla:c.semilla,severidad:c.severidad,magnitud:c.magnitud}));
  const real=s.eventos.filter(e=>!e.sim&&['alerta','bloquea'].includes(e.nivel)).map(e=>({id:e.id,fecha:e.fecha,agente:e.agente,titulo:e.titulo,detalle:e.detalle,origen:'OPERACION',estado:'REGISTRADO'}));
  return [...sim,...real].sort((a,b)=>String(b.fecha).localeCompare(String(a.fecha))||String(b.id).localeCompare(String(a.id))).slice(0,120);
}

// Estados derivados del libro. El libro completo solo viaja con los últimos asientos para no inflar la vista.
function contable(s){
  const e=estadosFinancieros(s);
  return {resultados:e.resultados,situacion:e.situacion,flujo:e.flujo,patrimonio:e.patrimonio,cuadra:e.cuadra,mayor:e.mayor,
    asientos:e.libro.slice(-30).reverse(),totalAsientos:e.libro.length,proyeccion:proyeccionCaja(s),presupuesto:presupuesto(s)};
}
