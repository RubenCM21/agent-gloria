// A1 Comercial: oportunidad, cotización versionada, descuentos y contrato SOLICITAR_CREACION_PEDIDO (parcial del Grupo 6).
import {IGV,dinero,soles,suma,sumarDias,fd,producto,cliente,registrar,siguienteId,pedirAprobacion,anularAprobaciones,exigir,numero,textoLineas,ROLES} from './base.js';
import {alternativas,explicarCobertura,reservar,reservasValidas,hacerFirmes,liberarReservas,verificaciones} from './planeamiento.js';
import {exposicion,emitirAnticipo,abonoPendiente} from './finanzas.js';

export const RESPUESTAS={ACEPTADA:'Aceptada',RECHAZO_VALIDABLE:'Rechazo validable',APROBACION_REQUERIDA:'Aprobación requerida',PROMESA_ALTERNATIVA:'Promesa alternativa',CASO_ATENCION:'Caso de atención'};

export function calcularCotizacion(s,lineas,descuento){
  const detalle=lineas.map(l=>{
    const p=producto(s,l.producto),neto=dinero(p.precio*(1-descuento/100));
    return {producto:l.producto,cajas:l.cajas,precio:p.precio,neto,subtotal:dinero(neto*l.cajas),margen:dinero((neto-p.costo)/neto*100),margenMin:p.margenMin};
  });
  const subtotal=dinero(suma(detalle,d=>d.subtotal)),igv=dinero(subtotal*IGV);
  return {lineas:detalle,descuento,subtotal,igv,total:dinero(subtotal+igv)};
}

export function descuentoMaximo(s,lineas){
  let max=s.politicas.descuentoJefatura;
  for(const l of lineas){
    const p=producto(s,l.producto);
    const porMargen=(1-p.costo/(1-p.margenMin/100)/p.precio)*100;
    max=Math.min(max,Math.floor(porMargen*100)/100);
  }
  return Math.max(0,max);
}

export function cotizar(s,c,descuento=0,{motivo=''}={}){
  const d=dinero(numero(descuento,'Descuento',{min:0,max:100}));
  const pol=s.politicas,tope=descuentoMaximo(s,c.lineas);
  exigir(d<=pol.descuentoJefatura,`${d} % está fuera de política: nadie puede autorizar más de ${pol.descuentoJefatura} %.`,{regla:'Política comercial PC2'});
  exigir(d<=tope+1e-9,`${d} % deja algún producto bajo su margen mínimo. El máximo posible para este pedido es ${tope} %.`,{regla:'Margen mínimo PC2'});
  anularAprobaciones(s,c.id,['DESCUENTO'],'Cotización nueva');
  const version=(c.cotizacion?.version||0)+1;
  const calc=calcularCotizacion(s,c.lineas,d);
  c.cotizacion={id:c.cotizacion?.id||siguienteId(s,'COT'),version,...calc,vigencia:sumarDias(s.hoy,pol.vigenciaCotizacionDias),
    estado:d>pol.descuentoAgente?'EN_APROBACION':'VIGENTE',aprobacion:null,motivo};
  const datos=[...calc.lineas.map(l=>[`Margen ${producto(s,l.producto).corto}`,`${l.margen} % (mínimo ${l.margenMin} %)`,'Costo y precio PC2']),
    ['Descuento',`${d} %`,'Cliente'],['Subtotal',soles(calc.subtotal),'Cálculo'],['IGV 18 %',soles(calc.igv),'Cálculo'],['Total',soles(calc.total),'Cálculo']];
  registrar(s,{caso:c.id,agente:'A1',nivel:'ejecuta',titulo:`Cotización ${c.cotizacion.id} v${version}: ${soles(calc.total)}`,
    detalle:`${textoLineas(s,c.lineas)}. Vigente hasta el ${fd(s,c.cotizacion.vigencia)}.`,
    regla:`Hasta ${pol.descuentoAgente} % lo aplica el ejecutivo; de más de ${pol.descuentoAgente} a ${pol.descuentoJefatura} % decide Jefatura; siempre sobre el margen mínimo.`,datos});
  if(c.cotizacion.estado==='EN_APROBACION')pedirAprobacion(s,{caso:c.id,agente:'A1',tipo:'DESCUENTO',rol:'jefatura',ref:`v${version}`,
    titulo:`Descuento ${d} % en ${c.cotizacion.id}`,detalle:`Supera el ${pol.descuentoAgente} % del ejecutivo. Todos los productos conservan su margen mínimo.`,
    regla:'Descuento de más de 5 % a 10 %: Jefatura Comercial, con motivo, vigencia y responsable.',datos,prioridad:'alta',
    opciones:[{id:'APROBAR',texto:`Aprobar ${d} %`},{id:'RECHAZAR',texto:`Rechazar y ofrecer ${pol.descuentoAgente} %`}]});
  return c.cotizacion;
}

