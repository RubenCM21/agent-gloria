// Parámetros académicos de la planta, el acopio, Mantenimiento y Calidad: todo está aquí, en un solo lugar y configurable.
// Son valores sintéticos para la simulación; no representan especificaciones de fabricantes ni datos reales de Gloria.

// ---------- Leche, recetas y rutas ----------
// Receta maestra única (BOM): la usan Abastecimiento (existencias), Planeamiento (necesidades) y Producción (consumos).
export const RECETAS={
  'PRD-001':{version:'R1',vigencia:'2026-12-01',rendimiento:1,mermaTecnica:0.02,componentes:[
    {material:'MAT-LECHE',porCaja:12.4,unidad:'L',etapa:'M02'},{material:'MAT-ENV-UHT',porCaja:12,unidad:'unid',etapa:'M05'},{material:'MAT-CAJ-12',porCaja:1,unidad:'unid',etapa:'M06'},{material:'MAT-ETQ',porCaja:1,unidad:'unid',etapa:'M06'}]},
  'PRD-002':{version:'R1',vigencia:'2026-12-01',rendimiento:1,mermaTecnica:0.03,componentes:[
    {material:'MAT-LECHE',porCaja:40,unidad:'L',etapa:'M02'},{material:'MAT-ENV-EVA',porCaja:48,unidad:'unid',etapa:'M09'},{material:'MAT-TAP-EVA',porCaja:48,unidad:'unid',etapa:'M09'},{material:'MAT-CAJ-48',porCaja:1,unidad:'unid',etapa:'M11'},{material:'MAT-ETQ',porCaja:1,unidad:'unid',etapa:'M11'}]},
  'PRD-003':{version:'R1',vigencia:'2026-12-01',rendimiento:1,mermaTecnica:0.015,componentes:[
    {material:'MAT-LECHE',porCaja:12.4,unidad:'L',etapa:'M02'},{material:'MAT-ENV-FRE',porCaja:12,unidad:'unid',etapa:'M14'},{material:'MAT-TAP-FRE',porCaja:12,unidad:'unid',etapa:'M14'},{material:'MAT-CAJ-12',porCaja:1,unidad:'unid',etapa:'M15'},{material:'MAT-ETQ',porCaja:1,unidad:'unid',etapa:'M15'}]}
};
// Balance de masa de la evaporada: 40 L de leche entera rinden una caja de 48 latas de 400 g (≈19,2 kg de producto); el resto es agua eliminada.
export const BALANCE_EVAPORADA={lechePorCajaL:40,productoKgCaja:19.2,aguaEliminadaPct:0.5};

