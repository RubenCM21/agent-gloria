// A7 Almacén (WMS) y A8 Transporte (TMS).
import {sumarDias,siguienteHabil,suma,fd,producto,cliente,registrar,siguienteId,pedirAprobacion,exigir,entero,numero,texto,textoLineas,soles} from './base.js';
import {cumpleVida,diasMinimos,cobertura} from './planeamiento.js';
import {cambioAbierto,revisarCompromisos} from './cambios.js';
import {anticipoPendiente} from './finanzas.js';

export const reservasDeEntrega=(s,c,n)=>s.reservas.filter(r=>r.estado==='ACTIVA'&&r.caso===c.id&&r.entrega===n);
const entregaDe=(c,n)=>{const e=c.entregas?.find(x=>x.n===Number(n));exigir(e,'Entrega no encontrada.',{status:404});return e;};

export function motivosNoPreparable(s,c,e){
  const m=[];
  if(e.bloqueada)m.push(e.bloqueada);
  if(cambioAbierto(c,e.n))m.push('Hay un cambio de promesa sin resolver.');
  const anticipo=anticipoPendiente(s,c);
  if(anticipo)m.push(`Falta cobrar el anticipo ${anticipo.id} (${soles(anticipo.saldo)}).`);
  const desde=sumarDias(e.fecha,-1);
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
  const lineas=reservas.map(r=>{const l=s.lotes.find(x=>x.id===r.lote);return {producto:r.producto,lote:r.lote,cajas:r.cajas,vence:l.vence,almacen:l.almacen};})
    .sort((a,b)=>a.vence.localeCompare(b.vence));
  if(faltante){
    const lote=lineas[0].lote,l=s.lotes.find(x=>x.id===lote),q=entero(faltante,'Cajas faltantes',{min:1,max:lineas[0].cajas});
    e.bloqueada=`Faltan ${q} cajas del lote ${lote} en la ubicación.`;
    registrar(s,{caso:c.id,agente:'A7',nivel:'alerta',actor,titulo:`Faltante al preparar la entrega ${e.n}`,detalle:e.bloqueada,regla:'El inventario no se ajusta sin el Jefe de Almacén.',datos:[['Sistema',l.cajas,'WMS'],['Encontrado',l.cajas-q,'Conteo']]});
    pedirAprobacion(s,{caso:c.id,agente:'A7',tipo:'AJUSTE',rol:'almacen',ref:`${lote}:${l.cajas-q}`,titulo:`Ajustar ${lote}: ${l.cajas} → ${l.cajas-q} cajas`,detalle:'Diferencia detectada al preparar. Requiere recuento y causa.',regla:'Ajuste de inventario: Jefe de Almacén.',prioridad:'alta'});
    return;
  }
  e.preparacion={id:siguienteId(s,'PK'),fecha:s.hoy,lineas};
  e.estado='PREPARADA';
  registrar(s,{caso:c.id,agente:'A7',nivel:'ejecuta',actor,titulo:`${e.preparacion.id}: entrega ${e.n} preparada`,detalle:lineas.map(x=>`${x.cajas} de ${producto(s,x.producto).corto} · lote ${x.lote} (vence ${fd(s,x.vence)})`).join(' · '),
    regla:'Vence primero, sale primero; solo lotes liberados.',datos:lineas.map(x=>[x.lote,`${x.cajas} cajas`,x.almacen])});
}

