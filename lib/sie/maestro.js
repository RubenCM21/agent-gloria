import {RED_VIAL} from './red-vial.js';
// Datos maestros y escenarios. Precios, costos, márgenes, cliente y política comercial vienen de la PC2 del Grupo 6.
// Stock, planta, flota, materiales y bancos son SINTÉTICOS (no son datos de Gloria) y se declaran así en pantalla.
import {sumarDias,ubicacionLote,dinero} from './base.js';
import {POLITICA_DESCUENTOS} from './politica.js';
import {TARIFAS} from './terceros.js';
import {VEHICULOS_TMS,CONDUCTORES_TMS,AUXILIARES_TMS,TARIFAS_TMS} from './tms_cfg.js';
import {RECURSOS_CFG,FAMILIAS,RECETAS,INSUMOS,PROVEEDORES_MAESTRO,velocidadLinea,lineasQueUsan,TURNOS} from './planta_cfg.js';

export const D0_DEFECTO='2026-12-15';   // fecha de las pruebas y de las guías; una sesión real arranca en la fecha de hoy (ver estadoInicial)
export let D0=D0_DEFECTO;
export const fijarD0=f=>{D0=/^\d{4}-\d{2}-\d{2}$/.test(f||'')?f:D0_DEFECTO;};
export const VERSION=11;

const PRODUCTOS=[
  {id:'PRD-001',corto:'UHT',nombre:'Leche UHT Gloria Entera 1 L',presentacion:'Caja de 12 × 1 L',precio:60,costo:45,margenMin:15,kg:13,m3:0.018,vidaUtil:180,vidaMinPct:0,frio:false,linea:'L-UHT',liberacionDias:0,bom:RECETAS['PRD-001'].componentes.map(({material,porCaja})=>({material,porCaja})),imagen:'/assets/leche-uht.svg'},
  {id:'PRD-002',corto:'Evaporada',nombre:'Leche Evaporada Gloria 400 g',presentacion:'Caja de 48 × 400 g',precio:168,costo:128,margenMin:15,kg:22,m3:0.026,vidaUtil:360,vidaMinPct:0,frio:false,linea:'L-EVA',liberacionDias:0,bom:RECETAS['PRD-002'].componentes.map(({material,porCaja})=>({material,porCaja})),imagen:'/assets/leche-evaporada.svg'},
  {id:'PRD-003',corto:'Fresca',nombre:'Leche Fresca Gloria 1 L',presentacion:'Caja de 12 × 1 L',precio:54,costo:35,margenMin:25,kg:13,m3:0.018,vidaUtil:21,vidaMinPct:70,frio:true,linea:'L-FRE',liberacionDias:0,bom:RECETAS['PRD-003'].componentes.map(({material,porCaja})=>({material,porCaja})),imagen:'/assets/leche-fresca.svg'}
];

// Historial comercial que el CRM ya traía (sintético): pedidos entregados y obligaciones ya cerradas. La simulación lo amplía con lo que ocurra.