// Materiales y suministro (maestro de insumos). El stock inicial es sintético; leche cruda no tiene stock propio: vive en los tanques de Huachipa.
export const INSUMOS=[
  {id:'MAT-LECHE',nombre:'Leche cruda',categoria:'Materia prima',unidad:'L',precio:1.70,proveedores:['PRV-ACO-01','PRV-LEC-02'],minimoCompra:2000,maxSuministro:9000,plazoDias:1,vidaUtilDias:1,almacenamiento:'Tanque refrigerado 2–6 °C',usos:['PRD-001','PRD-002','PRD-003'],inspeccionMin:60,stock:0,reorden:0,loteCompra:0},
  {id:'MAT-ENV-UHT',nombre:'Envase aséptico UHT 1 L',categoria:'Envase',unidad:'unid',precio:0.40,proveedores:['PRV-ENV-01','PRV-ENV-02'],minimoCompra:2000,maxSuministro:40000,plazoDias:4,vidaUtilDias:720,almacenamiento:'Almacén seco',usos:['PRD-001'],inspeccionMin:30,stock:11000,reorden:8000,loteCompra:12000},
  {id:'MAT-ENV-EVA',nombre:'Lata evaporada 400 g',categoria:'Lata',unidad:'unid',precio:0.55,proveedores:['PRV-ENV-01','PRV-ENV-02'],minimoCompra:4000,maxSuministro:96000,plazoDias:5,vidaUtilDias:720,almacenamiento:'Almacén seco',usos:['PRD-002'],inspeccionMin:30,stock:140000,reorden:15000,loteCompra:48000},
  {id:'MAT-ENV-FRE',nombre:'Botella plástica fresca 1 L',categoria:'Plástico',unidad:'unid',precio:0.30,proveedores:['PRV-ENV-01','PRV-ENV-02'],minimoCompra:2000,maxSuministro:30000,plazoDias:3,vidaUtilDias:540,almacenamiento:'Almacén seco',usos:['PRD-003'],inspeccionMin:30,stock:14000,reorden:2000,loteCompra:8000},
  {id:'MAT-TAP-EVA',nombre:'Tapa de lata 400 g',categoria:'Tapa y sello',unidad:'unid',precio:0.08,proveedores:['PRV-ENV-01','PRV-ENV-02'],minimoCompra:4000,maxSuministro:96000,plazoDias:5,vidaUtilDias:720,almacenamiento:'Almacén seco',usos:['PRD-002'],inspeccionMin:20,stock:120000,reorden:15000,loteCompra:48000},
  {id:'MAT-TAP-FRE',nombre:'Tapa y sello de botella fresca',categoria:'Tapa y sello',unidad:'unid',precio:0.06,proveedores:['PRV-ENV-01','PRV-ENV-02'],minimoCompra:2000,maxSuministro:30000,plazoDias:3,vidaUtilDias:540,almacenamiento:'Almacén seco',usos:['PRD-003'],inspeccionMin:20,stock:12000,reorden:2000,loteCompra:8000},
  {id:'MAT-CAJ-12',nombre:'Caja secundaria 12 × 1 L',categoria:'Caja',unidad:'unid',precio:1.10,proveedores:['PRV-CAJ-01','PRV-CAJ-02'],minimoCompra:200,maxSuministro:3000,plazoDias:3,vidaUtilDias:720,almacenamiento:'Almacén seco',usos:['PRD-001','PRD-003'],inspeccionMin:15,stock:1500,reorden:300,loteCompra:1500},
  {id:'MAT-CAJ-48',nombre:'Caja secundaria 48 latas',categoria:'Caja',unidad:'unid',precio:1.60,proveedores:['PRV-CAJ-01','PRV-CAJ-02'],minimoCompra:100,maxSuministro:1500,plazoDias:3,vidaUtilDias:720,almacenamiento:'Almacén seco',usos:['PRD-002'],inspeccionMin:15,stock:700,reorden:150,loteCompra:800},
  {id:'MAT-ETQ',nombre:'Etiqueta logística',categoria:'Etiqueta',unidad:'unid',precio:0.05,proveedores:['PRV-CAJ-01','PRV-CAJ-02'],minimoCompra:1000,maxSuministro:20000,plazoDias:2,vidaUtilDias:720,almacenamiento:'Almacén seco',usos:['PRD-001','PRD-002','PRD-003'],inspeccionMin:15,stock:3500,reorden:600,loteCompra:4000},
  {id:'MAT-DET-CIP',nombre:'Detergente y desinfectante CIP',categoria:'Limpieza',unidad:'L',precio:6.50,proveedores:['PRV-LIM-01','PRV-LIM-02'],minimoCompra:50,maxSuministro:600,plazoDias:3,vidaUtilDias:365,almacenamiento:'Almacén de químicos',usos:[],inspeccionMin:30,stock:420,reorden:80,loteCompra:300}
];
export const PROVEEDORES_MAESTRO=[
  {id:'PRV-ENV-01',nombre:'Envases Andinos S.A. (ficticio)',tipo:'Envases y latas',estado:'HABILITADO',capacidad:60000,calidad:96,cumplimiento:94,pago:'30 días',disponible:true},
  {id:'PRV-ENV-02',nombre:'Plásticos del Pacífico S.A.C. (ficticio)',tipo:'Envases y latas',estado:'HABILITADO',capacidad:30000,calidad:93,cumplimiento:90,pago:'15 días',disponible:true,sobreprecio:0.12},
  {id:'PRV-CAJ-01',nombre:'Cartones y Etiquetas Lima E.I.R.L. (ficticio)',tipo:'Cajas y etiquetas',estado:'HABILITADO',capacidad:20000,calidad:95,cumplimiento:92,pago:'30 días',disponible:true},
  {id:'PRV-LIM-01',nombre:'Química Sanitaria Perú S.A.C. (ficticio)',tipo:'Limpieza',estado:'HABILITADO',capacidad:800,calidad:97,cumplimiento:95,pago:'30 días',disponible:true},
  {id:'PRV-CAJ-02',nombre:'Cartonera Express S.A.C. (ficticio, proveedor alterno)',tipo:'Cajas y etiquetas',estado:'HABILITADO',capacidad:10000,calidad:92,cumplimiento:88,pago:'Contado',disponible:true,sobreprecio:0.15,plazoExtra:1},
  {id:'PRV-LIM-02',nombre:'Insumos Químicos del Sur E.I.R.L. (ficticio, proveedor alterno)',tipo:'Limpieza',estado:'HABILITADO',capacidad:400,calidad:92,cumplimiento:88,pago:'Contado',disponible:true,sobreprecio:0.2,plazoExtra:1},
  {id:'PRV-ACO-01',nombre:'Centro de acopio Cajamarca Norte (ficticio)',tipo:'Leche',estado:'HABILITADO',capacidad:9000,calidad:95,cumplimiento:96,pago:'7 días',disponible:true},
  {id:'PRV-LEC-02',nombre:'Lácteos del Valle S.A.C. (ficticio, proveedor alterno de leche)',tipo:'Leche',estado:'HABILITADO',capacidad:6000,calidad:92,cumplimiento:88,pago:'Contado',disponible:true,sobreprecio:0.18}
];

// ---------- Familias de activos: referencias de MTBF, MTTR, vida útil y preventivo por horas de funcionamiento ----------
export const FAMILIAS={
  BOMBAS_FILTROS:{nombre:'Bombas y filtros',mtbf:500,mttr:1.5,vida:8,prevHoras:200,prevMin:60},
  ESTANDARIZACION:{nombre:'Estandarización y homogeneización',mtbf:600,mttr:3,vida:10,prevHoras:150,prevMin:120},
  UHT_PAST:{nombre:'Equipos UHT y pasteurización',mtbf:800,mttr:4,vida:15,prevHoras:200,prevMin:240},
  PASTEURIZADOR:{nombre:'Pasteurizadores',mtbf:800,mttr:4,vida:15,prevHoras:200,prevMin:180},
  EVAPORADORES:{nombre:'Evaporadores',mtbf:900,mttr:5,vida:15,prevHoras:250,prevMin:240},
  ESTERILIZADORES:{nombre:'Esterilizadores',mtbf:900,mttr:5,vida:15,prevHoras:200,prevMin:180},
  LLENADORAS:{nombre:'Llenadoras',mtbf:350,mttr:2,vida:10,prevHoras:100,prevMin:120},
  CERRADORAS:{nombre:'Cerradoras y selladoras',mtbf:350,mttr:2,vida:10,prevHoras:100,prevMin:120},
  EMPAQUETADORAS:{nombre:'Empaquetadoras',mtbf:400,mttr:1.5,vida:10,prevHoras:150,prevMin:90},
  CIP:{nombre:'Sistemas CIP',mtbf:650,mttr:2,vida:12,prevHoras:200,prevMin:120},
  REFRIGERACION:{nombre:'Refrigeración',mtbf:700,mttr:4,vida:12,prevHoras:250,prevMin:180},
  SERVICIOS:{nombre:'Servicios industriales',mtbf:1000,mttr:4,vida:15,prevHoras:200,prevMin:180},
  MONTACARGAS:{nombre:'Montacargas',mtbf:500,mttr:3,vida:8,prevHoras:200,prevMin:90}
};

