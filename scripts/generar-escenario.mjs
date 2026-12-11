// Arma y guarda el escenario operativo fijo (uno por día de la semana). Uso: node scripts/generar-escenario.mjs [dow ...]
import {construirEscenario,guardarEscenario,REFERENCIAS} from '../lib/sie/escenario.js';
import '../lib/sie/motor.js';
const dias=process.argv.slice(2).length?process.argv.slice(2).map(Number):[0,1,2,3,4,5,6];
for(const dow of dias){
  const t=Date.now(),s=construirEscenario(REFERENCIAS[dow]);
  guardarEscenario(dow,s);
  console.log(`dow ${dow} (${REFERENCIAS[dow]}): ${Math.round(JSON.stringify(s).length/1024)} KB, ${s.casos.length} casos, ${Date.now()-t} ms`);
}
