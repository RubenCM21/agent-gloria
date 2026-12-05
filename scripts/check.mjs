// Revisa la sintaxis de todo el JavaScript del proyecto. Uso: npm run check
import {readdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';

const archivos=carpeta=>readdirSync(carpeta,{withFileTypes:true}).flatMap(x=>x.isDirectory()?archivos(join(carpeta,x.name)):/\.m?js$/.test(x.name)?[join(carpeta,x.name)]:[]);
const todos=['api','lib','public','scripts','tests'].flatMap(archivos);
for(const f of todos)execFileSync(process.execPath,['--check',f],{stdio:'inherit'});
console.log(`Sintaxis correcta en ${todos.length} archivos.`);
