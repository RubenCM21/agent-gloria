// Cómo se entiende una respuesta corta del cliente: aceptación limpia, rechazo, respuesta mixta o neutra.
// «Sí, pero no estoy de acuerdo con ese horario» NO es una aceptación; «si me entregas el viernes, acepto» es condicional.
// Este módulo es la única fuente de esa decisión: la usan el chat y la validación del servidor antes de registrar un pedido.
export const normalizarTexto=t=>String(t||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[¿¡]/g,'').replace(/\s+/g,' ').trim();

const INICIA_SI=/^(si+|sii+|claro|ok|okay|okey|dale|de acuerdo|perfecto|listo|esta bien|todo bien|conforme|correcto|asi es|me parece bien|va|vale|acepto|aceptamos|confirmo|confirmado|adelante|procede|registralo|regístralo|registra(lo)?( el pedido)?|haz el pedido)\b/;
const INICIA_NO=/^(no\b|nop\b|nel\b|rechazo|no acepto|no gracias|prefiero otr[oa]|otra (opcion|alternativa|fecha))/;
// Marcas de reserva o de negociación abierta dentro del mismo mensaje.
const RESERVA=[
  /\b(pero|aunque|excepto|salvo|menos|sin embargo|solo que|pero antes)\b/,
  /\bno (estoy de acuerdo|me (sirve|conviene|parece|gusta)|confirmes?|confirmo|acepto|quiero|es (correct|esa|ese)|todavia|aun|por ahora)\b/,
  /\b(todavia|aun) no\b/,
  /\bsi (me )?(entregas|entregan|das|dan|haces|hacen|puedes|pueden|bajas|rebajas|aplicas)\b/,
  /\b(quiza|quizas|tal vez|podria|podriamos|a lo mejor|no se si|veremos|lo pienso|dejame pensar)\b/,
  /\bantes (de|quiero)\b/,
  /\b(necesito|quiero|prefiero) (otr[oa]|cambiar|un descuento|descuento|pagar)\b/,
  /\bnecesito (un )?descuento\b/
];
export function clasificar(texto){
  const m=normalizarTexto(texto);
  if(!m)return 'NEUTRO';
  const hayReserva=RESERVA.some(r=>r.test(m));
  if(INICIA_NO.test(m)&&!/^no\b.*\b(si|pero)\b/.test(m))return 'NO';
  if(INICIA_SI.test(m))return hayReserva||/\?/.test(m)?'MIXTO':'SI';
  if(hayReserva&&/\b(acepto|confirmo|de acuerdo|esta bien)\b/.test(m))return 'MIXTO';
  if(/^(la )?(direccion|ubicacion|horario|precio|fecha|pago) (esta bien|es correct\w+|me sirve)\b/.test(m)&&!hayReserva)return 'SI';
  if(INICIA_NO.test(m))return 'NO';
  return 'NEUTRO';
}
export const aceptaSinReservas=t=>clasificar(t)==='SI';