export function decidirDescuento(s,c,aprobacion,decision,{motivo,actor}){
  const q=c.cotizacion;
  if(decision==='APROBAR'){
    q.estado=c.aceptacion?'ACEPTADA':'VIGENTE';q.aprobacion={por:ROLES.jefatura,motivo,fecha:s.hoy,vigencia:q.vigencia};
    registrar(s,{caso:c.id,agente:'A1',nivel:'autoriza',actor,titulo:`Jefatura autorizó ${q.descuento} %`,detalle:`Motivo: ${motivo}. Vale hasta el ${fd(s,q.vigencia)}.`,
      regla:'La autorización queda con motivo, vigencia y responsable.',datos:[['Total',soles(q.total),'Cotización']]});
  }else{
    registrar(s,{caso:c.id,agente:'A1',nivel:'rechaza',actor,titulo:`Jefatura rechazó ${q.descuento} %`,detalle:`Motivo: ${motivo}.`,regla:'Sin autorización no se aplica el descuento.'});
    cotizar(s,c,s.politicas.descuentoAgente,{motivo:'Descuento máximo del ejecutivo tras el rechazo'});
    c.aceptacion=null;
  }
}

// A1 pide a A2 la disponibilidad. A2 calcula con stock (A4), calidad (QM), mantenimiento (PM) y materiales, verifica cada
// pieza y solo entonces ofrece la alternativa: la validación es una regla del agente, no una persona.
export function consultarDisponibilidad(s,c){
  const r=alternativas(s,c.lineas,c.fechaSolicitada,c.id);
  explicarCobertura(s,c.id,r.cobertura);
  c.cobertura=r.cobertura.map(x=>({producto:x.producto,pedido:x.pedido,disponible:x.atp.disponible,fisico:x.atp.fisico,reservado:x.atp.reservado,retenido:x.atp.retenido,sinVida:x.atp.sinVida,faltante:x.faltante,sinCobertura:x.sinCobertura,futuro:x.futuro}));
  registrar(s,{caso:c.id,agente:'A1',para:'A2',nivel:'consulta',titulo:'Pide disponibilidad para la fecha del cliente',detalle:`${textoLineas(s,c.lineas)} para el ${fd(s,c.fechaSolicitada)}.`,regla:'COM-03 Sin fecha y cantidad no se consulta disponibilidad.'});
  const todas=r.opciones.map(o=>({...o,verificaciones:verificaciones(s,o,c.id)}));
  const rechazadas=todas.filter(o=>o.verificaciones.some(v=>!v.ok));
  c.opciones=todas.filter(o=>o.verificaciones.every(v=>v.ok)).map(o=>({...o,aprobada:true}));
  c.alternativaElegida=null;c.aceptacion=null;
  anularAprobaciones(s,c.id,['PROMESA'],'Disponibilidad recalculada');
  liberarReservas(s,c.id,'Disponibilidad recalculada');
  const sinCob=[...(r.sinCobertura||[])];
  if(rechazadas.length)registrar(s,{caso:c.id,agente:'A2',para:'A1',nivel:'alerta',titulo:`No se ofrece ${rechazadas.map(o=>o.id).join(', ')}: falló una verificación`,
    detalle:rechazadas.flatMap(o=>o.verificaciones.filter(v=>!v.ok).map(v=>`${v.nombre}: ${v.detalle}`)).join(' | '),regla:'PLA-04 Una promesa se ofrece solo si todo lo que la sostiene se verificó.'});
  if(sinCob.length){
    c.atencion={causa:`No hay stock ni producción programada para ${sinCob.map(x=>`${x.cajas} cajas de ${producto(s,x.producto).corto}`).join(', ')}.`,responsable:ROLES.planeamiento,plazo:sumarDias(s.hoy,1)};
    registrar(s,{caso:c.id,agente:'A2',para:'A1',nivel:'alerta',titulo:'Atención personal: parte del pedido no tiene cobertura',detalle:c.atencion.causa,regla:'Sin evidencia de cobertura no se promete.',datos:[['Responsable',c.atencion.responsable],['Fecha límite',fd(s,c.atencion.plazo)]]});
  }else c.atencion=null;
  const principal=c.opciones[0];
  if(!principal)return c.opciones;
  // Reserva temporal de la opción principal: protege el stock mientras el cliente decide.
  reservar(s,c.id,principal);
  registrar(s,{caso:c.id,agente:'A2',para:'A1',nivel:'ejecuta',titulo:`Valida ${c.opciones.length===1?'la alternativa':`${c.opciones.length} alternativas`} y reserva ${s.politicas.reservaDias*24} horas`,
    detalle:principal.entregas.map((e,i)=>`Entrega ${i+1} (${fd(s,e.fecha)}): ${textoLineas(s,e.lineas)}`).join(' · '),
    regla:'PLA-04 Una promesa se ofrece solo si stock, capacidad, mantenimiento y materiales la cubren. La reserva temporal es reversible y vence sola.',
    datos:[...principal.verificaciones.map(v=>[v.nombre,`${v.ok?'Cumple':'No cumple'}: ${v.detalle}`,'Verificación']),['Vence la reserva',fd(s,sumarDias(s.hoy,s.politicas.reservaDias))]]});
  return c.opciones;
}

