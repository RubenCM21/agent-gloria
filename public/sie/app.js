// Centro de Operaciones SIE: estado de la pantalla, navegación, acciones y hojas de decisión.
import {esc,soles,fecha,dplus,icono,datosTabla,avisar,hora} from './ui.js';
import * as V from './vistas.js';
import {animar} from './mapa.js';
import {montarEscenas,escenaViva} from './escenas.js';
import {a4Vivo} from './agentes.js';
import {visorDocumento,documentoImprimible} from './documentos.js';
import {relevantes,VERBOS,nombreCliente} from './comun.js';
import {hojaIncidencias} from './tms.js';
import {recalcularReceta} from './abastecimiento.js';
import {abrirMapaDireccion} from './mapa-direccion.js';

const $=s=>document.querySelector(s);
const el={barra:$('#barra'),cab:$('#cabecera'),main:$('#contenido'),chat:$('#chat'),hoja:$('#hoja')};

const uuid=()=>crypto.randomUUID?.()??'10000000-1000-4000-8000-100000000000'.replace(/[018]/g,c=>(+c^crypto.getRandomValues(new Uint8Array(1))[0]&15>>+c/4).toString(16));
const guardado={leer(k){try{return localStorage.getItem(k);}catch{return null;}},escribir(k,v){try{localStorage.setItem(k,v);}catch{/* navegación privada: solo dura la pestaña */}}};
const sesion=guardado.leer('sie-sesion')||uuid();guardado.escribir('sie-sesion',sesion);
const clienteGuardado=guardado.leer('sie-cliente')||null;

const S={cliente:null,v:null,ocupado:false,ultimo:null,chatAbierto:false,menu:false,vistosChat:0,ref:null,diferida:null,ultimaInterna:'#/',
  ui:{caso:null,etapa:'',genealogia:null,resumen:null,resumiendo:false,filtroAgente:'',filtroNivel:'',filtroCaso:'',todo:false,lab:{}}};

S.cliente=clienteGuardado;
const ruta=()=>{const [nombre='',param=null]=location.hash.replace(/^#\/?/,'').split('/');return {nombre:nombre||'torre',param};};
const rolVista=()=>ruta().nombre==='cliente'?'cliente':'ejecutivo';
const quien=def=>def;

// ---------- Servidor ----------
// Cada solicitud lleva un número de orden: una respuesta más antigua que otra ya aplicada (por ejemplo una consulta periódica que tardó)
// nunca pisa un estado más reciente, como un mensaje del chat que ya se había recibido.
const nuevaSecuencia=()=>(S.seq=(S.seq||0)+1);
const esVieja=d=>d?._seq!==undefined&&d._seq<(S.seqAplicada||0);
const aplicada=d=>{if(d?._seq!==undefined)S.seqAplicada=Math.max(S.seqAplicada||0,d._seq);};
async function pedir(cuerpo){
  const mi=nuevaSecuencia();
  const control=new AbortController(),reloj=setTimeout(()=>control.abort(),45000);
  try{
    const r=await fetch(cuerpo?'/api/sie':`/api/sie?rol=${rolVista()}${S.cliente?`&cliente=${encodeURIComponent(S.cliente)}`:''}`,{method:cuerpo?'POST':'GET',cache:'no-store',signal:control.signal,
      headers:{'x-demo-session':sesion,...(cuerpo?{'content-type':'application/json'}:{})},body:cuerpo?JSON.stringify(S.cliente&&!cuerpo.cliente?{...cuerpo,cliente:S.cliente}:cuerpo):undefined});
    const d=await r.json().catch(()=>({ok:false,error:`El servidor respondió ${r.status} sin datos.`}));
    d._seq=mi;
    return d;
  }catch(e){return {ok:false,error:e.name==='AbortError'?'El servidor tardó demasiado. Vuelve a intentarlo.':'No hay conexión con el servidor.'};}
  finally{clearTimeout(reloj);}
}
// Toda vista que llega fija el reloj del servidor: los camiones se mueven con esa hora, no con la de la computadora.
// La hora simulada se extrapola entre consultas con la velocidad del reloj del servidor: pausado no avanza, a ×60 corre un minuto por segundo.
function fijarRef(vista){const r=vista.reloj;S.ref={sim:vista.ahora,real:Date.now(),k:r?.corriendo?(r.minPorSeg||1)*60:0};}
S.simAhora=()=>S.ref?S.ref.sim+(Date.now()-S.ref.real)*S.ref.k:Date.now();
// La conversación se respalda en este navegador: si el servidor devolviera una sesión nueva (reinicio), el chat no desaparece en silencio:
// se sigue viendo lo escrito y un aviso explica por qué ya no está activo.
const claveChat=v=>`sie-chat-${sesion}-${v?.conversacion?.cliente||S.cliente||'CLI-LA-001'}`;
function resguardarChat(v){
  const CLAVE_CHAT=claveChat(v);
  if(v.chat?.length){guardado.escribir(CLAVE_CHAT,JSON.stringify(v.chat.slice(-60).map(({rol,texto,fecha})=>({rol,texto,fecha}))));return;}
  let previo=null;try{previo=JSON.parse(guardado.leer(CLAVE_CHAT)||'null');}catch{previo=null;}
  if(!previo?.length)return;
  const motivo=v.reinicio?.motivo?` (${v.reinicio.motivo})`:'';
  console.warn('El servidor devolvió una sesión nueva',v.reinicio);
  v.chat=[...previo,{rol:'agente',texto:`La simulación se reinició${motivo}. Lo de arriba quedó como constancia, pero ya no está activo: pídeme de nuevo tu cotización.`,fecha:v.hoy}];
}
function fijar(vista){resguardarChat(vista);fijarRef(vista);S.v=vista;}
async function cargar(){
  const d=await pedir();
  if(!d.ok){el.main.innerHTML=`<div class="falla"><h1>No se pudo abrir el centro</h1><p>${esc(d.error)}</p><button class="boton" data-recargar>Reintentar</button></div>`;return;}
  if(esVieja(d))return;aplicada(d);
  fijar(d.vista);pintar();marcarVivo();
}
// Si la respuesta vino con la vista de otro perfil, se vuelve a pedir la que corresponde a la pantalla.
async function adoptar(vista){
  if(vista&&vista.soloCliente===(rolVista()==='cliente')){fijar(vista);S.diferida=null;pintar();marcarVivo();}else await cargar();
}

// ---------- Tiempo real ----------
// Cada 4 s se pide el estado; solo se repinta si cambió (huella) y sin pisar lo que la persona está escribiendo.
const enFormulario=()=>{const a=document.activeElement;return !!a&&a.matches?.('input,textarea,select')&&!!a.closest('#contenido');};
const isoMas=(iso,n)=>new Date(Date.parse(`${iso}T00:00:00Z`)+n*86400000).toISOString().slice(0,10);
function textoReloj(){
  const v=S.v;if(!v)return {fecha:'',hora:''};
  const abs=Math.max(0,S.simAhora()/60000),dia=Math.floor(abs/1440),m=abs-dia*1440;
  const hh=String(Math.floor(m/60)).padStart(2,'0'),mm=String(Math.floor(m%60)).padStart(2,'0'),ss=String(Math.floor((m*60)%60)).padStart(2,'0');
  return {fecha:isoMas(v.d0,dia),hora:`${hh}:${mm}`,seg:ss,dia};
}
function marcarVivo(){
  const n=document.getElementById('vivo-hora');if(n)n.textContent=textoReloj().hora;
  const r=document.getElementById('reloj-hora');
  if(r&&S.v){const t=textoReloj();r.textContent=`${t.hora}${S.v.reloj?.corriendo&&(S.v.reloj.vel||60)<=60?`:${t.seg}`:''}`;const f=document.getElementById('reloj-fecha');if(f&&f.dataset.f!==t.fecha){f.dataset.f=t.fecha;f.innerHTML=`${esc(fecha(t.fecha))} <small>${esc(dplus(S.v.d0,t.fecha))}</small>`;}}
}
setInterval(marcarVivo,500);
function avisarNuevos(antes,despues){
  if(!antes?.eventos||!despues?.eventos)return;
  const vistos=new Set(antes.eventos.map(e=>e.id));
  const nuevos=relevantes(despues.eventos.filter(e=>!vistos.has(e.id)&&e.nivel!=='consulta'));
  for(const e of nuevos.slice(-3))avisar(`${e.agente}: ${e.titulo}`,['rechaza','bloquea','alerta'].includes(e.nivel)?'aviso':'info');
  if(nuevos.length>3)avisar(`Y ${nuevos.length-3} movimientos más. Están en la bitácora.`,'info');
}
// Aunque la pantalla general no cambie, el almacén sigue avanzando con el reloj: se actualizan solo sus partes vivas y el 3D, sin repintar la página.
function vivo(nueva){
  S.v.a4=nueva.a4;S.v.wms=nueva.wms;S.v.hoy=nueva.hoy;S.v.ahora=nueva.ahora;
  const r=ruta();
  if(r.nombre==='agente'&&r.param==='A4'){const n=el.main.querySelector('#a4-vivo');if(n&&!enFormulario()&&!el.hoja.open)n.innerHTML=a4Vivo(S.v,S.ui);}
  escenaViva('wms')?.actualizar(S.v,S);
}
async function sondear(){
  if(!S.v||S.ocupado||S.sondeando||document.hidden)return;
  S.sondeando=true;
  try{
    const d=await pedir();
    if(!d.ok||!d.vista||d.vista.soloCliente!==(rolVista()==='cliente')||esVieja(d))return;
    aplicada(d);
    const nueva=d.vista;
    fijarRef(nueva);S.v.reloj=nueva.reloj;
    if(nueva.huella===S.v.huella){vivo(nueva);marcarVivo();return;}
    if(S.ocupado)return;
    if(el.hoja.open||enFormulario()){S.diferida=nueva;return;}
    const antes=S.v;fijar(nueva);S.diferida=null;
    const y=window.scrollY;pintar();window.scrollTo(0,y);marcarVivo();
    avisarNuevos(antes,nueva);
  }finally{S.sondeando=false;}
}
// Lo que quedó en espera mientras se escribía se aplica al salir del campo.
document.addEventListener('focusout',()=>setTimeout(()=>{if(S.diferida&&!enFormulario()&&!el.hoja.open&&!S.ocupado){const antes=S.v,n=S.diferida;S.diferida=null;fijar(n);pintar();avisarNuevos(antes,n);}},150));
setInterval(sondear,3000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)sondear();});

