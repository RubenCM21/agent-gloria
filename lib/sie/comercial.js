// A1 Comercial: oportunidad, cotización versionada, descuentos y contrato SOLICITAR_CREACION_PEDIDO (parcial del Grupo 6).
import {IGV,dinero,soles,suma,sumarDias,fd,producto,cliente,registrar,siguienteId,pedirAprobacion,anularAprobaciones,exigir,numero,textoLineas,ROLES} from './base.js';
import './aps.js';
import {aceptaSinReservas} from './afirmacion.js';
import {chatDe} from './conversaciones.js';
import {alternativas,explicarCobertura,reservar,reservasValidas,hacerFirmes,liberarReservas,verificaciones,verificacionTransporte} from './planeamiento.js';
import {exposicion,emitirAnticipo,abonoPendiente,registrarHistorial} from './finanzas.js';
import {evaluarDescuento,topeMargen,decisorDe,rentabilidad,POLITICA_DESCUENTOS,quienResponde,rangoOferta,PASO_DESCUENTO} from './politica.js';

export const RESPUESTAS={ABONO_REQUERIDO:'Abono requerido',ACEPTADA:'Aceptada',RECHAZO_VALIDABLE:'Rechazo validable',APROBACION_REQUERIDA:'Aprobación requerida',PROMESA_ALTERNATIVA:'Promesa alternativa',CASO_ATENCION:'Caso de atención'};

export function calcularCotizacion(s,lineas,descuento){
  // Cada línea toma el descuento pedido, pero nunca más del que su margen mínimo permite: así productos con márgenes distintos reciben descuentos distintos.
  const detalle=lineas.map(l=>{
    const p=producto(s,l.producto),dl=Math.min(descuento,topeMargen(p)),neto=dinero(p.precio*(1-dl/100));
    return {producto:l.producto,cajas:l.cajas,precio:p.precio,descuentoLinea:dl,neto,subtotal:dinero(neto*l.cajas),margen:dinero((neto-p.costo)/neto*100),margenMin:p.margenMin};
  });
  const subtotal=dinero(suma(detalle,d=>d.subtotal)),igv=dinero(subtotal*IGV);
  return {lineas:detalle,descuento,subtotal,igv,total:dinero(subtotal+igv)};
}

export const evaluacionDe=(s,c,solicitado=null)=>evaluarDescuento(s,{cliente:c.cliente,lineas:c.lineas,excluirCaso:c.id,solicitado});
export const descuentoMaximo=(s,c)=>evaluacionDe(s,c).maximoPermitido;

