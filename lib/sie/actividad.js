// Actividad empresarial automática (Orquestación). Es un motor de simulación de eventos discretos que vive DENTRO de la agenda
// persistente del reloj global (wes.js): no es un agente nuevo ni un reloj aparte.
//   · Genera solo variabilidad NORMAL: solicitudes de clientes, su respuesta a la cotización y sus pagos.
//   · Los documentos (pedidos, OP, compras, guías, facturas) los crean los agentes por sus propias reglas; aquí no se fabrica ninguno.
//   · Una incidencia extraordinaria (avería, bloqueo, morosidad grave…) NUNCA sale de aquí: solo de los botones «Simular».
// Reproducible: cada sorteo se toma de una secuencia que nace de una semilla y se guarda con la sesión. Cada evento se sortea UNA vez, al
// programarlo, y queda en la agenda guardada: recargar o acelerar el reloj no vuelve a sortear nada ni se salta nada.
import {sumarDias,siguienteHabil,esHabil,registrar,siguienteId,exigir,ReglaError,anularAprobaciones,suma,dinero,soles} from './base.js';
import {absDe,absDeFecha,fechaDeAbs,MIN_DIA} from './reloj.js';
import {alLlegar,agendar,wes} from './wes.js';
import {cotizar,consultarDisponibilidad,aceptarAlternativa,enviarSolicitud,confirmarFinalDelegado} from './comercial.js';
// Los clientes simulados también confirman: dejan constancia propia y el servidor valida lo mismo que para el chat.
const enviarSim=(s,c)=>{if(c.cotizacion&&!c.pedido)confirmarFinalDelegado(s,c,'cliente simulado');return enviarSolicitud(s,c);};
import {crearCaso,validarFechaEntrega} from './orquestador.js';
import {cobrar,pagarAbono,abonoPendiente,registrarHistorial} from './finanzas.js';
import {liberarReservas} from './planeamiento.js';
import {estadosFinancieros} from './contabilidad.js';
import {activarFinanzas,finanzasDia} from './fin_ops.js';

const AUTOR='Simulación de clientes (Orquestación)';
const dia=iso=>new Date(iso+'T12:00:00Z').getUTCDay();
const entreDias=(a,b)=>Math.round((Date.parse(b+'T12:00:00Z')-Date.parse(a+'T12:00:00Z'))/864e5);

// ---------- Configuración académica inicial (se guarda en la sesión; cada valor se puede ajustar sin tocar el código) ----------
// Demanda moderada, acorde con la planta: unas 7 solicitudes por día hábil entre todos los clientes, con cantidades que no superan la leche disponible (≈ 55 % de la capacidad de la planta).
const CONFIG_BASE={
  solicitudesPorDiaHabil:7.0,                    // media de la distribución de Poisson del total diario
  factorDia:{0:0,1:1,2:1,3:1,4:1,5:1,6:0.4},     // domingo sin demanda; sábado reducido
  estacionalidad:{1:0.9,2:0.95,3:1,4:1,5:1,6:1,7:1.05,8:1,9:1,10:1,11:1.05,12:1.15},
  respuesta:{ACEPTA:80,MODIFICA:15,RECHAZA:5},   // referencia académica: se ajusta por precio, plazo y condiciones ofrecidas
  maxModificaciones:2,
  demoraRespuesta:[30,360],                      // minutos que tarda el cliente en responder una cotización
  horarioCliente:[480,1080]                      // los clientes responden y pagan entre las 08:00 y las 18:00
};
// Cada perfil dice qué compra el cliente: productos con su peso, rango de cajas por producto (se reparte si lleva 2 o 3), entrega entre 1 y 7 días después de pedir
// y cómo paga. Las ventanas de recepción son fijas por cliente. «abonos» es cuántos pagos reparte una factura a crédito (1 a 3).
const PERFIL_SEGMENTO={
  Mayorista:{peso:3,productos:{'PRD-001':5,'PRD-003':3,'PRD-002':1},cajas:[40,150],paso:10,entrega:[1,7],horas:[480,960],pago:{CREDITO:75,CONTADO:25},canal:{Chat:45,Ejecutivo:55},abonos:[1,3]},
  Distribuidor:{peso:2,productos:{'PRD-001':3,'PRD-002':3,'PRD-003':1},cajas:[20,100],paso:10,entrega:[1,7],horas:[540,1020],pago:{CREDITO:55,CONTADO:45},canal:{Chat:70,Ejecutivo:30},abonos:[1,2]},
  Distribución:{peso:2,productos:{'PRD-001':4,'PRD-003':3,'PRD-002':1},cajas:[20,80],paso:10,entrega:[1,7],horas:[510,990],pago:{CREDITO:65,CONTADO:35},canal:{Chat:55,Ejecutivo:45},abonos:[1,3]},
  Bodega:{peso:1,productos:{'PRD-001':4,'PRD-003':4,'PRD-002':2},cajas:[10,40],paso:5,entrega:[1,7],horas:[480,900],pago:{CREDITO:30,CONTADO:70},canal:{Chat:80,Ejecutivo:20},abonos:[1,2]}
};
const PERFIL_GENERICO={peso:1,productos:{},cajas:[20,100],paso:10,entrega:[1,7],horas:[540,960],pago:{CONTADO:1},canal:{Chat:50,Ejecutivo:50},abonos:[1,1]};
// Cuánto compra de cada producto frente al rango base (la evaporada es más cara y se pide en menos cajas).
const ESCALA_PRODUCTO={'PRD-001':1,'PRD-002':0.5,'PRD-003':0.8};
// Descuento que el cliente pide al azar; la política comercial decide cuánto concede según su historial y el tamaño del pedido.
const DESCUENTO_PEDIDO={0:55,3:15,5:15,8:10,10:5};
// La Alameda es el cliente de pruebas reales: nada se le genera ni se le paga solo.
export const CLIENTE_REAL='CLI-LA-001';