function ocupar(si){S.ocupado=si;document.body.classList.toggle('ocupado',si);}

// Lleva a la pantalla donde se ve el paso del pedido de La Alameda que acaba de ocurrir (producción, almacén, transporte, finanzas).
function irAlHito(h){
  const ir=h.ir||{},clave={A2:'a2',A4:'a4',A5:'a5',A6:'agA6'}[ir.agente];
  if(clave&&ir.tab)S.ui.tab={...(S.ui.tab||{}),[clave]:ir.tab};
  if(ir.op)S.ui.a2det=ir.op;
  if(ir.viaje)S.ui.a5viaje=ir.viaje;
  avisar(`${h.paso?`${h.paso} · `:''}${h.titulo}${h.hora?` (${h.hora})`:''}. ${h.detalle||''}${h.siguiente?` Siguiente: ${h.siguiente.paso}.`:''}`,h.fin?'bien':'info');
  const destino=ir.agente?`#/agente/${ir.agente}`:null;
  if(destino&&location.hash!==destino){location.hash=destino;return;}
  pintarContenido();
  if(ir.op)setTimeout(()=>el.main.querySelector('.op-detalle')?.scrollIntoView({behavior:'smooth',block:'nearest'}),50);
}
async function accionar(accion,params={},rol='ejecutivo',{idem=uuid(),mensaje=true}={}){
  if(S.ocupado)return {ok:false,error:'Espera a que termine la operación anterior.'};
  ocupar(true);
  const antes=S.v?.eventos?.length||0;
  try{
    const d=await pedir({accion,params,rol,idem});
    if(accion!=='reiniciar'&&accion!=='sistema'&&d.vista)S.ultimo={accion,params,rol,idem};
    if(d.vista)await adoptar(d.vista);
    if(!d.ok){avisar(`${d.error}${d.regla?` (Regla: ${d.regla})`:''}`,'mal');return d;}
    if(d.pendiente||d.duplicado)avisar(d.mensaje,'aviso');
    else if(d.reintentos?.length)avisar(`${params.sistema} restablecido: se reintentó lo pendiente.`,'bien');
    else if(d.resultado?.codigo)avisar(`ERP: ${d.resultado.texto}. ${d.resultado.causa}`,d.resultado.codigo==='ACEPTADA'?'bien':'aviso');
    else if(mensaje){const nuevo=S.v?.eventos?.length>antes?S.v.eventos.at(-1):null;if(nuevo)avisar(nuevo.titulo,['rechaza','bloquea','alerta'].includes(nuevo.nivel)?'aviso':'bien');}
    for(const x of d.reintentos||[])avisar(x.ok?`${x.id} reintentada y aplicada, con el mismo identificador.`:`${x.id} reintentada y bloqueada: ${x.error}`,x.ok?'bien':'aviso');
    return d;
  }finally{ocupar(false);}
}

async function consultar(texto){
  const pregunta=String(texto||'').trim();
  if(pregunta.length<4)return avisar('Escribe una pregunta de al menos 4 letras.','aviso');
  S.ui.pregunta=pregunta;S.ui.consultando=true;pintarContenido();
  const r=await pedir({accion:'consultar',params:{pregunta},rol:'ejecutivo'});
  S.ui.consultando=false;
  if(!r.ok){pintarContenido();return avisar(r.error,'mal');}
  S.ui.consulta=r.resultado;S.ui.tab={...(S.ui.tab||{}),agA0:'asistente'};pintarContenido();
}

async function conversar(texto,extra={}){
  const mensaje=texto.trim();if(!mensaje||S.ocupado)return;
  ocupar(true);
  S.pendienteChat=mensaje;pintarChat();
  // Si el envío falla, el reintento del mismo texto reutiliza el identificador: el servidor no lo procesa dos veces.
  if(S.idemChat?.mensaje!==mensaje)S.idemChat={mensaje,id:uuid()};
  try{
    const d=await pedir({accion:'chat',params:{mensaje,idem:S.idemChat.id,...extra},rol:rolVista()});
    if(d.ok)S.idemChat=null;
    if(d.ok)aplicada(d);
    S.pendienteChat=null;
    if(!d.ok){avisar(d.error,'mal');pintarChat(mensaje);return;}
    S.ui.caso=null;
    await adoptar(d.vista);
  }finally{S.pendienteChat=null;ocupar(false);pintarChat();}
}

// ---------- Pintado ----------
const SECCIONES={torre:'Torre de control',controles:'Controles',indicadores:'Indicadores',bitacora:'Bitácora',laboratorio:'Laboratorio',guia:'Cómo probar',cliente:'Vista del cliente'};

