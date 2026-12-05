// A0 Orquestador: abre casos, calcula en qué paso va cada uno, qué tarea toca a quién y hace avanzar el reloj.
// No aprueba nada ni cambia compromisos.
import {sumarDias,siguienteHabil,esHabil,esDomingo,FERIADOS,esFecha,suma,soles,fd,producto,cliente,registrar,siguienteId,exigir,entero,textoLineas,ReglaError,ROLES} from './base.js';
import {cotizar,consultarDisponibilidad,descuentoMaximo} from './comercial.js';
import {refrescarCartera,anticipoPendiente,conciliarCasoCompleto,abonoPendiente} from './finanzas.js';
export {abonoPendiente};
import {motivosNoPreparable,reservasDeEntrega} from './logistica.js';
import {mrp} from './planeamiento.js';
import {cambioAbierto} from './cambios.js';
import {otPendiente,motivoOT} from './planta.js';

export function validarFechaEntrega(s,fecha){
  exigir(esFecha(fecha),'Indica la fecha de entrega (AAAA-MM-DD).');
  const sugerida=siguienteHabil(fecha>s.hoy?fecha:sumarDias(s.hoy,1));
  exigir(fecha>s.hoy,`La entrega más próxima es a partir del ${fd(s,siguienteHabil(sumarDias(s.hoy,1)))}: no hay entregas el mismo día ni en fechas pasadas.`,{regla:'Plazo mínimo de un día'});
  exigir(!esDomingo(fecha),`El ${fd(s,fecha)} es domingo. La fecha hábil siguiente es el ${fd(s,sugerida)}.`,{regla:'No se entrega domingos'});
  exigir(!FERIADOS[fecha],`El ${fd(s,fecha)} es feriado (${FERIADOS[fecha]}). La fecha hábil siguiente es el ${fd(s,sugerida)}.`,{regla:'No se entrega en feriados'});
  exigir(fecha<=sumarDias(s.hoy,60),'La fecha supera el horizonte de planificación de 60 días.');
  return fecha;
}

export function crearCaso(s,{cliente:idCliente='CLI-LA-001',lineas,fecha,pago='CREDITO',descuento=0,canal='Ejecutivo'}){
  const cl=cliente(s,idCliente);
  exigir(cl.estado==='HABILITADO','El cliente no está habilitado: Administración del CRM debe completar el alta.',{regla:'Cliente nuevo o ambiguo no se atiende sin alta'});
  exigir(Array.isArray(lineas)&&lineas.length,'Indica al menos un producto y su cantidad.');
  const juntas={};
  for(const l of lineas){producto(s,l.producto);juntas[l.producto]=(juntas[l.producto]||0)+entero(l.cajas,'Cantidad de cajas',{min:1,max:20000});}
  const limpias=Object.entries(juntas).map(([p,cajas])=>({producto:p,cajas}));
  validarFechaEntrega(s,fecha);
  exigir(['CREDITO','CONTADO','ANTICIPO'].includes(pago),'Forma de pago inválida.');
  const c={id:siguienteId(s,'CASO'),cliente:cl.id,canal,creado:s.hoy,lineas:limpias,lineasSolicitadas:structuredClone(limpias),fechaSolicitada:fecha,
    pago:pago==='CREDITO'&&!cl.linea?'CONTADO':pago,oportunidad:siguienteId(s,'OPP'),estado:'ABIERTO',entregas:[],promesas:[],cambios:[],reclamos:[]};
  s.casos.push(c);
  registrar(s,{caso:c.id,agente:'A0',nivel:'ejecuta',titulo:`${c.id} abierto: ${cl.nombre}`,detalle:`${textoLineas(s,limpias)} para el ${fd(s,fecha)}.`,regla:'Cada solicitud tiene un caso con ID estable hasta el cobro.',
    datos:[['Oportunidad',c.oportunidad,'CRM'],['Canal',canal],['Pago',c.pago,c.pago!==pago?'Sin línea de crédito':'Cliente']]});
  let aviso=null;
  try{cotizar(s,c,descuento);}
  catch(e){
    if(!(e instanceof ReglaError))throw e;
    const alterno=Math.min(s.politicas.descuentoAgente,descuentoMaximo(s,c.lineas));
    aviso=`${e.message} Coticé con ${alterno} %.`;
    registrar(s,{caso:c.id,agente:'A1',nivel:'rechaza',titulo:`Descuento de ${descuento} % no aplicable`,detalle:e.message,regla:e.regla||'Política comercial'});
    cotizar(s,c,alterno);
  }
  consultarDisponibilidad(s,c);
  return {caso:c,aviso};
}

