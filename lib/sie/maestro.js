import {RED_VIAL} from './red-vial.js';
// Datos maestros y escenarios. Precios, costos, márgenes, cliente y política comercial vienen de la PC2 del Grupo 6.
// Stock, planta, flota, materiales y bancos son SINTÉTICOS (no son datos de Gloria) y se declaran así en pantalla.
import {sumarDias,ubicacionLote,dinero} from './base.js';
import {POLITICA_DESCUENTOS} from './politica.js';
import {TARIFAS} from './terceros.js';

export const D0='2026-12-15';
export const VERSION=4;

const PRODUCTOS=[
  {id:'PRD-001',corto:'UHT',nombre:'Leche UHT Gloria Entera 1 L',presentacion:'Caja de 12 × 1 L',precio:60,costo:45,margenMin:15,kg:13,m3:0.018,vidaUtil:180,vidaMinPct:0,frio:false,linea:'L-UHT',liberacionDias:7,bom:[{material:'MAT-ENV-UHT',porCaja:12},{material:'MAT-LECHE',porCaja:12}],imagen:'/assets/leche-uht.svg'},
  {id:'PRD-002',corto:'Evaporada',nombre:'Leche Evaporada Gloria 400 g',presentacion:'Caja de 48 × 400 g',precio:168,costo:128,margenMin:15,kg:22,m3:0.026,vidaUtil:360,vidaMinPct:0,frio:false,linea:'L-EVA',liberacionDias:15,bom:[{material:'MAT-ENV-EVA',porCaja:48},{material:'MAT-LECHE',porCaja:40}],imagen:'/assets/leche-evaporada.svg'},
  {id:'PRD-003',corto:'Fresca',nombre:'Leche Fresca Gloria 1 L',presentacion:'Caja de 12 × 1 L',precio:54,costo:35,margenMin:25,kg:13,m3:0.018,vidaUtil:21,vidaMinPct:70,frio:true,linea:'L-FRE',liberacionDias:1,bom:[{material:'MAT-ENV-FRE',porCaja:12},{material:'MAT-LECHE',porCaja:12}],imagen:'/assets/leche-fresca.svg'}
];

