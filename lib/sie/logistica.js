// A4 Almacén (WMS) y A5 Transporte (TMS).
import {sumarDias,esHabil,siguienteHabil,suma,fd,producto,cliente,registrar,siguienteId,pedirAprobacion,exigir,entero,numero,texto,textoLineas,soles,ReglaError,ubicacionDe,ubicacionLote} from './base.js';
import {cumpleVida,diasMinimos,cobertura} from './planeamiento.js';
import {cambioAbierto,revisarCompromisos} from './cambios.js';
import {anticipoPendiente} from './finanzas.js';
import {rutasDe,PLANTA} from './maestro.js';
import {causaWMS,ubicacionesPicking} from './wms.js';
import {planDePiso,avanzarPiso,pisoListo,INICIO_PISO} from './tareas.js';
import {ventanaDe,evaluarLlegada,inmovilizarVehiculo} from './contingencias.js';
import {ahoraSim,absDe,absDeFecha,minDeAbs} from './reloj.js';
import {asignarEntrega,sincronizarViajes,viajeDeEntrega,ganchos,evaluarTermico} from './tms_viaje.js';
import {tms,vehiculo as vehTms,conductor as choTms,minutosCarga,cargaDeLineas} from './tms_flota.js';
import {alternativas} from './tms_red.js';
import {nodoDestino} from './tms_plan.js';
import {simularIncidencia,cerrarVencidas} from './tms_inc.js';
import {fuenteDeEventos,completarTodo} from './wes.js';

export const AUTO_ALM='Agente de Almacén',AUTO_TMS='Agente de Transporte';

export const reservasDeEntrega=(s,c,n)=>s.reservas.filter(r=>r.estado==='ACTIVA'&&r.caso===c.id&&r.entrega===n);
const entregaDe=(c,n)=>{const e=c.entregas?.find(x=>x.n===Number(n));exigir(e,'Entrega no encontrada.',{status:404});return e;};

export function motivosNoPreparable(s,c,e){
  const m=[];
  if(e.bloqueada)m.push(e.bloqueada);
  if(cambioAbierto(c,e.n))m.push('Hay un cambio de promesa sin resolver.');
  const anticipo=anticipoPendiente(s,c);
  if(anticipo)m.push(`Falta cobrar el anticipo ${anticipo.id} (${soles(anticipo.saldo)}).`);
  // Se prepara desde el día anterior; si ese día no se atiende (domingo o feriado), desde el último día hábil previo.
  let desde=sumarDias(e.fecha,-1);while(!esHabil(desde))desde=sumarDias(desde,-1);
  if(s.hoy<desde)m.push(`Se prepara desde el ${fd(s,desde)} (la entrega es el ${fd(s,e.fecha)}).`);
  const reservas=reservasDeEntrega(s,c,e.n);
  for(const r of reservas){
    if(r.plan){m.push(`Falta producir en la orden ${r.plan}.`);continue;}
    if(r.origenAlmacen){m.push('Falta recibir el traslado desde Arequipa.');continue;}
    const l=s.lotes.find(x=>x.id===r.lote),p=producto(s,r.producto);
    if(!l||l.estado!=='LIBERADO')m.push(`El lote ${r.lote} no está liberado por Calidad.`);
    else if(!cumpleVida(p,l,s.hoy>e.fecha?s.hoy:e.fecha))m.push(`El lote ${l.id} vence el ${fd(s,l.vence)}: ${p.corto==='UHT'?'UHT':p.corto.toLowerCase()} necesita al menos ${diasMinimos(p)} días de vida al entregar.`);
  }
  for(const l of e.lineas)if(suma(reservas.filter(r=>r.producto===l.producto),r=>r.cajas)<l.cajas)m.push(`La reserva de ${producto(s,l.producto).corto} no cubre la entrega.`);
  return [...new Set(m)];
}

export function preparar(s,c,{entrega:n,faltante},{actor}){
  const e=entregaDe(c,n);
  exigir(e.estado==='PENDIENTE',`La entrega ${e.n} no está pendiente de preparación.`);
  const motivos=motivosNoPreparable(s,c,e);
  exigir(!motivos.length,motivos[0],{regla:'Solo se prepara stock liberado, vigente, reservado y con el pago requerido'});
  const reservas=reservasDeEntrega(s,c,e.n);
  const lineas=reservas.map(r=>{const l=s.lotes.find(x=>x.id===r.lote);return {producto:r.producto,lote:r.lote,cajas:r.cajas,vence:l.vence,almacen:l.almacen,ubicacion:ubicacionesPicking(s,l.id,r.cajas)||l.ubicacion||null};})
    .sort((a,b)=>a.vence.localeCompare(b.vence));
  if(faltante){
    const lote=lineas[0].lote,l=s.lotes.find(x=>x.id===lote),q=entero(faltante,'Cajas faltantes',{min:1,max:lineas[0].cajas});
    if(!ajustar(s,l,l.cajas-q,{caso:c,actor,motivo:`Faltan ${q} cajas del lote ${lote} al preparar la entrega ${e.n}`}))
      e.bloqueada=`Faltan ${q} cajas del lote ${lote} en la ubicación.`;
    return;
  }
  e.preparacion={id:siguienteId(s,'PK'),fecha:s.hoy,lineas};
  e.estado='PREPARADA';
  registrar(s,{caso:c.id,agente:'A4',para:'A5',nivel:'ejecuta',actor,titulo:`${e.preparacion.id}: entrega ${e.n} preparada (picking y packing)`,detalle:lineas.map(x=>`${x.cajas} de ${producto(s,x.producto).corto} · lote ${x.lote} en ${x.ubicacion||x.almacen} (vence ${fd(s,x.vence)})`).join(' · '),
    regla:'ALM-03 Vence primero, sale primero. ALM-02 Solo se prepara stock liberado, reservado, vigente y con el pago requerido.',datos:lineas.map(x=>[x.lote,`${x.cajas} cajas en ${x.ubicacion||x.almacen}`,'WMS'])});
}

