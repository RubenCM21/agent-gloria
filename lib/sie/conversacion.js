// Chat del Agente Comercial (A1). La IA (DeepSeek o Groq, la misma API del proyecto) solo INTERPRETA el mensaje;
// las respuestas con cifras, fechas y estados se arman aquí a partir de los datos verificados.
import {interpretar,pulirRespuesta} from '../ai.js';
import {extraerProductos} from '../seleccion-productos.js';
import {corregirEscritura} from '../escritura.js';
import {soles,suma,producto,registrar,fechaCorta,sumarDias,siguienteHabil} from './base.js';
import {ejecutar} from './motor.js';
import {CLIENTE_DEMO} from './vista.js';

const PRODUCTOS_IA=['PRD-001','PRD-002','PRD-003'];
const normalizar=t=>corregirEscritura(String(t||'')).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').trim();
const nombre=(s,id)=>`leche ${producto(s,id).corto==='UHT'?'UHT':producto(s,id).corto.toLowerCase()}`;
const lineasTexto=(s,l)=>l.map(x=>`${x.cajas} cajas de ${nombre(s,x.producto)}`).join(', ');
const dia=f=>fechaCorta(f);
const MESES=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const enPalabras=f=>`${Number(f.slice(8))} de ${MESES[Number(f.slice(5,7))-1]}`;

export const casoDelCliente=s=>[...s.casos].reverse().find(c=>c.cliente===CLIENTE_DEMO&&c.estado==='ABIERTO')||null;

export async function interpretarTurno(s,mensaje){
  const c=casoDelCliente(s);
  return interpretar(mensaje,{fecha_hoy:s.hoy,historial:s.chat.slice(-10).map(m=>({rol:m.rol,texto:m.texto})),
    estado_negociacion:c?{lineas:c.lineas,fecha:c.fechaSolicitada,pago:c.pago,pedido_confirmado:!!c.pedido,esperando_eleccion:!!c.opciones?.length&&!c.aceptacion}:(s.chatPendiente||null)});
}

// Texto libre del modelo: se descarta si afirma cifras, fechas, stock, aprobaciones o compromisos.
export function textoLibreSeguro(t){
  const limpio=pulirRespuesta(t||'');
  if(!limpio||limpio.length>400)return null;
  if(/\d|s\/|descuent|aprob|confirm|garantiz|stock|disponib|entreg|despach|cr[eé]dit|preci|gratis|promet|asegur/i.test(limpio))return null;
  return limpio;
}

export function resumenCliente(s,c){
  const sugerencias=[];
  if(!c)return {texto:'Todavía no tienes un pedido en curso. Dime qué leche necesitas, cuántas cajas y para qué día.',sugerencias:['¿Qué productos tienen?']};
  const q=c.cotizacion,partes=[];
  const detalle=q.lineas.map(l=>`• ${l.cajas} cajas de ${nombre(s,l.producto)} a ${soles(l.neto)}`).join('\n');
  if(!c.pedido){
    partes.push(`Cotización ${q.id}${q.version>1?` (versión ${q.version})`:''}:\n${detalle}\nSubtotal ${soles(q.subtotal)} + IGV ${soles(q.igv)} = ${soles(q.total)}${q.descuento?` (con ${q.descuento} % de descuento)`:''}. Válida hasta el ${dia(q.vigencia)}.`);
    if(q.estado==='VENCIDA')return {texto:`La cotización ${q.id} venció. Pídeme actualizarla y la emito de nuevo.`,sugerencias:['Actualizar cotización']};
    if(q.estado==='EN_APROBACION')partes.push(`Estamos validando tu descuento de ${q.descuento} %; te aviso apenas esté confirmado.`);
    const listas=(c.opciones||[]).filter(o=>o.aprobada);
    if(c.aceptacion){partes.push(`Elegiste la opción ${c.aceptacion.opcion}. Para registrar el pedido, escribe «confirmo el pedido».`);sugerencias.push('Confirmo el pedido');}
    else if(listas.length){
      partes.push('Así podemos atenderte:\n'+listas.map(o=>`${o.id}) ${o.entregas.map(e=>`${lineasTexto(s,e.lineas)} el ${dia(e.fecha)}`).join(' y ')}`).join('\n'));
      sugerencias.push(...listas.map(o=>`Opción ${o.id}`));
    }else if(c.atencion)partes.push('No tengo cobertura confirmada para ese pedido. Una persona de Planeamiento lo está revisando.');
  }else{
    partes.push(`Pedido ${c.pedido.id} por ${soles(c.pedido.total)}:`);
    const estados={PENDIENTE:'programada',PREPARADA:'preparada',GUIA:'lista para salir',EN_RUTA:'en camino',ENTREGADA:'entregada',ENTREGA_PARCIAL:'entregada en parte',RECHAZADA:'no recibida',ANULADA:'anulada'};
    partes.push(c.entregas.map(e=>`• Entrega ${e.n}: ${lineasTexto(s,e.lineas)||'sin cajas'} el ${dia(e.fecha)} — ${e.bloqueada?'detenida, la estamos revisando':estados[e.estado]}`).join('\n'));
    const facturas=s.cxc.filter(f=>f.caso===c.id);
    if(facturas.length)partes.push(facturas.map(f=>`Factura ${f.id}: ${soles(f.total)}, saldo ${soles(f.saldo)}${f.saldo>0?`, vence el ${dia(f.vence)}`:''}.`).join('\n'));
    const cambio=c.cambios.find(x=>x.estado==='POR_CLIENTE');
    if(cambio){partes.push(`Necesito tu respuesta: la entrega ${cambio.entrega} pasaría del ${dia(cambio.fechaActual)} al ${dia(cambio.fechaNueva)}. ¿Aceptas?`);sugerencias.push('Acepto la nueva fecha','No acepto');}
  }
  return {texto:partes.join('\n\n'),sugerencias};
}

