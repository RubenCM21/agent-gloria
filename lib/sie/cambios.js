// Cambios de promesa: detectar qué compromiso se rompe, proponer, validar (Planeamiento) y aceptar (cliente).
// Proponer no cambia el plan. La promesa original queda congelada.
import {sumarDias,siguienteHabil,esHabil,esFecha,suma,fd,producto,registrar,siguienteId,pedirAprobacion,anularAprobaciones,exigir,textoLineas,ROLES} from './base.js';
import {cobertura,capacidad,loteSirve,reservadoEnLote,ganchosPlan} from './planeamiento.js';
import {calcularCotizacion,consultarDisponibilidad} from './comercial.js';
import {devolverPicking} from './wms.js';
import {buscarRefuerzo,aplicarRefuerzo,cubiertoSinRefuerzo,OPCIONES_INCIDENCIA} from './refuerzo.js';

const ABIERTOS=['POR_PLANEAMIENTO','POR_CLIENTE'];
const MOVIBLES=['PENDIENTE','PREPARADA','GUIA'];
export const cambioAbierto=(c,n)=>c.cambios?.find(x=>x.entrega===n&&ABIERTOS.includes(x.estado));
const porProducto=lista=>Object.entries(lista.reduce((m,x)=>(m[x.producto]=(m[x.producto]||0)+x.cajas,m),{})).map(([p,cajas])=>({producto:p,cajas}));

// Cajas reservadas que ya no tienen respaldo (parada, rechazo, retención o faltante de lote).
export function afectadas(s,c){
  const mapa=new Map(),exceso={};
  const propias=s.reservas.filter(r=>r.estado==='ACTIVA'&&r.caso===c.id).reverse();
  for(const r of propias){
    let falta=0;
    if(r.plan){
      const pl=s.plan.find(x=>x.id===r.plan);
      if(!pl||pl.estado!=='PROGRAMADO')falta=r.cajas;
      else{
        const k='P'+pl.id;if(exceso[k]===undefined)exceso[k]=Math.max(0,-capacidad(s,pl).libre);
        falta=Math.min(r.cajas,exceso[k]);exceso[k]-=falta;
      }
    }else if(r.lote){
      const l=s.lotes.find(x=>x.id===r.lote);
      if(!loteSirve(s,r)){
        const sano=l&&!['RECHAZADO','RETENIDO'].includes(l.estado)&&!(l.estado==='EN_INSPECCION'&&!r.desdePlan);
        if(!sano)falta=r.cajas;
        else{const k='L'+l.id;if(exceso[k]===undefined)exceso[k]=Math.max(0,reservadoEnLote(s,l.id)-l.cajas);falta=Math.min(r.cajas,exceso[k]);exceso[k]-=falta;}
      }
    }
    if(falta>0){if(!mapa.has(r.entrega))mapa.set(r.entrega,[]);mapa.get(r.entrega).push({reserva:r.id,producto:r.producto,cajas:falta});}
  }
  return mapa;
}

function quitarReservas(s,lista,motivo){
  for(const x of lista){
    const r=s.reservas.find(y=>y.id===x.reserva);
    if(!r||r.estado!=='ACTIVA')continue;
    if(x.cajas>=r.cajas){r.estado='LIBERADA';r.motivo=motivo;}else r.cajas-=x.cajas;
  }
}

