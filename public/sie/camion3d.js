// Gemelo 3D de un camión: por fuera (carrocería, cabina, grupo de frío) y por dentro (compartimentos, pallets y temperatura).
// Los pallets salen de las líneas de cada entrega: se cargan primero los del último destino (quedan al fondo) y, al descargar,
// salen los de la entrega que se está atendiendo. Lo planificado se ve como contorno y lo realmente cargado como volumen.
import * as THREE from '/vendor/three-sie.js';
import {OrbitControls} from '/vendor/three-sie.js';
import {etiqueta,esc} from './escena-util.js';

const COLOR_PRODUCTO={'PRD-001':0x2f6fed,'PRD-002':0xe3a82b,'PRD-003':0x2fa57a};
const COLOR_PARADA=[0x2f6fed,0xe3a82b,0x2fa57a,0xc4574f];
const AZUL=0x1f6feb;

function material(color,{op=1,rug=0.7,met=0.05}={}){
  return new THREE.MeshStandardMaterial({color,roughness:rug,metalness:met,transparent:op<1,opacity:op});
}
function caja(w,h,d,mat,x,y,z){const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);m.position.set(x,y,z);return m;}
function contorno(w,h,d,color,x,y,z){
  const l=new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(w,h,d)),new THREE.LineBasicMaterial({color,transparent:true,opacity:.55}));
  l.position.set(x,y,z);return l;
}

// Pallets de cada línea de cada parada, en el orden en que se cargan (la última parada primero).
export function palletsDe(paradas,palletCajas={}){
  const lista=[];
  paradas.forEach((p,i)=>{
    if(p.retirada)return;
    for(const l of p.lineas||[]){
      const por=palletCajas[l.producto]||60,n=Math.max(1,Math.ceil(l.cajas/por));
      for(let k=0;k<n;k++)lista.push({parada:i,producto:l.producto,cajas:k<n-1?por:l.cajas-por*(n-1),cliente:p.cliente});
    }
  });
  return lista.sort((a,b)=>b.parada-a.parada);
}
// Reparte los pallets en las plazas de cada compartimento: primero las del fondo (junto a la cabina).
function plazas(vehiculo){
  const dim=vehiculo.dimInt||{l:4,a:1.9,h:1.8},comps=vehiculo.comp?.length?vehiculo.comp:[{id:'SECO',tipo:'SECO',pallets:6,dim:{l:dim.l,a:dim.a,h:dim.h},desde:0}];
  const out={};
  for(const c of comps){
    const cols=Math.max(1,Math.floor(c.dim.a/0.95)),filas=Math.max(1,Math.ceil(c.pallets/cols)),paso=c.dim.l/filas,largo=Math.min(1.05,paso-0.05),ancho=c.dim.a/cols-0.1;
    const lista=[];
    for(let f=0;f<filas;f++)for(let k=0;k<cols;k++){
      const x=c.desde+c.dim.l-(f+0.5)*paso;   // desde las puertas: el primer lugar es el del fondo
      lista.push({x:x-dim.l/2,z:(k-(cols-1)/2)*(c.dim.a/cols),largo,ancho,alto:Math.min(1.25,c.dim.h-0.2)});
    }
    out[c.id]={comp:c,plazas:lista};
  }
  return out;
}

