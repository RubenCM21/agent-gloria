// Gemelo 3D del almacén: cada paleta es una HU del WMS en su ubicación real y el montacargas ejecuta los movimientos
// que el WMS registra (reubicación, ingreso, salida). Nada se mueve por adorno: si no hay movimiento nuevo, la escena está quieta.
import * as THREE from '/vendor/three-sie.js';
import {OrbitControls} from '/vendor/three-sie.js';
import {etiqueta,esc,hex} from './escena-util.js';

const COLOR_PRODUCTO={'PRD-001':0x2f6fcb,'PRD-002':0xc81929,'PRD-003':0x14a3a3};
const COLOR_ESTADO={EN_INSPECCION:0xf59e0b,RETENIDO:0xea580c,RECHAZADO:0x7f1d1d};
const NOMBRE_ESTADO={LIBERADO:'Liberado',EN_INSPECCION:'En inspección',RETENIDO:'Retenido',RECHAZADO:'Rechazado'};
const NOMBRE_ZONA={RECEPCION:'Recepción',INSP:'Calidad · inspección',RET:'Calidad · retención',RECH:'Calidad · rechazo',DESPACHO:'Despacho'};
const COLOR_ZONA={RECEPCION:0x2f6fcb,INSP:0xf59e0b,RET:0xea580c,RECH:0xb91c1c,DESPACHO:0x16a34a};
const NIVEL=1.85;

// ---------- Geometría de un almacén a partir de su distribución ----------
function geometria(d){
  const aislePos=z=>d.pasillos.reduce((a,b)=>Math.abs(b-z)<Math.abs(a-z)?b:a);
  const xc=d.x0-2.6,fondoRack=Math.max(...d.pasillos)+1.7;
  const nivelY=n=>0.2+(n-1)*NIVEL;
  function pos(ub){
    let m=/^[HFA]-([A-D])(\d{2})-(\d)$/.exec(ub);
    if(m){const z=d.z[m[1]],az=aislePos(z);return {x:d.x0+(Number(m[2])-0.5)*d.paso,y:nivelY(Number(m[3])),z,az,dir:Math.sign(z-az)||1,rack:true};}
    m=/^Q-(INSP|RET|RECH)-(\d+)$/.exec(ub);
    if(m){const r=d.zonas[m[1]],i=Number(m[2])-1,cols=Math.max(1,Math.floor(r.w/1.4));return {x:r.x+0.8+(i%cols)*1.4,y:0,z:r.z+0.8+Math.floor(i/cols)*1.25};}
    m=/^DSP-(\d+)$/.exec(ub);
    if(m){const r=d.zonas.DESPACHO,i=Number(m[1])-1,cols=Math.max(1,Math.floor(r.w/1.4));return {x:r.x+0.8+(i%cols)*1.4,y:0,z:r.z+0.8+Math.floor(i/cols)*1.25};}
    m=/-P(\d+)$/.exec(ub);
    if(m){const i=Number(m[1])-1;return {x:2.8+(i%30)*1.4,y:0,z:fondoRack+0.6+Math.floor(i/30)*1.3};}
    const z=d.zonas[ub==='RECEPCIÓN'?'RECEPCION':ub==='DESPACHO'?'DESPACHO':null];
    if(z)return {x:z.x+z.w/2,y:0,z:z.z+z.d/2};
    return null;
  }
  // Camino de un punto a otro respetando pasillos: por un pasillo se avanza en x; para cambiar de pasillo se usa el cruce del oeste.
  function ruta(a,b){
    const enPasillo=p=>d.pasillos.some(z=>Math.abs(z-p.z)<0.01),libre=p=>!enPasillo(p);
    const pts=[[a.x,a.z]];
    if(enPasillo(a)&&enPasillo(b)&&Math.abs(a.z-b.z)<0.01){pts.push([b.x,b.z]);return pts;}
    if(enPasillo(a))pts.push([xc,a.z]);
    if(libre(a)&&enPasillo(b))pts.push([xc,a.z]);
    if(enPasillo(a)||enPasillo(b))pts.push([xc,b.z]);
    if(libre(a)&&libre(b))pts.push([b.x,a.z]);
    pts.push([b.x,b.z]);
    return pts.filter((p,i)=>!i||Math.hypot(p[0]-pts[i-1][0],p[1]-pts[i-1][1])>0.01);
  }
  return {pos,ruta,nivelY,xc,fondoRack};
}