export function conteo(s,{lote:id,contado},{actor}){
  const l=s.lotes.find(x=>x.id===id);
  exigir(l,'Lote no encontrado.',{status:404});
  const q=entero(contado,'Cantidad contada',{min:0}),dif=q-l.cajas;
  registrar(s,{agente:'A7',nivel:dif?'alerta':'ejecuta',actor,titulo:`Conteo cíclico ${id}: ${dif?`diferencia de ${dif} cajas`:'sin diferencia'}`,detalle:`Sistema ${l.cajas}, contado ${q}.`,regla:'El conteo no modifica el stock; el ajuste se aprueba.'});
  if(dif)pedirAprobacion(s,{agente:'A7',tipo:'AJUSTE',rol:'almacen',ref:`${id}:${q}`,titulo:`Ajustar ${id}: ${l.cajas} → ${q} cajas`,detalle:`Diferencia de ${dif} cajas en conteo cíclico.`,regla:'Ajuste de inventario: Jefe de Almacén.'});
}
export function decidirAjuste(s,aprobacion,decision,{motivo,actor}){
  const [id,q]=aprobacion.ref.split(':'),l=s.lotes.find(x=>x.id===id),c=s.casos.find(x=>x.id===aprobacion.caso);
  const bloqueadas=c?(c.entregas||[]).filter(e=>e.bloqueada?.startsWith('Faltan')):[];
  if(decision==='APROBAR'){
    const antes=l.cajas;l.cajas=Number(q);
    registrar(s,{caso:aprobacion.caso,agente:'A7',nivel:'autoriza',actor,titulo:`Ajuste aprobado: ${id} ${antes} → ${l.cajas} cajas`,detalle:`Causa: ${motivo}.`,regla:'Todo ajuste queda con autor y causa.'});
    for(const e of bloqueadas)e.bloqueada=null;
    revisarCompromisos(s,`Ajuste de inventario en ${id}`);
  }else{
    for(const e of bloqueadas)e.bloqueada=null;
    registrar(s,{caso:aprobacion.caso,agente:'A7',nivel:'rechaza',actor,titulo:`Ajuste rechazado en ${id}`,detalle:motivo,regla:'Se mantiene el saldo del sistema.'});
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
      if(!falta)break;const q=Math.min(falta,l.cajas);l.cajas-=q;falta-=q;
      let destino=s.lotes.find(x=>x.id===`${l.id}-HUA`);
      if(!destino){destino={...l,id:`${l.id}-HUA`,almacen:producto(s,r.producto).frio?'ALM-FRIO':'ALM-HUA',cajas:0};s.lotes.push(destino);}
      destino.cajas+=q;
      if(primero){Object.assign(r,{lote:destino.id,cajas:q,origenAlmacen:null});primero=false;}
      else s.reservas.push({...r,id:siguienteId(s,'RES'),lote:destino.id,cajas:q,origenAlmacen:null});
    }
    exigir(!falta,'El almacén de origen no tiene las cajas comprometidas.');
  }
  registrar(s,{caso:c.id,agente:'A7',nivel:'ejecuta',actor,titulo:'Traslado desde Arequipa recibido en Huachipa',detalle:textoLineas(s,lista),regla:'Lo trasladado conserva su lote y su vencimiento.'});
}

// ---------- Transporte ----------
export function cargaDe(s,lineas){
  const cajas=suma(lineas,l=>l.cajas);
  const kg=Math.round(suma(lineas,l=>l.cajas*producto(s,l.producto).kg)*100)/100;
  const m3=Math.round(suma(lineas,l=>l.cajas*producto(s,l.producto).m3)*1000)/1000;
  return {cajas,kg,m3,frio:lineas.some(l=>producto(s,l.producto).frio)};
}
export function vehiculoPara(s,carga){
  return s.vehiculos.filter(v=>(!carga.frio||v.frio)&&(carga.frio||!v.frio)&&carga.kg<=v.kg&&carga.m3<=v.m3).sort((a,b)=>a.kg-b.kg)[0]||null;
}
export const usoVehiculo=(carga,v)=>({peso:Math.round(carga.kg/v.kg*1000)/10,volumen:Math.round(carga.m3/v.m3*1000)/10});
const hhmm=min=>`${String(Math.floor(min/60)%24).padStart(2,'0')}:${String(min%60).padStart(2,'0')}`;
const minutos=t=>{const m=/^(\d{1,2}):(\d{2})$/.exec(String(t||''));exigir(m&&Number(m[1])<24&&Number(m[2])<60,`Hora inválida: ${t}. Usa HH:MM.`);return Number(m[1])*60+Number(m[2]);};
const VIAJE={Ate:60,'San Juan de Lurigancho':55,'Los Olivos':50};

