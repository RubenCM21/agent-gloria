// Avisos al cliente cuando una persona decide o avanza la operación. Sin motivos internos, márgenes ni stock.
import {soles,fechaCorta,suma} from './base.js';

export function avisarCliente(antes,despues,idCliente='CLI-LA-001'){
  const decir=(texto,sugerencias=[])=>despues.chat.push({rol:'agente',texto,fecha:despues.hoy,sugerencias,aviso:true});
  const dia=fechaCorta;
  for(const c of despues.casos.filter(x=>x.cliente===idCliente)){
    const p=antes.casos.find(x=>x.id===c.id);
    if(!p)continue;
    const q=c.cotizacion,qa=p.cotizacion;
    if(qa?.estado==='EN_APROBACION'&&q.estado!=='EN_APROBACION'){
      if(q.version===qa.version)decir(`Confirmamos tu descuento de ${q.descuento} %. Total: ${soles(q.total)}.`);
      else if(q.aprobacion?.decision==='CONTRAOFERTA')decir(`Te proponemos ${q.descuento} % de descuento para este pedido. Total: ${soles(q.total)}. Si te conviene, acepta las condiciones para continuar.`);
      else decir(`No pudimos confirmar el ${qa.descuento} %. Tu cotización queda con ${q.descuento} %: total ${soles(q.total)}.`);
    }
    if(!c.pedido&&c.opciones?.some(o=>o.aprobada&&o.requierePlaneamiento)&&!p.opciones?.some(o=>o.aprobada&&o.requierePlaneamiento)){
      decir('Ya validamos las fechas. Puedo atenderte así:\n'+c.opciones.filter(o=>o.aprobada).map(o=>`${o.id}) ${o.entregas.map(e=>`${suma(e.lineas,l=>l.cajas)} cajas el ${dia(e.fecha)}`).join(' y ')}`).join('\n'),c.opciones.filter(o=>o.aprobada).map(o=>`Opción ${o.id}`));
    }
    if(c.credito?.abonoMinimo&&!p.credito?.abonoMinimo)decir(`Para registrar tu pedido necesitamos un abono de al menos ${soles(c.credito.abonoMinimo)} sobre tu deuda pendiente. Cuando lo recibamos podrás confirmar.`,['Confirmo el pedido']);
    if(c.credito?.anticipo&&!p.credito?.anticipo)decir(`Para atender tu pedido necesitamos un anticipo de ${soles(c.credito.anticipo)}. Confirma el pedido y lo preparamos apenas recibamos ese pago.`,['Confirmo el pedido']);
    if(c.credito?.excepcion&&!p.credito?.excepcion)decir('Tu crédito fue autorizado. Ya puedes confirmar el pedido.',['Confirmo el pedido']);
    if(c.estado==='ANULADO'&&p.estado!=='ANULADO')decir(`El caso ${c.id} quedó anulado. Si quieres, preparamos una nueva cotización.`);
    if(c.pedido&&!p.pedido)decir(`Se registró tu pedido ${c.pedido.id}: ${c.entregas.map(e=>`${suma(e.lineas,l=>l.cajas)} cajas el ${dia(e.fecha)}`).join(' y ')}.`);
    for(const x of c.cambios||[]){
      const v=p.cambios?.find(y=>y.id===x.id);
      if(x.estado==='POR_CLIENTE'&&v?.estado!=='POR_CLIENTE')decir(`Tenemos un inconveniente con tu entrega ${x.entrega}. Proponemos moverla del ${dia(x.fechaActual)} al ${dia(x.fechaNueva)}. ¿Aceptas?`,['Acepto la nueva fecha','No acepto']);
      if(x.estado==='APLICADO'&&v?.estado==='POR_PLANEAMIENTO'&&x.origen==='CLIENTE')decir(`Tu cambio fue aprobado: la entrega ${x.entrega} queda para el ${dia(x.fechaNueva)}.`);
      if(x.estado==='RECHAZADO'&&v?.estado==='POR_PLANEAMIENTO'&&x.origen==='CLIENTE')decir(`No fue posible mover la entrega ${x.entrega}. Se mantiene el ${dia(x.fechaActual)}.`);
    }
    for(const e of c.entregas||[]){
      const v=p.entregas?.find(y=>y.n===e.n);
      if(e.estado==='EN_RUTA'&&v?.estado!=='EN_RUTA')decir(`Tu entrega ${e.n} va en camino (guía ${e.guia.id}). Llegada estimada ${e.guia.ruta.llegada}.`);
      if(e.viaje&&(e.viaje.incidentes?.length||0)>(v?.viaje?.incidentes?.length||0)){const i=e.viaje.incidentes.at(-1);decir(`Tu entrega ${e.n} sufrió un incidente en ruta y tomó otro camino. Nueva llegada estimada: ${i.etaNueva||'ver seguimiento'}.`);}
      if(e.pod&&!v?.pod){const r=suma(e.pod.lineas,l=>l.recibidas),t=suma(e.pod.lineas,l=>l.enviadas);decir(`Registramos la recepción de ${r} de ${t} cajas (entrega ${e.n}).${r<t?' El saldo queda pendiente y te informaremos cómo se resuelve.':''}`);}
    }
  }
  for(const f of despues.cxc.filter(x=>x.cliente===idCliente)){
    const v=antes.cxc.find(x=>x.id===f.id);
    if(!v)decir(`Emitimos ${f.anticipo?'el comprobante de anticipo':'la factura'} ${f.id} por ${soles(f.total)}${f.anticipo?'':`, con vencimiento el ${dia(f.vence)}`}.`);
    else if(f.cobrado>v.cobrado)decir(`Recibimos tu pago de ${soles(f.cobrado-v.cobrado)} a ${f.id}. Saldo: ${soles(f.saldo)}.`);
    else if(f.estado==='VENCIDA'&&v.estado!=='VENCIDA')decir(`Tu factura ${f.id} está vencida con un saldo de ${soles(f.saldo)}.`);
  }
}
