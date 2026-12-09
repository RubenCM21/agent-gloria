import {existsSync,readFileSync} from 'node:fs';
// Cadena de conexión: DATABASE_URL, o POSTGRES_URL que crea la integración de Supabase en Vercel.
export const cadenaBD=()=>process.env.DATABASE_URL||process.env.POSTGRES_URL||'';
// La CA pública de Supabase vive en certs/supabase-ca.crt (o en DB_CA). Con ella se verifica el certificado del servidor.
function cargarCA(){
  if(process.env.DB_CA)return process.env.DB_CA.replace(/\\n/g,'\n');
  const f=new URL('../certs/supabase-ca.crt',import.meta.url);
  return existsSync(f)?readFileSync(f,'utf8'):null;
}
export function opcionesBD(){
  const url=cadenaBD(),ca=cargarCA();
  const limpia=url.replace(/([?&])sslmode=[^&]*&?/i,'$1').replace(/[?&]$/,'');
  return {connectionString:ca?limpia:url,...(ca?{ssl:{ca,rejectUnauthorized:true}}:{}),max:3,idleTimeoutMillis:20000,connectionTimeoutMillis:8000,query_timeout:15000,keepAlive:true};
}