export function planRuta(s,c){
  const cl=cliente(s,c.cliente),distrito=Object.keys(VIAJE).find(d=>cl.direccion.includes(d))||'Lima';
  const salida='07:00',viaje=VIAJE[distrito]||60,llegada=hhmm(minutos(salida)+viaje);
  return {origen:'Huachipa',destino:cl.direccion,salida,viaje,llegada,ventana:cl.ventana,enVentana:llegada>=cl.ventana.desde&&llegada<=cl.ventana.hasta,servicio:30};
}

export function emitirGuia(s,c,{entrega:n},{actor}){
  const e=entregaDe(c,n);
  exigir(e.estado==='PREPARADA',`Primero se prepara la entrega ${e.n}.`,{regla:'La guía se emite sobre carga preparada'});
  exigir(!e.bloqueada,e.bloqueada);
  exigir(!cambioAbierto(c,e.n),'Hay un cambio de promesa sin resolver: no se emite guía.');
  const carga=cargaDe(s,e.lineas),v=vehiculoPara(s,carga);
  exigir(v,`La carga (${carga.kg} kg, ${carga.m3} m³) no cabe en ningún vehículo ${carga.frio?'frigorífico':'disponible'}. Logística debe dividirla o contratar otro.`,{regla:'No se excede peso ni volumen'});
  const ruta=planRuta(s,c),uso=usoVehiculo(carga,v);
  e.guia={id:`T001-${String((s.seq.T=(s.seq.T||0)+1)).padStart(6,'0')}`,fecha:s.hoy,vehiculo:v.id,nombreVehiculo:v.nombre,conductor:v.conductor,lineas:structuredClone(e.preparacion.lineas),...carga,uso,ruta};
  e.estado='GUIA';
  registrar(s,{caso:c.id,agente:'A8',nivel:'autoriza',actor,titulo:`Guía de remisión ${e.guia.id} para la entrega ${e.n}`,detalle:`${v.nombre} · ${v.conductor} · llegada estimada ${ruta.llegada} (ventana ${ruta.ventana.desde}–${ruta.ventana.hasta}).`,
    regla:'La guía se emite antes de entregar la carga al transportista (SUNAT).',datos:[['Peso',`${carga.kg} kg de ${v.kg} (${uso.peso} %)`,'TMS'],['Volumen',`${carga.m3} m³ de ${v.m3} (${uso.volumen} %)`,'TMS'],['Lotes',e.guia.lineas.map(l=>`${l.lote} (${l.cajas})`).join(', '),'WMS']]});
}

export function despachar(s,c,{entrega:n},{actor}){
  const e=entregaDe(c,n);
  exigir(e.estado==='GUIA',`No hay guía para la entrega ${e.n}: no se despacha sin guía.`,{regla:'Sin guía no sale la carga'});
  exigir(!e.bloqueada,e.bloqueada);
  exigir(!cambioAbierto(c,e.n),'Hay un cambio de promesa sin resolver: no se despacha.');
  exigir(s.hoy>=e.fecha,`La salida es el día comprometido (${fd(s,e.fecha)}). Adelantarla requiere un cambio autorizado.`,{regla:'No se cambia la fecha sin autorización'});
  for(const x of e.guia.lineas){
    const l=s.lotes.find(y=>y.id===x.lote);
    exigir(l&&l.estado==='LIBERADO'&&l.cajas>=x.cajas,`El lote ${x.lote} ya no está disponible para despachar.`,{regla:'Se revalida el lote al salir'});
  }
  for(const x of e.guia.lineas){const l=s.lotes.find(y=>y.id===x.lote);l.cajas-=x.cajas;}
  for(const r of reservasDeEntrega(s,c,e.n))r.estado='CONSUMIDA';
  e.estado='EN_RUTA';e.despacho={fecha:s.hoy,hora:e.guia.ruta.salida,tarde:s.hoy>e.fecha};
  registrar(s,{caso:c.id,agente:'A8',nivel:s.hoy>e.fecha?'alerta':'ejecuta',actor,titulo:`Entrega ${e.n} en ruta${s.hoy>e.fecha?' con atraso':''}`,detalle:`Salida ${e.guia.ruta.salida}. El stock sale del almacén.`,regla:'WMS, TMS y ERP comparten el mismo estado.',datos:[['Cajas',e.guia.cajas,'WMS'],['Guía',e.guia.id,'TMS']]});
}