export function crearCamion3D({alto=300}={}){
  const el=document.createElement('div');el.className='cam3d';
  el.innerHTML=`<canvas class="cam3d-lienzo" aria-label="Camión en 3D"></canvas>
    <div class="cam3d-barra"><div class="cam3d-modo" role="group" aria-label="Vista"><button data-m="ext" aria-pressed="true">Por fuera</button><button data-m="int" aria-pressed="false">Por dentro</button></div>
      <div class="cam3d-cams" role="group" aria-label="Cámara"><button data-c="libre" aria-pressed="true">Libre</button><button data-c="sup" aria-pressed="false">Superior</button><button data-c="lat" aria-pressed="false">Lateral</button><button data-c="int" aria-pressed="false">Interior</button><button data-c="ope" aria-pressed="false">Operador</button></div>
      <button class="cam3d-pant" data-pant title="Pantalla completa" aria-label="Pantalla completa">⛶</button></div>
    <div class="cam3d-tip" hidden></div><p class="cam3d-sin" hidden>Este navegador no puede mostrar la vista 3D.</p>`;
  const lienzo=el.querySelector('canvas'),tip=el.querySelector('.cam3d-tip');
  let renderer;
  try{renderer=new THREE.WebGLRenderer({canvas:lienzo,antialias:true,alpha:true,powerPreference:'default'});}
  catch{el.querySelector('.cam3d-sin').hidden=false;lienzo.hidden=true;return {el,mostrar(){},activar(){},pausar(){},expandido:()=>false};}
  renderer.setPixelRatio(Math.min(devicePixelRatio||1,2));renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.setClearColor(0x000000,0);
  const escena=new THREE.Scene(),camara=new THREE.PerspectiveCamera(36,1,0.1,200);
  const ctrl=new OrbitControls(camara,lienzo);ctrl.enableDamping=true;ctrl.dampingFactor=0.09;ctrl.maxPolarAngle=Math.PI/2-0.03;ctrl.minDistance=2;ctrl.maxDistance=30;
  escena.add(new THREE.HemisphereLight(0xffffff,0xb7c4d8,1.5));
  const sol=new THREE.DirectionalLight(0xffffff,1.2);sol.position.set(-6,10,8);escena.add(sol);
  const piso=new THREE.Mesh(new THREE.PlaneGeometry(40,40),new THREE.MeshBasicMaterial({color:0xdfe7f2,transparent:true,opacity:.65}));piso.rotation.x=-Math.PI/2;piso.position.y=-0.01;escena.add(piso);
  const camion=new THREE.Group();escena.add(camion);
  const E={datos:null,huella:'',modo:'ext',cam:'libre',activo:false,pallets:[],dim:{l:6,a:2.3,h:3}};

  // ---------- Construcción ----------
  function construir(d){
    camion.clear();E.pallets=[];
    const v=d.vehiculo,ext0=v.dimExt||{l:6,a:2.2,h:3},int=v.dimInt||{l:4.4,a:1.9,h:1.7};
    const frio=v.frio,suelo=0.95,altoCaja=int.h+0.18,cajaL=int.l+0.2,cabL=Math.max(1.15,Math.min(2.1,ext0.l-cajaL-0.05)),L=cajaL+cabL+0.05;
    const ext={l:L,a:Math.max(ext0.a,int.a+0.15),h:suelo+altoCaja+0.4};
    E.dim=ext;
    const exterior=new THREE.Group(),carroceria=new THREE.Group();exterior.add(carroceria);camion.add(exterior);
    const cuerpo=material(frio?0xf2f8ff:0xf6f7f9,{rug:.55}),franja=material(v.temporal?0xe0802b:AZUL),oscuro=material(0x232b3a,{rug:.9}),vidrio=material(0x1d3150,{rug:.2,met:.3});
    const xCaja=-L/2+cajaL/2,xCab=L/2-cabL/2;
    // chasis y ruedas
    exterior.add(caja(L-0.2,0.22,ext.a*0.78,oscuro,0,0.62,0));
    const ejes=[L/2-cabL*0.5,-L/2+cajaL*0.2];if(L>7)ejes.push(-L/2+cajaL*0.2+1.3);
    for(const x of ejes)for(const z of [-1,1]){const r=L>7?0.52:0.43,w=new THREE.Mesh(new THREE.CylinderGeometry(r,r,0.3,22),oscuro);w.rotation.x=Math.PI/2;w.position.set(x,r,z*(ext.a/2-0.1));exterior.add(w);}
    // cabina
    exterior.add(caja(cabL,1.55,ext.a-0.06,material(AZUL,{rug:.5}),xCab,suelo+0.28,0));
    exterior.add(caja(cabL*0.6,0.9,ext.a-0.04,material(AZUL,{rug:.5}),xCab-cabL*0.15,suelo+1.25,0));
    exterior.add(caja(0.04,0.55,ext.a-0.3,vidrio,L/2-0.02,suelo+1.4,0));
    exterior.add(caja(0.06,0.18,ext.a-0.35,material(0xe9edf4),L/2+0.0,suelo-0.22,0));
    for(const z of [-1,1])exterior.add(caja(0.06,0.15,0.3,material(0xfff3c4),L/2+0.01,suelo+0.05,z*(ext.a/2-0.3)));
    // carrocería (la caja)
    const cajaMesh=caja(cajaL,altoCaja,ext.a,cuerpo,xCaja,suelo+altoCaja/2,0);carroceria.add(cajaMesh);
    carroceria.add(caja(cajaL+0.02,0.14,ext.a+0.02,franja,xCaja,suelo+0.38,0));
    for(const z of [-1,1])carroceria.add(caja(cajaL*0.55,0.5,0.01,material(0xffffff),xCaja,suelo+altoCaja*0.62,z*(ext.a/2+0.006)));
    carroceria.add(caja(0.05,altoCaja-0.1,ext.a-0.08,material(0xe3e8f0),-L/2,suelo+altoCaja/2,0));
    if(frio){carroceria.add(caja(0.45,0.7,Math.min(1.4,ext.a-0.5),material(0xcfd9e8,{rug:.4}),xCaja+cajaL/2-0.25,suelo+altoCaja+0.35,0));carroceria.add(caja(0.02,0.14,0.8,material(0x38b6ff),xCaja+cajaL/2-0.01,suelo+altoCaja+0.5,0));}
    const placa=etiqueta(v.placa||'—',{color:'#10213f',tam:30,escala:0.012,fondo:'#ffffffee',sobre:true});placa.position.set(-L/2-0.2,suelo+0.45,0);exterior.add(placa);
    if(v.temporal){const t=etiqueta('Temporal',{color:'#ffffff',tam:28,escala:0.011,fondo:'#e0802b',sobre:true});t.position.set(xCaja,suelo+altoCaja+0.5,0);exterior.add(t);}
    // interior: pared transparente, piso y compartimentos
    const interior=new THREE.Group();camion.add(interior);
    const cx=-L/2+0.1+int.l/2,yb=suelo+0.09;
    interior.position.set(cx,yb,0);
    interior.add(caja(int.l,0.04,int.a,material(0xd9dfe8,{rug:.9}),0,0,0));
    const paredes=material(0x9fb4d4,{op:.2});
    interior.add(caja(int.l,int.h,0.03,paredes,0,int.h/2,int.a/2),caja(int.l,int.h,0.03,paredes,0,int.h/2,-int.a/2),caja(0.03,int.h,int.a,paredes,int.l/2,int.h/2,0));
    const slots=plazas(v);
    for(const [id,c] of Object.entries(slots)){
      const frioC=c.comp.tipo==='REFRIGERADO';
      const cx2=-int.l/2+c.comp.desde+c.comp.dim.l/2;
      interior.add(caja(c.comp.dim.l,0.03,c.comp.dim.a,material(frioC?0xcfe6ff:0xe6ebf3,{op:.9}),cx2,0.025,0));
      if(frioC)interior.add(caja(c.comp.dim.l,c.comp.dim.h,c.comp.dim.a,material(0x38b6ff,{op:.07}),cx2,c.comp.dim.h/2,0));
      if(v.comp?.length>1&&c.comp.desde>0)interior.add(caja(0.05,int.h,int.a,material(0x607393,{op:.55}),-int.l/2+c.comp.desde,int.h/2,0));
    }
    E.exterior=exterior;E.interior=interior;E.carroceria=carroceria;E.slots=slots;E.int=int;E.cajaMesh=cajaMesh;E.cargaGrupo=new THREE.Group();interior.add(E.cargaGrupo);
    E.cargaVeh=v;E.huellaCarga='';
    aplicarModo();
  }

  // ---------- Carga ----------
  function pintarCarga(d){
    E.cargaGrupo.clear();E.pallets=[];
    const pc=d.palletCajas||{},ps=palletsDe(d.paradas||[],pc),v=d.vehiculo,fi=d.faseInfo||{tipo:'',p:0};
    const comps=Object.values(E.slots);
    const usado=Object.fromEntries(comps.map(c=>[c.comp.id,0]));
    const planCarga=[];
    for(const p of ps){
      const frioP=p.producto==='PRD-003';
      const c=comps.find(x=>frioP?x.comp.tipo==='REFRIGERADO':x.comp.tipo==='SECO')||comps[0];
      const k=usado[c.comp.id]++;
      planCarga.push({...p,plaza:c.plazas[k%c.plazas.length],nivel:Math.floor(k/c.plazas.length)});
    }
    const n=planCarga.length;
    // cuántos pallets hay realmente a bordo según la fase del viaje
    let aBordo=n;
    if(!fi.iniciada||fi.tipo==='INSPECCION'||d.estado==='PROGRAMADO'||d.estado==='EN_PREPARACION')aBordo=0;
    else if(fi.tipo==='CARGA')aBordo=Math.floor(n*fi.p);
    planCarga.forEach((q,idx)=>{
      const parada=(d.paradas||[])[q.parada],et=parada?.etapa??0,pl=q.plaza;
      let estado='abordo';
      if(idx>=aBordo)estado='plan';
      else if(et>=5||parada?.estado==='ACREDITADA')estado='entregado';
      else if(et===4&&fi.tipo==='DESCARGA'&&fi.parada===q.parada){
        const delPunto=planCarga.filter(z=>z.parada===q.parada),orden=delPunto.indexOf(q);
        if(orden<Math.floor(delPunto.length*fi.p+1e-6))estado='entregado';
      }
      if(estado==='entregado')return;
      const y=0.08+q.nivel*(pl.alto+0.12);
      const cont=contorno(pl.largo,pl.alto,pl.ancho,0x6f8fc7,pl.x,y+pl.alto/2,pl.z);
      if(estado==='plan'){cont.userData={pallet:q};E.cargaGrupo.add(cont);return;}
      const base=caja(pl.largo,0.1,pl.ancho,material(0xa8845a,{rug:.9}),pl.x,y+0.05,pl.z);
      const pila=caja(pl.largo-0.04,pl.alto-0.12,pl.ancho-0.04,material(COLOR_PRODUCTO[q.producto]||0x6b7a99,{rug:.75}),pl.x,y+0.1+(pl.alto-0.12)/2,pl.z);
      pila.userData={pallet:q};base.userData={pallet:q};
      const marca=caja(0.02,0.16,0.4,material(COLOR_PARADA[q.parada%COLOR_PARADA.length]),pl.x+pl.largo/2-0.01,y+pl.alto*0.55,pl.z);
      E.cargaGrupo.add(base,pila,marca,contorno(pl.largo,pl.alto,pl.ancho,0xffffff,pl.x,y+pl.alto/2,pl.z));
      E.pallets.push(pila);
    });
    E.nCarga={n,aBordo};
  }

  // ---------- Modo y cámara ----------
  function aplicarModo(){
    if(!E.exterior)return;
    const ext=E.modo==='ext';
    E.carroceria.visible=ext;
    E.exterior.children.forEach(c=>{if(c!==E.carroceria)c.visible=true;});
    if(E.cajaMesh)E.cajaMesh.material.transparent=false;
    for(const b of el.querySelectorAll('[data-m]'))b.setAttribute('aria-pressed',String(b.dataset.m===E.modo));
    for(const b of el.querySelectorAll('[data-c]'))b.setAttribute('aria-pressed',String(b.dataset.c===E.cam));
    // por dentro: la cabina y el chasis se ven pero la caja es de vidrio para ver lo que lleva
    E.interior.visible=true;
    if(!ext)E.carroceria.visible=false;
  }
  function ponerCamara(c){
    E.cam=c;const {l,a,h}=E.dim,x0=-l/2+0.1+(E.int?.l||l*0.7)/2,y=1.9;
    const aspecto=Math.max(0.6,camara.aspect||1.4),tan=Math.tan(camara.fov*Math.PI/360);
    const dist=Math.max(8,(l*0.62)/(tan*Math.min(1.5,aspecto))*1.12+a);   // para que el camión entre completo en pantalla
    const p=(px,py,pz,tx,ty,tz)=>{camara.position.set(px,py,pz);ctrl.target.set(tx,ty,tz);ctrl.update();};
    if(c==='sup')p(x0,dist*1.05,0.01,x0,0,0);
    else if(c==='lat')p(x0,y+dist*0.12,dist*1.02,x0,y,0);
    else if(c==='int'){E.modo='int';p(-l/2+0.45,y+0.55,0,l/4,y-0.25,0);}
    else if(c==='ope'){E.modo='int';p(-l/2-2.8,y+0.5,0.8,0,y-0.15,0);}
    else p(-dist*0.62,1.5+dist*0.38,dist*0.68,0,1.4,0);
    aplicarModo();
  }
  el.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.dataset.m){E.modo=b.dataset.m;if(E.cam==='int'||E.cam==='ope')E.cam='libre';aplicarModo();if(E.modo==='int'&&E.cam==='libre')ponerCamara('libre');return;}
    if(b.dataset.c){ponerCamara(b.dataset.c);return;}
    if(b.dataset.pant!==undefined){if(document.fullscreenElement===el)document.exitFullscreen();else el.requestFullscreen?.();}
  });
  document.addEventListener('fullscreenchange',()=>{el.classList.toggle('cam3d-completa',document.fullscreenElement===el);ajustar();});

  // ---------- Información al pasar por un pallet ----------
  const rayo=new THREE.Raycaster(),m=new THREE.Vector2();
  lienzo.addEventListener('pointermove',e=>{
    const r=lienzo.getBoundingClientRect();m.set(((e.clientX-r.left)/r.width)*2-1,-((e.clientY-r.top)/r.height)*2+1);
    rayo.setFromCamera(m,camara);const h=rayo.intersectObjects(E.pallets,false)[0];
    if(!h){tip.hidden=true;return;}
    const q=h.object.userData.pallet;
    tip.hidden=false;tip.style.left=`${e.clientX-r.left+12}px`;tip.style.top=`${e.clientY-r.top+12}px`;
    tip.innerHTML=`<strong>${esc(E.nombres?.[q.producto]||q.producto)}</strong><br>${q.cajas} cajas<br><small>Entrega ${q.parada+1}: ${esc(q.cliente)}</small>`;
  });
  lienzo.addEventListener('pointerleave',()=>{tip.hidden=true;});

  function ajustar(){
    const w=el.clientWidth||600,h=el.clientHeight||alto;
    renderer.setSize(w,h,false);camara.aspect=w/h;camara.updateProjectionMatrix();
    if(!E.encuadrado&&el.clientWidth>60&&E.exterior){E.encuadrado=true;ponerCamara(E.cam);}
  }
  new ResizeObserver(ajustar).observe(el);
  function cuadro(){
    if(!E.activo||!el.isConnected||document.hidden){requestAnimationFrame(cuadro);return;}
    ctrl.update();renderer.render(escena,camara);requestAnimationFrame(cuadro);
  }
  requestAnimationFrame(cuadro);

  return {el,
    mostrar(d){
      if(!d)return;
      const clave=JSON.stringify([d.vehiculo.id,d.vehiculo.dimInt,d.vehiculo.comp.map(c=>c.id)]);
      const primera=!E.exterior;
      if(clave!==E.huella){E.huella=clave;construir(d);E.encuadrado=false;ponerCamara(E.cam==='int'||E.cam==='ope'?E.cam:'libre');}
      E.nombres=d.nombres;
      const hc=JSON.stringify([d.estado,d.faseInfo&&[d.faseInfo.tipo,d.faseInfo.parada,Math.round((d.faseInfo.p||0)*20)],(d.paradas||[]).map(p=>p.etapa+p.estado),(d.paradas||[]).map(p=>p.lineas)]);
      if(hc!==E.huellaCarga||primera){E.huellaCarga=hc;pintarCarga(d);}
      ajustar();
    },
    activar(){E.activo=true;ajustar();},pausar(){E.activo=false;},expandido:()=>document.fullscreenElement===el};
}
