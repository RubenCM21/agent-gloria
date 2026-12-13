// Base común del Centro de Operaciones SIE: fechas, dinero, roles, agentes, bitácora y aprobaciones.
// Todo es determinista. La IA nunca calcula ni autoriza: solo interpreta mensajes y redacta explicaciones.
import {sumarDias} from '../rules.js';
export {sumarDias};

export const IGV=0.18;
export const dinero=n=>Math.round((Number(n)+Number.EPSILON)*100)/100;
export const soles=n=>'S/ '+Number(n||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
export const suma=(lista,f=x=>x)=>(lista||[]).reduce((t,x)=>t+Number(f(x)||0),0);
export const diasEntre=(a,b)=>Math.round((Date.parse(b+'T12:00:00Z')-Date.parse(a+'T12:00:00Z'))/86400000);
const DIAS=['dom','lun','mar','mié','jue','vie','sáb'];
const MESES=['ene','feb','mar','abr','may','jun','jul','ago','set','oct','nov','dic'];
export const fechaCorta=iso=>{if(!iso)return '—';const d=new Date(String(iso).slice(0,10)+'T12:00:00Z');return `${DIAS[d.getUTCDay()]} ${d.getUTCDate()} ${MESES[d.getUTCMonth()]}`;};
export const diaRelativo=(s,iso)=>{const n=diasEntre(s.d0,iso);return n>=0?`D+${n}`:`D${n}`;};
export const fd=(s,iso)=>`${fechaCorta(iso)} (${diaRelativo(s,iso)})`;
export const esFecha=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v+'T12:00:00Z'))&&new Date(v+'T12:00:00Z').toISOString().slice(0,10)===v;

// Calendario: no se entrega domingos ni feriados nacionales.
// Feriados nacionales del Perú 2026–2027 (incluye Jueves y Viernes Santo de cada año).
const FER_ANUAL=[['01-01','Año Nuevo'],['05-01','Día del Trabajo'],['06-07','Batalla de Arica y Día de la Bandera'],['06-29','San Pedro y San Pablo'],['07-23','Día de la Fuerza Aérea'],
  ['07-28','Fiestas Patrias'],['07-29','Fiestas Patrias'],['08-06','Batalla de Junín'],['08-30','Santa Rosa de Lima'],['10-08','Combate de Angamos'],['11-01','Todos los Santos'],
  ['12-08','Inmaculada Concepción'],['12-09','Batalla de Ayacucho'],['12-25','Navidad']];
export const FERIADOS=Object.fromEntries([
  ...[2026,2027,2028].flatMap(y=>FER_ANUAL.map(([md,n])=>[`${y}-${md}`,n])),
  ['2026-04-02','Jueves Santo'],['2026-04-03','Viernes Santo'],['2027-03-25','Jueves Santo'],['2027-03-26','Viernes Santo'],['2028-04-13','Jueves Santo'],['2028-04-14','Viernes Santo']]);
export const esDomingo=iso=>new Date(iso+'T12:00:00Z').getUTCDay()===0;
export const esHabil=iso=>!esDomingo(iso)&&!FERIADOS[iso];
// Horario de entregas: lunes a viernes de 08:00 a 18:00 y sábados de 08:00 a 12:00; domingos y feriados no se entrega.
export const horarioEntrega=iso=>!esHabil(iso)?null:new Date(iso+'T12:00:00Z').getUTCDay()===6?{desde:'08:00',hasta:'12:00'}:{desde:'08:00',hasta:'18:00'};
// Ventana de recepción permitida un día dado: la del cliente recortada al horario de entregas (lunes a viernes 08:00–18:00, sábados 08:00–12:00).
// Si el recorte deja menos de una hora, se usa el horario completo de ese día. Domingos y feriados: null.
const mins=t=>{const [h,m]=String(t).split(':').map(Number);return h*60+m;};
export function ventanaLegal(iso,v){
  const h=horarioEntrega(iso);if(!h)return null;if(!v)return {...h};
  const d=v.desde>h.desde?v.desde:h.desde,a=v.hasta<h.hasta?v.hasta:h.hasta;
  return mins(a)-mins(d)>=60?{desde:d,hasta:a}:{...h};
}
export function siguienteHabil(iso){let f=iso;while(!esHabil(f))f=sumarDias(f,1);return f;}

