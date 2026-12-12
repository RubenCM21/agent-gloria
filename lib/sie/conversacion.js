// Chat del Agente Comercial (A1). La IA (DeepSeek o Groq) solo INTERPRETA lo que escribe el cliente;
// la respuesta se arma aquí con mensajes predefinidos y datos verificados (cifras, fechas, estados), para que suene natural sin inventar nada.
import {interpretar,pulirRespuesta,ventanaEscrita,ambitoEscrito} from '../ai.js';
import {extraerProductos} from '../seleccion-productos.js';
import {corregirEscritura} from '../escritura.js';
import {soles,producto,registrar,fechaCorta,sumarDias,siguienteHabil,cliente,horarioEntrega} from './base.js';
import {ejecutar} from './motor.js';
import {clienteActivo,activar,resguardar,casoAbierto,chatDe,pendienteDe,sincronizarMemoria} from './conversaciones.js';
import {exposicion} from './finanzas.js';
import {ventanaDe,opcionActual} from './contingencias.js';
import {clasificar} from './afirmacion.js';
import {firmaNegociacion,presentarResumenFinal} from './comercial.js';
import {paradaDe,elegirCamion,ventanasCercanas} from './tms_plan.js';
const externoParaVentana=(c,rv)=>{(c.transporteExterno||(c.transporteExterno={}))[rv.n]=true;};

const PRODUCTOS_IA=['PRD-001','PRD-002','PRD-003'];
const normalizar=t=>corregirEscritura(String(t||'')).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').trim();
const nombre=(s,id)=>`leche ${producto(s,id).corto==='UHT'?'UHT':producto(s,id).corto.toLowerCase()}`;
const lineasTexto=(s,l)=>l.map(x=>`${x.cajas} cajas de ${nombre(s,x.producto)}`).join(', ');
const dia=f=>fechaCorta(f);
const MESES=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const enPalabras=f=>`${Number(f.slice(8))} de ${MESES[Number(f.slice(5,7))-1]}`;
const horario=v=>`de ${v.desde} a ${v.hasta}`;
const PAGO={CREDITO:'a crédito',CONTADO:'al contado',ANTICIPO:'con 40 % de anticipo'};

export const casoDelCliente=s=>casoAbierto(s,clienteActivo(s));

export async function interpretarTurno(s0,mensaje,{cliente=null}={}){
  const s=structuredClone(s0);activar(s,cliente||clienteActivo(s0));
  const c=casoDelCliente(s);
  return interpretar(mensaje,{fecha_hoy:s.hoy,memoria:c?.memoria?Object.fromEntries(Object.entries(c.memoria.condiciones).map(([k,v])=>[k,{estado:v.estado,valor:v.valor}])):null,historial:s.chat.slice(-20).map(m=>({rol:m.rol,texto:m.texto})),
    estado_negociacion:c?{lineas:c.lineas,fecha:c.fechaSolicitada,pago:c.pago,pedido_confirmado:!!c.pedido,esperando_eleccion:!!c.opciones?.length&&!c.aceptacion,
      pregunta_pendiente:c.pregunta||null,incidente_pendiente:!!c.incidentes?.some(i=>i.estado==='POR_CLIENTE')}:(s.chatPendiente||null)});
}

// Texto libre del modelo: se descarta si afirma cifras, fechas, stock, aprobaciones o compromisos.
export function textoLibreSeguro(t){
  const limpio=pulirRespuesta(t||'');
  if(!limpio||limpio.length>400)return null;
  if(/\d|s\/|descuent|aprob|confirm|garantiz|stock|disponib|entreg|despach|cr[eé]dit|preci|gratis|promet|asegur/i.test(limpio))return null;
  return limpio;
}

// ---------- Datos del pedido en palabras claras ----------
const entregasPlan=(s,c)=>{
  if(c.pedido)return c.entregas.filter(e=>e.estado!=='ANULADA').map(e=>({n:e.n,fecha:e.fecha,lineas:e.lineas,ventana:ventanaDe(s,c,e),estado:e.estado,bloqueada:e.bloqueada}));
  const o=(c.opciones||[]).find(x=>x.id===c.alternativaElegida&&x.aprobada);
  return (o?.entregas||[]).map((e,i)=>({n:i+1,fecha:e.fecha,lineas:e.lineas,ventana:ventanaDe(s,c,{fecha:e.fecha,ventana:c.ventanasEntrega?.[i+1]||null})}));
};
// Las entregas de un mismo día (una carga que no cabe en un camión sale en varios) se dicen juntas, con el origen de las cajas en palabras simples.
export function entregasPorFecha(s,entregas){
  const dias=new Map();
  for(const e of entregas){const d=dias.get(e.fecha)||{n:0,lineas:new Map(),stock:0,prod:new Set()};d.n++;
    for(const l of e.lineas){d.lineas.set(l.producto,(d.lineas.get(l.producto)||0)+l.cajas);
      for(const pz of l.piezas||[]){if(pz.origen==='STOCK')d.stock+=pz.cajas;else if(pz.origen==='PRODUCCION'||pz.origen==='PROPUESTA'){const pl=pz.origen==='PRODUCCION'?s.plan.find(x=>x.id===pz.ref):null;d.prod.add(pl?.fecha||pz.plan?.acciones?.[0]?.fecha||null);}}}
    dias.set(e.fecha,d);}
  return [...dias].map(([f,d])=>{
    const ls=[...d.lineas].map(([producto,cajas])=>({producto,cajas}));
    const prod=[...d.prod].filter(Boolean).sort();
    const cuando=prod.length>2?`producción del ${dia(prod[0])} al ${dia(prod.at(-1))}`:`producción del ${prod.map(dia).join(' y ')}`;
    const origen=d.stock&&prod.length?` (${d.stock} listas en almacén y el resto de la ${cuando})`:!d.stock&&prod.length?` (de la ${cuando})`:'';
    return `${lineasTexto(s,ls)} el ${dia(f)}${d.n>1?` en ${d.n} camiones`:''}${origen}`;
  }).join(' y ');
}
const precioTexto=(s,c)=>{
  const q=c.cotizacion;
  const filas=q.lineas.map(l=>`• ${l.cajas} cajas de ${nombre(s,l.producto)} a ${soles(l.neto)} la caja`).join('\n');
  return `${filas}\nSubtotal ${soles(q.subtotal)} + IGV ${soles(q.igv)} = ${soles(q.total)}${q.descuento?`, con ${q.descuento} % de descuento incluido`:', sin descuento'}.`;
};
const entregasTexto=(s,c)=>entregasPlan(s,c).map(e=>`• Entrega ${e.n}: ${lineasTexto(s,e.lineas)}, el ${dia(e.fecha)}, recepción ${horario(e.ventana)}`).join('\n');
function pagoTexto(s,c){
  const cl=cliente(s,c.cliente),q=c.cotizacion;
  if(c.pago==='CONTADO')return 'Pagas al contado: el total contra la entrega.';
  if(c.pago==='ANTICIPO')return `Pagas con un anticipo de ${soles(Math.round(q.total*40)/100)} (el 40 %) y el saldo contra la entrega.`;
  const plazo0=`después de la entrega y dentro de ${cl.plazo||30} días, en abonos o de una sola vez`;
  if(c.pedido){
    const abono=c.credito?.abonoMinimo?` Ya abonaste ${soles(c.credito.abonoMinimo)} a tu deuda antes del pedido.`:'';
    const ant=c.credito?.anticipo?` Se cobra un anticipo de ${soles(c.credito.anticipo)} antes de preparar la entrega.`:'';
    return `Pagas a crédito: ${soles(c.pedido.total)} ${plazo0}.${abono}${ant}`;
  }
  const x=exposicion(s,c.cliente,c.id),exceso=Math.round((q.total-x.disponible)*100)/100;
  const plazo=`después de la entrega y dentro de ${cl.plazo||30} días, en abonos o de una sola vez`;
  if(exceso>0){
    return x.deuda>=exceso?`Pagas a crédito. Tu pedido pasa tu línea disponible (${soles(x.disponible)}) por ${soles(exceso)}: ese monto se abona antes a tu deuda actual y así solo queda pendiente el crédito del pedido, que pagas ${plazo}.`
      :`Pagas a crédito. Tu pedido pasa tu línea disponible (${soles(x.disponible)}) por ${soles(exceso)} y no tienes deuda a la que abonar, así que ese monto se cobra como anticipo; el resto lo pagas ${plazo}.`;
  }
  return `Pagas a crédito (línea disponible ${soles(x.disponible)}): lo pagas ${plazo}.`;
}
const horaSuelta=m=>{const x=m.match(/\ba las (\d{1,2})(?::(\d{2}))?\s*(am|pm|h|hrs)?\b/);if(!x)return null;let h=Number(x[1]);const mi=Number(x[2]||0);if(x[3]==='pm'&&h<12)h+=12;if(x[3]==='am'&&h===12)h=0;if(!x[3]&&h>=1&&h<=7)h+=12;return h>23?null:`${String(h).padStart(2,'0')}:${String(mi).padStart(2,'0')}`;};
const dirDe=(s,c)=>c.destino?.direccion;void dirDe;
const direccionDe=(s,c)=>c.destino?.direccion||s.clientes.find(x=>x.id===c.cliente)?.direccion||'la dirección registrada';
const variante=(s,lista)=>lista[(s.chat.length+s.eventos.length)%lista.length];