export function crearAlmacen3D(){
  const el=document.createElement('div');el.className='e3d';
  el.innerHTML=`<canvas class="e3d-lienzo" aria-label="Almacén en 3D"></canvas>
    <div class="e3d-sup"><div class="e3d-alm" role="tablist"></div><div class="e3d-filtro"></div></div>
    <div class="e3d-camaras" role="group" aria-label="Cámara"></div>
    <div class="e3d-tip" hidden></div><aside class="e3d-ficha" hidden></aside>
    <div class="e3d-pie"></div>`;
  const lienzo=el.querySelector('canvas'),tip=el.querySelector('.e3d-tip'),ficha=el.querySelector('.e3d-ficha');
  let renderer;
  try{renderer=new THREE.WebGLRenderer({canvas:lienzo,antialias:true,powerPreference:'high-performance'});}
  catch{el.innerHTML='<p class="e3d-sin">Este navegador no puede mostrar la vista 3D. El inventario y los movimientos están en las otras pestañas.</p>';return {el,actualizar(){},activar(){},pausar(){}};}
  renderer.setPixelRatio(Math.min(devicePixelRatio||1,2));
  renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.05;
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;

  const escena=new THREE.Scene();escena.background=new THREE.Color(0xeef1f6);
  const camara=new THREE.PerspectiveCamera(38,1,0.5,400);
  const ctrl=new OrbitControls(camara,lienzo);ctrl.enableDamping=true;ctrl.dampingFactor=0.08;ctrl.maxPolarAngle=Math.PI/2-0.05;ctrl.minDistance=6;ctrl.maxDistance=90;ctrl.screenSpacePanning=false;
  escena.add(new THREE.HemisphereLight(0xffffff,0xb8c2d3,1.05));
  const sol=new THREE.DirectionalLight(0xffffff,1.9);sol.castShadow=true;sol.shadow.mapSize.set(2048,2048);sol.shadow.bias=-0.0004;sol.shadow.normalBias=0.04;escena.add(sol,sol.target);

  const fijo=new THREE.Group(),paletas=new THREE.Group();escena.add(fijo,paletas);
  const estado={almacen:null,filtro:null,sel:null,ultimoN:null,datos:null,layout:null,geo:null,almacenes:[]};
  const mallas=new Map();     // HU → grupo 3D
  const retenidas=new Map();  // HU → grupo que sigue en escena hasta que termine su movimiento
  const cola=[];let tarea=null;

  // ---------- Materiales y geometrías compartidas ----------
  const gBase=new THREE.BoxGeometry(1.2,0.14,1.0),gCaja=new THREE.BoxGeometry(1,1,1);
  const mMadera=new THREE.MeshStandardMaterial({color:0xb48a55,roughness:0.9});
  const mFilm=new THREE.MeshStandardMaterial({color:0xffffff,transparent:true,opacity:0.16,roughness:0.2});
  const mFefo=new THREE.MeshBasicMaterial({color:0x16a34a});
  const mCubierta={};for(const [k,c] of Object.entries(COLOR_ESTADO))mCubierta[k]=new THREE.MeshBasicMaterial({color:c,transparent:true,opacity:0.55,depthWrite:false});
  const mAro={};for(const [k,c] of Object.entries(COLOR_ESTADO))mAro[k]=new THREE.MeshBasicMaterial({color:c});
  const mBorde=new THREE.LineBasicMaterial({color:0x0b5fff});
  const gBorde=new THREE.EdgesGeometry(gCaja);

  function altura(p){return 0.22+Math.min(1,p.cajas/p.capacidad)*0.9;}
  function crearPaleta(p){
    const g=new THREE.Group();g.userData={hu:p.id};
    const base=new THREE.Mesh(gBase,mMadera);base.position.y=0.07;base.castShadow=base.receiveShadow=true;
    const pila=new THREE.Mesh(gCaja,new THREE.MeshStandardMaterial({color:COLOR_PRODUCTO[p.producto]||0x888888,roughness:0.72}));pila.name='pila';pila.castShadow=pila.receiveShadow=true;
    const film=new THREE.Mesh(gCaja,mFilm);film.name='film';
    const aro=new THREE.Mesh(gCaja,mFefo);aro.name='aro';aro.scale.set(1.26,0.035,1.06);aro.position.y=0.015;
    const cubierta=new THREE.Mesh(gCaja,mFefo);cubierta.name='cubierta';
    const borde=new THREE.LineSegments(gBorde,mBorde);borde.name='borde';borde.visible=false;
    g.add(base,pila,film,aro,cubierta,borde);
    g.children.forEach(c=>{if(c.isMesh)c.userData.hu=p.id;});
    return g;
  }
  // Las paletas que no están en un rack (inspección, retención, rechazo, muelle) llevan su lote y sus cajas a la vista.
  function rotular(g,p){
    const texto=p.zona==='RACK'?null:`${p.lote.replace(/^LT-/,'')} · ${p.cajas}`;
    if(g.userData.etqTexto===texto)return;
    const vieja=g.getObjectByName('etq');if(vieja){g.remove(vieja);vieja.material?.map?.dispose();vieja.material?.dispose();}
    g.userData.etqTexto=texto;if(!texto)return;
    const e=etiqueta(texto,{color:hex(COLOR_ESTADO[p.estado]||COLOR_ZONA.DESPACHO),tam:26,escala:0.02,fondo:'rgba(255,255,255,.93)'});e.name='etq';e.position.set(0,altura(p)+0.75,0);g.add(e);
  }
  function pintarPaleta(g,p){
    g.userData.p=p;
    const h=altura(p),pila=g.getObjectByName('pila'),film=g.getObjectByName('film'),aro=g.getObjectByName('aro'),cub=g.getObjectByName('cubierta'),borde=g.getObjectByName('borde');
    pila.scale.set(1.08,h,0.88);pila.position.y=0.14+h/2;film.scale.set(1.12,h+0.02,0.92);film.position.y=pila.position.y;
    rotular(g,p);
    const malo=p.estado!=='LIBERADO';
    aro.visible=malo||p.fefo;aro.material=malo?mAro[p.estado]:mFefo;
    cub.visible=malo;if(malo){cub.material=mCubierta[p.estado];cub.scale.set(1.16,h+0.06,0.96);cub.position.y=pila.position.y;}
    borde.scale.set(1.2,h+0.16,1);borde.position.y=0.07+(h+0.14)/2+0.0;
    atenuar(g,p);
  }
  function atenuar(g,p){
    const f=estado.filtro,activo=!f||(f.producto?f.producto===p.producto:true)&&(f.estado?f.estado===p.estado:true)&&(f.zona?f.zona===p.zona:true)&&(f.fefo?p.fefo:true);
    const pila=g.getObjectByName('pila');pila.material.transparent=!activo;pila.material.opacity=activo?1:0.14;pila.castShadow=activo;
  }
  const poner=(g,u)=>{g.position.set(u.x,u.y,u.z);};

  // ---------- Almacén fijo ----------
  function construir(d){
    fijo.clear();estado.layout=d;estado.geo=geometria(d);
    const G=estado.geo,frio=d.id==='ALM-FRIO';
    const suelo=new THREE.Mesh(new THREE.PlaneGeometry(d.ancho,d.fondo),new THREE.MeshStandardMaterial({color:frio?0xd7e6f4:0xe3e7ee,roughness:0.95}));
    suelo.rotation.x=-Math.PI/2;suelo.position.set(d.ancho/2,0,d.fondo/2);suelo.receiveShadow=true;fijo.add(suelo);
    const rejilla=new THREE.GridHelper(Math.max(d.ancho,d.fondo),Math.max(d.ancho,d.fondo)/1.2,0xc3cad6,0xd0d6e0);rejilla.position.set(d.ancho/2,0.005,d.fondo/2);rejilla.material.transparent=true;rejilla.material.opacity=0.4;fijo.add(rejilla);
    // Paredes bajas para ver el interior.
    const mP=new THREE.MeshStandardMaterial({color:0xcfd5df,roughness:0.9});
    for(const [w,h,dd,x,z] of [[d.ancho,1.5,0.25,d.ancho/2,0],[0.25,1.5,d.fondo,0,d.fondo/2],[0.25,1.5,d.fondo,d.ancho,d.fondo/2]]){
      const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,dd),mP);m.position.set(x,h/2,z);m.castShadow=m.receiveShadow=true;fijo.add(m);
    }
    for(const k of ['RECEPCION','DESPACHO']){
      const zz=d.zonas[k],puerta=new THREE.Mesh(new THREE.BoxGeometry(zz.w*0.6,2.4,0.3),new THREE.MeshStandardMaterial({color:0x4b5563,roughness:0.6}));
      puerta.position.set(zz.x+zz.w/2,1.2,d.fondo);fijo.add(puerta);
    }
    const pieza=new THREE.Mesh(new THREE.BoxGeometry(d.ancho,1.5,0.25),mP);pieza.position.set(d.ancho/2,0.75,d.fondo);
    const tramos=[[0,d.zonas.RECEPCION.x+d.zonas.RECEPCION.w*0.2],[d.zonas.RECEPCION.x+d.zonas.RECEPCION.w*0.8,d.zonas.DESPACHO.x+d.zonas.DESPACHO.w*0.2],[d.zonas.DESPACHO.x+d.zonas.DESPACHO.w*0.8,d.ancho]];
    for(const [a,b] of tramos){if(b-a<0.3)continue;const m=new THREE.Mesh(new THREE.BoxGeometry(b-a,1.5,0.25),mP);m.position.set((a+b)/2,0.75,d.fondo);m.castShadow=true;fijo.add(m);}
    // Zonas marcadas en el piso.
    for(const [k,z] of Object.entries(d.zonas)){
      const p=new THREE.Mesh(new THREE.PlaneGeometry(z.w,z.d),new THREE.MeshBasicMaterial({color:COLOR_ZONA[k],transparent:true,opacity:0.14,depthWrite:false}));
      p.rotation.x=-Math.PI/2;p.position.set(z.x+z.w/2,0.012,z.z+z.d/2);fijo.add(p);
      const l=new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(z.w,z.d)),new THREE.LineBasicMaterial({color:COLOR_ZONA[k]}));
      l.rotation.x=-Math.PI/2;l.position.set(z.x+z.w/2,0.02,z.z+z.d/2);fijo.add(l);
      const t=etiqueta(NOMBRE_ZONA[k],{color:hex(COLOR_ZONA[k]),tam:30,escala:0.026});t.position.set(z.x+z.w/2,0.5,z.z+z.d-0.35);fijo.add(t);
    }
    // Racks: montantes azules, largueros naranjas.
    const filas=d.filas,H=d.niveles*NIVEL+0.35;
    const mMont=new THREE.MeshStandardMaterial({color:0x264f9f,roughness:0.55,metalness:0.2}),mLarg=new THREE.MeshStandardMaterial({color:0xe8761a,roughness:0.5,metalness:0.2});
    const mont=new THREE.InstancedMesh(new THREE.BoxGeometry(0.09,H,0.09),mMont,filas.length*(d.bahias+1)*2);
    const larg=new THREE.InstancedMesh(new THREE.BoxGeometry(d.paso-0.05,0.11,0.07),mLarg,filas.length*d.bahias*d.niveles*2);
    const M=new THREE.Matrix4();let i=0,j=0;
    for(const f of filas)for(let b=0;b<=d.bahias;b++)for(const dz of [-0.55,0.55]){M.makeTranslation(d.x0+b*d.paso,H/2,d.z[f]+dz);mont.setMatrixAt(i++,M);}
    for(const f of filas)for(let b=0;b<d.bahias;b++)for(let n=1;n<=d.niveles;n++)for(const dz of [-0.55,0.55]){M.makeTranslation(d.x0+(b+0.5)*d.paso,G.nivelY(n)-0.07,d.z[f]+dz);larg.setMatrixAt(j++,M);}
    mont.castShadow=larg.castShadow=true;fijo.add(mont,larg);
    // Letras de fila y número de bahía, pocos y legibles.
    for(const f of filas){const t=etiqueta(f,{tam:44,escala:0.026,color:'#264f9f'});t.position.set(d.x0-1.5,1.1,d.z[f]);fijo.add(t);}
    for(let b=1;b<=d.bahias;b+=(d.bahias>8?2:1)){const t=etiqueta(String(b).padStart(2,'0'),{color:'#6b7a99',tam:26,escala:0.022});t.position.set(d.x0+(b-0.5)*d.paso,0.25,d.pasillos[0]-0.3);fijo.add(t);}
    // Luz y cámara según el tamaño.
    sol.position.set(d.ancho*0.3,34,d.fondo*0.2);sol.target.position.set(d.ancho/2,0,d.fondo/2);
    const s=sol.shadow.camera;s.left=-d.ancho*0.7;s.right=d.ancho*0.7;s.top=d.fondo*0.9;s.bottom=-d.fondo*0.9;s.near=1;s.far=90;s.updateProjectionMatrix();
    crearMontacargas(d);vistaCamara('general',true);
  }

  // ---------- Montacargas ----------
  let carro=null,horq=null;
  function crearMontacargas(d){
    if(carro){escena.remove(carro);}
    carro=new THREE.Group();
    const am=new THREE.MeshStandardMaterial({color:0xf2b705,roughness:0.55}),ng=new THREE.MeshStandardMaterial({color:0x2b2f38,roughness:0.7});
    const caja=(w,h,dd,m,x,y,z)=>{const o=new THREE.Mesh(new THREE.BoxGeometry(w,h,dd),m);o.position.set(x,y,z);o.castShadow=true;carro.add(o);return o;};
    caja(1.0,0.55,1.7,am,0,0.55,-0.1);caja(1.0,0.5,0.7,am,0,0.5,-0.85);
    for(const x of [-0.45,0.45])for(const z of [-0.35,0.55])caja(0.06,1.25,0.06,ng,x,1.45,z);
    caja(1.0,0.06,1.0,ng,0,2.1,0.1);
    for(const x of [-0.55,0.55])for(const z of [-0.5,0.5]){const r=new THREE.Mesh(new THREE.CylinderGeometry(0.23,0.23,0.18,14),ng);r.rotation.z=Math.PI/2;r.position.set(x,0.23,z);r.castShadow=true;carro.add(r);}
    for(const x of [-0.18,0.18])caja(0.07,2.3,0.07,ng,x,1.15,1.0);
    horq=new THREE.Group();horq.position.set(0,0.12,1.05);carro.add(horq);
    for(const x of [-0.3,0.3]){const f=new THREE.Mesh(new THREE.BoxGeometry(0.12,0.05,1.25),ng);f.position.set(x,0,0.6);f.castShadow=true;horq.add(f);}
    const respaldo=new THREE.Mesh(new THREE.BoxGeometry(0.9,0.5,0.05),ng);respaldo.position.set(0,0.25,0);horq.add(respaldo);
    const p=estado.geo.pos('RECEPCIÓN');carro.position.set(p.x+2,0,p.z-2);carro.userData={rot:0,objetivo:0};
    escena.add(carro);
  }
  const fijarHorquilla=y=>{horq.position.y=0.12+y;};

  // ---------- Cola de movimientos ----------
  function descripcionTarea(m){
    const G=estado.geo,tipo=m.tipo;
    if(tipo==='APERTURA'||tipo==='AJUSTE')return null;
    let origen=G.pos(m.desde==='—'?'RECEPCIÓN':m.desde==='EN TRÁNSITO'?'RECEPCIÓN':m.desde),destino=G.pos(m.hacia==='EN TRÁNSITO'?'DESPACHO':m.hacia);
    if(!origen||!destino)return null;
    return {m,origen,destino,sale:tipo==='SALIDA'||tipo==='TRASLADO',entra:tipo==='INGRESO'};
  }
  // Punto desde donde el montacargas atiende una posición: en el pasillo (rack) o frente a la paleta (piso).
  const aproximacion=u=>u.rack?{x:u.x,z:u.az,dir:u.dir,y:u.y}:{x:u.x,z:u.z+1.9,dir:-1,y:u.y};
  function programar(t){
    const G=estado.geo,acc=[];
    let cx=carro.position.x,cz=carro.position.z,fy=0;
    const mover=(x,z,v=6.5)=>{
      const dx=x-cx,dz=z-cz,dist=Math.hypot(dx,dz);if(dist<0.02)return;
      const ox=cx,oz=cz;
      acc.push({dur:dist/v,run:u=>{carro.position.x=ox+dx*u;carro.position.z=oz+dz*u;carro.userData.objetivo=Math.atan2(dx,dz);}});cx=x;cz=z;
    };
    const camino=(a,b)=>{const r=G.ruta({x:cx,z:cz},{x:b.x,z:b.z});for(const [x,z] of r.slice(1))mover(x,z);};
    const izar=y=>{const y0=fy;if(Math.abs(y-y0)<0.01)return;acc.push({dur:Math.abs(y-y0)/1.5,run:u=>fijarHorquilla(y0+(y-y0)*u)});fy=y;};
    const orientar=dir=>acc.push({dur:0.45,run:()=>{carro.userData.objetivo=dir>0?0:Math.PI;}});
    const accion=fn=>acc.push({dur:0.05,run:u=>{if(u>=1)fn();}});
    const m=t.m,g=t.malla;
    const A=aproximacion(t.origen),B=aproximacion(t.destino);
    // 1) ir a recoger
    camino({x:cx,z:cz},A);orientar(A.dir);izar(t.origen.rack?t.origen.y+0.02:0.05);
    accion(()=>{horq.attach(g);g.position.set(0,0.05,0.75);g.rotation.set(0,0,0);});
    izar(t.origen.rack?t.origen.y+0.2:0.25);
    // 2) llevarla
    camino({x:cx,z:cz},B);orientar(B.dir);izar(t.destino.rack?t.destino.y+0.2:0.25);
    izar(t.destino.rack?t.destino.y+0.02:0.05);
    accion(()=>{paletas.attach(g);if(!t.sale){poner(g,t.destino);g.rotation.set(0,0,0);}});
    izar(0);
    t.acc=acc;t.i=0;t.u=0;
  }
  function iniciarTarea(t){
    const g=mallas.get(t.m.hu)||retenidas.get(t.m.hu);
    if(!g){return false;}
    t.malla=g;g.userData.enTarea=true;
    programar(t);return true;
  }
  function terminarTarea(t){
    const g=t.malla;g.userData.enTarea=false;
    if(t.sale||!estado.datos?.palets.some(p=>p.id===t.m.hu)){retenidas.delete(t.m.hu);g.parent?.remove(g);mallas.delete(t.m.hu);}
    else{poner(g,t.destino);g.rotation.set(0,0,0);}
  }
  function avanzarTareas(dt){
    if(!tarea&&cola.length){
      const t=cola.shift();
      if(!iniciarTarea(t)){return;}
      tarea=t;
    }
    if(!tarea)return;
    const rapido=cola.length>5?3:1;let t=tarea,resto=dt*rapido;
    while(resto>0&&t.i<t.acc.length){
      const a=t.acc[t.i],faltan=a.dur*(1-t.u);
      if(resto>=faltan){a.run(1);resto-=faltan;t.i++;t.u=0;}else{t.u+=resto/a.dur;a.run(t.u);resto=0;}
    }
    if(t.i>=t.acc.length){terminarTarea(t);tarea=null;}
  }
  function instantaneo(t){
    const g=mallas.get(t.m.hu)||retenidas.get(t.m.hu);if(!g)return;
    if(t.sale||!estado.datos.palets.some(p=>p.id===t.m.hu)){retenidas.delete(t.m.hu);g.parent?.remove(g);mallas.delete(t.m.hu);}
    else{poner(g,t.destino);g.userData.enTarea=false;}
  }

  // ---------- Datos → escena ----------
  function sincronizar(){
    const D=estado.datos,d=estado.layout;
    const visibles=D.palets.filter(p=>p.almacen===d.id),ids=new Set(visibles.map(p=>p.id));
    for(const [hu,g] of mallas)if(!ids.has(hu)&&!g.userData.enTarea&&![...retenidas.keys()].includes(hu)){paletas.remove(g);mallas.delete(hu);}
    for(const p of visibles){
      let g=mallas.get(p.id);
      if(!g){g=crearPaleta(p);mallas.set(p.id,g);paletas.add(g);const u=estado.geo.pos(p.ubicacion);if(u)poner(g,u);}
      pintarPaleta(g,p);
      if(!g.userData.enTarea){const u=estado.geo.pos(p.ubicacion);if(u&&g.parent===paletas)poner(g,u);}
    }
    if(estado.sel&&!ids.has(estado.sel))seleccionar(null);else if(estado.sel)ficharSel();
  }
  function reconstruirPaletas(){
    for(const g of [...paletas.children])paletas.remove(g);
    mallas.clear();retenidas.clear();cola.length=0;tarea=null;
  }
  function nuevosMovimientos(){
    const D=estado.datos,d=estado.layout;
    const lista=D.movimientos.filter(m=>m.almacen===d.id).sort((a,b)=>a.n-b.n);
    if(estado.ultimoN===null){estado.ultimoN=D.movimientos.reduce((t,m)=>Math.max(t,m.n),0);return [];}
    const nuevos=lista.filter(m=>m.n>estado.ultimoN);
    estado.ultimoN=Math.max(estado.ultimoN,...D.movimientos.map(m=>m.n));
    return nuevos;
  }
  function actualizar(v){
    const D=v.wms;if(!D)return;
    const prev=estado.datos;estado.datos=D;
    estado.almacenes=D.almacenes;
    if(!estado.almacen||!D.almacenes.some(a=>a.id===estado.almacen))estado.almacen=D.almacenes[0].id;
    const d=D.almacenes.find(a=>a.id===estado.almacen);
    const nuevaDist=!estado.layout||estado.layout.id!==d.id;
    if(nuevaDist){reconstruirPaletas();construir(d);estado.ultimoN=D.movimientos.reduce((t,m)=>Math.max(t,m.n),0);}
    else estado.layout=d;
    const nuevos=prev&&!nuevaDist?nuevosMovimientos():[];
    let k=0;
    // Cada movimiento nuevo con paleta visible se anima; si hay demasiados seguidos, los últimos se aplican de inmediato.
    for(const m of nuevos){
      const t=descripcionTarea(m);if(!t)continue;
      if(t.entra&&!mallas.has(m.hu)){
        const p=D.palets.find(x=>x.id===m.hu);if(!p)continue;
        t.origen={...t.origen,x:t.origen.x+(k%5-2)*1.4,z:t.origen.z+Math.floor(k/5)*1.3-1.5};k++;
        const g=crearPaleta(p);pintarPaleta(g,p);mallas.set(m.hu,g);paletas.add(g);poner(g,t.origen);g.userData.enTarea=true;
      }else if(t.sale){
        const g=mallas.get(m.hu);if(!g)continue;
        if(D.palets.some(p=>p.id===m.hu)){continue;}       // salida parcial: la paleta sigue, solo baja su altura
        retenidas.set(m.hu,g);g.userData.enTarea=true;
      }else{const g=mallas.get(m.hu);if(g)g.userData.enTarea=true;}
      if(cola.length>=10)instantaneo(t);else cola.push(t);
    }
    sincronizar();dibujarControles();pie();
  }

  // ---------- Selección y ficha ----------
  const rayo=new THREE.Raycaster(),puntero=new THREE.Vector2();
  function pick(ev){
    const r=lienzo.getBoundingClientRect();puntero.set((ev.clientX-r.left)/r.width*2-1,-((ev.clientY-r.top)/r.height)*2+1);
    rayo.setFromCamera(puntero,camara);
    const hit=rayo.intersectObjects(paletas.children,true).find(h=>h.object.isMesh&&h.object.userData.hu&&h.object.name!=='cubierta'&&h.object.name!=='film');
    return hit?hit.object.userData.hu:null;
  }
  function seleccionar(hu){
    if(estado.sel){mallas.get(estado.sel)?.getObjectByName('borde')&&(mallas.get(estado.sel).getObjectByName('borde').visible=false);}
    estado.sel=hu;
    if(hu){mallas.get(hu)&&(mallas.get(hu).getObjectByName('borde').visible=true);ficharSel();}else ficha.hidden=true;
  }
  function ficharSel(){
    const p=estado.datos.palets.find(x=>x.id===estado.sel);if(!p){ficha.hidden=true;return;}
    const dias=Math.round((Date.parse(p.vence)-Date.parse(estado.datos.hoy||new Date().toISOString().slice(0,10)))/864e5);
    const movs=estado.datos.movimientos.filter(m=>m.hu===p.id).slice(0,3);
    ficha.hidden=false;
    ficha.innerHTML=`<button class="e3d-x" aria-label="Cerrar">×</button><h3>${esc(p.id)}</h3><p class="e3d-sub">${esc(p.nombre)} · ${esc(p.lote)}</p>
      <dl><div><dt>Cajas</dt><dd>${p.cajas} de ${p.capacidad}</dd></div><div><dt>Ubicación</dt><dd>${esc(p.ubicacion)}</dd></div><div><dt>Calidad</dt><dd><span class="e3d-pt" style="background:#${(COLOR_ESTADO[p.estado]||0x16a34a).toString(16).padStart(6,'0')}"></span>${NOMBRE_ESTADO[p.estado]||esc(p.estado)}</dd></div><div><dt>Vence</dt><dd>${esc(p.vence)}</dd></div>${p.reservado?`<div><dt>Lote reservado</dt><dd>${p.reservado} cajas</dd></div>`:''}</dl>
      ${p.fefo?'<p class="e3d-fefo">Siguiente en salir (FEFO)</p>':''}
      ${movs.length?`<ul class="e3d-hist">${movs.map(m=>`<li><b>${esc(m.tipo.toLowerCase())}</b> ${esc(m.desde)} → ${esc(m.hacia)}<small>${esc(m.fecha)}</small></li>`).join('')}</ul>`:''}`;
    ficha.querySelector('.e3d-x').onclick=()=>seleccionar(null);
  }
  lienzo.addEventListener('pointerdown',e=>{lienzo._d=[e.clientX,e.clientY];});
  lienzo.addEventListener('pointerup',e=>{if(!lienzo._d||Math.hypot(e.clientX-lienzo._d[0],e.clientY-lienzo._d[1])>5)return;seleccionar(pick(e));});
  lienzo.addEventListener('pointermove',e=>{
    if(e.buttons)return;const hu=pick(e),p=hu&&estado.datos?.palets.find(x=>x.id===hu);
    lienzo.style.cursor=hu?'pointer':'grab';
    if(!p){tip.hidden=true;return;}
    const r=el.getBoundingClientRect();tip.hidden=false;tip.style.left=`${e.clientX-r.left+14}px`;tip.style.top=`${e.clientY-r.top+14}px`;
    tip.textContent=`${p.id} · ${p.nombre} · ${p.cajas} cajas · ${p.ubicacion}`;
  });
  lienzo.addEventListener('pointerleave',()=>{tip.hidden=true;});

  // ---------- Controles superpuestos ----------
  function dibujarControles(){
    const D=estado.datos;
    const alm=el.querySelector('.e3d-alm');
    alm.innerHTML=D.almacenes.map(a=>`<button role="tab" aria-selected="${a.id===estado.almacen}" data-a="${esc(a.id)}">${esc(a.nombre)}</button>`).join('');
    const f=estado.filtro||{},mios=D.palets.filter(p=>p.almacen===estado.almacen),prods=[...new Set(mios.map(p=>p.producto))];
    const cuenta=g=>mios.filter(g).reduce((t,p)=>t+p.cajas,0);
    const chip=(clave,color,texto,cajas,on)=>`<button data-f="${clave}" aria-pressed="${on}"><i style="background:${color}"></i>${esc(texto)}${cajas!=null?` <small>${cajas}</small>`:''}</button>`;
    const hexc=c=>'#'+c.toString(16).padStart(6,'0');
    el.querySelector('.e3d-filtro').innerHTML=prods.map(pr=>chip(`p:${pr}`,hexc(COLOR_PRODUCTO[pr]),mios.find(p=>p.producto===pr).nombre,null,f.producto===pr)).join('')
      +[['EN_INSPECCION','En inspección'],['RETENIDO','Retenido'],['RECHAZADO','Rechazado']].filter(([k])=>mios.some(p=>p.estado===k)).map(([k,t])=>chip(`e:${k}`,hexc(COLOR_ESTADO[k]),t,cuenta(p=>p.estado===k),f.estado===k)).join('')
      +(mios.some(p=>p.zona==='DSP')?chip('z:DSP','#16a34a','En muelle',cuenta(p=>p.zona==='DSP'),f.zona==='DSP'):'')
      +chip('fefo','#16a34a','Sale primero (FEFO)',null,!!f.fefo);
    const cam=el.querySelector('.e3d-camaras');
    if(!cam.children.length)cam.innerHTML=['general:Vista general','recepcion:Recepción','calidad:Calidad','despacho:Despacho'].map(x=>{const [k,t]=x.split(':');return `<button data-c="${k}">${t}</button>`;}).join('');
  }
  el.addEventListener('click',e=>{
    const a=e.target.closest('[data-a]');if(a){estado.almacen=a.dataset.a;estado.layout=null;seleccionar(null);actualizar({wms:estado.datos});return;}
    const f=e.target.closest('[data-f]');
    if(f){const [k,v]=f.dataset.f.split(':');const x={...estado.filtro};
      if(k==='p')x.producto=x.producto===v?undefined:v;else if(k==='e')x.estado=x.estado===v?undefined:v;else if(k==='z')x.zona=x.zona===v?undefined:v;else x.fefo=!x.fefo;
      estado.filtro=Object.values(x).some(Boolean)?x:null;
      for(const g of mallas.values())atenuar(g,g.userData.p);dibujarControles();return;}
    const c=e.target.closest('[data-c]');if(c)vistaCamara(c.dataset.c);
  });
  function pie(){
    const d=estado.datos.almacenes.find(a=>a.id===estado.almacen);
    el.querySelector('.e3d-pie').innerHTML=`<span><b>${d.paletas}</b> paletas</span><span><b>${d.cajas.toLocaleString('es-PE')}</b> cajas</span><span><b>${d.ocupacion}</b> % del rack</span>`;
  }

  // ---------- Cámara ----------
  let destinoCam=null;
  function vistaCamara(k,inmediato=false){
    const d=estado.layout;if(!d)return;
    const z=d.zonas;let t,p;
    const c=(x,zz)=>new THREE.Vector3(x,0,zz);
    if(k==='recepcion'){t=c(z.RECEPCION.x+z.RECEPCION.w/2,z.RECEPCION.z+z.RECEPCION.d/2);p=t.clone().add(new THREE.Vector3(7,9,12));}
    else if(k==='calidad'){t=c(z.INSP.x+z.INSP.w/2,z.INSP.z+7);p=t.clone().add(new THREE.Vector3(-4,11,13));}
    else if(k==='despacho'){t=c(z.DESPACHO.x+z.DESPACHO.w/2,z.DESPACHO.z+z.DESPACHO.d/2);p=t.clone().add(new THREE.Vector3(-7,9,12));}
    else{t=c(d.ancho*0.5,d.fondo*0.5);const L=Math.max(d.ancho,d.fondo*1.25);p=t.clone().add(new THREE.Vector3(L*0.02,L*0.9,L*0.62));}
    destinoCam={t,p};if(inmediato){ctrl.target.copy(t);camara.position.copy(p);destinoCam=null;}
  }

  // Desde la lista de zonas: lleva la cámara hasta una paleta y la deja seleccionada.
  function enfocar(hu){
    const D=estado.datos;if(!D)return;
    const p=D.palets.find(x=>x.id===hu);if(!p)return;
    if(p.almacen!==estado.almacen){estado.almacen=p.almacen;estado.layout=null;actualizar({wms:D});}
    const u=estado.geo.pos(p.ubicacion);if(!u)return;
    seleccionar(hu);
    const t=new THREE.Vector3(u.x,u.y,u.z);
    destinoCam={t,p:u.rack?t.clone().add(new THREE.Vector3(0,5.5,-8*(u.dir||1))):t.clone().add(new THREE.Vector3(2,6.5,9))};
  }

  // ---------- Bucle ----------
  let activo=false,ultimo=0;
  function ajustar(){const r=el.getBoundingClientRect();if(!r.width)return;renderer.setSize(r.width,r.height,false);camara.aspect=r.width/r.height;camara.updateProjectionMatrix();}
  new ResizeObserver(ajustar).observe(el);
  function cuadro(t){
    if(!activo)return;requestAnimationFrame(cuadro);
    if(!el.isConnected||document.hidden)return;
    const dt=Math.min(0.1,(t-ultimo)/1000||0.016);ultimo=t;
    if(destinoCam){ctrl.target.lerp(destinoCam.t,Math.min(1,dt*4));camara.position.lerp(destinoCam.p,Math.min(1,dt*4));if(camara.position.distanceTo(destinoCam.p)<0.1)destinoCam=null;}
    if(carro){carro.userData.rot+=(((carro.userData.objetivo-carro.userData.rot+Math.PI*3)%(Math.PI*2))-Math.PI)*Math.min(1,dt*9);carro.rotation.y=carro.userData.rot;}
    avanzarTareas(dt);
    ctrl.update();renderer.render(escena,camara);
  }
  return {el,actualizar,enfocar,activar(){if(activo)return;activo=true;ajustar();requestAnimationFrame(cuadro);},pausar(){activo=false;},
    // Para pruebas: estado observable sin tocar la escena.
    inspeccion:()=>({paletas:mallas.size,cola:cola.length,activa:!!tarea,almacen:estado.almacen,seleccion:estado.sel})};
}
