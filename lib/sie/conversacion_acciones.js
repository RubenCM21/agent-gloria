// Acciones explícitas sobre una conversación del Agente Comercial: Nueva conversación, Nueva negociación y Cancelar cotización.
// El Reinicio completo es la acción «reiniciar» de la API (vuelve al escenario operativo).
import {registrar,anularAprobaciones} from './base.js';
import {liberarReservas} from './planeamiento.js';
import {activar,idCliente,casoAbierto,resguardar,sincronizarMemoria} from './conversaciones.js';
const MAX_MENSAJES=400;
const MAX_HISTORIAL=20;

function aviso(s,texto){s.chat.push({rol:'agente',texto,fecha:s.hoy,motor:'Sistema',sugerencias:[],porque:null,eventos:[]});}
function archivar(s,id,motivo){
  const b=(s.conversaciones||(s.conversaciones={}))[id]||(s.conversaciones[id]={});
  const lista=b.historial||(b.historial=[]);
  lista.push({id:`H-${lista.length+1}`,cerrada:s.hoy,motivo,mensajes:s.chat.slice(-MAX_MENSAJES)});
  if(lista.length>MAX_HISTORIAL)lista.shift();
}
function cancelar(s,c,motivo,tipo){
  c.estado='ANULADO';
  liberarReservas(s,c.id,motivo);
  anularAprobaciones(s,c.id,['DESCUENTO','DESCUENTO_OFERTA','CREDITO','RESOLVER_CAMBIO','PROMESA'],motivo);
  if(c.cotizacion)c.cotizacion.estado='CANCELADA';
  c.cancelacion={tipo,motivo,fecha:s.hoy,ts:Date.now()};
  c.pregunta=[];
  registrar(s,{caso:c.id,agente:'A1',nivel:'rechaza',titulo:`${c.cotizacion?.id||c.id} cancelada`,detalle:`${motivo}. Se liberaron las reservas temporales; no se registró ningún pedido.`,regla:'Cancelar una cotización libera sus reservas y queda registrado.'});
  sincronizarMemoria(s,c,{origen:'cliente',mensaje:s.chat.length-1});
}

// Devuelve el estado nuevo y un texto para el cliente. No cambia nada fuera del cliente indicado.
export function gestionarConversacion(estado,{cliente,modo}){
  const s=structuredClone(estado),id=idCliente(s,cliente);
  activar(s,id);
  const c=casoAbierto(s,id);
  if(modo==='nueva_conversacion'){
    archivar(s,id,'Nueva conversación');
    s.chat=[];s.chatPendiente=null;
    aviso(s,c?`Empezamos una conversación nueva. Tu negociación ${c.cotizacion?.id||c.id} sigue abierta y no se perdió nada: dime qué quieres cambiar o escribe «resumen» para repasarla.`:'Empezamos una conversación nueva. ¿Qué te gustaría cotizar hoy: leche UHT, evaporada o fresca?');
    if(c)sincronizarMemoria(s,c,{origen:'sistema',mensaje:0});
  }else if(modo==='nueva_negociacion'){
    archivar(s,id,'Nueva negociación');
    if(c&&!c.pedido)cancelar(s,c,'El cliente inició una negociación nueva','NUEVA_NEGOCIACION');
    else if(c)c.chatCerrado=true;                       // el pedido ya registrado sigue su curso; el chat deja de apuntar a él
    s.chat=[];s.chatPendiente=null;
    aviso(s,c&&!c.pedido?`Dejé sin efecto la cotización ${c.cotizacion?.id||c.id} y empezamos una negociación nueva. ¿Qué te gustaría cotizar hoy?`:'Empezamos una negociación nueva. Tu pedido anterior sigue su curso. ¿Qué te gustaría cotizar hoy?');
  }else if(modo==='cancelar_cotizacion'){
    if(!c)aviso(s,'No tienes una cotización abierta para cancelar.');
    else if(c.pedido)aviso(s,'Tu pedido ya está registrado, así que no se cancela desde aquí. Si necesitas anularlo, escríbelo y lo revisa Jefatura Comercial.');
    else{cancelar(s,c,'El cliente canceló la cotización','CANCELADA_POR_CLIENTE');s.chatPendiente=null;aviso(s,`Cancelé la cotización ${c.cotizacion?.id||c.id}. No se registró ningún pedido y las reservas temporales quedaron libres. Cuando quieras cotizar otra vez, dime qué necesitas.`);}
  }else throw new Error('Acción de conversación desconocida.');
  resguardar(s);
  return {estado:s,respuesta:s.chat.at(-1),cliente:id};
}
