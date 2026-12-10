// Las 18 máquinas de la planta en 3D, con su estado en vivo y su horario de hoy dibujado en el piso, delante de cada una.
// Solo muestra lo que informan `v.p3d` y `v.a2.calendario`. No programa mantenimientos ni órdenes: eso lo decide Planeamiento.
import * as THREE from '/vendor/three-sie.js';
import {etiqueta,esc} from './escena-util.js';
import {crearBase} from './escena-base.js';
import {modelo,MAT,cil,caja,sombra,COLOR_LINEA,ESTADO_COLOR,ESTADO_TEXTO} from './planta3d.js';

const COLOR_BARRA={PRODUCCION:0x2f6fcb,INTERRUMPIDA:0xb45309,LIMPIEZA:0x14a3a3,PREVENTIVO:0xf59e0b,CORRECTIVO:0xef4444,PRUEBAS:0x8b5cf6,INSPECCION_SANITARIA:0x8b5cf6};
const COLUMNAS=6,CELDA_X=13.5,CELDA_Z=15;
const hm=m=>`${String(Math.floor(((m%1440)+1440)%1440/60)).padStart(2,'0')}:${String(Math.floor(m%60)).padStart(2,'0')}`;
const horas=m=>`${(Math.round(m/6)/10).toLocaleString('es-PE')} h`;

