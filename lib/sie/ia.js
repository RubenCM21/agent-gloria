// Resumen ejecutivo redactado por IA (DeepSeek o Groq) a partir de hechos verificados.
// Se rechaza si menciona una cifra que no está en los hechos; en ese caso se usa la versión determinista.
import {suma,soles,fechaCorta,ROLES} from './base.js';
import {etapas,tareas} from './orquestador.js';
import {cumplimiento} from './gerencial.js';

export function hechosDelCaso(s,c){
  const pendientes=s.aprobaciones.filter(a=>a.estado==='PENDIENTE'&&a.caso===c.id).map(a=>`Decisión pendiente de ${ROLES[a.rol]}: ${a.titulo}.`);
  const siguientes=tareas(s).filter(t=>t.caso===c.id&&!t.bloqueo).slice(0,3).map(t=>`Tarea lista para ${ROLES[t.rol]}: ${t.titulo}.`);
  const facturas=s.cxc.filter(f=>f.caso===c.id);
  const m=cumplimiento(s,c);
  const actual=etapas(s,c).find(e=>e.estado==='actual'||e.estado==='alerta');
  return [
    `Caso ${c.id}, estado ${c.estado.toLowerCase()}. Hoy es ${fechaCorta(s.hoy)}.`,
    `Solicitado: ${suma(c.lineasSolicitadas,l=>l.cajas)} cajas para el ${fechaCorta(c.fechaSolicitada)}.`,
    c.cotizacion?`Cotización ${c.cotizacion.id}: total ${soles(c.cotizacion.total)}, descuento ${c.cotizacion.descuento} %.`:'Sin cotización.',
    c.pedido?`Pedido ${c.pedido.id} confirmado.`:'Todavía no hay pedido.',
    ...(c.entregas||[]).map(e=>`Entrega ${e.n}: ${suma(e.lineas,l=>l.cajas)} cajas el ${fechaCorta(e.fecha)}, ${e.estado.replaceAll('_',' ').toLowerCase()}${e.bloqueada?' (bloqueada)':''}.`),
    ...facturas.map(f=>`Factura ${f.id}: total ${soles(f.total)}, saldo ${soles(f.saldo)}, ${f.estado.toLowerCase()}.`),
    m?`Cumplimiento contra la promesa original: ${m.original.estado.toLowerCase()}; contra la solicitud del cliente: ${m.solicitud.estado.toLowerCase()}.`:null,
    actual?`Paso actual: ${actual.nombre}.`:null,
    ...pendientes,...siguientes
  ].filter(Boolean);
}

const cifras=t=>(String(t).replace(/(\d),(\d{3})/g,'$1$2').match(/\d+(?:\.\d+)?/g)||[]).map(Number);
export function validarRedaccion(texto,hechos){
  const permitidas=new Set(cifras(hechos.join(' ')));
  const inventadas=cifras(texto).filter(n=>!permitidas.has(n));
  return {ok:inventadas.length===0&&texto.trim().length>20&&texto.length<1200,inventadas};
}

export async function redactarResumen(hechos){
  const respaldo={texto:hechos.join(' '),motor:'determinista'};
  const proveedores=[];
  if(process.env.DEEPSEEK_API_KEY)proveedores.push({nombre:'DeepSeek',url:'https://api.deepseek.com/chat/completions',clave:process.env.DEEPSEEK_API_KEY,modelo:process.env.DEEPSEEK_MODEL||'deepseek-flash',extra:{thinking:{type:'disabled'}}});
  if(process.env.GROQ_API_KEY)proveedores.push({nombre:'Groq',url:'https://api.groq.com/openai/v1/chat/completions',clave:process.env.GROQ_API_KEY,modelo:process.env.GROQ_MODEL||'openai/gpt-oss-120b',extra:{}});
  if(/^groq$/i.test(process.env.IA_PROVEEDOR_PRIMERO||''))proveedores.reverse();
  const sistema='Eres el asistente gerencial de un prototipo académico de cadena de suministro. Redacta en español un resumen de 3 a 5 frases: situación, riesgo principal y siguiente paso con su responsable. Usa SOLO los hechos entregados; no inventes ni calcules cifras nuevas. Sin viñetas ni títulos.';
  let rechazo=null;
  for(const p of proveedores){
    const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),12000);
    try{
      const r=await fetch(p.url,{method:'POST',signal:abort.signal,headers:{Authorization:`Bearer ${p.clave}`,'Content-Type':'application/json'},
        body:JSON.stringify({model:p.modelo,temperature:0.2,max_tokens:700,messages:[{role:'system',content:sistema},{role:'user',content:hechos.join('\n')}],...p.extra})});
      if(!r.ok){console.error('Resumen IA:',p.nombre,r.status);continue;}
      const texto=(await r.json()).choices?.[0]?.message?.content?.trim()||'';
      const v=validarRedaccion(texto,hechos);
      if(v.ok)return {texto,motor:p.nombre};
      rechazo=v.inventadas.length?`${p.nombre} mencionó cifras que no están en los datos (${v.inventadas.slice(0,3).join(', ')})`:`${p.nombre} devolvió un texto no utilizable`;
    }catch(e){console.error('Resumen IA:',p.nombre,e?.name);}
    finally{clearTimeout(timer);}
  }
  return {...respaldo,rechazo:rechazo||(proveedores.length?'La IA no respondió':'Sin clave de IA configurada')};
}
