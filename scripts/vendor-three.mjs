// Genera public/vendor/three-sie.js: solo las clases de Three.js que usan las escenas 3D, minificado y sin CDN.
// Uso: npm install --no-save three esbuild && node scripts/vendor-three.mjs
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {build} from 'esbuild';
const fuentes=['public/sie/almacen3d.js','public/sie/camion3d.js','public/sie/planta3d.js','public/sie/escena-base.js','public/sie/proceso3d.js','public/sie/maquinas3d.js','public/sie/escena-util.js'].map(f=>readFileSync(f,'utf8')).join('\n');
const usadas=[...new Set([...fuentes.matchAll(/THREE\.([A-Za-z0-9_]+)/g)].map(m=>m[1]))].filter(n=>n!=='MathUtils').sort();
const entrada=`export {${usadas.join(',')},MathUtils} from 'three';\nexport {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';\nexport {RoomEnvironment} from 'three/examples/jsm/environments/RoomEnvironment.js';\n`;
mkdirSync('public/vendor',{recursive:true});
const r=await build({stdin:{contents:entrada,resolveDir:process.cwd(),loader:'js'},bundle:true,format:'esm',minify:true,write:false,legalComments:'none',target:'es2022'});
writeFileSync('public/vendor/three-sie.js','/* three.js r'+JSON.parse(readFileSync('node_modules/three/package.json','utf8')).version.split('.')[1]+' (MIT, https://threejs.org), recortado a lo que usa el Centro SIE */\n'+r.outputFiles[0].text);
console.log(`Clases incluidas: ${usadas.length}. Tamaño: ${(r.outputFiles[0].text.length/1024).toFixed(0)} KB`);
