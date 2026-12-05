// Datos maestros y escenarios. Precios, costos, márgenes, cliente y política comercial vienen de la PC2 del Grupo 6.
// Stock, planta, flota, materiales y bancos son SINTÉTICOS (no son datos de Gloria) y se declaran así en pantalla.
import {sumarDias} from './base.js';

export const D0='2026-12-15';

const PRODUCTOS=[
  {id:'PRD-001',corto:'UHT',nombre:'Leche UHT Gloria Entera 1 L',presentacion:'Caja de 12 × 1 L',precio:60,costo:45,margenMin:15,kg:13,m3:0.018,vidaUtil:180,vidaMinPct:0,frio:false,linea:'L-UHT',liberacionDias:3,bom:[{material:'MAT-ENV-UHT',porCaja:12},{material:'MAT-LECHE',porCaja:12}],imagen:'/assets/leche-uht.svg'},
  {id:'PRD-002',corto:'Evaporada',nombre:'Leche Evaporada Gloria 400 g',presentacion:'Caja de 48 × 400 g',precio:168,costo:128,margenMin:15,kg:22,m3:0.026,vidaUtil:360,vidaMinPct:0,frio:false,linea:'L-EVA',liberacionDias:2,bom:[{material:'MAT-ENV-EVA',porCaja:48},{material:'MAT-LECHE',porCaja:40}],imagen:'/assets/leche-evaporada.svg'},
  {id:'PRD-003',corto:'Fresca',nombre:'Leche Fresca Gloria 1 L',presentacion:'Caja de 12 × 1 L',precio:54,costo:35,margenMin:25,kg:13,m3:0.018,vidaUtil:21,vidaMinPct:70,frio:true,linea:'L-FRE',liberacionDias:1,bom:[{material:'MAT-ENV-FRE',porCaja:12},{material:'MAT-LECHE',porCaja:12}],imagen:'/assets/leche-fresca.svg'}
];

const CLIENTES=[
  {id:'CLI-LA-001',cuenta:'CTA-LA-001',nombre:'Distribuidora Mayorista La Alameda S.A.C.',ruc:'20600000001',segmento:'Mayorista',estado:'HABILITADO',linea:30000,plazo:30,
    direccion:'Av. Ejemplo 2450, Ate, Lima',ventana:{desde:'08:00',hasta:'12:00'},consentimiento:true,
    contactos:[{nombre:'Marcela Quispe',cargo:'Compras (decide la compra)'},{nombre:'Rosa Valdivia',cargo:'Gerente general'},{nombre:'Jorge Salas',cargo:'Finanzas'}]},
  {id:'CLI-SM-002',cuenta:'CTA-SM-002',nombre:'Distribuidora Santa María E.I.R.L.',ruc:'20600000002',segmento:'Distribuidor',estado:'HABILITADO',linea:0,plazo:0,
    direccion:'Av. Simulación 1880, San Juan de Lurigancho, Lima',ventana:{desde:'09:00',hasta:'13:00'},consentimiento:true,contactos:[{nombre:'Ana Salazar',cargo:'Gerencia'}]},
  {id:'CLI-NC-003',cuenta:'CTA-NC-003',nombre:'Distribuciones Norte Centro S.R.L.',ruc:'20600000003',segmento:'Distribuidor',estado:'HABILITADO',linea:8000,plazo:15,
    direccion:'Calle Modelo 120, Los Olivos, Lima',ventana:{desde:'08:00',hasta:'12:00'},consentimiento:false,contactos:[{nombre:'Jorge Castillo',cargo:'Compras'}]}
];

// Criticidad = impacto × probabilidad × recuperación (1 a 5). Los equipos EVA/ACO siguen la PC3.
const ACTIVOS=[
  {id:'ACT-UHT-ENV',nombre:'Envasadora aséptica UHT',linea:'L-UHT',criticidad:45,horasOperacion:640,fallas:4,horasReparacion:14,condicion:{nombre:'Temperatura de sellado',valor:181,limite:190,unidad:'°C'}},
  {id:'ACT-EVA-CIE',nombre:'Cerradora de envases',linea:'L-EVA',criticidad:45,horasOperacion:620,fallas:5,horasReparacion:20,condicion:{nombre:'Desgaste de cierre',valor:72,limite:80,unidad:'%'}},
  {id:'ACT-EVA-EVA',nombre:'Evaporador',linea:'L-EVA',criticidad:40,horasOperacion:700,fallas:2,horasReparacion:16,condicion:{nombre:'Presión de vacío',valor:63,limite:70,unidad:'kPa'}},
  {id:'ACT-EVA-HOM',nombre:'Homogeneizador',linea:'L-EVA',criticidad:24,horasOperacion:650,fallas:3,horasReparacion:9,condicion:{nombre:'Vibración',valor:3.1,limite:4.5,unidad:'mm/s'}},
  {id:'ACT-EVA-EST',nombre:'Esterilizador',linea:'L-EVA',criticidad:30,horasOperacion:690,fallas:1,horasReparacion:6,condicion:{nombre:'Temperatura',valor:118,limite:125,unidad:'°C'}},
  {id:'ACT-FRE-PAS',nombre:'Pasteurizador',linea:'L-FRE',criticidad:36,horasOperacion:540,fallas:2,horasReparacion:8,condicion:{nombre:'Temperatura',valor:74,limite:80,unidad:'°C'}},
  {id:'ACT-ACO-CIS',nombre:'Cisternas de acopio',linea:null,criticidad:16,horasOperacion:900,fallas:3,horasReparacion:12,condicion:{nombre:'Temperatura de leche',valor:3.8,limite:6,unidad:'°C'}},
  {id:'ACT-ACO-EXT',nombre:'Extractor de aire (acopio)',linea:null,criticidad:12,horasOperacion:800,fallas:1,horasReparacion:3,condicion:{nombre:'Vibración',valor:2.2,limite:4.5,unidad:'mm/s'}}
];