// ---------- Los 18 recursos productivos ----------
// cap: capacidad académica referencial. cajasH: cajas (o cajas equivalentes) por hora que aporta la máquina a cada línea (se deriva de L/h con la receta).
// arranqueMin: minutos desde que arranca la etapa anterior hasta que esta entrega su primer producto. pos/dim: lugar y tamaño en la planta 3D (metros).
// sensores: [nombre, unidad, valor normal, límite de advertencia, límite crítico].
const S=(n,u,v,w,c)=>({nombre:n,unidad:u,base:v,aviso:w,critico:c});
export const RECURSOS_CFG=[
  {id:'M01',nombre:'Recepción y filtración',familia:'BOMBAS_FILTROS',cap:{valor:8000,unidad:'L/h'},modo:'CONTINUA',lineas:['L-UHT','L-EVA','L-FRE'],arranqueMin:{'L-UHT':0,'L-EVA':0,'L-FRE':0},personal:1,pos:[-26,-6],dim:[3.2,2.2,2.4],criticidad:30,costoHora:48,costoReposicion:42000,edad:4,
    condicion:{nombre:'Presión diferencial del filtro',valor:1.1,limite:2.0,unidad:'bar'},sensores:[S('Presión diferencial','bar',1.1,1.6,2),S('Caudal','L/h',6200,7400,8000),S('Temperatura de leche','°C',3.8,5.5,7)]},
  {id:'M02',nombre:'Estandarización',familia:'ESTANDARIZACION',cap:{valor:8000,unidad:'L/h'},modo:'CONTINUA',lineas:['L-UHT','L-EVA','L-FRE'],arranqueMin:{'L-UHT':5,'L-EVA':5,'L-FRE':5},personal:1,pos:[-20,-6],dim:[3.6,2.4,2.8],criticidad:30,costoHora:52,costoReposicion:68000,edad:4,
    condicion:{nombre:'Desviación de grasa',valor:0.12,limite:0.3,unidad:'%'},sensores:[S('Contenido de grasa','%',3.2,3.4,3.6),S('Caudal','L/h',6000,7400,8000),S('Temperatura','°C',4.2,6,8)]},
  {id:'M03',nombre:'Homogeneización compartida',familia:'ESTANDARIZACION',cap:{valor:2000,unidad:'L/h'},modo:'CONTINUA',lineas:['L-UHT','L-FRE'],arranqueMin:{'L-UHT':5,'L-FRE':5},personal:1,pos:[-14,-2],dim:[2.6,2.0,2.6],criticidad:36,costoHora:55,costoReposicion:95000,edad:5,
    condicion:{nombre:'Vibración',valor:2.4,limite:4.5,unidad:'mm/s'},sensores:[S('Presión de homogeneización','bar',180,205,230),S('Vibración','mm/s',2.4,3.6,4.5),S('Caudal','L/h',1500,1850,2000)]},
  {id:'M04',nombre:'Tratamiento UHT',familia:'UHT_PAST',cap:{valor:80,unidad:'cajas equivalentes/h'},modo:'CONTINUA',lineas:['L-UHT'],arranqueMin:{'L-UHT':15},personal:2,pos:[-6,-12],dim:[4.4,2.6,3.2],criticidad:45,costoHora:90,costoReposicion:420000,edad:5,
    condicion:{nombre:'Temperatura de retención',valor:138,limite:150,unidad:'°C'},sensores:[S('Temperatura de retención','°C',138,144,150),S('Presión','bar',4.2,5.2,6),S('Caudal','L/h',990,1180,1280)]},
  {id:'M05',nombre:'Llenado aséptico',familia:'LLENADORAS',cap:{valor:60,unidad:'cajas/h'},modo:'CONTINUA',lineas:['L-UHT'],arranqueMin:{'L-UHT':20},personal:2,pos:[4,-12],dim:[3.4,2.4,2.8],criticidad:45,costoHora:78,costoReposicion:310000,edad:4,
    condicion:{nombre:'Temperatura de sellado',valor:181,limite:190,unidad:'°C'},sensores:[S('Temperatura de sellado','°C',181,186,190),S('Velocidad','envases/min',12,14,15),S('Consumo eléctrico','kW',38,46,52)]},
  {id:'M06',nombre:'Empaquetado UHT',familia:'EMPAQUETADORAS',cap:{valor:80,unidad:'cajas/h'},modo:'CONTINUA',lineas:['L-UHT'],arranqueMin:{'L-UHT':5},personal:2,pos:[13,-12],dim:[3.0,1.8,2.2],criticidad:20,costoHora:42,costoReposicion:120000,edad:3,
    condicion:{nombre:'Desgaste de fajas',valor:44,limite:80,unidad:'%'},sensores:[S('Velocidad','cajas/min',1.0,1.2,1.4),S('Desgaste','%',44,64,80),S('Consumo eléctrico','kW',12,15,18)]},
  {id:'M07',nombre:'Evaporación y pretratamiento',familia:'EVAPORADORES',cap:{valor:120,unidad:'cajas equivalentes/h'},modo:'CONTINUA',lineas:['L-EVA'],arranqueMin:{'L-EVA':20},personal:2,pos:[-6,0],dim:[4.8,3.4,4.6],criticidad:40,costoHora:96,costoReposicion:520000,edad:6,
    condicion:{nombre:'Presión de vacío',valor:60,limite:70,unidad:'kPa'},sensores:[S('Presión de vacío','kPa',60,65,70),S('Temperatura de evaporación','°C',68,74,80),S('Concentración','%',26,28,30)]},
  {id:'M08',nombre:'Homogeneización de concentrado',familia:'ESTANDARIZACION',cap:{valor:120,unidad:'cajas equivalentes/h'},modo:'CONTINUA',lineas:['L-EVA'],arranqueMin:{'L-EVA':10},personal:1,pos:[2,0],dim:[2.6,2.0,2.6],criticidad:24,costoHora:50,costoReposicion:88000,edad:6,
    condicion:{nombre:'Vibración',valor:3.1,limite:4.5,unidad:'mm/s'},sensores:[S('Presión de homogeneización','bar',200,225,250),S('Vibración','mm/s',3.1,3.9,4.5),S('Caudal','L/h',900,1100,1200)]},
  {id:'M09',nombre:'Llenado y cerrado de latas',familia:'CERRADORAS',cap:{valor:90,unidad:'cajas/h'},modo:'CONTINUA',lineas:['L-EVA'],arranqueMin:{'L-EVA':10},personal:2,pos:[10,0],dim:[3.6,2.2,2.6],criticidad:45,costoHora:80,costoReposicion:340000,edad:5,
    condicion:{nombre:'Desgaste de cierre',valor:68,limite:80,unidad:'%'},sensores:[S('Desgaste de cierre','%',68,74,80),S('Velocidad','latas/min',68,76,82),S('Consumo eléctrico','kW',34,42,48)]},
  {id:'M10',nombre:'Esterilización de latas',familia:'ESTERILIZADORES',cap:{valor:90,unidad:'cajas por ciclo de 60 min'},modo:'LOTES',cargaCajas:90,cicloMin:60,lineas:['L-EVA'],arranqueMin:{'L-EVA':60},personal:2,pos:[19,0],dim:[4.2,2.8,3.4],criticidad:30,costoHora:88,costoReposicion:360000,edad:6,
    condicion:{nombre:'Temperatura',valor:108,limite:125,unidad:'°C'},sensores:[S('Temperatura','°C',108,118,125),S('Presión de autoclave','bar',1.6,2.1,2.4),S('Duración del ciclo','min',60,66,72)]},
  {id:'M11',nombre:'Enfriamiento y empaquetado',familia:'EMPAQUETADORAS',cap:{valor:120,unidad:'cajas/h'},modo:'CONTINUA',lineas:['L-EVA'],arranqueMin:{'L-EVA':10},personal:2,pos:[28,0],dim:[3.6,1.8,2.2],criticidad:20,costoHora:44,costoReposicion:125000,edad:4,
    condicion:{nombre:'Desgaste de fajas',valor:40,limite:80,unidad:'%'},sensores:[S('Temperatura de enfriamiento','°C',34,40,45),S('Velocidad','cajas/min',1.4,1.8,2.0),S('Consumo eléctrico','kW',14,17,20)]},
  {id:'M12',nombre:'Pasteurización',familia:'PASTEURIZADOR',cap:{valor:60,unidad:'cajas equivalentes/h'},modo:'CONTINUA',lineas:['L-FRE'],arranqueMin:{'L-FRE':10},personal:1,pos:[-6,12],dim:[3.6,2.4,3.0],criticidad:36,costoHora:70,costoReposicion:260000,edad:3,
    condicion:{nombre:'Temperatura',valor:66,limite:80,unidad:'°C'},sensores:[S('Temperatura de pasteurización','°C',72,75,78),S('Caudal','L/h',700,820,880),S('Presión','bar',2.2,2.8,3.2)]},
  {id:'M13',nombre:'Enfriamiento de leche fresca',familia:'REFRIGERACION',cap:{valor:60,unidad:'cajas equivalentes/h'},modo:'CONTINUA',lineas:['L-FRE'],arranqueMin:{'L-FRE':5},personal:1,pos:[2,12],dim:[3.0,2.2,2.6],criticidad:30,costoHora:46,costoReposicion:130000,edad:3,
    condicion:{nombre:'Temperatura de salida',valor:4.2,limite:7,unidad:'°C'},sensores:[S('Temperatura de salida','°C',4.2,5.6,7),S('Caudal','L/h',700,820,880),S('Consumo eléctrico','kW',16,20,24)]},
  {id:'M14',nombre:'Llenado de leche fresca',familia:'LLENADORAS',cap:{valor:40,unidad:'cajas/h'},modo:'CONTINUA',lineas:['L-FRE'],arranqueMin:{'L-FRE':5},personal:2,pos:[10,12],dim:[3.0,2.2,2.6],criticidad:36,costoHora:60,costoReposicion:190000,edad:3,
    condicion:{nombre:'Desgaste de boquillas',valor:38,limite:80,unidad:'%'},sensores:[S('Desgaste de boquillas','%',38,62,80),S('Velocidad','botellas/min',8,9.5,10.5),S('Consumo eléctrico','kW',22,27,32)]},
  {id:'M15',nombre:'Empaquetado de leche fresca',familia:'EMPAQUETADORAS',cap:{valor:60,unidad:'cajas/h'},modo:'CONTINUA',lineas:['L-FRE'],arranqueMin:{'L-FRE':5},personal:2,pos:[18,12],dim:[3.0,1.8,2.2],criticidad:18,costoHora:40,costoReposicion:110000,edad:3,
    condicion:{nombre:'Desgaste de fajas',valor:36,limite:80,unidad:'%'},sensores:[S('Velocidad','cajas/min',0.7,0.9,1.0),S('Desgaste','%',36,62,80),S('Consumo eléctrico','kW',10,13,16)]},
  {id:'M16',nombre:'Sistema CIP',familia:'CIP',cap:{valor:1,unidad:'limpieza simultánea'},modo:'SERVICIO',lineas:['L-UHT','L-EVA','L-FRE'],arranqueMin:{},personal:1,pos:[-24,-18],dim:[4.0,2.4,2.8],criticidad:36,costoHora:35,costoReposicion:150000,edad:5,
    condicion:{nombre:'Conductividad de la solución',valor:2.1,limite:3.5,unidad:'mS/cm'},sensores:[S('Conductividad','mS/cm',2.1,2.9,3.5),S('Temperatura de solución','°C',75,70,60),S('Caudal','L/h',3200,3800,4200)]},
  {id:'M17',nombre:'Vapor y servicios industriales',familia:'SERVICIOS',cap:{valor:3,unidad:'líneas atendidas a la vez'},modo:'SERVICIO',lineas:['L-UHT','L-EVA','L-FRE'],arranqueMin:{},personal:1,pos:[-14,-18],dim:[5.0,3.0,3.4],criticidad:40,costoHora:65,costoReposicion:480000,edad:7,
    condicion:{nombre:'Presión de vapor',valor:8.2,limite:10,unidad:'bar'},sensores:[S('Presión de vapor','bar',8.2,9.2,10),S('Temperatura de agua de caldera','°C',92,98,104),S('Consumo de combustible','m³/h',34,42,48)]},
  {id:'M18',nombre:'Refrigeración industrial',familia:'REFRIGERACION',cap:{valor:2,unidad:'circuitos de frío'},modo:'SERVICIO',lineas:['L-FRE','L-UHT'],arranqueMin:{},personal:1,pos:[-4,-18],dim:[4.4,2.6,3.0],criticidad:36,costoHora:58,costoReposicion:300000,edad:6,
    condicion:{nombre:'Temperatura del circuito',valor:-4,limite:0,unidad:'°C'},sensores:[S('Temperatura del circuito','°C',-4,-2,0),S('Presión de succión','bar',2.6,3.2,3.6),S('Consumo eléctrico','kW',44,52,60)]}
];
export const NOMBRE_LINEA={'L-UHT':'Línea UHT','L-EVA':'Línea evaporada','L-FRE':'Línea fresca'};
// Ruta de cada línea, en orden. Los servicios (CIP, vapor, refrigeración) no son etapas: se usan de forma transversal.
export const RUTAS={
  'L-UHT':{producto:'PRD-001',etapas:['M01','M02','M03','M04','M05','M06'],servicios:['M16','M17','M18'],intermedios:['TQ-UHT-ASEP'],cipMin:45},
  'L-EVA':{producto:'PRD-002',etapas:['M01','M02','M07','M08','M09','M10','M11'],servicios:['M16','M17'],intermedios:['TQ-EVA-CONC'],cipMin:60},
  'L-FRE':{producto:'PRD-003',etapas:['M01','M02','M03','M12','M13','M14','M15'],servicios:['M16','M17','M18'],intermedios:['TQ-FRE-PAST'],cipMin:30}
};
export const TANQUES_INTERMEDIOS=[
  {id:'TQ-UHT-ASEP',nombre:'Tanque aséptico UHT',capacidadL:2500,entre:['M04','M05'],linea:'L-UHT',pos:[-1,-12]},
  {id:'TQ-EVA-CONC',nombre:'Tanque de concentrado',capacidadL:2200,entre:['M07','M08'],linea:'L-EVA',pos:[-2,0]},
  {id:'TQ-FRE-PAST',nombre:'Tanque de leche pasteurizada',capacidadL:2000,entre:['M13','M14'],linea:'L-FRE',pos:[6,12]}
];
export const SERVICIOS={vapor:{M17:3},refrigeracion:{M18:2}};
// Turnos: 06:00–14:00 ordinario; 14:00–22:00 adicional (se abre solo si hay personal y la demanda lo justifica).
export const TURNOS={ordinario:[360,840],adicional:[840,1320]};

