// Gemelo 3D del transporte: la red de rutas por cliente, la planta, los clientes y cada camión en su posición real de viaje.
// La posición sale de la misma fórmula que usa el servidor (estadoViaje), así que el camión de la pantalla y el del TMS coinciden.
import * as THREE from '/vendor/three-sie.js';
import {OrbitControls} from '/vendor/three-sie.js';
import {etiqueta,esc,hex} from './escena-util.js';
import {estadoViaje,interpolar,hhmm} from './mapa.js';

const COLOR_TRAFICO={Bajo:0x3aa56a,Medio:0xe0a82e,Alto:0xd6453d};
const M_LAT=110574,M_LNG=111320;

export function crearTransporte3D(){
  const el=document.createElement('div');el.className='e3d e3d-tms';
  el.innerHTML=`<canvas class="e3d-lienzo" aria-label="Red de transporte en 3D"></canvas>
    <div class="e3d-sup"><div class="e3d-viajes"></div><div class="e3d-leyenda"><span><i style="background:#3aa56a"></i>Tráfico bajo</span><span><i style="background:#e0a82e"></i>Medio</span><span><i style="background:#d6453d"></i>Alto</span></div></div>
    <div class="e3d-camaras" role="group" aria-label="Cámara"></div><div class="e3d-tip" hidden></div><aside class="e3d-ficha" hidden></aside><div class="e3d-pie"></div>`;
  const lienzo=el.querySelector('canvas'),tip=el.querySelector('.e3d-tip'),ficha=el.querySelector('.e3d-ficha');
  let renderer;
  try{renderer=new THREE.WebGLRenderer({canvas:lienzo,antialias:true,powerPreference:'high-performance'});}
  catch{el.innerHTML='<p class="e3d-sin">Este navegador no puede mostrar la vista 3D. Los viajes están en las otras pestañas.</p>';return {el,actualizar(){},activar(){},pausar(){}};}
  renderer.setPixelRatio(Math.min(devicePixelRatio||1,2));renderer.outputColorSpace=THREE.SRGBColorSpace;
  const escena=new THREE.Scene();escena.background=new THREE.Color(0xe9eef4);
  const camara=new THREE.PerspectiveCamera(38,1,60,400000);
  const ctrl=new OrbitControls(camara,lienzo);ctrl.enableDamping=true;ctrl.dampingFactor=0.08;ctrl.maxPolarAngle=Math.PI/2-0.06;ctrl.screenSpacePanning=false;
  escena.add(new THREE.HemisphereLight(0xffffff,0xaab6c8,1.35));
  const sol=new THREE.DirectionalLight(0xffffff,1.1);sol.position.set(-6000,9000,7000);escena.add(sol);

  const mundo=new THREE.Group(),redes=new THREE.Group(),nodos=new THREE.Group(),camiones=new THREE.Group();escena.add(mundo,redes,nodos,camiones);
  const E={datos:null,origen:null,proy:null,sel:null,seguir:false,huella:'',offset:0,rutas:new Map(),clientes:new Map(),trucks:new Map(),patio:new Map(),extension:null};
  const aPantalla=(pos)=>2*camara.position.distanceTo(pos)*Math.tan(THREE.MathUtils.degToRad(camara.fov/2))/Math.max(1,lienzo.clientHeight);

  // ---------- Proyección de latitud/longitud a metros alrededor de la planta ----------
  const proyectar=p=>new THREE.Vector3((p[1]-E.origen[1])*M_LNG*Math.cos(E.origen[0]*Math.PI/180),0,-(p[0]-E.origen[0])*M_LAT);

  // Cinta de ancho constante a lo largo de una polilínea (con unión por promedio de normales).
  function cinta(pts,ancho,y){
    const n=pts.length,pos=[],idx=[];
    for(let i=0;i<n;i++){
      const a=pts[Math.max(0,i-1)],b=pts[Math.min(n-1,i+1)];
      const dx=b.x-a.x,dz=b.z-a.z,l=Math.hypot(dx,dz)||1,nx=-dz/l*ancho/2,nz=dx/l*ancho/2;
      pos.push(pts[i].x+nx,y,pts[i].z+nz,pts[i].x-nx,y,pts[i].z-nz);
      if(i<n-1)idx.push(i*2,i*2+1,i*2+2,i*2+1,i*2+3,i*2+2);
    }
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setIndex(idx);g.computeVertexNormals();
    return g;
  }

  // ---------- Mundo estático: terreno, red de rutas, planta y clientes ----------
  function construir(d){
    for(const g of [mundo,redes,nodos]){g.clear();}
    E.rutas.clear();E.clientes.clear();
    E.origen=d.mapa.planta.punto;
    const todos=[E.origen,...d.mapa.clientes.map(c=>c.punto),...Object.values(d.mapa.rutas).flat().flatMap(r=>r.puntos)].map(proyectar);
    const xs=todos.map(p=>p.x),zs=todos.map(p=>p.z),x0=Math.min(...xs),x1=Math.max(...xs),z0=Math.min(...zs),z1=Math.max(...zs);
    E.extension={cx:(x0+x1)/2,cz:(z0+z1)/2,w:x1-x0,d:z1-z0};
    const lado=Math.max(x1-x0,z1-z0)+9000;
    const suelo=new THREE.Mesh(new THREE.PlaneGeometry(lado*1.6,lado*1.6),new THREE.MeshBasicMaterial({color:0xe4e9f1}));
    suelo.rotation.x=-Math.PI/2;suelo.position.set(E.extension.cx,-2,E.extension.cz);mundo.add(suelo);
    const rej=new THREE.GridHelper(lado*1.6,Math.round(lado*1.6/1000),0xd2d9e3,0xdde3ea);rej.position.set(E.extension.cx,-1,E.extension.cz);rej.material.transparent=true;rej.material.opacity=0.7;mundo.add(rej);
    // Rutas de cada cliente: color por tráfico; la principal más ancha, las alternativas más finas.
    let capa=0;
    for(const [cid,lista] of Object.entries(d.mapa.rutas)){
      for(const r of lista){
        const pts=r.puntos.map(proyectar),larg=r.principal?150:90,y=1+(capa++)*0.6;
        const casing=new THREE.Mesh(cinta(pts,larg+60,y),new THREE.MeshBasicMaterial({color:0xffffff,side:THREE.DoubleSide,transparent:true,opacity:0.95}));
        const via=new THREE.Mesh(cinta(pts,larg,y+0.3),new THREE.MeshBasicMaterial({color:COLOR_TRAFICO[r.trafico]||0x8a94a6,side:THREE.DoubleSide,transparent:true,opacity:r.principal?1:0.62}));
        redes.add(casing,via);
        E.rutas.set(`${cid}:${r.id}`,{pts,via,r,cliente:cid});
      }
    }
    // Planta y clientes: tamaño constante en pantalla (se reescalan en cada cuadro).
    const planta=modeloPlanta();planta.position.copy(proyectar(E.origen));planta.userData={tipo:'planta',base:4.6};nodos.add(planta);
    const lp=etiqueta(d.mapa.planta.nombre,{tam:19,color:'#0f2763',sobre:true,escala:0.62});lp.position.copy(planta.position);nodos.add(lp);
    for(const c of d.mapa.clientes){
      const m=modeloCliente();m.position.copy(proyectar(c.punto));m.userData={tipo:'cliente',id:c.id,base:6};nodos.add(m);
      const nombre=c.nombre.replace(/ (S\.A\.C\.|E\.I\.R\.L\.|S\.R\.L\.)$/,'').replace(/^Distribuidora /,'').replace(/^Distribuciones /,'');
      const l=etiqueta(nombre,{tam:18,color:'#1f2a44',sobre:true,escala:0.62});l.position.copy(m.position);nodos.add(l);
      E.clientes.set(c.id,{modelo:m,rotulo:l,nombre:c.nombre});
    }
    vista('todo',true);
  }
  const mat=(c,o={})=>new THREE.MeshLambertMaterial({color:c,...o});
  function modeloPlanta(){
    const g=new THREE.Group(),b=(w,h,d,c,x,y,z)=>{const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat(c));m.position.set(x,y,z);g.add(m);return m;};
    b(10,3.4,6,0x2f4f9f,0,1.7,0);b(10.4,0.5,6.4,0xffffff,0,3.6,0);b(2.6,6,2.6,0x8892a6,-3,3,2.4);b(3,2,6.2,0xc81929,3.6,1,0);
    return g;
  }
  function modeloCliente(){
    const g=new THREE.Group(),b=(w,h,d,c,x,y,z)=>{const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat(c));m.position.set(x,y,z);g.add(m);};
    b(6,2.6,5,0x59647a,0,1.3,0);b(6.4,0.4,5.4,0xdfe5ee,0,2.8,0);b(2,1.6,0.3,0x263044,0,0.8,2.6);
    return g;
  }
  // Camión: cabina y furgón (medidas en «unidades de pantalla»; se escala por distancia).
  function modeloCamion(color){
    const g=new THREE.Group();
    const cuerpo=new THREE.Mesh(new THREE.BoxGeometry(2.4,2.6,6.4),mat(0xf6f8fb));cuerpo.position.set(0,1.9,-1.4);
    const franja=new THREE.Mesh(new THREE.BoxGeometry(2.46,0.7,6.45),mat(color));franja.position.set(0,1.1,-1.4);
    const cabina=new THREE.Mesh(new THREE.BoxGeometry(2.4,2.2,2.2),mat(color));cabina.position.set(0,1.6,2.8);
    const vidrio=new THREE.Mesh(new THREE.BoxGeometry(2.0,0.8,0.1),mat(0x1d2a44));vidrio.position.set(0,2.2,3.95);
    const chasis=new THREE.Mesh(new THREE.BoxGeometry(2.0,0.5,8.6),mat(0x2b2f38));chasis.position.set(0,0.45,0.2);
    g.add(chasis,cuerpo,franja,cabina,vidrio);g.userData.cuerpo=[franja,cabina];
    return g;
  }

  // ---------- Camiones ----------
  const COLOR_VIAJE=0x2f6fcb,COLOR_ALERTA=0xea580c,COLOR_LIBRE=0x7b8699,COLOR_ASIGNADO=0xe0a82e;
  function camion(clave,{color,placa}){
    let t=E.trucks.get(clave);
    if(!t){
      const g=modeloCamion(color);Object.assign(g.userData,{tipo:'camion',clave});
      const l=etiqueta(placa,{tam:16,color:'#ffffff',fondo:'#1f3f8f',sobre:true,escala:0.62});
      g.traverse(o=>{if(o.isMesh)o.userData.clave=clave;});
      camiones.add(g,l);t={g,l,clave};E.trucks.set(clave,t);
    }
    for(const m of t.g.userData.cuerpo)m.material.color.setHex(color);
    return t;
  }
  function retirar(vistos){for(const [k,t] of E.trucks)if(!vistos.has(k)){camiones.remove(t.g,t.l);E.trucks.delete(k);if(E.sel===k)seleccionar(null);}}

  function actualizar(v,S){
    const d=v;if(!d.mapa)return;
    E.simAhora=S?.simAhora||(()=>Date.now());E.datos=d;
    const huella=JSON.stringify([d.mapa.planta.punto,d.mapa.clientes.map(c=>c.id)]);
    if(huella!==E.huella){E.huella=huella;construir(d);}
    // Destacar la ruta en uso de cada viaje.
    for(const [k,r] of E.rutas)r.via.material.opacity=r.r.principal?1:0.62;
    const vistos=new Set();
    for(const x of d.viajes||[]){
      const clave=`${x.caso}:${x.n}`;vistos.add(clave);
      const hayIncidente=x.viaje.incidentes?.length>0;
      camion(clave,{color:hayIncidente?COLOR_ALERTA:COLOR_VIAJE,placa:x.vehiculo.placa}).datos=x;
      const r=E.rutas.get(`${x.clienteId}:${x.rutaId}`);if(r){r.via.material.opacity=1;}
    }
    // Camiones en el patio: libres o con carga esperando salida.
    for(const f of d.flota||[]){
      if(f.estado==='EN_RUTA')continue;
      const clave=`patio:${f.id}`;vistos.add(clave);
      camion(clave,{color:f.estado==='ASIGNADO'?COLOR_ASIGNADO:COLOR_LIBRE,placa:f.placa}).datos={patio:true,f};
    }
    retirar(vistos);
    // Orden estable en el patio.
    let i=0;for(const [k,t] of E.trucks)if(k.startsWith('patio:'))t.patioN=i++;
    chips();pie();if(E.sel)ficharSel(true);
  }

  // ---------- Posiciones por cuadro ----------
  const tmp=new THREE.Vector3(),dirv=new THREE.Vector3();
  function posicionar(t,ahora){
    const x=t.datos;if(!x)return;
    if(x.patio){
      const base=proyectar(E.origen),u=aPantalla(base),k=t.patioN||0;
      t.g.position.set(base.x+u*(44+(k%4)*30),2,base.z+u*(34+Math.floor(k/4)*34));t.g.rotation.y=Math.PI;
      t.est=null;return;
    }
    const e=estadoViaje(x.viaje,ahora),tr=x.viaje.tramos.at(-1);
    t.est=e;
    const p=e.punto?proyectar(e.punto):proyectar(E.origen),q=interpolar(tr.puntos,Math.min(1,e.p+0.01)),p2=q?proyectar(q):p;
    t.g.position.set(p.x,2,p.z);
    dirv.set(p2.x-p.x,0,p2.z-p.z);
    if(dirv.lengthSq()>1e-4)t.g.rotation.y=Math.atan2(dirv.x,dirv.z);
  }
  // Tamaño constante en pantalla: los modelos se miden en píxeles por unidad de modelo.
  function reescalar(){
    for(const o of nodos.children){
      const u=aPantalla(o.position);
      if(o.isSprite){o.scale.set(o.userData.px[0]*o.userData.k*u,o.userData.px[1]*o.userData.k*u,1);o.position.y=u*30;}
      else o.scale.setScalar(u*o.userData.base);
    }
    for(const t of E.trucks.values()){
      const u=aPantalla(t.g.position);t.g.scale.setScalar(u*3.2);
      t.l.scale.set(t.l.userData.px[0]*t.l.userData.k*u,t.l.userData.px[1]*t.l.userData.k*u,1);
      t.l.position.set(t.g.position.x,t.g.position.y+u*30,t.g.position.z);
      t.l.visible=!t.datos?.patio||E.sel===t.clave;
    }
  }

  // ---------- Selección y ficha ----------
  const rayo=new THREE.Raycaster(),puntero=new THREE.Vector2();
  function pick(ev){
    const r=lienzo.getBoundingClientRect();puntero.set((ev.clientX-r.left)/r.width*2-1,-((ev.clientY-r.top)/r.height)*2+1);
    rayo.setFromCamera(puntero,camara);
    const c=rayo.intersectObjects(camiones.children,true).find(h=>h.object.isMesh&&h.object.userData.clave);if(c)return c.object.userData.clave;
    const n=rayo.intersectObjects(nodos.children,true).find(h=>{let o=h.object;while(o&&!o.userData.id&&o.parent!==nodos)o=o.parent;return o&&(o.userData.id||o.userData.tipo==='planta');});
    if(n){let o=n.object;while(o.parent!==nodos)o=o.parent;return o.userData.tipo==='planta'?'planta':`cliente:${o.userData.id}`;}
    return null;
  }
  function seleccionar(k){E.sel=k;if(!k){E.seguir=false;ficha.hidden=true;return;}ficharSel();}
  let tfRef={};
  function ficharSel(sinReiniciar){
    const k=E.sel;if(!k){return;}
    if(k==='planta'){ficha.hidden=false;ficha.innerHTML=`<button class="e3d-x" aria-label="Cerrar">×</button><h3>${esc(E.datos.mapa.planta.nombre)}</h3><p class="e3d-sub">Origen de los despachos</p>`;ficha.querySelector('.e3d-x').onclick=()=>seleccionar(null);return;}
    if(k.startsWith('cliente:')){
      const id=k.slice(8),c=E.datos.mapa.clientes.find(x=>x.id===id),rutas=E.datos.mapa.rutas[id]||[],cl=E.datos.clientes?.find(x=>x.id===id);
      ficha.hidden=false;
      ficha.innerHTML=`<button class="e3d-x" aria-label="Cerrar">×</button><h3>${esc(c.nombre)}</h3>${cl?.ventana?`<p class="e3d-sub">Ventana ${esc(cl.ventana.desde)}–${esc(cl.ventana.hasta)}</p>`:''}
        <ul class="e3d-rutas">${rutas.map(r=>`<li class="${r.principal?'principal':''}"><i style="background:${hex(COLOR_TRAFICO[r.trafico]||0x8a94a6)}"></i><span>${esc(r.nombre)}</span><small>${r.km} km · ${r.viajeMin} min</small></li>`).join('')}</ul>`;
      ficha.querySelector('.e3d-x').onclick=()=>seleccionar(null);return;
    }
    const t=E.trucks.get(k);if(!t){ficha.hidden=true;return;}
    const x=t.datos;ficha.hidden=false;
    if(x.patio){
      ficha.innerHTML=`<button class="e3d-x" aria-label="Cerrar">×</button><h3>${esc(x.f.placa)}</h3><p class="e3d-sub">${esc(x.f.nombre)} · ${esc(x.f.conductor)}</p><dl><div><dt>Estado</dt><dd>${x.f.estado==='ASIGNADO'?'Con carga asignada':'Libre en la planta'}</dd></div>${x.f.entrega?`<div><dt>Cliente</dt><dd>${esc(x.f.entrega.cliente)}</dd></div><div><dt>Sale</dt><dd>${esc(x.f.entrega.salida)}</dd></div>`:''}</dl>`;
      ficha.querySelector('.e3d-x').onclick=()=>seleccionar(null);return;
    }
    if(!sinReiniciar||!ficha.dataset.k||ficha.dataset.k!==k){
      ficha.dataset.k=k;
      ficha.innerHTML=`<button class="e3d-x" aria-label="Cerrar">×</button><h3>${esc(x.vehiculo.placa)}</h3><p class="e3d-sub">${esc(x.vehiculo.nombre)} · ${esc(x.vehiculo.conductor)}</p>
        <div class="avance"><span data-k="barra"></span></div>
        <dl><div><dt>Cliente</dt><dd>${esc(x.cliente)}</dd></div><div><dt>Ruta</dt><dd data-k="ruta"></dd></div><div><dt>Avance</dt><dd data-k="prog"></dd></div><div><dt>Llega</dt><dd><span data-k="eta"></span> <small>ventana ${esc(x.ventana.desde)}–${esc(x.ventana.hasta)}</small></dd></div>
        <div><dt>Velocidad</dt><dd><span data-k="vel"></span> km/h</dd></div><div><dt>Temperatura</dt><dd><span data-k="temp"></span> °C</dd></div><div><dt>Carga</dt><dd>${x.carga.cajas} cajas · guía ${esc(x.guia)}</dd></div></dl>
        <div class="e3d-acc"><button class="boton suave" data-seguir>${E.seguir?'Dejar de seguir':'Seguir'}</button></div>
        ${x.viaje.incidentes?.length?`<ul class="e3d-inc">${x.viaje.incidentes.map(i=>`<li>${esc(i.hora)} · ${i.tipo==='BLOQUEO'?'vía bloqueada':'tráfico'} en ${esc(i.desde)}, ahora por ${esc(i.hacia)}</li>`).join('')}</ul>`:''}`;
      ficha.querySelector('.e3d-x').onclick=()=>seleccionar(null);
      ficha.querySelector('[data-seguir]').onclick=e=>{E.seguir=!E.seguir;e.target.textContent=E.seguir?'Dejar de seguir':'Seguir';};
      tfRef={};for(const n of ficha.querySelectorAll('[data-k]'))tfRef[n.dataset.k]=n;
    }
    refrescarFicha();
  }
  function refrescarFicha(){
    const t=E.trucks.get(E.sel);if(!t||!t.est||!tfRef.prog)return;
    const e=t.est,x=t.datos;
    tfRef.barra.style.width=`${e.progreso.toFixed(1)}%`;tfRef.prog.textContent=`${Math.floor(e.progreso)} %`;tfRef.eta.textContent=e.eta;tfRef.ruta.textContent=x.viaje.tramos.at(-1).nombre;
    tfRef.vel.textContent=e.llegado?0:Math.round(32+10*Math.sin(e.progreso/9));tfRef.temp.textContent=(Math.round((4.0+0.4*Math.sin(e.progreso/12))*10)/10).toFixed(1);
  }
  lienzo.addEventListener('pointerdown',e=>{lienzo._d=[e.clientX,e.clientY];});
  lienzo.addEventListener('pointerup',e=>{if(!lienzo._d||Math.hypot(e.clientX-lienzo._d[0],e.clientY-lienzo._d[1])>5)return;seleccionar(pick(e));});
  lienzo.addEventListener('pointermove',e=>{
    if(e.buttons)return;const k=pick(e);lienzo.style.cursor=k?'pointer':'grab';
    if(!k){tip.hidden=true;return;}
    const r=el.getBoundingClientRect();tip.hidden=false;tip.style.left=`${e.clientX-r.left+14}px`;tip.style.top=`${e.clientY-r.top+14}px`;
    const t=E.trucks.get(k);tip.textContent=t?(t.datos.patio?`${t.datos.f.placa} · ${t.datos.f.estado==='ASIGNADO'?'cargado':'libre'}`:`${t.datos.vehiculo.placa} → ${t.datos.cliente}`):k==='planta'?E.datos.mapa.planta.nombre:E.clientes.get(k.slice(8))?.nombre||'';
  });
  lienzo.addEventListener('pointerleave',()=>{tip.hidden=true;});

  // ---------- Controles ----------
  function chips(){
    const v=E.datos.viajes||[];
    el.querySelector('.e3d-viajes').innerHTML=v.length?v.map(x=>{const k=`${x.caso}:${x.n}`;return `<button data-v="${esc(k)}" aria-pressed="${E.sel===k}"><i></i>${esc(x.vehiculo.placa)} <small>${esc(x.cliente.replace(/ (S\.A\.C\.|E\.I\.R\.L\.|S\.R\.L\.)$/,''))}</small></button>`;}).join(''):'<span class="e3d-vacio">Sin camiones en ruta</span>';
    const cam=el.querySelector('.e3d-camaras');
    if(!cam.children.length)cam.innerHTML=['todo:Toda la red','planta:Planta'].map(x=>{const [k,t]=x.split(':');return `<button data-c="${k}">${t}</button>`;}).join('');
  }
  function pie(){
    const d=E.datos,libres=(d.flota||[]).filter(f=>f.estado==='LIBRE').length,ruta=(d.viajes||[]).length;
    el.querySelector('.e3d-pie').innerHTML=`<span><b>${ruta}</b> en ruta</span><span><b>${libres}</b> libres</span><span>Cuadrícula de 1 km</span>`;
  }
  el.addEventListener('click',e=>{
    const v=e.target.closest('[data-v]');if(v){const k=v.dataset.v;seleccionar(E.sel===k?null:k);if(E.sel){E.seguir=true;ficharSel();}chips();return;}
    const c=e.target.closest('[data-c]');if(c){E.seguir=false;vista(c.dataset.c);}
  });

  // ---------- Cámara ----------
  let destino=null;
  function vista(k,ya=false){
    const x=E.extension;if(!x)return;let t,p;
    if(k==='planta'){t=proyectar(E.origen);p=t.clone().add(new THREE.Vector3(900,1500,2100));}
    else{t=new THREE.Vector3(x.cx,0,x.cz);const L=Math.max(x.w,x.d);p=t.clone().add(new THREE.Vector3(L*0.06,L*0.52,L*0.5+1500));}
    destino={t,p};if(ya){ctrl.target.copy(t);camara.position.copy(p);destino=null;}
    ctrl.minDistance=300;ctrl.maxDistance=Math.max(60000,Math.max(x.w,x.d)*3);
  }

  let activo=false;
  function ajustar(){const r=el.getBoundingClientRect();if(!r.width)return;renderer.setSize(r.width,r.height,false);camara.aspect=r.width/r.height;camara.updateProjectionMatrix();}
  new ResizeObserver(ajustar).observe(el);
  let ult=0;
  function cuadro(ts){
    if(!activo)return;requestAnimationFrame(cuadro);
    if(!el.isConnected||document.hidden||!E.datos)return;
    const dt=Math.min(0.1,(ts-ult)/1000||0.016);ult=ts;
    const ahora=E.simAhora?E.simAhora():Date.now();
    for(const t of E.trucks.values())posicionar(t,ahora);
    if(E.seguir&&E.sel){const t=E.trucks.get(E.sel);if(t){const dlt=tmp.copy(t.g.position).sub(ctrl.target);ctrl.target.add(dlt.multiplyScalar(Math.min(1,dt*3)));camara.position.add(dlt);}}
    if(destino){ctrl.target.lerp(destino.t,Math.min(1,dt*3));camara.position.lerp(destino.p,Math.min(1,dt*3));if(camara.position.distanceTo(destino.p)<30)destino=null;}
    ctrl.update();reescalar();
    if(E.sel)refrescarFicha();
    renderer.render(escena,camara);
  }
  return {el,actualizar,activar(){if(activo)return;activo=true;ajustar();requestAnimationFrame(cuadro);},pausar(){activo=false;},
    inspeccion:()=>({camiones:[...E.trucks.keys()],seleccion:E.sel,rutas:E.rutas.size})};
}