// ALM-04: una diferencia de hasta N cajas se ajusta sola y queda registrada; mayor, la decide el Jefe de Almacén (control AJUSTE).
// Devuelve true si el ajuste se aplicó.
function ajustar(s,l,nuevo,{caso=null,actor,motivo}){
  const dif=l.cajas-nuevo,tol=s.politicas.toleranciaAjusteCajas;
  if(Math.abs(dif)<=tol){
    const antes=l.cajas;l.cajas=nuevo;
    registrar(s,{caso:caso?.id||null,agente:'A4',para:'A2',nivel:'ejecuta',actor,titulo:`Ajuste automático ${l.id}: ${antes} → ${nuevo} cajas`,detalle:`${motivo}. La diferencia (${Math.abs(dif)}) está dentro de la tolerancia de ${tol} cajas.`,
      regla:'ALM-04 Una diferencia de hasta 2 cajas se ajusta sola y queda registrada; mayor, la decide el Jefe de Almacén.',datos:[['Sistema',antes,'WMS'],['Encontrado',nuevo,'Conteo'],['Tolerancia',`${tol} cajas`,'Política']]});
    revisarCompromisos(s,`Ajuste de inventario en ${l.id}`);
    return true;
  }
  registrar(s,{caso:caso?.id||null,agente:'A4',nivel:'alerta',actor,titulo:`Diferencia de ${Math.abs(dif)} cajas en ${l.id}: fuera de tolerancia`,detalle:motivo,regla:'ALM-04 El ajuste mayor a la tolerancia lo decide el Jefe de Almacén.',datos:[['Sistema',l.cajas,'WMS'],['Encontrado',nuevo,'Conteo']]});
  pedirAprobacion(s,{caso:caso?.id||null,agente:'A4',tipo:'AJUSTE',rol:'almacen',ref:`${l.id}:${nuevo}`,titulo:`Ajustar ${l.id}: ${l.cajas} → ${nuevo} cajas`,detalle:`${motivo}. Requiere recuento y causa.`,regla:'Ajuste de inventario fuera de tolerancia: Jefe de Almacén.',prioridad:'alta',
    datos:[['Diferencia',`${Math.abs(dif)} cajas`,'Conteo'],['Tolerancia',`${tol} cajas`,'Política']]});
  return false;
}

export function conteo(s,{lote:id,contado},{actor}){
  const l=s.lotes.find(x=>x.id===id);
  exigir(l,'Lote no encontrado.',{status:404});
  const q=entero(contado,'Cantidad contada',{min:0}),dif=q-l.cajas;
  registrar(s,{agente:'A4',nivel:dif?'alerta':'ejecuta',actor,titulo:`Conteo cíclico ${id}: ${dif?`diferencia de ${dif} cajas`:'sin diferencia'}`,detalle:`Sistema ${l.cajas}, contado ${q}.`,regla:'El conteo no modifica el stock por sí solo; el ajuste sigue la tolerancia.'});
  if(dif)ajustar(s,l,q,{actor,motivo:`Diferencia de ${Math.abs(dif)} cajas en conteo cíclico de ${id}`});
}
export function decidirAjuste(s,aprobacion,decision,{motivo,actor}){
  const [id,q]=aprobacion.ref.split(':'),l=s.lotes.find(x=>x.id===id),c=s.casos.find(x=>x.id===aprobacion.caso);
  const bloqueadas=c?(c.entregas||[]).filter(e=>e.bloqueada?.startsWith('Faltan')):[];
  if(decision==='APROBAR'){
    const antes=l.cajas;l.cajas=Number(q);
    registrar(s,{caso:aprobacion.caso,agente:'A4',nivel:'autoriza',actor,titulo:`Ajuste aprobado: ${id} ${antes} → ${l.cajas} cajas`,detalle:`Causa: ${motivo}.`,regla:'Todo ajuste queda con autor y causa.'});
    for(const e of bloqueadas)e.bloqueada=null;
    revisarCompromisos(s,`Ajuste de inventario en ${id}`);
  }else{
    for(const e of bloqueadas)e.bloqueada=null;
    registrar(s,{caso:aprobacion.caso,agente:'A4',nivel:'rechaza',actor,titulo:`Ajuste rechazado en ${id}`,detalle:motivo,regla:'Se mantiene el saldo del sistema.'});
  }
}

export function recibirTraslado(s,c,{entrega:n},{actor}){
  const e=entregaDe(c,n),lista=reservasDeEntrega(s,c,e.n).filter(r=>r.origenAlmacen);
  exigir(lista.length,'Esa entrega no espera traslados.');
  const llega=sumarDias(c.pedido.fecha,2);
  exigir(s.hoy>=llega,`El traslado desde Arequipa llega el ${fd(s,llega)}.`);
  for(const r of lista){
    let falta=r.cajas,primero=true;
    const origen=s.lotes.filter(l=>l.producto===r.producto&&l.almacen===r.origenAlmacen&&l.estado==='LIBERADO'&&l.cajas>0).sort((a,b)=>a.vence.localeCompare(b.vence));
    for(const l of origen){
      if(!falta)break;const q=Math.min(falta,l.cajas);l.cajas-=q;falta-=q;causaWMS(s,l.id,{tipo:'TRASLADO',ref:r.id,motivo:`Traslado a Huachipa para ${c.id}`});
      let destino=s.lotes.find(x=>x.id===`${l.id}-HUA`);
      if(!destino){destino={...l,id:`${l.id}-HUA`,almacen:producto(s,r.producto).frio?'ALM-FRIO':'ALM-HUA',cajas:0,ubicacion:ubicacionDe(producto(s,r.producto).frio?'ALM-FRIO':'ALM-HUA',`${l.id}-HUA`),historial:[...(l.historial||[]),{fecha:s.hoy,estado:'LIBERADO',detalle:`Trasladado desde Arequipa (${l.id})`}]};s.lotes.push(destino);}
      destino.cajas+=q;
      if(primero){Object.assign(r,{lote:destino.id,cajas:q,origenAlmacen:null});primero=false;}
      else s.reservas.push({...r,id:siguienteId(s,'RES'),lote:destino.id,cajas:q,origenAlmacen:null});
    }
    exigir(!falta,'El almacén de origen no tiene las cajas comprometidas.');
  }
  registrar(s,{caso:c.id,agente:'A4',para:'A5',nivel:'ejecuta',actor,titulo:'Traslado desde Arequipa recibido en Huachipa',detalle:textoLineas(s,lista),regla:'Lo trasladado conserva su lote y su vencimiento.'});
}