export function revisarCierre(s){
  for(const c of s.casos.filter(x=>x.estado==='ABIERTO'&&x.pedido)){
    const vivas=c.entregas.filter(e=>e.estado!=='ANULADA');
    const entregadas=vivas.every(e=>['ENTREGADA','ENTREGA_PARCIAL','RECHAZADA'].includes(e.estado)&&(!e.faltante||e.saldoResuelto)&&(e.factura||!e.pod?.lineas.some(l=>l.recibidas>0)));
    if(vivas.length&&entregadas&&conciliarCasoCompleto(s,c)){
      c.estado='CERRADO';c.cerrado=s.hoy;
      registrar(s,{caso:c.id,agente:'A0',nivel:'ejecuta',titulo:`${c.id} cerrado`,detalle:'Entregado, facturado, cobrado y conciliado.',regla:'Un caso se cierra cuando no quedan saldos ni excepciones.'});
    }
  }
}

export function etapas(s,c){
  const pend=tipo=>s.aprobaciones.some(a=>a.estado==='PENDIENTE'&&a.caso===c.id&&a.tipo===tipo);
  const vivas=(c.entregas||[]).filter(e=>e.estado!=='ANULADA');
  const todas=f=>vivas.length>0&&vivas.every(f);
  const alguna=f=>vivas.some(f);
  const orden=['PENDIENTE','PREPARADA','GUIA','EN_RUTA','ENTREGADA'];
  const nivel=e=>['ENTREGA_PARCIAL','RECHAZADA'].includes(e.estado)?4:orden.indexOf(e.estado);
  const facturas=s.cxc.filter(f=>f.caso===c.id);
  const bloqueada=alguna(e=>e.bloqueada)||c.cambios.some(x=>['POR_PLANEAMIENTO','POR_CLIENTE'].includes(x.estado));
  const e=(id,nombre,agente,hecho,alerta,detalle)=>({id,nombre,agente,estado:alerta?'alerta':hecho?'listo':'pendiente',detalle});
  const lista=[
    e('solicitud','Solicitud','A1',true,false,`${textoLineas(s,c.lineasSolicitadas)} para el ${fd(s,c.fechaSolicitada)}`),
    e('cotizacion','Cotización','A1',['VIGENTE','ACEPTADA'].includes(c.cotizacion?.estado),pend('DESCUENTO'),c.cotizacion?`${c.cotizacion.id} v${c.cotizacion.version} · ${soles(c.cotizacion.total)} · ${c.cotizacion.descuento} %`:'Sin cotización'),
    e('promesa','Promesa','A2',!!c.aceptacion,pend('PROMESA')||(!!c.atencion&&!c.pedido),c.aceptacion?`Alternativa ${c.aceptacion.opcion} aceptada`:c.opciones?.length?`${c.opciones.length} alternativa(s)`:'Sin cobertura'),
    e('credito','Crédito','A9',!!c.pedido,pend('CREDITO'),c.pago==='CREDITO'?(c.credito?.excepcion?'Liberado por excepción':c.pedido?(c.credito?.anticipo?'Aprobado con anticipo del exceso':'Aprobado dentro de línea'):c.credito?.anticipo?'Con anticipo del exceso':'Se controla al pedir'):`Pago ${c.pago.toLowerCase()}`),
    e('pedido','Pedido','A0',!!c.pedido,false,c.pedido?c.pedido.id:'Aún no existe'),
    e('preparacion','Preparación','A7',todas(x=>nivel(x)>=1),bloqueada,vivas.length?`${vivas.filter(x=>nivel(x)>=1).length} de ${vivas.length} entregas`:'—'),
    e('despacho','Despacho','A8',todas(x=>nivel(x)>=3),alguna(x=>x.despacho?.tarde),vivas.length?`${vivas.filter(x=>nivel(x)>=3).length} de ${vivas.length} salieron`:'—'),
    e('entrega','Entrega','A8',todas(x=>nivel(x)===4),alguna(x=>x.faltante&&!x.saldoResuelto),vivas.length?`${vivas.filter(x=>nivel(x)===4).length} de ${vivas.length} recibidas`:'—'),
    e('factura','Factura','A9',todas(x=>x.factura),false,facturas.length?facturas.map(f=>f.id).join(', '):'Se emite al entregar'),
    e('cobro','Cobro','A9',facturas.length>0&&todas(x=>x.factura)&&facturas.every(f=>f.saldo<=0),facturas.some(f=>f.estado==='VENCIDA'),facturas.length?`Saldo ${soles(suma(facturas,f=>f.saldo))}`:'—'),
    e('conciliacion','Conciliación','A9',c.estado==='CERRADO',false,c.estado==='CERRADO'?'Conciliado':'Pendiente')
  ];
  const actual=lista.find(x=>x.estado==='pendiente');
  if(actual&&c.estado==='ABIERTO')actual.estado='actual';
  return lista;
}