// Una sola puerta para el descuento: se evalúa al cliente y al pedido; hasta el límite del ejecutivo se aplica solo,
// de ahí al máximo calculado lo decide Jefatura. Si el cliente pide más de lo permitido, se le ofrece lo máximo permitido (contraoferta).
export function cotizar(s,c,descuento=0,{motivo='',contraoferta=false,autorizado=null}={}){
  const solicitado=dinero(numero(descuento,'Descuento',{min:0,max:100}));
  const pol=s.politicas,ev=evaluacionDe(s,c,solicitado);
  for(const l of ev.productos)exigir(l.viable,`${producto(s,l.producto).corto} no cumple su margen mínimo ni siquiera sin descuento: no se puede cotizar como condición válida.`,{regla:'Margen mínimo PC2'});
  const max=ev.maximoPermitido;
  let d=solicitado,contra=false;
  if(d>max+1e-9){
    exigir(contraoferta,`${d} % está fuera de política para este cliente y pedido: el máximo calculado es ${max} %.`,{regla:'Política comercial de descuentos'});
    d=max;contra=true;
  }
  const calc=calcularCotizacion(s,c.lineas,d);
  const efectivo=Math.max(0,...calc.lineas.map(l=>l.descuentoLinea));
  const previa=c.cotizacion;
  // Una autorización vigente se conserva si el descuento no cambia y sus fundamentos (el máximo calculado) siguen cubriéndolo.
  const conserva=!autorizado&&previa?.aprobacion?.responsable&&['VIGENTE','ACEPTADA'].includes(previa.estado)&&d===previa.descuento&&efectivo>pol.descuentoAgente&&max>=efectivo;
  if(!conserva)anularAprobaciones(s,c.id,['DESCUENTO'],'Cotización nueva');
  if(previa)(c.historialCotizaciones||=[]).push(structuredClone(previa));
  const version=(previa?.version||0)+1,id=previa?.id||siguienteId(s,'COT');
  const decide=decisorDe(efectivo);
  const necesitaJefatura=!autorizado&&!conserva&&decide==='jefatura';
  c.cotizacion={id,version,...calc,solicitado:contra?solicitado:null,contraoferta:contra,vigencia:sumarDias(s.hoy,pol.vigenciaCotizacionDias),
    estado:necesitaJefatura?'EN_APROBACION':'VIGENTE',aprobacion:null,motivo,decide,evaluacion:{...ev,solicitado,aplicado:d},rentabilidad:rentabilidad(s,calc.lineas)};
  const q=c.cotizacion,ref=`${id} v${version}`;
  if(conserva)q.aprobacion={...previa.aprobacion,cotizacion:ref,conservada:true};
  else if(autorizado)q.aprobacion={...autorizado,fecha:s.hoy,vigencia:q.vigencia,porcentaje:efectivo,cotizacion:ref};
  else if(!necesitaJefatura&&efectivo>0)q.aprobacion={por:ROLES.ejecutivo,responsable:null,automatica:true,motivo:`Hasta ${pol.descuentoAgente} % lo aplica el ejecutivo`,fecha:s.hoy,vigencia:q.vigencia,porcentaje:efectivo,cotizacion:ref};
  const datos=[...calc.lineas.map(l=>[`Margen ${producto(s,l.producto).corto}`,`${l.margen} % (mínimo ${l.margenMin} %)`,'Costo y precio PC2']),
    ['Descuento',`${efectivo} %`,contra?`El cliente pidió ${solicitado} %`:'Cliente'],
    ['Subtotal',soles(calc.subtotal),'Cálculo'],['IGV 18 %',soles(calc.igv),'Cálculo'],['Total',soles(calc.total),'Cálculo']];
  registrar(s,{caso:c.id,agente:'A1',nivel:'ejecuta',titulo:`Cotización ${id} v${version}: ${soles(calc.total)}`,
    detalle:`${textoLineas(s,c.lineas)}. Vigente hasta el ${fd(s,q.vigencia)}.`,
    regla:`Hasta ${pol.descuentoAgente} % lo aplica el ejecutivo; de más de ${pol.descuentoAgente} % hasta el máximo calculado decide Jefatura; siempre sobre el margen mínimo.`,datos});
  if(contra)registrar(s,{caso:c.id,agente:'A1',nivel:'ejecuta',titulo:`Contraoferta: ${d} % en lugar de ${solicitado} %`,detalle:'El descuento pedido supera lo que permiten el historial del cliente y este pedido; se ofrece el máximo permitido.',regla:'Política comercial de descuentos: nunca se supera el máximo calculado.'});
  if(necesitaJefatura){
    pedirAprobacion(s,{caso:c.id,agente:'A1',tipo:'DESCUENTO',rol:'jefatura',ref:`v${version}`,
      titulo:`Descuento ${efectivo} % en ${id}`,detalle:`Más de ${pol.descuentoAgente} %: Jefatura Comercial responde con su contraoferta.`,
      regla:`Descuento de más de ${pol.descuentoAgente} % hasta el máximo calculado: Jefatura Comercial, con justificación y vigencia.`,datos,prioridad:'alta',
      opciones:[{id:'APROBAR',texto:`Autorizar ${efectivo} %`},{id:'CONTRAOFERTA',texto:'Contraoferta con otro porcentaje'},{id:'RECHAZAR',texto:`Rechazar y ofrecer ${Math.min(pol.descuentoAgente,max)} %`}]});
  }
  return q;
}

