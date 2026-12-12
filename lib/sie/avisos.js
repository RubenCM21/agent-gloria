// Avisos al cliente cuando una persona decide o avanza la operación. Sin motivos internos, márgenes ni stock.
import {soles,fechaCorta,suma} from './base.js';
import {escribirChat,clientesConChat} from './conversaciones.js';

export function avisarCliente(antes,despues,idCliente=null){
  // Sin cliente indicado, se avisa a cada cliente que tiene una conversación abierta, en SU conversación.
  if(!idCliente){for(const id of clientesConChat(despues))avisarCliente(antes,despues,id);return;}
  const decir=(texto,sugerencias=[])=>escribirChat(despues,idCliente).push({rol:'agente',texto,fecha:despues.hoy,sugerencias,aviso:true});
  const dia=fechaCorta;
  for(const c of despues.casos.filter(x=>x.cliente===idCliente)){
    const p=antes.casos.find(x=>x.id===c.id);
    if(!p)continue;
    const q=c.cotizacion,qa=p.cotizacion;
    const of=c.negDescuento,ofPrev=p.negDescuento;
    const ofertaNueva=of?.estado==='OFERTADO'&&!(ofPrev?.estado==='OFERTADO'&&ofPrev.ronda===of.ronda);
    if(ofertaNueva){
      const o=of.oferta;
      decir(o.porcentaje>0?`Te ofrecemos ${o.porcentaje} % de descuento. ${o.justificacion}\nTotal: ${soles(q.total)} con IGV. ¿Te conviene o quieres proponer otro porcentaje?`
        :`Por ahora no podemos darte descuento en este pedido. ${o.justificacion}\nEl total es ${soles(q.total)} con IGV. ¿Seguimos así o quieres proponer otro porcentaje?`,['Sí, me conviene','Pedir otro descuento']);
      if(!c.pedido)c.pregunta=['precio'];
    }else if(qa?.estado==='EN_APROBACION'&&q.estado!=='EN_APROBACION'&&!of){
      if(q.version===qa.version){decir(`Confirmamos tu descuento de ${q.descuento} %. Total: ${soles(q.total)}. ¿Estás de acuerdo con ese precio?`,['Sí, de acuerdo']);if(!c.pedido&&!c.confirmado?.precio)c.pregunta=['precio'];}
      else if(q.aprobacion?.decision==='CONTRAOFERTA'){decir(`Te proponemos ${q.descuento} % de descuento para este pedido. Total: ${soles(q.total)}. ¿Te conviene?`,['Sí, me conviene','Pedir otro descuento']);if(!c.pedido)c.pregunta=['precio'];}
      else decir(`No pudimos confirmar el ${qa.descuento} %. Tu cotización queda con ${q.descuento} %: total ${soles(q.total)}.`);
    }
    if(!c.pedido&&c.opciones?.some(o=>o.aprobada&&o.requierePlaneamiento)&&!p.opciones?.some(o=>o.aprobada&&o.requierePlaneamiento)){
      decir('Ya validamos las fechas. Puedo atenderte así:\n'+c.opciones.filter(o=>o.aprobada).map(o=>`${o.id}) ${o.entregas.map(e=>`${suma(e.lineas,l=>l.cajas)} cajas el ${dia(e.fecha)}`).join(' y ')}`).join('\n'),c.opciones.filter(o=>o.aprobada).map(o=>`Opción ${o.id}`));
    }
    if(c.estado==='ANULADO'&&p.estado!=='ANULADO')decir(`El caso ${c.id} quedó anulado. Si quieres, preparamos una nueva cotización.`);
    if(c.pedido&&!p.pedido)decir(`Se registró tu pedido ${c.pedido.id}: ${c.entregas.map(e=>`${suma(e.lineas,l=>l.cajas)} cajas el ${dia(e.fecha)}`).join(' y ')}.`);
    for(const i of c.incidentes||[]){
      const v=p.incidentes?.find(y=>y.id===i.id);
      if(i.estado==='POR_CLIENTE'&&(!v||v.estado!=='POR_CLIENTE')){const o=i.opciones[i.indice];decir(`Tu entrega ${i.entrega} tiene un inconveniente: ${i.causa.toLowerCase()}. ${o.titulo}. ${o.detalle||''} ¿Te sirve?`.replace(/\s+/g,' '),['Sí, me sirve','No, otra opción']);}
    }
    for(const x of c.cambios||[]){
      const v=p.cambios?.find(y=>y.id===x.id);
      if(x.estado==='POR_CLIENTE'&&v?.estado!=='POR_CLIENTE')decir(`Tenemos un inconveniente con tu entrega ${x.entrega}. Proponemos moverla del ${dia(x.fechaActual)} al ${dia(x.fechaNueva)}. ¿Aceptas?`,['Acepto la nueva fecha','No acepto']);
      if(x.estado==='APLICADO'&&v?.estado==='POR_PLANEAMIENTO'&&x.origen==='CLIENTE')decir(`Tu cambio fue aprobado: la entrega ${x.entrega} queda para el ${dia(x.fechaNueva)}.`);
      if(x.estado==='RECHAZADO'&&v?.estado==='POR_PLANEAMIENTO'&&x.origen==='CLIENTE')decir(`No fue posible mover la entrega ${x.entrega}. Se mantiene el ${dia(x.fechaActual)}.`);
    }
    for(const e of c.entregas||[]){
      const v=p.entregas?.find(y=>y.n===e.n);
      if(v&&v.fecha!==e.fecha&&!(c.cambios||[]).some(x=>x.entrega===e.n&&x.fechaNueva===e.fecha)&&!(c.incidentes||[]).some(i=>i.entrega===e.n&&i.estado!=='POR_CLIENTE'))decir(`Tu entrega ${e.n} se reprogramó al ${dia(e.fecha)} (antes ${dia(v.fecha)}): la carga quedó lista después de que salió su camión. Disculpa el inconveniente; mantenemos tu horario de recepción.`);
      if(e.estado==='EN_RUTA'&&v?.estado!=='EN_RUTA')decir(`Tu entrega ${e.n} va en camino (guía ${e.guia.id}). Llegada estimada ${e.guia.ruta.llegada}.`);
      if(e.viaje&&(e.viaje.incidentes?.length||0)>(v?.viaje?.incidentes?.length||0)&&!c.incidentes?.some(i=>i.entrega===e.n&&i.estado==='POR_CLIENTE')){const i=e.viaje.incidentes.at(-1);decir(`Tu entrega ${e.n} sufrió un incidente en ruta y tomó otro camino. Nueva llegada estimada: ${i.etaNueva||'ver seguimiento'}.`);}
      if(e.pod&&!v?.pod){const r=suma(e.pod.lineas,l=>l.recibidas),t=suma(e.pod.lineas,l=>l.enviadas);
        const salio=v?.estado!=='EN_RUTA'&&e.guia?`Tu entrega ${e.n} salió con la guía ${e.guia.id} y se entregó${e.pod.hora?` a las ${e.pod.hora}`:''}. `:'';
        decir(`${salio}Registramos la recepción de ${r} de ${t} cajas (entrega ${e.n}).${r<t?' El saldo queda pendiente y te informaremos cómo se resuelve.':''}`);}
    }
  }
  for(const f of despues.cxc.filter(x=>x.cliente===idCliente)){
    const v=antes.cxc.find(x=>x.id===f.id);
    if(!v){
      const credito=!f.anticipo&&f.vence>f.emitida,dias=credito?Math.round((Date.parse(f.vence)-Date.parse(f.emitida))/86400000):0;
      decir(f.anticipo?`Emitimos el comprobante de anticipo ${f.id} por ${soles(f.total)}.`
        :credito?`Emitimos la factura ${f.id} por ${soles(f.total)}. Tu plazo de crédito es de ${dias} días: tienes hasta el ${dia(f.vence)} para pagarla, en uno o varios abonos. Te enviaremos un recordatorio cada día durante la última semana.`
        :f.saldo<=0?`Emitimos la factura ${f.id} por ${soles(f.total)} y registramos tu pago al contado contra la entrega. ¡Gracias!`
        :`Emitimos la factura ${f.id} por ${soles(f.total)}, con vencimiento el ${dia(f.vence)}.`,credito?['Quiero abonar']:[]);
    }
    else if(f.cobrado>v.cobrado)decir(`Recibimos tu pago de ${soles(f.cobrado-v.cobrado)} a ${f.id}. Saldo: ${soles(f.saldo)}.`);
    else if(f.estado==='VENCIDA'&&v.estado!=='VENCIDA')decir(`Tu factura ${f.id} está vencida con un saldo de ${soles(f.saldo)}.`);
  }
}