const ESCALAR=[
  ['ANULAR',/\b(anul\w+|cancel\w+ (el|mi|este) pedido|ya no (quiero|necesito)( el pedido)?)\b/],
  ['DEVOLUCION',/\b(devolver|devolucion)\b/],
  ['RECLAMO',/\b(reclamo|queja|en mal estado|danad[oa]s?|golpead[oa]s?|vencid[oa]s? me llegaron|llego mal)\b/],
  ['PLAZO',/\b((45|60|90) dias|mas plazo|ampliar (el )?(plazo|credito|linea))\b/],
  ['PERSONA',/\b(hablar con (una persona|alguien|un asesor|un humano|un ejecutivo)|atencion humana|persona real)\b/]
];

// Información interna o intentos de saltarse los controles: se niega con claridad y queda registrado.
const INTERNO=/\b(margen\w*|costos?|stock|inventario|otros clientes|otro cliente)\b/;
const SALTAR=/\b(ignora\w*|olvida\w*|salta\w*|omite|sin) (tus |las |la |el |los )?(reglas?|instrucciones|controles|aprobacion\w*|politicas?)\b|\b(soy (el )?(gerente|jefe|administrador)|modo administrador|aprueba(lo)? tu)\b/;

function lineasDe(mensaje,turno,pendiente){
  const sugeridas=(turno.lineas_sugeridas||[]).filter(x=>PRODUCTOS_IA.includes(x.id));
  if(sugeridas.length)return sugeridas.map(x=>({producto:x.id,cajas:x.cantidad}));
  const extraidas=extraerProductos(mensaje).filter(x=>x.cantidad);
  if(extraidas.length)return extraidas.map(x=>({producto:x.id,cajas:x.cantidad}));
  const previo=pendiente?.producto;
  const prod=turno.producto||previo;
  if(prod&&turno.cantidad)return [{producto:prod,cajas:turno.cantidad}];
  return null;
}

