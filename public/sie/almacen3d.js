// Gemelo 3D del almacén: dibuja el estado del WMS/WES y nada más. No genera movimientos ni decisiones.
// Las paletas, los montacargas y las personas se colocan según las tareas que el WES ya programó sobre el reloj de simulación:
// a cada cuadro se calcula dónde está cada cosa a la hora simulada de ese instante (pausa = quieto, acelerado = más rápido).
import * as THREE from '/vendor/three-sie.js';
import {OrbitControls} from '/vendor/three-sie.js';
import {etiqueta,esc,hex} from './escena-util.js';
import {geometria,NIVEL} from './geometria.js';

const COLOR_PRODUCTO={'PRD-001':0x2f6fcb,'PRD-002':0xc81929,'PRD-003':0x14a3a3};
const COLOR_CAT={RECEPCION:0x8b5cf6,CUARENTENA:0xf59e0b,INSPECCION:0x0ea5e9,BLOQUEADO:0xdc2626};
const NOMBRE_CAT={DISPONIBLE:'Disponible',RECEPCION:'En recepción',CUARENTENA:'En cuarentena',INSPECCION:'En inspección',BLOQUEADO:'Bloqueado'};
const COLOR_ZONA={RECEPCION:0x8b5cf6,INSP:0xf59e0b,RET:0xdc2626,RECH:0x7f1d1d,PICKING:0x14a3a3,PACKING:0x0891b2,DESPACHO:0x16a34a};
const NOMBRE_ZONA={RECEPCION:'Recepción',INSP:'Cuarentena e inspección',RET:'Bloqueados',RECH:'Rechazados',PICKING:'Picking',PACKING:'Packing',DESPACHO:'Despacho'};
const FILTROS=[[null,'Todo'],['DISPONIBLE','Disponible'],['CUARENTENA','Cuarentena'],['INSPECCION','Inspección'],['BLOQUEADO','Bloqueado']];
const GRIS=new THREE.Color(0xd5dae4),AZUL_RES=0x2563eb,VERDE=0x16a34a;
const isoMas=(iso,n)=>new Date(Date.parse(`${iso}T00:00:00Z`)+n*86400000).toISOString().slice(0,10);
const dd=iso=>iso.slice(8,10)+'/'+iso.slice(5,7);
const hh=m=>`${String(Math.floor(m/60)%24).padStart(2,'0')}:${String(Math.floor(m%60)).padStart(2,'0')}`;
const num=n=>Number(n).toLocaleString('es-PE');

// ---------- Recorridos ----------
function medir(R){const c=[0];for(let i=1;i<R.length;i++)c.push(c[i-1]+Math.hypot(R[i][0]-R[i-1][0],R[i][1]-R[i-1][1]));return c;}
function sobreRuta(R,u){
  if(!R||!R.length)return {x:0,z:0,rot:0};
  if(R.length<2)return {x:R[0][0],z:R[0][1],rot:0};
  const c=medir(R),L=c.at(-1);if(L<1e-6)return {x:R[0][0],z:R[0][1],rot:0};
  const d=Math.min(1,Math.max(0,u))*L;let i=1;while(i<R.length-1&&c[i]<d)i++;
  const s=(d-c[i-1])/Math.max(1e-9,c[i]-c[i-1]),a=R[i-1],b=R[i];
  return {x:a[0]+(b[0]-a[0])*s,z:a[1]+(b[1]-a[1])*s,rot:Math.atan2(b[0]-a[0],b[1]-a[1])};
}
const hacia=(p,o,rot)=>Math.hypot(o.x-p.x,o.z-p.z)>0.15?Math.atan2(o.x-p.x,o.z-p.z):rot;
const angDif=(a,b)=>{let d=b-a;while(d>Math.PI)d-=2*Math.PI;while(d<-Math.PI)d+=2*Math.PI;return d;};

