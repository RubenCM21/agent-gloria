// Conversaciones del Agente Comercial: una por cliente, con historial propio, memoria estructurada de la negociación y un estado explícito.
// Nada aquí borra por tiempo ni por navegación: solo cuatro acciones explícitas cambian una conversación (Nueva conversación,
// Nueva negociación, Cancelar cotización y Reinicio completo, que lo resuelve la API con el escenario operativo).

export const CLIENTE_POR_DEFECTO='CLI-LA-001';
const MAX_MENSAJES=400;


// ---------- Cliente activo y su conversación ----------
// Para no tocar todo el motor, el chat del cliente que se está atendiendo vive en s.chat / s.chatPendiente (s.chatDe dice de quién es);
// los demás clientes quedan guardados en s.conversaciones[id]. activar() intercambia uno por otro sin perder nada.
export const clienteActivo=s=>s.chatDe||CLIENTE_POR_DEFECTO;
export const clienteValido=(s,id)=>typeof id==='string'&&s.clientes.some(c=>c.id===id);
export const idCliente=(s,id)=>clienteValido(s,id)?id:CLIENTE_POR_DEFECTO;

export function chatDe(s,id){
  id=idCliente(s,id);
  return clienteActivo(s)===id?s.chat:(s.conversaciones?.[id]?.mensajes||[]);
}
export function pendienteDe(s,id){
  id=idCliente(s,id);
  return clienteActivo(s)===id?(s.chatPendiente||null):(s.conversaciones?.[id]?.pendiente||null);
}
// Lista de mensajes donde escribir para un cliente (la activa o la guardada); sirve para avisos y respuestas de personas internas.
export function escribirChat(s,id){
  id=idCliente(s,id);
  if(clienteActivo(s)===id)return s.chat||(s.chat=[]);
  const conv=s.conversaciones||(s.conversaciones={});
  const b=conv[id]||(conv[id]={});
  return b.mensajes||(b.mensajes=[]);
}
// Clientes con los que hay una conversación (para avisarles lo que pasa en sus pedidos).
export const clientesConChat=s=>[...new Set([CLIENTE_POR_DEFECTO,clienteActivo(s),...Object.keys(s.conversaciones||{})])].filter(id=>s.clientes.some(c=>c.id===id));
export function historialDe(s,id){return (s.conversaciones?.[idCliente(s,id)]?.historial||[]).map(({mensajes,...h})=>({...h,mensajes:mensajes.length}));}

export function activar(s,id){
  id=idCliente(s,id);
  const actual=clienteActivo(s);
  if(actual===id)return s;
  const conv=s.conversaciones||(s.conversaciones={});
  conv[actual]={...(conv[actual]||{}),mensajes:s.chat||[],pendiente:s.chatPendiente||null};
  const b=conv[id]||{};
  s.chat=b.mensajes||[];s.chatPendiente=b.pendiente||null;s.chatDe=id;
  return s;
}
// El estado guardado deja siempre la conversación activa también en s.conversaciones, para que cualquier lectura la encuentre.
export function resguardar(s){
  const conv=s.conversaciones||(s.conversaciones={});
  conv[clienteActivo(s)]={...(conv[clienteActivo(s)]||{}),mensajes:s.chat||[],pendiente:s.chatPendiente||null};
  if(s.chat&&s.chat.length>MAX_MENSAJES)s.chat=s.chat.slice(-MAX_MENSAJES);
  return s;
}

// Casos del cliente que el chat puede atender: el último abierto que no se separó de la conversación.
export const casoAbierto=(s,id)=>[...s.casos].reverse().find(c=>c.cliente===idCliente(s,id)&&c.estado==='ABIERTO'&&!c.chatCerrado&&!c.origenSim)||null;

// ---------- Memoria estructurada de la negociación ----------
// Cada condición guarda su valor, su estado, quién la dijo, en qué mensaje, cuándo, su versión y si el servidor la validó.
export const ESTADOS_CONDICION=['No definida','Informada','Propuesta','En validación','Confirmada','Rechazada','Modificada','No factible','No aplica'];
export const CONDICIONES=['productos','fecha','opcion','horario','direccion','pago','precio','confirmacion_final'];

function leer(s,c){
  const cf=c.confirmado||{},q=c.cotizacion||null,n=c.negDescuento||null,pre=c.pregunta||[];
  const o=(c.opciones||[]).find(x=>x.id===c.alternativaElegida)||null;
  const hayOpciones=(c.opciones||[]).some(x=>x.aprobada);
  const sinStock=!!q&&!hayOpciones&&!!c.opciones;
  const finalVigente=!!c.resumenFinal&&!c.resumenFinal.aceptado;
  const r={};
  r.productos={valor:(c.lineas||[]).map(l=>`${l.cajas}× ${l.producto}`).join(', ')||null,estado:(c.lineas||[]).length?(q?'Confirmada':'Informada'):'No definida'};
  r.fecha={valor:c.fechaSolicitada||null,estado:!c.fechaSolicitada?'No definida':sinStock?'No factible':hayOpciones?'Propuesta':'Informada'};
  r.opcion={valor:o?o.tipo:null,estado:c.aceptacion?'Confirmada':hayOpciones?(pre.includes('opcion')?'En validación':'Propuesta'):sinStock?'No factible':'No definida'};
  const vent=c.ventanasEntrega||(c.ventana?{todas:c.ventana}:null);
  r.horario={valor:vent?JSON.stringify(vent):null,estado:cf.ventana?'Confirmada':vent?'Informada':pre.includes('ventana')?'En validación':'No definida'};
  r.direccion={valor:c.destino?.direccion||null,estado:c.destino?.confirmada?'Confirmada':pre.includes('direccion')?'En validación':c.destino?.direccion?'Informada':'No definida'};
  r.pago={valor:c.pago||null,estado:cf.pago?'Confirmada':pre.includes('pago')?'En validación':c.pago?'Informada':'No definida'};
  r.precio={valor:q?`${q.id} v${q.version}: S/ ${q.total}${q.descuento?` (${q.descuento} % de descuento)`:''}`:null,
    estado:cf.precio?'Confirmada':n?.estado==='PENDIENTE'?'En validación':n?.estado==='OFERTADO'?'Propuesta':n?.estado==='RECHAZADO'?'Rechazada':q?(pre.includes('precio')?'En validación':'Informada'):'No definida'};
  r.confirmacion_final={valor:c.confirmacionFinal?'Autorizada':finalVigente?'Resumen presentado':null,estado:c.pedido?'Confirmada':c.confirmacionFinal?'Confirmada':finalVigente?'En validación':'No definida'};
  return r;
}

