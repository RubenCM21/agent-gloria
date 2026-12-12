// Parámetros del motor de calidad: todas las probabilidades y tiempos están aquí, en un solo lugar y configurables.
// Los resultados son decisiones automáticas (sorteo reproducible con semilla); nadie aprueba una liberación o un bloqueo a mano.
export const CALIDAD_CFG={
  // Escenario normal (sin incidente activo): se sortea una sola vez al terminar la evaluación del lote.
  normal:{liberacionDirecta:0.95,inspeccionRutina:0.05,bloqueo:0},
  // Escenario A, falla de máquina que no es grave, sobre un lote que espera en cuarentena.
  fallaNoGrave:{bloqueo:0.95,liberacion:0.05},
  // Escenario B, bloqueo directo de un lote: cuántas máquinas de su ruta resultan con problema (4 = más de tres).
  maquinasConProblema:{0:0.05,1:0.94,2:0,3:0.01,4:0},
  // Tiempos (minutos).
  // Cuarentena (máx. 1 h) e inspección (1, 2 o 3 h) según las cajas del lote: [hasta cajas, minutos]. Liberar no demora: es el resultado de lo anterior.
  cuarentena:[[150,20],[300,40],[Infinity,60]],
  inspeccion:[[150,60],[300,120],[Infinity,180]],
  // Liberación sanitaria de una máquina: revisión inicial 15 + limpieza 45 + verificación final 15 = 75 min; sin limpieza adicional, 30 min.
  sanitaria:{revisionInicialMin:15,limpiezaMin:45,verificacionFinalMin:15},
  revisionMaquinaMin:30,liberacionSanitariaMin:30,limpiezaPruebasMin:120,liberacionPostMantenimientoMin:60,   // liberar una máquina: 1 h sin limpieza, hasta 3 h con limpieza
  tecnicos:2,                                                                   // revisiones y reparaciones en paralelo mientras haya técnicos
  // Gravedad de una falla según su duración estimada de reparación (horas).
  gravedad:[{id:'LEVE',hasta:1.5},{id:'MODERADA',hasta:3},{id:'GRAVE',hasta:4.5},{id:'CRITICA',hasta:Infinity}],
  // Orden de prioridad de los escenarios: el primero que aplique manda sobre los demás.
  prioridad:['FALLA_MAQUINA','BLOQUEO_DIRECTO','EXTRAORDINARIO','NORMAL']
};
export const gravedadDe=horas=>CALIDAD_CFG.gravedad.find(g=>horas<=g.hasta).id;
export const esGrave=g=>g==='GRAVE'||g==='CRITICA';
export const cuarentenaMin=cajas=>CALIDAD_CFG.cuarentena.find(x=>cajas<=x[0])[1];
export const inspeccionMin=cajas=>CALIDAD_CFG.inspeccion.find(x=>cajas<=x[0])[1];