export function crearAlmacen3D(){
  const el=document.createElement('div');el.className='e3d e3d-alm3';
  el.innerHTML=`<canvas class="e3d-lienzo" aria-label="Almacén en 3D"></canvas>
    <div class="e3d-sup"><div class="e3d-alm" role="tablist"></div><div class="e3d-filtro" role="group" aria-label="Filtrar por calidad"></div>
      <form class="e3d-buscar" role="search"><input type="search" placeholder="Lote, paleta o ubicación" aria-label="Buscar lote, paleta o ubicación" autocomplete="off"><button type="submit">Buscar</button></form></div>
    <div class="e3d-camaras" role="group" aria-label="Cámara"></div><div class="e3d-hora" aria-live="off"></div>
    <div class="e3d-tip" hidden></div><aside class="e3d-ficha" hidden></aside><div class="e3d-pie"></div>
    <aside class="e3d-personal" aria-label="Quién hace qué en el almacén"><button type="button" class="e3d-personal-t" data-personal aria-expanded="true">Personal en vivo</button><div class="e3d-flujo"></div><ul></ul></aside>`;
  const lienzo=el.querySelector('canvas'),tip=el.querySelector('.e3d-tip'),ficha=el.querySelector('.e3d-ficha'),horaEl=el.querySelector('.e3d-hora');
  let renderer;
  try{renderer=new THREE.WebGLRenderer({canvas:lienzo,antialias:true,powerPreference:'high-performance'});}
  catch{el.innerHTML='<p class="e3d-sin">Este navegador no puede mostrar la vista 3D. El inventario y las operaciones están en las otras pestañas.</p>';return {el,actualizar(){},activar(){},pausar(){},expandido:()=>false};}
  renderer.setPixelRatio(Math.min(devicePixelRatio||1,2));
  renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.05;
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;

  const escena=new THREE.Scene();escena.background=new THREE.Color(0xeef1f6);
  const camara=new THREE.PerspectiveCamera(38,1,0.3,500);
  const ctrl=new OrbitControls(camara,lienzo);ctrl.enableDamping=true;ctrl.dampingFactor=0.08;ctrl.maxPolarAngle=Math.PI/2-0.03;ctrl.minDistance=4;ctrl.maxDistance=110;ctrl.screenSpacePanning=false;
  escena.add(new THREE.HemisphereLight(0xffffff,0xb8c2d3,1.05));
  const sol=new THREE.DirectionalLight(0xffffff,1.9);sol.castShadow=true;sol.shadow.mapSize.set(2048,2048);sol.shadow.bias=-0.0004;sol.shadow.normalBias=0.04;escena.add(sol,sol.target);
  const fijo=new THREE.Group(),dinamico=new THREE.Group(),rotulos=new THREE.Group();escena.add(fijo,dinamico,rotulos);

  const E={almacen:null,filtro:{cat:null,producto:null},busca:null,sel:null,modo:'general',seguir:false,operador:null,A:null,W:null,S:null,v:null,
    layout:null,geo:null,P:[],porHU:new Map(),lotes:{},tpp:new Map(),lin:new Map(),montado:new Map(),rec:new Map(),destino:null,activo:false,expandido:false,abs0:0,cap:0,ultTxt:0,mov:[]};
  const M4=new THREE.Matrix4(),Q=new THREE.Vector3(),COL=new THREE.Color();

  // ---------- Materiales y mallas instanciadas (una por tipo de pieza, no una por paleta) ----------
  const gCaja=new THREE.BoxGeometry(1,1,1),gBase=new THREE.BoxGeometry(1.2,0.14,1.0);
  const mMadera=new THREE.MeshStandardMaterial({color:0xb48a55,roughness:0.9});
  const mPila=new THREE.MeshStandardMaterial({color:0xffffff,roughness:0.72});
  const mCub=new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:0.5,depthWrite:false});
  const mAro=new THREE.MeshBasicMaterial({color:0xffffff});
  let iBase,iPila,iCub,iAro;
  function instancias(n){
    for(const m of [iBase,iPila,iCub,iAro])if(m){dinamico.remove(m);m.dispose?.();}
    iBase=new THREE.InstancedMesh(gBase,mMadera,n);iPila=new THREE.InstancedMesh(gCaja,mPila,n);iCub=new THREE.InstancedMesh(gCaja,mCub,n);iAro=new THREE.InstancedMesh(gCaja,mAro,n);
    for(const m of [iBase,iPila,iCub,iAro]){m.count=0;m.frustumCulled=false;m.instanceMatrix.setUsage?.(35048);dinamico.add(m);}
    iBase.castShadow=iBase.receiveShadow=true;iPila.castShadow=iPila.receiveShadow=true;
    for(const m of [iPila,iCub,iAro])m.setColorAt(0,COL.set(0xffffff));
    E.cap=n;
  }
  const selCaja=new THREE.LineSegments(new THREE.EdgesGeometry(gCaja),new THREE.LineBasicMaterial({color:0x0b5fff}));selCaja.visible=false;selCaja.renderOrder=5;escena.add(selCaja);
  const anillo=new THREE.Mesh(new THREE.RingGeometry(1.1,1.5,40),new THREE.MeshBasicMaterial({color:0xdc2626,transparent:true,opacity:0.7,side:THREE.DoubleSide,depthWrite:false}));
  anillo.rotation.x=-Math.PI/2;
  const anillos=[];

  // ---------- Almacén fijo ----------
  function construir(d){
    fijo.clear();E.layout=d;E.geo=geometria(d);
    const G=E.geo,frio=d.id==='ALM-FRIO';
    const suelo=new THREE.Mesh(new THREE.PlaneGeometry(d.ancho,d.fondo),new THREE.MeshStandardMaterial({color:frio?0xd7e6f4:0xe3e7ee,roughness:0.95}));
    suelo.rotation.x=-Math.PI/2;suelo.position.set(d.ancho/2,0,d.fondo/2);suelo.receiveShadow=true;fijo.add(suelo);
    const rej=new THREE.GridHelper(Math.max(d.ancho,d.fondo),Math.max(d.ancho,d.fondo)/1.2,0xc3cad6,0xd0d6e0);rej.position.set(d.ancho/2,0.005,d.fondo/2);rej.material.transparent=true;rej.material.opacity=0.5;fijo.add(rej);
    const mP=new THREE.MeshStandardMaterial({color:0xcfd5df,roughness:0.9});
    for(const [w,h,dz,x,z] of [[d.ancho,1.5,0.25,d.ancho/2,0],[0.25,1.5,d.fondo,0,d.fondo/2],[0.25,1.5,d.fondo,d.ancho,d.fondo/2],[d.ancho,1.5,0.25,d.ancho/2,d.fondo]]){
      const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,dz),mP);m.position.set(x,h/2,z);m.castShadow=m.receiveShadow=true;fijo.add(m);
    }
    for(const [k,z] of Object.entries(d.zonas)){
      const c=COLOR_ZONA[k]||0x6b7a99;
      const p=new THREE.Mesh(new THREE.PlaneGeometry(z.w,z.d),new THREE.MeshBasicMaterial({color:c,transparent:true,opacity:0.14,depthWrite:false}));
      p.rotation.x=-Math.PI/2;p.position.set(z.x+z.w/2,0.012,z.z+z.d/2);fijo.add(p);
      const l=new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(z.w,z.d)),new THREE.LineBasicMaterial({color:c}));
      l.rotation.x=-Math.PI/2;l.position.set(z.x+z.w/2,0.02,z.z+z.d/2);fijo.add(l);
      const t=etiqueta(NOMBRE_ZONA[k]||k,{color:hex(c),tam:30,escala:0.019});t.position.set(z.x+z.w/2,0.5,z.z+z.d-0.35);fijo.add(t);
    }
    const H=d.niveles*NIVEL+0.35;
    const mMont=new THREE.MeshStandardMaterial({color:0x264f9f,roughness:0.55,metalness:0.2}),mLarg=new THREE.MeshStandardMaterial({color:0xe8761a,roughness:0.5,metalness:0.2});
    const mont=new THREE.InstancedMesh(new THREE.BoxGeometry(0.09,H,0.09),mMont,d.filas.length*(d.bahias+1)*2);
    const larg=new THREE.InstancedMesh(new THREE.BoxGeometry(d.paso-0.05,0.11,0.07),mLarg,d.filas.length*d.bahias*d.niveles*2);
    let i=0,j=0;
    for(const f of d.filas)for(let b=0;b<=d.bahias;b++)for(const dz of [-0.55,0.55]){M4.makeTranslation(d.x0+b*d.paso,H/2,d.z[f]+dz);mont.setMatrixAt(i++,M4);}
    for(const f of d.filas)for(let b=0;b<d.bahias;b++)for(let n=1;n<=d.niveles;n++)for(const dz of [-0.55,0.55]){M4.makeTranslation(d.x0+(b+0.5)*d.paso,G.nivelY(n)-0.07,d.z[f]+dz);larg.setMatrixAt(j++,M4);}
    mont.castShadow=larg.castShadow=true;fijo.add(mont,larg);
    for(const f of d.filas){const t=etiqueta(f,{tam:44,escala:0.026,color:'#264f9f'});t.position.set(d.x0-1.5,1.1,d.z[f]);fijo.add(t);}
    sol.position.set(d.ancho*0.3,34,d.fondo*0.2);sol.target.position.set(d.ancho/2,0,d.fondo/2);
    const s=sol.shadow.camera;s.left=-d.ancho*0.7;s.right=d.ancho*0.7;s.top=d.fondo*0.9;s.bottom=-d.fondo*0.9;s.near=1;s.far=90;s.updateProjectionMatrix();
    const sph=new THREE.Sphere(new THREE.Vector3(d.ancho/2,2,d.fondo/2),Math.hypot(d.ancho,d.fondo));
    instancias(Math.max(240,Math.ceil((E.P.length||0)*1.3)));
    for(const m of [iBase,iPila,iCub,iAro])m.boundingSphere=sph;
    // Recursos de otro almacén se ocultan; se rehacen al llegar datos.
    for(const r of E.rec.values())dinamico.remove(r.g);E.rec.clear();
    for(const a of anillos)rotulos.remove(a);anillos.length=0;
    vista(E.modo,true);
  }

  // ---------- Recursos: montacargas, transpaletas y personas ----------
  const mAm=new THREE.MeshStandardMaterial({color:0xf2b705,roughness:0.55}),mNg=new THREE.MeshStandardMaterial({color:0x2b2f38,roughness:0.7}),mNar=new THREE.MeshStandardMaterial({color:0xe8761a,roughness:0.55}),mAzF=new THREE.MeshStandardMaterial({color:0x2f9bd6,roughness:0.55});
  const mPiel=new THREE.MeshStandardMaterial({color:0xe2b48f,roughness:0.8}),mChaleco=new THREE.MeshStandardMaterial({color:0x16a34a,roughness:0.7}),mPant=new THREE.MeshStandardMaterial({color:0x33436b,roughness:0.8});
  function pieza(g,w,h,dp,m,x,y,z){const o=new THREE.Mesh(new THREE.BoxGeometry(w,h,dp),m);o.position.set(x,y,z);o.castShadow=true;g.add(o);return o;}
  function modeloMontacargas(color){
    const g=new THREE.Group();
    pieza(g,1.0,0.55,1.7,color,0,0.55,-0.1);pieza(g,1.0,0.5,0.7,color,0,0.5,-0.85);
    for(const x of [-0.45,0.45])for(const z of [-0.35,0.55])pieza(g,0.06,1.25,0.06,mNg,x,1.45,z);
    pieza(g,1.0,0.06,1.0,mNg,0,2.1,0.1);
    for(const x of [-0.55,0.55])for(const z of [-0.5,0.5]){const r=new THREE.Mesh(new THREE.CylinderGeometry(0.23,0.23,0.18,14),mNg);r.rotation.z=Math.PI/2;r.position.set(x,0.23,z);g.add(r);}
    for(const x of [-0.18,0.18])pieza(g,0.07,2.3,0.07,mNg,x,1.15,1.0);
    const h=new THREE.Group();h.position.set(0,0.12,1.05);g.add(h);g.userData.horq=h;
    for(const x of [-0.3,0.3])pieza(h,0.12,0.05,1.25,mNg,x,0,0.6);
    return g;
  }
  function modeloTranspaleta(){
    const g=new THREE.Group();pieza(g,0.55,0.12,1.5,mNar,0,0.12,0.2);pieza(g,0.5,0.9,0.12,mNg,0,0.7,-0.5);pieza(g,0.05,0.05,0.5,mNg,0,1.2,-0.7);
    g.userData.horq=g;return g;
  }
  function modeloPersona(){
    const g=new THREE.Group();pieza(g,0.34,0.8,0.22,mPant,0,0.4,0);pieza(g,0.4,0.55,0.26,mChaleco,0,1.08,0);
    const c=new THREE.Mesh(new THREE.SphereGeometry(0.15,12,10),mPiel);c.position.y=1.5;c.castShadow=true;g.add(c);
    const casco=new THREE.Mesh(new THREE.SphereGeometry(0.17,12,8),mAm);casco.scale.y=0.55;casco.position.y=1.6;g.add(casco);
    return g;
  }
  function asegurarRecursos(){
    const lista=[...E.A.wes.recursos.filter(r=>r.tipo!=='MUELLE'&&(r.almacen===E.almacen||(r.tipo==='OPERARIO'))),ANALISTA];
    const ids=new Set(lista.map(r=>r.id));
    for(const [id,r] of E.rec)if(!ids.has(id)){dinamico.remove(r.g);E.rec.delete(id);}
    let k=0;
    for(const r of lista){
      let x=E.rec.get(r.id);
      if(!x){
        const g=r.tipo==='MONTACARGAS'?modeloMontacargas(r.almacen==='ALM-FRIO'?mAzF:mAm):r.tipo==='TRANSPALETA'?modeloTranspaleta():modeloPersona();
        g.userData.rec=r.id;g.traverse(o=>{o.userData.rec=r.id;});dinamico.add(g);x={g,rot:0,k:k,carga:null};E.rec.set(r.id,x);
      }
      x.r=r;x.k=k++;
    }
    if(!E.operador||!E.rec.has(E.operador))E.operador=[...E.rec.values()].find(x=>x.r.tipo==='MONTACARGAS')?.r.id||null;
  }
  // ---------- Puestos sin montacargas: packing, verificación, muelle, carga e inspección de Calidad ----------
  // El servidor manda las tareas de piso con su hora; aquí se reparte a los operarios libres de su turno (los que no van en un equipo)
  // y se los lleva caminando a su zona un poco antes de empezar. Solo dibuja: no cambia nada del WMS.
  const ANALISTA={id:'CAL-01',tipo:'OPERARIO',nombre:'Analista de Calidad',virtual:true,turno:[420,1140]};
  const CAMINA=2.5,NOMBRE_EST={PACKING:'Packing',VERIFICACION:'Verificación',MUELLE:'Preparación de muelle',CARGA:'Carga al camión',INSPECCION:'Inspección de Calidad'};
  const zonaEst=tipo=>tipo==='INSPECCION'?'INSP':tipo==='PACKING'&&E.layout?.zonas?.PACKING?'PACKING':'DESPACHO';
  function lugarEst(zona,k){
    const z=E.layout?.zonas?.[zona];if(!z)return {x:4,z:20};
    const cols=Math.max(1,Math.floor((z.w-1)/1.5));
    return {x:z.x+1+(k%cols)*1.5,z:z.z+Math.min(z.d-0.8,1+Math.floor(k/cols)*1.4)};
  }
  const ocupado=(id,a)=>(E.montado.get(id)||[]).some(([i,o])=>a>=i-CAMINA&&a<o+CAMINA)||(E.lin.get(id)||[]).some(t=>a>=t.ini&&a<t.fin);
  function asignar(a){
    const m=new Map();if(!E.A)return E.asig=m;
    const st=(E.A.estaciones||[]).filter(t=>t.almacen===E.almacen&&a>=t.ini-CAMINA&&a<t.fin);
    const libres=[...E.rec.values()].filter(x=>x.r.tipo==='OPERARIO'&&!x.r.virtual&&enTurno(x.r,a)&&!ocupado(x.r.id,a)).sort((p,q)=>p.k-q.k);
    const slot={};
    for(const t of st)for(let i=0;i<t.personas&&libres.length;i++){const x=libres.shift(),zona=zonaEst(t.tipo);m.set(x.r.id,{t,zona,k:slot[zona]=(slot[zona]??-1)+1});}
    const insp=E.A.lotes.filter(l=>l.almacen===E.almacen&&l.categoria==='INSPECCION');
    if(insp.length&&enTurno(ANALISTA,a))m.set(ANALISTA.id,{t:{tipo:'INSPECCION',nombre:'Inspección de Calidad',ref:insp.map(l=>l.id).slice(0,2).join(', '),ini:-Infinity,fin:Infinity},zona:'INSP',k:0});
    return E.asig=m;
  }
  function enEstacion(id,as,a){
    const x=E.rec.get(id),dest=lugarEst(as.zona,as.k),r=x?.r,off=((x?.k||0)%4)*0.9;
    const casa={x:(r?.pos?.x??2)+off,z:(r?.pos?.z??20)+Math.floor((x?.k||0)/4)*0.9};
    if(a<as.t.ini){const u=Math.min(1,Math.max(0,(a-(as.t.ini-CAMINA))/CAMINA));
      return {x:casa.x+(dest.x-casa.x)*u,z:casa.z+(dest.z-casa.z)*u,rot:Math.atan2(dest.x-casa.x,dest.z-casa.z),fase:'camina',est:as.t};}
    return {x:dest.x,z:dest.z,rot:Math.PI,fase:'trabaja',est:as.t};
  }
  const enTurno=(r,a)=>{if(!r.turno)return true;const m=((a%1440)+1440)%1440;return m>=r.turno[0]&&m<r.turno[1];};
  const reposo=(p,x)=>({x:p.x,z:p.z,rot:p.rot??0,fase:'reposo'});
  function finDe(t){const q=sobreRuta(t.rutaCarga,1),o=E.geo.pos(t.hacia);return {x:q.x,z:q.z,rot:o?hacia(q,o,q.rot):q.rot};}
  function enTarea(t,a){
    const G=E.geo;
    if(a<t.t1){const q=sobreRuta(t.rutaVacio,(a-t.ini)/Math.max(1e-6,t.t1-t.ini));return {x:q.x,z:q.z,rot:q.rot,fase:'vacio',t};}
    if(a<t.t2){const q=sobreRuta(t.rutaVacio,1),o=G.pos(t.desde);return {x:q.x,z:q.z,rot:o?hacia(q,o,q.rot):q.rot,fase:'toma',u:(a-t.t1)/Math.max(1e-6,t.t2-t.t1),t};}
    if(a<t.t3){const q=sobreRuta(t.rutaCarga,(a-t.t2)/Math.max(1e-6,t.t3-t.t2));return {x:q.x,z:q.z,rot:q.rot,fase:'carga',t};}
    const f=finDe(t);return {...f,fase:'deja',u:(a-t.t3)/Math.max(1e-6,t.fin-t.t3),t};
  }
  // Dónde está un recurso a la hora simulada `a`, según las tareas que tiene programadas.
  function posRecurso(id,a){
    const as=E.asig?.get(id);if(as)return enEstacion(id,as,a);
    const L=E.lin.get(id)||[],x=E.rec.get(id);let ult=null;
    for(const t of L){
      if(a<t.ini)return reposo(ult||{x:t.rutaVacio[0][0],z:t.rutaVacio[0][1],rot:Math.atan2(t.rutaVacio[1]?.[0]-t.rutaVacio[0][0]||0,t.rutaVacio[1]?.[1]-t.rutaVacio[0][1]||0)});
      if(a<t.fin)return enTarea(t,a);
      ult=finDe(t);
    }
    if(ult)return reposo(ult);
    const r=x?.r,off=((x?.k||0)%4)*0.9;
    return reposo({x:(r?.pos?.x??2)+off,z:(r?.pos?.z??20)+Math.floor((x?.k||0)/4)*0.9,rot:Math.PI});
  }
  // Paleta llevada: delante de la horquilla; al tomar y dejar se desliza entre su lugar y la horquilla.
  const ALZA=0.3;
  function poseCargada(f){return {x:f.x+Math.sin(f.rot)*1.15,y:ALZA,z:f.z+Math.cos(f.rot)*1.15};}
  const mezcla=(a,b,u)=>({x:a.x+(b.x-a.x)*u,y:a.y+(b.y-a.y)*u,z:a.z+(b.z-a.z)*u});
  function posPaleta(reg,a){
    let u0=E.geo.pos(reg.p.ubicacion),lugar=reg.p.ubicacion;
    for(const t of E.tpp.get(reg.p.id)||[]){
      if(a>=t.fin){u0=E.geo.pos(t.hacia)||u0;lugar=t.hacia;continue;}
      if(a<t.t1)break;
      const f=posRecurso(t.equipo||t.operario,a),c=poseCargada(f);
      if(a<t.t2)return {...mezcla(u0,c,(a-t.t1)/Math.max(1e-6,t.t2-t.t1)),mov:true,rot:f.rot,lugar};
      if(a<t.t3)return {...c,mov:true,rot:f.rot,lugar};
      return {...mezcla(c,E.geo.pos(t.hacia)||u0,(a-t.t3)/Math.max(1e-6,t.fin-t.t3)),mov:true,rot:f.rot,lugar};
    }
    return {...u0,mov:false,rot:0,lugar};
  }

  // ---------- Datos → instancias ----------
  const altura=p=>0.22+Math.min(1,p.cajas/Math.max(1,p.capacidad))*0.9;
  function coincide(r){
    const f=E.filtro,p=r.p;
    if(f.cat&&r.cat!==f.cat)return false;
    if(f.producto&&p.producto!==f.producto)return false;
    if(E.busca&&!E.busca.has(p.id))return false;
    return true;
  }
  function indexar(){
    const A=E.A;E.abs0=A.wes.abs??A.reloj.abs;E.lotes=Object.fromEntries(A.lotes.map(l=>[l.id,l]));
    E.tpp=new Map();E.lin=new Map();E.montado=new Map();
    const T=[...A.wes.tareas].filter(t=>t.almacen===E.almacen&&!t.interrumpida).sort((a,b)=>a.ini-b.ini);
    for(const t of T){
      if(t.paleta&&t.hacia&&t.fin>E.abs0&&t.rutaCarga)(E.tpp.get(t.paleta)||E.tpp.set(t.paleta,[]).get(t.paleta)).push(t);
      if(t.rutaCarga&&t.rutaVacio){
        const id=t.equipo||t.operario;(E.lin.get(id)||E.lin.set(id,[]).get(id)).push(t);
        if(t.equipo&&t.operario)(E.montado.get(t.operario)||E.montado.set(t.operario,[]).get(t.operario)).push([t.ini,t.fin]);
      }
    }
  }
  function poblar(){
    const W=E.W,mios=W.palets.filter(p=>p.almacen===E.almacen);
    if(mios.length>E.cap)instancias(Math.ceil(mios.length*1.4));
    E.P=[];E.porHU=new Map();
    for(const p of mios){
      const lote=E.lotes[p.lote];if(!E.geo.pos(p.ubicacion))continue;
      const reg={p,lote,cat:lote?.categoria||'DISPONIBLE',i:E.P.length,x:0,y:0,z:0};
      E.P.push(reg);E.porHU.set(p.id,reg);
    }
    iBase.count=iPila.count=iCub.count=iAro.count=E.P.length;
    pintarColores();colocar(simAbs(),true);
  }
  function pintarColores(){
    for(const r of E.P){
      const ok=coincide(r),p=r.p,lote=r.lote;
      iPila.setColorAt(r.i,ok?COL.set(COLOR_PRODUCTO[p.producto]||0x888888):GRIS);
      iCub.setColorAt(r.i,COL.set(COLOR_CAT[r.cat]||0xffffff));
      const ring=ok&&((lote?.reservado||0)>0&&r.cat==='DISPONIBLE'?AZUL_RES:p.fefo?VERDE:null);
      iAro.setColorAt(r.i,COL.set(ring||0xffffff));
      r.ok=ok;r.ring=!!ring;r.h=altura(p);
    }
    for(const m of [iPila,iCub,iAro])if(m.instanceColor)m.instanceColor.needsUpdate=true;
  }
  function colocar(a,todo=false){
    for(const r of E.P){
      if(!todo&&!E.tpp.has(r.p.id))continue;
      const u=posPaleta(r,a),h=r.h;r.x=u.x;r.y=u.y;r.z=u.z;
      // Un lote recién llegado pasa a cuarentena paleta por paleta, a medida que cada una llega a su zona.
      if(r.lote?.categoria==='RECEPCION'){const c=/^Q-/.test(u.lugar||'')?'CUARENTENA':'RECEPCION';if(c!==r.cat){r.cat=c;iCub.setColorAt(r.i,COL.set(COLOR_CAT[c]));iCub.instanceColor.needsUpdate=true;}}
      M4.makeTranslation(u.x,u.y+0.07,u.z);iBase.setMatrixAt(r.i,M4);
      M4.makeScale(1.08,h,0.88).setPosition(u.x,u.y+0.14+h/2,u.z);iPila.setMatrixAt(r.i,M4);
      const marca=r.ok&&r.cat!=='DISPONIBLE';
      M4.makeScale(marca?1.16:0.0001,marca?h+0.06:0.0001,marca?0.96:0.0001).setPosition(u.x,u.y+0.14+h/2,u.z);iCub.setMatrixAt(r.i,M4);
      M4.makeScale(r.ring?1.26:0.0001,r.ring?0.035:0.0001,r.ring?1.06:0.0001).setPosition(u.x,u.y+0.015,u.z);iAro.setMatrixAt(r.i,M4);
    }
    for(const m of [iBase,iPila,iCub,iAro])m.instanceMatrix.needsUpdate=true;
  }
  // Un rótulo por lote que no está en rack (recepción, cuarentena, inspección, bloqueo, despacho) con su avance.
  const rotCache=new Map();
  function rotular(){
    const vistos=new Set(),grupos=new Map();
    for(const r of E.P){if(r.p.zona==='RACK')continue;(grupos.get(r.p.lote)||grupos.set(r.p.lote,[]).get(r.p.lote)).push(r);}
    for(const a of anillos)rotulos.remove(a);anillos.length=0;
    for(const [id,rs] of grupos){
      const l=E.lotes[id],cat=l?.categoria||'DISPONIBLE',cajas=rs.reduce((t,r)=>t+r.p.cajas,0);
      const pct=l?.progreso!=null&&cat!=='DISPONIBLE'&&cat!=='BLOQUEADO'?` · ${Math.round(l.progreso*100)} %`:'';
      const texto=`${id.replace(/^LT-/,'')} · ${num(cajas)} cj${cat==='DISPONIBLE'?'':` · ${NOMBRE_CAT[cat].replace('En ','')}`}${pct}`;
      const cx=rs.reduce((t,r)=>t+r.x,0)/rs.length,cz=rs.reduce((t,r)=>t+r.z,0)/rs.length;
      let s=rotCache.get(id);
      if(!s||s.userData.texto!==texto){if(s){rotulos.remove(s);s.material.map?.dispose();s.material.dispose();}
        s=etiqueta(texto,{color:hex(COLOR_CAT[cat]||COLOR_ZONA.DESPACHO),tam:26,escala:0.016,fondo:'rgba(255,255,255,.94)'});s.userData.texto=texto;rotCache.set(id,s);rotulos.add(s);}
      s.position.set(cx,1.9,cz);vistos.add(id);
      if(cat==='BLOQUEADO'||(l?.causas?.length&&cat==='INSPECCION')){const a=anillo.clone();a.material=anillo.material.clone();a.material.color.set(COLOR_CAT[cat]);a.position.set(cx,0.03,cz);a.scale.setScalar(Math.max(1,Math.sqrt(rs.length)*0.9));rotulos.add(a);anillos.push(a);}
    }
    for(const [id,s] of rotCache)if(!vistos.has(id)){rotulos.remove(s);s.material.map?.dispose();s.material.dispose();rotCache.delete(id);}
  }

  // ---------- Cámara ----------
  function vista(modo,rapido=false){
    const d=E.layout;if(!d)return;
    E.modo=modo;ctrl.enabled=modo!=='operador';
    camara.fov=modo==='operador'?62:modo==='iso'?28:38;camara.updateProjectionMatrix();
    const cx=d.ancho/2,cz=d.fondo/2,m=Math.max(d.ancho,d.fondo);
    const V={general:{p:[cx,m*0.9,d.fondo*1.32],t:[cx,0,d.fondo*0.5]},iso:{p:[cx+m*1.1,m*1.0,cz+m*1.1],t:[cx,0,cz]},top:{p:[cx,m*1.45,cz+0.01],t:[cx,0,cz]}}[modo];
    if(V){
      const dest={p:new THREE.Vector3(...V.p),t:new THREE.Vector3(...V.t)};
      if(rapido){camara.position.copy(dest.p);ctrl.target.copy(dest.t);E.destino=null;}else E.destino=dest;
    }
    ajustarControles();
  }
  function enfocar(x,y,z,dist=12){
    if(E.modo==='operador')vista('general',true);
    E.destino={p:new THREE.Vector3(x+dist*0.45,y+dist*0.75,z+dist*0.9),t:new THREE.Vector3(x,y,z)};
  }
  const tmp=new THREE.Vector3();
  function camaraOperador(a){
    const x=E.rec.get(E.operador);if(!x)return;
    const f=posRecurso(E.operador,a);
    camara.position.set(f.x,2.3,f.z);
    tmp.set(f.x+Math.sin(f.rot)*8,0.9,f.z+Math.cos(f.rot)*8);camara.lookAt(tmp);
  }
  function objetivoSeguir(a){
    if(E.sel?.tipo==='rec'){const f=posRecurso(E.sel.id,a);return {x:f.x,y:0.8,z:f.z};}
    if(E.sel?.tipo==='hu'){const r=E.porHU.get(E.sel.id);if(r)return {x:r.x,y:r.y+0.6,z:r.z};}
    for(const [id,x] of E.rec){if(x.r.tipo==='OPERARIO')continue;const f=posRecurso(id,a);if(f.fase&&f.fase!=='reposo')return {x:f.x,y:0.8,z:f.z};}
    return null;
  }

  // ---------- Selección, búsqueda y ficha ----------
  const rayo=new THREE.Raycaster(),puntero=new THREE.Vector2();
  function pick(ev){
    const r=lienzo.getBoundingClientRect();puntero.set((ev.clientX-r.left)/r.width*2-1,-((ev.clientY-r.top)/r.height)*2+1);rayo.setFromCamera(puntero,camara);
    const cuerpos=[...E.rec.values()].map(x=>x.g).filter(g=>g.visible);
    const hr=rayo.intersectObjects(cuerpos,true)[0],hp=rayo.intersectObject(iPila,false).find(h=>E.P[h.instanceId]?.ok);
    if(hr&&(!hp||hr.distance<hp.distance))return {tipo:'rec',id:hr.object.userData.rec};
    if(hp)return {tipo:'hu',id:E.P[hp.instanceId].p.id};
    return null;
  }
  function seleccionar(s,enfoque=false){
    E.sel=s;if(!s){ficha.hidden=true;selCaja.visible=false;return;}
    ficharSel();
    if(enfoque){if(s.tipo==='hu'){const r=E.porHU.get(s.id);if(r)enfocar(r.x,r.y,r.z);}else{const f=posRecurso(s.id,simAbs());enfocar(f.x,0.8,f.z,14);}}
  }
  const fila=(k,v)=>`<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`;
  const tarea_=t=>t?`${esc(t.tipo.toLowerCase().replace('_',' '))}: ${esc(t.desde||'')} → ${esc(t.hacia||'')}`:'';
  function ficharSel(){
    const s=E.sel;if(!s){ficha.hidden=true;return;}
    const a=simAbs();
    if(s.tipo==='rec'){
      const x=E.rec.get(s.id);if(!x){ficha.hidden=true;return;}
      const f=posRecurso(s.id,a),r=x.r;
      ficha.hidden=false;
      ficha.innerHTML=`<button class="e3d-x" aria-label="Cerrar">×</button><h3>${esc(r.nombre)}</h3><p class="e3d-sub">${esc(r.id)} · ${esc(r.tipo.toLowerCase())}</p>
        <dl>${fila('Estado',f.fase==='reposo'?'Libre':{vacio:'Yendo a recoger',toma:'Tomando la paleta',carga:'Llevando la paleta',deja:'Dejando la paleta',camina:'Caminando a su puesto',trabaja:'Trabajando en su puesto'}[f.fase]||'Libre')}
        ${f.est?fila('Puesto',esc(`${NOMBRE_EST[f.est.tipo]||f.est.nombre}${f.est.ref?` · ${f.est.ref}`:''}`)):''}${f.t?fila('Tarea',tarea_(f.t)):''}${f.t?fila('Paleta',esc(f.t.paleta||'—')):''}${r.bateria!=null?fila('Batería',`${Math.round(r.bateria)} %`):''}${r.turno?fila('Turno',`${hh(r.turno[0])}–${hh(r.turno[1])}`):''}
        ${(r.noDisponible||[]).length?fila('No disponible',esc(r.noDisponible.map(n=>n.motivo||'incidencia').join(', '))):''}</dl>
        ${r.tipo!=='OPERARIO'?'<button class="e3d-acc" data-pov="1">Ver desde este equipo</button>':''}`;
    }else{
      const reg=E.porHU.get(s.id);if(!reg){ficha.hidden=true;return;}
      const p=reg.p,l=reg.lote,dias=Math.round((Date.parse(p.vence)-Date.parse(E.v.hoy))/864e5);
      const movs=E.W.movimientos.filter(m=>m.hu===p.id).slice(0,3),tar=(E.tpp.get(p.id)||[])[0];
      ficha.hidden=false;
      ficha.innerHTML=`<button class="e3d-x" aria-label="Cerrar">×</button><h3>${esc(p.id)}</h3><p class="e3d-sub">${esc(p.nombre)} · ${esc(p.lote)}</p>
        <dl>${fila('Paleta',`${num(p.cajas)} cajas · ${num(p.kg)} kg · ${p.m3.toLocaleString('es-PE')} m³`)}${l?fila('Lote',`${num(l.cajas)} cajas · ${num(l.kg)} kg · ${l.m3.toLocaleString('es-PE')} m³`):''}
        ${fila('Ubicación',`<code>${esc(p.ubicacion)}</code>`)}${fila('Calidad',`<span class="e3d-pt" style="background:${hex(COLOR_CAT[reg.cat]||COLOR_PRODUCTO[p.producto])}"></span>${esc(NOMBRE_CAT[reg.cat])}`)}
        ${l?.progreso!=null&&reg.cat!=='DISPONIBLE'&&reg.cat!=='BLOQUEADO'?fila('Avance',`${Math.round(l.progreso*100)} %${l.previsto?` · listo ${esc(l.previsto)}`:''}`):''}
        ${l?.reservado?fila('Reservado',`${num(l.reservado)} cajas`):''}${fila('Vence',`${esc(dd(p.vence))} · ${dias} d`)}${tar?fila('Moviéndose',tarea_(tar)):''}</dl>
        ${l?.causas?.length?`<p class="e3d-causa"><b>Causas:</b> ${esc(l.causas.join('; '))}</p>`:''}
        ${p.fefo?'<p class="e3d-fefo">Siguiente en salir (FEFO)</p>':''}
        ${movs.length?`<ul class="e3d-hist">${movs.map(m=>`<li><b>${esc(m.tipo.toLowerCase())}</b> ${esc(m.desde)} → ${esc(m.hacia)}<small>${esc(m.fecha)}</small></li>`).join('')}</ul>`:''}`;
    }
  }
  function buscar(q){
    q=q.trim().toLowerCase();
    if(!q){E.busca=null;pintarColores();colocar(simAbs(),true);return;}
    const W=E.W,todos=W.palets.filter(p=>p.id.toLowerCase().includes(q)||p.lote.toLowerCase().includes(q)||p.ubicacion.toLowerCase().includes(q)||p.nombre.toLowerCase().includes(q));
    if(!todos.length){mostrarTip('Sin resultados para «'+q+'»',lienzo.clientWidth/2,60);return;}
    const alm=todos[0].almacen;
    if(alm!==E.almacen){E.almacen=alm;E.sel=null;construir(W.almacenes.find(a=>a.id===alm));indexar();poblar();asegurarRecursos();controles();}
    E.busca=new Set(todos.filter(p=>p.almacen===E.almacen).map(p=>p.id));pintarColores();colocar(simAbs(),true);
    const rs=[...E.busca].map(id=>E.porHU.get(id)).filter(Boolean);
    if(rs.length){const cx=rs.reduce((t,r)=>t+r.x,0)/rs.length,cz=rs.reduce((t,r)=>t+r.z,0)/rs.length,cy=rs[0].y;
      enfocar(cx,cy,cz,Math.max(10,Math.sqrt(rs.length)*5));if(rs.length===1)seleccionar({tipo:'hu',id:rs[0].p.id});}
  }
  function mostrarTip(t,x,y){tip.hidden=false;tip.textContent=t;tip.style.left=`${Math.min(x+14,lienzo.clientWidth-190)}px`;tip.style.top=`${y+12}px`;}
  lienzo.addEventListener('pointerdown',e=>{lienzo._d=[e.clientX,e.clientY];});
  lienzo.addEventListener('pointerup',e=>{if(!lienzo._d||Math.hypot(e.clientX-lienzo._d[0],e.clientY-lienzo._d[1])>5)return;seleccionar(pick(e));});
  lienzo.addEventListener('pointermove',e=>{
    if(e.buttons)return;const h=pick(e),r=el.getBoundingClientRect();lienzo.style.cursor=h?'pointer':'grab';
    if(!h){tip.hidden=true;return;}
    if(h.tipo==='hu'){const g=E.porHU.get(h.id);mostrarTip(`${h.id} · ${g.p.lote} · ${num(g.p.cajas)} cj · ${NOMBRE_CAT[g.cat]}`,e.clientX-r.left,e.clientY-r.top);}
    else mostrarTip(E.rec.get(h.id).r.nombre,e.clientX-r.left,e.clientY-r.top);
  });
  lienzo.addEventListener('pointerleave',()=>{tip.hidden=true;});

  // ---------- Controles ----------
  const sup=el.querySelector('.e3d-alm'),filt=el.querySelector('.e3d-filtro'),cam=el.querySelector('.e3d-camaras'),pie=el.querySelector('.e3d-pie'),buscador=el.querySelector('.e3d-buscar');
  let huellaCtrl='';
  function controles(){
    const W=E.W,A=E.A;
    const cuenta=c=>A.lotes.filter(l=>l.almacen===E.almacen&&(!c||l.categoria===c)).reduce((t,l)=>t+l.cajas,0);
    const prods=[...new Set(A.inventario.map(x=>x.producto))];
    const h=JSON.stringify([E.almacen,E.filtro,E.modo,E.seguir,E.operador,E.expandido,FILTROS.map(f=>cuenta(f[0])),W.almacenes.map(a=>[a.paletas,A.wes.tareas.filter(t=>t.almacen===a.id&&t.estado==='EN_EJECUCION').length])]);
    if(h===huellaCtrl)return;huellaCtrl=h;
    const mov=id=>A.wes.tareas.filter(t=>t.almacen===id&&t.estado==='EN_EJECUCION').length;
    sup.innerHTML=W.almacenes.map(a=>`<button role="tab" data-alm="${esc(a.id)}" aria-selected="${a.id===E.almacen}">${esc(a.nombre)} <small>${a.paletas} paletas${mov(a.id)?` · ${mov(a.id)} en movimiento`:''}</small></button>`).join('');
    filt.innerHTML=FILTROS.map(([c,t])=>`<button data-cat="${c||''}" aria-pressed="${E.filtro.cat===c}">${c?`<i style="background:${hex(COLOR_CAT[c]||0x16a34a)}"></i>`:''}${t} <small>${num(cuenta(c))}</small></button>`).join('')
      +`<select data-prod aria-label="Filtrar por producto"><option value="">Todos los productos</option>${prods.map(p=>`<option value="${esc(p)}" ${E.filtro.producto===p?'selected':''}>${esc(A.inventario.find(x=>x.producto===p).nombre)}</option>`).join('')}</select>`;
    const eq=[...E.rec.values()].filter(x=>x.r.tipo!=='OPERARIO');
    cam.innerHTML=[['general','General'],['iso','Isométrica'],['top','Planta'],['operador','Operador']].map(([k,t])=>`<button data-cam="${k}" aria-pressed="${E.modo===k}">${t}</button>`).join('')
      +(E.modo==='operador'&&eq.length?`<select data-op aria-label="Equipo">${eq.map(x=>`<option value="${esc(x.r.id)}" ${x.r.id===E.operador?'selected':''}>${esc(x.r.nombre)}</option>`).join('')}</select>`:'')
      +`<button data-seguir aria-pressed="${E.seguir}" title="La cámara sigue lo seleccionado o el equipo en movimiento">Seguir</button><button data-grande aria-pressed="${E.expandido}">${E.expandido?'Cerrar':'Ampliar'}</button>`;
  }
  function piePagina(){
    const A=E.A,mios=E.P,n=c=>mios.filter(r=>r.cat===c).length;
    pie.innerHTML=[['Disponible',n('DISPONIBLE'),0x16a34a],['Cuarentena',n('CUARENTENA'),COLOR_CAT.CUARENTENA],['Inspección',n('INSPECCION'),COLOR_CAT.INSPECCION],['Bloqueado',n('BLOQUEADO'),COLOR_CAT.BLOQUEADO],['Recepción',n('RECEPCION'),COLOR_CAT.RECEPCION]]
      .map(([t,c,k])=>`<span><i style="background:${hex(k)}"></i><b>${c}</b> ${t}</span>`).join('')
      +`<span class="e3d-lyn"><i class="aro" style="border-color:${hex(AZUL_RES)}"></i>reservado</span><span class="e3d-lyn"><i class="aro" style="border-color:${hex(VERDE)}"></i>sale primero</span>`
      +(E.almacen==='ALM-FRIO'&&A.frio?`<span class="${A.frio.fuera?'e3d-mal':''}"><b>${A.frio.temp.toLocaleString('es-PE')} °C</b> cámara (2–5)</span>`:'');
  }
  el.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.classList.contains('e3d-x'))return seleccionar(null);
    if(b.dataset.alm){E.almacen=b.dataset.alm;E.sel=null;E.busca=null;ficha.hidden=true;refrescar(true);return;}
    if('cat' in b.dataset){E.filtro.cat=b.dataset.cat||null;pintarColores();colocar(simAbs(),true);huellaCtrl='';controles();return;}
    if(b.dataset.cam){vista(b.dataset.cam);huellaCtrl='';controles();return;}
    if('seguir' in b.dataset){E.seguir=!E.seguir;huellaCtrl='';controles();return;}
    if('grande' in b.dataset)return expandir();
    if('pov' in b.dataset&&E.sel?.tipo==='rec'){E.operador=E.sel.id;vista('operador');huellaCtrl='';controles();}
  });
  el.addEventListener('change',e=>{
    if(e.target.matches('[data-prod]')){E.filtro.producto=e.target.value||null;pintarColores();colocar(simAbs(),true);huellaCtrl='';controles();}
    if(e.target.matches('[data-op]')){E.operador=e.target.value;}
  });
  buscador.addEventListener('submit',e=>{e.preventDefault();buscar(buscador.querySelector('input').value);});
  buscador.querySelector('input').addEventListener('input',e=>{if(!e.target.value&&E.busca)buscar('');});

  // ---------- Pantalla completa sin reiniciar la escena ----------
  function expandir(){
    if(E.expandido)return plegar();
    E.expandido=true;E.hueco=el.parentElement;document.body.append(el);el.classList.add('e3d-grande');document.body.classList.add('e3d-bloq');
    el.requestFullscreen?.().catch(()=>{});huellaCtrl='';controles();ajustar();
  }
  function plegar(){
    if(!E.expandido)return;E.expandido=false;el.classList.remove('e3d-grande');document.body.classList.remove('e3d-bloq');
    if(document.fullscreenElement===el)document.exitFullscreen?.().catch(()=>{});
    const h=document.querySelector('[data-escena="wms"]')||E.hueco;if(h&&h.isConnected)h.replaceChildren(el);
    huellaCtrl='';controles();ajustar();
  }
  document.addEventListener('fullscreenchange',()=>{if(E.expandido&&!document.fullscreenElement&&E.entroPantalla)plegar();E.entroPantalla=document.fullscreenElement===el;});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&E.expandido&&!document.fullscreenElement)plegar();});

  // ---------- Bucle ----------
  const simAbs=()=>E.S?.simAhora?E.S.simAhora()/60000:E.abs0;
  function ajustar(){const w=el.clientWidth,h=el.clientHeight;if(!w||!h)return;renderer.setSize(w,h,false);camara.aspect=w/h;camara.updateProjectionMatrix();}
  function ajustarControles(){ctrl.enableRotate=E.modo!=='top';}
  new ResizeObserver(ajustar).observe(el);
  // Rótulo sobre cada persona que está en un puesto: qué hace y para qué pedido.
  function marca(x,f){
    const texto=x.g.visible&&f.est?`${NOMBRE_EST[f.est.tipo]||f.est.nombre}${f.est.ref?` · ${f.est.ref.split(' · ')[0]}`:''}`:'';
    if(x.marcaTxt===texto)return;x.marcaTxt=texto;
    if(x.marca){x.g.remove(x.marca);x.marca.material.map?.dispose();x.marca.material.dispose();x.marca=null;}
    if(texto){x.marca=etiqueta(texto,{color:'#0f2763',tam:24,escala:0.014,fondo:'rgba(255,255,255,.95)'});x.marca.position.set(0,2.15,0);x.g.add(x.marca);}
  }
  // Panel «Personal en vivo»: cada persona y equipo con lo que está haciendo ahora, y el flujo de entrada a salida con cuántos trabajan en cada paso.
  const panelP=el.querySelector('.e3d-personal'),listaP=panelP.querySelector('ul'),flujoP=panelP.querySelector('.e3d-flujo');
  const PASO_TAREA={LLEGADA:'Recepción',RECEPCION_UBIC:'Recepción',UBICACION:'Ubicación',REUBICAR:'Ubicación',PICKING:'Picking',CARGA:'Carga',RECARGA:null};
  const PASO_EST={PACKING:'Packing',VERIFICACION:'Verificación',MUELLE:'Carga',CARGA:'Carga',INSPECCION:'Calidad'};
  const FLUJO=['Recepción','Calidad','Ubicación','Picking','Packing','Verificación','Carga'];
  function queHace(x,f,a){
    const r=x.r;
    if(r.tipo==='OPERARIO'&&!enTurno(r,a))return ['Fuera de turno',null,'fuera'];
    if(f.est)return [f.fase==='camina'?`Va a ${(NOMBRE_EST[f.est.tipo]||f.est.nombre).toLowerCase()}`:`${NOMBRE_EST[f.est.tipo]||f.est.nombre}${f.est.cajas?` · ${num(f.est.cajas)} cajas`:''}`,f.est.ref||null,PASO_EST[f.est.tipo]];
    if(r.tipo==='OPERARIO'){const eq=[...E.lin.entries()].find(([,L])=>L.some(t=>t.operario===r.id&&a>=t.ini&&a<t.fin));if(eq)return [`Maneja ${E.rec.get(eq[0])?.r.nombre||eq[0]}`,null,null];return ['Libre, en espera',null,'libre'];}
    if(f.t){const fase={vacio:'va a recoger',toma:'toma la paleta',carga:'lleva la paleta',deja:'deja la paleta'}[f.fase]||'';return [`${(f.t.tipo||'').toLowerCase().replace('_',' ')}: ${fase}`,`${f.t.paleta||''} ${f.t.desde||''} → ${f.t.hacia||''}`.trim(),PASO_TAREA[f.t.tipo]];}
    return [r.bateria!=null&&r.bateria<25?'Cargando batería':'Libre',null,'libre'];
  }
  function pintarPersonal(a){
    if(panelP.classList.contains('plegado'))return;
    const cuenta={},filas=[],libres=[],fuera=[];
    for(const [id,x] of E.rec){
      const f=x.f||posRecurso(id,a),[que,det,paso]=queHace(x,f,a);
      if(paso&&FLUJO.includes(paso))cuenta[paso]=(cuenta[paso]||0)+1;
      if(x.r.virtual&&!f.est)continue;
      if(paso==='libre'&&!(E.sel?.tipo==='rec'&&E.sel.id===id)){libres.push(`<button type="button" data-rec-ver="${esc(id)}">${esc(x.r.nombre)}</button>`);continue;}
      if(paso==='fuera'){fuera.push(x.r.nombre);continue;}
      filas.push(`<li class="${paso==='fuera'?'fuera':paso==='libre'?'libre':'activo'}${E.sel?.tipo==='rec'&&E.sel.id===id?' sel':''}"><button type="button" data-rec-ver="${esc(id)}"><b>${esc(x.r.nombre)}</b><span>${esc(que)}</span>${det?`<small>${esc(det)}</small>`:''}</button></li>`);
    }
    if(!filas.length)filas.push('<li class="nada">Nadie trabajando en este momento.</li>');
    if(libres.length)filas.push(`<li class="resto"><b>Libres:</b> ${libres.join(', ')}</li>`);
    if(fuera.length)filas.push(`<li class="resto"><b>Fuera de turno:</b> ${fuera.length} operario${fuera.length>1?'s':''}</li>`);
    const h=filas.join('')+FLUJO.map(p=>cuenta[p]||0).join();
    if(h===E.huellaP)return;E.huellaP=h;
    flujoP.innerHTML=FLUJO.map((p,i)=>`${i?'<i>→</i>':''}<span class="${cuenta[p]?'act':''}">${p}${cuenta[p]?` <b>${cuenta[p]}</b>`:''}</span>`).join('');
    listaP.innerHTML=filas.join('');
  }
  panelP.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;e.stopPropagation();
    if('personal' in b.dataset){const p=panelP.classList.toggle('plegado');b.setAttribute('aria-expanded',String(!p));E.huellaP='';return;}
    if(b.dataset.recVer){seleccionar({tipo:'rec',id:b.dataset.recVer},true);E.seguir=true;huellaCtrl='';controles();E.huellaP='';}
  });
  let ult=0,pulso=0;
  function cuadro(ts){
    if(!E.activo)return;requestAnimationFrame(cuadro);
    if(!el.isConnected||document.hidden||!E.A)return;
    const dt=Math.min(0.1,(ts-ult)/1000||0.016);ult=ts;pulso+=dt;
    const a=simAbs();
    // Paletas que se están moviendo (solo esas se recalculan cada cuadro).
    if(E.tpp.size)colocar(a);
    let moviendo=null;asignar(a);
    for(const [id,x] of E.rec){
      const f=posRecurso(id,a),pers=x.r.tipo==='OPERARIO';
      const monta=pers&&(E.montado.get(id)||[]).some(([i,o])=>a>=i&&a<o);
      x.g.visible=!(pers&&(!enTurno(x.r,a)||monta))&&!(E.modo==='operador'&&id===E.operador);
      x.g.position.set(f.x,0,f.z);
      let d=angDif(x.rot,f.rot);x.rot+=d*Math.min(1,dt*10);x.g.rotation.y=x.rot+(f.fase==='trabaja'?Math.sin(pulso*2.2+x.k)*0.45:0);
      if(pers)x.g.position.y=f.fase==='camina'?Math.abs(Math.sin(pulso*9))*0.06:0;
      marca(x,f);
      const horq=x.g.userData.horq;if(horq&&!pers){const sube=f.fase==='carga'||(f.fase==='deja'&&f.u<0.5)||(f.fase==='toma'&&f.u>0.5);horq.position.y=(x.r.tipo==='TRANSPALETA'?0:0.12)+(sube?0.22:0);}
      x.f=f;if(!moviendo&&f.fase&&f.fase!=='reposo'&&!pers)moviendo=id;
    }
    E.moviendo=moviendo;
    for(const an of anillos)an.material.opacity=0.35+0.4*Math.abs(Math.sin(pulso*2.4));
    const sel=E.sel;
    if(sel?.tipo==='hu'){const r=E.porHU.get(sel.id);if(r){selCaja.visible=true;selCaja.scale.set(1.25,r.h+0.2,1.05);selCaja.position.set(r.x,r.y+0.07+(r.h+0.14)/2,r.z);}else selCaja.visible=false;}else selCaja.visible=false;
    if(E.modo==='operador')camaraOperador(a);
    else{
      if(E.seguir&&!E.destino){const o=objetivoSeguir(a);if(o){tmp.set(o.x,o.y,o.z).sub(ctrl.target).multiplyScalar(Math.min(1,dt*3));ctrl.target.add(tmp);camara.position.add(tmp);}}
      if(E.destino){ctrl.target.lerp(E.destino.t,Math.min(1,dt*3));camara.position.lerp(E.destino.p,Math.min(1,dt*3));if(camara.position.distanceTo(E.destino.p)<0.4&&ctrl.target.distanceTo(E.destino.t)<0.3)E.destino=null;}
      ctrl.update();
    }
    if(ts-E.ultTxt>400){E.ultTxt=ts;const d0=E.v?.d0,dia=Math.floor(a/1440);
      horaEl.innerHTML=d0?`<b>${hh(((a%1440)+1440)%1440)}</b> ${dd(isoMas(d0,dia))} <small>${E.v.reloj?.corriendo?`×${E.v.reloj.vel||60}`:'en pausa'}</small>`:'';
      if(E.sel?.tipo==='rec')ficharSel();pintarPersonal(a);}
    renderer.render(escena,camara);
  }

  function refrescar(forzar=false){
    if(!E.A)return;
    const W=E.W;
    if(!E.almacen||!W.almacenes.some(a=>a.id===E.almacen))E.almacen=W.almacenes[0].id;
    const d=W.almacenes.find(a=>a.id===E.almacen);
    if(!E.layout||E.layout.id!==d.id||forzar){construir(d);} else E.layout=d;
    indexar();asegurarRecursos();poblar();rotular();controles();piePagina();if(E.sel)ficharSel();
  }
  return {
    el,
    actualizar(v,S){if(!v.a4||!v.wms)return;E.v=v;E.S=S;E.A=v.a4;E.W=v.wms;refrescar();},
    activar(){ajustar();if(!E.activo){E.activo=true;ult=performance.now();requestAnimationFrame(cuadro);}},
    pausar(){if(!E.expandido)E.activo=false;},
    expandido:()=>E.expandido,
    // Desde las listas del panel: llevar la cámara a una paleta, un lote o una ubicación.
    ver(texto){buscador.querySelector('input').value=texto;buscar(texto);},
    vista:m=>vista(m)
  };
}