// Tareas operativas que se desprenden del estado (las decisiones van aparte, en aprobaciones).

export function tareas(s){
  const t=[];
  const add=(x)=>t.push({prioridad:'media',bloqueo:null,campos:[],params:{},caso:null,...x,id:`${x.accion}:${x.caso||''}:${x.ref||''}`});
  for(const c of s.casos.filter(x=>x.estado==='ABIERTO')){
    if(!c.pedido){
      if(c.cotizacion&&c.cotizacion.vigencia<s.hoy)add({caso:c.id,ref:'vencida',agente:'A1',rol:'ejecutivo',titulo:'Cotización vencida: emitir nueva versión',detalle:`${c.cotizacion.id} venció el ${fd(s,c.cotizacion.vigencia)}.`,accion:'recotizar',params:{caso:c.id,descuento:c.cotizacion.descuento}});
      else if(c.opciones?.length&&!c.aceptacion){
        const listas=c.opciones.filter(o=>o.aprobada);
        add({caso:c.id,ref:'elegir',agente:'A1',rol:'cliente',titulo:'El cliente elige cómo recibir',detalle:listas.length?listas.map(o=>`${o.id}) ${o.titulo}`).join(' · '):'Esperando que Planeamiento valide las alternativas.',accion:'aceptar_alternativa',params:{caso:c.id},
          bloqueo:listas.length?null:'Planeamiento aún no valida las alternativas.',campos:[{id:'opcion',etiqueta:'Alternativa',tipo:'lista',opciones:listas.map(o=>({v:o.id,t:`${o.id}) ${o.titulo}`}))}]});
      }
      else if(c.aceptacion){
        const falta=abonoPendiente(s,c);
        add({caso:c.id,ref:'solicitud',agente:'A1',rol:'ejecutivo',titulo:'Enviar la solicitud de pedido al ERP',detalle:'El ERP aplica los 4 controles y responde.',accion:'enviar_solicitud',params:{caso:c.id},prioridad:'alta',
          bloqueo:s.aprobaciones.some(a=>a.estado==='PENDIENTE'&&a.caso===c.id&&a.tipo==='CREDITO')?'Créditos aún no decide el exceso.':falta?`Créditos pidió un abono de ${soles(falta)} que todavía no se registra.`:null});
      }
      continue;
    }
    const anticipo=anticipoPendiente(s,c);
    if(anticipo)add({caso:c.id,ref:anticipo.id,agente:'A9',rol:'tesoreria',titulo:`Registrar el anticipo ${anticipo.id}`,detalle:`Saldo ${soles(anticipo.saldo)}. Sin este cobro no se prepara.`,accion:'cobrar',params:{factura:anticipo.id},prioridad:'alta',
      campos:[{id:'monto',etiqueta:'Importe recibido (S/)',tipo:'numero',valor:anticipo.saldo},{id:'referencia',etiqueta:'Referencia bancaria (opcional)',tipo:'texto'}]});
    for(const e of c.entregas){
      const base={caso:c.id,ref:`E${e.n}`,params:{caso:c.id,entrega:e.n}};
      const cambio=cambioAbierto(c,e.n);
      if(cambio?.estado==='POR_CLIENTE')add({...base,ref:cambio.id,agente:'A1',rol:'cliente',titulo:`El cliente responde la nueva fecha de la entrega ${e.n}`,detalle:`Del ${fd(s,cambio.fechaActual)} al ${fd(s,cambio.fechaNueva)}. ${cambio.causa}.`,accion:'responder_cambio',params:{caso:c.id,cambio:cambio.id},prioridad:'alta',
        campos:[{id:'acepta',etiqueta:'Respuesta',tipo:'lista',opciones:[{v:'si',t:'Acepta la nueva fecha'},{v:'no',t:'No acepta'}]}]});
      if(cambio||e.estado==='ANULADA')continue;
      if(e.estado==='PENDIENTE'){
        if(reservasDeEntrega(s,c,e.n).some(r=>r.origenAlmacen))add({...base,agente:'A7',rol:'almacen',titulo:`Recibir traslado desde Arequipa (entrega ${e.n})`,detalle:'Parte de la entrega viene de otro almacén.',accion:'recibir_traslado',
          bloqueo:s.hoy<sumarDias(c.pedido.fecha,2)?`Llega el ${fd(s,sumarDias(c.pedido.fecha,2))}.`:null});
        else{
          const m=motivosNoPreparable(s,c,e);
          add({...base,agente:'A7',rol:'almacen',titulo:`Preparar la entrega ${e.n}`,detalle:`${textoLineas(s,e.lineas)} · comprometida el ${fd(s,e.fecha)}.`,accion:'preparar',bloqueo:m[0]||null,prioridad:e.fecha<=sumarDias(s.hoy,1)?'alta':'media',
            campos:[{id:'faltante',etiqueta:'Cajas que faltan en ubicación (solo si ocurre)',tipo:'numero',valor:''}]});
        }
      }
      if(e.estado==='PREPARADA')add({...base,agente:'A8',rol:'despacho',titulo:`Emitir guía de remisión (entrega ${e.n})`,detalle:'Se valida peso, volumen y ventana.',accion:'emitir_guia',prioridad:'alta'});
      if(e.estado==='GUIA')add({...base,agente:'A8',rol:'despacho',titulo:`Despachar la entrega ${e.n}`,detalle:`${e.guia.id} · ${e.guia.nombreVehiculo}`,accion:'despachar',bloqueo:s.hoy<e.fecha?`Sale el ${fd(s,e.fecha)}.`:null,prioridad:'alta'});
      if(e.estado==='EN_RUTA'){
        const frio=e.lineas.some(l=>producto(s,l.producto).frio);
        add({...base,agente:'A8',rol:'despacho',titulo:`Registrar prueba de entrega ${e.n}`,detalle:`Llegada estimada ${e.guia.ruta.llegada}.`,accion:'confirmar_entrega',prioridad:'alta',
          campos:[{id:'receptor',etiqueta:'Recibido por',tipo:'texto',valor:'Encargado de recepción'},...e.lineas.map(l=>({id:`rec:${l.producto}`,etiqueta:`Cajas aceptadas de ${producto(s,l.producto).corto}`,tipo:'numero',valor:l.cajas})),
            ...(frio?[{id:'temperatura',etiqueta:'Temperatura de llegada (°C)',tipo:'numero',valor:4}]:[]),{id:'motivo',etiqueta:'Motivo (si hay diferencia)',tipo:'texto'}]});
      }
      if(e.pod&&!e.factura&&e.pod.lineas.some(l=>l.recibidas>0))add({...base,agente:'A9',rol:'facturacion',titulo:`Facturar la entrega ${e.n}`,detalle:'Solo por lo recibido, con su prueba de entrega.',accion:'facturar',prioridad:'alta'});
    }
    for(const f of s.cxc.filter(f=>f.caso===c.id&&f.saldo>0&&!f.anticipo))add({caso:c.id,ref:f.id,agente:'A9',rol:'tesoreria',titulo:`Registrar cobro de ${f.id}`,detalle:`Saldo ${soles(f.saldo)} · vence ${fd(s,f.vence)}.`,accion:'cobrar',params:{factura:f.id},prioridad:f.vence<=s.hoy?'alta':'baja',
      campos:[{id:'monto',etiqueta:'Importe recibido (S/)',tipo:'numero',valor:f.saldo},{id:'referencia',etiqueta:'Referencia bancaria (opcional)',tipo:'texto'}]});
  }
  // Abono pedido por Créditos antes de confirmar.
  for(const c of s.casos.filter(x=>x.estado==='ABIERTO'&&!x.pedido&&x.credito?.abonoMinimo)){
    const abierta=s.cxc.find(f=>f.cliente===c.cliente&&f.saldo>0);
    if(abierta&&abonoPendiente(s,c))add({caso:c.id,ref:'abono',agente:'A9',rol:'tesoreria',titulo:`Registrar el abono del cliente sobre ${abierta.id}`,detalle:`Créditos pidió al menos ${soles(c.credito.abonoMinimo)}.`,accion:'cobrar',params:{factura:abierta.id},prioridad:'alta',
      campos:[{id:'monto',etiqueta:'Importe recibido (S/)',tipo:'numero',valor:Math.min(abierta.saldo,Math.ceil(c.credito.abonoMinimo/500)*500)},{id:'referencia',etiqueta:'Referencia bancaria (opcional)',tipo:'texto'}]});
  }
  // Planta. Una corrida de la que depende un pedido abierto vuelve urgente lo que la habilita.
  const abiertos=new Set(s.casos.filter(x=>x.estado==='ABIERTO').map(x=>x.id));
  const corridasDePedidos=s.plan.filter(p=>p.estado==='PROGRAMADO'&&s.reservas.some(r=>r.estado==='ACTIVA'&&r.plan===p.id&&abiertos.has(r.caso)));
  for(const ot of s.ordenesTrabajo.filter(o=>o.estado==='PROGRAMADA'))add({prioridad:corridasDePedidos.some(p=>otPendiente(s,p)?.id===ot.id)?'alta':'media',ref:ot.id,agente:'A4',rol:'mantenimiento',titulo:`Ejecutar y cerrar ${ot.id}`,detalle:`${s.activos.find(a=>a.id===ot.activo).nombre} · ${ot.horas} h el ${fd(s,ot.fecha)}.`,accion:'cerrar_ot',params:{ot:ot.id},bloqueo:s.hoy<ot.fecha?`Programada para el ${fd(s,ot.fecha)}.`:null});
  for(const p of s.plan.filter(x=>x.estado==='PROGRAMADO'&&x.fecha<=sumarDias(s.hoy,7))){
    const reservado=suma(s.reservas.filter(r=>r.estado==='ACTIVA'&&r.plan===p.id),r=>r.cajas);
    add({ref:p.id,agente:'A3',rol:'produccion',titulo:`Registrar producción ${p.id}`,detalle:`${producto(s,p.producto).corto} · ${fd(s,p.fecha)}${reservado?` · ${reservado} cajas esperadas por pedidos`:''}.`,accion:'registrar_produccion',params:{plan:p.id},
      bloqueo:s.hoy<p.fecha?`Programada para el ${fd(s,p.fecha)}.`:otPendiente(s,p)?motivoOT(otPendiente(s,p)):null,prioridad:reservado?'alta':'baja',campos:[{id:'cajas',etiqueta:'Cajas producidas (vacío = capacidad efectiva)',tipo:'numero',valor:''}]});
  }
  for(const l of s.lotes.filter(x=>x.estado==='EN_INSPECCION')){
    const p=producto(s,l.producto),listo=sumarDias(l.producido,p.liberacionDias);
    add({ref:l.id,agente:'A5',rol:'calidad',titulo:`Decidir el lote ${l.id}`,detalle:`${l.cajas} cajas de ${p.corto} · ${l.origen}.`,accion:'decidir_lote',params:{lote:l.id},bloqueo:s.hoy<listo?`Resultados el ${fd(s,listo)}.`:null,
      prioridad:s.reservas.some(r=>r.estado==='ACTIVA'&&r.lote===l.id&&r.caso!=='PEDIDOS-PREVIOS')?'alta':'baja',
      campos:[{id:'decision',etiqueta:'Decisión',tipo:'lista',opciones:[{v:'LIBERAR',t:'Liberar'},{v:'RECHAZAR',t:'Rechazar'},{v:'RETENER',t:'Retener'}]},{id:'motivo',etiqueta:'Sustento',tipo:'texto',valor:'Resultados conformes'}]});
  }
  // Compras
  for(const m of mrp(s).filter(x=>x.sugerido&&!s.compras.some(c=>c.material===x.id&&['PROPUESTA','ENVIADA','PARCIAL'].includes(c.estado))))
    add({prioridad:!s.compras.some(c=>c.material===m.id)&&corridasDePedidos.some(p=>producto(s,p.producto).bom.some(b=>b.material===m.id))?'alta':'baja',ref:m.id,agente:'A6',rol:'compras',titulo:`Reponer ${m.nombre}`,detalle:`Quedaría en ${m.proyectado} ${m.unidad}, bajo el punto de reorden (${m.reorden}).`,accion:'proponer_compra',params:{material:m.id},campos:[{id:'cantidad',etiqueta:`Cantidad (${m.unidad})`,tipo:'numero',valor:m.sugerido}]});
  for(const o of s.compras){
    // Las compras de materiales de un pedido abierto forman parte de su historia.
    const delPedido=s.casos.some(c=>c.estado==='ABIERTO'&&c.lineas.some(l=>producto(s,l.producto).bom.some(b=>b.material===o.material)));
    const pendiente=o.cantidad-o.aceptada,aviso=s.avisosProveedor?.[o.material];
    const llega=aviso&&!o.aceptada&&s.compras.find(x=>x.material===o.material)===o?Math.min(aviso,pendiente):pendiente;
    if(['ENVIADA','PARCIAL'].includes(o.estado))add({ref:o.id,agente:'A6',rol:'almacen',titulo:`Recibir ${o.id}`,detalle:`Pendiente ${pendiente} · llega el ${fd(s,o.eta)}${llega<pendiente?` · el proveedor avisa que envía ${llega}`:''}.`,accion:'recibir_compra',params:{compra:o.id},bloqueo:s.hoy<o.eta?`Llega el ${fd(s,o.eta)}.`:null,
      prioridad:delPedido&&!o.aceptada?'alta':'baja',campos:[{id:'recibido',etiqueta:'Recibido',tipo:'numero',valor:llega},{id:'aceptado',etiqueta:'Aceptado',tipo:'numero',valor:llega}]});
    if(o.aceptada>0&&(!o.factura||o.factura.estado==='BLOQUEADA'))add({ref:`F${o.id}`,agente:'A9',rol:'cxp',titulo:`${o.factura?'Registrar factura corregida':'Registrar factura del proveedor'} de ${o.id}`,detalle:o.factura?`${o.factura.id} está bloqueada. Aceptado: ${o.aceptada}.`:`Aceptado: ${o.aceptada} de ${o.cantidad}.`,accion:'factura_proveedor',params:{compra:o.id},prioridad:o.factura||delPedido?'alta':'baja',
      campos:[{id:'cantidad',etiqueta:'Cantidad facturada',tipo:'numero',valor:o.factura?o.aceptada:o.cantidad},{id:'precio',etiqueta:'Precio unitario sin IGV',tipo:'numero',valor:o.precio}]});
    if(o.factura?.estado==='APROBADA')add({ref:`P${o.id}`,agente:'A9',rol:'tesoreria',titulo:`Pagar ${o.factura.id}`,detalle:`${soles(o.factura.total)} a ${o.proveedorNombre}.`,accion:'pagar_proveedor',params:{compra:o.id},prioridad:delPedido?'alta':'media'});
  }
  if(s.movimientos.some(m=>!m.conciliado)||s.banco.some(b=>b.sinIdentificar&&!s.conciliaciones.length)){
    const porCerrar=s.casos.find(c=>c.estado==='ABIERTO'&&c.pedido&&c.entregas.filter(e=>e.estado!=='ANULADA').every(e=>e.factura)&&s.cxc.filter(f=>f.caso===c.id).every(f=>f.saldo<=0));
    add({caso:porCerrar?.id||null,ref:'banco',agente:'A9',rol:'tesoreria',titulo:'Conciliar el extracto bancario',detalle:`${s.movimientos.filter(m=>!m.conciliado).length} movimientos sin conciliar${porCerrar?`; es lo último para cerrar ${porCerrar.id}`:''}.`,accion:'conciliar',prioridad:porCerrar?'alta':'baja'});
  }
  return t;
}

