// A5 TMS: parámetros académicos y datos maestros. Todo es sintético y configurable: no son datos de Gloria ni cotizaciones reales.
// Los tiempos, tarifas y umbrales de este archivo son los de la especificación; los demás (dimensiones, consumos) son supuestos coherentes con las capacidades.

export const TMS_CFG={
  tiempos:{inspeccion:10,muelle:10,cargaPalletsPorH:12,descargaCajasPorHoraTrabajador:120,descargaPalletsPorH:12,registroCliente:5,verificacionPOD:5,limpieza:15,registroSalida:5,reaprovisionar:12},
  telemetriaMin:10,                       // intervalo del registro de telemetría (min simulados)
  jornada:{desde:6*60,hasta:20*60},       // horas en que el TMS programa viajes (min del día)
  auxiliares:{sinAuxHasta:50,unoHasta:200},
  pallet:{largo:1.2,ancho:0.8,alto:1.5},   // europallet cargado, una sola capa
  frescaTemp:{min:2,max:4,objetivo:3},
  combustible:{precioL:4.6,reservaPct:0.15},
  costos:{conductorH:16,auxiliarH:10,refrigeracionLH:1.4,peajeKm:0.0},
  // Regla académica de Calidad para la cadena de frío en tránsito (no son probabilidades de máquinas de producción).
  calidadTermica:{retenerSobre:6,retenerMinSobre4:60,alertaMinSobre4:30},
  tiempoAmbiente:{base:24,amplitud:4},
  semaforo:{medio:1.25,alto:1.6},          // factor de tiempo de viaje: bajo < 1.25 ≤ medio < 1.6 ≤ alto
  lluvia:{factor:1.25},
  frecuenciaRecalculoMin:10
};

// Carga de cada producto (cajas por pallet y condición) la define el WMS/ERP; aquí solo se consulta.
export const PALLET_CAJAS={'PRD-001':60,'PRD-002':80,'PRD-003':40};

const doc=(a)=>({soat:`SOAT-${a}`,revisionTecnica:`RT-${a}`,tarjeta:`TC-${a}`,vigencia:'2027-06-30'});

// Maestro de vehículos (§2.1). `kg`, `m3`, `frio` y `nombre` se conservan como alias para el resto del sistema.
const veh=(v)=>({propiedad:'PROPIO',temporal:false,activo:true,estado:'DISPONIBLE',ubicacion:'PLANTA',asientos:2,equipamiento:['TRANSPALETA','RAMPA'],
  productosCompatibles:v.compartimentos.some(c=>c.tipo==='REFRIGERADO')?['PRD-001','PRD-002','PRD-003']:['PRD-001','PRD-002'],mantenimiento:{ultimoKm:v.km-3200,intervaloKm:10000,calendario:[]},docs:doc(v.placa),...v,
  kg:v.cargaUtil,m3:v.volumen,frio:v.compartimentos.some(c=>c.tipo==='REFRIGERADO'),nombre:v.tipo,conductor:null});