export class ReglaError extends Error{
  constructor(mensaje,{status=400,regla=null}={}){super(mensaje);this.name='ReglaError';this.status=status;this.regla=regla;}
}
export const exigir=(condicion,mensaje,extra)=>{if(!condicion)throw new ReglaError(mensaje,extra);};
export function entero(v,nombre,{min=1,max=100000}={}){
  const n=Number(v);exigir(Number.isInteger(n)&&n>=min&&n<=max,`${nombre} debe ser un número entero entre ${min} y ${max}.`);return n;
}
export function numero(v,nombre,{min=0,max=1e9}={}){
  const n=Number(v);exigir(v!==''&&v!==null&&v!==undefined&&Number.isFinite(n)&&n>=min&&n<=max,`${nombre} debe ser un número entre ${min} y ${max}.`);return n;
}
export const texto=(v,nombre,max=200)=>{exigir(typeof v==='string'&&v.trim().length>0&&v.trim().length<=max,`${nombre} es obligatorio (máximo ${max} caracteres).`);return v.trim();};

export const ROLES={
  cliente:'Cliente',ejecutivo:'Ejecutivo comercial',jefatura:'Jefatura Comercial',creditos:'Créditos',tesoreria:'Tesorería',
  facturacion:'Facturación',cxp:'Cuentas por pagar',planeamiento:'Planeamiento',produccion:'Jefe de Producción',
  mantenimiento:'Jefe de Mantenimiento',calidad:'Jefe de Calidad',compras:'Jefe de Compras',almacen:'Jefe de Almacén',
  logistica:'Jefe de Logística',despacho:'Despacho',gerencia:'Gerencia',sistema:'TI / Coordinador'
};