// ---------- Transporte ----------
export function cargaDe(s,lineas){
  const cajas=suma(lineas,l=>l.cajas);
  const kg=Math.round(suma(lineas,l=>l.cajas*producto(s,l.producto).kg)*100)/100;
  const m3=Math.round(suma(lineas,l=>l.cajas*producto(s,l.producto).m3)*1000)/1000;
  return {cajas,kg,m3,frio:lineas.some(l=>producto(s,l.producto).frio)};
}
// Un vehículo está ocupado el día de un viaje vigente que lo usa.
export const vehiculoOcupado=(s,idVehiculo,fecha,excluirGuia=null)=>tms(s).viajes.some(t=>t.fecha===fecha&&t.vehiculo===idVehiculo&&!['FINALIZADO','CANCELADO'].includes(t.estado));
export function vehiculoPara(s,carga,fecha=null){
  return s.vehiculos.filter(v=>v.activo&&!v.temporal&&(!carga.frio||v.frio)&&carga.kg<=v.kg&&carga.m3<=v.m3&&(!fecha||!vehiculoOcupado(s,v.id,fecha))).sort((a,b)=>a.kg-b.kg)[0]||null;
}
export const usoVehiculo=(carga,v)=>({peso:Math.round(carga.kg/v.kg*1000)/10,volumen:Math.round(carga.m3/v.m3*1000)/10});
const hhmm=min=>`${String(Math.floor(min/60)%24).padStart(2,'0')}:${String(Math.round(min)%60).padStart(2,'0')}`;
const minutos=t=>{const m=/^(\d{1,2}):(\d{2})$/.exec(String(t||''));exigir(m&&Number(m[1])<24&&Number(m[2])<60,`Hora inválida: ${t}. Usa HH:MM.`);return Number(m[1])*60+Number(m[2]);};
const VIAJE={Ate:60,'San Juan de Lurigancho':55,'Los Olivos':50};
const costoRuta=o=>Math.round(o.km*3.2+o.peaje);

// TMS-03: se usa la ruta establecida del cliente; si con ella no llega en su ventana, la alternativa que sí llega. Todas las opciones se muestran.
export function planRuta(s,c,{salida=null,ventana=null}={}){
  const cl={...cliente(s,c.cliente)},maestro=rutasDe(cl.id);
  if(ventana)cl.ventana=ventana;
  const opciones=maestro?.opciones||(()=>{
    const distrito=Object.keys(VIAJE).find(d=>cl.direccion.includes(d))||'Lima';
    return [{id:'R-GEN',nombre:'Ruta directa',principal:true,km:15,viajeMin:VIAJE[distrito]||60,trafico:'Medio',peaje:0,puntos:null}];
  })();
  const base=minutos('07:00'),desde=minutos(cl.ventana.desde),hasta=minutos(cl.ventana.hasta);
  const evaluar=o=>{
    const sal=salida?minutos(salida):Math.max(base,desde-o.viajeMin),lleg=sal+o.viajeMin;
    return {...o,salida:hhmm(sal),llegada:hhmm(lleg),enVentana:lleg>=desde&&lleg<=hasta,costo:costoRuta(o)};
  };
  const lista=opciones.map(evaluar);
  const principal=lista.find(o=>o.principal)||lista[0];
  const elegida=principal.enVentana?principal:(lista.filter(o=>o.enVentana).sort((a,b)=>a.viajeMin-b.viajeMin)[0]||principal);
  const motivo=elegida===principal?'Es la ruta establecida del cliente y llega dentro de su ventana.':`La ruta establecida llegaría ${principal.llegada}, fuera de la ventana; se toma la alternativa que sí llega.`;
  return {origen:PLANTA.nombre,destino:cl.direccion,opcionId:elegida.id,nombre:elegida.nombre,km:elegida.km,salida:elegida.salida,viaje:elegida.viajeMin,llegada:elegida.llegada,ventana:cl.ventana,enVentana:elegida.enVentana,servicio:30,
    trafico:elegida.trafico,costo:elegida.costo,motivo,alternativas:lista.map(o=>({id:o.id,nombre:o.nombre,km:o.km,viaje:o.viajeMin,salida:o.salida,llegada:o.llegada,trafico:o.trafico,peaje:o.peaje,costo:o.costo,enVentana:o.enVentana,principal:!!o.principal,elegida:o.id===elegida.id}))};
}

const nombreConductor=(s,id)=>{const c=choTms(s,id);return c?`${c.nombre||id}${c.nombre?` (${id})`:''}`:id;};
// Resumen de la ruta de una entrega dentro del viaje: de dónde sale, por dónde va, cuánto tarda y qué otras rutas había.
export function rutaGuia(s,t,i){
  const q=t.paradas[i],leg=t.plan.legs.find(l=>l.parada===i),pl=t.plan.paradas[i],v=vehTms(s,t.vehiculo);
  const vias=[...new Set((leg?.tramos||[]).map(x=>x.nombre))],peor=(leg?.tramos||[]).reduce((a,x)=>x.factor>(a?.factor||0)?x:a,null);
  const desde=i===0?'PLA':t.paradas[i-1].nodo;
  const alts=leg?alternativas({desde,hasta:q.nodo,abs:leg.ini,pbv:v?.pbv||0},3).map((r,k)=>{
    const fin=r.fin+Math.max(0,absDeFecha(s,t.fecha,q.desdeMin)-r.fin)+pl.atencionMin;
    return {id:`R${k+1}`,nombre:[...new Set(r.tramos.map(x=>x.nombre))].slice(0,2).join(' → ')||'Ruta directa',km:Math.round(r.km*10)/10,viaje:Math.round(r.fin-r.ini),salida:hhmm(r.ini),llegada:hhmm(r.fin),trafico:r.tramos.reduce((a,x)=>x.factor>a?x.factor:a,1)>=1.6?'Alto':r.tramos.reduce((a,x)=>x.factor>a?x.factor:a,1)>=1.25?'Medio':'Bajo',peaje:0,costo:Math.round(r.km*(v?.costos?.km||2)),enVentana:fin<=pl.hasta+1e-6,principal:k===0,elegida:k===0};
  }):[];
  return {origen:PLANTA.nombre,destino:q.destino,opcionId:'TMS',nombre:vias.slice(0,2).join(' → ')||'Ruta directa',km:Math.round((leg?.km||0)*10)/10,salida:hhmm(leg?.ini||t.plan.salidaAbs),viaje:Math.round((leg?.fin||0)-(leg?.ini||0)),llegada:hhmm(pl.llegada),
    ventana:{desde:q.ventana.desde,hasta:q.ventana.hasta},enVentana:pl.dentro,servicio:pl.atencionMin,trafico:peor?.trafico||'Bajo',costo:Math.round(t.costo.previsto.total/Math.max(1,t.paradas.length)),
    motivo:pl.dentro?`Termina de descargar y verificar a las ${hhmm(pl.fin)}, dentro de la ventana ${q.ventana.desde}–${q.ventana.hasta}.`:`Terminaría a las ${hhmm(pl.fin)}, ${Math.round(pl.tarde)} min después de su ventana.`,alternativas:alts};
}