// Estado explícito de la negociación (§19 de la especificación). Es una función de lo que hay guardado: no se puede forzar desde fuera.
export const ESTADOS_NEGOCIACION=['SIN_COTIZACION','NEGOCIACION_ABIERTA','CONDICIONES_PENDIENTES','RESUMEN_PRESENTADO','CONFIRMACION_FINAL','PEDIDO_REGISTRADO','CANCELADA'];
export function estadoNegociacion(s,c){
  if(!c)return 'SIN_COTIZACION';
  if(c.pedido)return 'PEDIDO_REGISTRADO';
  if(c.estado==='ANULADO'||c.cancelacion)return 'CANCELADA';
  if(c.confirmacionFinal)return 'CONFIRMACION_FINAL';
  if(c.resumenFinal&&!c.resumenFinal.aceptado)return 'RESUMEN_PRESENTADO';
  const m=c.memoria?.condiciones||leer(s,c);
  const faltan=['opcion','horario','direccion','pago','precio'].some(k=>m[k].estado!=='Confirmada');
  return c.cotizacion&&faltan&&(c.aceptacion||c.confirmado?.pago||c.confirmado?.precio||c.confirmado?.ventana||c.destino?.confirmada)?'CONDICIONES_PENDIENTES':'NEGOCIACION_ABIERTA';
}

// Actualiza c.memoria con lo que el caso dice ahora. Si una condición cambió de valor o de estado, sube su versión y guarda quién y cuándo.
// «origen» es quien provocó el cambio (cliente, agente, ejecutivo, sistema); «mensaje» es el índice del mensaje del chat que lo causó.
export function sincronizarMemoria(s,c,{origen='sistema',mensaje=null}={}){
  if(!c)return null;
  const nueva=leer(s,c),mem=c.memoria||(c.memoria={condiciones:{},estado:'NEGOCIACION_ABIERTA',transiciones:[]});
  const ts=Date.now();
  for(const k of CONDICIONES){
    const a=mem.condiciones[k],b=nueva[k];
    if(!a){mem.condiciones[k]={...b,origen,mensaje,ts,fecha:s.hoy,version:1,validada:b.estado==='Confirmada'};continue;}
    if(a.valor!==b.valor||a.estado!==b.estado){
      const modificada=a.valor!=null&&b.valor!=null&&a.valor!==b.valor&&a.estado==='Confirmada';
      mem.condiciones[k]={...b,estado:modificada&&b.estado==='Confirmada'?'Modificada':b.estado,origen,mensaje,ts,fecha:s.hoy,version:a.version+1,validada:b.estado==='Confirmada',anterior:{valor:a.valor,estado:a.estado}};
    }
  }
  const est=estadoNegociacion(s,{...c,memoria:{condiciones:mem.condiciones}});
  if(est!==mem.estado){mem.transiciones.push({de:mem.estado,a:est,fecha:s.hoy,ts,mensaje});if(mem.transiciones.length>30)mem.transiciones.shift();mem.estado=est;}
  mem.version=(mem.version||0)+(Object.values(mem.condiciones).some(x=>x.ts===ts)?1:0);
  return mem;
}
// Una condición «Modificada» se vuelve a confirmar solo cuando el cliente la confirma otra vez: mientras tanto cuenta como pendiente.
export const pendientesDeConfirmar=c=>CONDICIONES.filter(k=>k!=='confirmacion_final'&&['opcion','horario','direccion','pago','precio'].includes(k)&&c.memoria?.condiciones?.[k]?.estado!=='Confirmada');

export function vistaMemoria(s,c){
  if(!c)return {estado:'SIN_COTIZACION',condiciones:[]};
  const mem=c.memoria,ahora=leer(s,c);
  return {estado:estadoNegociacion(s,c),caso:c.id,version:mem?.version||0,
    condiciones:CONDICIONES.map(k=>({id:k,...ahora[k],...(mem?.condiciones?.[k]&&mem.condiciones[k].valor===ahora[k].valor&&mem.condiciones[k].estado===ahora[k].estado?mem.condiciones[k]:{version:(mem?.condiciones?.[k]?.version||0)+1,origen:'sistema'})})),
    transiciones:(mem?.transiciones||[]).slice(-8)};
}

