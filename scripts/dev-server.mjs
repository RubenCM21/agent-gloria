// Servidor local sin Vercel: sirve public/ y las funciones de api/. Uso: node scripts/dev-server.mjs [puerto]
// Sin DATABASE_URL, el Centro SIE guarda las sesiones en memoria (la demo clásica sí necesita base de datos).
import http from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {join,normalize,extname,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const raiz=join(dirname(fileURLToPath(import.meta.url)),'..');
const publico=join(raiz,'public');
const tipos={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.json':'application/json','.png':'image/png','.ico':'image/x-icon'};
const puerto=Number(process.argv[2]||process.env.PORT||3000);

http.createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,'http://localhost');
    if(url.pathname.startsWith('/api/')){
      const nombre=url.pathname.slice(5).replace(/[^a-z0-9_-]/gi,'');
      const modulo=await import(pathToFileURL(join(raiz,'api',nombre+'.js')).href);
      req.query=Object.fromEntries(url.searchParams);
      const trozos=[];for await(const t of req)trozos.push(t);
      const texto=Buffer.concat(trozos).toString('utf8');
      try{req.body=texto?JSON.parse(texto):undefined;}catch{req.body=texto;}
      return await modulo.default(req,res);
    }
    let ruta=normalize(join(publico,decodeURIComponent(url.pathname)));
    if(!ruta.startsWith(publico)){res.writeHead(403);return res.end();}
    if((await stat(ruta).catch(()=>null))?.isDirectory())ruta=join(ruta,'index.html');
    const datos=await readFile(ruta);
    res.writeHead(200,{'Content-Type':tipos[extname(ruta)]||'application/octet-stream','Cache-Control':'no-store'});
    res.end(datos);
  }catch(e){
    const falta=e?.code==='ENOENT'||e?.code==='ERR_MODULE_NOT_FOUND';
    if(!falta)console.error(e);
    res.writeHead(falta?404:500);res.end(falta?'No encontrado':'Error');
  }
}).listen(puerto,()=>console.log(`Centro SIE en http://localhost:${puerto}`));
