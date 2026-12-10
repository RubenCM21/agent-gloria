// Gemelo 3D de la planta de Huachipa: dibuja el estado de la producción y nada más. No genera órdenes, no mueve el reloj ni decide.
// Máquinas, tanques, cisternas, insumos y productos salen de `v.p3d`; cada pieza trae su código y las piezas con las que se relaciona.
import * as THREE from '/vendor/three-sie.js';
import {OrbitControls,RoomEnvironment} from '/vendor/three-sie.js';
import {etiqueta,esc,hex} from './escena-util.js';

export const COLOR_PRODUCTO={'PRD-001':0x2f6fcb,'PRD-002':0xc81929,'PRD-003':0x14a3a3};
export const COLOR_LINEA={'L-UHT':0x2f6fcb,'L-EVA':0xc81929,'L-FRE':0x14a3a3};
export const COLOR_INSUMO={'MAT-LECHE':0xf4f1e8,'MAT-ENV-UHT':0x9fb4d6,'MAT-ENV-EVA':0xd7a24a,'MAT-ENV-FRE':0x7fc4c4,'MAT-TAP-EVA':0xb8323b,'MAT-TAP-FRE':0x2c8c8c,'MAT-CAJ-12':0xb48a55,'MAT-CAJ-48':0xa07440,'MAT-ETQ':0xf2e7c9};
export const ESTADO_COLOR=est=>/CORRECTIVO|FALLA|DIAGNOSTICO/.test(est)?0xef4444:/ESPERA/.test(est)?0xf97316:/PREVENTIVO|REVISION/.test(est)?0xf59e0b:/PRUEBAS|SANITARIA|LIBERACION|INSTALACION/.test(est)?0x8b5cf6:est==='OPERANDO'?0x22c55e:0x94a3b8;
export const ESTADO_TEXTO={OPERANDO:'Operando',DISPONIBLE:'Disponible',EN_PREVENTIVO:'En preventivo',EN_CORRECTIVO:'En correctivo',EN_PRUEBAS:'En pruebas',EN_REVISION:'En revisión',EN_DIAGNOSTICO:'En diagnóstico',ESPERA_DE_RECURSOS:'Espera de recursos',EN_LIBERACION_SANITARIA:'Liberación sanitaria'};
const num=n=>Number(n).toLocaleString('es-PE');
const hh=m=>`${String(Math.floor(m/60)%24).padStart(2,'0')}:${String(Math.floor(m%60)).padStart(2,'0')}`;

export const MAT={
  inox:()=>new THREE.MeshStandardMaterial({color:0xcfd6df,metalness:0.9,roughness:0.28}),
  inoxMate:()=>new THREE.MeshStandardMaterial({color:0xb9c1cc,metalness:0.75,roughness:0.5}),
  pintado:c=>new THREE.MeshStandardMaterial({color:c,metalness:0.25,roughness:0.5}),
  goma:()=>new THREE.MeshStandardMaterial({color:0x2b2f36,roughness:0.9}),
  vidrio:()=>new THREE.MeshStandardMaterial({color:0x9ec8e6,metalness:0.1,roughness:0.05,transparent:true,opacity:0.35}),
  madera:()=>new THREE.MeshStandardMaterial({color:0xb48a55,roughness:0.85}),
  carton:c=>new THREE.MeshStandardMaterial({color:c,roughness:0.8})
};
export const cil=(r,h,m,seg=28)=>new THREE.Mesh(new THREE.CylinderGeometry(r,r,h,seg),m);
export const caja=(w,h,d,m)=>new THREE.Mesh(new THREE.BoxGeometry(w,h,d),m);
export function en(o,x,y,z,pad){o.position.set(x,y,z);pad?.add(o);return o;}
export const sombra=g=>{g.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;}});return g;};