export function emitirGuia(s,c,{entrega:n},{actor}){
  const e=entregaDe(c,n);
  exigir(e.estado==='PREPARADA',`Primero se prepara la entrega ${e.n}.`,{regla:'La guía se emite sobre carga preparada'});
  exigir(!e.bloqueada,e.bloqueada);
  exigir(!cambioAbierto(c,e.n),'Hay un cambio de promesa sin resolver: no se emite guía.');
  const carga=cargaDe(s,e.lineas);
  const t=asignarEntrega(s,c,e,{actor});
  const i=t.paradas.findIndex(q=>q.id===`${c.id}:${e.n}`),v=vehTms(s,t.vehiculo),ruta=rutaGuia(s,t,i),uso=usoVehiculo(carga,v);
  e.guia={id:`T001-${String((s.seq.T=(s.seq.T||0)+1)).padStart(6,'0')}`,fecha:s.hoy,vehiculo:v.id,nombreVehiculo:v.nombre,placa:v.placa,conductor:nombreConductor(s,t.conductor),viaje:t.id,lineas:structuredClone(e.preparacion.lineas),...carga,uso,ruta,
    externo:!!v.temporal,gasto:t.contratos[0]?.gasto||null};
  e.estado='GUIA';
  registrar(s,{caso:c.id,agente:'A5',para:'A4',nivel:'ejecuta',actor,titulo:`Guía de remisión ${e.guia.id} para la entrega ${e.n}`,detalle:`${v.nombre} (${v.placa}) · ${e.guia.conductor} · viaje ${t.id} · sale ${hhmm(t.plan.salidaAbs)}, termina de descargar ${ruta.llegada}→${hhmm(t.plan.paradas[i].fin)} (ventana ${ruta.ventana.desde}–${ruta.ventana.hasta}).`,
    regla:'TMS-02 La guía se emite antes de entregar la carga al transportista (SUNAT).',datos:[['Peso',`${carga.kg} kg de ${v.kg} (${uso.peso} %)`,'TMS'],['Volumen',`${carga.m3} m³ de ${v.m3} (${uso.volumen} %)`,'TMS'],['Lotes',e.guia.lineas.map(l=>`${l.lote} (${l.cajas})`).join(', '),'WMS'],
      ['Ruta elegida',`${ruta.nombre}: ${ruta.km} km, ${ruta.viaje} min, tráfico ${ruta.trafico.toLowerCase()}`,'TMS'],['Por qué',ruta.motivo,'TMS-03'],['Alternativas',ruta.alternativas.filter(x=>!x.elegida).map(x=>`${x.nombre} (${x.viaje} min)`).join(' · ')||'—','TMS']]});
}

// El camión sale solo, a la hora del viaje y con la carga lista; no se despacha a mano ni se adelanta la salida.
export function despachar(s,c,{entrega:n},{actor}){
  const e=entregaDe(c,n);
  exigir(e.estado==='GUIA'||e.estado==='EN_RUTA',`No hay guía para la entrega ${e.n}: no se despacha sin guía.`,{regla:'Sin guía no sale la carga'});
  exigir(false,`La salida de la entrega ${e.n} la decide el viaje ${e.guia?.viaje||''}: sale solo cuando termina la carga y llega su hora.`,{regla:'TMS-04 Sale el día comprometido, no antes'});
}
// Se llama cuando el viaje parte: el stock sale del almacén y la entrega queda en ruta.
function verificarSalida(s,c,e){
  for(const x of e.guia.lineas){const l=s.lotes.find(y=>y.id===x.lote);if(!l||l.estado!=='LIBERADO'||l.cajas<x.cajas)return `El lote ${x.lote} ya no está disponible para despachar (Calidad o stock).`;}
  return null;
}
function despacharEntrega(s,c,e,t,abs){
  for(const x of e.guia.lineas){const l=s.lotes.find(y=>y.id===x.lote);l.cajas-=x.cajas;causaWMS(s,l.id,{tipo:'SALIDA',staging:`${c.id}:${e.n}`,ref:e.guia.id,motivo:`Despacho ${e.guia.id}, entrega ${e.n} de ${c.id}`});}
  for(const r of reservasDeEntrega(s,c,e.n))r.estado='CONSUMIDA';
  e.estado='EN_RUTA';e.despacho={fecha:s.hoy,hora:hhmm(minDeAbs(abs)),tarde:s.hoy>e.fecha};
  e.viaje={escala:1,salidaMin:Math.floor(minDeAbs(abs)),incidentes:[],tramos:[],viajeId:t.id};
  registrar(s,{caso:c.id,agente:'A5',para:'A6',nivel:s.hoy>e.fecha?'alerta':'ejecuta',actor:AUTO_TMS,titulo:`Entrega ${e.n} en ruta${s.hoy>e.fecha?' con atraso':''}`,detalle:`Sale ${hhmm(minDeAbs(abs))} en el viaje ${t.id}; llegada estimada ${e.guia.ruta.llegada}. El stock sale del almacén.`,
    regla:'TMS-04 Sale el día comprometido. WMS, TMS y ERP comparten la misma salida.',
    datos:[['Cajas',e.guia.cajas,'WMS'],['Guía',e.guia.id,'TMS'],['Vehículo',`${e.guia.nombreVehiculo} (${e.guia.placa})`,'TMS'],['Seguimiento','GPS y temperatura (sintéticos)','IoT']]});
}
ganchos.rutaGuia=rutaGuia;
ganchos.incidenciaEntrega=(s,c,e,{tipo})=>{const t=viajeDeEntrega(s,c,e);return t?simularIncidencia(s,{tipo,viajeId:t.id}):null;};
ganchos.despachar=despacharEntrega;
ganchos.verificarSalida=verificarSalida;
ganchos.retener=(s,c,e,motivo)=>{e.bloqueada=motivo;registrar(s,{caso:c.id,agente:'A5',para:'A3',nivel:'alerta',titulo:`La entrega ${e.n} no sale: ${motivo}`,detalle:'Calidad manda: el TMS no libera lo que está bloqueado. La entrega espera una nueva preparación.',regla:'QMS-TMS El TMS nunca libera productos bloqueados por Calidad.'});};
// Acredita la entrega solo después de descargar y verificar (nunca por la llegada del GPS).
ganchos.acreditar=(s,t,q,abs)=>{
  const [cc,nn]=q.id.split(':'),c=s.casos.find(x=>x.id===cc),e=c?.entregas?.find(x=>String(x.n)===nn);
  if(!e||e.estado!=='EN_RUTA')return false;
  const frios=e.lineas.filter(l=>producto(s,l.producto).frio);
  let temperatura,rechazoCalidad=null;
  if(frios.length){
    const evs=frios.map(l=>evaluarTermico(t,l.producto));
    temperatura=Math.max(...evs.map(x=>x.temperatura??3));
    rechazoCalidad=evs.find(x=>x.retener)?.motivo||null;
  }
  // Rechazo por daño en la descarga (incidencia simulada): el acta recibe solo lo aceptado y lo devuelto pasa a Calidad.
  let recibidas,motivo;
  if(q.rechazo){
    const l=e.lineas.find(x=>x.producto===q.rechazo.producto);
    if(l){recibidas={[l.producto]:Math.max(0,l.cajas-q.rechazo.cajas)};motivo=q.rechazo.motivo;}
  }
  confirmarEntrega(s,c,{entrega:e.n,recibidas,motivo,receptor:'Encargado de recepción',temperatura,hora:hhmm(minDeAbs(abs)),auto:true,rechazoCalidad},{actor:AUTO_TMS});
  return true;
};