// Historial comercial que el CRM ya traía (sintético): pedidos entregados y obligaciones ya cerradas. La simulación lo amplía con lo que ocurra.
const DIA=n=>sumarDias(D0,n);
const CLIENTES=[
  {id:'CLI-LA-001',cuenta:'CTA-LA-001',nombre:'Distribuidora Mayorista La Alameda S.A.C.',ruc:'20600000001',segmento:'Mayorista',estado:'HABILITADO',linea:30000,plazo:30,
    direccion:'Av. Ejemplo 2450, Ate, Lima',ventana:{desde:'08:00',hasta:'12:00'},consentimiento:true,
    contactos:[{nombre:'Marcela Quispe',cargo:'Compras (decide la compra)'},{nombre:'Rosa Valdivia',cargo:'Gerente general'},{nombre:'Jorge Salas',cargo:'Finanzas'}],
    historial:[
      {pedido:'HIS-LA-1',entregas:[{fecha:DIA(-165),cajas:120}],obligaciones:[{id:'F001-000061',vence:DIA(-135),pagada:DIA(-138)}]},
      {pedido:'HIS-LA-0',entregas:[{fecha:DIA(-130),cajas:100}],obligaciones:[{id:'F001-000065',vence:DIA(-100),pagada:DIA(-103)}]},
      {pedido:'HIS-LA-2',entregas:[{fecha:DIA(-105),cajas:180}],obligaciones:[{id:'F001-000070',vence:DIA(-75),pagada:DIA(-80)}]},
      {pedido:'HIS-LA-3',entregas:[{fecha:DIA(-75),cajas:150}],obligaciones:[{id:'F001-000078',vence:DIA(-45),pagada:DIA(-50)}]},
      {pedido:'HIS-LA-4',entregas:[{fecha:DIA(-50),cajas:200}],obligaciones:[{id:'F001-000084',vence:DIA(-20),pagada:DIA(-22)}]},
      {pedido:'HIS-LA-5',entregas:[{fecha:DIA(-25),cajas:200}],obligaciones:[]},
      {pedido:'HIS-LA-6',entregas:[{fecha:DIA(-10),cajas:150}],obligaciones:[]}]},
  {id:'CLI-SM-002',cuenta:'CTA-SM-002',nombre:'Distribuidora Santa María E.I.R.L.',ruc:'20600000002',segmento:'Distribuidor',estado:'HABILITADO',linea:0,plazo:0,
    direccion:'Av. Simulación 1880, San Juan de Lurigancho, Lima',ventana:{desde:'09:00',hasta:'13:00'},consentimiento:true,contactos:[{nombre:'Ana Salazar',cargo:'Gerencia'}],
    historial:[
      {pedido:'HIS-SM-1',entregas:[{fecha:DIA(-60),cajas:60}],obligaciones:[{id:'F001-000081',vence:DIA(-60),pagada:DIA(-60)}]},
      {pedido:'HIS-SM-2',entregas:[{fecha:DIA(-20),cajas:80}],obligaciones:[{id:'F001-000088',vence:DIA(-20),pagada:DIA(-20)}]}]},
  {id:'CLI-NC-003',cuenta:'CTA-NC-003',nombre:'Distribuciones Norte Centro S.R.L.',ruc:'20600000003',segmento:'Distribuidor',estado:'HABILITADO',linea:8000,plazo:15,
    direccion:'Calle Modelo 120, Los Olivos, Lima',ventana:{desde:'08:00',hasta:'12:00'},consentimiento:false,contactos:[{nombre:'Jorge Castillo',cargo:'Compras'}],
    historial:[{pedido:'HIS-NC-1',entregas:[{fecha:DIA(-40),cajas:100}],obligaciones:[{id:'F001-000086',vence:DIA(-25),pagada:DIA(-18)}]}]}
];

// Criticidad = impacto × probabilidad × recuperación (1 a 5). Los equipos EVA/ACO siguen la PC3.
// Cada máquina trae su plan preventivo: cada cuántos días, cuántas horas dura y en cuántos días vuelve a tocar (desde D0).
const ACTIVOS=[
  {id:'ACT-UHT-ENV',nombre:'Envasadora aséptica UHT',linea:'L-UHT',criticidad:45,horasOperacion:640,fallas:4,horasReparacion:14,intervaloDias:30,horasPrev:2,proximoEn:2,condicion:{nombre:'Temperatura de sellado',valor:181,limite:190,unidad:'°C'}},
  {id:'ACT-EVA-CIE',nombre:'Cerradora de envases',linea:'L-EVA',criticidad:45,horasOperacion:620,fallas:5,horasReparacion:20,intervaloDias:30,horasPrev:4,proximoEn:20,condicion:{nombre:'Desgaste de cierre',valor:68,limite:80,unidad:'%'}},
  {id:'ACT-EVA-EVA',nombre:'Evaporador',linea:'L-EVA',criticidad:40,horasOperacion:700,fallas:2,horasReparacion:16,intervaloDias:45,horasPrev:6,proximoEn:25,condicion:{nombre:'Presión de vacío',valor:60,limite:70,unidad:'kPa'}},
  {id:'ACT-EVA-HOM',nombre:'Homogeneizador',linea:'L-EVA',criticidad:24,horasOperacion:650,fallas:3,horasReparacion:9,intervaloDias:60,horasPrev:3,proximoEn:30,condicion:{nombre:'Vibración',valor:3.1,limite:4.5,unidad:'mm/s'}},
  {id:'ACT-EVA-EST',nombre:'Esterilizador',linea:'L-EVA',criticidad:30,horasOperacion:690,fallas:1,horasReparacion:6,intervaloDias:45,horasPrev:4,proximoEn:35,condicion:{nombre:'Temperatura',valor:108,limite:125,unidad:'°C'}},
  {id:'ACT-FRE-PAS',nombre:'Pasteurizador',linea:'L-FRE',criticidad:36,horasOperacion:540,fallas:2,horasReparacion:8,intervaloDias:30,horasPrev:2,proximoEn:18,condicion:{nombre:'Temperatura',valor:66,limite:80,unidad:'°C'}},
  {id:'ACT-ACO-CIS',nombre:'Cisternas de acopio',linea:null,criticidad:16,horasOperacion:900,fallas:3,horasReparacion:12,intervaloDias:30,horasPrev:4,proximoEn:22,condicion:{nombre:'Temperatura de leche',valor:3.8,limite:6,unidad:'°C'}},
  {id:'ACT-ACO-EXT',nombre:'Extractor de aire (acopio)',linea:null,criticidad:12,horasOperacion:800,fallas:1,horasReparacion:3,intervaloDias:90,horasPrev:2,proximoEn:40,condicion:{nombre:'Vibración',valor:2.2,limite:4.5,unidad:'mm/s'}}
];