// Seis agentes de negocio (A1 a A6), dos módulos especializados con autoridad propia (PM y QM) y el orquestador A0. Un agente trabaja solo con reglas; si alguien debe decidir, es una persona (un control).
// «entradas» es la información con la que trabaja; «reglas» son las normas que aplica sin pedir permiso.
export const AGENTES=[
  {id:'A0',nombre:'Orquestador',motor:true,proposito:'No es un agente de negocio: es el motor que lleva cada pedido de principio a fin. Decide qué agente sigue, espera lo que falta, vigila plazos y reintenta.',
    responsable:'Coordinador de pedidos',sistema:'Casos, tareas y bitácora',
    puede:['Abrir el caso y darle un identificador único','Pasar el trabajo al agente que sigue','Esperar lo que falta y avisar quién lo debe','Reintentar si un sistema cae, sin duplicar'],
    propone:['Escalar a una persona lo que vence su plazo'],nunca:['Aprobar nada','Cambiar una promesa','Calcular precios, stock o fechas (eso lo hacen los agentes)'],
    entradas:[['Casos abiertos y su etapa','Orquestador'],['Mensajes entre agentes','Bitácora'],['Controles pendientes y plazos','Orquestador'],['Estado de ERP, WMS, TMS y banco','Sistemas']],
    reglas:['ORQ-01 Cada solicitud abre un caso con identificador estable hasta el cobro.','ORQ-02 Un agente solo recibe trabajo cuando se cumplió lo que necesita (dependencias).','ORQ-03 Si un sistema no responde, la operación queda pendiente y se reintenta con el mismo identificador.','ORQ-04 Todo control pendiente tiene responsable y plazo; si vence, se escala.','ORQ-05 Un caso se cierra cuando está entregado, facturado, cobrado y conciliado.']},
  {id:'A1',nombre:'Comercial',proposito:'Ser la única voz frente al cliente: cotiza, ofrece las fechas que sí se pueden cumplir, registra el pedido y atiende la posventa.',responsable:'Ejecutivo comercial',sistema:'CRM',
    puede:['Responder y cotizar con el precio de lista','Aplicar descuento hasta 5 %','Ofrecer solo alternativas validadas por Planeamiento','Registrar la solicitud de pedido y avisar cada avance'],
    propone:['Descuento de más de 5 % hasta 10 % (Jefatura Comercial)','Reclamos, devoluciones y anulaciones (una persona responde)'],nunca:['Prometer una fecha que Planeamiento no validó','Mostrar costos, márgenes o stock al cliente','Aprobar crédito'],
    entradas:[['Mensajes del cliente (chat)','CRM'],['Precios de lista, costos y margen mínimo','PC2'],['Cliente, línea de crédito y plazo','CRM'],['Alternativas validadas','A2 Planeamiento']],
    reglas:['COM-01 Hasta 5 % de descuento lo aplica el agente; de más de 5 % a 10 % decide Jefatura; más de 10 % nadie.','COM-02 Nunca se vende bajo el margen mínimo de cada producto.','COM-03 Sin fecha y cantidad no se consulta disponibilidad.','COM-04 Precio y forma de pago quedan fijos al confirmar el pedido.','COM-05 La cotización vence a los 7 días y no genera pedido.','COM-06 El cliente solo ve sus datos: sin costos, márgenes, stock ni otros clientes.']},
  {id:'A2',nombre:'Planeamiento y producción',proposito:'Decir cuánto y cuándo se puede prometer y producir sin intervención una vez liberada la orden, con las máquinas y los materiales que hay.',responsable:'Planeamiento',sistema:'ERP · PP y MM',
    puede:['Calcular disponible (ATP) y capacidad (CTP) con máquinas y materiales','Validar y reservar las alternativas por sí mismo','Pedir a Abastecimiento los materiales que faltan para producir','Producir y registrar la orden el día programado'],
    propone:[],nunca:['Prometer stock en inspección o retenido','Postergar un mantenimiento para producir','Liberar lotes'],
    entradas:[['Stock por lote y estado','WMS'],['Reservas y pedidos','ERP'],['Órdenes de producción y horas por línea','PP'],['Paradas y ventanas de máquinas','PM Mantenimiento'],['Materiales y recetas (BOM)','MM'],['Compras abiertas y fechas de llegada','A3 Abastecimiento']],
    reglas:['PLA-01 Disponible = físico − reservado − en inspección − sin vida útil.','PLA-02 La capacidad descuenta las horas de parada y lo que limitan los materiales.','PLA-03 Las órdenes dentro de 2 días son firmes y se producen solas al llegar su fecha.','PLA-04 Una promesa se ofrece solo si stock, capacidad, mantenimiento y materiales la cubren.','PLA-05 La necesidad de materiales de cada orden se pasa a Abastecimiento con su fecha.','PLA-06 Lo producido entra en inspección; no es disponible hasta que Calidad lo libera.']},
  {id:'A3',nombre:'Abastecimiento',proposito:'Asegurar que haya leche, envases y materiales cuando producción los necesita: calcula la necesidad neta, elige proveedor y compra dentro del límite delegado.',responsable:'Jefe de Compras',sistema:'ERP · MM y SRM',
    puede:['Calcular la necesidad neta de cada material (MRP)','Elegir el proveedor homologado y emitir la orden de compra dentro del límite','Dar seguimiento a la llegada y registrar la recepción aceptada','Buscar alternativa cuando un proveedor falla o entrega parcial'],
    propone:['Compra por encima del límite delegado (Gerencia)'],nunca:['Comprar dos veces la misma necesidad','Pagar sin recepción aceptada','Sustituir un insumo sin homologación'],
    entradas:[['Necesidades de materiales de cada orden','A2 Planeamiento y producción'],['Existencias aptas y recepciones firmes','WMS'],['Proveedores homologados, precio y plazo','SRM'],['Límite delegado de compra','Política'],['Cobertura y punto de reorden','MM']],
    reglas:['ABA-01 Reposición automática si el material proyectado queda bajo su punto de reorden y la compra no pasa del límite.','ABA-02 Solo se compra la necesidad neta: se descuentan existencias aptas y compras ya emitidas.','ABA-03 Una compra sobre el límite delegado la autoriza Gerencia.','ABA-04 Al almacén entra solo lo aceptado; la diferencia queda registrada.']},
  {id:'PM',modulo:true,nombre:'Mantenimiento (PM)',proposito:'Tener cada máquina disponible: plan preventivo por máquina, aviso de falla y cuánta capacidad quita cada parada.',responsable:'Jefe de Mantenimiento',sistema:'ERP · PM y sensores',
    puede:['Programar el preventivo de cada máquina según su plan','Abrir la orden correctiva cuando se avisa una falla','Descontar la parada de la capacidad y avisar a Planeamiento','Calcular disponibilidad, MTBF y MTTR'],
    propone:[],nunca:['Postergar un preventivo vencido','Dar por reparada una máquina sin el cierre del técnico'],
    entradas:[['Máquinas, línea y criticidad','PM'],['Plan preventivo y horas de cada una','PM'],['Condición frente a su límite (sensores sintéticos)','IoT'],['Historial de fallas y reparaciones','PM'],['Aviso de falla del operador','Planta']],
    reglas:['MAN-01 Cada máquina tiene su intervalo de preventivo; se programa solo cuando se acerca.','MAN-02 Una falla avisada abre una orden correctiva de inmediato.','MAN-03 La parada se descuenta de la capacidad antes de prometer.','MAN-04 La máquina vuelve a servicio cuando el técnico cierra la orden; su primer lote va a inspección reforzada.','MAN-05 Una condición al 90 % de su límite adelanta el preventivo.']},
  {id:'QM',modulo:true,nombre:'Calidad (QMS)',proposito:'Decidir con evidencia qué lote puede venderse: cada lote pasa por inspección y solo el Jefe de Calidad lo libera.',responsable:'Jefe de Calidad',sistema:'ERP · QM',
    puede:['Poner todo lote nuevo en inspección','Reunir los resultados de laboratorio','Retener por precaución','Rastrear el lote hacia atrás y hacia adelante'],
    propone:['Liberar, retener o rechazar el lote (decide el Jefe de Calidad)'],nunca:['Liberar un lote sin resultados','Vender un lote en inspección, retenido o rechazado'],
    entradas:[['Lotes en inspección','WMS'],['Resultados de laboratorio (sintéticos)','QM'],['Fecha de producción y vida útil','PP'],['Equipo y paradas del día','PM Mantenimiento']],
    reglas:['CAL-01 Todo lote producido entra en inspección y espera su plazo de análisis.','CAL-02 Sin resultados no se libera.','CAL-03 El primer lote tras un mantenimiento tiene inspección reforzada.','CAL-04 Liberar, retener o rechazar lo decide el Jefe de Calidad con motivo.','CAL-05 Un lote rechazado o retenido libera sus reservas y obliga a reprogramar.']},
  {id:'A4',nombre:'Almacenes (WMS)',proposito:'Saber qué hay, dónde y en qué estado; recibir lo que llega, mover el stock cuando Calidad decide y dejar la entrega lista para salir.',responsable:'Jefe de Almacén',sistema:'WMS',
    puede:['Registrar la llegada y ubicar cada lote','Pasar el stock a disponible cuando Calidad libera','Asignar lotes: vence primero, sale primero','Generar picking y packing de la entrega'],
    propone:['Ajuste de inventario fuera de tolerancia (Jefe de Almacén)'],nunca:['Preparar un lote no liberado','Ajustar el inventario sin conteo'],
    entradas:[['Inventario por lote, ubicación y estado','WMS'],['Reservas por entrega','ERP'],['Órdenes de compra por recibir','MM'],['Conteos cíclicos','WMS'],['Anticipos pendientes de cobro','A6 Finanzas']],
    reglas:['ALM-01 Toda producción y toda compra se registran al llegar, con su lote y ubicación.','ALM-02 Solo se prepara stock liberado, reservado, vigente y con el pago requerido.','ALM-03 Vence primero, sale primero.','ALM-04 Una diferencia de hasta 2 cajas se ajusta sola y queda registrada; mayor, la decide el Jefe de Almacén.','ALM-05 Lo devuelto por el cliente queda en cuarentena.']},
  {id:'A5',nombre:'Transporte (TMS)',proposito:'Llevar la carga completa y a tiempo: elige vehículo y ruta, emite la guía, sigue al camión en vivo y deja la entrega firmada.',responsable:'Jefe de Logística',sistema:'TMS · GPS e IoT',
    puede:['Elegir vehículo por peso, volumen y frío','Elegir la ruta del cliente y cambiarla si se atrasa','Emitir la guía de remisión y despachar el día comprometido','Seguir posición, hora de llegada y temperatura'],
    propone:['Pactar otra ventana con el cliente cuando no llega a tiempo'],nunca:['Despachar sin guía','Exceder peso o volumen del vehículo','Cambiar la fecha prometida'],
    entradas:[['Entregas preparadas y su carga','WMS'],['Flota: capacidad, frío, conductor','TMS'],['Rutas por cliente y alternativas','TMS'],['Ventana de entrega del cliente','CRM'],['GPS y temperatura (sintéticos)','IoT']],
    reglas:['TMS-01 No se excede peso ni volumen; la carga con frío solo va en frigorífico.','TMS-02 La guía se emite antes de entregar la carga al transportista.','TMS-03 Se usa la ruta establecida del cliente; si no llega en su ventana, se toma la alternativa que sí llega.','TMS-04 Sale el día comprometido, no antes.','TMS-05 Leche fresca: temperatura de llegada de 6 °C o menos.','TMS-06 La entrega termina con el acta firmada por quien recibe.']},
  {id:'A6',nombre:'Finanzas',proposito:'Unir cada operación con su documento, su saldo y su dinero: crédito, factura, cobro, pago a proveedores y conciliación.',responsable:'Finanzas y Tesorería',sistema:'ERP · FI y banco',
    puede:['Calcular la exposición de crédito','Facturar al recibirse la entrega, solo lo recibido','Cotejar la factura del proveedor a tres vías y pagar al vencimiento','Conciliar el banco con el ERP'],
    propone:['Exceso de crédito (Créditos)','Depósito sin identificar (Tesorería)','Pago por encima del límite delegado (Gerencia)'],nunca:['Liberar un crédito excedido','Aplicar un abono sin identificar','Pagar sin recepción aceptada'],
    entradas:[['Línea, deuda y pedidos sin facturar','ERP'],['Pruebas de entrega firmadas','A5 Transporte'],['Facturas y cobros','FI'],['Extracto bancario','Banco'],['Órdenes de compra y recepciones','MM']],
    reglas:['FIN-01 Crédito = línea − deuda abierta − pedidos sin facturar; si no alcanza, lo decide Créditos.','FIN-02 La factura se emite por lo recibido y con su prueba de entrega.','FIN-03 Cotejo a tres vías: orden, recepción y factura deben coincidir; si no, se bloquea.','FIN-04 Una factura que coincide se paga sola al vencimiento si no pasa del límite delegado.','FIN-05 La conciliación cruza referencia, sentido, cuenta y moneda.','FIN-06 Un abono sin identificar no se aplica hasta que Tesorería lo identifique.']}
];