export function decidirDescuento(s,c,aprobacion,decision,{motivo,actor,porcentaje}){
  const q=c.cotizacion,ev=q.evaluacion,max=ev.maximoPermitido,pol=s.politicas;
  const responsable={por:ROLES.jefatura,responsable:actor,motivo};
  if(decision==='CONTRAOFERTA'){
    const p=dinero(numero(porcentaje,'El porcentaje',{min:0,max:100}));
    exigir(p<=max+1e-9,`${p} % supera el máximo calculado para este cliente y pedido (${max} %).`,{regla:'Política comercial de descuentos'});
    if(p!==q.descuento){
      cotizar(s,c,p,{motivo:'Contraoferta de Jefatura',autorizado:{...responsable,decision:'CONTRAOFERTA'}});
      c.aceptacion=null;
      registrar(s,{caso:c.id,agente:'A1',nivel:'autoriza',actor,titulo:`Jefatura contraofertó ${p} %`,detalle:`Motivo: ${motivo}. El cliente debe aceptar las nuevas condiciones.`,
        regla:'La contraoferta queda con justificación, responsable y fecha.',datos:[['Cotización',`${c.cotizacion.id} v${c.cotizacion.version}`,'A1'],['Pedido',`${q.descuento} %`,'Cliente']]});
      return;
    }
    decision='APROBAR';
  }
  if(decision==='APROBAR'){
    q.estado=c.aceptacion?'ACEPTADA':'VIGENTE';q.aprobacion={...responsable,decision:'APROBAR',fecha:s.hoy,vigencia:q.vigencia,porcentaje:q.descuento,cotizacion:`${q.id} v${q.version}`};
    registrar(s,{caso:c.id,agente:'A1',nivel:'autoriza',actor,titulo:`Jefatura autorizó ${q.descuento} %`,detalle:`Motivo: ${motivo}. Vale hasta el ${fd(s,q.vigencia)} y solo para esta cotización.`,
      regla:'La autorización queda con justificación, responsable, fecha y cotización.',datos:[['Total',soles(q.total),'Cotización']]});
  }else{
    registrar(s,{caso:c.id,agente:'A1',nivel:'rechaza',actor,titulo:`Jefatura rechazó ${q.descuento} %`,detalle:`Motivo: ${motivo}.`,regla:'Sin autorización no se aplica el descuento.'});
    cotizar(s,c,Math.min(pol.descuentoAgente,max),{motivo:'Descuento máximo del ejecutivo tras el rechazo'});
    c.aceptacion=null;
  }
}

// ---------- Negociación del descuento: el agente solo calcula el tope; la oferta la hace una persona ----------
// El cliente pide un porcentaje (o solo dice que quiere descuento). El agente calcula el máximo de ese cliente y pedido y se lo pasa al
// Ejecutivo comercial (máximo de 5 % o menos) o a Jefatura Comercial (más de 5 %). La persona escribe el porcentaje, de 0.5 en 0.5 sin pasar del
// máximo, y la justificación que lee el cliente. El tope y la fórmula quedan solo en la vista interna.
export function pedirDescuento(s,c,{porcentaje=null}={}){
  exigir(!c.pedido,'El pedido ya está confirmado: el precio no cambia.',{regla:'Precio y pago quedan fijos al confirmar'});
  exigir(c.cotizacion,'Primero hay que cotizar.');
  const pct=porcentaje===null||porcentaje===undefined||porcentaje===''?null:dinero(numero(porcentaje,'El descuento',{min:0,max:100}));
  const ev=evaluacionDe(s,c,pct),max=ev.maximoPermitido,rol=quienResponde(max),rango=rangoOferta(max,rol);
  const previa=c.negDescuento;
  anularAprobaciones(s,c.id,['DESCUENTO_OFERTA'],'El cliente cambió su solicitud de descuento');
  const ronda=(previa?.ronda||0)+1,q=c.cotizacion;
  const volver=previa?.estado==='PENDIENTE'?previa.estadoCotizacion:(q.estado==='EN_APROBACION'?'VIGENTE':q.estado);
  c.negDescuento={ronda,estado:'PENDIENTE',pedido:pct,maximo:max,rol,rango,estadoCotizacion:volver,evaluacion:{criterios:ev.criterios,puntos:ev.puntos,descuentoComercial:ev.descuentoComercial,limiteInstitucional:ev.limiteInstitucional,productos:ev.productos,historial:ev.historial,politica:ev.politica},
    historial:[...(previa?.historial||[]),{ronda,de:'Cliente',porcentaje:pct,fecha:s.hoy}]};
  q.estado='EN_APROBACION';
  const datos=[['Pidió el cliente',pct===null?'Un descuento, sin porcentaje':`${pct} %`,'Cliente'],
    ...ev.criterios.map(k=>[k.nombre,`${k.puntos} de ${k.max} puntos · ${k.detalle}`,'Política '+ev.politica]),
    ['Puntos totales',`${ev.puntos} de 100 → ${ev.descuentoComercial} % (tope institucional ${ev.limiteInstitucional} %)`,'Cálculo'],
    ...ev.productos.map(x=>[`Tope por margen ${producto(s,x.producto).corto}`,`${x.topeMargen} % (margen mínimo ${x.margenMinimo} %)`,'Costo y precio PC2']),
    ['Máximo calculado',`${max} %`,'Cálculo'],['Puedes ofrecer',`de ${rango.min} % a ${rango.max} %, de ${PASO_DESCUENTO} en ${PASO_DESCUENTO}`,'Política']];
  pedirAprobacion(s,{caso:c.id,agente:'A1',tipo:'DESCUENTO_OFERTA',rol,ref:`r${ronda}`,
    titulo:`Descuento en ${q.id}: el cliente ${pct===null?'pide un descuento':`pide ${pct} %`}`,
    detalle:`Responde con el porcentaje que ofreces (de ${rango.min} % a ${rango.max} %) y la justificación que leerá el cliente. El máximo calculado y la fórmula son solo internos.`,
    regla:`Hasta ${s.politicas.descuentoAgente} % responde el ejecutivo; de más de ${s.politicas.descuentoAgente} % hasta el máximo calculado responde Jefatura (desde ${s.politicas.descuentoAgente+PASO_DESCUENTO} %).`,
    datos,prioridad:'alta',opciones:[{id:'OFRECER',texto:'Ofrecer este porcentaje al cliente'}]});
  registrar(s,{caso:c.id,agente:'A1',nivel:'ejecuta',titulo:`El cliente pide ${pct===null?'un descuento':`${pct} % de descuento`}: pasa a ${ROLES[rol]}`,
    detalle:`El agente calculó el máximo permitido para este cliente y pedido (${max} %) y lo envió a quien corresponde. Al cliente no se le dice.`,regla:'El agente no decide descuentos: calcula el tope y la persona responsable ofrece el porcentaje.',
    datos:[['Máximo calculado',`${max} %`,'Política'],['Responde',ROLES[rol],'Matriz de autoridad']]});
  return c.negDescuento;
}