export const VEHICULOS_TMS=[
  veh({id:'CAM-001',placa:'GLO-101',marca:'Hyundai',modelo:'H350 Furgón',anio:2022,tipo:'Furgón seco ligero',cargaUtil:1500,tara:2600,pbv:4600,volumen:8,pallets:3,
    dimExt:{l:4.2,a:1.9,h:2.4},dimInt:{l:3.0,a:1.6,h:1.6},categoria:'A-IIa',competencia:'SECO',km:48200,
    compartimentos:[{id:'SECO',tipo:'SECO',kg:1500,m3:8,pallets:3,dim:{l:3.0,a:1.6,h:1.6},temp:null}],combustible:{tanqueL:75,rendKmL:10.5,nivelL:60},
    costos:{km:0.7,hora:9,fijoViaje:12},mtbfH:620,mttrH:5,ejes:{distancia:2.1,delantero:0.38}}),
  veh({id:'CAM-002',placa:'GLO-102',marca:'Isuzu',modelo:'NKR Furgón',anio:2021,tipo:'Furgón seco ligero',cargaUtil:3000,tara:3400,pbv:6500,volumen:14,pallets:6,
    dimExt:{l:5.6,a:2.1,h:2.9},dimInt:{l:4.4,a:1.9,h:1.7},categoria:'A-IIa',competencia:'SECO',km:71500,
    compartimentos:[{id:'SECO',tipo:'SECO',kg:3000,m3:14,pallets:6,dim:{l:4.4,a:1.9,h:1.7},temp:null}],combustible:{tanqueL:100,rendKmL:8.5,nivelL:80},
    costos:{km:0.9,hora:11,fijoViaje:15},mtbfH:540,mttrH:6,ejes:{distancia:3.4,delantero:0.36}}),
  veh({id:'CAM-003',placa:'GLO-103',marca:'Hino',modelo:'FC Furgón',anio:2020,tipo:'Furgón seco mediano',cargaUtil:8000,tara:5500,pbv:14000,volumen:32,pallets:14,
    dimExt:{l:7.6,a:2.5,h:3.4},dimInt:{l:6.2,a:2.25,h:2.35},categoria:'A-IIb',competencia:'SECO',km:112400,asientos:3,
    compartimentos:[{id:'SECO',tipo:'SECO',kg:8000,m3:32,pallets:14,dim:{l:6.2,a:2.25,h:2.35},temp:null}],combustible:{tanqueL:200,rendKmL:5.5,nivelL:150},
    costos:{km:1.3,hora:14,fijoViaje:25},mtbfH:480,mttrH:8,ejes:{distancia:4.4,delantero:0.34}}),
  veh({id:'CAM-004',placa:'GLO-104',marca:'Isuzu',modelo:'NMR Refrigerado',anio:2022,tipo:'Refrigerado ligero',cargaUtil:3000,tara:3800,pbv:7000,volumen:14,pallets:6,
    dimExt:{l:5.8,a:2.1,h:3.0},dimInt:{l:4.4,a:1.9,h:1.7},categoria:'A-IIa',competencia:'FRIO',km:39800,
    compartimentos:[{id:'FRIO',tipo:'REFRIGERADO',kg:3000,m3:14,pallets:6,dim:{l:4.4,a:1.9,h:1.7},temp:{min:2,max:4,objetivo:3}}],combustible:{tanqueL:100,rendKmL:7.5,nivelL:75},
    costos:{km:1.1,hora:13,fijoViaje:20},mtbfH:500,mttrH:7,ejes:{distancia:3.5,delantero:0.36},equipamiento:['TRANSPALETA','RAMPA','GRUPO_FRIO']}),
  veh({id:'CAM-005',placa:'GLO-105',marca:'Hino',modelo:'FC Multitemperatura',anio:2023,tipo:'Multitemperatura mediano',cargaUtil:8000,tara:6400,pbv:14500,volumen:32,pallets:14,
    dimExt:{l:7.8,a:2.55,h:3.5},dimInt:{l:6.2,a:2.25,h:2.35},categoria:'A-IIb',competencia:'MULTITEMP',km:21300,asientos:3,
    compartimentos:[
      {id:'SECO',tipo:'SECO',kg:4800,m3:19,pallets:8,dim:{l:3.6,a:2.25,h:2.35},temp:null,desde:0},
      {id:'FRIO',tipo:'REFRIGERADO',kg:3200,m3:13,pallets:6,dim:{l:2.6,a:2.25,h:2.35},temp:{min:2,max:4,objetivo:3},desde:3.6}],
    combustible:{tanqueL:200,rendKmL:4.8,nivelL:160},costos:{km:1.6,hora:16,fijoViaje:30},mtbfH:520,mttrH:9,ejes:{distancia:4.5,delantero:0.35},equipamiento:['TRANSPALETA','RAMPA','GRUPO_FRIO','MAMPARA']})
];