// Seis controles: lo único que una persona autoriza. Todo lo demás es regla o dato que se registra.
// Un control puede cubrir más de un tipo de decisión cuando la persona y el criterio son los mismos.
export const CONTROLES=[
  {id:'C1',tipos:['DESCUENTO','DESCUENTO_OFERTA'],nombre:'Descuento que pide el cliente (hasta 5 %: ejecutivo; de más de 5 % hasta 10 %: Jefatura)',roles:['ejecutivo','jefatura'],agente:'A1',por:'Compromete margen: el agente calcula el tope y una persona ofrece el porcentaje.'},
  {id:'C2',tipos:['CREDITO'],nombre:'Pedido que excede la línea de crédito',roles:['creditos'],agente:'A6',por:'Compromete dinero del cliente que aún no se cobró.'},
  {id:'C4',tipos:['PAGO','ABONO'],nombre:'Pago o abono fuera de regla',roles:['cxp','tesoreria'],agente:'A6',por:'Factura del proveedor que no coincide con la orden y la recepción, o depósito sin identificar.'},
  {id:'C5',tipos:['AJUSTE'],nombre:'Ajuste de inventario fuera de tolerancia',roles:['almacen'],agente:'A4',por:'Cambia el stock contable y el costo.'},
  {id:'C6',tipos:['EXCESO'],nombre:'Compra o pago sobre el límite delegado',roles:['gerencia'],agente:'A3',por:'Supera la facultad que se le dio al agente.'}
];
// Atención personal: no son autorizaciones; son casos con el cliente que el agente no resuelve por sí solo.
export const ATENCIONES=['ATENCION','ANULACION','RESOLVER_CAMBIO','SALDO'];
export const controlDe=tipo=>CONTROLES.find(c=>c.tipos.includes(tipo))||null;
export const esControl=tipo=>!!controlDe(tipo);
export const agente=id=>AGENTES.find(a=>a.id===id);