export function aceptarAlternativa(s,c,idOpcion,{actor}){
  exigir(c.cotizacion,'Primero hay que cotizar.');
  exigir(!c.pedido,'El pedido ya está confirmado; un cambio se gestiona como solicitud de cambio.');
  exigir(c.cotizacion.vigencia>=s.hoy,'La cotización venció. Emite una nueva versión antes de aceptar.',{regla:'Cotización vencida no genera pedido'});
  const o=c.opciones?.find(x=>x.id===idOpcion);
  exigir(o,'Elige una de las alternativas ofrecidas.');
  exigir(o.aprobada,'Planeamiento todavía no valida esa alternativa.',{regla:'La promesa la valida Planeamiento'});
  if(o.tipo==='SOLO_STOCK'){
    c.lineas=o.entregas[0].lineas.map(l=>({producto:l.producto,cajas:l.cajas}));
    cotizar(s,c,c.cotizacion.descuento,{motivo:'Pedido reducido a lo disponible'});
  }
  c.alternativaElegida=o.id;
  c.aceptacion={opcion:o.id,fecha:s.hoy,por:actor};
  if(c.cotizacion.estado==='VIGENTE')c.cotizacion.estado='ACEPTADA';
  reservar(s,c.id,o);
  registrar(s,{caso:c.id,agente:'A1',nivel:'autoriza',actor,titulo:`El cliente aceptó la alternativa ${o.id}`,detalle:`${o.titulo}. ${o.entregas.map(e=>`${textoLineas(s,e.lineas)} el ${fd(s,e.fecha)}`).join(' + ')}.`,
    regla:'Sin aceptación del cliente no hay pedido.',datos:[['Total',soles(c.cotizacion.total),'Cotización'],['Pago',c.pago]]});
}

// El cliente confirma o cambia el lugar de entrega. Mientras la entrega no salga, la guía y el viaje usan la dirección vigente.
export function cambiarDestino(s,c,{direccion,referencia='',confirma=false},{actor}){
  const k=cliente(s,c.cliente);
  const sinSalir=(c.entregas||[]).filter(e=>!['EN_RUTA','ENTREGADA','ENTREGA_PARCIAL','RECHAZADA','ANULADA'].includes(e.estado));
  exigir(c.estado==='ABIERTO','El caso ya está cerrado.');
  exigir(!c.pedido||sinSalir.length,'Todas las entregas ya salieron: la dirección no se puede cambiar.',{regla:'El destino se fija antes de que salga el camión'});
  const nueva=String(direccion||'').trim().slice(0,160);
  if(confirma||!nueva||nueva===k.direccion){
    c.destino={direccion:k.direccion,referencia:c.destino?.referencia||'',cambiada:false,confirmada:true,fecha:s.hoy};
    registrar(s,{caso:c.id,agente:'A1',nivel:'autoriza',actor,titulo:'El cliente confirmó el lugar de entrega',detalle:k.direccion,regla:'La ubicación de entrega la confirma el cliente.',datos:[['Dirección',k.direccion,'CRM']]});
    return;
  }
  exigir(nueva.length>=8,'Escribe la dirección completa (calle, número y distrito).');
  c.destino={direccion:nueva,referencia:String(referencia||'').slice(0,120),cambiada:true,confirmada:true,fecha:s.hoy};
  registrar(s,{caso:c.id,agente:'A1',nivel:'autoriza',actor,titulo:'El cliente cambió el lugar de entrega',detalle:`${nueva}. Transporte revisa que la ruta y la ventana sigan cumpliéndose.`,regla:'La ubicación de entrega la confirma el cliente.',datos:[['Dirección nueva',nueva,'Cliente'],['Dirección anterior',k.direccion,'CRM']]});
}