export function proponerCambio(s,c,n,{causa,fecha=null,origen='OPERACION'}){
  const e=c.entregas?.find(x=>x.n===n);
  exigir(e&&MOVIBLES.includes(e.estado),'Solo se cambia una entrega que aún no salió.',{regla:'Control de cambios'});
  exigir(!cambioAbierto(c,n),`La entrega ${n} ya tiene un cambio pendiente.`);
  const copia=structuredClone(s);
  let lineas,total,quitar;
  if(fecha){
    exigir(esFecha(fecha)&&fecha>s.hoy,'La fecha nueva debe ser posterior a hoy.');
    exigir(esHabil(fecha),'No se entrega domingos ni feriados.');
    exigir(fecha!==e.fecha,'Esa ya es la fecha comprometida.');
    quitar=s.reservas.filter(r=>r.estado==='ACTIVA'&&r.caso===c.id&&r.entrega===n).map(r=>({reserva:r.id,producto:r.producto,cajas:r.cajas}));
    lineas=e.lineas.map(l=>({producto:l.producto,cajas:l.cajas}));total=true;
  }else{
    quitar=afectadas(s,c).get(n)||[];
    exigir(quitar.length,'Esa entrega no tiene cajas en riesgo.');
    lineas=porProducto(quitar);
    total=suma(lineas,l=>l.cajas)>=suma(e.lineas,l=>l.cajas);
  }
  quitarReservas(copia,quitar,'Simulación de cambio');
  const base=fecha||(e.fecha>s.hoy?e.fecha:siguienteHabil(sumarDias(s.hoy,1)));
  // Un problema interno usa lotes que se liberan pronto como suministro futuro; un cambio pedido por el cliente sigue la política comercial.
  const opc=(fecha||origen==='CLIENTE')?{cuarentena:!!s.politicas.cuarentenaFutura}:OPCIONES_INCIDENCIA;
  let cob=cobertura(copia,lineas,base,null,opc);
  let sin=cob.filter(x=>x.sinCobertura>0);
  const recalcular=()=>{const real=structuredClone(s);quitarReservas(real,quitar,'Simulación de cambio');cob=cobertura(real,lineas,base,null,opc);sin=cob.filter(x=>x.sinCobertura>0);};
  const sostener=(titulo)=>{
    quitarReservas(s,quitar,'Reasignación con refuerzo de producción');
    agregarReservas(s,c,n,cob.map(x=>({producto:x.producto,cajas:x.pedido,piezas:[...x.piezasStock,...x.futuro.map(({origen,ref,cajas})=>({origen,ref,cajas}))]})));
    registrar(s,{caso:c.id,agente:'A1',nivel:'ejecuta',titulo:`Entrega ${n}: ${titulo}`,detalle:`${causa}. La fecha ${fd(s,e.fecha)} sigue igual.`,regla:'COM-06 Un problema interno se resuelve primero; al cliente se le avisa solo si la promesa no se puede sostener.'});
  };
  // Problema interno: Planeamiento sigue su jerarquía (§29): existencias y lotes por liberar → reasignación de otros pedidos → producción adicional,
  // ampliación de horario o fabricación externa. Al cliente solo se le avisa si, aun así, la fecha no se sostiene.
  if(!fecha&&origen!=='CLIENTE'){
    const prueba=()=>{const t=structuredClone(s);quitarReservas(t,quitar,'Simulación de refuerzo');return t;};
    if(cubiertoSinRefuerzo(prueba(),lineas,base)){
      recalcular();
      if(!sin.length&&cob.every(x=>x.futuro.every(f=>f.fecha<=base))){sostener('se reasignó a lotes que se liberan a tiempo, sin molestar al cliente');return null;}
    }
    const ras=ganchosPlan.reasignar?.(s,{lineas,base,caso:c,entrega:n,prueba,causa});
    if(ras){
      recalcular();
      if(!sin.length&&cob.every(x=>x.futuro.every(f=>f.fecha<=base))){sostener(`se sostuvo la promesa reasignando suministro (${ras.id})`);return null;}
    }else{
      const r=buscarRefuerzo(s,lineas,base,{prueba});
      if(r){
        aplicarRefuerzo(s,r.acciones,{caso:c,causa,fechaPrometida:e.fecha});
        recalcular();
        if(r.fecha===base&&!sin.length&&cob.every(x=>x.futuro.every(f=>f.fecha<=base))){sostener('se sostuvo la promesa sin molestar al cliente');return null;}
      }else if(sin.length){
        // Sin cobertura ni siquiera tarde: el pedido está confirmado, así que Planeamiento programa la producción que falta y propone la primera fecha posible.
        const planes=sin.map(x=>({x,pr:ganchosPlan.ctp(s,x.producto,x.sinCobertura,{fechaMax:null,caso:c.id})}));
        if(planes.every(p=>p.pr?.ok)){
          for(const {pr} of planes)ganchosPlan.aplicarPlan(s,pr,{tipo:'RECUPERACION',caso:c.id,causa,justificacion:`${causa}. ${pr.justificacion}`});
          recalcular();
        }
      }
    }
  }
  if(sin.length){
    e.bloqueada=`Sin cobertura para ${sin.map(x=>`${x.sinCobertura} cajas de ${producto(s,x.producto).corto}`).join(', ')}.`;
    registrar(s,{caso:c.id,agente:'A2',nivel:'alerta',titulo:`Entrega ${n}: no hay cómo cubrirla`,detalle:`${causa}. ${e.bloqueada}`,regla:'Sin cobertura verificada no se propone una fecha.'});
    pedirAprobacion(s,{caso:c.id,agente:'A2',tipo:'RESOLVER_CAMBIO',rol:'jefatura',ref:`E${n}`,titulo:`Definir la entrega ${n} sin cobertura`,detalle:`${causa}. ${e.bloqueada}`,
      regla:'Cambiar o anular un compromiso requiere decisión humana y aviso al cliente.',prioridad:'alta',opciones:[{id:'REPROPONER',texto:'Volver a calcular'},{id:'ANULAR',texto:'Anular las cajas sin cobertura'}]});
    return null;
  }
  const fechaNueva=[base,...cob.flatMap(x=>x.futuro.map(f=>f.fecha))].sort().at(-1);
  const nuevas=cob.map(x=>{const piezas=[...x.piezasStock,...x.futuro.map(({origen,ref,cajas})=>({origen,ref,cajas}))];return {producto:x.producto,cajas:x.pedido,piezas};});
  if(!fecha&&fechaNueva===e.fecha){
    // Se puede cubrir en la misma fecha con otro lote: no cambia la promesa, se reasigna.
    quitarReservas(s,quitar,'Reasignación sin cambio de fecha');
    agregarReservas(s,c,n,nuevas);
    registrar(s,{caso:c.id,agente:'A2',nivel:'ejecuta',titulo:`Entrega ${n}: se reasignó a otro lote sin cambiar la fecha`,detalle:causa,regla:'Reasignar sin tocar cantidad ni fecha no cambia la promesa.'});
    return null;
  }
  const cambio={id:siguienteId(s,'CAM'),entrega:n,causa,origen,fechaActual:e.fecha,fechaNueva,lineas:nuevas,quitar,total,estado:'POR_PLANEAMIENTO',creado:s.hoy};
  c.cambios.push(cambio);
  const detalle=`${textoLineas(s,nuevas)}: del ${fd(s,e.fecha)} al ${fd(s,fechaNueva)}. Causa: ${causa}.`;
  registrar(s,{caso:c.id,agente:'A2',para:'A1',nivel:'propone',titulo:`Calcula nueva fecha para la entrega ${n}`,detalle,regla:'Proponer no cambia el plan: falta que el cliente acepte.',
    datos:nuevas.flatMap(l=>l.piezas.map(p=>[`Fuente ${producto(s,l.producto).corto}`,`${p.cajas} de ${p.ref}`,p.origen]))});
  validarCambio(s,c,cambio);
  return cambio;
}