export function crearMaquinas3D(){
  const el=document.createElement('div');el.className='e3d e3d-maquinas';
  el.innerHTML=`<canvas class="e3d-lienzo" aria-label="Máquinas de la planta en 3D"></canvas>
    <div class="e3d-camaras" role="group" aria-label="Cámara"><button type="button" data-cam="general" aria-pressed="true">Todas</button><button type="button" data-cam="cenital" aria-pressed="false">Desde arriba</button><button type="button" data-cam="zoom" aria-pressed="false">Acercar a la elegida</button><button type="button" data-grande aria-label="Pantalla completa">⛶</button></div>
    <div class="e3d-hora" aria-live="off"></div><div class="e3d-tip" hidden></div><div class="e3d-pie"></div>`;
  const lienzo=el.querySelector('canvas'),tip=el.querySelector('.e3d-tip'),horaEl=el.querySelector('.e3d-hora'),pie=el.querySelector('.e3d-pie');
  const B=crearBase(el,lienzo,{sombraAncho:70});
  if(!B){el.innerHTML='<p class="e3d-sin">Este navegador no puede mostrar la vista 3D. El horario de cada máquina está en la tabla de abajo.</p>';return {el,actualizar(){},activar(){},pausar(){},expandido:()=>false};}
  const {escena}=B;
  const mundo=new THREE.Group(),dinamico=new THREE.Group();escena.add(mundo,dinamico);
  const E={P:null,estructura:'',huella:'',sel:null,modo:'general',objetos:[],unidades:new Map(),centro:new THREE.Vector3(),ahora:0,desde:0};
  const resaltado=new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1,1,1)),new THREE.LineBasicMaterial({color:0x0b5fff}));resaltado.visible=false;escena.add(resaltado);

  const posDeCelda=i=>new THREE.Vector3((i%COLUMNAS-(COLUMNAS-1)/2)*CELDA_X,0,(Math.floor(i/COLUMNAS)-1)*CELDA_Z);

  // ---------- Estructura (se arma una vez): piso, pedestales y modelos ----------
  function construir(P){
    mundo.clear();E.objetos=[];E.unidades.clear();
    const filas=Math.ceil(P.maquinas.length/COLUMNAS),ancho=COLUMNAS*CELDA_X+10,fondo=filas*CELDA_Z+12;
    const suelo=new THREE.Mesh(new THREE.PlaneGeometry(ancho,fondo),new THREE.MeshStandardMaterial({color:0xe6e9ef,roughness:0.8}));suelo.rotation.x=-Math.PI/2;suelo.position.set(0,0,0);suelo.receiveShadow=true;mundo.add(suelo);
    const rej=new THREE.GridHelper(Math.max(ancho,fondo),Math.round(Math.max(ancho,fondo)/2),0xc8cfdb,0xd5dbe5);rej.position.y=0.01;rej.material.transparent=true;rej.material.opacity=0.45;mundo.add(rej);
    P.maquinas.forEach((m,i)=>{
      const c=posDeCelda(i),col=COLOR_LINEA[m.lineas[0]]||0x64748b,g=new THREE.Group();g.position.copy(c);
      const ped=cil(5.1,0.18,new THREE.MeshStandardMaterial({color:0xf4f6fa,roughness:0.6,metalness:0.05}),48);ped.position.y=0.09;ped.receiveShadow=true;g.add(ped);
      const anillo=new THREE.Mesh(new THREE.RingGeometry(4.7,5.1,64),new THREE.MeshBasicMaterial({color:0x94a3b8,side:THREE.DoubleSide,transparent:true,opacity:0.9}));anillo.rotation.x=-Math.PI/2;anillo.position.y=0.2;g.add(anillo);
      const mod=modelo(m.forma,m.dim,m.lineas.length===1?col:0x4b5563);mod.scale.setScalar(Math.min(1,6.4/Math.max(m.dim[0],m.dim[2],m.dim[1]*0.9)));g.add(mod);
      const alto=m.dim[1]*mod.scale.y;
      const lamp=new THREE.Mesh(new THREE.SphereGeometry(0.26,16,12),new THREE.MeshStandardMaterial({color:0x94a3b8,emissive:0x94a3b8,emissiveIntensity:0.9}));lamp.position.set(0,alto+0.6,0);g.add(lamp);
      const t=etiqueta(`${m.slot} ${m.nombre}`,{color:'#1f2a44',tam:30,escala:0.024,fondo:'rgba(255,255,255,.92)'});t.position.set(0,alto+1.7,0);g.add(t);
      // Aviso de intervención: caja translúcida alrededor de la máquina cuando está fuera de servicio
      const aviso=new THREE.Mesh(new THREE.BoxGeometry(Math.max(m.dim[0]*mod.scale.x,3)+0.8,alto+0.6,Math.max(m.dim[2]*mod.scale.z,3)+0.8),new THREE.MeshBasicMaterial({color:0xef4444,transparent:true,opacity:0.0,depthWrite:false}));aviso.position.y=(alto+0.6)/2;g.add(aviso);
      // Aro de trabajo: gira alrededor de la máquina cuando está procesando
      const trabajo=new THREE.Mesh(new THREE.TorusGeometry(Math.max(m.dim[0],m.dim[2])*0.55*mod.scale.x+0.6,0.07,8,64),new THREE.MeshBasicMaterial({color:0x22c55e,transparent:true,opacity:0}));trabajo.rotation.x=Math.PI/2;trabajo.position.y=alto*0.5;g.add(trabajo);
      g.userData={tipo:'maquina',slot:m.slot};g.traverse(o=>{if(o.isMesh)o.userData.dueno=g;});sombra(g);mundo.add(g);E.objetos.push(g);
      E.unidades.set(m.slot,{g,m,i,c,lamp,aviso,trabajo,anillo,alto,franja:new THREE.Group(),mod});
      g.add(E.unidades.get(m.slot).franja);
    });
    E.centro.set(0,0,0);
  }

  // ---------- Horario de hoy: una franja en el piso, delante de cada máquina (00:00 a 24:00) ----------
  function horarios(v){
    const k=v.a2?.calendario;if(!k)return;E.ahora=k.ahora;E.desde=k.desde-(k.desde%1440);
    const ini=E.desde,fin=ini+1440,W=8.6,H=0.12,D=0.9;
    for(const [slot,u] of E.unidades){
      u.franja.clear();
      const z=Math.max(u.m.dim[2]*u.mod.scale.z/2,2.4)+2.4,xA=a=>-W/2+(a-ini)/1440*W;
      const fondoF=caja(W,H,D,new THREE.MeshStandardMaterial({color:0xdfe4ee,roughness:0.9}));fondoF.position.set(0,H/2,z);u.franja.add(fondoF);
      const fila=k.filas.find(f=>f.id===u.m.id||f.id===slot);
      for(const b of (fila?.barras||[])){const a=Math.max(b.ini,ini),e=Math.min(b.fin,fin);if(e<=a)continue;
        const w=Math.max(0.05,(e-a)/1440*W),seg=caja(w,H+0.06,D,new THREE.MeshStandardMaterial({color:COLOR_BARRA[b.tipo]||0x2f6fcb,roughness:0.5}));seg.position.set(xA(a)+w/2,(H+0.06)/2,z);u.franja.add(seg);}
      for(const h of [0,6,12,18,24]){const tic=caja(0.04,0.2,D+0.4,new THREE.MeshBasicMaterial({color:0x6b7a99}));tic.position.set(-W/2+h/24*W,0.1,z);u.franja.add(tic);
        const t=etiqueta(String(h).padStart(2,'0'),{color:'#6b7a99',tam:20,escala:0.014});t.position.set(-W/2+h/24*W,0.55,z+1.0);u.franja.add(t);}
      if(E.ahora>=ini&&E.ahora<=fin){const ma=caja(0.12,0.7,D+0.6,new THREE.MeshBasicMaterial({color:0x0b5fff}));ma.position.set(xA(E.ahora),0.35,z);u.franja.add(ma);
        const tn=etiqueta(`ahora ${hm(E.ahora)}`,{color:'#0b5fff',tam:20,escala:0.015});tn.position.set(xA(E.ahora),1.0,z);u.franja.add(tn);}
      const prod=(fila?.barras||[]).filter(b=>b.tipo==='PRODUCCION').reduce((t,b)=>t+Math.max(0,Math.min(b.fin,fin)-Math.max(b.ini,ini)),0),
        man=(fila?.barras||[]).filter(b=>b.tipo==='PREVENTIVO'||b.tipo==='CORRECTIVO'||b.tipo==='PRUEBAS').reduce((t,b)=>t+Math.max(0,Math.min(b.fin,fin)-Math.max(b.ini,ini)),0);
      u.uso={prod,man};
      const tx=etiqueta(`Hoy: ${horas(prod)} producción${man?` · ${horas(man)} mantenimiento`:''}`,{color:'#33436b',tam:22,escala:0.016,fondo:'rgba(255,255,255,.9)'});tx.position.set(0,1.6,z+2.0);u.franja.add(tx);
    }
  }

  // ---------- Estado en vivo ----------
  function estados(P){
    horaEl.innerHTML=`<b>${hm(P.abs)}</b><small>${P.hoy.slice(8)}/${P.hoy.slice(5,7)}</small>`;
    let op=0,man=0,inac=0;
    for(const m of P.maquinas){const u=E.unidades.get(m.slot);if(!u)continue;const c=ESTADO_COLOR(m.estado);
      u.lamp.material.color.setHex(c);u.lamp.material.emissive.setHex(c);u.lamp.userData.parpadea=/CORRECTIVO|FALLA|DIAGNOSTICO/.test(m.estado);
      u.anillo.material.color.setHex(c);u.estado=m.estado;
      const fuera=/PREVENTIVO|CORRECTIVO|FALLA|DIAGNOSTICO|ESPERA|PRUEBAS|LIBERACION|REVISION/.test(m.estado);
      u.aviso.material.color.setHex(c);u.aviso.material.opacity=fuera?0.14:0;u.fuera=fuera;u.opera=!!m.trabajando||m.estado==='OPERANDO';
      u.trabajo.material.color.setHex(0x22c55e);u.trabajo.material.opacity=u.opera?0.8:0;
      if(fuera)man++;else if(u.opera)op++;else inac++;}
    pie.innerHTML=`<span><i style="background:#22c55e"></i>${op} operando</span><span><i style="background:#94a3b8"></i>${inac} disponibles</span><span><i style="background:#f59e0b"></i>${man} en mantenimiento o pruebas</span><span><i style="background:#2f6fcb"></i>Barra azul: producción</span><span><i style="background:#f59e0b"></i>Barra ámbar: mantenimiento</span>`;
  }

  // ---------- Selección y cámaras ----------
  function seleccionar(slot,{mover=true}={}){
    E.sel=slot;const u=slot&&E.unidades.get(slot);
    if(!u){resaltado.visible=false;return;}
    const b=new THREE.Box3().setFromObject(u.g),tam=b.getSize(new THREE.Vector3()),c=b.getCenter(new THREE.Vector3());
    resaltado.position.copy(c);resaltado.scale.set(tam.x+0.4,tam.y+0.4,tam.z+0.4);resaltado.visible=true;
    if(mover)acercar(u);
  }
  const acercar=u=>B.irA(new THREE.Vector3(u.c.x+5,u.alto+7,u.c.z+13),new THREE.Vector3(u.c.x,u.alto*0.45,u.c.z+1.5),900);
  const camEl=el.querySelector('.e3d-camaras');
  function modo(k){
    E.modo=k;camEl.querySelectorAll('[data-cam]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.cam===k));B.ctrl.maxPolarAngle=Math.PI/2-0.02;
    if(k==='general')B.irA(new THREE.Vector3(0,52,58),new THREE.Vector3(0,0,4));
    else if(k==='cenital'){B.ctrl.maxPolarAngle=Math.PI/2;B.irA(new THREE.Vector3(0,100,0.1),new THREE.Vector3(0,0,0));}
    else if(k==='zoom'){const u=E.sel&&E.unidades.get(E.sel);if(u)acercar(u);else B.irA(new THREE.Vector3(0,52,58),new THREE.Vector3(0,0,4));}
  }
  camEl.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.grande!==undefined)return B.alternarGrande();if(b.dataset.cam)modo(b.dataset.cam);});
  lienzo.addEventListener('pointermove',e=>{const g=B.golpe(e,E.objetos);lienzo.style.cursor=g?'pointer':'';if(!g){tip.hidden=true;return;}
    const u=E.unidades.get(g.userData.slot);tip.hidden=false;tip.textContent=`${u.m.slot} · ${u.m.nombre} · ${ESTADO_TEXTO[u.estado]||u.estado||''}`;const r=el.getBoundingClientRect();tip.style.left=`${e.clientX-r.left+12}px`;tip.style.top=`${e.clientY-r.top+12}px`;});
  lienzo.addEventListener('pointerleave',()=>{tip.hidden=true;});
  let abajo=null;lienzo.addEventListener('pointerdown',e=>{abajo=[e.clientX,e.clientY];});
  // La máquina elegida se guarda en el estado de la pantalla; la tabla y el horario de abajo se repintan con ella.
  lienzo.addEventListener('pointerup',e=>{if(!abajo||Math.hypot(e.clientX-abajo[0],e.clientY-abajo[1])>5)return;const g=B.golpe(e,E.objetos);if(g)el.dispatchEvent(new CustomEvent('sie-ui',{bubbles:true,detail:{k:'a2maq',val:g.userData.slot,fijar:true}}));});

  B.dibujar=t=>{
    for(const [,u] of E.unidades){u.lamp.material.emissiveIntensity=u.lamp.userData.parpadea?0.4+0.8*Math.abs(Math.sin(t/260)):0.9;
      if(u.opera&&!u.fuera){u.trabajo.rotation.z=t/900;u.trabajo.position.y=u.alto*0.5+Math.sin(t/700)*u.alto*0.12;}
      if(u.fuera)u.aviso.material.opacity=(/CORRECTIVO|FALLA|DIAGNOSTICO/.test(u.estado)?0.1+0.12*Math.abs(Math.sin(t/300)):0.14);}
  };

  return {el,expandido:()=>B.grande,
    actualizar(v,S){
      const P=v.p3d;if(!P)return;E.P=P;
      const est=P.maquinas.map(m=>m.slot).join();
      if(est!==E.estructura){E.estructura=est;construir(P);E.huella='';}
      const hz=`${v.a2?.calendario?.ahora}|${(v.a2?.calendario?.filas||[]).map(f=>f.barras.length+':'+f.barras.map(b=>b.tipo[0]+b.ini+b.fin).join('')).join('|')}`;
      if(hz!==E.huella){E.huella=hz;horarios(v);}
      estados(P);
      const sel=S?.ui?.a2maq||null;if(sel!==E.sel){seleccionar(sel,{mover:!!sel});if(!sel)modo('general');}
    },
    activar(){B.activo=true;B.ajustar();if(!E.vistoInicial&&E.unidades.size){E.vistoInicial=true;modo('general');}},
    pausar(){B.activo=false;}
  };
}
void MAT;