function pintarBarra(){
  const v=S.v,r=ruta();
  const enlace=(href,activo,ic,texto,n)=>`<a href="${href}" ${activo?'aria-current="page"':''}>${ic}<span>${texto}</span>${n?`<b class="contador">${n}</b>`:''}</a>`;
  if(v.soloCliente){
    el.barra.innerHTML=`<a class="marca" href="#/cliente"><span class="marca-gloria">GLORIA<i>✿</i></span><span class="marca-sep"></span><img src="/assets/logo-bot.svg" alt=""><span>Centro SIE<small>Grupo 6</small></span></a>`;
    return;
  }
  const por=id=>{const a=v.agentes.find(x=>x.id===id);return a.controles+a.atenciones+a.tareas;};
  el.barra.innerHTML=`<a class="marca" href="#/"><span class="marca-gloria">GLORIA<i>✿</i></span><span class="marca-sep"></span><img src="/assets/logo-bot.svg" alt=""><span>Centro SIE<small>Grupo 6</small></span></a>
    <nav>
      ${enlace('#/',r.nombre==='torre',icono('torre'),'Torre de control')}
      ${enlace('#/agente/A0',r.param==='A0',`<i class="codigo">A0</i>`,'Orquestador')}
      <h2>Agentes</h2>
      ${v.agentes.filter(a=>a.id!=='A0'&&!a.modulo).map(a=>enlace(`#/agente/${a.id}`,r.param===a.id,`<i class="codigo">${a.id}</i>`,esc(a.nombre),por(a.id))).join('')}
      <h2>Control y datos</h2>
      ${enlace('#/controles',r.nombre==='controles',icono('control'),'Controles',v.aprobaciones.length)}
      ${enlace('#/indicadores',r.nombre==='indicadores',icono('indicadores'),'Indicadores')}
      ${enlace('#/bitacora',r.nombre==='bitacora',icono('bitacora'),'Bitácora')}
    </nav>
    <div class="barra-pie"><span aria-hidden="true">🥛</span><strong>GLORIA</strong><small>Demo académica · datos sintéticos</small></div>`;
}


// Estado de la API de DeepSeek: se consulta al servidor (que prueba la conexión de verdad) al abrir y cada minuto.
const IA={estado:'comprobando',motivo:''};
const IA_TEXTO={sin_clave:'No hay clave configurada en el servidor.',clave_rechazada:'DeepSeek rechazó la clave.',sin_respuesta:'DeepSeek no respondió a tiempo.',sin_conexion:'El servidor no logra conectarse con DeepSeek.',error_http:'DeepSeek respondió con un error.'};
function iaEstadoHtml(){
  const ok=IA.estado==='conectado',cmp=IA.estado==='comprobando';
  const txt=cmp?'Comprobando la API de DeepSeek…':ok?'Conectado a la API de DeepSeek':'Desconectado de la API de DeepSeek';
  return `<span id="ia-estado" class="ia-estado ${ok?'ok':cmp?'cmp':'no'}" role="status" title="${esc(ok?'La API de DeepSeek responde con la clave configurada.':cmp?'Probando la conexión.':(IA_TEXTO[IA.motivo]||'Sin conexión.')+' El chat usa las reglas locales mientras tanto.')}"><i></i>${esc(txt)}</span>`;
}
async function revisarIA(){
  try{
    const r=await fetch('/api/health?solo=deepseek',{cache:'no-store'});const d=await r.json();
    IA.estado=d?.deepseek?.ok?'conectado':'desconectado';IA.motivo=d?.deepseek?.motivo||'';
  }catch{IA.estado='desconectado';IA.motivo='sin_conexion';}
  const e=document.getElementById('ia-estado');if(e)e.outerHTML=iaEstadoHtml();
}
setInterval(revisarIA,60000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)revisarIA();});

function pintarCabecera(){
  const v=S.v,cli=v.soloCliente,r=ruta();
  const nuevos=Math.max(0,v.chat.filter(m=>m.rol==='agente').length-S.vistosChat);
  el.cab.innerHTML=`<button class="menu" data-menu aria-label="Abrir menú" aria-expanded="${S.menu}">${icono('menu')}</button>
    <span class="marca-cab"><img src="/assets/logo-bot.svg" alt="">GLORIA</span>
    <div class="alterna" role="group" aria-label="Quién mira"><a href="${S.ultimaInterna}" ${cli?'':'aria-current="page"'}>Vista interna</a><a href="#/cliente" ${cli?'aria-current="page"':''}>Vista del cliente</a></div>
    <div class="reloj">${icono('reloj')}<span class="reloj-txt"><small class="reloj-etq">Tiempo actual</small><strong id="reloj-fecha" data-f="${esc(textoReloj().fecha)}">${esc(fecha(textoReloj().fecha))} <small>${esc(dplus(v.d0,textoReloj().fecha))}</small></strong> <b id="reloj-hora" class="reloj-hora">${esc(textoReloj().hora)}</b></span>
      ${cli?'':`<button class="boton chico ${v.reloj?.corriendo?'':'suave'}" data-reloj="${v.reloj?.corriendo?'pausar':'iniciar'}" aria-pressed="${!!v.reloj?.corriendo}" title="${v.reloj?.corriendo?'Pausa el reloj: nada avanza hasta reanudar':'Pone en marcha el reloj: todos los agentes avanzan en orden'}">${icono(v.reloj?.corriendo?'pausa':'jugar')}${v.reloj?.corriendo?'Pausar':'Iniciar'}</button>
      <select class="velocidad" data-velocidad aria-label="Velocidad del reloj">${(v.reloj?.velocidades||[]).map(x=>`<option value="${x.id}" ${x.id===(v.reloj?.vel||60)?'selected':''}>${esc(x.texto)}</option>`).join('')}</select>
      <button class="boton suave chico" data-avanzar="hora" title="Avanza 1 hora de golpe, con todo lo que ocurre en ese tiempo">+1 h</button>`}
      <button class="boton suave chico" data-avanzar="dia">+1 día</button>
      ${cli?'':`<button class="boton chico" data-evento="uno" ${v.reloj?.proximo?`title="Salta a ${fecha(v.reloj.proximo.fecha)} ${v.reloj.proximo.hora}: lo siguiente que ocurre"`:'disabled title="No hay nada programado"'}>${icono('jugar')}Próximo evento</button><button class="boton suave chico" data-evento="entrega" title="Corre evento por evento hasta que el último pedido confirmado queda entregado">Hasta la entrega</button>${v.recorridoPedido?`<button class="boton chico" data-avanzar="hito" title="${esc(v.recorridoPedido.siguiente?`Pedido ${v.recorridoPedido.pedido} de La Alameda · ${v.recorridoPedido.siguiente.paso}: ${v.recorridoPedido.siguiente.titulo} (${v.recorridoPedido.siguiente.hora})`:`Pedido ${v.recorridoPedido.pedido}: ver el pago`)}">Siguiente hito <small style="color:inherit;opacity:.85">${v.recorridoPedido.siguiente?esc(v.recorridoPedido.siguiente.paso):'Pago'}</small></button>`:`<button class="boton suave chico" data-avanzar="hito" ${v.proximoHito?`title="Hasta el ${fecha(v.proximoHito)}"`:''}>Siguiente hito</button>`}<button class="boton suave chico" data-puntos title="Guardar el estado y volver a él después">Puntos${v.puntos?.length?` <small>${v.puntos.length}</small>`:''}</button>`}</div>
    <button class="boton boton-chat" data-chat="${S.chatAbierto?'cerrar':'abrir'}" aria-expanded="${S.chatAbierto}">${icono('chat')}<span>Chat<span class="largo"> del cliente</span></span>${nuevos&&!S.chatAbierto?`<b class="contador">${nuevos}</b>`:''}</button>
    <div class="cab-sim"><span class="vivo" title="Se actualiza solo cada 4 segundos"><i></i>En vivo <small id="vivo-hora">${hora(Date.now()+S.offset)}</small></span>
    <button class="boton suave chico" data-reiniciar title="Borra solo el caso de La Alameda (chat, cotización, pedido, sus OP, viajes y pagos); el resto de la operación sigue igual">Reiniciar caso Alameda</button></div>`;
  void r;
}

function mensajeChat(m,ultimo){
  const v=S.v;
  const eventos=(m.eventos||[]).map(id=>v.eventos?.find(e=>e.id===id)).filter(Boolean);
  return `<li class="msg ${m.rol}">
    <div class="burbuja">${m.persona?'<span class="persona">Respuesta de una persona</span>':''}${esc(m.texto).replace(/\n/g,'<br>')}</div>
    ${m.rol==='agente'&&!v.soloCliente&&(m.porque||eventos.length||m.motor)?`<details class="msg-porque"><summary>Por qué respondió esto</summary>
      ${m.porque?`<p>${esc(m.porque)}</p>`:''}
      ${eventos.length?`<ul>${eventos.map(e=>`<li><b>${e.agente}</b> ${esc(e.titulo)}</li>`).join('')}</ul>`:''}
      ${m.motor?`<p class="firma">${esc(m.motor)} el mensaje; las cifras salen de las reglas.</p>`:''}</details>`:''}
    ${ultimo&&m.sugerencias?.length?`<div class="sugerencias">${m.sugerencias.map(s=>s.startsWith('📍')?`<button data-mapa-dir>${esc(s)}</button>`:`<button data-decir="${esc(s)}">${esc(s)}</button>`).join('')}</div>`:''}
  </li>`;
}
const NOMBRE_CONDICION={productos:'Productos',fecha:'Fecha',opcion:'Propuesta de entrega',horario:'Horario de recepción',direccion:'Dirección',pago:'Forma de pago',precio:'Precio',confirmacion_final:'Confirmación final'};
const estadoNegociacionTexto=e=>({SIN_COTIZACION:'sin cotización',NEGOCIACION_ABIERTA:'abierta',CONDICIONES_PENDIENTES:'con condiciones por confirmar',RESUMEN_PRESENTADO:'con resumen final presentado',CONFIRMACION_FINAL:'con confirmación final',PEDIDO_REGISTRADO:'con pedido registrado',CANCELADA:'cancelada'}[e]||e);
function pintarChat(borrador){
  el.chat.hidden=!S.chatAbierto;
  document.body.classList.toggle('con-chat',S.chatAbierto);
  if(!S.chatAbierto||!S.v)return;
  const v=S.v,area0=el.chat.querySelector('textarea'),previo=area0?.value,enfocado=document.activeElement===area0&&!!area0,cursor=area0?.selectionStart;
  S.vistosChat=v.chat.filter(m=>m.rol==='agente').length;
  const lista=v.chat.length?v.chat.map((m,i)=>mensajeChat(m,i===v.chat.length-1&&!S.pendienteChat)).join(''):
    mensajeChat({rol:'agente',texto:'Hola, soy el asistente comercial. Dime qué leche necesitas, cuántas cajas y para qué día.',sugerencias:['¿Qué leches tienen y a qué precio?']},true);
  const conv=v.conversacion||{},cli=(conv.clientes||[]).find(c=>c.id===conv.cliente),neg=conv.negociacion||{};
  const hayCotizacion=!!neg.caso&&!['SIN_COTIZACION','PEDIDO_REGISTRADO','CANCELADA'].includes(neg.estado);
  el.chat.innerHTML=`<header><div><h2>Chat de ${esc(cli?.nombre||'La Alameda')}</h2><p>Tu asesor comercial te atiende aquí.</p>${iaEstadoHtml()}</div><button class="cerrar" data-chat="cerrar" aria-label="Cerrar el chat">${icono('cerrar')}</button></header>
    <div class="chat-herr">
      ${(conv.clientes||[]).length>1?`<label class="oculto" for="quien">Cliente que conversa</label>
      <select id="quien" data-cliente aria-label="Cliente que conversa">${(conv.clientes||[]).map(c=>`<option value="${esc(c.id)}" ${c.id===conv.cliente?'selected':''}>${esc(c.nombre)}</option>`).join('')}</select>`:''}
      <div class="chat-acciones" role="group" aria-label="Acciones de la conversación">
        <button class="boton suave chico" data-conv="nueva_conversacion" title="Empieza un chat limpio. La negociación abierta se conserva.">Nueva conversación</button>
        <button class="boton suave chico" data-conv="nueva_negociacion" title="Deja sin efecto la cotización abierta y empieza otra.">Nueva negociación</button>
        <button class="boton suave chico" data-conv="cancelar_cotizacion" ${hayCotizacion?'':'disabled'} title="Cancela la cotización abierta y libera sus reservas.">Cancelar cotización</button>
      </div>
      ${neg.caso?`<details class="chat-estado"><summary>Negociación ${esc(estadoNegociacionTexto(neg.estado))}</summary><ul>${(neg.condiciones||[]).map(k=>`<li><b>${esc(NOMBRE_CONDICION[k.id]||k.id)}</b>: ${esc(k.estado)}${k.version>1?` · v${k.version}`:''}</li>`).join('')}</ul></details>`:''}
    </div>
    <ol class="mensajes" aria-live="polite">${lista}${S.pendienteChat?`<li class="msg cliente"><div class="burbuja">${esc(S.pendienteChat)}</div></li><li class="msg agente"><div class="burbuja escribiendo" aria-label="Escribiendo"><i></i><i></i><i></i></div></li>`:''}</ol>
    <form data-forma="chat"><label class="oculto" for="mensaje">Mensaje del cliente</label><textarea id="mensaje" name="mensaje" rows="2" maxlength="600" placeholder="Escribe como ${esc(cli?.nombre||'La Alameda')}">${esc(typeof borrador==='string'?borrador:previo||'')}</textarea>
      <button class="boton" ${S.pendienteChat?'disabled':''} aria-label="Enviar">${icono('enviar')}</button></form>`;
  if(enfocado){const n=el.chat.querySelector('textarea');n.focus();if(cursor!=null)n.setSelectionRange(cursor,cursor);}
  const ol=el.chat.querySelector('.mensajes');
  const ultimo=ol.querySelector('.msg.agente:last-of-type');
  ol.scrollTop=ultimo&&ultimo.offsetHeight>ol.clientHeight?ultimo.offsetTop-12:ol.scrollHeight;
}

function pintarContenido(){
  const v=S.v,r=ruta(),ui=S.ui;
  const abiertos=new Set([...el.main.querySelectorAll('details[open]>summary')].map(s=>s.textContent));
  let html;
  if(r.nombre==='cliente')html=v.soloCliente?V.portalCliente(v):'<p class="cargando">Cargando…</p>';
  else if(v.soloCliente)html='<p class="cargando">Cargando…</p>';
  else if(r.nombre==='agente')html=V.agente(v,ui,r.param);
  else if(r.nombre==='controles'||r.nombre==='decisiones')html=V.controles(v);
  else if(r.nombre==='indicadores')html=V.indicadores(v,ui);
  else if(r.nombre==='bitacora')html=V.bitacora(v,ui);
  else if(r.nombre==='laboratorio')html=V.laboratorio(v,ui);
  else if(r.nombre==='guia')html=V.guia(v);
  else html=V.torre(v,ui);
  el.main.className=`contenido v-${r.nombre}`;
  el.main.innerHTML=html;
  montarEscenas(el.main,S);
  for(const b of el.main.querySelectorAll('[data-receta]'))recalcularReceta(b);
  for(const s of el.main.querySelectorAll('details>summary'))if(abiertos.has(s.textContent))s.parentElement.open=true;
  const a=r.nombre==='agente'&&v.agentes?.find(x=>x.id===r.param);
  document.title=`${a?`${a.id} ${a.nombre}`:SECCIONES[r.nombre]||'Torre de control'} | Centro SIE`;
}

function pintar(){
  if(!S.v)return;
  document.body.classList.toggle('modo-cliente',!!S.v.soloCliente);
  pintarBarra();pintarChat();pintarCabecera();pintarContenido();
  document.body.classList.toggle('menu-abierto',S.menu);
}

// ---------- Hojas (decisiones y tareas) ----------
const rolOculto=def=>`<input type="hidden" name="rol" value="${esc(def)}">`;
const contexto=caso=>{
  const lista=(S.v.eventos||[]).filter(e=>e.caso===caso&&e.nivel!=='bloquea').slice(-5).reverse();
  return caso&&lista.length?`<details class="contexto"><summary>Lo último que pasó en ${esc(caso)}</summary><ul>${lista.map(e=>`<li><b>${e.agente}</b> ${esc(e.titulo)}${e.detalle?`<small>${esc(e.detalle)}</small>`:''}</li>`).join('')}</ul></details>`:'';
};
const marco=(titulo,cuerpo,pie)=>`<header><h2 id="hojaTitulo">${esc(titulo)}</h2><button type="button" class="cerrar" data-cerrar aria-label="Cerrar">${icono('cerrar')}</button></header>
  <div class="hoja-cuerpo">${cuerpo}<p class="hoja-error" role="alert"></p></div><footer><button type="button" class="boton suave" data-cerrar>Cancelar</button>${pie}</footer>`;
function abrirHoja(html){el.hoja.innerHTML=html;if(!el.hoja.open)el.hoja.showModal();}
const cerrarHoja=()=>el.hoja.open&&el.hoja.close();

function hojaDecision(id){
  const a=S.v.aprobaciones.find(x=>x.id===id);
  if(!a)return avisar('Esa decisión ya no está pendiente.','aviso');
  if(a.tipo==='DESCUENTO')return hojaDescuento(a);
  if(a.tipo==='DESCUENTO_OFERTA')return hojaOferta(a);
  const facturas=a.tipo==='ABONO'?S.v.cxc.filter(f=>f.saldo>0):[];
  abrirHoja(`<form data-hoja="decision" data-id="${a.id}">${marco(a.titulo,`
    <p class="hoja-detalle">${esc(a.detalle)}</p>
    ${a.datos.length?`<h3>Datos usados</h3>${datosTabla(a.datos)}`:''}
    ${contexto(a.caso)}
    <fieldset><legend>Tu decisión</legend>${a.opciones.map((o,i)=>`<label class="opcion"><input type="radio" name="decision" value="${o.id}" ${i===0?'checked':''}><span>${esc(o.texto)}</span></label>`).join('')}</fieldset>
    ${a.tipo==='ABONO'?`<label>Factura a la que se aplica<select name="factura"><option value="">Elige una</option>${facturas.map(f=>`<option value="${f.id}">${f.id}, saldo ${soles(f.saldo)}</option>`).join('')}</select></label>`:''}
    <label>Motivo (queda en la bitácora)<textarea name="motivo" rows="2" maxlength="300" placeholder="Por qué decides esto"></textarea></label>
    ${rolOculto(a.rol)}`,'<button class="boton">Registrar decisión</button>')}</form>`);
  el.hoja.querySelector('textarea').focus();
}

// Descuento de más de 5 %: solo el porcentaje de la contraoferta y, si quieres, el motivo. El tope lo calcula y exige el sistema.
function hojaDescuento(a){
  const c=S.v.casos.find(x=>x.id===a.caso),q=c?.cotizacion;
  if(!q)return avisar('Esa decisión ya no está pendiente.','aviso');
  const max=q.evaluacion?.maximoPermitido;
  abrirHoja(`<form data-hoja="descuento" data-id="${a.id}" data-actual="${q.descuento}">${marco(`Contraoferta de descuento en ${q.id}`,`
    <p class="hoja-detalle">${esc(nombreCliente(S.v,c.cliente))} pidió ${q.solicitado??q.descuento} % de descuento sobre ${soles(q.subtotal)}. Indica el porcentaje que ofreces.</p>
    <label>Porcentaje que ofreces<input name="porcentaje" type="number" inputmode="decimal" step="0.01" min="0" ${max!=null?`max="${max}"`:''} value="${q.descuento}" required></label>
    <label>Motivo (opcional)<textarea name="motivo" rows="2" maxlength="300" placeholder="Si quieres, explícalo"></textarea></label>
    ${rolOculto(a.rol)}`,`<button class="boton">Enviar contraoferta</button>`)}</form>`);
  el.hoja.querySelector('input[name=porcentaje]').focus({preventScroll:true});
}

// El cliente pidió descuento: el agente ya calculó el máximo (solo se ve aquí, nunca en el chat). La persona escribe el porcentaje y lo que leerá el cliente.
function hojaOferta(a){
  const c=S.v.casos.find(x=>x.id===a.caso),n=c?.negDescuento;
  if(!c||!n||n.estado!=='PENDIENTE')return avisar('Esa decisión ya no está pendiente.','aviso');
  const r=n.rango,hist=(n.historial||[]).filter(h=>h.de!=='Cliente'||h.porcentaje!=null).map(h=>`<li>${esc(h.de)}${h.porcentaje!=null?` ${h.porcentaje} %`:' pidió descuento'}${h.justificacion?`: ${esc(h.justificacion)}`:''}</li>`).join('');
  abrirHoja(`<form data-hoja="oferta" data-id="${a.id}">${marco(`Descuento en ${c.cotizacion.id}`,`
    <p class="hoja-detalle">${esc(nombreCliente(S.v,c.cliente))} ${n.pedido==null?'pide un descuento, sin decir cuánto':`pide ${n.pedido} % de descuento`} sobre ${soles(c.cotizacion.subtotal)}. Responde con un porcentaje de ${r.min} % a ${r.max} %, de 0.5 en 0.5.</p>
    <h3>Cómo se calculó el máximo (solo interno)</h3>${datosTabla(a.datos)}
    ${hist?`<h3>Lo conversado</h3><ul class="lista-simple">${hist}</ul>`:''}
    <label>Porcentaje que ofreces<input name="porcentaje" type="number" inputmode="decimal" step="0.5" min="${r.min}" max="${r.max}" required placeholder="${r.min} a ${r.max}"></label>
    <label>Justificación (la lee el cliente)<textarea name="motivo" rows="3" minlength="4" maxlength="300" required placeholder="Por ejemplo: con tu volumen y tu historial puedo darte este porcentaje; con más compras al mes accedes a más."></textarea></label>
    ${rolOculto(a.rol)}`,'<button class="boton">Enviar oferta al cliente</button>')}</form>`);
  el.hoja.querySelector('input[name=porcentaje]').focus({preventScroll:true});
}

const campo=c=>{
  const n=`c:${c.id}`;
  if(c.tipo==='lista')return `<label>${esc(c.etiqueta)}<select name="${n}">${(c.opciones||[]).map(o=>`<option value="${esc(o.v)}">${esc(o.t)}</option>`).join('')}</select></label>`;
  return `<label>${esc(c.etiqueta)}<input name="${n}" data-tipo="${c.tipo}" ${c.tipo==='numero'?'type="number" step="any"':'type="text"'} value="${esc(c.valor??'')}"></label>`;
};
function hojaTarea(t){
  if(!t)return avisar('Ese dato ya no se espera.','aviso');
  const agente=S.v.agentes.find(x=>x.id===t.agente);
  S.tarea=t;
  abrirHoja(`<form data-hoja="tarea" novalidate>${marco(t.titulo,`
    <p class="hoja-detalle">${esc(t.detalle)}</p>
    ${t.bloqueo?`<p class="bloqueo">${icono('bloquea')}<span><strong>Hoy no se puede:</strong> ${esc(t.bloqueo)} Si lo intentas, el control lo impide y queda registrado.</span></p>`:''}
    ${contexto(t.caso)}
    ${(t.campos||[]).map(campo).join('')}
    ${rolOculto(t.rol)}`,`<button class="boton">${VERBOS[t.accion]||'Registrar'}</button>`)}</form>`);
  el.hoja.querySelector('button:not([data-cerrar]):not(.cerrar)').focus();
}
function hojaSimular(id){
  const ag=S.v.agentes.find(x=>x.id===id),lista=S.v.simulables?.[id]||[],hay=lista.some(h=>!h.falta);
  abrirHoja(`<div class="visor"><header><div><p class="visor-tipo">Simular en ${esc(ag?.nombre||id)}</p><h2 id="hojaTitulo">¿Qué ocurre?</h2></div><button type="button" class="cerrar" data-cerrar aria-label="Cerrar">${icono('cerrar')}</button></header>
    <div class="hoja-cuerpo"><button type="button" class="boton" data-simular-tipo="${esc(id)}:ALEATORIA" ${hay?'':'disabled'}>Aleatoria</button>
    <ul class="menu-sim">${lista.map(h=>`<li><button type="button" class="boton suave" data-simular-tipo="${esc(id)}:${esc(h.id)}" ${h.falta?'disabled':''}>${esc(h.nombre)}</button>${h.falta?`<small>${esc(h.falta)}</small>`:''}</li>`).join('')}</ul></div></div>`);
}
function hojaDestino(idCaso){
  const c=S.v.casos.find(x=>x.id===idCaso);if(!c)return;
  abrirHoja(`<form data-hoja="destino" data-caso="${esc(c.id)}">${marco('Cambiar el lugar de entrega',`<p class="hoja-detalle">Escribe la dirección completa. Transporte revisa que la ruta y tu horario de recepción sigan cumpliéndose.</p>
    <label class="campo">Dirección (calle, número y distrito)<input name="direccion" required minlength="8" maxlength="160" value="${esc(c.destino.direccion)}" autocomplete="street-address"></label>
    <label class="campo">Referencia para el conductor (opcional)<input name="referencia" maxlength="120" value="${esc(c.destino.referencia||'')}" placeholder="Por ejemplo: portón azul, frente al mercado"></label>`,'<button class="boton">Guardar dirección</button>')}</form>`);
}
function hojaPuntos(){
  const ps=S.v.puntos||[];
  abrirHoja(`<div class="visor"><header><h2 id="hojaTitulo">Puntos del reloj</h2><button type="button" class="cerrar" data-cerrar aria-label="Cerrar">${icono('cerrar')}</button></header>
    <div class="hoja-cuerpo"><label>Nombre<input id="punto-nombre" maxlength="60" placeholder="Ej.: Antes de aprobar el descuento"></label>
    <button type="button" class="boton" data-punto-guardar>Guardar el estado de ${fecha(S.v.hoy)}</button>
    ${ps.length?`<h3>Guardados</h3><ul class="puntos">${[...ps].reverse().map(p=>`<li><div><strong>${esc(p.nombre)}</strong><small>${fecha(p.hoy)} · ${dplus(S.v.d0,p.hoy)} · ${p.eventos} registros</small></div><button type="button" class="boton suave chico" data-punto-volver="${esc(p.id)}">Volver aquí</button></li>`).join('')}</ul>`:'<p class="vacio">Todavía no hay puntos. Guarda uno antes de una decisión para repetirla.</p>'}</div></div>`);
}
const num0=n=>Number(n||0).toLocaleString('en-US');
function confirmar(titulo,texto,boton,alAceptar){
  S.alAceptar=alAceptar;
  abrirHoja(`<form data-hoja="confirmar">${marco(titulo,`<p class="hoja-detalle">${esc(texto)}</p>`,`<button class="boton">${esc(boton)}</button>`)}</form>`);
}

async function enviarHoja(form,submitter){
  const tipo=form.dataset.hoja,datos=new FormData(form);
  if(tipo==='confirmar'){cerrarHoja();return S.alAceptar?.();}
  let d;
  if(tipo==='destino'){
    d=await accionar('cambiar_destino',{caso:form.dataset.caso,direccion:String(datos.get('direccion')||''),referencia:String(datos.get('referencia')||'')},'cliente');
  }else if(tipo==='descuento'){
    const p=Number(datos.get('porcentaje')),actual=Number(form.dataset.actual);
    const decision=Math.abs(p-actual)<1e-9?'APROBAR':'CONTRAOFERTA';
    d=await accionar('decidir',{aprobacion:form.dataset.id,decision,motivo:String(datos.get('motivo')||''),porcentaje:p},datos.get('rol'));
  }else if(tipo==='oferta'){
    d=await accionar('decidir',{aprobacion:form.dataset.id,decision:'OFRECER',motivo:String(datos.get('motivo')||''),porcentaje:Number(datos.get('porcentaje'))},datos.get('rol'));
  }else if(tipo==='decision'){
    d=await accionar('decidir',{aprobacion:form.dataset.id,decision:datos.get('decision'),motivo:String(datos.get('motivo')||''),factura:datos.get('factura')||undefined},datos.get('rol'));
  }else if(tipo==='tarea'){
    const t=S.tarea,params={...t.params};
    for(const [k,v] of datos){
      if(!k.startsWith('c:'))continue;
      const id=k.slice(2),def=t.campos.find(c=>c.id===id),texto=String(v).trim();
      if(texto==='')continue;
      params[id]=def?.tipo==='numero'?Number(texto):texto;
    }
    d=await accionar(t.accion,params,datos.get('rol'));
  }
  if(d?.ok)cerrarHoja();
  else{const p=el.hoja.querySelector('.hoja-error');if(p)p.textContent=`${d.error}${d.regla?` Regla: ${d.regla}.`:''}`;}
}

// ---------- Formularios de los paneles ----------
const FORMAS={
  recotizar:['recotizar','ejecutivo',f=>({descuento:Number(f.descuento)})],
  cambiar_pago:['cambiar_pago','ejecutivo',f=>({pago:f.pago})],
  solicitar_cambio:['solicitar_cambio','ejecutivo',f=>({entrega:Number(f.entrega),fecha:f.fecha})],
  ampliar_horario:['ampliar_horario','planeamiento',f=>({orden:f.orden,horas:Number(f.horas)})],
  registrar_falla:['registrar_falla','mantenimiento',f=>({activo:f.activo,fecha:f.fecha,horas:Number(f.horas),motivo:f.motivo})],
  proponer_compra:['proponer_compra','compras',f=>({material:f.material,cantidad:Number(f.cantidad)})],
  conteo:['conteo','almacen',f=>({lote:f.lote,contado:f.contado===''?undefined:Number(f.contado)})],
  abono_sin_identificar:['abono_sin_identificar','tesoreria',f=>({monto:Number(f.monto)})],
  factura_proveedor:['factura_proveedor','cxp',f=>({compra:f.compra,cantidad:Number(f.cantidad)})]
};
const filasBanco=t=>String(t).split('\n').map(l=>l.trim()).filter(Boolean).map(l=>{const [ref,fechaM,importe,tipo]=l.split(';').map(x=>x?.trim());return {ref,fecha:fechaM,importe:Number(importe),tipo:(tipo||'INGRESO').toUpperCase()};});
async function laboratorio(nombre,f){
  let params;
  if(nombre==='lab_ruta'){
    const paradas=[0,1,2,3,4,5,6,7].filter(i=>f[`nombre${i}`]!==undefined).map(i=>({nombre:f[`nombre${i}`],viaje:Number(f[`viaje${i}`]),servicio:Number(f[`servicio${i}`]),desde:f[`desde${i}`],hasta:f[`hasta${i}`],cajas:Number(f[`cajas${i}`])}));
    params={inicio:f.inicio,paradas,retraso:{parada:f.retrasoParada,minutos:Number(f.retrasoMin)},vehiculo:{kg:Number(f.kg),m3:Number(f.m3)},caja:{kg:Number(f.cajaKg),m3:Number(f.cajaM3)}};
    S.ui.lab.rutaDatos=params;
  }else if(nombre==='lab_cotejo'){params=Object.fromEntries(Object.entries(f).map(([k,v])=>[k,Number(v)]));S.ui.lab.cotejoDatos=params;}
  else{params={erp:filasBanco(f.erp),banco:filasBanco(f.banco),toleranciaImporte:Number(f.toleranciaImporte),toleranciaDias:Number(f.toleranciaDias)};S.ui.lab.bancoDatos={erp:f.erp,banco:f.banco};}
  const d=await pedir({accion:nombre,params,rol:'ejecutivo'});
  if(!d.ok)return avisar(d.error,'mal');
  S.ui.lab[nombre.slice(4)]=d.resultado;pintarContenido();
}

function reiniciar(){
  confirmar('Reiniciar el caso de La Alameda','Se borra todo lo registrado para La Alameda: su chat, cotizaciones, pedido, las OP que se crearon o reservaron para ella, sus viajes, facturas y abonos. La producción, el almacén y los camiones de los demás clientes siguen exactamente donde iban, a la misma hora del reloj. (A medianoche, hora de Lima, todo se reinicia solo con el escenario del nuevo día.)','Reiniciar Alameda',async()=>{
    guardado.escribir(claveChat(S.v),'[]');
    S.ui={...S.ui,caso:null,etapa:'',genealogia:null,resumen:null,lab:{},filtroAgente:'',filtroNivel:'',filtroCaso:''};S.ultimo=null;S.vistosChat=0;S.diferida=null;
    const d=await accionar('reiniciar',{escenario:'libre'},'ejecutivo',{mensaje:false});
    if(d.ok){avisar('Caso de La Alameda reiniciado','bien');if(location.hash&&location.hash!=='#/'&&ruta().nombre!=='cliente'){S.ultimaInterna='#/';location.hash='#/';}}
  });
}

function exportar(){
  const v=S.v,evidencia={proyecto:'Centro de Operaciones SIE, Grupo 6 (prototipo académico, datos sintéticos)',generado:new Date().toISOString(),escenario:v.escenario,fechaSimulada:v.hoy,
    casos:v.casos.map(c=>({id:c.id,estado:c.estado,solicitud:c.solicitud,pedido:c.pedido,promesas:c.promesas,cumplimiento:c.cumplimiento})),decisiones:[...v.decididas,...v.aprobaciones],bitacora:v.eventos};
  const url=URL.createObjectURL(new Blob([JSON.stringify(evidencia,null,2)],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download=`evidencia-sie-${v.escenario}-${v.hoy}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}

