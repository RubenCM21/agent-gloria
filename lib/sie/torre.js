// Centro de control empresarial (Orquestación). Todo lo que muestra sale del estado real: ningún dato se inventa y ninguna
// animación de comunicación existe sin un evento que la respalde.
import {AGENTES,ROLES,suma,dinero,sumarDias,registrar,siguienteId,exigir,fd} from './base.js';
import {absDe,fechaDeAbs,hhmm,MIN_DIA} from './reloj.js';
import {simular,menuSimular,estadoCorrida} from './simulador.js';
import {genealogia} from './planta.js';
import {wes} from './wes.js';
import {resumenActividad} from './actividad.js';
import {estadosFinancieros,proyeccionCaja} from './contabilidad.js';
import {etapas} from './orquestador.js';

const por=(l,f)=>l.reduce((a,x)=>{(a[f(x)]=a[f(x)]||[]).push(x);return a;},{});
const nombreProd=(s,id)=>s.productos.find(p=>p.id===id)?.corto||id;
const nombreCli=(s,id)=>s.clientes.find(c=>c.id===id)?.nombre||id;
const AG_NOMBRE=Object.fromEntries(AGENTES.map(a=>[a.id,a.nombre]));

// ---------- Combinaciones de «Simular» (varios agentes a la vez) ----------
// Cada componente es un hecho que ya existe en el simulador de su agente. Si el estado no lo permite, no se elige (no hay recursos inventados).
export const COMBINACIONES=[
  {id:'lote_y_falla',nombre:'Bloqueo de lote y falla de máquina simultáneos',partes:[['QM','lote'],['PM','falla']]},
  {id:'faltante_y_demanda',nombre:'Faltante de envases y pedido extraordinario',partes:[['A3','faltante_envases'],['A1','pedido']]},
  {id:'vehiculo_y_urgente',nombre:'Avería de camión y pedido urgente',partes:[['A5','veh_averia'],['A1','pedido']]},
  {id:'falla_y_costos',nombre:'Falla grave de producción y alza de costos del proveedor',partes:[['PM','falla_grave'],['A3','incremento_precio']]},
  {id:'almacen_y_transporte',nombre:'Incidente de almacén y retraso en ruta',partes:[['A4','ALEATORIA'],['A5','ruta']]},
  {id:'moroso_y_pagos',nombre:'Cliente moroso con compras por pagar próximas',partes:[['A6','moroso'],['A3','retraso']]},
  {id:'externa_y_liquidez',nombre:'Capacidad externa necesaria y crisis de liquidez',partes:[['PM','falla_grave'],['A6','liquidez']]},
  {id:'compiten',nombre:'Varias incidencias que compiten por recursos',partes:[['QM','lote'],['PM','falla'],['A5','ruta'],['A6','moroso']]}
];
const elegible=(m,agente,tipo)=>{
  const h=(m[agente]||[]).find(x=>x.id===tipo);
  if(tipo==='ALEATORIA')return (m[agente]||[]).some(x=>!x.soloElegido&&!x.falta);
  return !!h&&!h.falta;
};
export function menuCombinaciones(s){
  const m=menuSimular(s);
  return [...COMBINACIONES.map(c=>({id:c.id,nombre:c.nombre,partes:c.partes.map(([a,t])=>({agente:a,tipo:t,agenteNombre:AG_NOMBRE[a],ok:elegible(m,a,t),falta:t==='ALEATORIA'?null:(m[a]||[]).find(x=>x.id===t)?.falta||null})),
    elegible:c.partes.some(([a,t])=>elegible(m,a,t))})),
    {id:'aleatoria',nombre:'Combinación aleatoria de hechos elegibles',partes:[],elegible:true}];
}
const mezclar=(lista,r)=>{const a=[...lista];for(let i=a.length-1;i>0;i--){const j=Math.floor(r()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;};
function mulberry(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}

// Provoca un conjunto de hechos a la vez y abre UNA incidencia de Orquestación que los sigue hasta cerrarse.
// El Orquestador no decide la solución: cada módulo responde con sus propias reglas; aquí solo se coordina y se registra.
export function simularCombinada(s,{combo='aleatoria',semilla}={},{actor='Simulación'}={}){
  const m=menuSimular(s),base=semilla===undefined||semilla===''||semilla===null?(Number(s.sim?.n||0)*2654435761+s.eventos.length)>>>0:Number(semilla)>>>0;
  let partes;
  if(combo==='aleatoria'){
    // Solo hechos posibles hoy, de agentes distintos; el orden y la elección salen de la semilla, no de un recurso inventado.
    const porAgente={};
    for(const [a,l] of Object.entries(m)){const ok=l.filter(h=>!h.falta).map(h=>h.id);if(ok.length)porAgente[a]=ok;}
    const agentes=mezclar(Object.keys(porAgente),mulberry(base));
    partes=agentes.slice(0,2+(base%2)).map(a=>[a,mezclar(porAgente[a],mulberry(base+7))[0]]);
  }else{
    const def=COMBINACIONES.find(c=>c.id===combo);exigir(def,'Esa combinación no existe.');
    partes=def.partes;
  }
  const aplicables=partes.filter(([a,t])=>elegible(m,a,t)),omitidas=partes.filter(([a,t])=>!elegible(m,a,t));
  s.incidenciasOrq=s.incidenciasOrq||[];
  const id=siguienteId(s,'INC');
  const abs=absDe(s),n0=s.eventos.length;
  if(!aplicables.length){
    registrar(s,{agente:'A0',nivel:'consulta',actor,titulo:`${id}: simulación combinada sin efecto`,detalle:`Ningún componente es posible con el estado actual: ${omitidas.map(([a,t])=>`${AG_NOMBRE[a]} (${t})`).join(', ')}.`,regla:'La simulación solo genera hechos posibles con el estado actual.'});
    return {id,aplicado:false,mensaje:'Ningún componente de la combinación es posible ahora.'};
  }
  const corridas=[];
  aplicables.forEach(([a,t],i)=>{
    const r=simular(s,{agente:a,semilla:(base+i*101)>>>0,tipo:t},{actor});
    if(r.aplicado)corridas.push(r.id);
  });
  const nombre=combo==='aleatoria'?'Combinación aleatoria de hechos elegibles':COMBINACIONES.find(c=>c.id===combo).nombre;
  const inc={id,combo,nombre,semilla:base,detectada:{fecha:s.hoy,abs},corridas,omitidas:omitidas.map(([a,t])=>`${AG_NOMBRE[a]}: ${t}`),costos0:{contingencias:(s.contingencias||[]).length,compras:s.compras.length},
    hitos:[{estado:'DETECTADO',fecha:s.hoy,abs,detalle:`${corridas.length} hecho${corridas.length>1?'s':''} simultáneo${corridas.length>1?'s':''}`}],cerrada:null};
  s.incidenciasOrq.push(inc);
  registrar(s,{agente:'A0',nivel:'alerta',actor,titulo:`${id}: ${nombre}`,detalle:`Hechos provocados: ${corridas.join(', ')}. Los módulos responden con sus reglas; Orquestación coordina y registra.${omitidas.length?` No elegibles ahora: ${inc.omitidas.join('; ')}.`:''} Semilla ${base}.`,
    regla:'Las incidencias combinadas usan solo recursos reales; la solución sale de los módulos, no del azar.'});
  for(const e of s.eventos.slice(n0))e.inc=e.inc||id;
  actualizarIncidencias(s);
  return {id,aplicado:true,titulo:nombre,corridas,semilla:base};
}

// ---------- Seguimiento de incidencias ----------
export const ESTADOS_INC=['DETECTADO','EN_EVALUACION','SOLUCION_SELECCIONADA','RECURSOS_COMPROMETIDOS','EN_EJECUCION','RESUELTO','SIN_SOLUCION_FACTIBLE','CERRADO'];
const refs=(s,inc)=>inc.corridas.map(id=>(s.sim?.corridas||[]).find(c=>c.id===id)).filter(Boolean);
function evaluar(s,inc){
  const cs=refs(s,inc),ev=s.eventos.filter(e=>cs.some(c=>e.sim===c.id)||e.inc===inc.id);
  const vivos=cs.filter(c=>estadoCorrida(s,c)==='ABIERTO');
  const sin=ev.some(e=>/sin alternativa|no factible|sin soluci[oó]n|no se puede resolver|no hay capacidad/i.test(`${e.titulo} ${e.detalle}`));
  const eval1=ev.some(e=>e.agente!=='A0'&&['consulta','alerta','propone','bloquea'].includes(e.nivel));
  const sel=ev.some(e=>e.agente!=='A0'&&['ejecuta','autoriza'].includes(e.nivel));
  const recursos=cs.some(c=>c.ref)&&(vivos.length>0||cs.every(c=>estadoCorrida(s,c)==='RESUELTO'));
  return {cs,ev,vivos,sin,eval1,sel,recursos};
}
// Cada estado se agrega una sola vez y solo cuando sus hechos ya ocurrieron: una propuesta suelta no cuenta como resuelta.
export function actualizarIncidencias(s){
  for(const inc of s.incidenciasOrq||[]){
    if(inc.cerrada)continue;
    const x=evaluar(s,inc),tiene=e=>inc.hitos.some(h=>h.estado===e);
    const poner=(estado,detalle)=>{if(!tiene(estado))inc.hitos.push({estado,fecha:s.hoy,abs:absDe(s),detalle});};
    if(x.eval1)poner('EN_EVALUACION',`${new Set(x.ev.filter(e=>e.agente!=='A0').map(e=>e.agente)).size} agentes evaluaron`);
    if(x.sel)poner('SOLUCION_SELECCIONADA','Los módulos eligieron su respuesta con sus reglas');
    if(x.sel&&x.recursos)poner('RECURSOS_COMPROMETIDOS','Órdenes, reservas o compras creadas');
    if(x.sel&&x.vivos.length)poner('EN_EJECUCION',`${x.vivos.length} hecho${x.vivos.length>1?'s':''} en ejecución`);
    if(x.sin&&x.vivos.length)poner('SIN_SOLUCION_FACTIBLE','Un módulo informó que no hay alternativa factible');
    if(!x.vivos.length&&x.cs.length){poner('RESUELTO','Todos los hechos quedaron resueltos');
      const r=inc.hitos.find(h=>h.estado==='RESUELTO');
      if(r&&s.hoy>r.fecha){poner('CERRADO','Cerrada al día siguiente de resolverse');inc.cerrada={fecha:s.hoy,abs:absDe(s)};}}
  }
}
const estadoDe=inc=>inc.hitos.at(-1).estado;
export function vistaIncidencias(s){
  const lista=(s.incidenciasOrq||[]).map(inc=>{
    const x=evaluar(s,inc);
    const nuevosGastos=suma((s.contingencias||[]).slice(inc.costos0.contingencias),g=>g.total||0);
    const nuevasCompras=suma(s.compras.slice(inc.costos0.compras),c=>c.subtotal||0);
    const resuelto=inc.hitos.find(h=>h.estado==='RESUELTO');
    return {id:inc.id,nombre:inc.nombre,semilla:inc.semilla,estado:estadoDe(inc),detectada:inc.detectada,hitos:inc.hitos,omitidas:inc.omitidas,
      hechos:x.cs.map(c=>({id:c.id,agente:c.agente,agenteNombre:AG_NOMBRE[c.agente],titulo:c.titulo,detalle:c.detalle,severidad:c.severidad,estado:estadoCorrida(s,c),ref:c.ref||null})),
      agentes:[...new Set(x.ev.map(e=>e.agente))],
      evaluaciones:x.ev.filter(e=>e.agente!=='A0'&&['consulta','alerta','propone','bloquea'].includes(e.nivel)).slice(-8).map(e=>({fecha:e.fecha,agente:e.agente,nivel:e.nivel,titulo:e.titulo,detalle:e.detalle})),
      descartadas:x.ev.filter(e=>['rechaza','bloquea'].includes(e.nivel)).slice(-6).map(e=>({fecha:e.fecha,agente:e.agente,titulo:e.titulo,detalle:e.detalle})),
      soluciones:x.ev.filter(e=>e.agente!=='A0'&&['ejecuta','autoriza'].includes(e.nivel)).slice(-8).map(e=>({fecha:e.fecha,agente:e.agente,titulo:e.titulo,detalle:e.detalle})),
      costo:{registrado:dinero(nuevosGastos+nuevasCompras),gastos:dinero(nuevosGastos),compras:dinero(nuevasCompras),nota:'Gastos de terceros y compras creados desde que se detectó; no incluye el valor de la producción afectada.'},
      tiempo:resuelto?{efectivoMin:Math.round(resuelto.abs-inc.detectada.abs)}:null,
      resultado:inc.cerrada||resuelto?`Resuelta el ${fd(s,resuelto.fecha)} en ${Math.round((resuelto.abs-inc.detectada.abs)/60*10)/10} h simuladas.`:null};
  });
  return lista.reverse();
}
// Hechos simulados desde cada agente (una sola causa): también se muestran, con un estado más simple.
export function incidenciasSueltas(s){
  const enCombo=new Set((s.incidenciasOrq||[]).flatMap(i=>i.corridas));
  return (s.sim?.corridas||[]).filter(c=>c.incidente&&!enCombo.has(c.id)).map(c=>{
    const e=estadoCorrida(s,c);
    return {id:c.id,agente:c.agente,agenteNombre:AG_NOMBRE[c.agente],fecha:c.fecha,titulo:c.titulo,detalle:c.detalle,severidad:c.severidad,estado:e==='RESUELTO'?'RESUELTO':'EN_EJECUCION'};
  }).reverse();
}

// ---------- Procesos, flujo y decisiones ----------
function enRiesgo(s,casos){
  const r=[];
  for(const c of casos.filter(x=>x.estado==='ABIERTO')){
    const tarde=(c.entregas||[]).find(e=>!['ENTREGADA','ENTREGA_PARCIAL','RECHAZADA','ANULADA'].includes(e.estado)&&e.fecha<s.hoy);
    if(tarde)r.push({caso:c.id,motivo:`La entrega ${tarde.n} debía salir el ${fd(s,tarde.fecha)} y sigue ${tarde.estado.toLowerCase()}`});
    else if(c.pedido&&(c.entregas||[]).some(e=>e.bloqueada))r.push({caso:c.id,motivo:'Una entrega está bloqueada'});
    else if(c.cotizacion&&!c.pedido&&c.atencion)r.push({caso:c.id,motivo:c.atencion.causa});
  }
  return r;
}
const GRAFO=['A1','A2','A3','PM','QM','A4','A5','A6'];
export function vistaFlujo(s){
  const ev=s.eventos.slice(-600),limite=sumarDias(s.hoy,-1);
  const m=new Map();
  for(const e of ev){
    if(!e.para||!AG_NOMBRE[e.agente]&&e.agente!=='A0')continue;
    const k=`${e.agente}>${e.para}`,x=m.get(k)||{de:e.agente,para:e.para,n:0,ultima:null,titulo:null};
    x.n++;x.ultima=e.fecha;x.titulo=e.titulo;m.set(k,x);
  }
  const aristas=[...m.values()].filter(a=>a.ultima>=limite).sort((a,b)=>b.n-a.n).slice(0,24);
  const nodos=['A0',...GRAFO].map(id=>({id,nombre:AG_NOMBRE[id]||id,eventos:s.eventos.filter(e=>e.agente===id&&e.fecha>=limite).length}));
  const e0=s.eventos.at(-1);
  return {nodos,aristas,reciente:e0?{fecha:e0.fecha,agente:e0.agente,para:e0.para||null,titulo:e0.titulo}:null,
    nota:aristas.length?'Cada línea existe porque un agente le pasó trabajo a otro en las últimas 24 h simuladas.':'Todavía no hay traspasos entre agentes en las últimas 24 h simuladas.'};
}
export function vistaProcesos(s){
  const lim=25,nuevos=l=>[...l].reverse().slice(0,lim);
  const pedidos=nuevos(s.casos).map(c=>({tipo:c.pedido?'pedido':'cotizacion',id:c.id,titulo:c.pedido?`${c.pedido.id} · ${nombreCli(s,c.cliente)}`:`${c.cotizacion?.id||'Solicitud'} · ${nombreCli(s,c.cliente)}`,
    estado:c.estado,detalle:c.lineas.map(l=>`${l.cajas} ${nombreProd(s,l.producto)}`).join(', '),fecha:c.creado,monto:c.pedido?.total??c.cotizacion?.total??null,auto:!!c.origenSim}));
  const compras=nuevos(s.compras).map(c=>({tipo:'compra',id:c.id,titulo:`${c.id} · ${s.materiales.find(m=>m.id===c.material)?.nombre||c.material}`,estado:c.estado,detalle:`${c.proveedorNombre.replace(/ \(ficticio[^)]*\)/,'')} · llega ${fd(s,c.eta)}`,fecha:c.creada,monto:c.subtotal}));
  const ops=nuevos(s.plan).map(p=>({tipo:'op',id:p.id,titulo:`${p.id} · ${nombreProd(s,p.producto)}`,estado:p.estado,detalle:`${p.cantidad} cajas el ${fd(s,p.fecha)}`,fecha:p.fecha,monto:null}));
  const entregas=nuevos(s.casos.flatMap(c=>(c.entregas||[]).map(e=>({c,e})))).map(({c,e})=>({tipo:'entrega',id:`${c.id}#${e.n}`,titulo:`Entrega ${e.n} de ${c.id}${e.guia?` · ${e.guia.id}`:''}`,estado:e.estado,detalle:nombreCli(s,c.cliente),fecha:e.fecha,monto:null}));
  const facturas=nuevos(s.cxc).map(f=>({tipo:'factura',id:f.id,titulo:`${f.id}${f.anticipo?' (anticipo)':''} · ${nombreCli(s,f.cliente)}`,estado:f.estado,detalle:`Saldo ${f.saldo.toFixed(2)} · vence ${fd(s,f.vence)}`,fecha:f.emitida,monto:f.total}));
  const cobros=nuevos(s.movimientos.filter(m=>m.tipo==='INGRESO')).map(m=>({tipo:'cobro',id:m.id,titulo:`${m.ref} → ${m.doc}`,estado:'APLICADO',detalle:'',fecha:m.fecha,monto:m.importe}));
  return {pedido:pedidos,compra:compras,op:ops,entrega:entregas,factura:facturas,cobro:cobros};
}
export function vistaDecisiones(s){
  const dec=s.eventos.filter(e=>e.nivel==='autoriza'||e.regla&&/^(ORQ|FIN)/.test(e.regla)).slice(-60).reverse()
    .map(e=>({id:e.id,fecha:e.fecha,agente:e.agente,actor:e.actor||null,titulo:e.titulo,detalle:e.detalle,regla:e.regla,caso:e.caso,datos:e.datos||[]}));
  const aprob=s.aprobaciones.filter(a=>a.estado!=='PENDIENTE').slice(-25).reverse().map(a=>({id:a.id,fecha:a.fechaDecision||a.fecha||null,agente:a.agente,actor:ROLES[a.rol]||a.rol,titulo:a.titulo,detalle:a.motivoDecision||a.detalle||'',estado:a.estado,caso:a.caso}));
  return {decisiones:dec,aprobaciones:aprob};
}

// ---------- Estado general ----------
export function vistaEstadoGeneral(s,casos){
  const hoyMenos=sumarDias(s.hoy,-1);
  const activos=new Set(s.eventos.filter(e=>e.fecha>=hoyMenos&&AG_NOMBRE[e.agente]).map(e=>e.agente));
  const abiertas=s.cxc.filter(f=>f.saldo>0.004&&!f.anticipo),vencidas=abiertas.filter(f=>f.vence<s.hoy);
  const pend=s.aprobaciones.filter(a=>a.estado==='PENDIENTE');
  const E=estadosFinancieros(s),P=proyeccionCaja(s);
  const sueltas=incidenciasSueltas(s).filter(x=>x.estado!=='RESUELTO');
  const combos=vistaIncidencias(s).filter(x=>!['CERRADO','RESUELTO'].includes(x.estado));
  const riesgos=enRiesgo(s,casos);
  const restr=[];
  if(vencidas.length)restr.push(`${vencidas.length} factura${vencidas.length>1?'s':''} vencida${vencidas.length>1?'s':''} por ${dinero(suma(vencidas,f=>f.saldo)).toFixed(2)}`);
  const cred=pend.filter(a=>['CREDITO','EXCESO'].includes(a.tipo));if(cred.length)restr.push(`${cred.length} autorización${cred.length>1?'es':''} de crédito o pago pendiente${cred.length>1?'s':''}`);
  if(P.deficit)restr.push('Déficit de caja proyectado en las próximas semanas');
  if(!E.cuadra.libro||!E.cuadra.balance)restr.push('El libro contable no cuadra');
  const A=resumenActividad(s),sig=wes(s).agenda.find(x=>!x.menor);
  // Cómo va cada pedido abierto: en qué tramo de la cadena está hoy (solo cuenta el paso actual de cada pedido).
  const GRUPO={solicitud:'cotizando',cotizacion:'cotizando',promesa:'cotizando',credito:'cotizando',pedido:'preparando',preparacion:'preparando',produccion:'preparando',despacho:'entregando',entrega:'entregando',factura:'cobrando',cobro:'cobrando',conciliacion:'cobrando'};
  const embudo={cotizando:0,preparando:0,entregando:0,cobrando:0,cerrados:0};
  for(const c of s.casos){
    if(c.estado==='CERRADO'){embudo.cerrados++;continue;}
    if(c.estado!=='ABIERTO')continue;
    const l=etapas(s,c),a=l.find(x=>x.estado==='actual'||x.estado==='alerta')||l.find(x=>x.estado==='pendiente');
    embudo[GRUPO[a?.id]||'preparando']++;
  }
  const limite24=sumarDias(s.hoy,-1);
  const agentes=Object.keys(AG_NOMBRE).map(id=>({id,nombre:AG_NOMBRE[id],eventos:s.eventos.filter(e=>e.agente===id&&e.fecha>=limite24).length,pendientes:pend.filter(a=>a.agente===id).length}));
  const decisionesPendientes=pend.slice(0,6).map(a=>({id:a.id,titulo:a.titulo,agente:a.agente,rol:ROLES[a.rol]||a.rol,caso:a.caso||null}));
  return {embudo,agentes,decisionesPendientes,totalPendientes:pend.length,agentesActivos:activos.size,agentesTotal:Object.keys(AG_NOMBRE).length,
    enEjecucion:casos.filter(c=>c.estado==='ABIERTO'&&c.pedido).length,cotizando:casos.filter(c=>c.estado==='ABIERTO'&&!c.pedido).length,completados:casos.filter(c=>c.estado==='CERRADO').length,
    enRiesgo:riesgos,incidenciasActivas:sueltas.length+combos.length,restricciones:restr,
    caja:E.mayor.find(c=>c.cuenta===10)?.saldo||0,
    reloj:{fecha:s.hoy,hora:hhmm(s.min??0),corriendo:!!s.reloj?.corriendo,vel:s.reloj?.vel,proximo:sig?{fecha:fechaDeAbs(s,sig.t),hora:hhmm(sig.t),tipo:sig.tipo}:null},
    actividad:A.semilla===undefined?{activa:false}:{activa:A.activa,semilla:A.semilla,contadores:A.contadores,fallos:A.fallos,fallosInesperados:A.fallosInesperados,pendientes:A.pendientes,desde:A.desde,
      proximos:A.proximos.map(x=>({...x,fecha:fechaDeAbs(s,x.abs),hora:hhmm(x.abs)})),demanda:A.config.solicitudesPorDiaHabil}};
}

export function vistaTorre(s,casos){
  actualizarIncidencias(s);
  return {general:vistaEstadoGeneral(s,casos),flujo:vistaFlujo(s),procesos:vistaProcesos(s),incidencias:{combinadas:vistaIncidencias(s),sueltas:incidenciasSueltas(s),menu:menuCombinaciones(s),estados:ESTADOS_INC},
    decisiones:vistaDecisiones(s),total:s.eventos.length};
}

// ---------- Trazabilidad completa de un proceso ----------
const menciona=(e,id)=>`${e.titulo||''} ${e.detalle||''}`.includes(id)||(e.datos||[]).some(d=>String(d[1]).includes(id));
const paso=e=>({fecha:e.fecha,agente:e.agente,agenteNombre:AG_NOMBRE[e.agente]||e.agente,para:e.para||null,nivel:e.nivel,titulo:e.titulo,detalle:e.detalle||'',regla:e.regla||'',actor:e.actor||null});
export function traza(s,tipo,id){
  const ev=(f)=>s.eventos.filter(f).map(paso).slice(-60);
  if(tipo==='pedido'||tipo==='cotizacion'){
    const c=s.casos.find(x=>x.id===id);exigir(c,'No encontré ese caso.',{status:404});
    const docs=[];
    if(c.cotizacion)docs.push(['Cotización',`${c.cotizacion.id} v${c.cotizacion.version}`,c.cotizacion.estado]);
    if(c.pedido)docs.push(['Pedido',c.pedido.id,`S/ ${c.pedido.total.toFixed(2)}`]);
    for(const r of s.reservas.filter(r=>r.caso===c.id))docs.push(['Reserva',r.id,`${r.cajas} cajas${r.lote?` del lote ${r.lote}`:''} · ${r.estado.toLowerCase()}`]);
    for(const l of new Set(s.reservas.filter(r=>r.caso===c.id&&r.lote).map(r=>r.lote))){const lo=s.lotes.find(x=>x.id===l);if(lo)docs.push(['Lote / OP',`${lo.id} / ${lo.origen}`,lo.estado.toLowerCase()]);}
    for(const e of c.entregas||[]){
      docs.push(['Entrega',`${c.id}#${e.n}`,e.estado.toLowerCase()]);
      if(e.guia)docs.push(['Guía de remisión',e.guia.id,e.guia.placa||'']);
      if(e.pod)docs.push(['Constancia de entrega',e.pod.receptor||'recibida',e.pod.hora||'']);
      if(e.factura)docs.push(['Factura',e.factura,s.cxc.find(f=>f.id===e.factura)?.estado.toLowerCase()||'']);
    }
    for(const f of s.cxc.filter(x=>x.caso===c.id&&x.anticipo))docs.push(['Anticipo',f.id,f.estado.toLowerCase()]);
    for(const m of s.movimientos.filter(m=>m.caso===c.id))docs.push(['Cobro',m.ref,`S/ ${m.importe.toFixed(2)} el ${fd(s,m.fecha)}`]);
    return {tipo,id,titulo:`${c.pedido?c.pedido.id:'Solicitud'} · ${nombreCli(s,c.cliente)}`,estado:c.estado,documentos:docs,pasos:ev(e=>e.caso===c.id),
      resumen:[['Cliente',nombreCli(s,c.cliente)],['Creado',fd(s,c.creado)],['Entrega pedida',fd(s,c.fechaSolicitada)],['Pago',c.pago],['Origen',c.origenSim?'Cliente simulado (automático)':'Manual o chat']]};
  }
  if(tipo==='compra'){
    const c=s.compras.find(x=>x.id===id);exigir(c,'No encontré esa compra.',{status:404});
    const docs=[['Orden de compra',c.id,c.estado.toLowerCase()],...(c.recepciones||[]).map((r,i)=>['Recepción',`${c.id}-R${i+1}`,`${r.aceptada} de ${r.recibida} aceptadas el ${fd(s,r.fecha)}`])];
    if(c.factura)docs.push(['Factura del proveedor',c.factura.id,c.factura.estado.toLowerCase()]);
    if(c.pago)docs.push(['Pago',c.pago.ref,`S/ ${c.pago.monto.toFixed(2)} el ${fd(s,c.pago.fecha)}`]);
    return {tipo,id,titulo:`${c.id} · ${s.materiales.find(m=>m.id===c.material)?.nombre||c.material}`,estado:c.estado,documentos:docs,pasos:ev(e=>menciona(e,c.id)||c.factura&&menciona(e,c.factura.id)),
      resumen:[['Proveedor',c.proveedorNombre],['Cantidad',String(c.cantidad)],['Precio',`S/ ${c.precio}`],['Llega',fd(s,c.eta)],['Motivo de elección',c.comparacion?.motivo||c.comparacion?.criterio||'Ver comparación de proveedores en Abastecimiento']]};
  }
  if(tipo==='op'){
    const p=s.plan.find(x=>x.id===id);exigir(p,'No encontré esa orden.',{status:404});
    const g=p.lote?genealogia(s,p.lote):null;
    const docs=[['Orden de producción',p.id,p.estado.toLowerCase()]];
    if(g){docs.push(['Lote',g.lote,`${g.cajas} cajas · ${g.estado.toLowerCase()}`]);for(const e of g.entregas)docs.push(['Entrega',`${e.caso}#${e.entrega}`,`${e.cajas} cajas · ${e.estado.toLowerCase()}`]);for(const e of g.entregas.filter(x=>x.factura))docs.push(['Factura',e.factura,'']);}
    const lote=p.lote?s.lotes.find(l=>l.id===p.lote):null;
    return {tipo,id,titulo:`${p.id} · ${nombreProd(s,p.producto)}`,estado:p.estado,documentos:docs,pasos:ev(e=>menciona(e,p.id)||p.lote&&menciona(e,p.lote)),
      resumen:[['Producto',nombreProd(s,p.producto)],['Cantidad',`${p.cantidad} cajas (${p.comprometido||0} comprometidas)`],['Fecha',fd(s,p.fecha)],['Origen',p.tipo||'—'],['Costo estándar',lote?`S/ ${(lote.cajas*(s.productos.find(x=>x.id===p.producto)?.costo||0)).toFixed(2)}`:'—']]};
  }
  if(tipo==='entrega'){
    const [cid,n]=id.split('#'),c=s.casos.find(x=>x.id===cid),e=c?.entregas.find(x=>String(x.n)===n);exigir(e,'No encontré esa entrega.',{status:404});
    return {tipo,id,titulo:`Entrega ${n} de ${cid}`,estado:e.estado,documentos:[...(e.guia?[['Guía de remisión',e.guia.id,e.guia.placa||'']]:[]),...(e.factura?[['Factura',e.factura,'']]:[])],
      pasos:ev(x=>x.caso===cid&&menciona(x,`entrega ${n}`)||x.caso===cid&&/entrega/i.test(x.titulo||'')),resumen:[['Cliente',nombreCli(s,c.cliente)],['Fecha',fd(s,e.fecha)]]};
  }
  if(tipo==='factura'||tipo==='cobro'){
    const fid=tipo==='cobro'?s.movimientos.find(m=>m.id===id)?.doc:id,f=s.cxc.find(x=>x.id===fid);exigir(f,'No encontré esa factura.',{status:404});
    const docs=[['Factura',f.id,f.estado.toLowerCase()],...s.movimientos.filter(m=>m.doc===f.id).map(m=>['Cobro',m.ref,`S/ ${m.importe.toFixed(2)} el ${fd(s,m.fecha)}`])];
    if(f.caso)docs.unshift(['Pedido de origen',f.caso,'']);
    return {tipo,id:f.id,titulo:`${f.id} · ${nombreCli(s,f.cliente)}`,estado:f.estado,documentos:docs,pasos:ev(e=>menciona(e,f.id)),
      resumen:[['Total',`S/ ${f.total.toFixed(2)}`],['Cobrado',`S/ ${f.cobrado.toFixed(2)}`],['Saldo',`S/ ${f.saldo.toFixed(2)}`],['Vence',fd(s,f.vence)]]};
  }
  throw new Error('Tipo de proceso desconocido.');
}