const LINEAS=[
  {id:'L-UHT',nombre:'Línea UHT',planta:'Huachipa',velocidad:150,turnoHoras:8},
  {id:'L-EVA',nombre:'Línea evaporada',planta:'Huachipa',velocidad:300,turnoHoras:8},
  {id:'L-FRE',nombre:'Línea fresca',planta:'Huachipa',velocidad:100,turnoHoras:8}
];

const VEHICULOS=[
  {id:'VEH-01',nombre:'Camión 3 t',placa:'SIM-101',kg:3000,m3:14,frio:false,conductor:'Conductor A'},
  {id:'VEH-02',nombre:'Camión 8 t',placa:'SIM-102',kg:8000,m3:32,frio:false,conductor:'Conductor B'},
  {id:'VEH-03',nombre:'Frigorífico 3 t',placa:'SIM-103',kg:3000,m3:14,frio:true,conductor:'Conductor C'},
  {id:'VEH-04',nombre:'Frigorífico 8 t',placa:'SIM-104',kg:8000,m3:32,frio:true,conductor:'Conductor D'}
];

// Rutas por cliente: la primera es la establecida; las demás son alternativas. Coordenadas aproximadas y sintéticas (no son un mapa real).
export const PLANTA={nombre:'Planta Huachipa',punto:[-11.976,-76.934]};
const RUTAS={
  'CLI-LA-001':{destino:[-12.0255,-76.917],opciones:[
    {id:'R-LA-1',nombre:'Carretera Central',principal:true,km:14.2,viajeMin:60,trafico:'Medio',peaje:0,puntos:[[-11.976,-76.934],[-11.984,-76.929],[-11.996,-76.925],[-12.01,-76.921],[-12.0255,-76.917]]},
    {id:'R-LA-2',nombre:'Vía de Evitamiento',km:17.1,viajeMin:52,trafico:'Bajo',peaje:5,puntos:[[-11.976,-76.934],[-11.98,-76.948],[-11.999,-76.94],[-12.017,-76.929],[-12.0255,-76.917]]},
    {id:'R-LA-3',nombre:'Av. Separadora Industrial',km:15.6,viajeMin:68,trafico:'Alto',peaje:0,puntos:[[-11.976,-76.934],[-11.99,-76.921],[-12.004,-76.912],[-12.016,-76.91],[-12.0255,-76.917]]}]},
  'CLI-SM-002':{destino:[-11.9895,-77.008],opciones:[
    {id:'R-SM-1',nombre:'Av. Próceres de la Independencia',principal:true,km:12.4,viajeMin:55,trafico:'Medio',peaje:0,puntos:[[-11.976,-76.934],[-11.979,-76.955],[-11.984,-76.98],[-11.987,-76.997],[-11.9895,-77.008]]},
    {id:'R-SM-2',nombre:'Evitamiento y Canto Grande',km:14.8,viajeMin:49,trafico:'Bajo',peaje:5,puntos:[[-11.976,-76.934],[-11.968,-76.96],[-11.974,-76.99],[-11.983,-77.002],[-11.9895,-77.008]]},
    {id:'R-SM-3',nombre:'Av. Wiesse',km:13.1,viajeMin:63,trafico:'Alto',peaje:0,puntos:[[-11.976,-76.934],[-11.986,-76.952],[-11.992,-76.976],[-11.993,-76.996],[-11.9895,-77.008]]}]},
  'CLI-NC-003':{destino:[-11.97,-77.069],opciones:[
    {id:'R-NC-1',nombre:'Panamericana Norte',principal:true,km:19.8,viajeMin:50,trafico:'Medio',peaje:0,puntos:[[-11.976,-76.934],[-11.975,-76.97],[-11.972,-77.0],[-11.971,-77.04],[-11.97,-77.069]]},
    {id:'R-NC-2',nombre:'Evitamiento y Carlos Izaguirre',km:21.3,viajeMin:46,trafico:'Bajo',peaje:5,puntos:[[-11.976,-76.934],[-11.962,-76.97],[-11.958,-77.01],[-11.962,-77.045],[-11.97,-77.069]]},
    {id:'R-NC-3',nombre:'Av. Universitaria',km:20.4,viajeMin:58,trafico:'Alto',peaje:0,puntos:[[-11.976,-76.934],[-11.985,-76.975],[-11.986,-77.015],[-11.978,-77.048],[-11.97,-77.069]]}]}
};
// Si existe geometría real importada, reemplaza solo los puntos y los km de la ruta (tiempos y tráfico se mantienen).
for(const r of Object.values(RUTAS))for(const o of r.opciones){const g=RED_VIAL[o.id];if(g?.puntos?.length>1){o.puntos=g.puntos;if(g.km)o.km=g.km;}}
export const rutasDe=idCliente=>RUTAS[idCliente]||null;