// Planeamiento valida por regla: la fecha sale de capacidad, lotes y materiales verificados (no hay nadie que deba aprobarla).
// Si el cambio lo pidió el cliente se aplica; si lo origina la operación, se le propone al cliente y espera su respuesta.
function validarCambio(s,c,cambio){
  registrar(s,{caso:c.id,agente:'A2',para:'A1',nivel:'ejecuta',titulo:`Planeamiento validó ${cambio.id}`,detalle:`Nueva fecha ${fd(s,cambio.fechaNueva)}, con capacidad, lotes y materiales verificados.`,
    regla:'PLA-04 Una fecha se ofrece solo si stock, capacidad, mantenimiento y materiales la cubren.'});
  if(cambio.origen==='CLIENTE')aplicarCambio(s,c,cambio);
  else{
    cambio.estado='POR_CLIENTE';
    registrar(s,{caso:c.id,agente:'A1',para:'Cliente',nivel:'ejecuta',titulo:'Avisa al cliente la nueva fecha y espera su respuesta',detalle:`${cambio.id}: ${fd(s,cambio.fechaNueva)}. Causa: ${cambio.causa}.`,regla:'Un cambio de promesa requiere aceptación del cliente.'});
  }
}

function agregarReservas(s,c,n,lineas){
  for(const l of lineas)for(const p of l.piezas)s.reservas.push({id:siguienteId(s,'RES'),caso:c.id,entrega:n,producto:l.producto,lote:p.origen==='STOCK'||p.origen==='CUARENTENA'?p.ref:null,
    plan:p.origen==='PRODUCCION'?p.ref:null,origenAlmacen:p.origen==='TRANSFERENCIA'?p.ref:null,cajas:p.cajas,tipo:'FIRME',vence:null,estado:'ACTIVA',desdePlan:p.origen==='CUARENTENA'?'CUARENTENA':null,creada:s.hoy});
}