// ---- Seguimiento: posición, avance y hora estimada de llegada a partir del último tramo del viaje.
function interpolar(puntos,p){
  if(!puntos||puntos.length<2)return null;
  const largos=[];let total=0;
  for(let i=1;i<puntos.length;i++){const d=Math.hypot(puntos[i][0]-puntos[i-1][0],puntos[i][1]-puntos[i-1][1]);largos.push(d);total+=d;}
  let objetivo=Math.min(1,Math.max(0,p))*total;
  for(let i=0;i<largos.length;i++){
    if(objetivo<=largos[i]||i===largos.length-1){const f=largos[i]?Math.min(1,objetivo/largos[i]):1;return [puntos[i][0]+(puntos[i+1][0]-puntos[i][0])*f,puntos[i][1]+(puntos[i+1][1]-puntos[i][1])*f];}
    objetivo-=largos[i];
  }
  return puntos.at(-1);
}
export function posicionViaje(e,ahora=Date.now()){
  const v=e.viaje;if(!v)return null;
  const tr=v.tramos.at(-1),durMs=tr.minutos*60000/v.escala;
  const p=Math.min(1,Math.max(0,(ahora-tr.desde)/durMs));
  const total=tr.hechoMin+tr.minutos,hecho=tr.hechoMin+tr.minutos*p;
  const punto=interpolar(tr.puntos,p);
  const llegadaMin=v.salidaMin+total+(v.demoraMin||0);
  return {progreso:Math.round(hecho/total*1000)/10,restanteMin:Math.round(tr.minutos*(1-p)),recorridoMin:Math.round(hecho),totalMin:Math.round(total),llegado:p>=1,
    punto,ruta:tr.ruta,nombreRuta:tr.nombre,eta:hhmm(llegadaMin),hora:hhmm(v.salidaMin+hecho)};
}
// Sensores sintéticos: la temperatura se mantiene baja y varía suavemente con el avance (no son datos reales).
export const sensores=(e,pos)=>({gps:pos?.punto?{lat:Math.round(pos.punto[0]*1e5)/1e5,lng:Math.round(pos.punto[1]*1e5)/1e5}:null,
  velocidad:pos&&!pos.llegado?Math.round(32+10*Math.sin((pos.progreso||0)/9)):0,temperatura:Math.round((4.0+0.4*Math.sin((pos?.progreso||0)/12))*10)/10});

// Incidente en ruta sobre el viaje de una entrega (tráfico, vía cerrada, avería): lo resuelve el motor de incidencias desde la posición actual.
const TIPO_RUTA={TRAFICO:'CONGESTION',BLOQUEO:'CIERRE_VIA',ACCIDENTE:'AVERIA',AVERIA:'AVERIA'};
export function incidenteRuta(s,c,{entrega:n,tipo='TRAFICO',ahora=ahoraSim(s)},{actor}){
  const e=entregaDe(c,n);
  exigir(e.estado==='EN_RUTA'&&e.viaje,`La entrega ${e.n} no está en ruta.`);
  exigir(TIPO_RUTA[tipo],'Tipo de incidente inválido.');
  const t=viajeDeEntrega(s,c,e);exigir(t,'La entrega no tiene viaje.');
  return simularIncidencia(s,{tipo:TIPO_RUTA[tipo],viajeId:t.id,actor});
}

// Los viajes avanzan con el reloj: fases, GPS, temperatura y acreditación de cada entrega al terminar de descargar y verificar.
export function llegadasAutomaticas(s,{ahora=ahoraSim(s),forzar=false}={}){
  const a=sincronizarViajes(s,{forzar});
  return cerrarVencidas(s)||a;
}

