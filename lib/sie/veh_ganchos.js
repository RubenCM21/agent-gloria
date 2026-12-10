// Puntos de enlace entre el mantenimiento de vehículos, TMS y Abastecimiento. Cada módulo registra su parte al cargarse;
// así ninguno importa al otro (evita dependencias circulares) y cada uno decide cómo reacciona a una ventana de indisponibilidad.
export const ganchosVeh={
  tms:null,        // {reasignar(s,vehiculoId,ini,fin,motivo) → string[]}   registrado por tms_inc.js
  acopio:null,     // {cancelar(s,cisternaId,ini,fin,motivo) → string[]}    registrado por acopio.js
  disponible:null  // (s,id,ini,fin) → {ok,motivo}                          registrado por mantenimiento_veh.js
};