export function decidirOferta(s,c,a,decision,{motivo,actor,porcentaje}){
  const n=c.negDescuento;
  exigir(n&&n.estado==='PENDIENTE'&&a.ref===`r${n.ronda}`,'Esa solicitud de descuento ya no está pendiente.');
  const p=dinero(numero(porcentaje,'El porcentaje',{min:0,max:100}));
  exigir(Math.abs(p/PASO_DESCUENTO-Math.round(p/PASO_DESCUENTO))<1e-9,`El descuento se ofrece de ${PASO_DESCUENTO} en ${PASO_DESCUENTO} %.`,{regla:'Política comercial de descuentos'});
  const r=rangoOferta(n.maximo,a.rol);
  exigir(p>=r.min-1e-9&&p<=r.max+1e-9,`Tu rango es de ${r.min} % a ${r.max} %.`,{regla:'Política comercial de descuentos'});
  const justificacion=String(motivo||'').trim();
  cotizar(s,c,p,{motivo:'Oferta de descuento',autorizado:{por:ROLES[a.rol],responsable:actor,motivo:justificacion,decision:'OFERTA'}});
  const q=c.cotizacion;q.estado=c.aceptacion?'ACEPTADA':'VIGENTE';
  c.negDescuento={...n,estado:'OFERTADO',oferta:{porcentaje:p,justificacion,por:ROLES[a.rol],actor,fecha:s.hoy},
    historial:[...n.historial,{ronda:n.ronda,de:ROLES[a.rol],porcentaje:p,justificacion,fecha:s.hoy}]};
  c.confirmado=c.confirmado||{};c.confirmado.precio=false;
  registrar(s,{caso:c.id,agente:'A1',nivel:'autoriza',actor,titulo:`${ROLES[a.rol]} ofrece ${p} % de descuento`,detalle:`Justificación que ve el cliente: ${justificacion}`,
    regla:'La oferta queda con porcentaje, justificación, responsable y fecha. El cliente la acepta o contraoferta.',datos:[['Cotización',`${q.id} v${q.version}`,'A1'],['Total',soles(q.total),'Cotización']]});
}