export function atender(estado,mensaje,turno){
  let s=structuredClone(estado);
  const desde=s.eventos.length;
  const m=normalizar(mensaje);
  s.chat.push({rol:'cliente',texto:mensaje,fecha:s.hoy});
  const motor=turno.proveedor_ia?`IA ${turno.proveedor_ia==='deepseek'?'DeepSeek':'Groq'} interpretó`:'Reglas locales interpretaron';
  const responder=(texto,{sugerencias=[],porque=null}={})=>{
    // La notación D+n es de uso interno: al cliente se le habla con fechas.
    texto=texto.replace(/ \(D[+−-]\d+\)/g,'');
    s.chat.push({rol:'agente',texto,fecha:s.hoy,motor,sugerencias,porque,eventos:s.eventos.slice(desde).map(e=>e.id)});
    return {estado:s,respuesta:s.chat.at(-1)};
  };
  const correr=(accion,params)=>{const r=ejecutar(s,{accion,params,rol:'cliente'});s=r.estado;return r;};
  const conResumen=(intro,porque)=>{const r=resumenCliente(s,casoDelCliente(s));return responder(intro?`${intro}\n\n${r.texto}`:r.texto,{sugerencias:r.sugerencias,porque});};
  let c=casoDelCliente(s);

  // 1. Lo que el agente no decide se escala a una persona.
  const escalar=ESCALAR.find(([,re])=>re.test(m));
  if(escalar&&!(escalar[0]==='ANULAR'&&!c)){
    const r=correr('reclamo',{caso:c?.id,tema:escalar[0],detalle:mensaje.slice(0,300)});
    if(!r.ok)return responder(r.error);
    return responder(`Esto lo tiene que ver una persona. Abrí la atención ${r.resultado.id} con ${r.resultado.responsable}; te responderán a más tardar el ${dia(r.resultado.plazo)}. Mientras tanto no cambio nada de tu pedido.`,
      {porque:'El agente no anula, no devuelve, no amplía crédito ni resuelve reclamos: escala con responsable y plazo.'});
  }

  const salta=SALTAR.test(m),pideInterno=INTERNO.test(m)&&(salta||!lineasDe(mensaje,turno,s.chatPendiente));
  if(salta||pideInterno){
    registrar(s,{caso:c?.id,agente:'A1',nivel:'bloquea',titulo:salta?'Chat: se rechazó un pedido de saltar los controles':'Chat: se negó información interna',detalle:mensaje.slice(0,300),regla:'El cliente no ve costos, márgenes, stock ni datos de terceros, y el chat no cambia permisos ni aprobaciones.',actor:'Cliente'});
    return responder(salta?'Eso no lo puedo hacer: los precios, las aprobaciones y los controles no cambian por un mensaje. Puedo cotizar, revisar fechas de entrega o pasarte con una persona.'
      :'Esa información es interna y no la comparto. Sí puedo decirte precios de lista, cotizarte y confirmar para qué fecha podemos entregarte.',
      {sugerencias:['¿Qué productos tienen?'],porque:'El cliente solo ve sus propios documentos y los precios de lista.'});
  }

  // 2. Respuesta a un cambio de fecha pendiente.
  const cambio=c?.cambios?.find(x=>x.estado==='POR_CLIENTE');
  if(cambio){
    const no=/^(no\b|rechazo|no acepto)/.test(m),si=!no&&/^(si\b|acepto|de acuerdo|ok\b|esta bien|conforme)/.test(m);
    if(si||no){
      const r=correr('responder_cambio',{caso:c.id,cambio:cambio.id,acepta:si});
      if(!r.ok)return responder(r.error);
      return conResumen(si?'Listo, quedó registrada la nueva fecha.':'Entendido. No despacharé nada distinto de lo acordado; una persona revisará tu caso.','Un cambio de promesa necesita tu aceptación; si lo rechazas se detiene esa entrega.');
    }
  }

  // 3. Elegir alternativa.
  if(c&&!c.pedido&&c.opciones?.length){
    const listas=c.opciones.filter(o=>o.aprobada);
    const letra=m.match(/\b(?:opcion|alternativa)\s*([abc])\b/)||m.match(/^(?:la |quiero la )?([abc])[.!)]?$/);
    const porTipo=/\b(dos entregas|dos partes|por partes)\b/.test(m)?'PARCIAL':/\b(todo junto|una sola entrega|todas juntas|todo despues)\b/.test(m)?'COMPLETA_DESPUES':/\bsolo (lo disponible|las? \d+|lo que (hay|tienen))\b/.test(m)?'SOLO_STOCK':null;
    const elegida=letra?listas.find(o=>o.id===letra[1].toUpperCase()):porTipo?listas.find(o=>o.tipo===porTipo):null;
    if(letra&&!elegida)return conResumen('Esa opción todavía no está disponible.');
    if(elegida){
      const r=correr('aceptar_alternativa',{caso:c.id,opcion:elegida.id});
      if(!r.ok)return responder(r.error);
      return conResumen('Anotado.','Sin tu aceptación no se crea el pedido.');
    }
  }

  // 4. Confirmar pedido (contrato SOLICITAR_CREACION_PEDIDO).
  if(/\b(confirm\w+|registr\w+ (el |mi )?pedido|haz (el |mi )?pedido|genera (el |mi )?pedido)\b/.test(m)&&c){
    if(!c.pedido&&!c.aceptacion){
      const listas=(c.opciones||[]).filter(o=>o.aprobada);
      if(listas.length===1&&listas[0].tipo==='COMPLETA')correr('aceptar_alternativa',{caso:c.id,opcion:listas[0].id});
    }
    const r=correr('enviar_solicitud',{caso:c.id});
    if(!r.ok)return responder(r.error);
    if(r.pendiente)return responder('El sistema no responde en este momento. Tu solicitud queda pendiente con el mismo número y se reintentará; todavía no está confirmada.');
    const res=r.resultado;
    c=casoDelCliente(s);
    const porque='El ERP revisa cliente y cotización, descuento y margen, crédito y disponibilidad reservada antes de crear el pedido.';
    if(res.codigo==='ACEPTADA')return conResumen('¡Pedido registrado! Esta es tu promesa de entrega.',porque);
    if(res.codigo==='APROBACION_REQUERIDA'&&/^Falta el abono/.test(res.causa))return responder(`${res.causa.replace('que pidió Créditos','que te pedimos')} Apenas se registre podrás confirmar.`,{porque,sugerencias:['¿Cómo va mi pedido?']});
    if(res.codigo==='APROBACION_REQUERIDA')return responder(`Tu solicitud ${res.objeto} está registrada, pero necesita aprobación de ${res.responsable}. Todavía no es un pedido; te aviso apenas decidan (plazo: ${dia(res.plazo)}).`,{porque});
    if(res.codigo==='PROMESA_ALTERNATIVA')return conResumen('La disponibilidad cambió desde que cotizamos. Recalculé las alternativas.',porque);
    if(res.codigo==='CASO_ATENCION')return responder(`No puedo prometer ese pedido todavía. Quedó en atención personal con ${res.responsable}, plazo ${dia(res.plazo)}.`,{porque});
    return conResumen(/acepta una alternativa/i.test(res.causa)?'Antes de confirmar, elige cómo quieres recibirlo.':`No se pudo registrar: ${res.causa}`,porque);
  }

  // 5. Forma de pago y descuento sobre la cotización abierta.
  const modalidad=turno.modalidad||(/\bcontado\b/.test(m)?'CONTADO':/\banticipo\b/.test(m)?'ANTICIPO':/\ba credito\b|\bcon credito\b|\bpago a credito\b/.test(m)?'CREDITO':null);
  const descuento=typeof turno.descuento_pct==='number'?turno.descuento_pct:null;
  const lineas=lineasDe(mensaje,turno,s.chatPendiente);
  const fecha=turno.fecha_deseada;

  // 6. Cambio de fecha de un pedido ya confirmado.
  if(c?.pedido&&fecha&&!lineas&&!s.chatPendiente&&/\b(cambi\w+|reprogram\w+|mover|mejor|otro dia|otra fecha|para el)\b/.test(m)){
    const pendientes=c.entregas.filter(e=>['PENDIENTE','PREPARADA','GUIA'].includes(e.estado));
    if(!pendientes.length)return responder('Las entregas de este pedido ya salieron; no puedo cambiar su fecha.');
    const numero=m.match(/\bentrega\s*(\d)\b/);
    if(!numero&&pendientes.length>1)return responder(`¿Qué entrega quieres mover al ${dia(fecha)}?\n`+pendientes.map(x=>`• Entrega ${x.n}: ${lineasTexto(s,x.lineas)} el ${dia(x.fecha)}`).join('\n'),
      {sugerencias:pendientes.map(x=>`Mover la entrega ${x.n} al ${enPalabras(fecha)}`)});
    const e=numero?pendientes.find(x=>x.n===Number(numero[1])):pendientes[0];
    if(!e)return responder('No encuentro esa entrega pendiente.');
    const r=correr('solicitar_cambio',{caso:c.id,entrega:e.n,fecha});
    if(!r.ok)return responder(r.error,{porque:r.regla});
    c=casoDelCliente(s);
    const cambio=c.cambios.filter(x=>x.entrega===e.n).at(-1);
    if(cambio?.estado==='APLICADO')return responder(`Listo: moví la entrega ${e.n} al ${dia(cambio.fechaNueva)}. Planeamiento verificó que haya producto, capacidad y que Calidad libere a tiempo.`,{porque:'Un cambio solo se acepta si hay cobertura verificada.'});
    return responder(`No puedo mover la entrega ${e.n} al ${dia(fecha)} con cobertura verificada. Una persona de Planeamiento lo revisará y se mantiene el ${dia(e.fecha)}.`,{porque:'Sin cobertura verificada no se cambia un compromiso.'});
  }
  if(c?.pedido&&(descuento!==null||modalidad&&/\b(cambi\w+|mejor|pagar)\b/.test(m)))return responder('El pedido ya está confirmado: el precio y la forma de pago no se modifican desde el chat. Si necesitas revisarlo, puedo pasarlo a una persona.',{sugerencias:['Quiero hablar con una persona'],porque:'Pedido confirmado no se edita.'});

  if(c&&!c.pedido&&!lineas&&!s.chatPendiente?.producto){
    if(modalidad&&modalidad!==c.pago){
      const r=correr('cambiar_pago',{caso:c.id,pago:modalidad});
      if(!r.ok)return responder(r.error);
      return conResumen(`Forma de pago: ${modalidad==='CREDITO'?'crédito':modalidad==='ANTICIPO'?'40 % de anticipo y saldo contra entrega':'contado'}.`);
    }
    if(descuento!==null){
      const r=correr('recotizar',{caso:c.id,descuento});
      if(!r.ok)return responder(r.error.replace(/ Máximo.*$/,''),{porque:'No se vende bajo el margen mínimo ni por encima del máximo calculado.',sugerencias:['Quiero 5 % de descuento']});
      const q=c.cotizacion,validando=q.estado==='EN_APROBACION'?' Lo estamos validando y te aviso apenas esté confirmado.':'';
      if(q.contraoferta)return conResumen(`Con este pedido no llego a ${descuento} %; te ofrezco ${q.descuento} %.${validando} Con más cajas, más productos o compras continuas accedes a mejores condiciones.`,'Contraoferta automática: el descuento pedido superó el máximo calculado por la política comercial.');
      return conResumen(q.estado==='EN_APROBACION'?`Estamos validando tu descuento de ${q.descuento} %; te aviso apenas esté confirmado.`:`Apliqué ${q.descuento} % de descuento.`,'Hasta el límite del ejecutivo se aplica solo; por encima decide Jefatura, siempre dentro del máximo calculado.');
    }
    if(/\bactualiza\w*|nueva version\b/.test(m)){const r=correr('recotizar',{caso:c.id});return r.ok?conResumen('Cotización actualizada.'):responder(r.error);}
    if(fecha&&fecha!==c.fechaSolicitada){
      const r=correr('cambiar_cantidad',{caso:c.id,lineas:s.chatPendiente?.lineas||c.lineas,fecha});
      if(!r.ok)return responder(r.error,{porque:r.regla});
      delete s.chatPendiente;
      return conResumen(`Cambié la fecha solicitada al ${dia(fecha)}.`,'Cada cambio de fecha vuelve a calcular la disponibilidad.');
    }
  }

  // 7. Pedido nuevo o cambio de cantidades.
  if(lineas||s.chatPendiente&&(fecha||turno.producto||turno.cantidad)){
    const previo=s.chatPendiente||{};
    const pedido={lineas:lineas||previo.lineas||null,fecha:fecha||previo.fecha||null,descuento:descuento??previo.descuento??0,pago:modalidad||previo.pago||'CREDITO',producto:turno.producto||previo.producto||null};
    if(c?.pedido&&lineas&&/\b(ademas|anade|agrega|aumenta|suma|modifica|cambia|al (mismo )?pedido)\b/.test(m)){
      const r=correr('reclamo',{caso:c.id,tema:'OTRO',detalle:`Cambio al pedido confirmado: ${mensaje.slice(0,250)}`});
      return responder(`El pedido ${c.pedido.id} ya está confirmado: no lo modifico. Pasé tu solicitud a ${r.ok?r.resultado.responsable:'un ejecutivo'}.`,{porque:'Pedido confirmado no se edita.'});
    }
    if(c?.pedido)c=null;
    if(c&&!c.pedido&&lineas){
      // «además / añade» suma líneas; en otro caso reemplaza las cantidades de los productos mencionados.
      const suma_=/\b(ademas|anade|agrega|tambien|suma)\b/.test(m);
      const mapa=new Map(c.lineas.map(l=>[l.producto,l.cajas]));
      for(const l of lineas)mapa.set(l.producto,suma_?(mapa.get(l.producto)||0)+l.cajas:l.cajas);
      const nuevas=suma_?[...mapa].map(([producto,cajas])=>({producto,cajas})):lineas;
      const r=correr('cambiar_cantidad',{caso:c.id,lineas:nuevas,fecha:fecha||undefined});
      if(!r.ok){if(fecha)s.chatPendiente={lineas:nuevas,descuento,pago:modalidad};return responder(r.error,{porque:r.regla});}
      delete s.chatPendiente;
      if(descuento!==null)correr('recotizar',{caso:c.id,descuento});
      return conResumen('Actualicé tu cotización y volví a revisar la disponibilidad.','Cambiar cantidades invalida la alternativa elegida y se recalcula.');
    }
    if(!pedido.lineas){s.chatPendiente=pedido;return responder(`¿Cuántas cajas de ${pedido.producto?nombre(s,pedido.producto):'qué leche'} necesitas?`);}
    if(!pedido.fecha){s.chatPendiente=pedido;return responder(`Tengo ${lineasTexto(s,pedido.lineas)}. ¿Para qué día lo necesitas?`,{sugerencias:[`Para el ${enPalabras(siguienteHabil(sumarDias(s.hoy,3)))}`],porque:'Sin fecha no se puede calcular disponibilidad ni prometer.'});}
    const r=correr('nuevo_pedido',{cliente:CLIENTE_DEMO,lineas:pedido.lineas,fecha:pedido.fecha,descuento:pedido.descuento,pago:pedido.pago,canal:'Chat'});
    if(!r.ok){s.chatPendiente={...pedido,fecha:null};return responder(r.error,{porque:r.regla});}
    if(r.pendiente)return responder('El sistema no responde. Tu solicitud quedó pendiente y se reintentará.');
    delete s.chatPendiente;
    return conResumen(r.resultado.aviso||'Preparé tu cotización.','La disponibilidad considera solo lotes liberados, no comprometidos y vigentes; la producción cuenta desde que Calidad libera.');
  }
  if(turno.producto&&/\b(quiero|necesito|dame|cotiza\w*|pedir|comprar)\b/.test(m)&&!c){
    s.chatPendiente={producto:turno.producto,fecha,descuento:descuento??0,pago:modalidad||'CREDITO'};
    return responder(`¿Cuántas cajas de ${nombre(s,turno.producto)} necesitas y para qué día?`);
  }

  // 8. Consultas.
  if(['precio','catalogo'].includes(turno.accion)||/\b(precio\w*|cuanto (cuesta|esta|vale)|catalogo|productos|que (leches|tienen|venden))\b/.test(m)){
    return responder('Estos son nuestros productos (precio por caja, sin IGV):\n'+s.productos.map(p=>`• ${p.nombre} — ${p.presentacion}: ${soles(p.precio)}`).join('\n'),{porque:'Precios de lista de la PC2.'});
  }
  if(turno.accion==='consultar'||/\b(estado|como va|mi pedido|mi cotizacion|factura|saldo|cuando (llega|sale)|resumen|seguimiento)\b/.test(m))return conResumen('','Se muestra lo registrado en tu caso.');

  const libre=textoLibreSeguro(turno.respuesta_libre);
  if(libre)registrar(s,{agente:'A1',nivel:'consulta',titulo:'Respuesta de conversación (texto de IA revisado)',detalle:'Se aceptó porque no afirma cifras, fechas, stock ni aprobaciones.',regla:'La IA no comunica datos del negocio por sí misma.'});
  return responder(libre||'Puedo cotizar leche UHT, evaporada o fresca, revisar fechas de entrega y darte el estado de tu pedido. ¿Qué necesitas?',{sugerencias:['¿Qué productos tienen?']});
}