export const actividad=s=>s.actividad||null;
export const actividadActiva=s=>!!s.actividad?.activo;

// ---------- Azar propio (no toca la secuencia de Calidad ni Mantenimiento) ----------
function mulberry(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
const u=s=>{const A=s.actividad;A.n++;return mulberry((A.semilla+Math.imul(A.n,2654435761))>>>0)();};
const entre=(s,a,b)=>a+Math.floor(u(s)*(b-a+1));                       // entero uniforme [a,b]
const uniforme=(s,a,b)=>a+u(s)*(b-a);
function categorica(s,pesos){
  const total=Object.values(pesos).reduce((t,x)=>t+Math.max(0,x),0);let r=u(s)*total,ult=null;
  for(const [k,p] of Object.entries(pesos)){if(p<=0)continue;ult=k;if(r<p)return k;r-=p;}
  return ult;
}
function poisson(s,lambda){                                            // inversión: un solo número aleatorio por sorteo
  if(lambda<=0)return 0;
  const x=u(s);let k=0,p=Math.exp(-lambda),acum=p;
  while(x>acum&&k<60){k++;p*=lambda/k;acum+=p;}
  return k;
}

// ---------- Activación y perfiles ----------
export function perfilesDe(s){
  const out={};
  for(const c of s.clientes){
    const base=PERFIL_SEGMENTO[c.segmento]||PERFIL_GENERICO;
    const p=structuredClone(base);
    p.productos=Object.fromEntries(Object.entries(p.productos).filter(([id])=>s.productos.some(x=>x.id===id)));
    if(!Object.keys(p.productos).length)for(const x of s.productos)p.productos[x.id]=1;
    if(!c.linea)p.pago={CONTADO:1};
    p.pagoPuntual=c.pagoPuntual??0.9;
    out[c.id]=p;
  }
  return out;
}
export function activarActividad(s,{semilla,config}={}){
  const previa=s.actividad;
  s.actividad={
    activo:true,semilla:Number(semilla??previa?.semilla??s.politicas?.semilla??20261215)>>>0,n:previa?.n||0,
    config:previa?.config||(config?{...structuredClone(CONFIG_BASE),...structuredClone(config)}:structuredClone(CONFIG_BASE)),perfiles:previa?.perfiles||perfilesDe(s),
    pendientes:previa?.pendientes||{},planes:previa?.planes||{},parciales:previa?.parciales||{},decisiones:previa?.decisiones||{},retrasoExtra:previa?.retrasoExtra||{},
    diaGenerado:previa?.diaGenerado||null,hora:previa?.hora||null,diario:previa?.diario||[],mensual:previa?.mensual||[],anual:previa?.anual||[],
    semanal:previa?.semanal||[],fallos:previa?.fallos||[],
    cont:previa?.cont||{solicitudes:0,aceptadas:0,modificadas:0,rechazadas:0,sinRespuesta:0,pedidos:0,cobros:0,parciales:0,abonos:0,anuladas:0},
    desde:previa?.desde||s.hoy
  };
  registrar(s,{agente:'A0',nivel:'ejecuta',titulo:'Actividad automática activada',detalle:`Semilla ${s.actividad.semilla}. Demanda de referencia: ${s.actividad.config.solicitudesPorDiaHabil} solicitudes por día hábil entre ${s.clientes.length} clientes. Las incidencias extraordinarias solo ocurren con «Simular».`,
    regla:'Variabilidad normal automática; incidencias extraordinarias solo por simulación.'});
  programarHora(s);
  programarDia(s,s.hoy);
  activarFinanzas(s);
  return s.actividad;
}
export function pausarActividad(s,activa){
  exigir(s.actividad,'La actividad automática aún no se activó.');
  if(activa&&!s.actividad.activo){s.actividad.activo=true;programarHora(s);programarDia(s,s.hoy);}
  else if(!activa)s.actividad.activo=false;
  registrar(s,{agente:'A0',nivel:'consulta',titulo:s.actividad.activo?'Actividad automática reanudada':'Actividad automática en pausa',detalle:'Los eventos ya programados se conservan; no se vuelven a sortear.',regla:'La cola de eventos es persistente.'});
  return s.actividad;
}

const fallo=(s,tipo,e,datos={})=>{
  const A=s.actividad;A.fallos.push({fecha:s.hoy,min:Math.round(s.min??0),tipo,mensaje:e.message,esperado:e instanceof ReglaError,...datos});
  if(A.fallos.length>200)A.fallos.splice(0,A.fallos.length-200);
};

// Lleva una hora cualquiera a horario comercial: si cae fuera, pasa al siguiente día hábil dentro de la ventana.
function enHorario(s,abs){
  const [d,h]=s.actividad.config.horarioCliente;
  const f=fechaDeAbs(s,abs),m=abs-absDeFecha(s,f,0);
  if(esHabil(f)&&m>=d&&m<=h)return abs;
  if(esHabil(f)&&m<d)return absDeFecha(s,f,d+entre(s,0,60));
  return absDeFecha(s,siguienteHabil(sumarDias(f,1)),d+entre(s,0,90));
}

// ---------- Demanda comercial del día ----------
// Se sortea una sola vez por día y queda en la agenda; recargar o acelerar no la vuelve a sortear.
export function programarDia(s,fecha){
  const A=s.actividad;if(!A?.activo||A.diaGenerado&&A.diaGenerado>=fecha)return 0;
  A.diaGenerado=fecha;
  const C=A.config,f=C.factorDia[dia(fecha)]??0,mes=Number(fecha.slice(5,7)),feriado=!esHabil(fecha)&&dia(fecha)!==0;
  if(!f||feriado)return 0;
  const pesos=Object.entries(A.perfiles).filter(([id])=>id!==CLIENTE_REAL&&s.clientes.find(c=>c.id===id)?.estado==='HABILITADO');
  const suma0=pesos.reduce((t,[,p])=>t+p.peso,0)||1;
  let n=0;
  for(const [id,p] of pesos){
    const lambda=C.solicitudesPorDiaHabil*f*(C.estacionalidad[mes]??1)*p.peso/suma0;
    const k=poisson(s,lambda);
    for(let i=0;i<k;i++){
      const hora=entre(s,p.horas[0],p.horas[1]),abs=absDeFecha(s,fecha,hora);
      const ev=pedidoSorteado(s,id,p,fecha);
      if(!ev)continue;
      if(abs<absDe(s)+1e-6)continue;       // una hora que ya pasó hoy no se genera retroactivamente
      agendar(s,abs,'SIM_SOLICITUD',{ev});n++;
    }
  }
  return n;
}
function pedidoSorteado(s,idCliente,p,fecha){
  const ids=Object.keys(p.productos).filter(id=>s.productos.some(x=>x.id===id));if(!ids.length)return null;
  // 1, 2 o 3 productos distintos (más seguido 1 que 3, para que los pedidos no se vean raros).
  const nLineas=Math.min(ids.length,Number(categorica(s,{1:55,2:30,3:15})));
  const usados=[],lineas=[];
  for(let i=0;i<nLineas;i++){
    const rest=Object.fromEntries(ids.filter(x=>!usados.includes(x)).map(x=>[x,p.productos[x]]));
    const id=categorica(s,rest);usados.push(id);
    const [a,b]=p.cajas,paso=p.paso,reparto=nLineas===1?1:nLineas===2?0.7:0.55;
    const cajas=Math.round(uniforme(s,a,b)*(ESCALA_PRODUCTO[id]??1)*reparto/paso)*paso;
    lineas.push({producto:id,cajas:Math.max(paso,cajas)});
  }
  // La ventana horaria del cliente es fija; la entrega cae entre 1 y 7 días después de pedir, siempre en día hábil (nunca más de 7 días).
  const habiles=[];for(let d=p.entrega[0];d<=p.entrega[1];d++)if(esHabil(sumarDias(fecha,d)))habiles.push(d);
  const entrega=sumarDias(fecha,habiles[entre(s,0,habiles.length-1)]);
  return {cliente:idCliente,lineas,fecha:entrega,pago:categorica(s,p.pago),canal:categorica(s,p.canal),descuento:Number(categorica(s,DESCUENTO_PEDIDO))};
}

alLlegar('SIM_SOLICITUD',(s,ev)=>{
  const A=s.actividad;if(!A?.activo)return;
  try{
    const {cliente,lineas,fecha,pago,canal,descuento=0}=ev.ev;
    validarFechaEntrega(s,fecha);
    const r=crearCaso(s,{cliente,lineas,fecha,pago,canal,descuento,modo:'sistema'});
    const c=r.caso;c.origenSim=true;A.cont.solicitudes++;
    if(ev.ev.respuesta)c.guion={respuesta:ev.ev.respuesta,demora:ev.ev.demora??null};
    programarRespuesta(s,c);
  }catch(e){fallo(s,'solicitud',e,{ev:ev.ev});}
});

// ---------- Respuesta del cliente a la cotización: una decisión aleatoria por versión ----------
const ORDEN_OPCION={COMPLETA:0,PARCIAL:1,COMPLETA_DESPUES:2,SOLO_STOCK:3};
const mejorOpcion=c=>(c.opciones||[]).filter(o=>o.aprobada).sort((a,b)=>(ORDEN_OPCION[a.tipo]??9)-(ORDEN_OPCION[b.tipo]??9))[0]||null;
const claveVersion=c=>`${c.id}:${c.cotizacion.id}:v${c.cotizacion.version}`;

// Ajusta la referencia 80/15/5 según precio, plazo y condiciones que el cliente realmente recibió.
export function probabilidades(s,c){
  const A=s.actividad,base={...A.config.respuesta},o=mejorOpcion(c),q=c.cotizacion;
  const nota=[];
  if(!o)return null;
  const ultima=o.entregas?.at(-1)?.fecha,atraso=ultima?entreDias(c.fechaSolicitada,ultima):0;
  if(atraso>=7){base.ACEPTA*=0.6;base.RECHAZA*=2;nota.push(`entrega ${atraso} días después de lo pedido`);}
  else if(atraso>=3){base.ACEPTA*=0.85;base.MODIFICA*=1.2;nota.push(`entrega ${atraso} días después de lo pedido`);}
  if(o.tipo==='SOLO_STOCK'||o.tipo==='PARCIAL'){base.ACEPTA*=0.85;base.MODIFICA*=1.3;nota.push(o.tipo==='PARCIAL'?'entrega en partes':'solo parte de lo pedido');}
  if((q.descuento||0)>=5){base.ACEPTA*=1.1;nota.push(`descuento de ${q.descuento} %`);}
  if((c.modificaciones||0)>=A.config.maxModificaciones){base.MODIFICA=0;nota.push('ya pidió el máximo de cambios');}
  const total=Object.values(base).reduce((t,x)=>t+x,0);
  return {pesos:base,porcentajes:Object.fromEntries(Object.entries(base).map(([k,v])=>[k,Math.round(v/total*1000)/10])),nota,opcion:o.id};
}
function programarRespuesta(s,c){
  const A=s.actividad,clave=claveVersion(c);
  if(A.decisiones[clave])return;                      // una sola decisión por versión
  const pr=probabilidades(s,c);
  if(!pr){A.decisiones[clave]={decision:'SIN_OPCION',version:clave,fecha:s.hoy,caso:c.id};A.cont.sinRespuesta++;return;}
  const decision=c.guion?.respuesta||categorica(s,pr.pesos);
  const mod=decision==='MODIFICA'?{tipo:u(s)<0.7?'CANTIDAD':'FECHA',factor:uniforme(s,0.5,0.85),dias:entre(s,1,3)}:null;
  const demora=c.guion?.demora??entre(s,...A.config.demoraRespuesta),abs=enHorario(s,absDe(s)+demora);
  A.decisiones[clave]={decision,mod,version:clave,caso:c.id,fecha:s.hoy,probabilidades:pr.porcentajes,nota:pr.nota,opcion:pr.opcion,respondeEn:abs};
  agendar(s,abs,'SIM_RESPUESTA',{caso:c.id,clave});
}
const casoVivo=(s,id)=>s.casos.find(x=>x.id===id&&x.estado==='ABIERTO'&&!x.pedido);

alLlegar('SIM_RESPUESTA',(s,ev)=>{
  const A=s.actividad;if(!A?.activo)return;
  const c=casoVivo(s,ev.caso),d=A.decisiones[ev.clave];
  if(!c||!d||!c.cotizacion||claveVersion(c)!==ev.clave||d.resuelto)return;   // versión reemplazada o caso ya resuelto: el evento caduca solo
  d.resuelto=true;
  try{
    if(d.decision==='ACEPTA')aceptar(s,c);
    else if(d.decision==='MODIFICA')modificar(s,c,d);
    else if(d.decision==='RECHAZA')rechazar(s,c);
  }catch(e){fallo(s,d.decision.toLowerCase(),e,{caso:c.id});}
});

function aceptar(s,c){
  const A=s.actividad,o=mejorOpcion(c);
  exigir(o,'Ya no hay una alternativa aprobada para aceptar.');
  aceptarAlternativa(s,c,o.id,{actor:AUTOR});
  c.confirmado={...(c.confirmado||{}),ventana:true,pago:true,precio:true};
  registrar(s,{caso:c.id,agente:'A1',nivel:'autoriza',actor:AUTOR,titulo:`El cliente aceptó ${c.cotizacion.id} v${c.cotizacion.version} (alternativa ${o.id})`,detalle:'Confirmó horario de recepción, forma de pago y precio.',regla:'COM-08 Antes de registrar el pedido el cliente confirma cada punto.'});
  A.cont.aceptadas++;
  let r=enviarSim(s,c);
  // Si la disponibilidad cambió desde que cotizó (otro pedido tomó el stock), el cliente automático acepta la mejor alternativa nueva (hasta 2 veces).
  for(let i=0;i<2&&!c.pedido&&r?.codigo==='PROMESA_ALTERNATIVA';i++){
    c.aceptacion=null;consultarDisponibilidad(s,c);
    const o2=mejorOpcion(c);if(!o2)break;
    aceptarAlternativa(s,c,o2.id,{actor:AUTOR});
    c.confirmado={...(c.confirmado||{}),ventana:true,pago:true,precio:true};
    r=enviarSim(s,c);
  }
  if(c.pedido)A.cont.pedidos++;
  else if(abonoPendiente(s,c)>0)agendar(s,enHorario(s,absDe(s)+entre(s,60,240)),'SIM_ABONO',{caso:c.id});
}
// El cliente decide si paga el abono inicial que Finanzas pidió. Si no lo paga en 24 horas, el pedido no avanza: o cambia a pago sin crédito (paga todo en la entrega) o el pedido queda esperando.
alLlegar('SIM_ABONO',(s,ev)=>{
  const A=s.actividad;if(!A?.activo)return;
  const c=casoVivo(s,ev.caso);if(!c)return;
  try{
    const monto=abonoPendiente(s,c);if(monto<=0)return;
    const prob=A.perfiles[c.cliente]?.abonoProb??85;
    if(entre(s,1,100)>prob&&!ev.segundo){
      registrar(s,{caso:c.id,agente:'A6',para:'A1',nivel:'alerta',actor:AUTOR,titulo:`El cliente aún no paga el abono inicial de ${soles(monto)}`,detalle:'El pedido no continúa mientras no se registre el abono. Finanzas espera 24 horas; si no llega, el cliente puede cambiar a pago sin crédito.',regla:'FIN-06 Sin abono inicial no avanza el pedido, salvo que el cliente pague todo en la entrega.'});
      registrarHistorial(s,{cliente:c.cliente,caso:c.id,tipo:'ABONO_NO_PAGADO',monto,detalle:`No pagó el abono inicial de ${soles(monto)} en el plazo inicial; el pedido queda detenido.`});
      agendar(s,absDe(s)+MIN_DIA,'SIM_ABONO',{caso:c.id,segundo:true});
      return;
    }
    if(ev.segundo&&entre(s,1,100)>50){cambiarASinCredito(s,c);return;}
    pagarAbono(s,c,{monto});A.cont.abonos++;
    registrarHistorial(s,{cliente:c.cliente,caso:c.id,tipo:'ABONO_RECIBIDO',monto,detalle:`Pagó el abono inicial de ${soles(monto)}. Finanzas lo confirmó y avisó a Comercial.`});
    registrar(s,{caso:c.id,agente:'A6',para:'A1',nivel:'ejecuta',actor:'Agente de Finanzas operativas',titulo:`Finanzas confirma el abono de ${soles(monto)} y avisa a Comercial`,detalle:'Comercial confirma con el cliente y el pedido continúa.',regla:'FIN-06 Con el abono inicial confirmado por Finanzas, Comercial continúa el pedido.'});
    enviarSim(s,c);if(c.pedido)A.cont.pedidos++;
  }catch(e){fallo(s,'abono',e,{caso:c.id});}
});
// Cambio a pago sin crédito: no hay línea ni abono; el cliente paga el total en la entrega.
function cambiarASinCredito(s,c){
  const A=s.actividad,antes=c.pago;
  c.pago='CONTADO';c.cambioPago={de:antes,a:'CONTADO',fecha:s.hoy};c.credito=null;
  anularAprobaciones(s,c.id,['CREDITO'],'El cliente cambió a pago sin crédito');
  registrar(s,{caso:c.id,agente:'A1',para:'A6',nivel:'ejecuta',actor:AUTOR,titulo:'El cliente cambia a pago sin crédito',detalle:'No hizo el abono inicial: pagará el total del pedido durante la entrega. Finanzas confirma ese pago antes de cerrar la venta.',regla:'FIN-06 Sin abono inicial, el pedido solo avanza con pago sin crédito en la entrega.'});
  registrarHistorial(s,{cliente:c.cliente,caso:c.id,tipo:'CAMBIO_SIN_CREDITO',detalle:'No pagó el abono inicial y cambió a pago sin crédito: pagará todo en la entrega.'});
  enviarSim(s,c);if(c.pedido)A.cont.pedidos++;
}
function modificar(s,c,d){
  const A=s.actividad,m=d.mod;
  A.cont.modificadas++;c.modificaciones=(c.modificaciones||0)+1;
  if(m.tipo==='CANTIDAD'){
    c.lineas=c.lineas.map(l=>({producto:l.producto,cajas:Math.max(1,Math.floor(l.cajas*m.factor))}));
  }else{
    // La entrega nunca pasa de 7 días después de pedir: si atrasarla la sacaría de ese margen, el cliente pide adelantarla.
    const lim=sumarDias(c.creado,7),piso=sumarDias(c.creado,1);
    let f=siguienteHabil(sumarDias(c.fechaSolicitada,m.dias));
    if(f>lim){f=sumarDias(c.fechaSolicitada,-m.dias);while(f>piso&&!esHabil(f))f=sumarDias(f,-1);if(f<piso||!esHabil(f))f=siguienteHabil(piso);}
    validarFechaEntrega(s,f);c.fechaSolicitada=f;
  }
  c.lineasSolicitadas=structuredClone(c.lineas);c.credito=null;anularAprobaciones(s,c.id,['CREDITO'],'El cliente pidió modificar el pedido');
  if(c.confirmado)c.confirmado.precio=false;
  registrar(s,{caso:c.id,agente:'A1',nivel:'ejecuta',actor:AUTOR,titulo:`El cliente pidió modificar ${c.cotizacion.id}: ${m.tipo==='CANTIDAD'?'menos cantidad':'otra fecha de entrega'}`,detalle:'Comercial recalcula la cotización y Planeamiento revalida la disponibilidad.',regla:'Una modificación genera una nueva versión de la cotización.'});
  cotizar(s,c,c.cotizacion.descuento,{contraoferta:true});consultarDisponibilidad(s,c);
  programarRespuesta(s,c);
}
function rechazar(s,c){
  const A=s.actividad;
  c.estado='ANULADO';liberarReservas(s,c.id,'El cliente rechazó la cotización');anularAprobaciones(s,c.id,['DESCUENTO','CREDITO','RESOLVER_CAMBIO'],'Cotización rechazada');
  A.cont.rechazadas++;
  registrar(s,{caso:c.id,agente:'A1',nivel:'rechaza',actor:AUTOR,titulo:`El cliente rechazó ${c.cotizacion.id} v${c.cotizacion.version}`,detalle:'Se liberaron solo los compromisos provisionales de este caso; no se creó ningún pedido.',regla:'Un rechazo no genera venta ni compromisos firmes.'});
}

// ---------- Cobros de clientes ----------
// Un cobro se programa solo cuando existe la obligación (factura o anticipo); su fecha sale del perfil de pago del cliente.
// Una factura a crédito se paga en 1 a 3 abonos que juntos suman el total: cada uno llega un día cualquiera entre la entrega y el vencimiento
// (con la probabilidad de puntualidad de cada cliente; si no, el último llega unos días tarde). Al contado se paga al entregar.
function programarCobros(s){
  const A=s.actividad;A.planes=A.planes||{};
  for(const f of s.cxc){
    if(f.saldo<=0.004||A.pendientes[f.id]||A.planes[f.id]>0)continue;
    if(f.cliente===CLIENTE_REAL)continue;                     // La Alameda paga cuando la persona lo registra
    const perfil=A.perfiles[f.cliente]||PERFIL_GENERICO,hoy=absDe(s),retraso=retrasoVigente(s,f.cliente)*MIN_DIA;
    if(f.anticipo||f.vence<=f.emitida){
      let abs=f.anticipo?hoy+entre(s,120,2880):absDeFecha(s,sumarDias(f.emitida>s.hoy?f.emitida:s.hoy,entre(s,0,1)),entre(s,540,960));
      abs=enHorario(s,Math.max(abs+retraso,hoy+entre(s,60,240)));
      A.pendientes[f.id]=true;agendar(s,abs,'SIM_COBRO',{factura:f.id,monto:'SALDO'});
      continue;
    }
    const [mn,mx]=perfil.abonos||[1,1],n=entre(s,mn,mx),saldo=f.saldo;
    const inicio=f.emitida>s.hoy?f.emitida:s.hoy,fin=f.vence>inicio?sumarDias(f.vence,-1):inicio;
    const puntual=u(s)<(perfil.pagoPuntual??0.9);
    const dias=Array.from({length:n},()=>entre(s,0,Math.max(0,entreDias(inicio,fin))));
    if(!puntual)dias[n-1]=Math.max(0,entreDias(inicio,fin))+entre(s,1,12);   // el último abono llega después del plazo
    dias.sort((a,b)=>a-b);
    let resto=saldo,anterior=hoy;
    for(let i=0;i<n;i++){
      let abs=absDeFecha(s,sumarDias(inicio,dias[i]),entre(s,540,960));
      abs=enHorario(s,Math.max(abs+retraso,hoy+entre(s,60,240),anterior+30));anterior=abs;
      const monto=i===n-1?'SALDO':dinero(Math.max(1,Math.min(resto-1,saldo*uniforme(s,0.2,0.5))));
      if(monto!=='SALDO')resto-=monto;
      agendar(s,abs,'SIM_COBRO',{factura:f.id,monto,plan:true});
    }
    A.planes[f.id]=n;
  }
}
// Morosidad extraordinaria (solo la provoca «Simular»): atrasa los pagos de un cliente durante unos días; no es azar del funcionamiento normal.
const retrasoVigente=(s,cliente)=>Math.max(0,...(s.actividad?.morosidad||[]).filter(m=>m.hasta>=s.hoy&&(m.cliente===cliente||m.cliente==='*')).map(m=>m.dias));
export function atrasarPagos(s,{cliente,dias,hasta}){
  s.actividad=s.actividad||{activo:false,semilla:s.politicas?.semilla??20261215,n:0,config:structuredClone(CONFIG_BASE),perfiles:perfilesDe(s),pendientes:{},parciales:{},decisiones:{},retrasoExtra:{},diaGenerado:null,hora:null,diario:[],mensual:[],anual:[],semanal:[],fallos:[],cont:{solicitudes:0,aceptadas:0,modificadas:0,rechazadas:0,sinRespuesta:0,pedidos:0,cobros:0,parciales:0,abonos:0,anuladas:0},desde:s.hoy};
  const A=s.actividad;A.morosidad=A.morosidad||[];
  A.morosidad.push({id:siguienteId(s,'MOR'),cliente,dias,desde:s.hoy,hasta});
  // Los cobros que ya estaban programados se corren esos mismos días: el cliente que se atrasa se atrasa en todo lo que debe.
  const E=wes(s);let movidos=0;
  for(const ev of E.agenda)if(ev.tipo==='SIM_COBRO'){const f=s.cxc.find(x=>x.id===ev.factura);if(f&&(cliente==='*'||f.cliente===cliente)){ev.t+=dias*MIN_DIA;movidos++;}}
  E.agenda.sort((a,b)=>a.t-b.t);
  return movidos;
}
alLlegar('SIM_COBRO',(s,ev)=>{
  const A=s.actividad;if(!A)return;
  delete A.pendientes[ev.factura];
  if(ev.plan&&A.planes?.[ev.factura]>0)A.planes[ev.factura]--;
  if(!A.activo){return;}
  const f=s.cxc.find(x=>x.id===ev.factura);if(!f||f.saldo<=0.004)return;
  try{
    const m=ev.monto==='SALDO'?f.saldo:Math.min(Number(ev.monto),f.saldo);
    const n=(A.parciales[f.id]?.n||0)+1;
    cobrar(s,{factura:f.id,monto:m,referencia:`SIM-${f.id}-${n}`},{actor:'Cliente (pago programado)'});
    A.cont.cobros++;
    if(f.saldo>0.004){A.parciales[f.id]={n,fecha:s.hoy};A.cont.parciales++;}
  }catch(e){fallo(s,'cobro',e,{factura:ev.factura});}
});

// ---------- Tareas periódicas ----------
function programarHora(s){
  const A=s.actividad,ahora=absDe(s),sig=(Math.floor(ahora/60+1e-9)+1)*60;
  if(A.hora&&A.hora>=sig)return;                      // ya hay una programada: no se duplica
  A.hora=sig;agendar(s,sig,'SIM_HORA',{menor:true,silencioso:true});
}
alLlegar('SIM_HORA',(s,ev)=>{
  const A=s.actividad;if(!A)return;
  A.hora=null;
  if(!A.activo)return;
  programarCobros(s);                                  // cada hora operativa: nuevas obligaciones → cobros futuros
  programarHora(s);
});

function limitar(lista,max){if(lista.length>max)lista.splice(0,lista.length-max);}
export function fotoDelDia(s){
  const abiertas=s.cxc.filter(f=>f.saldo>0.004&&!f.anticipo),vencidas=abiertas.filter(f=>f.vence<s.hoy);
  const E=estadosFinancieros(s);
  const caja=E.mayor.find(c=>c.cuenta===10)?.saldo||0;
  const porPagar=dinero(suma(s.compras.filter(c=>c.factura&&c.factura.estado==='APROBADA'),c=>c.factura.total));
  return {fecha:s.hoy,caja,porCobrar:dinero(suma(abiertas,f=>f.saldo)),vencido:dinero(suma(vencidas,f=>f.saldo)),porPagar,
    pedidosAbiertos:s.casos.filter(c=>c.estado==='ABIERTO'&&c.pedido).length,casosAbiertos:s.casos.filter(c=>c.estado==='ABIERTO'&&!c.pedido).length,
    ventas:E.resultados.ventas,resultado:E.resultados.resultado,documentos:{cxc:s.cxc.length,compras:s.compras.length,lotes:s.lotes.length,movimientos:s.movimientos.length}};
}
// Cierre de día: lo llama el reloj al cruzar la medianoche. Hace la tarea de cada frecuencia y nada más.
export function cierreDiaActividad(s){
  const A=s.actividad;if(!A?.activo)return;
  try{
    programarCobros(s);
    finanzasDia(s);
    // Cotizaciones vencidas sin respuesta: solo se liberan los compromisos provisionales.
    for(const c of s.casos.filter(x=>x.origenSim&&x.estado==='ABIERTO'&&!x.pedido&&x.cotizacion?.estado==='VENCIDA'&&x.cotizacion.vigencia<sumarDias(s.hoy,-1))){
      c.estado='ANULADO';liberarReservas(s,c.id,'La cotización venció sin respuesta del cliente');A.cont.anuladas++;
      registrar(s,{caso:c.id,agente:'A1',nivel:'consulta',titulo:`${c.id} cerrado: la cotización venció sin respuesta`,detalle:'Se liberaron las reservas temporales. No se generó pedido.',regla:'COM-05 La cotización vence y no genera pedido.'});
    }
    programarDia(s,s.hoy);                                                  // diario: demanda del día
    const f=fotoDelDia(s);A.diario.push(f);limitar(A.diario,400);          // diario: consolidación y liquidez
    if(dia(s.hoy)===1){A.semanal.push({fecha:s.hoy,...f});limitar(A.semanal,120);                  // semanal
      registrar(s,{agente:'A0',nivel:'consulta',titulo:`Revisión semanal ${s.hoy}`,detalle:`Caja ${f.caja.toFixed(2)}; por cobrar ${f.porCobrar.toFixed(2)} (vencido ${f.vencido.toFixed(2)}); ${f.pedidosAbiertos} pedidos abiertos.`,regla:'Semanal: tendencias, riesgos y presupuestos.'});}
    if(s.hoy.slice(8)==='01'){                                                                      // mensual: cierre contable y proyecciones
      const E=estadosFinancieros(s);
      A.mensual.push({mes:sumarDias(s.hoy,-1).slice(0,7),...f,cuadra:E.cuadra.libro&&E.cuadra.balance&&E.cuadra.caja});limitar(A.mensual,60);
      registrar(s,{agente:'A6',nivel:E.cuadra.libro&&E.cuadra.balance?'consulta':'alerta',titulo:`Cierre contable de ${sumarDias(s.hoy,-1).slice(0,7)}`,detalle:`Libro ${E.cuadra.libro?'cuadra':'NO cuadra'}; balance ${E.cuadra.balance?'cuadra':'NO cuadra'}; caja ${E.cuadra.caja?'conciliada con el libro':'con diferencia'}.`,regla:'Mensual: cierre contable y actualización de proyecciones.'});}
    if(s.hoy.slice(5)==='01-01'){A.anual.push({anio:Number(s.hoy.slice(0,4))-1,...f});
      registrar(s,{agente:'A0',nivel:'consulta',titulo:`Consolidación anual ${Number(s.hoy.slice(0,4))-1}`,detalle:`Ventas del año ${f.ventas.toFixed(2)}; resultado ${f.resultado.toFixed(2)}.`,regla:'Anual: desempeño y planificación económica.'});}
  }catch(e){fallo(s,'cierre',e);}
}

// Resumen para pantallas y pruebas.
export function resumenActividad(s){
  const A=s.actividad;if(!A)return {activa:false};
  const ag=wes(s).agenda.filter(e=>e.tipo?.startsWith('SIM_')&&!e.menor);
  return {activa:A.activo,semilla:A.semilla,desde:A.desde,contadores:{...A.cont},fallos:A.fallos.length,fallosInesperados:A.fallos.filter(f=>!f.esperado).length,
    pendientes:ag.length,proximos:ag.slice(0,8).map(e=>({abs:e.t,tipo:e.tipo,...(e.ev?{cliente:e.ev.cliente}:{}),...(e.caso?{caso:e.caso}:{}),...(e.factura?{factura:e.factura}:{})})),
    config:A.config};
}