// Contrato del parcial: una solicitud con ID estable; el ERP responde una de cinco formas con causa, responsable y plazo.
export function enviarSolicitud(s,c){
  if(c.pedido)return responder(s,c,'ACEPTADA',{causa:`Solicitud repetida: ya existe ${c.pedido.id}. No se crea otro pedido.`,silencioso:false});
  exigir(c.cotizacion,'No hay cotización.');
  c.solicitud=c.solicitud||{id:siguienteId(s,'SOL'),intentos:0,respuestas:[]};
  c.solicitud.intentos++;
  const q=c.cotizacion,cl=cliente(s,c.cliente);
  const controles=[];
  const falla=(codigo,datos)=>{c.solicitud.controles=controles;return responder(s,c,codigo,datos);};
  const vigente=q.vigencia>=s.hoy,habilitado=cl.estado==='HABILITADO';
  controles.push({nombre:'Cliente habilitado y cotización vigente',ok:habilitado&&vigente});
  if(!habilitado)return falla('RECHAZO_VALIDABLE',{causa:'El cliente no está habilitado en el ERP.',responsable:ROLES.ejecutivo});
  if(!vigente)return falla('RECHAZO_VALIDABLE',{causa:`La cotización venció el ${fd(s,q.vigencia)}.`,responsable:ROLES.ejecutivo});
  if(c.atencion&&!c.opciones?.length)return falla('CASO_ATENCION',{causa:c.atencion.causa,responsable:c.atencion.responsable});
  const descuentoOk=q.descuento<=s.politicas.descuentoAgente||!!q.aprobacion;
  controles.push({nombre:'Descuento y margen autorizados',ok:descuentoOk});
  if(!descuentoOk)return falla('APROBACION_REQUERIDA',{causa:`El descuento de ${q.descuento} % espera a Jefatura Comercial.`,responsable:ROLES.jefatura});
  const opcion=c.opciones?.find(x=>x.id===c.alternativaElegida);
  if(!opcion||!c.aceptacion)return falla('RECHAZO_VALIDABLE',{causa:'El cliente aún no acepta una alternativa de entrega.',responsable:ROLES.cliente});
  if(c.pago==='CREDITO'){
    const x=exposicion(s,c.cliente,c.id),exceso=dinero(q.total-x.disponible);
    const ok=exceso<=0||c.credito?.excepcion||c.credito?.anticipo>=exceso;
    controles.push({nombre:'Crédito suficiente',ok:!!ok});
    registrar(s,{caso:c.id,agente:'A6',para:'A1',nivel:ok?'consulta':'alerta',titulo:ok?(exceso>0?(c.credito?.excepcion?'Crédito excedido, liberado por excepción':'Crédito excedido, cubierto con anticipo'):'Crédito suficiente'):`El pedido excede el crédito en ${soles(exceso)}`,
      detalle:'Exposición = deuda abierta + pedidos aprobados sin facturar.',regla:'Crédito insuficiente: liberar, pedir abono o garantía, o rechazar (decide Créditos).',
      datos:[['Línea',soles(x.linea),'ERP'],['Deuda abierta',soles(x.deuda),'FI'],['Comprometido sin facturar',soles(x.comprometido),'ERP'],['Disponible',soles(x.disponible),'Cálculo'],['Total del pedido',soles(q.total),'Cotización']]});
    if(!ok){
      const falta=abonoPendiente(s,c);
      if(falta)return falla('APROBACION_REQUERIDA',{causa:`Falta el abono de ${soles(falta)} que pidió Créditos.`,responsable:ROLES.creditos});
      // Solo se puede pedir un abono si hay deuda que alcance; si no, se pide como anticipo de este pedido.
      const sobreDeuda=x.deuda>=exceso;
      pedirAprobacion(s,{caso:c.id,agente:'A6',tipo:'CREDITO',rol:'creditos',titulo:`Crédito excedido en ${soles(exceso)}`,
        detalle:`${cl.nombre}: disponible ${soles(x.disponible)}, pedido ${soles(q.total)}.`,regla:'El agente no libera crédito por sí mismo.',prioridad:'alta',
        datos:[['Exceso',soles(exceso),'Cálculo'],sobreDeuda?['Abono mínimo sugerido',soles(Math.ceil(exceso/500)*500),'Redondeo a 500']:['Deuda abierta a la cual abonar',soles(x.deuda),'FI: no alcanza para el exceso']],
        opciones:[{id:'PEDIR_ABONO',texto:sobreDeuda?`Pedir abono sobre la deuda (mín. ${soles(exceso)})`:`Pedir anticipo de este pedido (${soles(exceso)})`},{id:'LIBERAR',texto:'Liberar por excepción'},{id:'RECHAZAR',texto:'Rechazar pedido'}]});
      return falla('APROBACION_REQUERIDA',{causa:`Crédito excedido en ${soles(exceso)}.`,responsable:ROLES.creditos});
    }
  }else controles.push({nombre:`Crédito (no aplica: pago ${c.pago.toLowerCase()})`,ok:true});
  const v=reservasValidas(s,c.id);
  const pedidas=suma(opcion.entregas,e=>suma(e.lineas,l=>l.cajas));
  const cubre=v.valido&&v.cajas>=pedidas;
  controles.push({nombre:'Disponibilidad reservada (stock liberado o plan con capacidad)',ok:cubre});
  if(!cubre){
    consultarDisponibilidad(s,c);
    return falla('PROMESA_ALTERNATIVA',{causa:v.problemas[0]||'La reserva venció o ya no cubre el pedido.',responsable:ROLES.planeamiento});
  }
  c.solicitud.controles=controles;
  c.pedido={id:siguienteId(s,'PED'),fecha:s.hoy,total:q.total,estado:'CONFIRMADO'};
  c.entregas=opcion.entregas.map((e,i)=>({n:i+1,fecha:e.fecha,lineas:structuredClone(e.lineas),estado:'PENDIENTE'}));
  c.promesas=[{version:1,tipo:'ORIGINAL',partes:c.entregas.map(e=>({fecha:e.fecha,cajas:suma(e.lineas,l=>l.cajas)})),motivo:'Aceptada por el cliente al confirmar'}];
  hacerFirmes(s,c.id);
  anularAprobaciones(s,c.id,['PROMESA','CREDITO'],'Pedido confirmado');
  registrar(s,{caso:c.id,agente:'A2',para:'A4',nivel:'ejecuta',titulo:'Reserva firme y promesa original congelada',detalle:c.entregas.map(e=>`Entrega ${e.n}: ${textoLineas(s,e.lineas)} el ${fd(s,e.fecha)}`).join(' · '),
    regla:'La promesa original no se edita; un cambio crea una versión nueva y se miden ambas.'});
  if(c.pago==='ANTICIPO')emitirAnticipo(s,c,40);
  else if(c.pago==='CREDITO'&&c.credito?.anticipo)emitirAnticipo(s,c,null,c.credito.anticipo);
  return responder(s,c,'ACEPTADA',{causa:`Pedido ${c.pedido.id} creado con ${c.entregas.length} ${c.entregas.length>1?'entregas':'entrega'}.`});
}

function responder(s,c,codigo,{causa,responsable=null,silencioso=false}){
  const plazo=codigo==='ACEPTADA'?null:sumarDias(s.hoy,1);
  const r={codigo,texto:RESPUESTAS[codigo],causa,responsable,plazo,fecha:s.hoy,intento:c.solicitud?.intentos||1,objeto:c.solicitud?.id};
  c.solicitud?.respuestas.push(r);
  if(!silencioso)registrar(s,{caso:c.id,agente:'A1',para:codigo==='ACEPTADA'?'A2':null,nivel:codigo==='ACEPTADA'?'ejecuta':'alerta',titulo:`ERP respondió a ${r.objeto||'la solicitud'}: ${r.texto}`,detalle:causa,
    regla:'SOLICITAR_CREACION_PEDIDO responde: aceptada, rechazo validable, aprobación requerida, promesa alternativa o caso de atención.',
    datos:[['Intento',r.intento],...(responsable?[['Responsable',responsable],['Fecha límite',fd(s,plazo)]]:[])]});
  return r;
}