// ---------- Modelos de máquina (cada familia tiene su propia forma; el tamaño total es el del catálogo) ----------
export function modelo(forma,[w,h,d],color){
  const g=new THREE.Group(),inox=MAT.inox(),mate=MAT.inoxMate(),pin=MAT.pintado(color);
  const bastidor=(ax=w,az=d,alto=0.35)=>{const b=caja(ax,alto,az,MAT.pintado(0x39424f));b.position.y=alto/2;g.add(b);return alto;};
  const patas=(r,x,z,alto)=>{for(const [a,b] of [[-1,-1],[1,-1],[-1,1],[1,1]])en(cil(0.06,alto,mate,8),x+a*r,alto/2,z+b*r,g);};
  switch(forma){
    case 'tanque':{const r=Math.min(w,d)/2*0.86,alto=h-0.75;patas(r*0.75,0,0,0.75);en(cil(r,alto,inox,36),0,0.75+alto/2,0,g);
      const cup=new THREE.Mesh(new THREE.SphereGeometry(r,32,12,0,Math.PI*2,0,Math.PI/2),inox);cup.position.y=0.75+alto;g.add(cup);
      en(cil(0.22,0.12,mate,16),r*0.4,0.75+alto+r*0.9,0,g);en(cil(0.05,alto*0.7,mate,8),r+0.12,0.75+alto*0.5,0,g);break;}
    case 'bomba':{bastidor(w,d,0.3);const c=cil(0.5,w*0.7,inox,24);c.rotation.z=Math.PI/2;en(c,-w*0.08,0.95,0,g);const m=caja(0.7,0.65,0.65,pin);en(m,w*0.35,0.65,0,g);
      en(cil(0.18,0.9,inox,16),-w*0.35,0.75,d*0.2,g);break;}
    case 'intercambiador':{bastidor(w,d,0.3);for(const [y,r] of [[0.75,0.36],[1.35,0.36],[1.95,0.3]]){const c=cil(r,w*0.92,inox,28);c.rotation.z=Math.PI/2;en(c,0,y,-d*0.15,g);
        for(const x of [-1,1])en(cil(r*1.08,0.1,mate,28),x*w*0.46,y,-d*0.15,g).rotation.z=Math.PI/2;}
      en(caja(0.9,1.5,0.5,pin),w*0.3,1.05,d*0.36,g);en(caja(0.7,0.45,0.04,MAT.vidrio()),w*0.3,1.35,d*0.62,g);break;}
    case 'llenadora':{bastidor(w,d,0.4);en(caja(w*0.8,h-0.8,d*0.8,pin),0,0.4+(h-0.8)/2,0,g);en(caja(w*0.78,h-1.3,0.05,MAT.vidrio()),0,0.55+(h-1.3)/2,d*0.41,g);
      en(cil(0.32,0.5,inox,20),0,h-0.1,0,g);en(caja(0.5,0.3,0.05,MAT.pintado(0x0f2763)),w*0.28,h-0.55,d*0.41,g);break;}
    case 'empaquetadora':{bastidor(w,d,0.4);en(caja(w*0.55,h-0.7,d*0.9,pin),-w*0.12,0.4+(h-0.7)/2,0,g);en(caja(w*0.38,0.18,d*0.5,MAT.goma()),w*0.3,0.55,0,g);
      en(caja(0.04,h-1.1,d*0.9,MAT.vidrio()),w*0.18,0.5+(h-1.1)/2,0,g);break;}
    case 'torre':{const r=Math.min(w,d)/2*0.5;patas(r*1.2,-w*0.12,0,0.9);en(cil(r,h-1.8,inox,32),-w*0.12,0.9+(h-1.8)/2,0,g);
      const cono=new THREE.Mesh(new THREE.ConeGeometry(r,0.9,32),inox);cono.position.set(-w*0.12,h-0.45,0);g.add(cono);
      const c=cil(r*0.55,w*0.5,inox,24);c.rotation.z=Math.PI/2;en(c,w*0.2,h*0.55,-d*0.2,g);en(cil(0.1,h*0.5,mate,10),w*0.4,h*0.3,d*0.2,g);break;}
    case 'autoclave':{bastidor(w,d,0.5);const c=cil(Math.min(h,d)*0.38,w*0.9,inox,32);c.rotation.z=Math.PI/2;en(c,0,h*0.48,0,g);
      const p=cil(Math.min(h,d)*0.4,0.08,MAT.pintado(0x39424f),32);p.rotation.z=Math.PI/2;en(p,w*0.46,h*0.48,0,g);en(cil(0.08,0.9,mate,8),-w*0.3,h*0.95,0,g);break;}
    case 'frio':{bastidor(w,d,0.3);en(caja(w*0.9,h-0.7,d*0.9,MAT.pintado(0xe8edf3)),0,0.3+(h-0.7)/2,0,g);
      for(const x of [-0.3,0.3])en(cil(0.5,0.12,MAT.goma(),24),x*w,h-0.28,0,g);break;}
    case 'cip':{bastidor(w,d,0.25);for(const x of [-1,0,1])en(cil(0.5,h-0.5,inox,28),x*w*0.3,0.25+(h-0.5)/2,-d*0.12,g);en(caja(0.8,1.3,0.5,pin),w*0.35,0.9,d*0.34,g);break;}
    case 'caldera':{bastidor(w,d,0.3);const c=cil(Math.min(h,d)*0.38,w*0.7,MAT.pintado(0x59616e),32);c.rotation.z=Math.PI/2;en(c,-w*0.1,h*0.4,0,g);
      en(cil(0.18,h*0.9,MAT.pintado(0x39424f),14),w*0.32,h*0.5,0,g);en(cil(0.06,0.9,mate,8),-w*0.4,h*0.75,d*0.2,g);break;}
    default:en(caja(w,h,d,pin),0,h/2,0,g);
  }
  return sombra(g);
}

// ---------- Camiones cisterna sencillos ----------
function cisterna(color){
  const g=new THREE.Group(),inox=MAT.inox();
  en(caja(2.2,0.28,7.4,MAT.pintado(0x2b2f36)),0,0.55,0,g);
  const c=cil(1.0,6.0,inox,30);c.rotation.x=Math.PI/2;en(c,0,1.65,-0.5,g);
  en(caja(2.1,1.8,1.9,MAT.pintado(color)),0,1.45,3.0,g);en(caja(1.9,0.7,0.05,MAT.vidrio()),0,1.95,4.0,g);
  for(const z of [-2.7,-1.7,2.7])for(const x of [-1,1]){const r=cil(0.5,0.35,MAT.goma(),20);r.rotation.z=Math.PI/2;en(r,x*1.05,0.5,z,g);}
  return sombra(g);
}

const FICHAS={maquina:'Máquina',tanque:'Tanque de leche',cisterna:'Cisterna',insumo:'Insumo',producto:'Producto terminado'};