const LINEAS=[
  {id:'L-UHT',nombre:'Línea UHT',planta:'Huachipa',velocidad:150,turnoHoras:8},
  {id:'L-EVA',nombre:'Línea evaporada',planta:'Huachipa',velocidad:300,turnoHoras:8},
  {id:'L-FRE',nombre:'Línea fresca',planta:'Huachipa',velocidad:100,turnoHoras:8}
];

const VEHICULOS=[
  {id:'VEH-01',nombre:'Camión 3 t',kg:3000,m3:14,frio:false,conductor:'Conductor A'},
  {id:'VEH-02',nombre:'Camión 8 t',kg:8000,m3:32,frio:false,conductor:'Conductor B'},
  {id:'VEH-03',nombre:'Frigorífico 3 t',kg:3000,m3:14,frio:true,conductor:'Conductor C'},
  {id:'VEH-04',nombre:'Frigorífico 8 t',kg:8000,m3:32,frio:true,conductor:'Conductor D'}
];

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

const lote=(id,producto,cajas,estado,venceDias,{almacen='ALM-HUA',producidoDias=-10,origen='Producción anterior',equipo=null}={})=>
  ({id,producto,almacen,cajas,estado,vence:sumarDias(D0,venceDias),producido:sumarDias(D0,producidoDias),origen,equipo});

function base(escenario){
  return {
    esquema:1,escenario,d0:D0,hoy:D0,seq:{},
    productos:structuredClone(PRODUCTOS),clientes:structuredClone(CLIENTES),activos:structuredClone(ACTIVOS),lineas:structuredClone(LINEAS),
    vehiculos:structuredClone(VEHICULOS),proveedores:structuredClone(PROVEEDORES),materiales:structuredClone(MATERIALES),
    almacenes:[{id:'ALM-HUA',nombre:'Huachipa'},{id:'ALM-FRIO',nombre:'Huachipa · cámara fría'},{id:'ALM-AQP',nombre:'Arequipa',trasladoDias:2}],
    lotes:[
      lote('LT-UHT-1101','PRD-001',150,'LIBERADO',150,{equipo:'ACT-UHT-ENV'}),
      lote('LT-UHT-1104','PRD-001',90,'LIBERADO',163,{equipo:'ACT-UHT-ENV'}),
      lote('LT-UHT-1113','PRD-001',20,'EN_INSPECCION',176,{producidoDias:-1,equipo:'ACT-UHT-ENV'}),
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
    ordenesTrabajo:[{id:'OT-UHT-014',activo:'ACT-UHT-ENV',tipo:'PREVENTIVA',estado:'PROGRAMADA',fecha:sumarDias(D0,2),horas:2,tecnico:'Técnico de turno',repuesto:'Kit de mordazas'}],
    compras:[],casos:[],cxc:[
      {id:'F001-000090',caso:null,cliente:'CLI-LA-001',lineas:[],subtotal:10169.49,igv:1830.51,total:12000,emitida:sumarDias(D0,-25),vence:sumarDias(D0,5),cobrado:0,saldo:12000,estado:'PENDIENTE',entrega:null}
    ],
    movimientos:[],banco:[],conciliaciones:[],aprobaciones:[],eventos:[],chat:[],
    sistemas:{ERP:true,WMS:true,TMS:true,BANCO:true},cola:[],idem:{},
    politicas:{horizonteMrpDias:5,descuentoAgente:5,descuentoJefatura:10,vigenciaCotizacionDias:7,reservaDias:2,toleranciaCantidad:0,toleranciaImporte:0,toleranciaDias:2},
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

export function estadoInicial(escenario='faltante'){
  const s=base(ESCENARIOS[escenario]?escenario:'libre');
  if(s.escenario==='multiproducto'){
    s.cxc=[];
    s.lotes.find(l=>l.id==='LT-FRE-1214').cajas=90;
  }
  return s;
}