// ---------- Cálculo de la capacidad de línea a partir de sus máquinas ----------
const porId=Object.fromEntries(RECURSOS_CFG.map(r=>[r.id,r]));
export const recursoCfg=id=>porId[id];
const lPorCaja=prod=>RECETAS[prod].componentes.find(c=>c.material==='MAT-LECHE').porCaja;
// Cajas por hora que una máquina permite en una línea: las de L/h se convierten con la receta; las de lotes, carga ÷ ciclo.
export function cajasHora(id,linea){
  const r=porId[id],prod=RUTAS[linea]?.producto;
  if(!r||!prod||!r.lineas.includes(linea))return null;
  if(r.modo==='SERVICIO')return null;
  if(r.modo==='LOTES')return r.cargaCajas/(r.cicloMin/60);
  if(r.cap.unidad==='L/h')return r.cap.valor/lPorCaja(prod);
  return r.cap.valor;
}
export function cuelloDeLinea(linea){
  let m=null;
  for(const id of RUTAS[linea].etapas){const v=cajasHora(id,linea);if(v!==null&&(m===null||v<m.v))m={id,v};}
  return {maquina:m.id,cajasHora:Math.round(m.v*100)/100};
}
export const velocidadLinea=linea=>cuelloDeLinea(linea).cajasHora;
export const arranqueLineaMin=linea=>RUTAS[linea].etapas.reduce((t,id)=>t+(porId[id].arranqueMin[linea]||0),0);
export const recursosDeLinea=linea=>[...RUTAS[linea].etapas,...RUTAS[linea].servicios];
export const lineasQueUsan=id=>Object.keys(RUTAS).filter(l=>recursosDeLinea(l).includes(id));