function nuevaVersion(s,c,tipo,motivo){
  const partes=c.entregas.filter(e=>e.estado!=='ANULADA').map(e=>({fecha:e.fecha,cajas:suma(e.lineas,l=>l.cajas)})).filter(p=>p.cajas>0);
  if(partes.length)c.promesas.push({version:c.promesas.length+1,tipo,partes,motivo});
}

function restarLineas(e,lineas){
  for(const l of lineas){const x=e.lineas.find(y=>y.producto===l.producto);if(x)x.cajas-=Math.min(x.cajas,l.cajas);}
  e.lineas=e.lineas.filter(l=>l.cajas>0);
}

export function aplicarCambio(s,c,cambio){
  const e=c.entregas.find(x=>x.n===cambio.entrega);
  exigir(e&&MOVIBLES.includes(e.estado),'La entrega ya salió; el cambio no se puede aplicar.');
  quitarReservas(s,cambio.quitar,'Reemplazada por la nueva promesa');
  let destino=e.n;
  if(cambio.total){
    e.fecha=cambio.fechaNueva;e.lineas=cambio.lineas.map(l=>({producto:l.producto,cajas:l.cajas,piezas:l.piezas}));
  }else{
    restarLineas(e,cambio.lineas);
    destino=Math.max(...c.entregas.map(x=>x.n))+1;
    c.entregas.push({n:destino,fecha:cambio.fechaNueva,lineas:cambio.lineas.map(l=>({producto:l.producto,cajas:l.cajas,piezas:l.piezas})),estado:'PENDIENTE'});
  }
  agregarReservas(s,c,destino,cambio.lineas);
  devolverPicking(s,`${c.id}:${e.n}`);
  e.estado='PENDIENTE';delete e.preparacion;delete e.guia;delete e.piso;e.bloqueada=null;
  cambio.estado='APLICADO';
  nuevaVersion(s,c,'REPROGRAMADA',cambio.causa);
  registrar(s,{caso:c.id,agente:'A2',nivel:'ejecuta',titulo:`Promesa versión ${c.promesas.length} registrada`,detalle:c.entregas.filter(x=>x.estado!=='ANULADA').map(x=>`Entrega ${x.n}: ${textoLineas(s,x.lineas)} el ${fd(s,x.fecha)}`).join(' · '),
    regla:'Se mide el cumplimiento contra la promesa original y contra la reprogramada.'});
}

function bloquear(s,c,cambio,motivo){
  const e=c.entregas.find(x=>x.n===cambio.entrega);
  e.bloqueada=`${motivo}: no se despacha nada distinto de lo acordado hasta resolver.`;
  pedirAprobacion(s,{caso:c.id,agente:'A1',tipo:'RESOLVER_CAMBIO',rol:'jefatura',ref:`E${e.n}`,titulo:`Resolver la entrega ${e.n} bloqueada`,detalle:`${motivo}. ${cambio.causa}.`,
    regla:'Un cambio rechazado pasa a atención personal con responsable.',prioridad:'alta',opciones:[{id:'REPROPONER',texto:'Preparar otra propuesta'},{id:'ANULAR',texto:'Anular las cajas sin cobertura'}]});
}

export function responderCambio(s,c,{cambio:id,acepta},{actor}){
  const cambio=c.cambios?.find(x=>x.id===id);
  exigir(cambio&&cambio.estado==='POR_CLIENTE','No hay una propuesta esperando tu respuesta.');
  if(acepta){
    registrar(s,{caso:c.id,agente:'A1',nivel:'autoriza',actor,titulo:'El cliente aceptó la nueva fecha',detalle:`${cambio.id}: ${fd(s,cambio.fechaNueva)}.`,regla:'Un cambio de promesa requiere aceptación del cliente.'});
    aplicarCambio(s,c,cambio);
  }else{
    cambio.estado='RECHAZADO_CLIENTE';
    registrar(s,{caso:c.id,agente:'A1',nivel:'rechaza',actor,titulo:'El cliente rechazó el cambio',detalle:`${cambio.id} no se aplica.`,regla:'Si el cliente rechaza, el cambio no se despacha.'});
    // Nadie interviene: A1 busca sola la siguiente fecha que se pueda sostener y se la propone al cliente.
    const e=c.entregas.find(x=>x.n===cambio.entrega);
    let f=cambio.fechaNueva,propuesta=null;
    for(let i=0;i<8&&!propuesta&&e&&MOVIBLES.includes(e.estado);i++){
      f=siguienteHabil(sumarDias(f,1));
      try{proponerCambio(s,c,cambio.entrega,{causa:cambio.causa,fecha:f,origen:'OPERACION'});propuesta=c.cambios.filter(x=>x.entrega===cambio.entrega).at(-1);}catch{propuesta=null;}
    }
    if(!propuesta||propuesta.estado!=='POR_CLIENTE')bloquear(s,c,cambio,'El cliente rechazó el cambio y no hay otra fecha que se pueda sostener');
  }
}