export function crearPlanta3D(){
  const el=document.createElement('div');el.className='e3d e3d-planta3';
  el.innerHTML=`<canvas class="e3d-lienzo" aria-label="Planta de producción en 3D"></canvas>
    <div class="e3d-sup"><div class="e3d-filtro p3-capas" role="group" aria-label="Capas"></div>
      <form class="e3d-buscar" role="search"><input type="search" placeholder="Código: M05, MAT-ETQ, TQ-LC-1…" aria-label="Buscar por código" autocomplete="off"><button type="submit">Ir</button></form></div>
    <div class="e3d-camaras" role="group" aria-label="Cámara"></div><div class="e3d-hora" aria-live="off"></div>
    <div class="e3d-tip" hidden></div><aside class="e3d-ficha" hidden></aside><div class="e3d-pie"></div>`;
  const lienzo=el.querySelector('canvas'),tip=el.querySelector('.e3d-tip'),ficha=el.querySelector('.e3d-ficha'),horaEl=el.querySelector('.e3d-hora'),pie=el.querySelector('.e3d-pie');
  let renderer;
  try{renderer=new THREE.WebGLRenderer({canvas:lienzo,antialias:true,powerPreference:'high-performance'});}
  catch{el.innerHTML='<p class="e3d-sin">Este navegador no puede mostrar la vista 3D. Los datos de la planta están en las otras pestañas.</p>';return {el,actualizar(){},activar(){},pausar(){},expandido:()=>false};}
  renderer.setPixelRatio(Math.min(devicePixelRatio||1,2));
  renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.0;
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;

  const escena=new THREE.Scene();escena.background=new THREE.Color(0xdfe6ef);escena.fog=new THREE.Fog(0xdfe6ef,90,260);
  try{const pm=new THREE.PMREMGenerator(renderer);escena.environment=pm.fromScene(new RoomEnvironment(),0.04).texture;}catch{/* sin reflejos: queda la luz directa */}
  const camara=new THREE.PerspectiveCamera(40,1,0.3,600);
  const ctrl=new OrbitControls(camara,lienzo);ctrl.enableDamping=true;ctrl.dampingFactor=0.08;ctrl.maxPolarAngle=Math.PI/2-0.02;ctrl.minDistance=3;ctrl.maxDistance=140;ctrl.screenSpacePanning=false;
  escena.add(new THREE.HemisphereLight(0xffffff,0xb7c1d0,0.7));
  const sol=new THREE.DirectionalLight(0xfff6e6,2.1);sol.position.set(-30,50,26);sol.castShadow=true;sol.shadow.mapSize.set(2048,2048);
  Object.assign(sol.shadow.camera,{left:-60,right:60,top:50,bottom:-50,near:1,far:160});sol.shadow.bias=-0.0004;sol.shadow.normalBias=0.04;escena.add(sol);

  const fijo=new THREE.Group(),capaMaq=new THREE.Group(),capaIns=new THREE.Group(),capaProd=new THREE.Group(),capaLeche=new THREE.Group(),capaFlujo=new THREE.Group(),rot=new THREE.Group();
  escena.add(fijo,capaMaq,capaIns,capaProd,capaLeche,capaFlujo,rot);
  const E={v:null,P:null,activo:false,expandido:false,sel:null,modo:'general',capas:{maq:true,ins:true,prod:true,leche:true,flujo:true},
    maq:new Map(),objetos:[],pulsos:[],lamparas:new Map(),nivel:new Map(),hover:null,construido:false,huella:'',trab:null,camTarget:new THREE.Vector3(),camPos:new THREE.Vector3(),anim:null};
  const resaltado=new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1,1,1)),new THREE.LineBasicMaterial({color:0x0b5fff}));resaltado.visible=false;resaltado.renderOrder=9;escena.add(resaltado);
  const enlaces=new THREE.Group();escena.add(enlaces);

  // ---------- Escenario fijo: piso, zonas, muros, rotulos ----------
  function escenario(P){
    fijo.clear();rot.clear();
    const suelo=new THREE.Mesh(new THREE.PlaneGeometry(96,60),new THREE.MeshStandardMaterial({color:0xe4e7ec,roughness:0.78,metalness:0.05}));suelo.rotation.x=-Math.PI/2;suelo.position.set(-3,0,-2);suelo.receiveShadow=true;fijo.add(suelo);
    const rej=new THREE.GridHelper(96,48,0xc8cfdb,0xd5dbe5);rej.position.set(-3,0.01,-2);rej.material.transparent=true;rej.material.opacity=0.5;fijo.add(rej);
    const muro=new THREE.MeshStandardMaterial({color:0xd0d6e0,roughness:0.9});
    for(const [w,h,d,x,z] of [[96,2.4,0.3,-3,-32],[96,2.4,0.3,-3,28],[0.3,2.4,60,-51,-2],[0.3,2.4,60,45,-2]]){const m=caja(w,h,d,muro);m.position.set(x,h/2,z);m.castShadow=m.receiveShadow=true;fijo.add(m);}
    // Franja de color por línea: marca por dónde pasa el producto.
    for(const l of P.lineas){
      const ms=l.etapas.map(id=>P.maquinas.find(m=>m.slot===id)).filter(Boolean);if(ms.length<2)continue;
      const xs=ms.map(m=>m.pos[0]),zs=ms.map(m=>m.pos[1]),x0=Math.min(...xs)-3,x1=Math.max(...xs)+3,zc=zs.reduce((a,b)=>a+b,0)/zs.length;
      const f=new THREE.Mesh(new THREE.PlaneGeometry(x1-x0,6.4),new THREE.MeshBasicMaterial({color:COLOR_LINEA[l.id]||0x6b7a99,transparent:true,opacity:0.1,depthWrite:false}));f.rotation.x=-Math.PI/2;f.position.set((x0+x1)/2,0.015,zc);fijo.add(f);
      const t=etiqueta(`${l.id} · ${P.productos.find(p=>p.id===l.producto)?.corto||''}`,{color:hex(COLOR_LINEA[l.id]||0x33436b),tam:34,escala:0.03});t.position.set(x0+4,0.3,zc+3.3);fijo.add(t);
    }
    const zonas=[['Recepción y acopio de leche',-37.5,0,16,18,0x8b5cf6],['Servicios industriales',-14,-18,36,6,0x64748b],['Producto terminado',36,0,12,40,0x16a34a]];
    for(const [n,x,z,w,d,c] of zonas){const p=new THREE.Mesh(new THREE.PlaneGeometry(w,d),new THREE.MeshBasicMaterial({color:c,transparent:true,opacity:0.1,depthWrite:false}));p.rotation.x=-Math.PI/2;p.position.set(x,0.016,z);fijo.add(p);
      const l=new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(w,d)),new THREE.LineBasicMaterial({color:c}));l.rotation.x=-Math.PI/2;l.position.set(x,0.02,z);fijo.add(l);
      const t=etiqueta(n,{color:hex(c),tam:30,escala:0.026});t.position.set(x,0.4,z+d/2-0.8);fijo.add(t);}
    // Calle de acceso de las cisternas
    const calle=new THREE.Mesh(new THREE.PlaneGeometry(10,60),new THREE.MeshStandardMaterial({color:0x6c7480,roughness:0.95}));calle.rotation.x=-Math.PI/2;calle.position.set(-56,0.012,-2);calle.receiveShadow=true;fijo.add(calle);
    for(let z=-28;z<26;z+=4){const r=caja(0.25,0.01,1.8,new THREE.MeshBasicMaterial({color:0xf5f1da}));r.position.set(-56,0.02,z);fijo.add(r);}
  }

  // ---------- Máquinas (se crean una vez por código de posición) ----------
  function maquinas(P){
    capaMaq.clear();E.maq.clear();E.lamparas.clear();E.objetos=[];
    for(const m of P.maquinas){
      const col=COLOR_LINEA[m.lineas[0]]||0x64748b,g=new THREE.Group();g.position.set(m.pos[0],0,m.pos[1]);
      g.add(modelo(m.forma,m.dim,m.lineas.length===1?col:0x4b5563));
      const lampara=new THREE.Mesh(new THREE.SphereGeometry(0.22,16,12),new THREE.MeshStandardMaterial({color:0x94a3b8,emissive:0x94a3b8,emissiveIntensity:0.9}));lampara.position.set(0,m.dim[1]+0.5,0);g.add(lampara);
      const t=etiqueta(`${m.slot} ${m.nombre}`,{color:'#1f2a44',tam:30,escala:0.022,fondo:'rgba(255,255,255,.88)'});t.position.set(0,m.dim[1]+1.3,0);g.add(t);
      g.userData={tipo:'maquina',slot:m.slot};g.traverse(o=>{if(o.isMesh)o.userData.dueno=g;});
      capaMaq.add(g);E.maq.set(m.slot,g);E.lamparas.set(m.slot,lampara);E.objetos.push(g);
    }
  }
  const pos=(slot)=>{const m=E.P.maquinas.find(x=>x.slot===slot);return m?new THREE.Vector3(m.pos[0],0,m.pos[1]):null;};

  // ---------- Tuberías y flujo de producto ----------
  function flujo(P){
    capaFlujo.clear();E.pulsos=[];
    const tubo=new THREE.MeshStandardMaterial({color:0xbfc7d2,metalness:0.8,roughness:0.35});
    const unir=(a,b,color,y=0.55,r=0.09,linea=null,etapa=null)=>{
      if(!a||!b)return;const A=new THREE.Vector3(a.x,y,a.z),B=new THREE.Vector3(b.x,y,b.z),cod=new THREE.Vector3(B.x,y,A.z);
      for(const [p,q] of [[A,cod],[cod,B]]){const L=p.distanceTo(q);if(L<0.05)continue;const c=cil(r,L,tubo,10);c.position.copy(p).add(q).multiplyScalar(0.5);c.lookAt(q);c.rotateX(Math.PI/2);c.castShadow=true;capaFlujo.add(c);}
      const trayecto=[A,cod,B];
      if(linea)for(let i=0;i<3;i++){const s=new THREE.Mesh(new THREE.SphereGeometry(r*1.6,10,8),new THREE.MeshStandardMaterial({color,emissive:color,emissiveIntensity:0.6}));s.visible=false;capaFlujo.add(s);E.pulsos.push({s,trayecto,off:i/3,linea,etapa});}
    };
    for(const l of P.lineas){
      for(let i=0;i<l.etapas.length-1;i++){const a=P.maquinas.find(m=>m.slot===l.etapas[i]),b=P.maquinas.find(m=>m.slot===l.etapas[i+1]);
        unir(a&&{x:a.pos[0]+a.dim[0]/2,z:a.pos[1]},b&&{x:b.pos[0]-b.dim[0]/2,z:b.pos[1]},COLOR_PRODUCTO[l.producto]||0x2f6fcb,0.6,0.09,l.id,l.etapas[i+1]);}
      for(const sv of l.servicios){const s=P.maquinas.find(m=>m.slot===sv);for(const id of l.etapas.slice(0,3)){const m=P.maquinas.find(x=>x.slot===id);if(s&&m&&sv==='M17')unir({x:s.pos[0],z:s.pos[1]+s.dim[2]/2},{x:m.pos[0],z:m.pos[1]-m.dim[2]/2},0xd9dde4,2.4,0.05);}}
    }
    // Leche cruda → recepción (M01)
    const m1=P.maquinas.find(m=>m.slot==='M01');for(const t of P.tanques)if(m1)unir({x:t.pos[0]+2,z:t.pos[1]},{x:m1.pos[0]-m1.dim[0]/2,z:m1.pos[1]},0xf4f1e8,0.45,0.1);
  }

  // ---------- Cosas que cambian: tanques, cisternas, insumos, productos ----------
  function dinamicos(P){
    capaLeche.clear();capaIns.clear();capaProd.clear();E.nivel.clear();
    const lech=new THREE.MeshStandardMaterial({color:0xfaf6ec,roughness:0.4,emissive:0x1a1a14});
    for(const t of P.tanques){
      const g=new THREE.Group();g.position.set(t.pos[0],0,t.pos[1]);
      const casco=cil(1.6,5,new THREE.MeshStandardMaterial({color:0xd5dbe3,metalness:0.9,roughness:0.25,transparent:true,opacity:0.55}),40);casco.position.y=2.9;g.add(casco);
      const n=Math.max(0.02,Math.min(1,t.pct/100)),nivel=cil(1.52,4.7*n,lech,36);nivel.position.y=0.55+2.35*n;g.add(nivel);
      for(const a of [0,2.1,4.2])en(cil(0.08,1.0,MAT.inoxMate(),8),Math.cos(a)*1.25,0.5,Math.sin(a)*1.25,g);
      const cup=new THREE.Mesh(new THREE.SphereGeometry(1.6,32,10,0,Math.PI*2,0,Math.PI/2),MAT.inox());cup.position.y=5.4;g.add(cup);
      const et=etiqueta(`${t.id} · ${t.pct} % · ${num(t.litros)} L`,{color:'#1f2a44',tam:28,escala:0.022,fondo:'rgba(255,255,255,.9)'});et.position.set(0,8.2,0);g.add(et);
      g.userData={tipo:'tanque',id:t.id};g.traverse(o=>{if(o.isMesh)o.userData.dueno=g;});sombra(g);capaLeche.add(g);
    }
    // Cisternas: en el patio si están operativas, sobre la calle si están en ruta, en taller si están en mantenimiento
    const patio=P.cisternas.filter(c=>!P.viajes.some(v=>v.cisterna===c.id&&v.estado==='EN_RUTA'));
    patio.forEach((c,i)=>{const g=cisterna(c.estado==='OPERATIVA'?0x1f6feb:c.estado==='MANTENIMIENTO'?0xf59e0b:0x8b5cf6);g.rotation.y=Math.PI/2;g.position.set(-45.5,0,-12+i*6.5);
      const et=etiqueta(`${c.id} · ${c.estado}`,{color:'#1f2a44',tam:26,escala:0.02,fondo:'rgba(255,255,255,.9)'});et.position.set(0,4,0);g.add(et);
      g.userData={tipo:'cisterna',id:c.id};g.traverse(o=>{if(o.isMesh)o.userData.dueno=g;});capaLeche.add(g);});
    for(const v of P.viajes.filter(x=>x.estado==='EN_RUTA')){const g=cisterna(0x1f6feb);g.position.set(-56,0,26-v.progreso*52);g.rotation.y=Math.PI;
      const et=etiqueta(`${v.cisterna} en ruta · ${num(v.litros)} L`,{color:'#1f2a44',tam:26,escala:0.02,fondo:'rgba(255,255,255,.9)'});et.position.set(0,4,0);g.add(et);
      g.userData={tipo:'cisterna',id:v.cisterna};g.traverse(o=>{if(o.isMesh)o.userData.dueno=g;});capaLeche.add(g);}
    // Insumos: una pila de paletas junto a la máquina que los consume
    const usados=new Map();
    for(const i of P.insumos){
      const etapa=i.etapas[0],m=etapa&&P.maquinas.find(x=>x.slot===etapa);if(!m)continue;
      const k=usados.get(m.slot)||0;usados.set(m.slot,k+1);
      const g=new THREE.Group(),col=COLOR_INSUMO[i.id]||0xc9b27c,n=Math.max(1,Math.min(5,Math.ceil(Math.log10(Math.max(1,i.stock))+0.3)));
      for(let j=0;j<n;j++){const p=caja(1.1,0.14,1.1,MAT.madera());p.position.y=0.07+j*0.85;g.add(p);const c=caja(1.0,0.7,1.0,MAT.carton(col));c.position.y=0.5+j*0.85;g.add(c);}
      g.position.set(m.pos[0]-m.dim[0]/2+0.8+k*1.5,0,m.pos[1]+m.dim[2]/2+1.6);
      const et=etiqueta(i.id.replace('MAT-',''),{color:i.alerta?'#b42318':'#1f2a44',tam:24,escala:0.018,fondo:'rgba(255,255,255,.88)'});et.position.set(0,n*0.85+0.7,0);g.add(et);
      g.userData={tipo:'insumo',id:i.id};g.traverse(o=>{if(o.isMesh)o.userData.dueno=g;});sombra(g);capaIns.add(g);
    }
    // Producto terminado: paletas al final de cada línea (liberado en color, en inspección con borde ámbar)
    const fin={'PRD-001':'M06','PRD-002':'M11','PRD-003':'M15'};
    for(const p of P.productos){
      const m=P.maquinas.find(x=>x.slot===fin[p.id]);if(!m)continue;
      const total=p.liberado+p.inspeccion+p.retenido,n=Math.min(18,Math.ceil(total/60)),g=new THREE.Group();
      for(let j=0;j<n;j++){const base=caja(1.2,0.14,1.0,MAT.madera()),ix=j%6,iz=Math.floor(j/6);
        base.position.set(ix*1.35,0.07,iz*1.2);g.add(base);const lib=j*60<p.liberado;
        const c=caja(1.1,1.0,0.9,MAT.carton(lib?COLOR_PRODUCTO[p.id]:p.retenido&&j*60>=p.liberado+p.inspeccion?0xdc2626:0xf59e0b));c.position.set(ix*1.35,0.65,iz*1.2);g.add(c);}
      g.position.set(m.pos[0]+m.dim[0]/2+2.2,0,m.pos[1]-1.2);
      const et=etiqueta(`${p.corto} · ${num(p.liberado)} libres`,{color:hex(COLOR_PRODUCTO[p.id]),tam:28,escala:0.022,fondo:'rgba(255,255,255,.9)'});et.position.set(3.4,2.6,0.6);g.add(et);
      g.userData={tipo:'producto',id:p.id};g.traverse(o=>{if(o.isMesh)o.userData.dueno=g;});sombra(g);capaProd.add(g);
    }
  }

  // ---------- Actualización con el estado ----------
  function estados(P){
    for(const m of P.maquinas){const l=E.lamparas.get(m.slot);if(!l)continue;const c=ESTADO_COLOR(m.estado);l.material.color.setHex(c);l.material.emissive.setHex(c);l.userData.parpadea=/CORRECTIVO|FALLA/.test(m.estado);}
    horaEl.innerHTML=`<b>${hh(P.abs%1440)}</b><small>${P.hoy.slice(8)}/${P.hoy.slice(5,7)}</small>`;
    const enMarcha=P.ejecucion.map(e=>`<span><i style="background:#${COLOR_PRODUCTO[e.producto].toString(16).padStart(6,'0')}"></i>${esc(e.op)} ${e.progreso} %</span>`).join('');
    pie.innerHTML=`${enMarcha||'<span>Ninguna orden en ejecución</span>'}<span><i style="background:#22c55e"></i>Operando</span><span><i style="background:#f59e0b"></i>Preventivo</span><span><i style="background:#ef4444"></i>Correctivo</span><span><i style="background:#8b5cf6"></i>Pruebas / liberación</span>`;
    for(const p of E.pulsos){const e=P.ejecucion.find(x=>x.linea===p.linea),et=e?.etapas.find(x=>x.id===p.etapa);p.s.visible=!!(e&&et&&et.estado==='PROCESANDO');}
  }
  const huellaDe=P=>`${P.ejecucion.map(e=>e.op).join()}|${P.tanques.map(t=>t.pct).join()}|${P.cisternas.map(c=>c.estado).join()}|${P.viajes.map(v=>v.estado+Math.round(v.progreso*20)).join()}|${P.insumos.map(i=>Math.round(Math.log10(Math.max(1,i.stock))*3)+(i.alerta||'')).join()}|${P.productos.map(p=>`${Math.ceil((p.liberado+p.inspeccion+p.retenido)/60)}${p.inspeccion?'i':''}`).join()}|${P.maquinas.map(m=>m.id).join()}`;

  // ---------- Fichas con relaciones ----------
  const nombreIns=id=>E.P.insumos.find(i=>i.id===id)?.nombre||id,nombreProd=id=>E.P.productos.find(p=>p.id===id)?.corto||id,nombreMaq=id=>E.P.maquinas.find(m=>m.slot===id)?.nombre||id;
  const enlace=(tipo,id,texto)=>`<button type="button" class="p3-rel" data-ir="${tipo}:${esc(id)}">${esc(texto)}</button>`;
  function contenido(tipo,id){
    const P=E.P;
    if(tipo==='maquina'){const m=P.maquinas.find(x=>x.slot===id||x.id===id);if(!m)return null;
      const sig=P.lineas.flatMap(l=>{const i=l.etapas.indexOf(m.slot);return i>=0?[[l.etapas[i-1],l.etapas[i+1]]]:[];});
      const ant=[...new Set(sig.map(x=>x[0]).filter(Boolean))],pos=[...new Set(sig.map(x=>x[1]).filter(Boolean))];
      return {titulo:`${m.id} · ${m.nombre}`,sub:`${m.familia.replaceAll('_',' ').toLowerCase()} · ${m.modo.toLowerCase()}`,
        filas:[['Estado',ESTADO_TEXTO[m.estado]||m.estado],['Detalle',m.detalle||'—'],m.condicion?[m.condicion.nombre,`${m.condicion.valor} de ${m.condicion.limite} ${m.condicion.unidad}`]:null,['Disponibilidad',m.disponibilidad==null?'N/D':`${m.disponibilidad} %`],['Personal por turno',m.personal??'—'],m.ot?['Orden de mantenimiento',m.ot]:null,
          m.trabajando?['Procesando',`${m.trabajando.op} · ${m.trabajando.progreso} %`]:null].filter(Boolean),
        rel:[['Líneas',m.lineas.map(l=>`<span class="p3-chip" style="--c:#${(COLOR_LINEA[l]||0x6b7a99).toString(16).padStart(6,'0')}">${esc(l)}</span>`).join('')||'—'],
          ['Recibe de',ant.map(a=>enlace('maquina',a,`${a} ${nombreMaq(a)}`)).join('')||'Leche cruda de los tanques'],['Entrega a',pos.map(a=>enlace('maquina',a,`${a} ${nombreMaq(a)}`)).join('')||'Almacén de producto terminado'],
          ['Consume',m.insumos.map(i=>enlace('insumo',i,`${i} · ${nombreIns(i)}`)).join('')||'—'],['Productos',m.productos.map(p=>enlace('producto',p,`${p} · ${nombreProd(p)}`)).join('')||'—'],
          ['Mantenimiento próximo',m.proximas.map(o=>`${esc(o.id)} (${esc(o.tipo.toLowerCase())}, ${esc(o.fecha)})`).join('<br>')||'—']],
        enlaces:[m.slot,...ant,...pos],cuerpo:m.slot};}
    if(tipo==='insumo'){const i=P.insumos.find(x=>x.id===id);if(!i)return null;
      return {titulo:`${i.id}`,sub:i.nombre,filas:[['Existencia',`${num(i.stock)} ${i.unidad}`],['Alerta',i.alerta||'Sin alerta']],
        rel:[['Se usa en',i.etapas.map(e=>enlace('maquina',e,`${e} ${nombreMaq(e)}`)).join('')||'—'],['Productos',i.productos.map(p=>enlace('producto',p,`${p} · ${nombreProd(p)}`)).join('')||'—']],enlaces:i.etapas,cuerpo:i.etapas[0]};}
    if(tipo==='producto'){const p=P.productos.find(x=>x.id===id);if(!p)return null;
      return {titulo:p.id,sub:p.nombre,filas:[['Liberado',`${num(p.liberado)} cajas`],['En inspección',`${num(p.inspeccion)} cajas`],['Retenido',`${num(p.retenido)} cajas`],['Reservado a pedidos',`${num(p.reservadas)} cajas`]],
        rel:[['Línea',enlace('maquina',P.lineas.find(l=>l.producto===p.id)?.etapas[0]||'M01',p.linea)],['Receta',p.receta.map(r=>enlace('insumo',r.material,`${r.material.replace('MAT-','')} ×${r.porCaja} en ${r.etapa}`)).join('')],
          ['Lotes',p.lotes.map(l=>`<span class="p3-lote">${esc(l.id)} · ${num(l.cajas)} · ${esc(l.estado.replace('EN_','').toLowerCase())}</span>`).join('')||'—']],enlaces:P.lineas.find(l=>l.producto===p.id)?.etapas||[],cuerpo:fin(p.id)};}
    if(tipo==='tanque'){const t=P.tanques.find(x=>x.id===id);if(!t)return null;
      return {titulo:t.id,sub:t.nombre,filas:[['Nivel',`${num(t.litros)} de ${num(t.capacidadL)} L (${t.pct} %)`],['Temperatura',`${t.temperatura} °C`]],rel:[['Lotes de leche',t.lotes.map(l=>`<span class="p3-lote">${esc(l)}</span>`).join('')||'—'],['Alimenta a',enlace('maquina','M01','M01 '+nombreMaq('M01'))]],enlaces:['M01'],cuerpo:null};}
    if(tipo==='cisterna'){const c=P.cisternas.find(x=>x.id===id);if(!c)return null;const v=P.viajes.find(x=>x.cisterna===id);
      return {titulo:c.id,sub:c.nombre,filas:[['Estado',c.estado],['Capacidad',`${num(c.capacidadL)} L`],v?['Viaje',`${v.id} · ${v.estado.replaceAll('_',' ').toLowerCase()} · ${num(v.litros)} L`]:null].filter(Boolean),rel:[['Descarga en',P.tanques.map(t=>enlace('tanque',t.id,t.id)).join('')]],enlaces:[],cuerpo:null};}
    return null;
  }
  const fin=p=>({'PRD-001':'M06','PRD-002':'M11','PRD-003':'M15'}[p]);
  function mostrarFicha(tipo,id){
    const c=contenido(tipo,id);if(!c){ficha.hidden=true;return;}
    ficha.hidden=false;
    ficha.innerHTML=`<button class="e3d-x" type="button" aria-label="Cerrar" data-cerrar>×</button><h3>${esc(c.titulo)}</h3><p class="e3d-sub">${esc(c.sub)} <span class="p3-tipo">${FICHAS[tipo]}</span></p>
      <dl>${c.filas.map(([k,v])=>`<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      <div class="p3-relaciones">${c.rel.map(([k,v])=>`<p><small>${esc(k)}</small><span>${v}</span></p>`).join('')}</div>`;
    // Líneas de relación hacia lo conectado
    enlaces.clear();
    const origen=posDe(tipo,id);
    if(origen)for(const slot of c.enlaces||[]){const q=pos(slot);if(!q)continue;
      const geo=new THREE.BufferGeometry().setFromPoints([origen.clone().setY(3.2),q.clone().setY(3.2)]);
      const l=new THREE.Line(geo,new THREE.LineDashedMaterial({color:0x0b5fff,dashSize:0.6,gapSize:0.35}));l.computeLineDistances();l.renderOrder=8;enlaces.add(l);}
  }
  function posDe(tipo,id){
    if(tipo==='maquina'){const m=E.P.maquinas.find(x=>x.slot===id||x.id===id);return m?new THREE.Vector3(m.pos[0],0,m.pos[1]):null;}
    const g=[...capaIns.children,...capaProd.children,...capaLeche.children].find(o=>o.userData.tipo===tipo&&o.userData.id===id);
    return g?g.position.clone():null;
  }
  function seleccionar(tipo,id,{mover=true}={}){
    E.sel=tipo?{tipo,id}:null;enlaces.clear();
    if(!tipo){ficha.hidden=true;resaltado.visible=false;return;}
    const obj=tipo==='maquina'?E.maq.get(E.P.maquinas.find(m=>m.slot===id||m.id===id)?.slot):[...capaIns.children,...capaProd.children,...capaLeche.children].find(o=>o.userData.tipo===tipo&&o.userData.id===id);
    if(!obj){ficha.hidden=true;return;}
    const caja3=new THREE.Box3().setFromObject(obj),tam=caja3.getSize(new THREE.Vector3()),c=caja3.getCenter(new THREE.Vector3());
    resaltado.position.copy(c);resaltado.scale.set(tam.x+0.3,tam.y+0.3,tam.z+0.3);resaltado.visible=true;
    mostrarFicha(tipo,id);
    if(mover)enfocar(c,Math.max(tam.x,tam.z)*1.6+9);
  }

  // ---------- Cámaras ----------
  const MODOS=[['general','General'],['cenital','Desde arriba'],['iso','Isométrica'],['seguir','Seguir producción'],['trabajador','Operario'],['zoom','Acercar']];
  const camEl=el.querySelector('.e3d-camaras');
  camEl.innerHTML=MODOS.map(([k,t])=>`<button type="button" data-cam="${k}" aria-pressed="${k==='general'}">${t}</button>`).join('')+'<button type="button" data-grande aria-label="Pantalla completa">⛶</button>';
  function irA(pos3,objetivo,ms=700){E.anim={t0:performance.now(),ms,p0:camara.position.clone(),o0:ctrl.target.clone(),p1:pos3,o1:objetivo};}
  function enfocar(c,dist){irA(new THREE.Vector3(c.x+dist*0.55,dist*0.62,c.z+dist*0.75),c.clone());}
  function modo(k){
    E.modo=k;E.trab=null;camEl.querySelectorAll('[data-cam]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.cam===k));
    ctrl.maxPolarAngle=Math.PI/2-0.02;
    if(k==='general')irA(new THREE.Vector3(-12,46,64),new THREE.Vector3(-3,0,-2));
    else if(k==='cenital'){ctrl.maxPolarAngle=Math.PI/2;irA(new THREE.Vector3(-3,100,0.1),new THREE.Vector3(-3,0,-2));}
    else if(k==='iso')irA(new THREE.Vector3(62,52,62),new THREE.Vector3(-3,0,-2));
    else if(k==='zoom'){const p=E.sel&&posDe(E.sel.tipo,E.sel.id);if(p)enfocar(p,12);else irA(new THREE.Vector3(-8,16,26),new THREE.Vector3(-8,0,-4));}
    else if(k==='seguir'){E.seguir=0;}
    else if(k==='trabajador'){const p=(E.sel&&posDe(E.sel.tipo,E.sel.id))||pos('M05')||new THREE.Vector3(0,0,0);E.trab={p:p.clone().add(new THREE.Vector3(-3.5,0,5)),mira:p.clone()};irA(new THREE.Vector3(E.trab.p.x,1.7,E.trab.p.z),E.trab.mira.clone().setY(1.5),900);}
  }
  camEl.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.grande!==undefined)return alternarGrande();if(b.dataset.cam)modo(b.dataset.cam);});
  function alternarGrande(){E.expandido=!E.expandido;el.classList.toggle('e3d-grande',E.expandido);document.body.classList.toggle('e3d-bloq',E.expandido);ajustar();}
  addEventListener('keydown',e=>{if(e.key==='Escape'&&E.expandido)alternarGrande();});

  // ---------- Capas, búsqueda y puntero ----------
  const capasEl=el.querySelector('.p3-capas');
  capasEl.innerHTML=[['maq','Máquinas'],['ins','Insumos'],['prod','Producto terminado'],['leche','Leche y cisternas'],['flujo','Flujo']].map(([k,t])=>`<button type="button" data-capa="${k}" aria-pressed="true">${t}</button>`).join('');
  capasEl.addEventListener('click',e=>{const b=e.target.closest('[data-capa]');if(!b)return;const k=b.dataset.capa;E.capas[k]=!E.capas[k];b.setAttribute('aria-pressed',E.capas[k]);
    ({maq:capaMaq,ins:capaIns,prod:capaProd,leche:capaLeche,flujo:capaFlujo})[k].visible=E.capas[k];});
  el.querySelector('form').addEventListener('submit',e=>{e.preventDefault();const q=e.target.querySelector('input').value.trim().toUpperCase();if(!q||!E.P)return;
    const m=E.P.maquinas.find(x=>x.id.toUpperCase()===q||x.slot===q),i=E.P.insumos.find(x=>x.id===q||x.id===`MAT-${q}`),p=E.P.productos.find(x=>x.id===q),t=E.P.tanques.find(x=>x.id===q),c=E.P.cisternas.find(x=>x.id===q);
    if(m)seleccionar('maquina',m.slot);else if(i)seleccionar('insumo',i.id);else if(p)seleccionar('producto',p.id);else if(t)seleccionar('tanque',t.id);else if(c)seleccionar('cisterna',c.id);
    else{tip.hidden=false;tip.textContent='No hay nada con ese código';setTimeout(()=>{tip.hidden=true;},1600);}});
  ficha.addEventListener('click',e=>{if(e.target.closest('[data-cerrar]'))return seleccionar(null);const b=e.target.closest('[data-ir]');if(!b)return;const [t,...r]=b.dataset.ir.split(':');seleccionar(t,r.join(':'));});
  const ray=new THREE.Raycaster(),pt=new THREE.Vector2();
  const raiz=()=>[...capaMaq.children,...capaIns.children,...capaProd.children,...capaLeche.children].filter(o=>o.parent.visible);
  function golpe(e){const r=lienzo.getBoundingClientRect();pt.set(((e.clientX-r.left)/r.width)*2-1,-((e.clientY-r.top)/r.height)*2+1);ray.setFromCamera(pt,camara);
    const h=ray.intersectObjects(raiz(),true).find(x=>x.object.userData.dueno);return h?.object.userData.dueno||null;}
  lienzo.addEventListener('pointermove',e=>{const g=golpe(e);lienzo.style.cursor=g?'pointer':'';if(!g){tip.hidden=true;return;}
    const u=g.userData;tip.hidden=false;tip.textContent=u.tipo==='maquina'?`${u.slot} · ${nombreMaq(u.slot)}`:`${u.id}`;const r=el.getBoundingClientRect();tip.style.left=`${e.clientX-r.left+12}px`;tip.style.top=`${e.clientY-r.top+12}px`;});
  lienzo.addEventListener('pointerleave',()=>{tip.hidden=true;});
  let abajo=null;lienzo.addEventListener('pointerdown',e=>{abajo=[e.clientX,e.clientY];});
  lienzo.addEventListener('pointerup',e=>{if(!abajo||Math.hypot(e.clientX-abajo[0],e.clientY-abajo[1])>5)return;const g=golpe(e);if(g)seleccionar(g.userData.tipo,g.userData.slot||g.userData.id,{mover:false});else seleccionar(null);});

  // ---------- Bucle ----------
  function ajustar(){const r=el.getBoundingClientRect();if(r.width<2)return;renderer.setSize(r.width,r.height,false);camara.aspect=r.width/r.height;camara.updateProjectionMatrix();}
  new ResizeObserver(ajustar).observe(el);
  let raf=0;
  function cuadro(t){
    raf=requestAnimationFrame(cuadro);if(!E.activo||!E.P)return;
    if(E.anim){const k=Math.min(1,(performance.now()-E.anim.t0)/E.anim.ms),e=k<0.5?2*k*k:1-Math.pow(-2*k+2,2)/2;camara.position.lerpVectors(E.anim.p0,E.anim.p1,e);ctrl.target.lerpVectors(E.anim.o0,E.anim.o1,e);if(k>=1)E.anim=null;}
    else if(E.modo==='seguir'){const e=E.P.ejecucion[0];if(e){const l=E.P.lineas.find(x=>x.id===e.linea),vivas=e.etapas.filter(x=>x.estado==='PROCESANDO');const u=vivas.at(-1)||e.etapas[0],p=pos(u.id);
      if(p){const o=ctrl.target.clone().lerp(p,0.04);camara.position.add(o.clone().sub(ctrl.target));ctrl.target.copy(o);}void l;}}
    for(const [slot,lamp] of E.lamparas)if(lamp.userData.parpadea)lamp.material.emissiveIntensity=0.4+0.8*Math.abs(Math.sin(t/260));else lamp.material.emissiveIntensity=0.9;
    for(const p of E.pulsos){if(!p.s.visible)continue;const u=(t/2600+p.off)%1,L=[p.trayecto[0].distanceTo(p.trayecto[1]),p.trayecto[1].distanceTo(p.trayecto[2])],T=L[0]+L[1]||1;let d=u*T;
      if(d<=L[0]&&L[0]>0)p.s.position.lerpVectors(p.trayecto[0],p.trayecto[1],d/L[0]);else p.s.position.lerpVectors(p.trayecto[1],p.trayecto[2],L[1]>0?(d-L[0])/L[1]:0);}
    ctrl.update();renderer.render(escena,camara);
  }
  raf=requestAnimationFrame(cuadro);

  return {el,expandido:()=>E.expandido,
    actualizar(v){
      const P=v.p3d;if(!P)return;E.v=v;E.P=P;
      if(!E.construido){escenario(P);maquinas(P);flujo(P);E.construido=true;modo('general');}
      const h=huellaDe(P);
      if(h!==E.huella){E.huella=h;dinamicos(P);if(E.sel)mostrarFicha(E.sel.tipo,E.sel.id);}
      estados(P);if(E.sel&&!ficha.hidden)mostrarFicha(E.sel.tipo,E.sel.id);
    },
    activar(){E.activo=true;ajustar();},
    pausar(){E.activo=false;}
  };
}