// Clientes de práctica (mismos productos que el resto). El nodo es el punto de la red vial donde se les entrega.
export const CLIENTES_PRACTICA=[
  {id:'CLI-AM-004',nombre:'Autoservicios Mega Lima S.A.C.',ruc:'20600000004',segmento:'Mayorista',linea:45000,plazo:30,pagoPuntual:0.97,nodo:'LAM',
    direccion:'Av. Argentina 3120, Cercado de Lima',ventana:{desde:'08:00',hasta:'12:00'},contactos:[{nombre:'Patricia Lazo',cargo:'Compras'}]},
  {id:'CLI-BU-005',nombre:'Bodegas Unidas del Cono Norte E.I.R.L.',ruc:'20600000005',segmento:'Distribución',linea:12000,plazo:15,pagoPuntual:0.85,nodo:'IZA',
    direccion:'Av. Carlos Izaguirre 560, Independencia, Lima',ventana:{desde:'08:00',hasta:'12:00'},contactos:[{nombre:'Luis Mendoza',cargo:'Gerencia'}]},
  {id:'CLI-MI-006',nombre:'Minimarkets Inca S.A.C.',ruc:'20600000006',segmento:'Distribuidor',linea:6000,plazo:7,pagoPuntual:0.9,nodo:'MEN',
    direccion:'Av. Alfredo Mendiola 2210, Los Olivos, Lima',ventana:{desde:'09:00',hasta:'13:00'},contactos:[{nombre:'Carla Rojas',cargo:'Compras'}]},
  {id:'CLI-CA-007',nombre:'Comercial El Agustino S.R.L.',ruc:'20600000007',segmento:'Distribución',linea:15000,plazo:21,pagoPuntual:0.75,nodo:'AGU',
    direccion:'Av. Nicolás Ayllón 1450, El Agustino, Lima',ventana:{desde:'08:00',hasta:'12:00'},contactos:[{nombre:'Hugo Palomino',cargo:'Gerencia'}]},
  {id:'CLI-SW-008',nombre:'Supermercados Wiesse S.A.',ruc:'20600000008',segmento:'Mayorista',linea:60000,plazo:45,pagoPuntual:0.95,nodo:'WIE',
    direccion:'Av. Wiesse 1890, San Juan de Lurigancho, Lima',ventana:{desde:'08:00',hasta:'12:00'},contactos:[{nombre:'Elena Quiroz',cargo:'Compras'}]},
  {id:'CLI-DG-009',nombre:'Distribuidora Canto Grande S.A.C.',ruc:'20600000009',segmento:'Distribuidor',linea:9000,plazo:15,pagoPuntual:0.6,nodo:'CAN',
    direccion:'Av. Canto Grande 3800, San Juan de Lurigancho, Lima',ventana:{desde:'09:00',hasta:'13:00'},contactos:[{nombre:'Raúl Ccori',cargo:'Gerencia'}]},
  {id:'CLI-PU-010',nombre:'Panadería y Pastelería Universitaria S.A.C.',ruc:'20600000010',segmento:'Bodega',linea:0,plazo:0,pagoPuntual:1,nodo:'UNV',
    direccion:'Av. Universitaria 1550, Los Olivos, Lima',ventana:{desde:'08:00',hasta:'11:00'},contactos:[{nombre:'Sonia Paredes',cargo:'Administración'}]},
  {id:'CLI-CR-011',nombre:'Cafeterías Rímac S.A.C.',ruc:'20600000011',segmento:'Bodega',linea:5000,plazo:7,pagoPuntual:0.9,nodo:'PHU',
    direccion:'Av. Francisco Pizarro 740, Rímac, Lima',ventana:{desde:'08:00',hasta:'11:00'},contactos:[{nombre:'Mario Vega',cargo:'Administración'}]},
  {id:'CLI-SC-012',nombre:'Distribuidora Santa Clara E.I.R.L.',ruc:'20600000012',segmento:'Distribución',linea:18000,plazo:30,pagoPuntual:0.88,nodo:'STC',
    direccion:'Carretera Central km 9.5, Santa Clara, Ate, Lima',ventana:{desde:'08:00',hasta:'12:00'},contactos:[{nombre:'Teresa Huamán',cargo:'Compras'}]},
  {id:'CLI-TV-013',nombre:'Tiendas Vitarte S.A.C.',ruc:'20600000013',segmento:'Distribuidor',linea:10000,plazo:15,pagoPuntual:0.8,nodo:'VIT',
    direccion:'Av. Nicolás de Piérola 420, Vitarte, Ate, Lima',ventana:{desde:'08:00',hasta:'12:00'},contactos:[{nombre:'Óscar Tello',cargo:'Gerencia'}]}
];
const DIA=n=>sumarDias(D0,n);
const clientesBase=()=>[
  {id:'CLI-LA-001',cuenta:'CTA-LA-001',nombre:'Distribuidora Mayorista La Alameda S.A.C.',ruc:'20600000001',segmento:'Mayorista',estado:'HABILITADO',linea:30000,plazo:30,
    // Dirección real (vía y número existentes) para simular; las coordenadas son aproximadas y el cliente puede fijar el punto exacto en el mapa del chat.
    direccion:'Av. Nicolás Ayllón 2314, Ate, Lima',punto:[-12.0432,-76.9796],mapa:'https://www.google.com/maps/search/?api=1&query=Av.+Nicol%C3%A1s+Ayll%C3%B3n+2314,+Ate,+Lima',ventana:{desde:'08:00',hasta:'12:00'},consentimiento:true,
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
    historial:[{pedido:'HIS-NC-1',entregas:[{fecha:DIA(-40),cajas:100}],obligaciones:[{id:'F001-000086',vence:DIA(-25),pagada:DIA(-18)}]}]},
  // Clientes de práctica: sus pedidos, pagos y atrasos los genera la simulación automática (La Alameda queda libre para pruebas reales).
  // La línea y el plazo son fijos; «pagoPuntual» es la probabilidad de pagar antes de que venza el plazo.
  ...CLIENTES_PRACTICA.map(c=>({estado:'HABILITADO',consentimiento:true,historial:[],...c,cuenta:'CTA-'+c.id.slice(4)}))
];

