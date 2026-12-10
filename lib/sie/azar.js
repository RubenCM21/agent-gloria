// Azar reproducible: cada sorteo toma el siguiente número de una secuencia que nace de una semilla y se guarda con la sesión.
// Por eso un sorteo se hace una sola vez (recargar la pantalla no lo repite) y las pruebas pueden fijar la semilla.
export function mulberry(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
export function siguiente(s){
  s.azar=s.azar||{semilla:s.politicas?.semilla??20261215,n:0};
  const u=mulberry((s.azar.semilla+Math.imul(s.azar.n+1,2654435761))>>>0)();s.azar.n++;return u;
}
// Elige una clave según probabilidades {clave:peso}. Devuelve la clave y el número sorteado.
export function elegir(s,pesos){
  const u=siguiente(s),total=Object.values(pesos).reduce((t,x)=>t+x,0);let acum=0,ultima=null;
  for(const [k,p] of Object.entries(pesos)){if(p<=0)continue;acum+=p/total;ultima=k;if(u<acum)return {clave:k,u};}
  return {clave:ultima,u};
}
export const fijarSemilla=(s,n)=>{s.azar={semilla:n,n:0};};