// ---------- Calidad ----------
export const CALIDAD_INSUMOS={
  // Minutos de inspección al recibir cada categoría. En condiciones normales se aceptan solos; Producción no usa material pendiente de evaluación.
  porCategoria:{'Materia prima':60,'Envase':30,'Lata':30,'Plástico':30,'Tapa y sello':20,'Caja':15,'Etiqueta':15,'Limpieza':30,'Ingrediente':30},
  aceptacionNormal:1
};
// Liberar una máquina por calidad: 1 h sin limpieza; con limpieza 2 h (3 h en los equipos grandes: UHT, evaporadores y esterilizadores).
export const SANITARIA={revisionInicialMin:30,limpiezaAdicionalMin:60,verificacionFinalMin:30,cipMin:{'M16':60},porFamilia:{UHT_PAST:120,EVAPORADORES:120,ESTERILIZADORES:120}};

// ---------- Mantenimiento ----------
// Correctivos: severidad, probabilidad de elegirla al simular, duración de reparación (horas) y de diagnóstico (min).
export const SEVERIDADES=[
  {id:'LEVE',prob:0.50,horas:[1,1.5],diagnosticoMin:15},
  {id:'MODERADA',prob:0.35,horas:[1.5,3],diagnosticoMin:30},
  {id:'GRAVE',prob:0.14,horas:[3,4.5],diagnosticoMin:45},
  {id:'CRITICA',prob:0.01,horas:[4.5,5],diagnosticoMin:60}
];
export const gravedadDeHoras=h=>h<=1.5?'LEVE':h<=3?'MODERADA':h<=4.5?'GRAVE':'CRITICA';
// Estados de condición por sensor: normal → advertencia → crítico. Un sensor en crítico abre una orden por condición; nunca hay una falla espontánea.
export const CONDICION={advertenciaDesde:0.85,criticoDesde:1.0,revisionHoras:24};
// Política de deterioro (referencia: MTBF/MTTR de la familia). Las fallas repetitivas se miran en 200 horas de funcionamiento.
export const DETERIORO={
  mtbf:{normal:0.8,aviso:0.6},mttr:{normal:1.25,aviso:1.75},disponibilidad:{normal:95,aviso:85},rendimiento:{normal:90,aviso:80},repetitivas:{normal:1,aviso:2},
  costoCorrectivo:{normal:0.2,aviso:0.4},ventanaDias:90,horasMinimas:200,reparacionesMinimas:3,ventanaRepetitivasHoras:200,evaluacionesCriticasSeguidas:2,reparacionSobreReposicion:0.6
};
export const REEMPLAZO={horizonteAnios:5,tasaDescuento:0.10,instalacionPct:0.08,pruebasPct:0.02,valorResidualPct:0.1,plazoEntregaDias:30,presupuestoInversion:600000,liquidezMinima:100000,costoParadaHora:1200};
// Gestión de activos (EAM): costos, técnicos y repuestos. Todo es académico y se puede cambiar aquí sin tocar el motor.
export const MANT_CFG={
  tecnicosInternos:2,tecnicoHora:45,pruebasTecnicasMin:30,
  kitPreventivoPct:0.008,                                          // costo del kit de un preventivo, como parte del costo de reposición
  repuestoPct:{LEVE:0.004,MODERADA:0.03,GRAVE:0.12,CRITICA:0.25},     // costo del repuesto de un correctivo
  tecnicosPorGravedad:{LEVE:1,MODERADA:1,GRAVE:2,CRITICA:3},
  repuestoEspecial:['GRAVE','CRITICA'],                              // sin stock propio: Abastecimiento lo consigue
  stockRepuestos:2,reacondicionadoH:72,                                                // kits por familia para fallas leves y moderadas
  sinContactoConProducto:['M17','M18'],                              // no requieren liberación sanitaria
  autoMax:150000,                                                   // gasto automático máximo en recursos externos por orden
  componentes:{BOMBAS_FILTROS:['Rodamiento','Sello','Filtro'],ESTANDARIZACION:['Pistón','Válvula','Rodamiento'],UHT_PAST:['Intercambiador','Sensor de temperatura','Válvula de desvío'],
    PASTEURIZADOR:['Placa del intercambiador','Sensor de temperatura','Bomba'],EVAPORADORES:['Bomba de vacío','Intercambiador','Sensor de nivel'],ESTERILIZADORES:['Válvula de vapor','Sello de puerta','Sensor de presión'],
    LLENADORAS:['Cabezal de llenado','Sellador','Sensor'],CERRADORAS:['Cabezal de cierre','Rodillo','Sensor'],EMPAQUETADORAS:['Faja','Motor','Sensor'],CIP:['Bomba de solución','Válvula','Sensor de conductividad'],
    REFRIGERACION:['Compresor','Válvula de expansión','Sensor de temperatura'],SERVICIOS:['Quemador','Bomba de alimentación','Válvula de seguridad'],MONTACARGAS:['Mástil','Batería','Frenos']},
  alquilerDiaPct:0.004,                                            // alquiler de respaldo: parte diaria del costo de reposición
  ofertas:[{id:'A',marca:'Modelo estándar (ficticio)',precioPct:1,plazoDias:30},{id:'B',marca:'Modelo de entrega rápida (ficticio)',precioPct:1.12,plazoDias:18}],
  instalacionHoras:12,retiroPct:0.15,                                // instalación y venta del equipo anterior (parte de su valor)
  horasAnioUso:2000,evaluacionDias:7
};
export const VEHICULOS_MANT={preventivoKm:10000,preventivoHoras:250,preventivoDias:90,horasPrevMin:180};
// Mantenimiento de vehículos (camiones, cisternas y recolectores). Todo es académico y se cambia aquí sin tocar el motor.
export const VEH_CFG={
  mecanicos:1,                                      // un solo preventivo de flota a la vez
  horizonteDias:10,                                 // hasta cuántos días adelante se busca una ventana libre
  aviso:{kmPct:0.1,horas:25,dias:10},               // se programa el preventivo cuando falta menos de esto para su límite
  componentes:{frenos:{etiqueta:'Frenos',limiteKm:30000},neumaticos:{etiqueta:'Neumáticos',limiteKm:40000},frio:{etiqueta:'Sistema frigorífico',limiteH:1800}},
  advertenciaDesde:0.85,criticoDesde:1.0,
  horasAnio:1500,vidaAnios:10,costoParadaHora:{CAMION:150,CISTERNA:220,RECOLECTOR:90},
  mttrH:{CAMION:6,CISTERNA:6,RECOLECTOR:4},mtbfH:{CAMION:520,CISTERNA:480,RECOLECTOR:450},
  factorReparacion:{LEVE:0.15,MODERADA:0.6,GRAVE:1.4,CRITICA:3},   // sobre el MTTR de referencia
  sanitaria:{CISTERNA:true,RECOLECTOR:true,CAMION_FRIO:true},     // lo que toca la leche o el producto refrigerado pasa por liberación de Calidad
  ventanaPreventiva:{CAMION:[360,1200],CISTERNA:[720,1200],RECOLECTOR:[600,1200]},   // min del día en que se puede iniciar y terminar
  kmDia:{CAMION:90,CISTERNA:160,RECOLECTOR:50},
  cisternaTemporal:{movilizacionMin:120},
  // Datos de los vehículos propios que no están en TMS ni en Acopio: costo de reposición, edad y arranque del contador.
  semilla:{
    'CAM-001':{reposicion:95000},'CAM-002':{reposicion:110000},'CAM-003':{reposicion:180000},'CAM-004':{reposicion:145000},'CAM-005':{reposicion:230000},
    'CIS-01':{reposicion:140000,anio:2021,km0:52400,h0:1180,rendKmL:4.2,desdePrevKm:4200},'CIS-02':{reposicion:140000,anio:2022,km0:31800,h0:760,rendKmL:4.2,desdePrevKm:7100},
    'REC-01':{reposicion:68000,anio:2022,km0:36900,h0:900,rendKmL:9,desdePrevKm:3500},'REC-02':{reposicion:68000,anio:2023,km0:18200,h0:430,rendKmL:9,desdePrevKm:6200}
  },
  kmRecojo:16,horasRecojo:0.9
};