// Los 18 recursos productivos (ver planta_cfg.js). Cada máquina trae su plan preventivo por HORAS de funcionamiento y su referencia de MTBF y MTTR por familia.
// «linea» es la línea principal (o null si es un servicio compartido); «lineas» son todas las que la usan: una falla compartida las detiene a todas.
const ACTIVOS=RECURSOS_CFG.map(r=>{
  const f=FAMILIAS[r.familia],ls=lineasQueUsan(r.id);
  return {id:r.id,nombre:r.nombre,familia:r.familia,linea:ls.length===1?ls[0]:null,lineas:ls,modo:r.modo,criticidad:r.criticidad,cap:r.cap,personal:r.personal,pos:r.pos,dim:r.dim,sensores:r.sensores,
    horasOperacion:0,fallas:0,horasReparacion:0,intervaloHoras:f.prevHoras,horasPrev:f.prevMin/60,horasDesdePrev:{M05:62,M09:71,M07:140,M08:96,M10:121,M12:64,M04:88,M14:30,M01:18,M02:40,M03:74,M06:22,M11:30,M13:20,M15:12,M16:80,M17:96,M18:55}[r.id]??20,
    edad:r.edad,costoHora:r.costoHora,costoReposicion:r.costoReposicion,condicion:{...r.condicion},proximoEn:[2,20,25,30,35,18][['M05','M09','M07','M08','M10','M12'].indexOf(r.id)]??(10+(r.id.charCodeAt(2)%9)*3),intervaloDias:Math.ceil(f.prevHoras/8)};
});

const LINEAS=[
  {id:'L-UHT',nombre:'Línea UHT',planta:'Huachipa',velocidad:velocidadLinea('L-UHT'),turnoHoras:8},
  {id:'L-EVA',nombre:'Línea evaporada',planta:'Huachipa',velocidad:velocidadLinea('L-EVA'),turnoHoras:8},
  {id:'L-FRE',nombre:'Línea fresca',planta:'Huachipa',velocidad:velocidadLinea('L-FRE'),turnoHoras:8}
];