// Conductores y auxiliares (§2.4, §2.5): horarios académicos, no jornadas reales.
export const CONDUCTORES_TMS=[
  {id:'CHO-001',nombre:'Carlos Mendoza Rojas',desde:8*60,hasta:12*60,licencia:'Q40218761',categoria:'A-IIb',competencias:['SECO','FRIO'],costoH:18},
  {id:'CHO-002',nombre:'Luis Paredes Quispe',desde:8*60+30,hasta:13*60,licencia:'Q40391225',categoria:'A-IIa',competencias:['SECO'],costoH:15},
  {id:'CHO-003',nombre:'Jorge Salazar Díaz',desde:9*60,hasta:12*60,licencia:'Q40552310',categoria:'A-IIb',competencias:['SECO','FRIO'],costoH:18},
  {id:'CHO-004',nombre:'Miguel Ríos Alarcón',desde:10*60,hasta:16*60,licencia:'Q40127744',categoria:'A-IIb',competencias:['SECO','FRIO','MULTITEMP'],costoH:20},
  {id:'CHO-005',nombre:'Raúl Cárdenas Vega',desde:12*60,hasta:17*60,licencia:'Q40618093',categoria:'A-IIa',competencias:['SECO','FRIO'],costoH:15}
].map(c=>({tipo:'CONDUCTOR',propiedad:'PROPIO',temporal:false,activo:true,estado:'DISPONIBLE',ubicacion:'PLANTA',vigenciaLicencia:'2028-03-31',descansoMin:0,ausencias:[],...c}));
export const AUXILIARES_TMS=[
  {id:'AUX-001',nombre:'Pedro Huamán Soto',desde:8*60,hasta:13*60,competencias:['CARGA','DESCARGA','VERIFICACION'],respaldoConductor:false,costoH:10},
  {id:'AUX-002',nombre:'Ana Gutiérrez Lara',desde:9*60,hasta:15*60,competencias:['CARGA','DESCARGA','PALLETS'],respaldoConductor:false,costoH:10},
  {id:'AUX-003',nombre:'Diego Torres Ayala',desde:11*60,hasta:17*60,competencias:['CARGA','DESCARGA','CONDUCCION_RESPALDO'],respaldoConductor:true,categoria:'A-IIa',licencia:'Q40771550',costoH:11}
].map(a=>({tipo:'AUXILIAR',propiedad:'PROPIO',temporal:false,activo:true,estado:'DISPONIBLE',ubicacion:'PLANTA',ausencias:[],...a}));

// Cartera simulada de proveedores de transporte (§11): cada uno con servicios, unidades por día y tiempos de movilización.
export const PROVEEDORES_TMS=[
  {id:'PRV-TR1',nombre:'TransAndes Logística (simulado)',cobertura:{SECO_3T:2,SECO_8T:1,FRIO_3T:1,FRIO_8T:0},conductores:3,auxiliares:3,movilizacionMin:{SECO:120,FRIO:180,CONDUCTOR:60,AUXILIAR:45},descuentoPct:0},
  {id:'PRV-TR2',nombre:'Fríos del Centro S.A.C. (simulado)',cobertura:{SECO_3T:0,SECO_8T:1,FRIO_3T:2,FRIO_8T:1},conductores:2,auxiliares:2,movilizacionMin:{SECO:150,FRIO:180,CONDUCTOR:75,AUXILIAR:60},descuentoPct:0},
  {id:'PRV-TR3',nombre:'Servicios Rímac Carga (simulado)',cobertura:{SECO_3T:1,SECO_8T:2,FRIO_3T:0,FRIO_8T:0},conductores:2,auxiliares:4,movilizacionMin:{SECO:120,FRIO:180,CONDUCTOR:60,AUXILIAR:30},descuentoPct:0}
];
// Tarifas externas (§11.3, sin IGV). La base cubre 4 h y 60 km; el exceso se factura aparte con tarifas configurables (supuesto académico).
export const TARIFAS_TMS=[
  {id:'EXT_SECO_3T',nombre:'Furgón seco hasta 3 t con conductor',unidad:'servicio',precio:350,kg:3000,m3:14,pallets:6,frio:false,baseHoras:4,baseKm:60},
  {id:'EXT_SECO_8T',nombre:'Furgón seco hasta 8 t con conductor',unidad:'servicio',precio:650,kg:8000,m3:32,pallets:14,frio:false,baseHoras:4,baseKm:60},
  {id:'EXT_FRIO_3T',nombre:'Refrigerado hasta 3 t con conductor',unidad:'servicio',precio:450,kg:3000,m3:14,pallets:6,frio:true,baseHoras:4,baseKm:60},
  {id:'EXT_FRIO_8T',nombre:'Refrigerado hasta 8 t con conductor',unidad:'servicio',precio:850,kg:8000,m3:32,pallets:14,frio:true,baseHoras:4,baseKm:60},
  {id:'EXT_CONDUCTOR',nombre:'Conductor temporal sin vehículo',unidad:'hora',precio:35},
  {id:'EXT_AUXILIAR',nombre:'Auxiliar de reparto temporal',unidad:'hora',precio:22},
  {id:'EXT_HORA_SECO',nombre:'Hora adicional de furgón seco',unidad:'hora',precio:70},
  {id:'EXT_HORA_FRIO',nombre:'Hora adicional de refrigerado',unidad:'hora',precio:95},
  {id:'EXT_KM_SECO',nombre:'Kilómetro adicional de furgón seco',unidad:'km',precio:2.5},
  {id:'EXT_KM_FRIO',nombre:'Kilómetro adicional de refrigerado',unidad:'km',precio:3.2}
];