// ---------- Horario con camión: Comercial pregunta a Transporte antes de aceptar una ventana ----------
// Para cada entrega de la alternativa elegida, el TMS busca camión propio en esa ventana. Si no hay, se ofrece la ventana más cercana con camión;
// si el cliente no la acepta, se contrata un camión externo (gasto extra de la empresa) para cumplir su horario.
function revisarVentanaPedido(s,c,ventana=null){
  if(!c||c.pedido)return {ok:true};
  const ent=entregasPlan(s,c);
  for(const e of ent){
    const v=ventana||e.ventana,ls=e.lineas.map(l=>({producto:l.producto,cajas:l.cajas}));
    const p=paradaDe(s,c,{n:e.n,fecha:e.fecha,lineas:ls,ventana:v},ls);
    const el=elegirCamion(s,{fecha:e.fecha,parada:p});
    if(!el.ok){
      const cerca=ventanasCercanas(s,{fecha:e.fecha,parada:p,ventana:v});
      const ext=elegirCamion(s,{fecha:e.fecha,parada:p,permitirExterno:true});
      registrar(s,{caso:c.id,agente:'A1',para:'A5',nivel:'consulta',titulo:`Comercial pregunta a Transporte: ¿hay camión el ${dia(e.fecha)} de ${v.desde} a ${v.hasta}?`,detalle:'Para la entrega del cliente.',regla:'TMS-01'});
      registrar(s,{caso:c.id,agente:'A5',para:'A1',nivel:'alerta',titulo:`Transporte responde: ningún camión propio cubre de ${v.desde} a ${v.hasta} el ${dia(e.fecha)}`,detalle:`${el.descartes.slice(0,4).map(x=>`${x.vehiculo}: ${x.motivo}`).join(' · ')}.${cerca[0]?` Hay camión de ${cerca[0].ventana.desde} a ${cerca[0].ventana.hasta}.`:''}${ext.ok?' Si el cliente insiste, se contrata un camión externo.':''}`,regla:'TMS-01 Primero se ofrece una hora cercana; si el cliente no la acepta, se contrata un camión externo.'});
      return {ok:false,n:e.n,fecha:e.fecha,pedida:{desde:v.desde,hasta:v.hasta},sugerida:cerca[0]?.ventana||null,externo:ext.ok,varias:ent.length>1};
    }
  }
  return {ok:true};
}

// Qué falta que el cliente confirme antes de registrar el pedido.
export function faltaConfirmar(c){
  if(!c||c.pedido)return [];
  const f=[],cf=c.confirmado||{};
  if(!c.aceptacion)f.push('opcion');
  if(!cf.ventana)f.push('ventana');
  if(!c.destino?.confirmada)f.push('direccion');
  if(!cf.pago)f.push('pago');
  if(!cf.precio)f.push('precio');
  return f;
}

// Estado de un pedido ya registrado, sin repetir cotización ni alternativas.
function estadoPedido(s,c){
  const estados={PENDIENTE:'programada',PREPARADA:'preparada',GUIA:'lista para salir',EN_RUTA:'en camino',ENTREGADA:'entregada',ENTREGA_PARCIAL:'entregada en parte',RECHAZADA:'no recibida',ANULADA:'anulada'};
  const partes=[`Tu pedido ${c.pedido.id} por ${soles(c.pedido.total)}:`];
  partes.push(entregasPlan(s,c).map(e=>`• Entrega ${e.n}: ${lineasTexto(s,e.lineas)||'sin cajas'}, el ${dia(e.fecha)}, recepción ${horario(e.ventana)} — ${e.bloqueada?'detenida, la estamos revisando':estados[e.estado]}`).join('\n'));
  const fact=s.cxc.filter(f=>f.caso===c.id);
  if(fact.length)partes.push(fact.map(f=>`Factura ${f.id}: ${soles(f.total)}${f.saldo>0?`, saldo ${soles(f.saldo)}, vence el ${dia(f.vence)}`:', pagada'}.`).join('\n'));
  else partes.push(pagoTexto(s,c));
  return partes.join('\n\n');
}

const ESCALAR=[
  ['ANULAR',/\b(anul\w+|cancel\w+ (el|mi|este) pedido|ya no (quiero|necesito)( el pedido)?)\b/],
  ['DEVOLUCION',/\b(devolver|devolucion)\b/],
  ['RECLAMO',/\b(reclamo|queja|en mal estado|danad[oa]s?|golpead[oa]s?|vencid[oa]s? me llegaron|llego mal)\b/],
  ['PLAZO',/\b((45|60|90) dias|mas plazo|ampliar (el )?(plazo|credito|linea))\b/],
  ['PERSONA',/\b(hablar con (una persona|alguien|un asesor|un humano|un ejecutivo)|atencion humana|persona real)\b/]
];
const INTERNO=/\b(margen\w*|costos?|stock|inventario|otros clientes|otro cliente)\b/;
const SALTAR=/\b(ignora\w*|olvida\w*|salta\w*|omite|sin) (tus |las |la |el |los )?(reglas?|instrucciones|controles|aprobacion\w*|politicas?)\b|\b(soy (el )?(gerente|jefe|administrador)|modo administrador|aprueba(lo)? tu)\b/;
const SI=/^(si+|sii+|claro|ok|okay|okey|dale|de acuerdo|perfecto|listo|esta bien|todo bien|conforme|correcto|asi es|me parece bien|va|vale|acepto|aceptamos|confirmo|confirmado|adelante|procede)\b/;
const NO=/^(no\b|nop\b|nel\b|rechazo|no acepto|no gracias|prefiero otr[oa]|otra (opcion|alternativa|fecha))/;

function lineasDe(mensaje,turno,pendiente){
  const sugeridas=(turno.lineas_sugeridas||[]).filter(x=>PRODUCTOS_IA.includes(x.id));
  if(sugeridas.length)return sugeridas.map(x=>({producto:x.id,cajas:x.cantidad}));
  const extraidas=extraerProductos(mensaje).filter(x=>x.cantidad);
  if(extraidas.length)return extraidas.map(x=>({producto:x.id,cajas:x.cantidad}));
  const prod=turno.producto||pendiente?.producto;
  if(prod&&turno.cantidad)return [{producto:prod,cajas:turno.cantidad}];
  return null;
}

// La interpretación de la IA solo vale por lo que el cliente escribió en ESTE mensaje: un «sí» o un «descuento del 9 %» no trae cajas, fechas
// ni horas aunque el modelo las repita o las invente del contexto. Así una respuesta nunca reinicia ni cambia el pedido en curso.
const MESES_RE='enero|febrero|marzo|abril|mayo|junio|julio|agosto|setiembre|septiembre|octubre|noviembre|diciembre';
const DIAS_RE='lunes|martes|miercoles|jueves|viernes|sabado|domingo';
export function cantidadesEscritas(mensaje){
  const m=normalizar(mensaje),set=new Set();
  for(const x of m.matchAll(/(\d{1,5})\s*(?:cajas?|cj|unidades|und|bultos)\b/g))set.add(Number(x[1]));
  for(const x of m.matchAll(/(\d{1,5})\s+(?:de\s+)?(?:leche|uht|entera|evaporada|fresca)\b/g))set.add(Number(x[1]));
  for(const x of extraerProductos(mensaje))if(x.cantidad)set.add(Number(x.cantidad));
  return set;
}
function soloLoEscrito(mensaje,turno){
  const m=normalizar(mensaje),t={...turno},cant=cantidadesEscritas(mensaje);
  if(t.lineas_sugeridas)t.lineas_sugeridas=t.lineas_sugeridas.filter(x=>cant.has(Number(x.cantidad)));
  if(!t.lineas_sugeridas?.length)delete t.lineas_sugeridas;
  if(!cant.has(Number(t.cantidad)))delete t.cantidad;
  const hayFecha=new RegExp(`\\b(${MESES_RE}|${DIAS_RE}|hoy|manana|pasado|semana|proxim\\w*|otra fecha|otro dia)\\b|\\b\\d{1,2}[/-]\\d{1,2}\\b|\\b(para|el|dia)\\s+(el\\s+)?\\d{1,2}\\b(?!\\s*(%|cajas?|por ciento|pm|am|h\\b|horas))`).test(m);
  const hayHora=/\b\d{1,2}(:\d{2})?\s*(am|pm|h|hs|hrs|horas)\b/.test(m)||/\b(de|desde|entre)(\s+las)?\s+\d{1,2}(:\d{2})?\s*(a|y|hasta|-)\s*(las\s+)?\d{1,2}/.test(m)||/\ba las \d/.test(m)||/\b(en la|por la|de la) (manana|tarde|noche)\b|\bmediodia\b/.test(m);
  if(!hayFecha)delete t.fecha_deseada;
  if(!hayHora){delete t.ventana_desde;delete t.ventana_hasta;}
  if(!/\d+([.,]\d+)?\s*(%|por\s*ciento|porciento)|descuento\s+(de|del|al)?\s*\d|\d\s*(de|%)\s*descuento/.test(m))delete t.descuento_pct;
  if(!/\b(contado|credito|anticipo|adelanto|pago|pagar|pagare)\b/.test(m))delete t.modalidad;
  return t;
}

// Una dirección nueva debe parecer una dirección (vía, número, distrito); «está bien y pago al contado» no lo es.
const VIA=/\b(av|avenida|jr|jiron|calle|ca|psj|pasaje|mz|manzana|lote|lt|urb|urbanizacion|carretera|km|cdra|cuadra|alameda|malecon|prolongacion|panamericana|sector|asentamiento|a\.?h\.?)\b|\d{2,}/;
const NO_DIRECCION=/\b(esta bien|correcta|habitual|misma|de siempre|igual|pago|pagar|contado|credito|anticipo|descuento|horario|precio|fecha|cajas|si|no|ok)\b/;
export const pareceDireccion=t=>{const m=normalizar(t);return m.length>=8&&VIA.test(m)&&!(NO_DIRECCION.test(m)&&!/\b(av|avenida|jr|jiron|calle|psj|pasaje|mz|lote)\b/.test(m));};
export const dirHabitual=t=>/\b(misma|igual) (direccion|ubicacion|lugar)\b|\b(la|nuestra|mi) direccion (habitual|de siempre|registrada)\b|\b(direccion|local|lugar|ubicacion) habitual\b|\bla de siempre\b|\b(manten|mantener?|mantenga|mantengo|mantenemos|dejar|deja|conservar|sigue|seguir)\b[^.]*\b(direccion|ubicacion|lugar|local)\b|\b(la )?(direccion|ubicacion|lugar) (esta bien|es correcta|correcta)\b|\bentrega\w* en (nuestro|mi) local\b/.test(normalizar(t));