// Ubicación sintética y estable de un lote dentro de su almacén (rack-nivel).
export function ubicacionDe(almacen,id){
  const n=[...String(id)].reduce((t,c)=>t+c.charCodeAt(0),0);
  const zona={'ALM-HUA':'H','ALM-FRIO':'F','ALM-AQP':'A'}[almacen]||'X';
  return `${zona}-${String(1+n%8).padStart(2,'0')}-${1+n%4}`;
}
// Dónde está físicamente un lote según su estado: lo que no está liberado vive en una zona de calidad, no en el rack de venta.
export const ZONAS_CALIDAD={EN_INSPECCION:'Q-INSP',RETENIDO:'Q-RET',RECHAZADO:'Q-RECH'};
export const ubicacionLote=(almacen,id,estado)=>ZONAS_CALIDAD[estado]||ubicacionDe(almacen,id);
// El WMS conserva la historia de cada lote: cada cambio de estado deja fecha y motivo, y mueve el lote a su zona.
export function cambiarEstadoLote(s,l,estado,detalle){
  l.estado=estado;l.ubicacion=ubicacionLote(l.almacen,l.id,estado);
  (l.historial||(l.historial=[])).push({fecha:s.hoy,estado,detalle});
}

export function siguienteId(s,prefijo,ancho=3){
  s.seq[prefijo]=(s.seq[prefijo]||0)+1;
  return `${prefijo}-${String(s.seq[prefijo]).padStart(ancho,'0')}`;
}