// Próxima fecha en la que ocurre algo útil (para avanzar el reloj sin clics vacíos).
export function proximoHito(s){
  const fechas=[];
  for(const p of s.plan.filter(x=>x.estado==='PROGRAMADO'&&s.reservas.some(r=>r.estado==='ACTIVA'&&r.plan===x.id)))fechas.push(p.fecha);
  for(const l of s.lotes.filter(x=>x.estado==='EN_INSPECCION'&&s.reservas.some(r=>r.estado==='ACTIVA'&&r.lote===x.id&&r.caso!=='PEDIDOS-PREVIOS')))fechas.push(sumarDias(l.producido,producto(s,l.producto).liberacionDias));
  for(const c of s.casos.filter(x=>x.estado==='ABIERTO'&&x.pedido))for(const e of c.entregas.filter(e=>['PENDIENTE','PREPARADA','GUIA'].includes(e.estado)))fechas.push(e.fecha);
  for(const o of s.compras.filter(x=>['ENVIADA','PARCIAL'].includes(x.estado)))fechas.push(o.eta);
  for(const f of s.cxc.filter(x=>x.saldo>0&&x.caso))fechas.push(f.vence,sumarDias(f.vence,1));
  return fechas.filter(f=>f>s.hoy).sort()[0]||null;
}