// Una entrega que pesa más que el camión más grande se reparte en varias salidas el mismo día (la última lleva el resto).
function partirPorPeso(s,o){
  const tope=(prod)=>Math.max(0,...s.vehiculos.filter(v=>v.activo!==false&&v.propiedad==='PROPIO'&&(v.productosCompatibles||[]).includes(prod)).map(v=>v.cargaUtil||0));
  const entregas=[];
  for(const e of o.entregas){
    let resto=e.lineas.map(l=>({...l,piezas:l.piezas.map(pz=>({...pz}))}));
    for(let guardia=0;guardia<6;guardia++){
      const actual=[],siguiente=[];
      for(const l of resto){
        const kg=producto(s,l.producto).kg,maxCajas=Math.floor(tope(l.producto)/kg)||l.cajas;
        if(l.cajas<=maxCajas){actual.push(l);continue;}
        let falta=maxCajas;const a=[],b=[];
        for(const pz of l.piezas){
          const toma=Math.min(falta,pz.cajas);
          if(toma>0)a.push({...pz,cajas:toma});
          if(pz.cajas-toma>0)b.push({...pz,cajas:pz.cajas-toma});
          falta-=toma;
        }
        actual.push({...l,cajas:maxCajas,piezas:a});siguiente.push({...l,cajas:l.cajas-maxCajas,piezas:b});
      }
      entregas.push({...e,lineas:actual});
      if(!siguiente.length)break;
      resto=siguiente;
    }
  }
  return entregas.length===o.entregas.length?o:{...o,entregas};
}