export function confirmarEntrega(s,c,{entrega:n,recibidas,receptor,motivo,temperatura},{actor}){
  const e=entregaDe(c,n);
  exigir(e.estado==='EN_RUTA',`La entrega ${e.n} no está en ruta.`);
  const quien=texto(receptor,'Nombre de quien recibe',80);
  const temp=temperatura===undefined||temperatura===null||temperatura===''?null:numero(temperatura,'Temperatura',{min:-20,max:60});
  const hayFrio=e.lineas.some(l=>producto(s,l.producto).frio);
  exigir(!hayFrio||temp!==null,'La leche fresca requiere registrar la temperatura de llegada.',{regla:'Cadena de frío'});
  const lineas=e.lineas.map(l=>{
    const p=producto(s,l.producto);
    const caliente=p.frio&&temp>6;
    const q=caliente?0:recibidas?.[l.producto]===undefined||recibidas[l.producto]===''?l.cajas:entero(recibidas[l.producto],`Cajas recibidas de ${p.corto}`,{min:0,max:l.cajas});
    return {producto:l.producto,enviadas:l.cajas,recibidas:q};
  });
  const faltan=lineas.filter(l=>l.recibidas<l.enviadas).map(l=>({producto:l.producto,cajas:l.enviadas-l.recibidas}));
  const caliente=hayFrio&&temp>6;
  const causa=faltan.length?(caliente?`Temperatura ${temp} °C fuera de rango (máx. 6 °C)`:texto(motivo,'Motivo de la diferencia',160)):null;
  e.pod={fecha:s.hoy,receptor:quien,lineas,temperatura:temp,motivo:causa};
  const total=suma(lineas,l=>l.recibidas);
  e.estado=!faltan.length?'ENTREGADA':total?'ENTREGA_PARCIAL':'RECHAZADA';
  registrar(s,{caso:c.id,agente:'A8',nivel:faltan.length?'alerta':'ejecuta',actor,titulo:`Entrega ${e.n}: ${e.estado.replace('_',' ').toLowerCase()} (${total} de ${suma(lineas,l=>l.enviadas)} cajas)`,
    detalle:`Recibió ${quien}.${causa?` Motivo: ${causa}.`:''}`,regla:'La prueba de entrega sustenta la factura y el cumplimiento.',datos:[['Fecha comprometida',fd(s,e.fecha),'ERP'],['Fecha real',fd(s,s.hoy),'TMS'],...(temp!==null?[['Temperatura',`${temp} °C`,'Sensor (sintético)']]:[])]});
  if(faltan.length){
    for(const f of faltan){
      const origen=s.lotes.find(l=>l.id===e.guia.lineas.find(x=>x.producto===f.producto).lote);
      s.lotes.push({...origen,id:`LT-DEV-${siguienteId(s,'DEV').slice(4)}`,cajas:f.cajas,estado:caliente?'RECHAZADO':'EN_INSPECCION',origen:`Devolución ${e.guia.id}`,producido:s.hoy});
    }
    pedirAprobacion(s,{caso:c.id,agente:'A1',tipo:'SALDO',rol:'jefatura',ref:`E${e.n}`,titulo:`Entrega ${e.n}: faltan ${textoLineas(s,faltan)}`,detalle:`${causa}. Lo devuelto queda en cuarentena.`,
      regla:'El saldo no entregado sigue pendiente: reponer o anular, con aviso al cliente. Solo se factura lo recibido.',prioridad:'alta',opciones:[{id:'REPONER',texto:'Programar reposición'},{id:'ANULAR',texto:'Anular el saldo'}]});
    e.faltante=faltan;
  }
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
  registrar(s,{caso:c.id,agente:'A2',nivel:'autoriza',actor,titulo:`Reposición programada: entrega ${destino} el ${fd(s,entregarEn)}`,detalle:textoLineas(s,lineas),regla:'La reposición es una nueva fecha; el cumplimiento original no cambia.'});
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