export function avanzar(s,{dias,hasta}){
  let destino=hasta;
  if(!destino&&dias===undefined)destino=proximoHito(s);
  if(!destino)destino=sumarDias(s.hoy,dias===undefined?1:entero(dias,'Días',{min:1,max:60}));
  exigir(esFecha(destino)&&destino>s.hoy,'El reloj solo avanza hacia adelante.');
  exigir(destino<=sumarDias(s.hoy,90),'Avanza como máximo 90 días.');
  while(s.hoy<destino){
    s.hoy=sumarDias(s.hoy,1);
    for(const c of s.casos.filter(x=>x.estado==='ABIERTO'&&!x.pedido)){
      const vencidas=s.reservas.filter(r=>r.estado==='ACTIVA'&&r.caso===c.id&&r.tipo==='TEMPORAL'&&r.vence<s.hoy);
      if(vencidas.length){
        for(const r of vencidas){r.estado='LIBERADA';r.motivo='Venció la reserva temporal';}
        registrar(s,{caso:c.id,agente:'A2',nivel:'alerta',titulo:'Venció la reserva temporal',detalle:`Se liberaron ${suma(vencidas,r=>r.cajas)} cajas. Se revalida al enviar el pedido.`,regla:'Una reserva temporal no bloquea stock indefinidamente.'});
      }
      if(c.cotizacion&&c.cotizacion.vigencia<s.hoy&&c.cotizacion.estado!=='VENCIDA'){
        c.cotizacion.estado='VENCIDA';c.aceptacion=null;
        registrar(s,{caso:c.id,agente:'A1',nivel:'alerta',titulo:`${c.cotizacion.id} venció`,detalle:'No genera pedido; hay que emitir una nueva versión.',regla:'Cotización vencida no genera pedido.'});
      }
    }
    refrescarCartera(s);
    for(const a of s.aprobaciones.filter(x=>x.estado==='PENDIENTE'&&x.plazo===sumarDias(s.hoy,-1)))
      registrar(s,{caso:a.caso,agente:'A0',nivel:'alerta',titulo:`Escalamiento: «${a.titulo}» pasó su plazo`,detalle:`Responsable: ${ROLES[a.rol]}.`,regla:'Toda excepción tiene responsable y fecha límite; si vence, se escala.'});
    for(const c of s.casos.filter(x=>x.estado==='ABIERTO'&&x.pedido))for(const e of c.entregas){
      if(['PENDIENTE','PREPARADA','GUIA'].includes(e.estado)&&e.fecha===sumarDias(s.hoy,-1))
        registrar(s,{caso:c.id,agente:'A0',nivel:'alerta',titulo:`La entrega ${e.n} no salió en su fecha`,detalle:`Comprometida el ${fd(s,e.fecha)}. Cuenta como incumplimiento.`,regla:'OTIF con tolerancia de 0 días.'});
    }
  }
  registrar(s,{agente:'A0',nivel:'consulta',titulo:`Reloj de simulación: ${fd(s,s.hoy)}${esHabil(s.hoy)?'':' (no hábil)'}`,detalle:'Se revisaron reservas, cotizaciones, vencimientos y plazos.',regla:'Reloj simulado para la demostración.'});
}
export {textoLineas};
