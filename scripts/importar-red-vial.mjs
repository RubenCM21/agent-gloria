// Descarga la geometría real de cada ruta desde OSRM y la guarda en lib/sie/red-vial.js.
// Uso: node scripts/importar-red-vial.mjs   (necesita internet; el servidor público es solo para demos)
import {writeFileSync} from 'node:fs';
import {rutasDe,PLANTA} from '../lib/sie/maestro.js';
const BASE=process.env.OSRM_URL||'https://router.project-osrm.org';
const salida={};
for(const id of ['CLI-LA-001','CLI-SM-002','CLI-NC-003']){
  const r=rutasDe(id); if(!r)continue;
  for(const o of r.opciones){
    // Se pasan los puntos intermedios de la ruta sintética como vías para que cada alternativa siga su corredor.
    const pts=[PLANTA.punto,...o.puntos.slice(1,-1),r.destino].map(([la,ln])=>`${ln},${la}`).join(';');
    const res=await fetch(`${BASE}/route/v1/driving/${pts}?overview=full&geometries=geojson`);
    if(!res.ok){console.error(o.id,'falló',res.status);continue;}
    const j=await res.json(); const rt=j.routes?.[0]; if(!rt){console.error(o.id,'sin ruta');continue;}
    const paso=Math.max(1,Math.floor(rt.geometry.coordinates.length/180));
    const puntos=rt.geometry.coordinates.filter((_,i)=>i%paso===0||i===rt.geometry.coordinates.length-1).map(([ln,la])=>[+la.toFixed(5),+ln.toFixed(5)]);
    salida[o.id]={puntos,km:+(rt.distance/1000).toFixed(1)};
    console.log(o.id,salida[o.id].km,'km',puntos.length,'puntos');
  }
}
writeFileSync(new URL('../lib/sie/red-vial.js',import.meta.url),`// Generado por scripts/importar-red-vial.mjs (OSRM).\nexport const RED_VIAL=${JSON.stringify(salida)};\n`);