// A1 pide a A2 la disponibilidad. A2 calcula con stock (A4), calidad (QM), mantenimiento (PM) y materiales, verifica cada
// pieza y solo entonces ofrece la alternativa: la validación es una regla del agente, no una persona.
// Una alternativa se reconoce por sus fechas y cantidades: si tras recalcular sigue igual, lo que el cliente ya eligió se conserva.
const firmaOp=o=>o?JSON.stringify(o.entregas.map(e=>[e.fecha,e.lineas.map(l=>[l.producto,l.cajas])])):null;
export function consultarDisponibilidad(s,c){
  const previas=c.opciones,elegidaPrev=c.alternativaElegida,aceptPrev=c.aceptacion;
  const r=alternativas(s,c.lineas,c.fechaSolicitada,c.id,{propuestas:true,cuarentena:!!s.politicas.cuarentenaFutura});
  explicarCobertura(s,c.id,r.cobertura);
  c.cobertura=r.cobertura.map(x=>({producto:x.producto,pedido:x.pedido,disponible:x.atp.disponible,fisico:x.atp.fisico,reservado:x.atp.reservado,retenido:x.atp.retenido,sinVida:x.atp.sinVida,faltante:x.faltante,sinCobertura:x.sinCobertura,futuro:x.futuro}));
  registrar(s,{caso:c.id,agente:'A1',para:'A2',nivel:'consulta',titulo:'Pide disponibilidad para la fecha del cliente',detalle:`${textoLineas(s,c.lineas)} para el ${fd(s,c.fechaSolicitada)}.`,regla:'COM-03 Sin fecha y cantidad no se consulta disponibilidad.'});
  const todas=r.opciones.map(partirPorPeso.bind(null,s)).map(o=>({...o,verificaciones:verificaciones(s,o,c.id)}));
  const rechazadas=todas.filter(o=>o.verificaciones.some(v=>!v.ok));
  c.opciones=todas.filter(o=>o.verificaciones.every(v=>v.ok)).map(o=>({...o,aprobada:true}));
  c.alternativaElegida=null;c.aceptacion=null;
  const firmaPrev=aceptPrev?firmaOp(previas?.find(x=>x.id===elegidaPrev)):null;
  const conservada=firmaPrev?c.opciones.find(o=>firmaOp(o)===firmaPrev)||null:null;
  anularAprobaciones(s,c.id,['PROMESA'],'Disponibilidad recalculada');
  liberarReservas(s,c.id,'Disponibilidad recalculada');
  const sinCob=[...(r.sinCobertura||[])];
  if(rechazadas.length)registrar(s,{caso:c.id,agente:'A2',para:'A1',nivel:'alerta',titulo:`No se ofrece ${rechazadas.map(o=>o.id).join(', ')}: falló una verificación`,
    detalle:rechazadas.flatMap(o=>o.verificaciones.filter(v=>!v.ok).map(v=>`${v.nombre}: ${v.detalle}`)).join(' | '),regla:'PLA-04 Una promesa se ofrece solo si todo lo que la sostiene se verificó.'});
  if(sinCob.length){
    c.atencion={causa:`No hay stock ni producción programada para ${sinCob.map(x=>`${x.cajas} cajas de ${producto(s,x.producto).corto}`).join(', ')}.`,responsable:ROLES.planeamiento,plazo:sumarDias(s.hoy,1)};
    registrar(s,{caso:c.id,agente:'A2',para:'A1',nivel:'alerta',titulo:'Atención personal: parte del pedido no tiene cobertura',detalle:c.atencion.causa,regla:'Sin evidencia de cobertura no se promete.',datos:[['Responsable',c.atencion.responsable],['Fecha límite',fd(s,c.atencion.plazo)]]});
  }else c.atencion=null;
  const principal=conservada||c.opciones[0];
  if(!principal)return c.opciones;
  if(conservada){c.alternativaElegida=conservada.id;c.aceptacion={...aceptPrev,opcion:conservada.id};}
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
    cotizar(s,c,c.cotizacion.descuento,{motivo:'Pedido reducido a lo disponible',contraoferta:true});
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
// ---------- Confirmación final: evidencia registrada y validada por el servidor ----------
// La firma resume TODO lo que el cliente aceptó (cotización, cantidades, entrega elegida, horario, lugar, pago, descuento). Si algo cambia, cambia la firma
// y el resumen y la confirmación anteriores dejan de valer: no se registra un pedido con una versión vieja.
export function firmaNegociacion(s,c){
  const q=c.cotizacion||{};
  const o=c.opciones?.find(x=>x.id===c.alternativaElegida);
  return JSON.stringify([c.cliente,q.id,q.version,q.total,q.descuento,c.lineas.map(l=>[l.producto,l.cajas]),c.fechaSolicitada,
    o?o.entregas.map(e=>[e.fecha,e.lineas.map(l=>[l.producto,l.cajas])]):null,c.pago,c.destino?.direccion||null,c.ventana||null,c.ventanasEntrega||null]);
}
// El chat presenta el resumen final y guarda qué mensaje lo presentó; el cliente debe responder DESPUÉS con una aceptación limpia.
export function presentarResumenFinal(s,c,{texto,indiceMensaje}){
  c.resumenFinal={firma:firmaNegociacion(s,c),cotizacion:`${c.cotizacion.id} v${c.cotizacion.version}`,indiceMensaje,fecha:s.hoy,hora:s.min??null,texto,aceptado:false};
  c.confirmacionFinal=null;
}
// La confirmación se acredita con el propio chat guardado en el servidor: un mensaje del cliente posterior al resumen y sin reservas.
export function confirmarFinal(s,c,{por='cliente (chat)'}={}){
  exigir(!c.pedido,'El pedido ya está registrado.');
  const r=c.resumenFinal;
  exigir(r&&r.firma===firmaNegociacion(s,c),'Primero hay que presentar el resumen final con las condiciones vigentes.',{regla:'COM-09 Sin resumen final vigente no hay pedido'});
  const msg=chatDe(s,c.cliente).slice(r.indiceMensaje+1).filter(m=>m.rol==='cliente').at(-1);
  exigir(msg&&aceptaSinReservas(msg.texto),'El cliente todavía no aceptó el resumen final.',{regla:'COM-09 La aceptación final es una respuesta propia, posterior al resumen'});
  c.confirmacionFinal={firma:r.firma,cotizacion:r.cotizacion,por,mensaje:msg.texto,fecha:s.hoy,hora:s.min??null};
  r.aceptado=true;
}
// Clientes simulados y personas internas que actúan en nombre del cliente: dejan constancia explícita de quién confirmó.
export function confirmarFinalDelegado(s,c,por){
  c.resumenFinal={firma:firmaNegociacion(s,c),cotizacion:`${c.cotizacion.id} v${c.cotizacion.version}`,indiceMensaje:null,fecha:s.hoy,hora:s.min??null,texto:'(sin chat)',aceptado:true};
  c.confirmacionFinal={firma:c.resumenFinal.firma,cotizacion:c.resumenFinal.cotizacion,por,mensaje:null,fecha:s.hoy,hora:s.min??null};
}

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
  const cf=c.confirmacionFinal;
  if(!cf||cf.firma!==firmaNegociacion(s,c))return falla('RECHAZO_VALIDABLE',{causa:cf?'Las condiciones cambiaron después de la confirmación final: hay que presentar un nuevo resumen.':'Falta la confirmación final del cliente sobre el resumen del pedido.',responsable:ROLES.cliente});
  if(c.atencion&&!c.opciones?.length)return falla('CASO_ATENCION',{causa:c.atencion.causa,responsable:c.atencion.responsable});
  if(c.negDescuento?.estado==='PENDIENTE')return falla('APROBACION_REQUERIDA',{causa:'La solicitud de descuento del cliente espera la respuesta del área comercial.',responsable:ROLES[c.negDescuento.rol]});
  if(c.negDescuento?.estado==='OFERTADO'&&!c.confirmado?.precio)return falla('RECHAZO_VALIDABLE',{causa:'El cliente aún no confirma el descuento ofrecido.',responsable:ROLES.cliente});
  const descuentoOk=q.descuento<=s.politicas.descuentoAgente||!!q.aprobacion;
  controles.push({nombre:'Descuento y margen autorizados',ok:descuentoOk});
  if(!descuentoOk)return falla('APROBACION_REQUERIDA',{causa:`El descuento de ${q.descuento} % espera a Jefatura Comercial.`,responsable:ROLES.jefatura});
  const opcion=c.opciones?.find(x=>x.id===c.alternativaElegida);
  if(!opcion||!c.aceptacion)return falla('RECHAZO_VALIDABLE',{causa:'El cliente aún no acepta una alternativa de entrega.',responsable:ROLES.cliente});
  if(c.pago==='CREDITO'){
    const x=exposicion(s,c.cliente,c.id),exceso=dinero(Math.min(q.total,q.total-x.disponible));   // lo que se exige nunca supera el valor del propio pedido
    const ok=exceso<=0||c.credito?.excepcion||c.credito?.anticipo>=exceso;
    controles.push({nombre:'Crédito suficiente',ok:!!ok});
    registrar(s,{caso:c.id,agente:'A6',para:'A1',nivel:ok?'consulta':'alerta',titulo:ok?(exceso>0?(c.credito?.excepcion?'Crédito excedido, liberado por excepción':'Crédito excedido, cubierto con anticipo'):'Crédito suficiente'):`El pedido excede el crédito en ${soles(exceso)}`,
      detalle:'Exposición = deuda abierta + pedidos aprobados sin facturar.',regla:'Crédito insuficiente: liberar, pedir abono o garantía, o rechazar (decide Créditos).',
      datos:[['Línea',soles(x.linea),'ERP'],['Deuda abierta',soles(x.deuda),'FI'],['Comprometido sin facturar',soles(x.comprometido),'ERP'],['Disponible',soles(x.disponible),'Cálculo'],['Total del pedido',soles(q.total),'Cotización']]});
    if(!ok){
      // Sin crédito suficiente, Finanzas lo resuelve por regla: el exceso se abona a la deuda antes de pedir, o se pide como anticipo si no hay deuda que abonar.
      const falta=abonoPendiente(s,c);
      if(falta)return falla('ABONO_REQUERIDO',{causa:`Para pedir a crédito falta abonar ${soles(falta)} a tu deuda.`,responsable:ROLES.cliente,abono:falta});
      const sobreDeuda=x.deuda>=exceso;
      c.credito=sobreDeuda?{abonoMinimo:exceso,fecha:s.hoy,automatico:true}:{anticipo:exceso,fecha:s.hoy,automatico:true};
      registrarHistorial(s,{cliente:c.cliente,caso:c.id,tipo:sobreDeuda?'ABONO_SOLICITADO':'ANTICIPO_SOLICITADO',monto:exceso,detalle:sobreDeuda?`El pedido excede su línea: debe abonar ${soles(exceso)} antes de que el pedido continúe.`:`El pedido excede su línea y no tiene deuda a la cual abonar: se pide un anticipo de ${soles(exceso)} antes de preparar.`});
      registrar(s,{caso:c.id,agente:'A6',para:'A1',nivel:'ejecuta',titulo:sobreDeuda?`Finanzas pide un abono de ${soles(exceso)} antes del pedido`:`Finanzas pide un anticipo de ${soles(exceso)} sobre este pedido`,
        detalle:sobreDeuda?'Se abona a la deuda abierta para dejar solo el crédito del pedido pendiente.':'No hay deuda a la cual abonar: el exceso se cobra como anticipo y la preparación espera el cobro.',regla:'FIN-06 El exceso de la línea se abona antes del pedido; el saldo queda como crédito a pagar después de la entrega, dentro del plazo.'});
      if(sobreDeuda)return falla('ABONO_REQUERIDO',{causa:`Para pedir a crédito falta abonar ${soles(exceso)} a tu deuda.`,responsable:ROLES.cliente,abono:exceso});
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
  // Al confirmar se revalida el transporte: la cotización pudo quedar vieja (otro pedido tomó la flota, cambió el clima o la red).
  const sinTransporte=opcion.entregas.map((e,i)=>({e,i,v:verificacionTransporte(s,c,e,i+1)})).filter(x=>!x.v.ok);
  controles.push({nombre:'Transporte revalidado (vehículo, personal y ventana)',ok:!sinTransporte.length});
  if(sinTransporte.length){
    consultarDisponibilidad(s,c);
    return falla('PROMESA_ALTERNATIVA',{causa:`Transporte ya no puede cumplir ${sinTransporte.map(x=>`la entrega ${x.i+1}: ${x.v.detalle}`).join('; ')}.`,responsable:ROLES.planeamiento});
  }
  c.solicitud.controles=controles;
  c.pedido={id:siguienteId(s,'PED'),fecha:s.hoy,total:q.total,estado:'CONFIRMADO'};
  c.entregas=opcion.entregas.map((e,i)=>({n:i+1,fecha:e.fecha,lineas:structuredClone(e.lineas),estado:'PENDIENTE',...(c.ventanasEntrega?.[i+1]?{ventana:c.ventanasEntrega[i+1]}:{})}));
  c.promesas=[{version:1,tipo:'ORIGINAL',partes:c.entregas.map(e=>({fecha:e.fecha,cajas:suma(e.lineas,l=>l.cajas)})),motivo:'Aceptada por el cliente al confirmar'}];
  hacerFirmes(s,c.id);
  anularAprobaciones(s,c.id,['PROMESA'],'Pedido confirmado');
  registrar(s,{caso:c.id,agente:'A2',para:'A4',nivel:'ejecuta',titulo:'Reserva firme y promesa original congelada',detalle:c.entregas.map(e=>`Entrega ${e.n}: ${textoLineas(s,e.lineas)} el ${fd(s,e.fecha)}`).join(' · '),
    regla:'La promesa original no se edita; un cambio crea una versión nueva y se miden ambas.'});
  if(c.pago==='ANTICIPO')emitirAnticipo(s,c,40);
  else if(c.pago==='CREDITO'&&c.credito?.anticipo)emitirAnticipo(s,c,null,c.credito.anticipo);
  return responder(s,c,'ACEPTADA',{causa:`Pedido ${c.pedido.id} creado con ${c.entregas.length} ${c.entregas.length>1?'entregas':'entrega'}.`});
}

function responder(s,c,codigo,{causa,responsable=null,silencioso=false,abono=null}){
  const plazo=codigo==='ACEPTADA'?null:sumarDias(s.hoy,1);
  const r={codigo,texto:RESPUESTAS[codigo],causa,responsable,plazo,fecha:s.hoy,intento:c.solicitud?.intentos||1,objeto:c.solicitud?.id,...(abono?{abono}:{})};
  c.solicitud?.respuestas.push(r);
  if(!silencioso)registrar(s,{caso:c.id,agente:'A1',para:codigo==='ACEPTADA'?'A2':null,nivel:codigo==='ACEPTADA'?'ejecuta':'alerta',titulo:`ERP respondió a ${r.objeto||'la solicitud'}: ${r.texto}`,detalle:causa,
    regla:'SOLICITAR_CREACION_PEDIDO responde: aceptada, rechazo validable, aprobación requerida, promesa alternativa o caso de atención.',
    datos:[['Intento',r.intento],...(responsable?[['Responsable',responsable],['Fecha límite',fd(s,plazo)]]:[])]});
  return r;
}