// Rutas por cliente: la primera es la establecida; las demás son alternativas. Coordenadas aproximadas y sintéticas (no son un mapa real).
export const PLANTA={nombre:'Planta Huachipa',direccion:'Av. La Capitana 190, Huachipa, Lurigancho-Chosica, Lima',punto:[-11.976,-76.934]};
const RUTAS={
  // La Alameda: Av. Nicolás Ayllón 2314, Ate (coordenadas aproximadas; el TMS usa la red vial y el punto exacto que confirme el cliente).
  'CLI-LA-001':{destino:[-12.0432,-76.9796],opciones:[
    {id:'R-LA-1',nombre:'Carretera Central',principal:true,km:12.9,viajeMin:50,trafico:'Medio',peaje:0,puntos:[[-11.976,-76.934],[-11.985,-76.942],[-11.996,-76.957],[-12.014,-76.974],[-12.038,-76.984],[-12.0432,-76.9796]]},
    {id:'R-LA-2',nombre:'Autopista Ramiro Prialé',km:14.8,viajeMin:42,trafico:'Bajo',peaje:5,puntos:[[-11.976,-76.934],[-11.989,-76.929],[-12.008,-76.955],[-12.03,-76.967],[-12.045,-76.97],[-12.0432,-76.9796]]},
    {id:'R-LA-3',nombre:'Av. Separadora Industrial',km:15.9,viajeMin:58,trafico:'Alto',peaje:0,puntos:[[-11.976,-76.934],[-11.989,-76.929],[-12.017,-76.933],[-12.029,-76.953],[-12.038,-76.984],[-12.0432,-76.9796]]}]},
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

const PROVEEDORES=PROVEEDORES_MAESTRO.map(p=>({...p}));

const MATERIALES=INSUMOS.map(m=>({id:m.id,nombre:m.nombre,unidad:m.unidad,stock:m.id==='MAT-LECHE'?4800:m.stock,reorden:m.reorden,loteCompra:m.loteCompra,precio:m.precio,proveedor:m.proveedores[0],plazoDias:m.plazoDias,categoria:m.categoria,proveedores:m.proveedores,minimoCompra:m.minimoCompra,maxSuministro:m.maxSuministro,almacenamiento:m.almacenamiento,vidaUtilDias:m.vidaUtilDias,usos:m.usos,inspeccionMin:m.inspeccionMin}));

const lote=(id,producto,cajas,estado,venceDias,{almacen='ALM-HUA',producidoDias=-10,origen='Producción anterior',equipo=null}={})=>{
  const producido=sumarDias(D0,producidoDias);
  const historial=[{fecha:producido,estado:'EN_INSPECCION',detalle:'Recibido por el WMS y puesto en inspección'}];
  if(estado==='LIBERADO')historial.push({fecha:sumarDias(producido,2),estado:'LIBERADO',detalle:'Liberado por Calidad'});
  return {id,producto,almacen,cajas,estado,vence:sumarDias(D0,venceDias),producido,origen,equipo,ubicacion:ubicacionLote(almacen,id,estado),historial};
};

function base(escenario){
  return {
    esquema:1,escenario,d0:D0,hoy:D0,min:360,reloj:{corriendo:false,vel:60,ultimaReal:null},seq:{},
    productos:structuredClone(PRODUCTOS),clientes:clientesBase(),
    activos:ACTIVOS.map(({proximoEn,...a})=>({...a,proximoPreventivo:sumarDias(D0,proximoEn),ultimoPreventivo:sumarDias(D0,proximoEn-a.intervaloDias)})),lineas:structuredClone(LINEAS),
    vehiculos:structuredClone(VEHICULOS_TMS),conductores:structuredClone(CONDUCTORES_TMS),auxiliares:structuredClone(AUXILIARES_TMS),proveedores:structuredClone(PROVEEDORES),materiales:structuredClone(MATERIALES),
    almacenes:[{id:'ALM-HUA',nombre:'Huachipa'},{id:'ALM-FRIO',nombre:'Huachipa · cámara fría'},{id:'ALM-AQP',nombre:'Arequipa',archivado:true}],
    lotes:[
      lote('LT-UHT-1101','PRD-001',150,'LIBERADO',150,{equipo:'M05'}),
      lote('LT-UHT-1104','PRD-001',90,'LIBERADO',163,{equipo:'M05'}),
      lote('LT-UHT-1113','PRD-001',20,'EN_INSPECCION',176,{producidoDias:-5,equipo:'M05'}),
      lote('LT-EVA-0811','PRD-002',320,'LIBERADO',300,{equipo:'M09'}),
      lote('LT-EVA-AQP7','PRD-002',150,'LIBERADO',290,{almacen:'ALM-AQP',equipo:'M09'}),
      lote('LT-FRE-1214','PRD-003',90,'LIBERADO',20,{almacen:'ALM-FRIO',producidoDias:-1,equipo:'M12'})
    ],
    reservas:[{id:'RES-OTRO',caso:'PEDIDO-PREVIO',producto:'PRD-001',lote:'LT-UHT-1101',plan:null,cajas:40,tipo:'FIRME',vence:null,estado:'ACTIVA'}],
    plan:[
      {id:'OP-UHT-1217',producto:'PRD-001',linea:'L-UHT',fecha:sumarDias(D0,2),horas:8,cantidad:300,comprometido:250,estado:'PROGRAMADO',lote:null,tipo:'HABITUAL'},
      {id:'OP-EVA-1218',producto:'PRD-002',linea:'L-EVA',fecha:sumarDias(D0,3),horas:8,cantidad:180,comprometido:150,estado:'PROGRAMADO',lote:null,tipo:'HABITUAL'},
      {id:'OP-FRE-1216',producto:'PRD-003',linea:'L-FRE',fecha:sumarDias(D0,1),horas:8,cantidad:220,comprometido:200,estado:'PROGRAMADO',lote:null,tipo:'HABITUAL'},
      {id:'OP-UHT-1222',producto:'PRD-001',linea:'L-UHT',fecha:sumarDias(D0,7),horas:8,cantidad:330,comprometido:300,estado:'PROGRAMADO',lote:null,tipo:'HABITUAL'}
    ],
    paradas:[{id:'PAR-001',linea:'L-UHT',activo:'M05',fecha:sumarDias(D0,2),horas:1,tipo:'PREVENTIVA',estado:'PLANIFICADA',motivo:'Cambio de mordazas y sellado',ot:'OT-UHT-014'}],
    ordenesTrabajo:[{id:'OT-UHT-014',activo:'M05',tipo:'PREVENTIVA',estado:'PROGRAMADA',fecha:sumarDias(D0,2),horas:1,tecnico:'Técnico de turno',repuesto:'Kit de mordazas',origen:'Plan preventivo'}],
    compras:[],casos:[],tarifas:structuredClone([...TARIFAS,...TARIFAS_TMS]),contingencias:[],cxc:[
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

export function estadoInicial(escenario='faltante',{hoy,sinDeudaInicial=false}={}){
  fijarD0(hoy);
  const s=base(ESCENARIOS[escenario]?escenario:'libre');
  s.version=VERSION;
  if(sinDeudaInicial){
    s.cxc=[];   // La Alameda arranca limpia: toda su línea de crédito está disponible
    // Almacén con mercadería ya ubicada desde el primer día (más de la mitad del rack): lotes liberados de evaporada y UHT.
    s.lotes.push(lote('LT-EVA-0905','PRD-002',2000,'LIBERADO',280,{producidoDias:-45,equipo:'M09'}),lote('LT-EVA-0918','PRD-002',1200,'LIBERADO',300,{producidoDias:-25,equipo:'M09'}),
      lote('LT-UHT-0902','PRD-001',900,'LIBERADO',160,{producidoDias:-20,equipo:'M05'}));
  }
  if(s.escenario==='multiproducto'){
    s.cxc=[];
    s.lotes.find(l=>l.id==='LT-FRE-1214').cajas=90;
  }
  // Reposición habitual automática: solo en el escenario libre. En los escenarios guiados se conservan las cifras de la guía (OP, compras, documentos).
  s.aps={habitual:s.escenario==='libre',propuestas:[],incidencias:[],reasignaciones:[],decisiones:[],choques:[],nOP:1300,nProp:0,nInc:0,maquilas:[]};
  s.politicas.cuarentenaFutura=s.escenario==='libre';
  s.apertura=apertura(s);
  s.presupuesto={periodo:s.d0.slice(0,7),centros:structuredClone(PRESUPUESTO),alerta1:0.8,alerta2:0.9};
  return s;
}
