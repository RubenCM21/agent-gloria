// Reloj operativo global: una sola hora simulada (minutos desde las 00:00 del día D0) que mueven por igual la producción, la calidad,
// el WMS, el mantenimiento y los camiones. Si el reloj se pausa, todo se detiene; si se acelera, todo avanza en orden cronológico.
import {diasEntre,sumarDias} from './base.js';

export const MIN_DIA=1440;
export const INICIO_TURNO=360;                                   // las órdenes de producción empiezan a las 06:00
export const absDe=s=>diasEntre(s.d0,s.hoy)*MIN_DIA+(s.min??INICIO_TURNO);
export const absDeFecha=(s,fecha,min=0)=>diasEntre(s.d0,fecha)*MIN_DIA+min;
export const ahoraSim=s=>absDe(s)*60000;                         // «ahora» de los camiones y del piso: milisegundos de simulación
export const fechaDeAbs=(s,abs)=>sumarDias(s.d0,Math.floor(abs/MIN_DIA));
export const minDeAbs=abs=>abs-Math.floor(abs/MIN_DIA)*MIN_DIA;
export function fijarAbs(s,abs){s.hoy=fechaDeAbs(s,abs);s.min=minDeAbs(abs);}
export const hhmm=m=>{const r=Math.floor(((m%MIN_DIA)+MIN_DIA)%MIN_DIA+1e-6);return `${String(Math.floor(r/60)).padStart(2,'0')}:${String(r%60).padStart(2,'0')}`;};
export const horaAbs=(s,abs)=>`${fechaDeAbs(s,abs)} ${hhmm(abs)}`;
export const duracionTexto=min=>{const m=Math.round(min);return m>=1440&&m%1440===0?`${m/1440} d`:m>=60?`${Math.floor(m/60)} h${m%60?` ${m%60} min`:''}`:`${m} min`;};

// Velocidades del reloj: minutos de simulación por segundo real.
export const VELOCIDADES=[{id:1,texto:'×1',minPorSeg:1/60},{id:10,texto:'×10',minPorSeg:10/60},{id:60,texto:'×60',minPorSeg:1},{id:300,texto:'×300',minPorSeg:5},{id:1800,texto:'×1800',minPorSeg:30}];
export const estadoReloj=s=>({corriendo:!!s.reloj?.corriendo,vel:s.reloj?.vel||60,abs:absDe(s),hora:hhmm(s.min??INICIO_TURNO),fecha:s.hoy});
// Lo que la pantalla necesita para extrapolar la hora entre consultas: velocidad en minutos simulados por segundo real.
export const relojVista=s=>{const e=estadoReloj(s);return {...e,minPorSeg:(VELOCIDADES.find(v=>v.id===e.vel)||VELOCIDADES[2]).minPorSeg,velocidades:VELOCIDADES.map(v=>({id:v.id,texto:v.texto}))};};