// Incidencias que el usuario puede provocar con «Simular» (§16). `grupo` ordena el menú; `elige` dice qué se sortea entre los elegibles.
export const INCIDENCIAS=[
  {id:'CONGESTION',nombre:'Congestión',grupo:'Vías',elige:'TRAMO',gravedad:'media'},
  {id:'ACCIDENTE',nombre:'Accidente vial',grupo:'Vías',elige:'TRAMO',gravedad:'alta'},
  {id:'CIERRE_VIA',nombre:'Cierre de vía',grupo:'Vías',elige:'TRAMO',gravedad:'alta'},
  {id:'MARCHA',nombre:'Marcha o manifestación',grupo:'Vías',elige:'ZONA',gravedad:'media'},
  {id:'PARO',nombre:'Paro',grupo:'Vías',elige:'GLOBAL',gravedad:'media'},
  {id:'LLUVIA',nombre:'Lluvia intensa',grupo:'Clima',elige:'GLOBAL',gravedad:'media'},
  {id:'INUNDACION',nombre:'Inundación',grupo:'Clima',elige:'TRAMO',gravedad:'alta'},
  {id:'TEMP_ALTA',nombre:'Temperatura ambiental elevada',grupo:'Clima',elige:'GLOBAL',gravedad:'media'},
  {id:'AVERIA',nombre:'Avería vehicular',grupo:'Vehículo',elige:'VIAJE',gravedad:'alta'},
  {id:'FALLA_FRIO',nombre:'Falla de refrigeración',grupo:'Vehículo',elige:'VIAJE_FRIO',gravedad:'alta'},
  {id:'COMBUSTIBLE',nombre:'Combustible insuficiente',grupo:'Vehículo',elige:'VIAJE',gravedad:'media'},
  {id:'PERDIDA_GPS',nombre:'Pérdida de señal GPS',grupo:'Vehículo',elige:'VIAJE',gravedad:'baja'},
  {id:'CONDUCTOR_NO',nombre:'Conductor indisponible',grupo:'Personal',elige:'VIAJE',gravedad:'alta'},
  {id:'AUXILIAR_NO',nombre:'Auxiliar indisponible',grupo:'Personal',elige:'VIAJE_AUX',gravedad:'media'},
  {id:'CLIENTE_NO',nombre:'Cliente indisponible',grupo:'Entrega',elige:'PARADA',gravedad:'media'},
  {id:'EXTERNO_RETRASADO',nombre:'Vehículo externo retrasado',grupo:'Entrega',elige:'VIAJE_EXT',gravedad:'media'},
  {id:'RECHAZO_DANO',nombre:'Rechazo o daño de mercancía',grupo:'Entrega',elige:'PARADA',gravedad:'media'}
];

export const ESTADOS_VIAJE=['PROGRAMADO','EN_PREPARACION','EN_CARGA','LISTO_SALIDA','EN_RUTA','LLEGO_DESTINO','EN_DESCARGA','VERIFICACION','ENTREGA_ACREDITADA','SIGUIENTE_O_RETORNO','FINALIZADO'];
export const TEXTO_ESTADO={PROGRAMADO:'Programado',EN_PREPARACION:'En preparación',EN_CARGA:'En carga',LISTO_SALIDA:'Listo para salida',EN_RUTA:'En ruta',LLEGO_DESTINO:'Llegó al destino',
  EN_DESCARGA:'En descarga',VERIFICACION:'Verificación',ENTREGA_ACREDITADA:'Entrega acreditada',SIGUIENTE_O_RETORNO:'Siguiente parada o retorno',FINALIZADO:'Finalizado',CANCELADO:'Cancelado'};