const PROVEEDORES=[
  {id:'PRV-ENV-01',nombre:'Envases Andinos S.A. (ficticio)',estado:'HABILITADO'},
  {id:'PRV-ACO-01',nombre:'Centro de acopio Cajamarca Norte (ficticio)',estado:'HABILITADO'}
];

const MATERIALES=[
  {id:'MAT-ENV-UHT',nombre:'Envase UHT 1 L',unidad:'unid',stock:11000,reorden:2000,loteCompra:12000,precio:0.40,proveedor:'PRV-ENV-01',plazoDias:4},
  {id:'MAT-ENV-EVA',nombre:'Lata evaporada 400 g',unidad:'unid',stock:140000,reorden:15000,loteCompra:48000,precio:0.55,proveedor:'PRV-ENV-01',plazoDias:5},
  {id:'MAT-ENV-FRE',nombre:'Envase fresca 1 L',unidad:'unid',stock:14000,reorden:2000,loteCompra:8000,precio:0.30,proveedor:'PRV-ENV-01',plazoDias:3},
  {id:'MAT-LECHE',nombre:'Leche cruda (acopio diario)',unidad:'L',stock:200000,reorden:20000,loteCompra:50000,precio:1.70,proveedor:'PRV-ACO-01',plazoDias:1}
];

const lote=(id,producto,cajas,estado,venceDias,{almacen='ALM-HUA',producidoDias=-10,origen='Producción anterior',equipo=null}={})=>{
  const producido=sumarDias(D0,producidoDias);
  const historial=[{fecha:producido,estado:'EN_INSPECCION',detalle:'Recibido por el WMS y puesto en inspección'}];
  if(estado==='LIBERADO')historial.push({fecha:sumarDias(producido,2),estado:'LIBERADO',detalle:'Liberado por Calidad'});
  return {id,producto,almacen,cajas,estado,vence:sumarDias(D0,venceDias),producido,origen,equipo,ubicacion:ubicacionLote(almacen,id,estado),historial};
};