export function confirmarEntrega(s,c,{entrega:n,recibidas,receptor,motivo,temperatura,hora=null,auto=false,rechazoCalidad=null},{actor}){
  const e=entregaDe(c,n);
  exigir(e.estado==='EN_RUTA',`La entrega ${e.n} no está en ruta.`);
  if(!auto&&s.sistemas?.TMS!==false){   // con el TMS activo solo se informa a mano mientras se descarga o verifica; si no, lo acredita el viaje
    const t=viajeDeEntrega(s,c,e),k=t?t.paradas.findIndex(q=>q.id===`${c.id}:${e.n}`):-1,f=t?.plan.fases[Math.min(t.cursor,t.plan.fases.length-1)];
    exigir(!t||(f&&f.parada===k&&['DESCARGA','VERIFICACION'].includes(f.tipo)),'La entrega se registra cuando el camión descarga y se verifica; todavía no llegó a esa etapa.',{regla:'TMS-06 La llegada del GPS no acredita la entrega.'});
  }
  const quien=texto(receptor,'Nombre de quien recibe',80);
  const temp=temperatura===undefined||temperatura===null||temperatura===''?null:numero(temperatura,'Temperatura',{min:-20,max:60});
  const hayFrio=e.lineas.some(l=>producto(s,l.producto).frio);
  exigir(!hayFrio||temp!==null,'La leche fresca requiere registrar la temperatura de llegada.',{regla:'Cadena de frío'});
  const lineas=e.lineas.map(l=>{
    const p=producto(s,l.producto);
    const caliente=p.frio&&(temp>6||!!rechazoCalidad);
    const q=caliente?0:recibidas?.[l.producto]===undefined||recibidas[l.producto]===''?l.cajas:entero(recibidas[l.producto],`Cajas recibidas de ${p.corto}`,{min:0,max:l.cajas});
    return {producto:l.producto,enviadas:l.cajas,recibidas:q};
  });
  const faltan=lineas.filter(l=>l.recibidas<l.enviadas).map(l=>({producto:l.producto,cajas:l.enviadas-l.recibidas}));
  const caliente=hayFrio&&(temp>6||!!rechazoCalidad);
  const causa=faltan.length?(caliente?(rechazoCalidad||`Temperatura ${temp} °C fuera de rango (máx. 6 °C)`):texto(motivo,'Motivo de la diferencia',160)):null;
  const horaReal=hora||e.guia.ruta.llegada;
  e.pod={fecha:s.hoy,hora:horaReal,receptor:quien,lineas,temperatura:temp,motivo:causa,firma:`FRM-${e.guia.id.slice(-6)}-${n}`,auto};
  const total=suma(lineas,l=>l.recibidas);
  e.estado=!faltan.length?'ENTREGADA':total?'ENTREGA_PARCIAL':'RECHAZADA';
  const vt=ventanaDe(s,c,e),enVentana=horaReal>=vt.desde&&horaReal<=vt.hasta;
  registrar(s,{caso:c.id,agente:'A5',para:'A6',nivel:faltan.length?'alerta':'ejecuta',actor,titulo:`Entrega ${e.n}: ${e.estado.replace('_',' ').toLowerCase()} (${total} de ${suma(lineas,l=>l.enviadas)} cajas) a las ${horaReal}`,
    detalle:`Recibió ${quien} y firmó el acta.${causa?` Motivo: ${causa}.`:''}${auto?' Descarga y verificación completas.':''}`,regla:'TMS-06 La entrega termina con el acta firmada por quien recibe; sustenta la factura y el cumplimiento.',
    datos:[['Fecha comprometida',fd(s,e.fecha),'ERP'],['Fecha real',fd(s,s.hoy),'TMS'],['Hora de llegada',`${horaReal}${enVentana?'':' (fuera de ventana)'}`,'GPS (sintético)'],['Guía de remisión',e.guia.id,'TMS'],['Acta firmada',e.pod.firma,'TMS'],...(temp!==null?[['Temperatura',`${temp} °C`,'Sensor (sintético)']]:[])]});
  if(faltan.length){
    for(const f of faltan){
      const origen=s.lotes.find(l=>l.id===e.guia.lineas.find(x=>x.producto===f.producto).lote);
      const dev={...origen,id:`LT-DEV-${siguienteId(s,'DEV').slice(4)}`,cajas:f.cajas,estado:caliente?'RECHAZADO':'EN_INSPECCION',origen:`Devolución ${e.guia.id}`,producido:s.hoy,historial:[{fecha:s.hoy,estado:caliente?'RECHAZADO':'EN_INSPECCION',detalle:`Devuelto en la entrega ${e.n}: ${causa}`}]};
      dev.ubicacion=ubicacionLote(dev.almacen,dev.id,dev.estado);s.lotes.push(dev);
    }
    e.faltante=faltan;
    try{reponerSaldo(s,c,e,{motivo:causa,actor:AUTO_TMS});}
    catch(err){
      if(!(err instanceof ReglaError))throw err;
      registrar(s,{caso:c.id,agente:'A5',nivel:'alerta',titulo:`Entrega ${e.n}: el saldo no se puede reponer solo`,detalle:err.message,regla:'Sin cobertura verificada no se promete una reposición.'});
      pedirAprobacion(s,{caso:c.id,agente:'A1',tipo:'SALDO',rol:'jefatura',ref:`E${e.n}`,titulo:`Entrega ${e.n}: faltan ${textoLineas(s,faltan)}`,detalle:`${causa}. Lo devuelto queda en cuarentena. ${err.message}`,
        regla:'El saldo no entregado sigue pendiente: reponer o anular, con aviso al cliente. Solo se factura lo recibido.',prioridad:'alta',opciones:[{id:'REPONER',texto:'Volver a intentar la reposición'},{id:'ANULAR',texto:'Anular el saldo'}]});
    }
  }
}

// SALDO: lo que no se recibió se repone sola si hay cobertura (stock o producción verificada); si no, lo decide una persona.
export function reponerSaldo(s,c,e,{motivo,actor}){
  const fecha=siguienteHabil(sumarDias(s.hoy,1));
  const cob=cobertura(s,e.faltante,fecha,null);
  exigir(cob.every(x=>!x.sinCobertura),'No hay stock ni producción para reponer: anula el saldo o produce primero.');
  const destino=Math.max(...c.entregas.map(x=>x.n))+1;
  const entregarEn=[fecha,...cob.flatMap(x=>x.futuro.map(f=>f.fecha))].sort().at(-1);
  const lineas=cob.map(x=>({producto:x.producto,cajas:x.pedido,piezas:[...x.piezasStock,...x.futuro]}));
  c.entregas.push({n:destino,fecha:entregarEn,lineas,estado:'PENDIENTE',reposicionDe:e.n});
  for(const l of lineas)for(const p of l.piezas)s.reservas.push({id:siguienteId(s,'RES'),caso:c.id,entrega:destino,producto:l.producto,lote:p.origen==='STOCK'?p.ref:null,plan:p.origen==='PRODUCCION'?p.ref:null,
    origenAlmacen:p.origen==='TRANSFERENCIA'?p.ref:null,cajas:p.cajas,tipo:'FIRME',vence:null,estado:'ACTIVA'});
  c.promesas.push({version:c.promesas.length+1,tipo:'REPOSICION',partes:c.entregas.filter(x=>x.estado!=='ANULADA').map(x=>({fecha:x.fecha,cajas:suma(x.lineas,l=>l.cajas)})),motivo});
  e.saldoResuelto='REPONER';
  registrar(s,{caso:c.id,agente:'A5',para:'A1',nivel:'ejecuta',actor,titulo:`Reposición programada sola: entrega ${destino} el ${fd(s,entregarEn)}`,detalle:textoLineas(s,lineas),
    regla:'La reposición es una nueva fecha con cobertura verificada; el cumplimiento original no cambia.'});
}