// ---------- Acopio de leche cruda ----------
export const ACOPIO={
  ventana:[240,540],                                 // 04:00 a 09:00
  inspeccionPlantaMin:60,permanenciaMaxH:24,tempMaxC:6,
  // Los tanques se redimensionaron de ~3 000 a 6 000 L: con dos cisternas de 3 000 L y dos viajes diarios llegan hasta 12 000 L por día.
  tanques:[{id:'TQ-LC-1',nombre:'Tanque de leche cruda 1',capacidadL:6000,pos:[-34,-4]},{id:'TQ-LC-2',nombre:'Tanque de leche cruda 2',capacidadL:6000,pos:[-34,4]}],
  centros:[
    {id:'CA-01',nombre:'Centro de acopio Lurín',punto:[-12.275,-76.865],capacidadRecepcionL:6000,almacenamientoL:5000,temperatura:3.6,horario:[240,480],vehiculos:['REC-01']},
    {id:'CA-02',nombre:'Centro de acopio Huaral',punto:[-11.495,-77.205],capacidadRecepcionL:5000,almacenamientoL:4500,temperatura:3.9,horario:[240,480],vehiculos:['REC-02']}
  ],
  ganaderos:[
    {id:'GAN-01',nombre:'Fundo La Esperanza',centro:'CA-01',capacidadDiariaL:2600,precio:1.62,recojo:'04:15',punto:[-12.31,-76.84],contrato:'Contrato anual, mínimo 600 L/día'},
    {id:'GAN-02',nombre:'Establo Santa Rosa',centro:'CA-01',capacidadDiariaL:2200,precio:1.60,recojo:'04:35',punto:[-12.29,-76.88],contrato:'Contrato anual, mínimo 500 L/día'},
    {id:'GAN-03',nombre:'Hacienda Los Álamos',centro:'CA-01',capacidadDiariaL:1800,precio:1.64,recojo:'04:55',punto:[-12.26,-76.89],contrato:'Contrato semestral, mínimo 600 L/día'},
    {id:'GAN-04',nombre:'Granja El Mirador',centro:'CA-02',capacidadDiariaL:2500,precio:1.58,recojo:'04:15',punto:[-11.47,-77.18],contrato:'Contrato anual, mínimo 850 L/día'},
    {id:'GAN-05',nombre:'Fundo San Isidro',centro:'CA-02',capacidadDiariaL:2100,precio:1.61,recojo:'04:35',punto:[-11.52,-77.22],contrato:'Contrato anual, mínimo 700 L/día'},
    {id:'GAN-06',nombre:'Establo Las Palmeras',centro:'CA-02',capacidadDiariaL:1700,precio:1.66,recojo:'04:55',punto:[-11.50,-77.19],contrato:'Contrato semestral, mínimo 500 L/día'}
  ],
  recolectores:[
    {id:'REC-01',nombre:'Recolector 1 (camioneta isotérmica)',centro:'CA-01',capacidadL:2500,costoKm:1.9},
    {id:'REC-02',nombre:'Recolector 2 (camioneta isotérmica)',centro:'CA-02',capacidadL:2500,costoKm:1.9}
  ],
  cisternas:[
    {id:'CIS-01',nombre:'Cisterna isotérmica 1',capacidadL:3000,pesoMaxKg:9500,costoKm:3.4,centro:'CA-01',dim:[5.4,2.1,2.3]},
    {id:'CIS-02',nombre:'Cisterna isotérmica 2',capacidadL:3000,pesoMaxKg:9500,costoKm:3.4,centro:'CA-02',dim:[5.4,2.1,2.3]}
  ],
  conductores:[{id:'COA-01',nombre:'Conductor de acopio 1',turno:[210,600]},{id:'COA-02',nombre:'Conductor de acopio 2',turno:[210,600]},{id:'COA-03',nombre:'Conductor de acopio 3',turno:[210,600]},{id:'COA-04',nombre:'Conductor de acopio 4',turno:[210,600]}],
  // Margen sobre la leche que piden las órdenes (merma técnica y variación diaria de los ganaderos); un ganadero entrega entre 95 y 100 % de lo pedido y 2 % de los días no entrega.
  margen:1.1,factorMin:0.95,probNoEntrega:0.02,
  viajesPorCisternaDia:2,velocidadKmh:55,distanciaKm:{'CA-01':38,'CA-02':62}
};