function base(escenario){
  return {
    esquema:1,escenario,d0:D0,hoy:D0,min:360,reloj:{corriendo:false,vel:60,ultimaReal:null},seq:{},
    productos:structuredClone(PRODUCTOS),clientes:structuredClone(CLIENTES),
    activos:ACTIVOS.map(({proximoEn,...a})=>({...a,proximoPreventivo:sumarDias(D0,proximoEn),ultimoPreventivo:sumarDias(D0,proximoEn-a.intervaloDias)})),lineas:structuredClone(LINEAS),
    vehiculos:structuredClone(VEHICULOS),proveedores:structuredClone(PROVEEDORES),materiales:structuredClone(MATERIALES),
    almacenes:[{id:'ALM-HUA',nombre:'Huachipa'},{id:'ALM-FRIO',nombre:'Huachipa · cámara fría'},{id:'ALM-AQP',nombre:'Arequipa',archivado:true}],
    lotes:[
      lote('LT-UHT-1101','PRD-001',150,'LIBERADO',150,{equipo:'ACT-UHT-ENV'}),
      lote('LT-UHT-1104','PRD-001',90,'LIBERADO',163,{equipo:'ACT-UHT-ENV'}),
      lote('LT-UHT-1113','PRD-001',20,'EN_INSPECCION',176,{producidoDias:-5,equipo:'ACT-UHT-ENV'}),
      lote('LT-EVA-0811','PRD-002',320,'LIBERADO',300,{equipo:'ACT-EVA-CIE'}),
      lote('LT-EVA-AQP7','PRD-002',150,'LIBERADO',290,{almacen:'ALM-AQP',equipo:'ACT-EVA-CIE'}),
      lote('LT-FRE-1214','PRD-003',90,'LIBERADO',20,{almacen:'ALM-FRIO',producidoDias:-1,equipo:'ACT-FRE-PAS'})
    ],
    reservas:[{id:'RES-OTRO',caso:'PEDIDO-PREVIO',producto:'PRD-001',lote:'LT-UHT-1101',plan:null,cajas:40,tipo:'FIRME',vence:null,estado:'ACTIVA'}],
    plan:[
      {id:'OP-UHT-1217',producto:'PRD-001',linea:'L-UHT',fecha:sumarDias(D0,2),horas:8,comprometido:750,estado:'PROGRAMADO',lote:null},
      {id:'OP-EVA-1218',producto:'PRD-002',linea:'L-EVA',fecha:sumarDias(D0,3),horas:8,comprometido:1900,estado:'PROGRAMADO',lote:null},
      {id:'OP-FRE-1216',producto:'PRD-003',linea:'L-FRE',fecha:sumarDias(D0,1),horas:8,comprometido:720,estado:'PROGRAMADO',lote:null},
      {id:'OP-UHT-1222',producto:'PRD-001',linea:'L-UHT',fecha:sumarDias(D0,7),horas:8,comprometido:1000,estado:'PROGRAMADO',lote:null}
    ],
    paradas:[{id:'PAR-001',linea:'L-UHT',activo:'ACT-UHT-ENV',fecha:sumarDias(D0,2),horas:2,tipo:'PREVENTIVA',estado:'PLANIFICADA',motivo:'Cambio de mordazas y sellado',ot:'OT-UHT-014'}],
    ordenesTrabajo:[{id:'OT-UHT-014',activo:'ACT-UHT-ENV',tipo:'PREVENTIVA',estado:'PROGRAMADA',fecha:sumarDias(D0,2),horas:2,tecnico:'Técnico de turno',repuesto:'Kit de mordazas',origen:'Plan preventivo'}],
    compras:[],casos:[],tarifas:structuredClone(TARIFAS),contingencias:[],cxc:[
      {id:'F001-000090',caso:null,cliente:'CLI-LA-001',lineas:[],subtotal:10169.49,igv:1830.51,total:12000,emitida:sumarDias(D0,-25),vence:sumarDias(D0,5),cobrado:0,saldo:12000,estado:'PENDIENTE',entrega:null}
    ],
    movimientos:[],banco:[],conciliaciones:[],aprobaciones:[],eventos:[],chat:[],
    sistemas:{ERP:true,WMS:true,TMS:true,BANCO:true},cola:[],idem:{},auto:{errores:{},info:{},conc:''},
    politicas:{horizonteMrpDias:5,descuentoAgente:POLITICA_DESCUENTOS.limiteAgente,descuentoJefatura:POLITICA_DESCUENTOS.limiteInstitucional,vigenciaCotizacionDias:7,reservaDias:2,toleranciaCantidad:0,toleranciaImporte:0,toleranciaDias:2,
      horizonteFirmeDias:2,horizontePreventivoDias:7,compraAutomaticaMax:20000,pagoAutomaticoMax:20000,toleranciaAjusteCajas:2,escalaViaje:1,escalaPiso:1,semilla:20261215},
    cuentaBancaria:'BCP-SOLES-001',moneda:'PEN',
    // Guion sintético: el proveedor de envases completa solo parte del primer envío del escenario de faltante.
    avisosProveedor:escenario==='faltante'?{'MAT-ENV-UHT':11500}:{}
  };
}