export function anularSaldo(s,c,n,lineas,{motivo,actor}){
  const e=c.entregas.find(x=>x.n===n);
  restarLineas(e,lineas);
  if(!e.lineas.length)e.estado='ANULADA';
  e.bloqueada=null;
  for(const x of lineas){const l=c.lineas.find(y=>y.producto===x.producto);if(l)l.cajas-=Math.min(l.cajas,x.cajas);}
  c.lineas=c.lineas.filter(l=>l.cajas>0);
  const calc=calcularCotizacion(s,c.lineas,c.cotizacion.descuento);
  c.pedido.total=calc.total;
  nuevaVersion(s,c,'REDUCIDA',motivo);
  registrar(s,{caso:c.id,agente:'A1',nivel:'autoriza',actor,titulo:`Se anularon ${suma(lineas,l=>l.cajas)} cajas del pedido`,detalle:`Motivo: ${motivo}. Nuevo total comprometido.`,
    regla:'La promesa original se conserva para medir el cumplimiento.',datos:[['Total del pedido',calc.total,'Cálculo']]});
}

export function resolverCambio(s,c,aprobacion,decision,{motivo,actor}){
  const n=Number(String(aprobacion.ref).slice(1)),e=c.entregas.find(x=>x.n===n);
  exigir(e,'La entrega ya no existe.');
  const lista=afectadas(s,c).get(n)||[];
  const pendiente=lista.length?porProducto(lista):[...(c.cambios.filter(x=>x.entrega===n).at(-1)?.lineas||e.lineas)].map(l=>({producto:l.producto,cajas:l.cajas}));
  if(decision==='ANULAR'){
    quitarReservas(s,lista.length?lista:c.cambios.filter(x=>x.entrega===n).at(-1)?.quitar||[],'Anulada por decisión comercial');
    anularSaldo(s,c,n,pendiente,{motivo,actor});
  }else{
    registrar(s,{caso:c.id,agente:'A1',nivel:'autoriza',actor,titulo:`Jefatura pide otra propuesta para la entrega ${n}`,detalle:motivo,regla:'Se vuelve a calcular con los datos de hoy.'});
    e.bloqueada=null;
    if(lista.length)proponerCambio(s,c,n,{causa:`Nueva propuesta: ${motivo}`});
  }
}

// Se ejecuta después de cualquier evento que cambie el abastecimiento.
export function revisarCompromisos(s,causa){
  ganchosPlan.protegerComprometidos?.(s,causa);
  for(const c of s.casos.filter(x=>x.estado==='ABIERTO')){
    const mapa=afectadas(s,c);
    if(!mapa.size)continue;
    if(c.pedido){
      for(const [n,lista] of mapa){
        const e=c.entregas.find(x=>x.n===n);
        if(!e||!MOVIBLES.includes(e.estado))continue;
        const previo=cambioAbierto(c,n);
        if(previo){previo.estado='REEMPLAZADO';anularAprobaciones(s,c.id,['CAMBIO'],'Cambió la situación');}
        anularAprobaciones(s,c.id,['RESOLVER_CAMBIO'],'Cambió la situación');
        registrar(s,{caso:c.id,agente:'A2',para:'A1',nivel:'alerta',titulo:`La entrega ${n} quedó en riesgo`,detalle:`${causa}: ${textoLineas(s,porProducto(lista))} sin respaldo.`,
          regla:'Una promesa en riesgo se escala con evidencia, responsable y plazo.',datos:[['Responsable',ROLES.planeamiento],['Fecha límite',fd(s,sumarDias(s.hoy,1))]]});
        proponerCambio(s,c,n,{causa});
      }
    }else{
      registrar(s,{caso:c.id,agente:'A2',nivel:'alerta',titulo:'Cambió la disponibilidad antes de confirmar',detalle:`${causa}. Se recalculan las alternativas.`,regla:'No se confirma sobre datos que ya cambiaron.'});
      consultarDisponibilidad(s,c);
    }
  }
}