// ---------- Capacidad externa de respaldo ----------
export const EXTERNOS={
  tecnicos:[{id:'EXT-TEC-01',nombre:'Servicio técnico Andino (técnicos)',tipo:'TECNICO',capacidad:2,movilizacionMin:90,tarifaHora:85},{id:'EXT-TEC-02',nombre:'Mantenimiento Industrial Lima (técnicos)',tipo:'TECNICO',capacidad:3,movilizacionMin:150,tarifaHora:70},{id:'EXT-TEC-03',nombre:'Frío y Vapor S.A.C. (especialistas)',tipo:'TECNICO',capacidad:1,movilizacionMin:240,tarifaHora:120}],
  produccion:[
    {id:'EXT-PRO-01',nombre:'Maquila UHT Callao (ficticio)',producto:'PRD-001',capacidadDia:150,tarifaCaja:60,movilizacionH:8,calidad:'Auditoría de proveedor vigente'},
    {id:'EXT-PRO-02',nombre:'Maquila de evaporada Ate (ficticio)',producto:'PRD-002',capacidadDia:150,tarifaCaja:150,movilizacionH:12,calidad:'Auditoría de proveedor vigente'},
    {id:'EXT-PRO-03',nombre:'Maquila de fresca Lurín (ficticio)',producto:'PRD-003',capacidadDia:80,tarifaCaja:45,movilizacionH:6,calidad:'Auditoría de proveedor vigente'}
  ],
  repuestos:{plazoH:24,costoPct:0.04},operadores:{tarifaTurno:120,movilizacionMin:120,capacidad:4},transporte:{tarifaViaje:420,capacidad:2}
};
// Si una política necesita el valor, lo lee de aquí: no hay constantes repartidas por otros archivos.
export const PLANIFICACION={horizonteDemandaDias:56,ventanaMovil:[0.5,0.3,0.2],suavizadoAlfa:0.4,stockSeguridadDias:2,coberturaObjetivoDias:4,propuestaVigenciaHoras:48,ampliarTurnoMax:1,maxLotesPorReasignacion:6,
  // Parámetros iniciales de demanda: ESTIMACIONES ACADÉMICAS (cajas por día hábil). No son ventas históricas; se reemplazan por lo observado a medida que hay pedidos reales.
  demandaAcademica:{'PRD-001':60,'PRD-002':30,'PRD-003':40},
  cantidadMinima:{'PRD-001':120,'PRD-002':60,'PRD-003':80},multiploLote:10,horizonteHabitualDias:14,
  // Tramo adicional de la jornada: 14:00–22:00, solo si hay personal habilitado (turno adicional) y servicios.
  horasTurno:8,horasAdicionalMax:8};

// ---------- Personal de planta ----------
// Operarios por turno (el turno adicional es más corto) y litros de detergente que usa cada limpieza CIP. Si falta personal se contratan operarios externos.
export const PERSONAL_CFG={turnoOrdinario:30,turnoAdicional:20,cipDetergenteL:{'L-UHT':12,'L-EVA':14,'L-FRE':8},paradasPreventivasPorDia:2};