export const ESCENARIOS={
  faltante:{corto:'Faltante de UHT',nombre:'Faltante: 300 cajas con 200',descripcion:'La Alameda pide más UHT de lo disponible. Pasa por descuento, producción con mantenimiento, crédito, dos entregas y cobro parcial.',
    ejemplo:'Necesito 300 cajas de leche UHT para el 18 de diciembre con 8 % de descuento'},
  normal:{corto:'Caso normal',nombre:'Caso normal: stock suficiente',descripcion:'Pedido que se cumple completo con stock liberado, hasta factura, cobro y conciliación.',
    ejemplo:'Quiero 100 cajas de leche UHT para el 18 de diciembre'},
  multiproducto:{corto:'Tres leches',nombre:'Tres leches en un pedido',descripcion:'UHT, evaporada y fresca juntas: cada una con su disponibilidad, vida útil y vehículo frigorífico.',
    ejemplo:'Necesito 180 cajas de UHT, 60 de evaporada y 120 de fresca para el 18 de diciembre'},
  libre:{corto:'Libre',nombre:'Libre',descripcion:'Sin pedido inicial: escribe lo que quieras como cliente o usa los laboratorios.',ejemplo:'¿Qué leches tienen y a qué precio?'}
};

// Saldos de apertura SINTÉTICOS y equilibrados: lo que ya existía el día D0. El capital es la contrapartida; no hay ventas ni deudas históricas inventadas.
export const CAJA_APERTURA=250000;
function apertura(s){
  const materiales=dinero(s.materiales.reduce((t,m)=>t+m.stock*m.precio,0));
  const productos=dinero(s.lotes.reduce((t,l)=>t+l.cajas*s.productos.find(p=>p.id===l.producto).costo,0));
  const cxc=dinero(s.cxc.reduce((t,f)=>t+f.saldo,0));
  const igv=dinero(s.cxc.reduce((t,f)=>t+f.igv,0));
  return {fecha:s.d0,caja:CAJA_APERTURA,cxc,igvPorPagar:igv,materiales,productos,
    capital:dinero(CAJA_APERTURA+cxc+materiales+productos-igv),
    nota:'Saldos de apertura sintéticos y equilibrados; el capital es la contrapartida.'};
}
// Presupuesto académico mensual por centro de costo (sintético, editable). Disponible = autorizado − ejecutado − comprometido.
const PRESUPUESTO=[
  {id:'ABA',nombre:'Abastecimiento',autorizado:150000},
  {id:'TRA',nombre:'Transporte',autorizado:12000},
  {id:'MAN',nombre:'Mantenimiento',autorizado:20000},
  {id:'PRO',nombre:'Producción',autorizado:30000}
];

export function estadoInicial(escenario='faltante'){
  const s=base(ESCENARIOS[escenario]?escenario:'libre');
  s.version=VERSION;
  if(s.escenario==='multiproducto'){
    s.cxc=[];
    s.lotes.find(l=>l.id==='LT-FRE-1214').cajas=90;
  }
  s.apertura=apertura(s);
  s.presupuesto={periodo:s.d0.slice(0,7),centros:structuredClone(PRESUPUESTO),alerta1:0.8,alerta2:0.9};
  return s;
}