// ---------- Eventos ----------
document.addEventListener('click',async e=>{
  const b=e.target.closest('button,[data-tip]');
  if(S.menu&&!e.target.closest('#barra,[data-menu]')){S.menu=false;pintar();}
  if(!b||!S.v&&!b.matches('[data-recargar]'))return;
  const d=b.dataset;
  if(d.recargar!==undefined)return cargar();
  if(d.menu!==undefined){S.menu=!S.menu;return pintar();}
  if(d.cerrar!==undefined)return cerrarHoja();
  if(d.chat){S.chatAbierto=d.chat==='abrir';pintarChat();pintarCabecera();if(S.chatAbierto)el.chat.querySelector('textarea').focus();return;}
  if(d.conv){
    const textos={nueva_conversacion:['Nueva conversación','Empieza un chat limpio. Tu negociación abierta, tus cotizaciones y tus pedidos se conservan; el chat anterior queda en el historial.','Empezar'],
      nueva_negociacion:['Nueva negociación','Se deja sin efecto la cotización abierta (sin pedido) y se empieza otra. Las reservas temporales se liberan.','Empezar otra'],
      cancelar_cotizacion:['Cancelar la cotización','Se cancela la cotización abierta y se liberan sus reservas. No se registra ningún pedido.','Cancelar cotización']}[d.conv];
    return confirmar(textos[0],textos[1],textos[2],async()=>{const r=await accionar('conversacion',{modo:d.conv},'cliente',{mensaje:false});if(r?.ok)avisar(`${textos[0]}: listo.`,'bien');});
  }
  if(d.decidir)return hojaDecision(d.decidir);
  if(d.evento)return accionar('reloj_evento',d.evento==='entrega'?{hasta:'entrega'}:{},'sistema',{mensaje:false}).then(r=>{if(r.ok){const t=textoReloj();avisar(d.evento==='entrega'?`Entregado: hoy es ${fecha(t.fecha)} ${t.hora}`:`Ahora es ${fecha(t.fecha)} ${t.hora}`,'info');}});
  if(d.avanzar==='hora')return accionar('reloj_avanzar',{minutos:60},'sistema',{mensaje:false});
  if(d.avanzar==='hito'&&S.v.recorridoPedido)return accionar('hito_pedido',{caso:S.v.recorridoPedido.caso},'sistema',{mensaje:false}).then(r=>{if(r?.ok&&r.resultado)irAlHito(r.resultado);});
  if(d.avanzar)return accionar('avanzar',d.avanzar==='dia'?{dias:1}:{},'sistema',{mensaje:false}).then(r=>r.ok&&avisar(`Hoy es ${fecha(S.v.hoy)} (${dplus(S.v.d0,S.v.hoy)})`,'info'));
  if(d.reloj)return accionar('reloj_estado',{corriendo:d.reloj==='iniciar'},'sistema',{mensaje:false});
  if(d.decir!==undefined){S.chatAbierto=true;pintarChat();pintarCabecera();return conversar(d.decir);}
  if(d.mapaDir!==undefined){
    // El cliente marca la ubicación exacta; Comercial recibe dirección, coordenadas y enlace de Google Maps y se los pasa a Transporte.
    const u=await abrirMapaDireccion({inicial:S.v?.conversacion?.ubicacion||null});
    if(u)return conversar(`📍 Ubicación de entrega: ${u.direccion} (${u.mapa})`,{ubicacion:{direccion:u.direccion,punto:u.punto}});
    return;
  }
  if(d.traza){
    const [tipo,...r]=d.traza.split(':'),id=r.join(':');
    const z=await pedir({accion:'traza',params:{tipo,id},rol:'ejecutivo'});
    if(!z.ok)return avisar(z.error,'mal');
    S.ui.traza=z.resultado;S.ui.a0tipo=['cotizacion'].includes(tipo)?'pedido':tipo;S.ui.tab={...(S.ui.tab||{}),agA0:d.tab?d.tab.split(':')[1]:'procesos'};
    if(location.hash!=='#/agente/A0'){location.hash='#/agente/A0';return;}
    pintarContenido();el.main.querySelector('.traza')?.scrollIntoView({behavior:'smooth',block:'start'});return;
  }
  if(d.combo!==undefined){
    const r=await accionar('simular_combinado',{combo:d.combo},'sistema',{mensaje:false});
    if(r?.ok&&r.resultado){S.ui.a0inc=r.resultado.id||'';avisar(r.resultado.aplicado?`${r.resultado.id}: ${r.resultado.titulo}`:r.resultado.mensaje,'aviso');pintarContenido();}
    return;
  }
  if(d.actividad){
    const r=await accionar('actividad',d.actividad==='pausar'?{activa:false}:d.actividad==='reanudar'?{activa:true}:{},'sistema',{mensaje:false});
    if(r?.ok)avisar(d.actividad==='pausar'?'Actividad automática en pausa.':'Actividad automática encendida.','info');
    return;
  }
  if(d.ejemplo!==undefined)return consultar(d.ejemplo);
  if(d.tab){const [k,val]=d.tab.split(':');S.ui.tab={...(S.ui.tab||{}),[k]:val};if(d.a5Ver)S.ui.a5viaje=d.a5Ver;if(/^ag\w+$/.test(k)&&location.hash!==`#/agente/${k.slice(2)}`){location.hash=`#/agente/${k.slice(2)}`;return;}return pintarContenido();}
  if(d.ui!==undefined){const [k,...r]=d.ui.split(':'),val=r.join(':');S.ui[k]=S.ui[k]===val&&!d.fijo?'':val;return pintarContenido();}
  if(d.etapa!==undefined){S.ui.etapa=S.ui.etapa===d.etapa?'':d.etapa;return pintarContenido();}
  if(d.verCaso){S.ui.caso=d.verCaso;location.hash='#/';return pintarContenido();}
  if(d.puntos!==undefined)return hojaPuntos();
  if(d.puntoGuardar!==undefined){const r=await accionar('punto_guardar',{nombre:document.querySelector('#punto-nombre')?.value||''},'sistema',{mensaje:false});if(r?.ok)hojaPuntos();return;}
  if(d.puntoVolver){const r=await accionar('punto_volver',{punto:d.puntoVolver},'sistema',{mensaje:false});if(r?.ok){cerrarHoja();avisar(`De vuelta al ${fecha(S.v.hoy)}.`,'info');}return;}
  if(d.a5Ver){S.ui.a5viaje=d.a5Ver;pintarContenido();escenaViva('tms')?.ver?.(d.a5Ver);return;}
  if(d.a5Veh){S.ui.a5veh=d.a5Veh;return pintarContenido();}
  if(d.a5Dia){S.ui.a5dia=d.a5Dia;return pintarContenido();}
  if(d.a5Inc){S.ui.tab={...(S.ui.tab||{}),a5:'inc'};return pintarContenido();}
  if(d.a5Simular!==undefined)return abrirHoja(hojaIncidencias(S.v,S.ui));
  if(d.a5IncTipo!==undefined){
    const donde=el.hoja.querySelector('[data-a5-donde]')?.value||'';
    const r=await accionar('simular_incidencia',{tipo:d.a5IncTipo||null,viaje:donde||null},'sistema',{mensaje:false});
    cerrarHoja();
    if(r?.ok&&r.resultado){S.ui.tab={...(S.ui.tab||{}),a5:'inc'};avisar(`${r.resultado.nombre}${r.resultado.ubicacion?` · ${r.resultado.ubicacion}`:''}. ${r.resultado.decision||'El TMS la está resolviendo.'}`,'aviso');pintarContenido();}
    return;
  }
  if(d.a5Conx){
    const r=await accionar('simular_conexion',{fuente:d.a5Conx,caida:d.a5Caida==='1'},'sistema',{mensaje:false});
    cerrarHoja();
    if(r?.ok)avisar(d.a5Caida==='1'?'Conexión caída: el TMS sigue con el último dato válido.':'Conexión restablecida.','aviso');
    return;
  }
  if(d.simular)return hojaSimular(d.simular);
  if(d.simularTipo){const [ag,tipo]=d.simularTipo.split(':');const r=await accionar('simular',{agente:ag,tipo},'sistema',{mensaje:false});cerrarHoja();if(r?.ok&&r.resultado)avisar(r.resultado.aplicado?`${r.resultado.id}: ${r.resultado.titulo}`:r.resultado.mensaje,'aviso');return;}
  if(d.docBajar){const x=S.v.docs?.find(k=>k.id===d.docBajar);if(x){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([documentoImprimible(S.v,x)],{type:'text/html'}));a.download=`${x.id}.html`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);}return;}
  if(d.docImprimir!==undefined){const fr=el.hoja.querySelector('iframe.previa-hoja');try{fr.contentWindow.focus();fr.contentWindow.print();}catch{avisar('No se pudo abrir la impresión. Descarga el archivo y ábrelo para imprimirlo.','aviso');}return;}
  if(d.doc){const x=S.v.docs?.find(k=>k.id===d.doc);if(x)abrirHoja(visorDocumento(S.v,x));return;}
  if(d.cli){const [accion,caso,n]=d.cli.split(':');const r=await accionar(accion,{caso,entrega:Number(n)},'cliente',{mensaje:false});if(r?.ok)avisar('Gracias, ya lo registramos.','bien');return;}
  if(d.destino)return hojaDestino(d.destino);
  if(d.destinoOk){const r=await accionar('cambiar_destino',{caso:d.destinoOk,confirma:true},'cliente',{mensaje:false});if(r?.ok)avisar('Dirección de entrega confirmada.','bien');return;}
  if(d.verHu){document.querySelector('[data-escena="wms"]')?.scrollIntoView({block:'nearest',behavior:'smooth'});return escenaViva('wms')?.ver?.(d.verHu);}
  if(d.sistema)return accionar('sistema',{sistema:d.sistema,activo:d.valor==='true'},'sistema');
  if(d.repetir!==undefined){
    if(!S.ultimo)return avisar('Primero ejecuta alguna acción; luego podrás reenviarla.','aviso');
    return accionar(S.ultimo.accion,S.ultimo.params,S.ultimo.rol,{idem:S.ultimo.idem});
  }
  if(d.rastrear){
    const r=await pedir({accion:'genealogia',params:{lote:d.rastrear},rol:'ejecutivo'});
    if(!r.ok)return avisar(r.error,'mal');
    S.ui.genealogia=r.resultado;pintarContenido();el.main.querySelector('.rastreo')?.scrollIntoView({behavior:'smooth',block:'start'});return;
  }
  if(d.tarea)return hojaTarea(S.v.tareas.find(t=>t.id===d.tarea));
  if(d.a2Det!==undefined){S.ui.a2det=S.ui.a2det===d.a2Det?null:d.a2Det;pintarContenido();if(S.ui.a2det)el.main.querySelector('.op-detalle')?.scrollIntoView({behavior:'smooth',block:'nearest'});return;}
  if(d.a2Planificar!==undefined)return accionar('planificar',{},quien('planeamiento'));
  if(d.a2Habitual!==undefined)return accionar('aps_habitual',{activo:d.a2Habitual==='true'},quien('planeamiento'));
  if(d.cerrarOt)return accionar('cerrar_ot',{ot:d.cerrarOt},quien('mantenimiento'));
  if(d.falla){
    const forma=el.main.querySelector('#forma-falla');
    if(forma){const sel=forma.querySelector('select[name=activo]');if(sel)sel.value=d.falla;forma.scrollIntoView({behavior:'smooth',block:'center'});forma.querySelector('input[name=motivo]')?.focus({preventScroll:true});}
    return;
  }
  if(d.incidente){
    const partes=d.incidente.split(':'),tipo=partes.pop(),n=Number(partes.pop()),caso=partes.join(':');
    return accionar('incidente_ruta',{caso,entrega:n,tipo},quien('despacho'));
  }
  if(d.resumen){
    S.ui.resumiendo=true;pintarContenido();
    const r=await pedir({accion:'resumen_ia',params:{caso:d.resumen},rol:'ejecutivo'});
    S.ui.resumiendo=false;if(r.ok)S.ui.resumen=r.resumen;else avisar(r.error,'mal');return pintarContenido();
  }
  if(d.todo!==undefined){S.ui.todo=true;return pintarContenido();}
  if(d.exportar!==undefined)return exportar();
  if(d.reiniciar!==undefined)return reiniciar();
});

