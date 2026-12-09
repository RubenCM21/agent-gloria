// Cadena de conexión: DATABASE_URL, o POSTGRES_URL que crea la integración de Supabase en Vercel.
export const cadenaBD=()=>process.env.DATABASE_URL||process.env.POSTGRES_URL||'';
// Si la conexión remota usa la CA de Supabase, se pasa completa en DB_CA y se verifica el certificado.
export function opcionesBD(){
  const url=cadenaBD();
  const limpia=url.replace(/([?&])sslmode=[^&]*&?/i,'$1').replace(/[?&]$/,'');
  const ca=process.env.DB_CA?process.env.DB_CA.replace(/\\n/g,'\n'):null;
  return {connectionString:ca?limpia:url,...(ca?{ssl:{ca,rejectUnauthorized:true}}:{}),max:3,idleTimeoutMillis:20000,connectionTimeoutMillis:8000,query_timeout:15000,keepAlive:true};
}