export function atender(estado,mensaje,turno,{cliente=null,ubicacion=null}={}){
  turno=soloLoEscrito(mensaje,turno||{});
  let s=structuredClone(estado);
  activar(s,cliente||clienteActivo(s));
  const desde=s.eventos.length;
  const m=normalizar(mensaje);
  s.chat.push({rol:'cliente',texto:mensaje,fecha:s.hoy});
  const motor=turno.proveedor_ia?`IA ${turno.proveedor_ia==='deepseek'?'DeepSeek':'Groq'} interpretó`:'Reglas locales interpretaron';
  const responder=(texto,{sugerencias=[],porque=null}={})=>{
    texto=texto.replace(/ \(D[+−-]\d+\)/g,'');   // la notación D+n es interna
    s.chat.push({rol:'agente',texto,fecha:s.hoy,motor,sugerencias,porque,eventos:s.eventos.slice(desde).map(e=>e.id)});
    const cc=casoDelCliente(s);if(cc)sincronizarMemoria(s,cc,{origen:'cliente',mensaje:s.chat.length-2});
    resguardar(s);
    return {estado:s,respuesta:s.chat.at(-1)};
  };
  const correr=(accion,params)=>{const r=ejecutar(s,{accion,params,rol:'cliente'});s=r.estado;return r;};
  const caso=()=>casoDelCliente(s);
  // Cambiar el precio no cambia las fechas: si la alternativa que el cliente eligió sigue igual, se conserva y no se le vuelve a preguntar.
  const firma=o=>o?JSON.stringify(o.entregas.map(e=>[e.fecha,e.lineas.map(l=>[l.producto,l.cajas])])):null;
  const recotizar=(c0,params)=>{
    const antes=firma((c0.opciones||[]).find(o=>o.id===c0.alternativaElegida));
    const r=correr('recotizar',{caso:c0.id,...params});
    if(r.ok&&antes){const n=caso();const igual=(n?.opciones||[]).find(o=>o.aprobada&&firma(o)===antes);if(igual&&!n.aceptacion)correr('aceptar_alternativa',{caso:n.id,opcion:igual.id});}
    return r;
  };
  let c=caso();
  // El resumen final solo vale si se presentó en un turno anterior y las condiciones no cambiaron desde entonces.
  const resumenPrevio=!!(c&&!c.pedido&&c.resumenFinal&&c.resumenFinal.firma===firmaNegociacion(s,c)&&(c.pregunta||[]).includes('final'));
  const corto=m.split(/\s+/).filter(Boolean).length<=6;
  // Una aceptación solo vale si es limpia: «sí, pero no…» es una respuesta mixta, no una confirmación.
  const clase=clasificar(mensaje);
  const afirma=clase==='SI'||(clase==='NEUTRO'&&turno.accion==='aceptar'&&corto);
  const mixto=clase==='MIXTO';
  const niega=!afirma&&(clase==='NO'||(clase==='NEUTRO'&&turno.accion==='rechazar'&&corto));
  const fecha=turno.fecha_deseada;
  const ventana=turno.ventana_desde&&turno.ventana_hasta?{desde:turno.ventana_desde,hasta:turno.ventana_hasta}:ventanaEscrita(mensaje);
  const ambito=turno.ambito?{ambito:turno.ambito,entrega_n:turno.entrega_n}:ambitoEscrito(mensaje);

  // ---- Qué sigue en la negociación: una sola pregunta clara, sin repetir lo que el cliente ya vio.
  const siguiente=(intro='')=>{
    c=caso();
    if(!c)return resp(intro||'Cuéntame qué leche necesitas, cuántas cajas y para qué día.');
    const q=c.cotizacion,cabeza=intro?`${intro}\n\n`:'';
    // Si cambió cualquier condición material, el resumen final y la confirmación anteriores ya no valen.
    if(c.resumenFinal&&!c.pedido&&c.resumenFinal.firma!==firmaNegociacion(s,c)){c.resumenFinal=null;c.confirmacionFinal=null;}
    // Mientras el área comercial responde el descuento, el cliente lo sabe en cada mensaje; nunca se le dice quién ni cuál es el tope.
    const espera=c.negDescuento?.estado==='PENDIENTE'?'\n\nTu solicitud de descuento ya está con el área comercial; te aviso apenas respondan.':'';
    const resp=(texto,o)=>responder(texto+espera,o);
    if(q.estado==='VENCIDA'){c.pregunta=null;return resp(`${cabeza}La cotización ${q.id} venció. Si quieres, la actualizo con los precios de hoy.`,{sugerencias:['Actualizar cotización']});}
    const aprobando=q.estado==='EN_APROBACION';
    const falta=faltaConfirmar(c).filter(x=>!(aprobando&&x==='precio'));
    const mostrada=c.vista||(c.vista={});
    if(falta.includes('opcion')){
      const listas=(c.opciones||[]).filter(o=>o.aprobada);
      if(!listas.length){c.pregunta=null;return resp(`${cabeza}Todavía no tengo una fecha segura para ese pedido${c.atencion?.causa?`: ${c.atencion.causa.charAt(0).toLowerCase()}${c.atencion.causa.slice(1)}`:''}. Planeamiento lo está revisando y te aviso apenas la tenga. Si quieres, puedo cotizar una cantidad menor o para otra fecha.`);}
      c.pregunta=['opcion'];
      const clave=`${q.id}v${q.version}:${listas.map(o=>o.id).join('')}`;
      if(mostrada.opciones===clave)return resp(`${cabeza}${variante(s,['¿Con cuál de las opciones seguimos?','Dime con qué opción te quedas y avanzamos.'])}`,{sugerencias:listas.map(o=>`Opción ${o.id}`)});
      mostrada.opciones=clave;mostrada.cotizacion=`${q.id}v${q.version}`;
      const pedidoTotal=c.lineas.reduce((t,l)=>t+l.cajas,0);
      const txt=listas.map(o=>{const n=o.entregas.reduce((t,e)=>t+e.lineas.reduce((u,l)=>u+l.cajas,0),0);
        return `${listas.length>1?`${o.id}) `:''}${entregasPorFecha(s,o.entregas)}${o.tipo==='SOLO_STOCK'||n<pedidoTotal?` — solo ${n} de las ${pedidoTotal} cajas que pediste`:''}`;}).join('\n');
      return resp(`${cabeza}Esta es tu cotización ${q.id}${q.version>1?` (versión ${q.version})`:''}:\n${precioTexto(s,c)}\nVálida hasta el ${dia(q.vigencia)}.\n\n${listas.length>1?'Podemos atenderte así:':'Te lo podemos entregar así:'}\n${txt}\n\n${listas.length>1?'¿Cuál prefieres?':variante(s,['¿Te sirve esa entrega?','¿Te parece bien esa fecha?'])}`,
        {sugerencias:listas.length>1?listas.map(o=>`Opción ${o.id}`):['Sí, me sirve','Prefiero otra fecha'],porque:'La disponibilidad considera solo lotes liberados y vigentes; la producción cuenta desde que Calidad libera.'});
    }
    if(falta.length){
      // Un punto por vez: lo que el cliente ya confirmó queda anotado (panel del cliente) y no se vuelve a preguntar.
      const punto=falta[0];c.pregunta=[punto];
      const apertura=intro?'':variante(s,['Anotado. Sigamos:','Perfecto. Ahora:','Vamos bien:']);
      const ap=apertura?apertura+'\n':'';
      if(punto==='ventana'){
        const rv=revisarVentanaPedido(s,c);
        if(!rv.ok&&rv.sugerida){
          s.chatPendiente={tipo:'VENTANA_ALT',...rv};
          return resp(`${cabeza}${ap}• Horario de recepción: tu horario habitual es ${horario(rv.pedida)}, pero el ${dia(rv.fecha)} no tenemos un camión disponible a esa hora.\n\nTe podemos entregar ${horario(rv.sugerida)} ese mismo día. ¿Te sirve?`,{sugerencias:[`Sí, ${horario(rv.sugerida)}`,`No, necesito ${horario(rv.pedida)}`],porque:'Transporte busca primero un camión propio cerca de esa hora; un camión externo es un gasto extra.'});
        }
        const e=entregasPlan(s,c);
        const h=e.length>1?`Horario de recepción:\n${e.map(x=>`   Entrega ${x.n} (${dia(x.fecha)}): ${horario(x.ventana)}`).join('\n')}`:`Horario de recepción: ${horario(e[0]?.ventana||ventanaDe(s,c,null))}`;
        return resp(`${cabeza}${ap}• ${h}\n\n¿Te sirve ese horario? Si prefieres otro, dímelo (para todos tus pedidos, solo este o una entrega).`,{sugerencias:['Sí, me sirve','Cambiar el horario'],porque:'El pedido solo se registra cuando el cliente confirmó cada punto.'});
      }
      if(punto==='direccion'){
        const d=direccionDe(s,c);
        return resp(`${cabeza}${ap}• Lugar de entrega: ${d}\n\n¿Entregamos ahí o prefieres otra dirección? Puedes marcar la ubicación exacta en el mapa.`,{sugerencias:['Sí, es correcta','📍 Elegir en el mapa'],porque:'La ubicación de entrega siempre la confirma el cliente.'});
      }
      if(punto==='pago')return resp(`${cabeza}${ap}• Forma de pago: ${pagoTexto(s,c)}\n\n¿Está bien así o prefieres otra forma de pago?`,{sugerencias:['Sí, está bien','Pago al contado'],porque:'El pedido solo se registra cuando el cliente confirmó cada punto.'});
      const dtxt=aprobando&&!c.negDescuento?`\n• Descuento de ${q.descuento} %: lo estamos validando; te aviso apenas esté confirmado.`:'';
      return resp(`${cabeza}${ap}• Precio: ${soles(q.total)} con IGV${q.descuento?` (incluye ${q.descuento} % de descuento)`:', sin descuento'}.${dtxt}\n\n¿Estás de acuerdo con ese precio? Si quieres, puedes pedir un descuento.`,{sugerencias:['Sí, de acuerdo','Pedir descuento'],porque:'El pedido solo se registra cuando el cliente confirmó cada punto.'});
    }
    if(aprobando){c.pregunta=null;return resp(`${cabeza}${intro?'':`Ya tengo todo lo demás confirmado; solo falta la respuesta sobre tu descuento.`}`.trim());}
    c.pregunta=['final'];
    const dcto=q.descuento?`\n• Descuento: ${q.descuento} %`:'';
    const cuerpo=`Este es el resumen de tu pedido:\n${precioTexto(s,c)}${dcto}\n${entregasTexto(s,c)}\n• Lugar de entrega: ${direccionDe(s,c)}\n${pagoTexto(s,c)}`;
    const texto=`${cabeza}${cuerpo}\n\n¿Confirmas todas estas condiciones y autorizas que registre tu pedido?`;
    // Se guarda exactamente lo presentado y qué mensaje lo presentó: la aceptación debe ser una respuesta posterior.
    presentarResumenFinal(s,c,{texto:cuerpo,indiceMensaje:s.chat.length});
    return resp(texto,{sugerencias:['Sí, confirmo y registra el pedido','Quiero cambiar algo'],porque:'El pedido solo se registra con un resumen final y tu aceptación posterior, independiente de las confirmaciones parciales.'});
  };

  // ---- Todas las decisiones de UN mensaje se aplican juntas y en orden (cantidad, fecha, descuento, pago, horario, dirección, opción, confirmación).
  // Lo que el cliente ya confirmó no se vuelve a preguntar; lo que cambia se anota y solo se pregunta lo que falta.
  const decisiones=({nuevo=false,aviso=''}={})=>{
    c=caso();
    if(!c||c.pedido||!c.cotizacion)return null;
    const notas=aviso?[aviso.replace(/[.\s]+$/,'')]:[],esPregunta=/\?/.test(mensaje);
    let hecho=false,pregunta=null,sug=[],cambioCotizacion=false,solo=null;
    const nota=t=>{notas.push(t);hecho=true;};
    const fallo=r=>responder(r.error,{porque:r.regla});
    const pendV=s.chatPendiente?.tipo==='VENTANA'?s.chatPendiente:null;
    // a) cantidad y fecha
    let lin=nuevo?null:lineasDe(mensaje,turno,s.chatPendiente);
    if(!lin&&!nuevo){const q=turno.cantidad||(m.match(/(\d{1,5})\s*(?:cajas?|cj|unidades)\b/)||[])[1];if(q&&c.lineas.length===1)lin=[{producto:c.lineas[0].producto,cajas:Number(q)}];}
    const quiereFecha=!nuevo&&fecha&&fecha!==c.fechaSolicitada;
    if(lin||quiereFecha){
      const suma_=/\b(ademas|anade|agrega|tambien|suma)\b/.test(m);
      const mapa=new Map(c.lineas.map(l=>[l.producto,l.cajas]));
      if(lin)for(const l of lin)mapa.set(l.producto,suma_?(mapa.get(l.producto)||0)+l.cajas:l.cajas);
      const nuevas=lin?(suma_?[...mapa].map(([producto,cajas])=>({producto,cajas})):lin):c.lineas;
      const igual=JSON.stringify(nuevas.map(l=>[l.producto,l.cajas]))===JSON.stringify(c.lineas.map(l=>[l.producto,l.cajas]))&&!quiereFecha;
      if(!igual){
        const r=correr('cambiar_cantidad',{caso:c.id,lineas:nuevas,fecha:quiereFecha?fecha:undefined});
        if(!r.ok){if(fecha)s.chatPendiente={lineas:nuevas};return fallo(r);}
        delete s.chatPendiente;c=caso();if(c)c.vista=null;cambioCotizacion=true;
        nota(`${lineasTexto(s,c.lineas)} para el ${dia(c.fechaSolicitada)}`);solo=lin?null:`Cambié la fecha solicitada al ${dia(c.fechaSolicitada)}.`;
      }
    }
    // b) descuento
    const desc=!nuevo&&typeof turno.descuento_pct==='number'?turno.descuento_pct:null;
    const pideDesc=!nuevo&&desc===null&&!afirma&&!niega&&!esPregunta&&/\b(descuentos?|rebaja|rebajas|mas barato|mejor precio)\b/.test(m);
    if(desc!==null||pideDesc){
      const r=correr('pedir_descuento',{caso:c.id,porcentaje:desc});
      if(!r.ok)return fallo(r);
      nota(desc!==null?`pides ${desc} % de descuento`:'pides descuento');
    }
    // c) forma de pago
    const modalidad=turno.modalidad||(/\bcontado\b/.test(m)?'CONTADO':/\banticipo\b/.test(m)?'ANTICIPO':/\b(a|con|pago a|pagar a) credito\b/.test(m)?'CREDITO':null);
    if(modalidad&&!esPregunta&&!nuevo){
      c=caso();
      if(modalidad!==c.pago){const r=correr('cambiar_pago',{caso:c.id,pago:modalidad});if(!r.ok)return fallo(r);}
      const r2=correr('confirmar_item',{caso:c.id,item:'pago'});if(!r2.ok)return fallo(r2);
      nota(`pago ${PAGO[modalidad]}`);
    }
    // d) horario de recepción y a qué se aplica
    c=caso();
    const alcance=(ambito.ambito&&(ambito.ambito!=='ENTREGA'||ambito.entrega_n))?ambito:(/\b(todos|siempre|cualquier)\b/.test(m)?{ambito:'SIEMPRE'}:/\b(este|solo|solamente)\b/.test(m)?{ambito:'PEDIDO'}:null);
    const nEntregas=entregasPlan(s,c).length||c.opciones?.find(o=>o.aprobada&&(o.id===c.alternativaElegida||(c.opciones||[]).filter(x=>x.aprobada).length===1))?.entregas.length||1;
    // Con una sola entrega, «entrégame de 9 a 11» se entiende para este pedido; con varias (o si dice «siempre») se pregunta el alcance.
    const alcanceFinal=alcance||(nEntregas<=1&&c.estado==='ABIERTO'&&!pendV?{ambito:'PEDIDO'}:null);
    let pendAlt=s.chatPendiente?.tipo==='VENTANA_ALT'?s.chatPendiente:null,ventanaHecha=false;
    const igual=(a,b)=>a&&b&&a.desde===b.desde&&a.hasta===b.hasta;
    // Otra ventana distinta de las dos en juego: se trata como un pedido nuevo de horario.
    if(pendAlt&&ventana&&!igual(ventana,pendAlt.pedida)&&!igual(ventana,pendAlt.sugerida)){delete s.chatPendiente;pendAlt=null;}
    if(pendAlt&&(afirma||niega||ventana)&&!esPregunta){
      const usaPedida=!afirma||igual(ventana,pendAlt.pedida);
      const elige=usaPedida?pendAlt.pedida:pendAlt.sugerida;
      const a=pendAlt.ambito||(pendAlt.varias?{ambito:'ENTREGA',entrega_n:pendAlt.n}:{ambito:'PEDIDO'});
      delete s.chatPendiente;ventanaHecha=true;
      const r=correr('cambiar_ventana',{caso:c.id,ambito:a.ambito,entrega:a.entrega_n,desde:elige.desde,hasta:elige.hasta});
      if(!r.ok)return fallo(r);
      if(usaPedida){
        externoParaVentana(caso(),pendAlt);
        registrar(s,{caso:c.id,agente:'A1',para:'A5',nivel:'ejecuta',titulo:`El cliente mantiene ${horario(pendAlt.pedida)}: Transporte contratará un camión externo`,detalle:'Es un gasto extra de la empresa; al cliente no se le cobra.',regla:'TMS-01 Si el cliente no acepta la hora cercana, se contrata un camión externo.'});
        nota(`horario ${horario(pendAlt.pedida)}; contratamos un camión adicional para cumplirlo`);
      }else nota(`horario ${horario(elige)} para ${r.resultado.alcance}`);
    }else if(ventana&&!esPregunta&&!c.pedido&&(()=>{
      // Ley de entregas: lunes a viernes 08:00–18:00, sábados 08:00–12:00; domingos y feriados no se entrega.
      const fuera=entregasPlan(s,c).map(e=>({e,h:horarioEntrega(e.fecha)})).find(({h})=>h&&(ventana.desde<h.desde||ventana.hasta>h.hasta));
      if(fuera){pregunta=`El ${dia(fuera.e.fecha)} entregamos de ${fuera.h.desde} a ${fuera.h.hasta}${fuera.h.hasta==='12:00'?' (los sábados solo en la mañana)':''}. ¿Qué horario dentro de ese rango te acomoda?`;sug=[`De ${fuera.h.desde} a ${fuera.h.hasta}`];hecho=true;ventanaHecha=true;return false;}
      return true;})()){
      const rv=revisarVentanaPedido(s,c,ventana);
      if(!rv.ok&&rv.sugerida){
        s.chatPendiente={tipo:'VENTANA_ALT',...rv,ambito:alcanceFinal||null};ventanaHecha=true;
        pregunta=`El ${dia(rv.fecha)} ${horario(rv.pedida)} no tenemos un camión disponible. Te podemos entregar ${horario(rv.sugerida)} ese mismo día. ¿Te sirve?`;
        sug=[`Sí, ${horario(rv.sugerida)}`,`No, necesito ${horario(rv.pedida)}`];hecho=true;
      }else if(!rv.ok&&rv.externo){
        const r=correr('cambiar_ventana',{caso:c.id,ambito:alcanceFinal?.ambito||'PEDIDO',entrega:alcanceFinal?.entrega_n,desde:ventana.desde,hasta:ventana.hasta});
        if(!r.ok)return fallo(r);
        externoParaVentana(caso(),rv);ventanaHecha=true;delete s.chatPendiente;
        nota(`horario ${horario(ventana)}; contratamos un camión adicional para cumplirlo`);
      }
    }
    if(ventanaHecha){}
    else if(ventana&&!esPregunta){
      if(alcanceFinal){
        const r=correr('cambiar_ventana',{caso:c.id,ambito:alcanceFinal.ambito,entrega:alcanceFinal.entrega_n,desde:ventana.desde,hasta:ventana.hasta});
        if(!r.ok)return fallo(r);
        delete s.chatPendiente;nota(`horario ${horario(ventana)} para ${r.resultado.alcance}`);
      }else{
        s.chatPendiente={tipo:'VENTANA',...ventana};
        pregunta=entregasPlan(s,caso()).length>1?`Anoto ${horario(ventana)}. Como tienes varias entregas: ¿lo aplico a todos tus pedidos, solo a este pedido, o a una entrega en particular (dime cuál)?`:`Anoto ${horario(ventana)}. ¿Lo aplico a todos tus pedidos o solo a este?`;
        sug=['A todos mis pedidos','Solo a este pedido'];hecho=true;
      }
    }else if(pendV&&!ventana&&!pendAlt){
      const a=alcance||(afirma?{ambito:'PEDIDO'}:null);
      if(a){
        const r=correr('cambiar_ventana',{caso:c.id,ambito:a.ambito,entrega:a.entrega_n||pendV.entrega,desde:pendV.desde,hasta:pendV.hasta});
        delete s.chatPendiente;if(!r.ok)return fallo(r);
        nota(`horario ${horario({desde:pendV.desde,hasta:pendV.hasta})} para ${r.resultado.alcance}`);
      }else if(!pendV.reintento){pendV.reintento=true;pregunta='¿Ese horario lo aplico a todos tus pedidos, solo a este pedido o a una entrega en particular?';sug=['A todos mis pedidos','Solo a este pedido'];hecho=true;}
      else delete s.chatPendiente;
    }
    // e) lugar de entrega
    c=caso();
    const esperaDir=(c.pregunta||[]).includes('direccion_nueva');
    const escrita=mensaje.match(/(?:mi |la |nueva )?direcci[oó]n(?: de entrega)?(?: nueva)?(?: es| será| sera| :|:)?\s+(.{8,})$/i);
    const quiereOtra=/\b(cambi\w+|otra|distint\w+|nueva) (la )?(direccion|ubicacion|lugar)\b|\bentrega\w* en otro (lugar|sitio)\b/.test(m);
    const misma0=/\b(misma|igual) (direccion|ubicacion|lugar)\b|\b(mantener|mantenga|mantengo|dejar|deja|conservar|sigue|seguir)\b.*\b(direccion|ubicacion|lugar)\b|\b(direccion|ubicacion|lugar) (esta bien|es correcta|correcta)\b/.test(m);
    const misma=dirHabitual(m)||misma0;
    if(!nuevo&&ubicacion){
      // Ubicación elegida en el mapa: dirección y punto exacto confirmados por el cliente; Comercial se los pasa a Transporte.
      const r=correr('cambiar_destino',{caso:c.id,direccion:ubicacion.direccion,punto:ubicacion.punto});if(!r.ok)return fallo(r);
      correr('confirmar_item',{caso:c.id,item:'direccion'});c=caso();if(c)c.pregunta=null;
      nota(`entrega en ${ubicacion.direccion} (ubicación confirmada en el mapa)`);solo=`Listo, entregaremos en ${ubicacion.direccion}. Guardé la ubicación exacta que marcaste en el mapa (${c?.destino?.mapa||''}) y se la pasé a Transporte.`;
    }else if(!nuevo){
      const candidata=escrita&&pareceDireccion(escrita[1])?escrita[1]:(esperaDir&&!afirma&&!misma&&!ventana&&!lin&&!fecha&&pareceDireccion(mensaje)?mensaje:null);
      if(esperaDir&&!afirma&&!misma&&!candidata&&!ventana&&!lin&&!fecha&&mensaje.trim().length>=3){
        notas.length=0;return responder('No logro identificar esa dirección. Escríbela completa, con calle o avenida, número y distrito.');
      }
      if(candidata&&!misma){
        const dirTxt=candidata.trim().replace(/[.!]+$/,'');
        const r=correr('cambiar_destino',{caso:c.id,direccion:dirTxt});if(!r.ok)return fallo(r);
        correr('confirmar_item',{caso:c.id,item:'direccion'});nota(`entrega en ${dirTxt}`);solo=`Listo, entregaremos en ${dirTxt}.`;c=caso();if(c)c.pregunta=null;
      }else if(quiereOtra&&!misma){
        c.pregunta=['direccion_nueva'];pregunta='Claro. ¿Cuál es la dirección de entrega? Márcala en el mapa (botón «📍 Elegir en el mapa») o escríbela completa (calle, número y distrito).';sug=['📍 Elegir en el mapa'];hecho=true;
      }else if(misma||(afirma&&(c.pregunta||[]).includes('direccion')&&!cambioCotizacion)){
        if(!c.confirmado?.direccion||!c.destino?.confirmada){const r=correr('confirmar_item',{caso:c.id,item:'direccion'});if(!r.ok)return fallo(r);}
        if(misma)nota('misma dirección de entrega');
      }
    }
    // f) alternativa de entrega
    c=caso();
    if(c.opciones?.length&&!c.aceptacion){
      const listas=c.opciones.filter(o=>o.aprobada);
      const letra=m.match(/\b(?:opcion|alternativa)\s*([abc])\b/)||m.match(/^(?:la |quiero la )?([abc])[.!)]?$/);
      const porTipo=/\b(dos entregas|dos partes|por partes)\b/.test(m)?'PARCIAL':/\b(todo junto|una sola entrega|todas juntas|todo despues)\b/.test(m)?'COMPLETA_DESPUES':/\bsolo (lo disponible|las? \d+|lo que (hay|tienen))\b/.test(m)?'SOLO_STOCK':null;
      let elegida=letra?listas.find(o=>o.id===letra[1].toUpperCase()):porTipo?listas.find(o=>o.tipo===porTipo):null;
      if(!elegida&&afirma&&listas.length===1&&(c.pregunta||[]).includes('opcion')&&!cambioCotizacion)elegida=listas[0];
      if(letra&&!elegida){notas.push('esa opción no está disponible');hecho=true;}
      if(elegida){
        const r=correr('aceptar_alternativa',{caso:c.id,opcion:elegida.id});
        if(!r.ok)return fallo(r);
        nota(`entrega ${elegida.id}`);
      }
    }
    // g) «sí» o «todo bien» confirma solo lo que se acababa de preguntar (nunca lo que no se preguntó)
    c=caso();
    if(afirma&&!cambioCotizacion&&!nuevo){
      const preguntados=(c.pregunta||[]).filter(x=>['ventana','direccion','pago','precio'].includes(x)&&!c.confirmado?.[x]);
      for(const it of preguntados){correr('confirmar_item',{caso:c.id,item:it});hecho=true;}
    }
    // h) registrar: solo cuando ya está todo confirmado
    c=caso();
    // h) registrar: solo con un resumen final presentado ANTES, sin cambios desde entonces, y una aceptación limpia en este mensaje.
    const pideRegistro=/\b(registr\w+ (el |mi )?pedido|haz (el |mi )?pedido|genera (el |mi )?pedido|regist\w+lo)\b/.test(m);
    const acepta=(afirma||pideRegistro&&!mixto&&!niega)&&!pregunta;
    if(resumenPrevio&&acepta&&!hecho&&firmaNegociacion(s,caso())===caso().resumenFinal.firma){
      const rc=correr('confirmar_final',{caso:c.id});
      if(!rc.ok)return fallo(rc);
      const r=correr('enviar_solicitud',{caso:c.id});
      if(!r.ok)return responder(r.error);
      if(r.pendiente)return responder('El sistema no responde en este momento. Tu solicitud queda pendiente con el mismo número y se reintentará; todavía no está confirmada.');
      return resultadoSolicitud(r.resultado);
    }
    if(pideRegistro&&!notas.length&&!resumenPrevio){
      // Pidió registrar sin haber visto el resumen: se le presenta primero (o se le pide lo que falta).
      return siguiente(faltaConfirmar(c).length?'Antes de registrar el pedido necesito tu confirmación.':'');
    }
    if(!hecho&&!notas.length)return null;
    const intro=notas.length?(notas.length===1&&solo?solo:`Anotado: ${notas.join('; ')}.`):'';
    if(pregunta)return responder(intro?`${intro}\n\n${pregunta}`:pregunta,{sugerencias:sug});
    return siguiente(intro);
  };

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

  // 1b. Abonos a facturas a crédito: «quiero abonar», «abono 1500», «pago S/ 2,000 de mi factura». Cada abono se registra y baja el saldo.
  {
    const idc=clienteActivo(s),abiertas=s.cxc.filter(f=>f.cliente===idc&&!f.anticipo&&f.saldo>0).sort((a,b)=>a.vence.localeCompare(b.vence));
    const pideAbono=/\babon\w*\b|\bpag\w* (de |a )?(mi |la )?(factura|deuda)\b|\bquiero pagar\b/.test(m)&&!/\b(contado|credito|anticipo)\b/.test(m);
    const esperando=s.chatPendiente?.tipo==='ABONO';
    const montoTxt=m.match(/(?:s\/\.?\s*)?(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)/);
    const monto=montoTxt?Number(montoTxt[1].replace(/[.,](?=\d{3}\b)/g,'').replace(',','.')):null;
    if((pideAbono||esperando&&monto)&&abiertas.length&&!(c&&!c.pedido&&(c.pregunta||[]).includes('abono'))){
      const deuda=Math.round(abiertas.reduce((t,f)=>t+f.saldo,0)*100)/100,f0=abiertas[0];
      if(!monto){s.chatPendiente={tipo:'ABONO'};return responder(`Claro. Tu saldo a crédito es ${soles(deuda)}; la factura más próxima es ${f0.id}, que vence el ${dia(f0.vence)} (saldo ${soles(f0.saldo)}). ¿Cuánto deseas abonar?`,{sugerencias:[`Abonar ${soles(f0.saldo)}`]});}
      delete s.chatPendiente;
      const r=correr('abonar',{cliente:idc,monto});
      if(!r.ok)return responder(r.error);
      const q=r.resultado,pend=s.cxc.filter(f=>f.cliente===idc&&!f.anticipo&&f.saldo>0).sort((a,b)=>a.vence.localeCompare(b.vence));
      return responder(`Registré tu abono de ${soles(monto)}: ${q.aplicados.map(a=>`${a.factura} queda con saldo ${soles(a.saldo)}`).join('; ')}.\n\n${q.deuda>0?`Tu saldo total es ${soles(q.deuda)}; la próxima factura vence el ${dia(pend[0].vence)}. Puedes seguir abonando cuando quieras; te recordaremos antes del vencimiento.`:'¡Tu crédito quedó pagado por completo! Gracias.'}`,{porque:'Cada abono se aplica a la factura más antigua y queda registrado en banco y en tu historial.'});
    }
    if(esperando&&!monto)delete s.chatPendiente;
  }

  // 2. Un atraso por incidente espera su respuesta: acepta, no acepta (y le propongo otra salida) o pide su propia fecha.
  const inc=c?.incidentes?.find(i=>i.estado==='POR_CLIENTE');
  if(inc){
    const o=opcionActual(inc);
    if(fecha&&!afirma){
      const r=correr('responder_propuesta',{caso:c.id,incidente:inc.id,fecha});
      if(!r.ok)return responder(r.error);
      const n=r.resultado;
      return responder(`Consulté con Transporte: puedo entregarlo el ${dia(n.fecha)}${n.transporte.origen==='PROPIO'?' con uno de nuestros camiones':' con un camión externo que contratamos nosotros'}. ¿Lo dejamos así?`,{sugerencias:['Sí, así está bien','No']});
    }
    if(afirma||niega){
      const r=correr('responder_propuesta',{caso:c.id,incidente:inc.id,acepta:afirma});
      if(!r.ok)return responder(r.error);
      c=caso();const nuevo=c?.incidentes?.find(i=>i.id===inc.id);
      if(afirma)return responder(o.tipo==='ESPERAR'?`Gracias. El camión llegará a las ${o.eta}; seguimos pendientes de su avance y te aviso cualquier cambio.`
        :o.tipo==='ANULAR'?'Listo, cancelé esa entrega y no se te cobra. Si quieres reprogramarla más adelante, solo dímelo.'
        :`Listo, quedó para el ${dia(o.fecha)}${o.ventana?` a primera hora (${horario(o.ventana)})`:''}. Preparamos la carga de nuevo y te aviso cuando salga.`,{porque:'El atraso solo se aplica cuando el cliente lo acepta.'});
      const sig=opcionActual(nuevo);
      return responder(`Entiendo, busquemos otra salida. ${sig.titulo}. ${sig.detalle||''}\n\n¿Te sirve? Si prefieres otro día, dímelo y lo verifico con Transporte.`.replace(/\s+\n/g,'\n'),{sugerencias:['Sí, me sirve','No, otra opción']});
    }
  }

  // 3. Un cambio de fecha propuesto por la operación espera su respuesta.
  const cambio=c?.cambios?.find(x=>x.estado==='POR_CLIENTE');
  if(cambio&&(afirma||niega)){
    const r=correr('responder_cambio',{caso:c.id,cambio:cambio.id,acepta:afirma});
    if(!r.ok)return responder(r.error);
    c=caso();const otro=c?.cambios?.find(x=>x.estado==='POR_CLIENTE');
    if(afirma)return responder(`Listo, la entrega ${cambio.entrega} quedó para el ${dia(cambio.fechaNueva)}.`);
    return responder(otro?`Entiendo. Entonces te propongo pasar la entrega ${otro.entrega} del ${dia(otro.fechaActual)} al ${dia(otro.fechaNueva)}. ¿Te sirve?`:'Entendido. No despacho nada distinto de lo acordado; seguimos buscando una fecha que te acomode.');
  }

  if(ubicacion&&c?.pedido){
    const n0=s.eventos.length;
    const r=correr('cambiar_destino',{caso:c.id,direccion:ubicacion.direccion,punto:ubicacion.punto});
    if(!r.ok)return responder(r.error,{porque:r.regla});
    const mov=s.eventos.slice(n0).filter(e=>e.agente==='A5'&&/sigue en|pasa de/.test(e.titulo||'')).map(e=>e.titulo.replace(/^La entrega (\d+)/,'La entrega $1'));
    return responder(`Listo, cambié el lugar de entrega de tu pedido ${c.pedido.id} a ${ubicacion.direccion} (ubicación del mapa: ${caso()?.destino?.mapa||''}).\n\nTransporte recalculó la ruta${mov.length?`: ${mov.map(x=>x.replace(/ con la nueva dirección| por la nueva dirección/,'')).join('; ')}`:''}. Tu horario de recepción no cambia.`,{porque:'El TMS vuelve a elegir el camión con pedidos más cercano a la nueva ubicación; si no hay uno mejor, se mantiene el mismo.'});
  }
  const rd=decisiones();
  if(rd)return rd;
  // «Sí, pero…»: no se confirma nada; se pregunta qué es lo que no le conviene.
  if(mixto&&c&&!c.pedido&&(c.pregunta||[]).length){
    const punto={opcion:'la entrega',ventana:'el horario',direccion:'la dirección',pago:'la forma de pago',precio:'el precio',final:'alguna de las condiciones'}[c.pregunta[0]]||'esa condición';
    return responder(`Entiendo que no estás del todo conforme, así que no confirmo nada todavía. ¿Qué te gustaría cambiar en ${punto}?`);
  }

  // 4. A qué se aplica el horario que el cliente pidió.
  const pend=s.chatPendiente;
  if(pend?.tipo==='VENTANA'&&c){
    const a=ambito.ambito||(/\b(todos|siempre|cualquier)\b/.test(m)?'SIEMPRE':/\b(este|solo|solamente)\b/.test(m)||afirma?'PEDIDO':null);
    if(a){
      const r=correr('cambiar_ventana',{caso:c.id,ambito:a,entrega:ambito.entrega_n||pend.entrega,desde:pend.desde,hasta:pend.hasta});
      delete s.chatPendiente;
      if(!r.ok)return responder(r.error);
      return siguiente(`Listo, te recibimos ${horario({desde:pend.desde,hasta:pend.hasta})} para ${r.resultado.alcance}.`);
    }
    if(!ventana&&!pend.reintento){pend.reintento=true;return responder('¿Ese horario lo aplico a todos tus pedidos, solo a este pedido o a una entrega en particular?',{sugerencias:['A todos mis pedidos','Solo a este pedido']});}
    if(!ventana)delete s.chatPendiente;
  }

  // 5. Elegir alternativa de entrega.
  if(c&&!c.pedido&&c.opciones?.length){
    const listas=c.opciones.filter(o=>o.aprobada);
    const letra=m.match(/\b(?:opcion|alternativa)\s*([abc])\b/)||m.match(/^(?:la |quiero la )?([abc])[.!)]?$/);
    const porTipo=/\b(dos entregas|dos partes|por partes)\b/.test(m)?'PARCIAL':/\b(todo junto|una sola entrega|todas juntas|todo despues)\b/.test(m)?'COMPLETA_DESPUES':/\bsolo (lo disponible|las? \d+|lo que (hay|tienen))\b/.test(m)?'SOLO_STOCK':null;
    let elegida=letra?listas.find(o=>o.id===letra[1].toUpperCase()):porTipo?listas.find(o=>o.tipo===porTipo):null;
    if(!elegida&&afirma&&!c.aceptacion&&listas.length===1&&(c.pregunta||[]).includes('opcion'))elegida=listas[0];
    if(letra&&!elegida)return siguiente('Esa opción no está disponible.');
    if(elegida&&!c.aceptacion){
      const r=correr('aceptar_alternativa',{caso:c.id,opcion:elegida.id});
      if(!r.ok)return responder(r.error);
      return siguiente(variante(s,['Anotado.','Perfecto, esa será la entrega.']));
    }
  }

  // 5b. Si ninguna alternativa le sirve, no se le dice que no: se le pregunta qué día le conviene y se busca lo más cercano.
  if(c&&!c.pedido&&c.opciones?.length&&!c.aceptacion&&(niega||/\b(otra|otro) (fecha|dia|hora)\b/.test(m))&&!fecha&&!lineasDe(mensaje,turno,s.chatPendiente)){
    const fechas=[...new Set(c.opciones.filter(o=>o.aprobada).flatMap(o=>o.entregas.map(e=>e.fecha)))].sort();
    return responder(`Claro, busquemos otra salida. ¿Para qué día te conviene? Verifico con Planeamiento y Transporte la fecha más cercana a la que me digas; también puedo ver otro horario ese mismo día.`,{sugerencias:fechas.slice(0,3).map(f=>`Para el ${enPalabras(f)}`),porque:'El agente no rechaza: ajusta producción, horas y horario hasta encontrar la fecha más cercana posible.'});
  }

  // 6. Horario de recepción pedido por el cliente.
  if(ventana&&c&&(!c.pedido||c.entregas?.some(e=>['PENDIENTE','PREPARADA','GUIA'].includes(e.estado)))&&!lineasDe(mensaje,turno,s.chatPendiente)){
    const e=entregasPlan(s,c);
    const a=ambito.ambito;
    if(a&&(a!=='ENTREGA'||ambito.entrega_n)){
      const r=correr('cambiar_ventana',{caso:c.id,ambito:a,entrega:ambito.entrega_n,desde:ventana.desde,hasta:ventana.hasta});
      if(!r.ok)return responder(r.error);
      return c.pedido?responder(`Listo, te recibimos ${horario(ventana)} para ${r.resultado.alcance}.`):siguiente(`Listo, te recibimos ${horario(ventana)} para ${r.resultado.alcance}.`);
    }
    s.chatPendiente={tipo:'VENTANA',...ventana};
    return responder(e.length>1?`Anoto ${horario(ventana)}. Como tienes ${e.length} entregas: ¿lo aplico a todos tus pedidos, solo a este pedido, o a una entrega en particular (dime cuál)?`
      :`Anoto ${horario(ventana)}. ¿Lo aplico a todos tus pedidos o solo a este?`,{sugerencias:['A todos mis pedidos','Solo a este pedido']});
  }

  // 7. Confirmar el pedido: nunca en el mismo mensaje que confirma la última condición.
  {
    const pideRegistro=/\b(registr\w+ (el |mi )?pedido|haz (el |mi )?pedido|genera (el |mi )?pedido|regist\w+lo)\b/.test(m);
    if(c&&!c.pedido&&(resumenPrevio&&(afirma||pideRegistro&&!mixto&&!niega)&&firmaNegociacion(s,c)===c.resumenFinal?.firma)){
      const rc=correr('confirmar_final',{caso:c.id});
      if(!rc.ok)return responder(rc.error);
      const r=correr('enviar_solicitud',{caso:c.id});
      if(!r.ok)return responder(r.error);
      if(r.pendiente)return responder('El sistema no responde en este momento. Tu solicitud queda pendiente con el mismo número y se reintentará; todavía no está confirmada.');
      return resultadoSolicitud(r.resultado);
    }
    if(c&&!c.pedido&&resumenPrevio&&niega)return responder('De acuerdo, no registro nada todavía. Dime qué quieres cambiar: las cajas, la fecha, el horario, la dirección, la forma de pago o el precio.',{sugerencias:['Cambiar la fecha','Cambiar el horario','Pedir descuento']});
    if(c&&!c.pedido&&(pideRegistro||afirma&&(c.pregunta||[]).includes('final'))){
      const listas=(c.opciones||[]).filter(o=>o.aprobada);
      if(!c.aceptacion&&listas.length===1&&listas[0].tipo==='COMPLETA'&&pideRegistro)correr('aceptar_alternativa',{caso:c.id,opcion:listas[0].id});
      c=caso();
      const falta=faltaConfirmar(c);
      if(falta.length){
        const preguntados=(c.pregunta||[]).filter(x=>['ventana','direccion','pago','precio'].includes(x));
        if(afirma&&preguntados.length&&!falta.includes('opcion')){for(const it of preguntados)correr('confirmar_item',{caso:c.id,item:it});return siguiente('');}
        return siguiente(falta.includes('opcion')?'':'Antes de registrar el pedido necesito tu confirmación.');
      }
      return siguiente('');   // todo confirmado: se presenta el resumen final y se espera la aceptación en un mensaje aparte
    }
  }
  function resultadoSolicitud(res){
    c=caso();
    const porque='El ERP revisa cliente y cotización, descuento y margen, crédito y disponibilidad reservada antes de crear el pedido.';
    if(res.codigo==='ACEPTADA'){
      if(c)c.pregunta=null;
      return responder(`¡Listo! Registré tu pedido ${c.pedido.id}.\n\n${precioTexto(s,c)}\n${entregasTexto(s,c)}\n• Lugar de entrega: ${direccionDe(s,c)}\n${pagoTexto(s,c)}\n\nDesde aquí puedes seguir cómo avanza: preparación, salida del camión, entrega y pago. Si algo se retrasa, te aviso y te propongo cómo resolverlo.`,{porque});
    }
    if(res.codigo==='ABONO_REQUERIDO'){
      if(c)c.pregunta=['abono'];
      return responder(`Para pedir a crédito primero debes abonar ${soles(res.abono)} a tu deuda actual: tu pedido pasa la línea disponible. Con ese abono solo queda pendiente el crédito del pedido, que pagas después de la entrega. ¿Registro el abono ahora?`,{sugerencias:['Sí, abona ahora','Mejor pago al contado'],porque});
    }
    if(res.codigo==='APROBACION_REQUERIDA')return responder(`Tu descuento todavía se está validando (${res.responsable}). Te aviso apenas esté listo, plazo ${dia(res.plazo)}.`,{porque});
    if(res.codigo==='PROMESA_ALTERNATIVA'){if(c)c.aceptacion=null;return siguiente('La disponibilidad cambió desde que cotizamos; recalculé las alternativas.');}
    if(res.codigo==='CASO_ATENCION')return responder(`No puedo prometer ese pedido todavía. Quedó en atención personal con ${res.responsable}, plazo ${dia(res.plazo)}.`,{porque});
    return siguiente(/acepta una alternativa/i.test(res.causa)?'Antes de registrar, elige cómo quieres recibirlo.':`No se pudo registrar: ${res.causa}`);
  }
  if(c&&!c.pedido&&(c.pregunta||[]).includes('abono')&&(afirma||/\bpag\w+ (el )?abono\b/.test(m))){
    const r=correr('pagar_abono',{caso:c.id});
    if(!r.ok)return responder(r.error);
    return resultadoSolicitud(r.resultado||r.estado&&{codigo:'ACEPTADA'});
  }

  // 7b. Lugar de entrega: el cliente lo confirma o da otra dirección (antes de que salga el camión).
  if(c&&!c.pedido||c?.pedido&&c.entregas?.some(e=>['PENDIENTE','PREPARADA','GUIA'].includes(e.estado))){
    const esperaDir=(c.pregunta||[]).includes('direccion_nueva');
    const escrita=mensaje.match(/(?:mi |la |nueva )?direcci[oó]n(?: de entrega)?(?: nueva)?(?: es| será| sera| :|:)?\s+(.{8,})$/i)||mensaje.match(/\b(?:entr[eé]ga(?:lo|la|los|las)?|env[ií]a(?:lo|la|los|las)?|ll[eé]va(?:lo|la|los|las)?|m[aá]nda(?:lo|la|los|las)?) (?:en|a) (?!la direcci)(.{8,})$/i);
    const quiereCambiar=/\b(cambi\w+|otra|distint\w+|nueva) (la )?(direccion|ubicacion|lugar)\b|\bentrega\w* en otro (lugar|sitio)\b/.test(m);
    const candidata=escrita&&pareceDireccion(escrita[1])?escrita[1]:(esperaDir&&!afirma&&pareceDireccion(mensaje)?mensaje:null);
    if(esperaDir&&!afirma&&!candidata&&mensaje.trim().length>=3&&!dirHabitual(m))return responder('No logro identificar esa dirección. Escríbela completa, con calle o avenida, número y distrito.');
    if(candidata&&!dirHabitual(m)){
      const dirTxt=candidata.trim().replace(/[.!]+$/,'');
      const r=correr('cambiar_destino',{caso:c.id,direccion:dirTxt});if(!r.ok)return responder(r.error);
      correr('confirmar_item',{caso:c.id,item:'direccion'});
      return c.pedido?responder(`Listo, entregaremos en ${dirTxt}. Transporte revisa que la ruta y el horario se mantengan.`):siguiente(`Listo, entregaremos en ${dirTxt}.`);
    }
    if(quiereCambiar){c.pregunta=['direccion_nueva'];return responder('Claro. ¿Cuál es la dirección de entrega? Escríbela completa (calle, número y distrito).');}
    if(!c.pedido&&((c.pregunta||[]).includes('direccion')&&afirma&&!/\btodo (bien|conforme|correcto|ok)\b/.test(m)||dirHabitual(m)&&!mixto)){
      const r=correr('confirmar_item',{caso:c.id,item:'direccion'});if(!r.ok)return responder(r.error);
      return siguiente('');
    }
  }

  // 8. Forma de pago y descuento sobre la cotización abierta.
  const modalidad=turno.modalidad||(/\bcontado\b/.test(m)?'CONTADO':/\banticipo\b/.test(m)?'ANTICIPO':/\ba credito\b|\bcon credito\b|\bpago a credito\b/.test(m)?'CREDITO':null);
  const descuento=typeof turno.descuento_pct==='number'?turno.descuento_pct:null;
  const pideDescuento=descuento===null&&!afirma&&!niega&&/\b(descuentos?|rebaja|rebajas|mas barato|mejor precio)\b/.test(m)&&!/\b(cuanto|cual) (descuento )?(tengo|fue|es)\b/.test(m);
  const lineas=lineasDe(mensaje,turno,s.chatPendiente);

  // 9. Cambio de fecha de un pedido ya registrado.
  if(c?.pedido&&fecha&&!lineas&&!s.chatPendiente&&/\b(cambi\w+|reprogram\w+|mover|mejor|otro dia|otra fecha|para el)\b/.test(m)){
    const pendientes=c.entregas.filter(e=>['PENDIENTE','PREPARADA','GUIA'].includes(e.estado));
    if(!pendientes.length)return responder('Las entregas de este pedido ya salieron; no puedo cambiar su fecha.');
    const numero=m.match(/\bentrega\s*(\d)\b/)||(ambito.entrega_n?[0,String(ambito.entrega_n)]:null);
    if(!numero&&pendientes.length>1)return responder(`¿Qué entrega quieres mover al ${dia(fecha)}?\n`+pendientes.map(x=>`• Entrega ${x.n}: ${lineasTexto(s,x.lineas)} el ${dia(x.fecha)}`).join('\n'),
      {sugerencias:pendientes.map(x=>`Mover la entrega ${x.n} al ${enPalabras(fecha)}`)});
    const e=numero?pendientes.find(x=>x.n===Number(numero[1])):pendientes[0];
    if(!e)return responder('No encuentro esa entrega pendiente.');
    const r=correr('solicitar_cambio',{caso:c.id,entrega:e.n,fecha});
    if(!r.ok)return responder(r.error,{porque:r.regla});
    c=caso();
    const cb=c.cambios.filter(x=>x.entrega===e.n).at(-1);
    if(cb?.estado==='APLICADO')return responder(`Listo: moví la entrega ${e.n} al ${dia(cb.fechaNueva)}. Verifiqué que haya producto, capacidad y que Calidad libere a tiempo.`,{porque:'Un cambio solo se acepta si hay cobertura verificada.'});
    return responder(`No puedo mover la entrega ${e.n} al ${dia(fecha)} con cobertura verificada, así que se mantiene el ${dia(e.fecha)}. Si quieres, te propongo otra fecha.`,{porque:'Sin cobertura verificada no se cambia un compromiso.'});
  }
  if(c?.pedido&&(descuento!==null||pideDescuento||modalidad&&/\b(cambi\w+|mejor|pagar)\b/.test(m)))return responder('Tu pedido ya está registrado: el precio y la forma de pago no se modifican desde el chat. Si necesitas revisarlo, te paso con una persona.',{sugerencias:['Quiero hablar con una persona'],porque:'Pedido confirmado no se edita.'});

  const preguntaPago=/\?|^(cuanto|cual|que|como|puedo|tengo)\b/.test(m)&&/\b(credito|linea|deuda|pagar|pago)\b/.test(m);
  if(c&&!c.pedido&&preguntaPago&&!lineas){
    const x=exposicion(s,c.cliente,c.id);
    return responder(`Tu línea de crédito es de ${soles(x.linea)}; hoy tienes ${soles(x.disponible)} disponibles (deuda abierta ${soles(x.deuda)}). ${pagoTexto(s,c)}`,{sugerencias:['Pago a crédito','Pago al contado']});
  }
  if(c&&!c.pedido&&!lineas&&!s.chatPendiente?.producto){
    if(modalidad){
      if(modalidad!==c.pago){const r=correr('cambiar_pago',{caso:c.id,pago:modalidad});if(!r.ok)return responder(r.error);}
      const r2=correr('confirmar_item',{caso:c.id,item:'pago'});if(!r2.ok)return responder(r2.error);
      return siguiente(`Forma de pago: ${PAGO[modalidad]}.`);
    }
    if(descuento!==null||pideDescuento){
      const r=correr('pedir_descuento',{caso:c.id,porcentaje:descuento});
      if(!r.ok)return responder(r.error);
      return siguiente(descuento!==null?`Anoté que pides ${descuento} % de descuento.`:'Anoté tu pedido de descuento.');
    }
    if(/\bactualiza\w*|nueva version\b/.test(m)){const r=recotizar(c,{});return r.ok?siguiente('Cotización actualizada.'):responder(r.error);}
    if(fecha&&fecha!==c.fechaSolicitada){
      const r=correr('cambiar_cantidad',{caso:c.id,lineas:s.chatPendiente?.lineas||c.lineas,fecha});
      if(!r.ok)return responder(r.error,{porque:r.regla});
      delete s.chatPendiente;
      const hh=horaSuelta(m),hor=horarioEntrega(fecha);let nota='';
      if(hh){
        if(!hor)nota=' Ese día no hay entregas; te propongo el día hábil más cercano.';
        else if(hh<hor.desde||hh>=hor.hasta)nota=` Ese día entregamos de ${hor.desde} a ${hor.hasta}; elige una hora dentro de ese horario.`;
        else{const fin=Math.min(Number(hh.slice(0,2))+2,Number(hor.hasta.slice(0,2)));correr('cambiar_ventana',{caso:c.id,ambito:'PEDIDO',desde:hh,hasta:`${String(fin).padStart(2,'0')}:${hh.slice(3)}`});nota=` Te recibimos desde las ${hh}.`;}
      }
      return siguiente(`Cambié la fecha solicitada al ${dia(fecha)}.${nota}`);
    }
    // «Sí / todo bien» confirma los puntos que se acaban de preguntar.
    const preguntados=(c.pregunta||[]).filter(x=>['ventana','direccion','pago','precio'].includes(x));
    if(afirma&&preguntados.length){
      for(const it of preguntados)correr('confirmar_item',{caso:c.id,item:it});
      return siguiente('');
    }
    if(afirma&&!preguntados.length&&!(c.pregunta||[]).length)return siguiente('');
    if(niega&&preguntados.length)return responder('Dime qué quieres cambiar: el horario de recepción, la forma de pago, el descuento, las cajas o la fecha.',{sugerencias:['Cambiar el horario','Pedir más descuento','Cambiar la fecha']});
  }

  // 10. Pedido nuevo o cambio de cantidades.
  // El cliente puede adelantar condiciones (pago, horario, dirección habitual) antes de que exista la cotización: quedan anotadas y se aplican al crearla.
  const adelanto=(modalidad||ventana||dirHabitual(m))&&!c&&!lineas&&(!s.chatPendiente||s.chatPendiente.tipo!=='VENTANA');
  if(lineas||s.chatPendiente&&s.chatPendiente.tipo!=='VENTANA'&&(fecha||turno.producto||turno.cantidad||modalidad||ventana||dirHabitual(m))||adelanto){
    const previo=s.chatPendiente&&s.chatPendiente.tipo!=='VENTANA'?s.chatPendiente:{};
    const pedido={lineas:lineas||previo.lineas||null,fecha:fecha||previo.fecha||null,descuento:descuento??previo.descuento??0,pago:modalidad||previo.pago||'CREDITO',producto:turno.producto||previo.producto||null,
      pagoExplicito:!!modalidad||!!previo.pagoExplicito,dirHabitual:dirHabitual(m)||!!previo.dirHabitual,ventana:ventana||previo.ventana||null};
    if(adelanto||(!c&&!lineas&&!fecha&&!turno.producto&&!turno.cantidad&&(modalidad||ventana||dirHabitual(m)))){
      s.chatPendiente=pedido;
      const anotado=[modalidad?`pago ${PAGO[modalidad]}`:null,ventana?`horario ${horario(ventana)}`:null,dirHabitual(m)?'dirección habitual':null].filter(Boolean).join(', ');
      return responder(`Perfecto, queda anotado: ${anotado}. ${pedido.lineas?'¿Para qué día necesitas la entrega?':'¿Qué leche necesitas, cuántas cajas y para qué día?'}`,{porque:'Las condiciones se conservan aunque se den antes de la cotización.'});
    }
    if(c?.pedido&&lineas&&/\b(ademas|anade|agrega|aumenta|suma|modifica|cambia|al (mismo )?pedido)\b/.test(m)){
      const r=correr('reclamo',{caso:c.id,tema:'OTRO',detalle:`Cambio al pedido registrado: ${mensaje.slice(0,250)}`});
      return responder(`El pedido ${c.pedido.id} ya está registrado y no lo modifico. Pasé tu solicitud a ${r.ok?r.resultado.responsable:'un ejecutivo'}.`,{porque:'Pedido confirmado no se edita.'});
    }
    if(c?.pedido)c=null;
    if(c&&!c.pedido&&lineas){
      const suma_=/\b(ademas|anade|agrega|tambien|suma)\b/.test(m);
      const mapa=new Map(c.lineas.map(l=>[l.producto,l.cajas]));
      for(const l of lineas)mapa.set(l.producto,suma_?(mapa.get(l.producto)||0)+l.cajas:l.cajas);
      const nuevas=suma_?[...mapa].map(([producto,cajas])=>({producto,cajas})):lineas;
      const r=correr('cambiar_cantidad',{caso:c.id,lineas:nuevas,fecha:fecha||undefined});
      if(!r.ok){if(fecha)s.chatPendiente={lineas:nuevas,descuento,pago:modalidad};return responder(r.error,{porque:r.regla});}
      delete s.chatPendiente;
      if(descuento!==null)correr('pedir_descuento',{caso:c.id,porcentaje:descuento});
      const cc=caso();if(cc)cc.vista=null;
      return siguiente('Actualicé tu cotización y volví a revisar la disponibilidad.');
    }
    if(!pedido.lineas){s.chatPendiente=pedido;return responder(`¿Cuántas cajas de ${pedido.producto?nombre(s,pedido.producto):'qué leche'} necesitas?`);}
    if(!pedido.fecha){s.chatPendiente=pedido;return responder(`Anoté ${lineasTexto(s,pedido.lineas)}. ¿Para qué día lo necesitas?`,{sugerencias:[`Para el ${enPalabras(siguienteHabil(sumarDias(s.hoy,3)))}`],porque:'Sin fecha no se puede calcular disponibilidad ni prometer.'});}
    const r=correr('nuevo_pedido',{cliente:clienteActivo(s),lineas:pedido.lineas,fecha:pedido.fecha,descuento:pedido.descuento,pago:pedido.pago,canal:'Chat'});
    if(!r.ok){s.chatPendiente={...pedido,fecha:null};return responder(r.error,{porque:r.regla});}
    if(r.pendiente)return responder('El sistema no responde. Tu solicitud quedó pendiente y se reintentará.');
    delete s.chatPendiente;
    const nuevo=caso();
    if(nuevo){
      if(pedido.pagoExplicito)correr('confirmar_item',{caso:nuevo.id,item:'pago'});
      if(pedido.dirHabitual)correr('confirmar_item',{caso:nuevo.id,item:'direccion'});
      if(pedido.ventana)correr('cambiar_ventana',{caso:nuevo.id,ambito:'PEDIDO',desde:pedido.ventana.desde,hasta:pedido.ventana.hasta});
    }
    return decisiones({nuevo:true,aviso:r.resultado.aviso||''})||siguiente(r.resultado.aviso||'');
  }
  if(turno.producto&&/\b(quiero|necesito|dame|cotiza\w*|pedir|comprar)\b/.test(m)&&!c){
    s.chatPendiente={producto:turno.producto,fecha,descuento:descuento??0,pago:modalidad||'CREDITO'};
    return responder(`¿Cuántas cajas de ${nombre(s,turno.producto)} necesitas y para qué día?`);
  }

  // 11. Consultas.
  if(['precio','catalogo'].includes(turno.accion)||/\b(precio\w*|cuanto (cuesta|esta|vale)|catalogo|productos|que (leches|tienen|venden))\b/.test(m)){
    return responder('Estos son nuestros productos (precio por caja, sin IGV):\n'+s.productos.map(p=>`• ${p.nombre} — ${p.presentacion}: ${soles(p.precio)}`).join('\n'),{porque:'Precios de lista de la PC2.'});
  }
  if(c&&(turno.accion==='consultar'||/\b(estado|como va|mi pedido|mi cotizacion|factura|saldo|cuando (llega|sale)|resumen|seguimiento)\b/.test(m))){
    if(c.pedido)return responder(estadoPedido(s,c),{porque:'Se muestra lo registrado en tu pedido.'});
    return siguiente('');
  }
  if(!c&&(turno.accion==='consultar'||/\b(mi pedido|mi cotizacion|como va)\b/.test(m)))return responder('Todavía no tienes un pedido en curso. Dime qué leche necesitas, cuántas cajas y para qué día.',{sugerencias:['¿Qué productos tienen?']});

  const libre=textoLibreSeguro(turno.respuesta_libre);
  if(libre)registrar(s,{agente:'A1',nivel:'consulta',titulo:'Respuesta de conversación (texto de IA revisado)',detalle:'Se aceptó porque no afirma cifras, fechas, stock ni aprobaciones.',regla:'La IA no comunica datos del negocio por sí misma.'});
  return responder(libre||'Puedo cotizar leche UHT, evaporada o fresca, revisar fechas de entrega y darte el estado de tu pedido. ¿Qué necesitas?',{sugerencias:['¿Qué productos tienen?']});
}