document.addEventListener('sie-ui',e=>{const {k,val}=e.detail||{};if(k){S.ui[k]=val;pintarContenido();}});
document.addEventListener('input',e=>{
  const t=e.target;
  if(t.matches?.('[data-a3-cajas]')){S.ui.a3cajas=t.value;recalcularReceta(t);}
});
document.addEventListener('change',e=>{
  const t=e.target;
  if(t.matches('[data-cliente]')){S.cliente=t.value;guardado.escribir('sie-cliente',S.cliente);S.vistosChat=0;S.pendienteChat=null;S.ui.caso=null;cargar();return;}
  if(t.matches('[data-velocidad]')){accionar('reloj_estado',{vel:Number(t.value)||60},'sistema',{mensaje:false});return;}
  if(t.matches('[data-caso]')){S.ui.caso=t.value;S.ui.etapa='';return pintarContenido();}
  if(t.matches('[data-filtro]')){S.ui[t.dataset.filtro]=t.value;return pintarContenido();}
});

document.addEventListener('submit',async e=>{
  e.preventDefault();
  const form=e.target;
  if(form.dataset.hoja)return enviarHoja(form,e.submitter);
  const nombre=form.dataset.forma;if(!nombre)return;
  const f=Object.fromEntries(new FormData(form));
  if(nombre==='chat'){const area=form.querySelector('textarea');const m=area.value;area.value='';return conversar(m);}
  if(nombre.startsWith('lab_'))return laboratorio(nombre,f);
  if(nombre==='consulta')return consultar(f.pregunta||'');
  const [accion,rol,armar]=FORMAS[nombre];
  await accionar(accion,armar(f),quien(rol));
});