export function decidirSaldo(s,c,aprobacion,decision,{motivo,actor}){
  const e=entregaDe(c,String(aprobacion.ref).slice(1));
  if(decision==='ANULAR'){
    e.lineas=e.pod.lineas.map(l=>({producto:l.producto,cajas:l.recibidas})).filter(l=>l.cajas>0);
    for(const x of e.faltante){const l=c.lineas.find(y=>y.producto===x.producto);if(l)l.cajas-=Math.min(l.cajas,x.cajas);}
    c.lineas=c.lineas.filter(l=>l.cajas>0);
    c.pedido.total=Math.round(suma(c.lineas,l=>l.cajas*c.cotizacion.lineas.find(q=>q.producto===l.producto).neto)*118)/100;
    registrar(s,{caso:c.id,agente:'A1',nivel:'autoriza',actor,titulo:`Saldo de la entrega ${e.n} anulado`,detalle:motivo,regla:'La anulación no cambia la promesa original: el incumplimiento se sigue midiendo.'});
    e.saldoResuelto='ANULADO';
    return;
  }
  reponerSaldo(s,c,e,{motivo,actor});
}

// ---------- Lo que Almacén y Transporte hacen solos ----------
// El trabajo de piso termina cuando empieza la carga de esta entrega en el camión: las paradas más lejanas se cargan primero (la última parada va al fondo).
function anclaPiso(s,c,e){
  const t=viajeDeEntrega(s,c,e);
  if(!t)return {salidaMin:minutos(planRuta(s,c).salida)};
  const i=t.paradas.findIndex(q=>q.id===`${c.id}:${e.n}`),dia0=absDeFecha(s,t.fecha,0);
  const cm=q=>minutosCarga(cargaDeLineas(s,q.lineas).pallets);
  const antes=t.paradas.slice(0,i).filter(q=>q.estado!=='RETIRADA').reduce((a,q)=>a+cm(q),0);
  const primera=t.paradas.findIndex(q=>q.estado!=='RETIRADA')===i;
  return {salidaMin:Math.round(t.plan.cargaFinAbs-antes-dia0),cargaMin:cm(t.paradas[i]),muelle:primera,margen:0};
}
export function almacenAutomatico(s,reportar,{ahora=ahoraSim(s),forzar=false}={}){
  let cambio=false;
  for(const c of s.casos.filter(x=>x.estado==='ABIERTO'&&x.pedido))for(const e of c.entregas){
    if(e.estado!=='PENDIENTE'||cambioAbierto(c,e.n))continue;
    try{
      if(reservasDeEntrega(s,c,e.n).some(r=>r.origenAlmacen)){
        if(s.hoy>=sumarDias(c.pedido.fecha,2)){recibirTraslado(s,c,{entrega:e.n},{actor:AUTO_ALM});cambio=true;}
        continue;
      }
      if(motivosNoPreparable(s,c,e).length)continue;
      preparar(s,c,{entrega:e.n},{actor:AUTO_ALM});cambio=true;
    }catch(err){if(!(err instanceof ReglaError))throw err;reportar(`alm:${c.id}:${e.n}`,`No se pudo preparar la entrega ${e.n}`,err.message,'A4');}
  }
  // El día de la entrega empieza el trabajo de piso (picking, packing, verificación, muelle y carga) y avanza con el reloj.
  for(const c of s.casos.filter(x=>x.estado==='ABIERTO'&&x.pedido))for(const e of c.entregas){
    if(!['PREPARADA','GUIA'].includes(e.estado)||e.bloqueada||cambioAbierto(c,e.n)||absDe(s)<absDeFecha(s,e.fecha,INICIO_PISO)||!e.preparacion)continue;
    if(!e.piso){e.piso=planDePiso(s,c,e,anclaPiso(s,c,e));cambio=true;}
    if(avanzarPiso(s,c,e,{ahora,forzar,actor:AUTO_ALM}))cambio=true;
  }
  if(forzar)completarTodo(s);
  return cambio;
}
function reprogramarSinCamion(s,c,e){
  const antes=e.fecha;
  let f=s.hoy>e.fecha?s.hoy:e.fecha;
  for(let k=0;k<6;k++){
    f=siguienteHabil(sumarDias(f,k===0&&f===s.hoy&&s.min<12*60?0:1));
    e.fecha=f;
    try{const t=asignarEntrega(s,c,e,{actor:AUTO_TMS});e.transporte={viaje:t.id,vehiculo:t.vehiculo,reservado:s.hoy};}
    catch(err){if(!(err instanceof ReglaError))throw err;continue;}
    if(e.piso&&!e.piso.cerrado){e.piso=null;}
    registrar(s,{caso:c.id,agente:'A5',para:'A1',nivel:'alerta',actor:AUTO_TMS,titulo:`La entrega ${e.n} pasa del ${fd(s,antes)} al ${fd(s,f)}: su carga quedó lista después de que salió su camión`,
      detalle:`Se le asigna el viaje del ${fd(s,f)}. Comercial le avisa al cliente.`,regla:'TMS-04 Sin guía no sale la carga; la entrega toma el primer camión disponible.'});
    ganchos.avisoReprogramada?.(s,c,e,antes);
    return true;
  }
  e.fecha=antes;return false;
}
export function transporteAutomatico(s,reportar){
  let cambio=false;
  for(const c of s.casos.filter(x=>x.estado==='ABIERTO'&&x.pedido))for(const e of c.entregas){
    try{
      if(e.estado==='PREPARADA'&&!e.bloqueada&&!cambioAbierto(c,e.n)){emitirGuia(s,c,{entrega:e.n},{actor:AUTO_TMS});cambio=true;}
    }catch(err){
      if(!(err instanceof ReglaError))throw err;
      // La carga quedó lista tarde (su camión ya salió) y hoy ningún camión llega a su ventana: Transporte la pasa al primer día hábil con camión y avisa al cliente.
      if(e.estado==='PREPARADA'&&!e.guia&&reprogramarSinCamion(s,c,e)){cambio=true;continue;}
      reportar(`tms:${c.id}:${e.n}`,`La entrega ${e.n} no avanza en transporte`,err.message,'A5');
    }
  }
  return cambio;
}

