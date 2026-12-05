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
export const FERIADOS={'2026-12-08':'Inmaculada Concepción','2026-12-09':'Batalla de Ayacucho','2026-12-25':'Navidad','2027-01-01':'Año Nuevo'};
export const esDomingo=iso=>new Date(iso+'T12:00:00Z').getUTCDay()===0;
export const esHabil=iso=>!esDomingo(iso)&&!FERIADOS[iso];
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

export const AGENTES=[
  {id:'A0',nombre:'Orquestador',proposito:'Llevar cada caso de principio a fin, sin pasos perdidos ni respuestas contradictorias.',responsable:'Coordinador de pedidos',sistema:'Casos y bitácora',
    puede:['Abrir casos y tareas','Pedir datos a cada agente','Controlar plazos y reintentos'],propone:['Prioridad entre casos que compiten'],nunca:['Aprobar o cambiar un compromiso']},
  {id:'A1',nombre:'Comercial',proposito:'Ser la única voz frente al cliente: oportunidad, cotización, pedido y posventa.',responsable:'Ejecutivo comercial',sistema:'CRM',
    puede:['Responder y cotizar','Aplicar descuento hasta 5 %','Registrar la solicitud de pedido'],propone:['Descuento mayor (Jefatura)','Alta de cliente'],nunca:['Aprobar crédito','Prometer sin Planeamiento','Cambiar datos maestros']},
  {id:'A2',nombre:'Planeamiento',proposito:'Decir cuánto y cuándo se puede prometer, con sustento.',responsable:'Planeamiento',sistema:'ERP · PP',
    puede:['Calcular disponible y capacidad','Reservar temporalmente (48 h)','Calcular necesidades de material'],propone:['Promesa de fecha','Replanificación'],nunca:['Prometer stock retenido','Postergar mantenimiento']},
  {id:'A3',nombre:'Producción',proposito:'Convertir el plan en lotes registrados y liberables.',responsable:'Jefe de Producción',sistema:'ERP · PP-PI',
    puede:['Verificar materiales y capacidad','Registrar consumo y avance'],propone:['Secuencia y horas extra'],nunca:['Liberar lotes','Saltar un mantenimiento']},
  {id:'A4',nombre:'Mantenimiento y activos',proposito:'Mantener los equipos críticos y decir cuánta capacidad quita cada parada.',responsable:'Jefe de Mantenimiento',sistema:'ERP · PM',
    puede:['Crear avisos','Calcular disponibilidad, MTBF y MTTR'],propone:['Orden de trabajo y ventana'],nunca:['Reiniciar equipos','Cambiar el plan']},
  {id:'A5',nombre:'Calidad',proposito:'Decidir con evidencia qué lote se puede usar o vender, y poder rastrearlo.',responsable:'Jefe de Calidad',sistema:'ERP · QM',
    puede:['Retener preventivamente','Rastrear la genealogía del lote'],propone:['Liberar o rechazar'],nunca:['Liberar por sí mismo']},
  {id:'A6',nombre:'Abastecimiento y compras',proposito:'Asegurar leche, envases e insumos a tiempo, con control hasta la recepción.',responsable:'Jefe de Compras',sistema:'ERP · MM',
    puede:['Calcular reposición','Seguir la entrega del proveedor'],propone:['Orden de compra'],nunca:['Crear proveedores','Pagar']},
  {id:'A7',nombre:'Almacén e inventarios',proposito:'Saber qué hay, dónde y en qué estado, y preparar sin errores.',responsable:'Jefe de Almacén',sistema:'WMS',
    puede:['Asignar lotes (vence primero, sale primero)','Crear tareas de preparación y conteo'],propone:['Ajustes de inventario'],nunca:['Despachar lote no liberado']},
  {id:'A8',nombre:'Transporte y distribución',proposito:'Llevar la carga completa, a tiempo y con prueba de entrega.',responsable:'Jefe de Logística',sistema:'TMS',
    puede:['Validar peso y volumen','Calcular horas de llegada y alertar'],propone:['Rutas y reprogramación'],nunca:['Despachar sin guía','Cambiar fechas sin autorización']},
  {id:'A9',nombre:'Finanzas operativas',proposito:'Unir cada operación con su documento, su saldo y su dinero.',responsable:'Finanzas y Tesorería',sistema:'ERP · FI y banco',
    puede:['Calcular exposición de crédito','Cotejar y conciliar'],propone:['Facturas, cobros y pagos'],nunca:['Aprobar pagos','Aplicar abonos sin identificar','Cambiar cuentas bancarias']},
  {id:'A10',nombre:'Gerencial',proposito:'Mostrar dónde se pierde servicio o dinero y qué falta decidir.',responsable:'Gerencia',sistema:'Indicadores consolidados',
    puede:['Consultar y calcular indicadores'],propone:['Prioridades'],nunca:['Operar o corregir datos de origen']}
];
export const agente=id=>AGENTES.find(a=>a.id===id);

export function siguienteId(s,prefijo,ancho=3){
  s.seq[prefijo]=(s.seq[prefijo]||0)+1;
  return `${prefijo}-${String(s.seq[prefijo]).padStart(ancho,'0')}`;
}

// Bitácora: cada decisión queda con su regla, los datos usados y su fuente. Solo se agregan registros.
export function registrar(s,{caso=null,agente:ag,nivel='ejecuta',titulo,detalle='',regla='',datos=[],actor=null,autoriza=null}){
  const e={id:siguienteId(s,'EV',4),n:s.eventos.length+1,fecha:s.hoy,caso,agente:ag,nivel,titulo,detalle,regla,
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
  registrar(s,{caso,agente:ag,nivel:'propone',titulo:`Pide decisión: ${titulo}`,detalle,regla,datos,autoriza:ROLES[rol]});
  return a;
}
export const aprobacionPendiente=(s,caso,tipo,ref=null)=>s.aprobaciones.find(a=>a.estado==='PENDIENTE'&&a.caso===caso&&a.tipo===tipo&&(ref===null||a.ref===ref));
export function anularAprobaciones(s,caso,tipos,motivo){
  for(const a of s.aprobaciones)if(a.estado==='PENDIENTE'&&a.caso===caso&&tipos.includes(a.tipo)){a.estado='ANULADA';a.decision={motivo,fecha:s.hoy};}
}

export const producto=(s,id)=>{const p=s.productos.find(x=>x.id===id);exigir(p,`Producto no encontrado (${id}).`,{status:404});return p;};
export const cliente=(s,id)=>{const c=s.clientes.find(x=>x.id===id);exigir(c,`Cliente no encontrado (${id}).`,{status:404});return c;};
export const caso=(s,id)=>{const c=s.casos.find(x=>x.id===id);exigir(c,`Caso no encontrado (${id}).`,{status:404});return c;};
export const casoVigente=s=>[...s.casos].reverse().find(c=>!['CERRADO','ANULADO'].includes(c.estado))||s.casos.at(-1)||null;
export const textoLineas=(s,lineas)=>lineas.map(l=>`${l.cajas} cajas de ${producto(s,l.producto).corto}`).join(', ');