document.addEventListener('keydown',e=>{
  if(e.target.matches('#mensaje')&&e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();e.target.form.requestSubmit();}
  if(e.key==='Escape'&&!el.hoja.open&&(S.menu||S.chatAbierto)){S.menu=false;S.chatAbierto=false;pintar();}
});

// Etiqueta flotante para barras y marcas de los gráficos.
const globo=document.createElement('div');globo.className='globo';globo.hidden=true;document.body.append(globo);
document.addEventListener('pointermove',e=>{
  const t=e.target.closest?.('[data-tip]');
  if(!t){globo.hidden=true;return;}
  globo.textContent=t.dataset.tip;globo.hidden=false;
  const ancho=globo.offsetWidth;
  globo.style.left=`${Math.min(window.innerWidth-ancho-8,Math.max(8,e.clientX-ancho/2))}px`;globo.style.top=`${e.clientY-globo.offsetHeight-12}px`;
});

window.addEventListener('hashchange',async()=>{
  S.menu=false;S.ui.todo=false;S.ui.genealogia=ruta().param==='QM'?S.ui.genealogia:null;
  if(ruta().nombre!=='cliente')S.ultimaInterna=location.hash||'#/';
  if(!S.v||S.v.soloCliente!==(rolVista()==='cliente')){await cargar();}else pintar();
  window.scrollTo(0,0);el.main.focus({preventScroll:true});
});

if(ruta().nombre!=='cliente')S.ultimaInterna=location.hash||'#/';
revisarIA();
cargar().then(()=>{
  animar(S,()=>setTimeout(sondear,900));
  if(window.matchMedia(S.v?.soloCliente?'(min-width: 1180px)':'(min-width: 1500px)').matches){S.chatAbierto=true;pintarChat();pintarCabecera();}
});