// ---------- Laboratorio de rutas (función pura): horas de llegada, ventanas, capacidad y alternativas. ----------
export function simularRuta({inicio='08:00',paradas,retraso=null,vehiculo={kg:1000,m3:4},caja={kg:10,m3:0.04}}){
  exigir(Array.isArray(paradas)&&paradas.length>=1&&paradas.length<=8,'Indica de 1 a 8 paradas.');
  const lista=paradas.map((p,i)=>({nombre:texto(p.nombre||`Parada ${i+1}`,'Nombre',40),viaje:numero(p.viaje,'Minutos de viaje',{max:600}),servicio:numero(p.servicio,'Minutos de atención',{max:600}),
    desde:p.desde,hasta:p.hasta,cajas:entero(p.cajas,'Cajas',{min:0,max:10000})}));
  const extra=retraso&&retraso.minutos?{parada:String(retraso.parada),minutos:numero(retraso.minutos,'Retraso',{max:600})}:null;
  const recorrer=(orden,conRetraso)=>{
    let reloj=minutos(inicio);
    return orden.map(p=>{
      const llegada=reloj+p.viaje,desde=minutos(p.desde),hasta=minutos(p.hasta);
      exigir(hasta>desde,`La ventana de ${p.nombre} termina antes de empezar.`);
      const atencion=Math.max(llegada,desde),demora=conRetraso&&extra&&extra.parada===p.nombre?extra.minutos:0;
      const salida=atencion+p.servicio+demora;reloj=salida;
      return {nombre:p.nombre,llegada:hhmm(llegada),atencion:hhmm(atencion),salida:hhmm(salida),ventana:`${p.desde}–${p.hasta}`,espera:Math.max(0,desde-llegada),retraso:demora,
        enVentana:llegada<=hasta,atrasoMin:Math.max(0,llegada-hasta),cajas:p.cajas,minLlegada:llegada,desdeMin:desde,hastaMin:hasta};
    });
  };
  const plan=recorrer(lista,false),real=recorrer(lista,true);
  const cajas=suma(lista,p=>p.cajas),kg=Math.round(cajas*numero(caja.kg,'kg por caja',{min:0.001})*100)/100,m3=Math.round(cajas*numero(caja.m3,'m³ por caja',{min:0.0001})*1000)/1000;
  const cap={kg:numero(vehiculo.kg,'Capacidad kg',{min:1}),m3:numero(vehiculo.m3,'Capacidad m³',{min:0.1})};
  const carga={cajas,kg,m3,usoKg:Math.round(kg/cap.kg*1000)/10,usoM3:Math.round(m3/cap.m3*1000)/10,cabe:kg<=cap.kg&&m3<=cap.m3,capacidad:cap};
  const fuera=real.filter(p=>!p.enVentana);
  const alternativas=[];
  if(!carga.cabe)alternativas.push({tipo:'OTRO_VEHICULO',titulo:'Dividir la carga o usar un vehículo mayor',estado:'PENDIENTE',detalle:`La carga excede ${kg>cap.kg?'el peso':'el volumen'} del vehículo. Falta confirmar disponibilidad y costo.`,autoriza:'Jefe de Logística'});
  if(fuera.length){
    const primera=fuera[0];
    alternativas.push({tipo:'REPROGRAMAR',titulo:`Pactar nueva ventana con ${primera.nombre}`,estado:'APROBABLE',detalle:`Llegaría ${primera.llegada}, ${primera.atrasoMin} min después de su ventana. La aprueba Logística y la confirma el cliente; la promesa original se conserva.`,autoriza:'Jefe de Logística + cliente'});
    // Resecuenciar: se prueban otros órdenes manteniendo los minutos de viaje de cada tramo (supuesto).
    const permutar=a=>a.length<2?[a]:a.flatMap((x,i)=>permutar([...a.slice(0,i),...a.slice(i+1)]).map(r=>[x,...r]));
    if(lista.length<=6){
      const pasadas=extra?lista.findIndex(p=>p.nombre===extra.parada):-1;
      const fijas=lista.slice(0,pasadas+1),resto=lista.slice(pasadas+1);
      const mejor=permutar(resto).map(o=>({o,r:recorrer([...fijas,...o],true)})).sort((a,b)=>a.r.filter(p=>!p.enVentana).length-b.r.filter(p=>!p.enVentana).length||a.r.at(-1).minLlegada-b.r.at(-1).minLlegada)[0];
      if(mejor&&mejor.r.filter(p=>!p.enVentana).length<fuera.length)alternativas.push({tipo:'RESECUENCIAR',titulo:`Cambiar el orden: ${[...fijas,...mejor.o].map(p=>p.nombre).join(' → ')}`,estado:'SIN VALIDAR',detalle:'Supone los mismos minutos de viaje por tramo; falta medir los trayectos del nuevo orden.',autoriza:'Jefe de Logística'});
      else alternativas.push({tipo:'RESECUENCIAR',titulo:'Cambiar el orden de las paradas',estado:'SIN VALIDAR',detalle:'Con los mismos minutos por tramo ningún orden mejora; se necesitan tiempos reales entre puntos.',autoriza:'Jefe de Logística'});
    }
    if(carga.cabe)alternativas.push({tipo:'OTRO_VEHICULO',titulo:`Segundo vehículo para ${primera.nombre}`,estado:'PENDIENTE',detalle:'Falta confirmar vehículo, conductor y costo.',autoriza:'Jefe de Logística'});
  }
  return {inicio,carga,plan,real,fueraDeVentana:fuera.map(p=>p.nombre),alternativas,
    consultar:`${lista.length} paradas, ${cajas} cajas, salida ${inicio}.`,
    detectar:fuera.length?`${fuera.map(p=>`${p.nombre} llegaría ${p.llegada} (ventana ${p.ventana})`).join('; ')}.`:carga.cabe?'Todas las paradas dentro de ventana y la carga cabe.':'La carga no cabe en el vehículo.',
    autorizar:'Proponer no cambia el plan: cada alternativa necesita la autorización indicada.'};
}