// Bitácora: cada decisión queda con su regla, los datos usados y su fuente. Solo se agregan registros.
// «para» es el destino cuando un agente le pasa trabajo o información a otro (o a una persona): así se ve cómo se comunican.
export function registrar(s,{caso=null,agente:ag,para=null,nivel='ejecuta',titulo,detalle='',regla='',datos=[],actor=null,autoriza=null}){
  const e={id:siguienteId(s,'EV',4),n:s.eventos.length+1,fecha:s.hoy,min:Number.isFinite(s.min)?Math.round(s.min):null,ts:Date.now(),caso,agente:ag,para,nivel,titulo,detalle,regla,
    datos:datos.map(d=>Array.isArray(d)?{k:d[0],v:String(d[1]),f:d[2]||''}:d),actor:actor||agente(ag)?.nombre||'Sistema',autoriza};
  s.eventos.push(e);
  return e;
}

export function pedirAprobacion(s,{caso=null,agente:ag,tipo,rol,titulo,detalle,regla='',datos=[],opciones=null,prioridad='media',plazoDias=1,ref=null}){
  const previa=s.aprobaciones.find(a=>a.estado==='PENDIENTE'&&a.tipo===tipo&&a.caso===caso&&a.ref===ref);
  if(previa)return previa;
  const a={id:siguienteId(s,'APR'),caso,agente:ag,tipo,rol,titulo,detalle,regla,datos:datos.map(d=>Array.isArray(d)?{k:d[0],v:String(d[1]),f:d[2]||''}:d),
    opciones:opciones||[{id:'APROBAR',texto:'Aprobar'},{id:'RECHAZAR',texto:'Rechazar'}],prioridad,creada:s.hoy,plazo:sumarDias(s.hoy,plazoDias),estado:'PENDIENTE',ref,decision:null};
  s.aprobaciones.push(a);
  registrar(s,{caso,agente:ag,para:ROLES[rol],nivel:'propone',titulo:`Pide decisión: ${titulo}`,detalle,regla,datos,autoriza:ROLES[rol]});
  return a;
}
export const aprobacionPendiente=(s,caso,tipo,ref=null)=>s.aprobaciones.find(a=>a.estado==='PENDIENTE'&&a.caso===caso&&a.tipo===tipo&&(ref===null||a.ref===ref));
export function anularAprobaciones(s,caso,tipos,motivo){
  for(const a of s.aprobaciones)if(a.estado==='PENDIENTE'&&a.caso===caso&&tipos.includes(a.tipo)){a.estado='ANULADA';a.decision={motivo,fecha:s.hoy};}
}

export const producto=(s,id)=>{const p=s.productos.find(x=>x.id===id);exigir(p,`Producto no encontrado (${id}).`,{status:404});return p;};
export const cliente=(s,id)=>{const c=s.clientes.find(x=>x.id===id);exigir(c,`Cliente no encontrado (${id}).`,{status:404});return c;};
export const caso=(s,id)=>{const c=s.casos.find(x=>x.id===id);exigir(c,`Caso no encontrado (${id}).`,{status:404});return c;};
// Los casos creados por una simulación no son «el pedido en curso» de nadie: se atienden por su identificador.
export const casoVigente=s=>[...s.casos].reverse().find(c=>!c.simulado&&!['CERRADO','ANULADO'].includes(c.estado))||[...s.casos].reverse().find(c=>!c.simulado)||s.casos.at(-1)||null;
export const textoLineas=(s,lineas)=>lineas.map(l=>`${l.cajas} cajas de ${producto(s,l.producto).corto}`).join(', ');

// Un activo se identifica por su código; si una máquina se reemplazó, su posición en la ruta (slot) apunta al activo vigente.
export const activoDe=(s,id)=>s.activos.find(a=>a.id===id)||s.activos.find(a=>a.slot===id);

// Fecha de hoy en Lima (America/Lima): las sesiones nuevas arrancan en el día real para que los días de la semana coincidan con el calendario.
export const hoyLima=()=>new Date().toLocaleDateString('en-CA',{timeZone:'America/Lima'});
