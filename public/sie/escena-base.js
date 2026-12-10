// Base común de las escenas 3D de Producción: lienzo, luces, sombras, cámara orbital y bucle de dibujo.
// Cada escena (proceso por producto, máquinas) pone encima sus objetos y la función que los anima.
import * as THREE from '/vendor/three-sie.js';
import {OrbitControls,RoomEnvironment} from '/vendor/three-sie.js';

export function crearBase(el,lienzo,{sombraAncho=50}={}){
  let renderer;
  try{renderer=new THREE.WebGLRenderer({canvas:lienzo,antialias:true,powerPreference:'high-performance'});}catch{return null;}
  renderer.setPixelRatio(Math.min(devicePixelRatio||1,2));
  renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  const escena=new THREE.Scene();escena.background=new THREE.Color(0xdfe6ef);escena.fog=new THREE.Fog(0xdfe6ef,80,240);
  try{const pm=new THREE.PMREMGenerator(renderer);escena.environment=pm.fromScene(new RoomEnvironment(),0.04).texture;}catch{/* sin reflejos */}
  const camara=new THREE.PerspectiveCamera(40,1,0.3,500);
  const ctrl=new OrbitControls(camara,lienzo);ctrl.enableDamping=true;ctrl.dampingFactor=0.08;ctrl.maxPolarAngle=Math.PI/2-0.02;ctrl.minDistance=3;ctrl.maxDistance=140;ctrl.screenSpacePanning=false;
  escena.add(new THREE.HemisphereLight(0xffffff,0xb7c1d0,0.7));
  const sol=new THREE.DirectionalLight(0xfff6e6,2.1);sol.position.set(-24,44,28);sol.castShadow=true;sol.shadow.mapSize.set(2048,2048);
  Object.assign(sol.shadow.camera,{left:-sombraAncho,right:sombraAncho,top:sombraAncho*0.8,bottom:-sombraAncho*0.8,near:1,far:150});sol.shadow.bias=-0.0004;sol.shadow.normalBias=0.04;escena.add(sol);
  const B={renderer,escena,camara,ctrl,anim:null,activo:false,quitar:null,dibujar:null};
  function ajustar(){const r=el.getBoundingClientRect();if(r.width<2)return;renderer.setSize(r.width,r.height,false);camara.aspect=r.width/r.height;camara.updateProjectionMatrix();}
  new ResizeObserver(ajustar).observe(el);
  B.ajustar=ajustar;
  B.irA=(pos,objetivo,ms=800)=>{B.anim={t0:performance.now(),ms,p0:camara.position.clone(),o0:ctrl.target.clone(),p1:pos,o1:objetivo};};
  function cuadro(t){
    requestAnimationFrame(cuadro);if(!B.activo)return;
    if(B.anim){const k=Math.min(1,(performance.now()-B.anim.t0)/B.anim.ms),e=k<0.5?2*k*k:1-Math.pow(-2*k+2,2)/2;camara.position.lerpVectors(B.anim.p0,B.anim.p1,e);ctrl.target.lerpVectors(B.anim.o0,B.anim.o1,e);if(k>=1)B.anim=null;}
    B.dibujar?.(t);ctrl.update();renderer.render(escena,camara);
  }
  requestAnimationFrame(cuadro);
  // Pantalla completa y selección por puntero comunes
  B.grande=false;
  B.alternarGrande=()=>{B.grande=!B.grande;el.classList.toggle('e3d-grande',B.grande);document.body.classList.toggle('e3d-bloq',B.grande);ajustar();};
  addEventListener('keydown',e=>{if(e.key==='Escape'&&B.grande)B.alternarGrande();});
  B.golpe=(e,objetos)=>{const r=lienzo.getBoundingClientRect(),pt=new THREE.Vector2(((e.clientX-r.left)/r.width)*2-1,-((e.clientY-r.top)/r.height)*2+1),ray=new THREE.Raycaster();ray.setFromCamera(pt,camara);
    const h=ray.intersectObjects(objetos,true).find(x=>x.object.userData.dueno);return h?.object.userData.dueno||null;};
  return B;
}
