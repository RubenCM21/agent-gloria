// Esquema 3D del proceso de un producto: por qué máquinas pasa, qué insumo entra en cada etapa y cuánto producto sale al final.
// Solo dibuja lo que informa `v.p3d` (estado real de máquinas, insumos y ejecución). No crea órdenes, no mueve el reloj y no decide.
import * as THREE from '/vendor/three-sie.js';
import {etiqueta,esc,hex} from './escena-util.js';
import {crearBase} from './escena-base.js';
import {modelo,MAT,cil,caja,en,sombra,COLOR_PRODUCTO,COLOR_LINEA,COLOR_INSUMO,ESTADO_COLOR,ESTADO_TEXTO} from './planta3d.js';

const num=n=>Number(n).toLocaleString('es-PE');
const COLOR_SERVICIO={M16:0x2f9fd8,M17:0xe0872b,M18:0x16b6c9};
const NOMBRE_SERVICIO={M16:'Limpieza CIP',M17:'Vapor',M18:'Frío'};
const min=m=>m>=60?`${Math.floor(m/60)} h ${Math.round(m%60)} min`:`${Math.round(m)} min`;

export function crearProceso3D(){
  const el=document.createElement('div');el.className='e3d e3d-proceso';
  el.innerHTML=`<canvas class="e3d-lienzo" aria-label="Proceso de producción del producto en 3D"></canvas>
    <div class="e3d-camaras" role="group" aria-label="Cámara"><button type="button" data-cam="general" aria-pressed="true">Todo el proceso</button><button type="button" data-cam="cenital" aria-pressed="false">Desde arriba</button><button type="button" data-cam="seguir" aria-pressed="false">Seguir producto</button><button type="button" data-grande aria-label="Pantalla completa">⛶</button></div>
    <div class="e3d-hora" aria-live="off"></div><div class="e3d-tip" hidden></div><aside class="e3d-ficha" hidden></aside><div class="e3d-pie"></div>`;
  const lienzo=el.querySelector('canvas'),tip=el.querySelector('.e3d-tip'),ficha=el.querySelector('.e3d-ficha'),horaEl=el.querySelector('.e3d-hora'),pie=el.querySelector('.e3d-pie');
  const B=crearBase(el,lienzo,{sombraAncho:60});
  if(!B){el.innerHTML='<p class="e3d-sin">Este navegador no puede mostrar la vista 3D. El proceso del producto está en la tabla de arriba.</p>';return {el,actualizar(){},activar(){},pausar(){},expandido:()=>false};}
  const {escena}=B;
  const mundo=new THREE.Group();escena.add(mundo);
  const E={P:null,prod:null,huella:'',etapas:[],pulsos:[],anillos:[],lamparas:new Map(),centro:new THREE.Vector3(),largo:30,modo:'general',sel:null,objetos:[]};
  const resaltado=new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1,1,1)),new THREE.LineBasicMaterial({color:0x0b5fff}));resaltado.visible=false;escena.add(resaltado);

  function limpiar(){mundo.traverse(o=>{o.geometry?.dispose?.();});mundo.clear();E.pulsos=[];E.anillos=[];E.lamparas.clear();E.etapas=[];E.objetos=[];}

  function construir(P,prod){
    limpiar();
    const linea=P.lineas.find(l=>l.producto===prod),producto=P.productos.find(p=>p.id===prod);if(!linea||!producto)return;
    const col=COLOR_PRODUCTO[prod]||0x2f6fcb,maqs=linea.etapas.map(id=>P.maquinas.find(m=>m.slot===id)).filter(Boolean);
    // Posiciones en fila: cada máquina a continuación de la anterior, con un tramo de tubería entre ambas.
    let x=0;const xs=[];maqs.forEach((m,i)=>{if(i>0)x+=maqs[i-1].dim[0]/2+m.dim[0]/2+4.2;xs.push(x);});
    const xFin=xs.at(-1)+maqs.at(-1).dim[0]/2,xIni=xs[0]-maqs[0].dim[0]/2,prof=Math.max(...maqs.map(m=>m.dim[2]));
    const cx=(xIni+xFin)/2;E.centro.set(cx,0,0);E.largo=xFin-xIni+30;
    // Piso del proceso
    const ancho=xFin-xIni+46,suelo=new THREE.Mesh(new THREE.PlaneGeometry(ancho,prof+34),new THREE.MeshStandardMaterial({color:0xe6e9ef,roughness:0.8}));suelo.rotation.x=-Math.PI/2;suelo.position.set(cx-1,0,2);suelo.receiveShadow=true;mundo.add(suelo);
    const rej=new THREE.GridHelper(Math.max(ancho,prof+34),Math.round(Math.max(ancho,prof+34)/2),0xc8cfdb,0xd5dbe5);rej.position.set(cx-1,0.01,2);rej.material.transparent=true;rej.material.opacity=0.5;mundo.add(rej);
    const franja=new THREE.Mesh(new THREE.PlaneGeometry(xFin-xIni+6,prof+3),new THREE.MeshBasicMaterial({color:col,transparent:true,opacity:0.1,depthWrite:false}));franja.rotation.x=-Math.PI/2;franja.position.set(cx,0.02,0);mundo.add(franja);

    // Máquinas del producto, en orden
    const lecheEtapa=producto.receta.find(r=>r.material==='MAT-LECHE');
    maqs.forEach((m,i)=>{
      const g=new THREE.Group();g.position.set(xs[i],0,0);g.add(modelo(m.forma,m.dim,col));
      const lamp=new THREE.Mesh(new THREE.SphereGeometry(0.24,16,12),new THREE.MeshStandardMaterial({color:0x94a3b8,emissive:0x94a3b8,emissiveIntensity:0.9}));lamp.position.set(0,m.dim[1]+0.55,0);g.add(lamp);E.lamparas.set(m.slot,lamp);
      const t=etiqueta(`${i+1} · ${m.slot} ${m.nombre}`,{color:'#1f2a44',tam:30,escala:0.024,fondo:'rgba(255,255,255,.92)'});t.position.set(0,m.dim[1]+1.7,0);g.add(t);
      const aro=new THREE.Mesh(new THREE.RingGeometry(Math.max(m.dim[0],m.dim[2])*0.62,Math.max(m.dim[0],m.dim[2])*0.72,48),new THREE.MeshBasicMaterial({color:0x22c55e,transparent:true,opacity:0.0,side:THREE.DoubleSide,depthWrite:false}));aro.rotation.x=-Math.PI/2;aro.position.y=0.04;g.add(aro);E.anillos.push({slot:m.slot,aro});
      g.userData={tipo:'etapa',slot:m.slot,n:i+1};g.traverse(o=>{if(o.isMesh)o.userData.dueno=g;});sombra(g);mundo.add(g);E.etapas.push({slot:m.slot,g,m,x:xs[i],n:i+1});E.objetos.push(g);
    });
    void lecheEtapa;

    // Tuberías con flechas y pulsos: lo que avanza de una etapa a la siguiente
    const tubo=new THREE.MeshStandardMaterial({color:0xbfc7d2,metalness:0.8,roughness:0.35}),mat=new THREE.MeshStandardMaterial({color:col,emissive:col,emissiveIntensity:0.5});
    const tramo=(a,b,y=0.62,r=0.1)=>{const A=new THREE.Vector3(a,y,0),Bv=new THREE.Vector3(b,y,0),L=A.distanceTo(Bv);if(L<0.1)return null;
      const c=cil(r,L,tubo,10);c.position.copy(A).add(Bv).multiplyScalar(0.5);c.rotation.z=Math.PI/2;c.castShadow=true;mundo.add(c);
      const f=new THREE.Mesh(new THREE.ConeGeometry(r*2.6,0.9,16),mat);f.position.copy(A).add(Bv).multiplyScalar(0.5);f.rotation.z=-Math.PI/2;mundo.add(f);return [A,Bv];};
    for(let i=0;i<maqs.length-1;i++){const tr=tramo(xs[i]+maqs[i].dim[0]/2,xs[i+1]-maqs[i+1].dim[0]/2);
      if(tr)for(let k=0;k<3;k++){const s=new THREE.Mesh(new THREE.SphereGeometry(0.2,10,8),new THREE.MeshStandardMaterial({color:col,emissive:col,emissiveIntensity:0.7}));mundo.add(s);E.pulsos.push({s,tr,off:k/3,slot:maqs[i+1].slot,prev:maqs[i].slot});}}

    // Leche cruda: tanques que alimentan la primera etapa
    const tq=P.tanques,litros=tq.reduce((t,x)=>t+x.litros,0),capac=tq.reduce((t,x)=>t+x.capacidadL,0),pct=capac?litros/capac:0,gt=new THREE.Group();
    gt.position.set(xIni-9.5,0,0);
    const casco=cil(1.7,5,new THREE.MeshStandardMaterial({color:0xd5dbe3,metalness:0.9,roughness:0.25,transparent:true,opacity:0.55}),40);casco.position.y=2.9;gt.add(casco);
    const n=Math.max(0.03,Math.min(1,pct)),niv=cil(1.62,4.7*n,new THREE.MeshStandardMaterial({color:0xfaf6ec,roughness:0.4}),36);niv.position.y=0.55+2.35*n;gt.add(niv);
    const cup=new THREE.Mesh(new THREE.SphereGeometry(1.7,32,10,0,Math.PI*2,0,Math.PI/2),MAT.inox());cup.position.y=5.4;gt.add(cup);
    const lc=producto.receta.find(r=>r.material==='MAT-LECHE');
    const et=etiqueta(`Leche cruda · ${num(litros)} L${lc?` · ${lc.porCaja} L por caja`:''}`,{color:'#1f2a44',tam:28,escala:0.023,fondo:'rgba(255,255,255,.92)'});et.position.set(0,8.2,0);gt.add(et);sombra(gt);mundo.add(gt);
    const tr0=tramo(xIni-9.5+1.8,xIni,0.5,0.12);if(tr0)for(let k=0;k<3;k++){const s=new THREE.Mesh(new THREE.SphereGeometry(0.22,10,8),new THREE.MeshStandardMaterial({color:0xfaf6ec,emissive:0xcfc7a8,emissiveIntensity:0.5}));mundo.add(s);E.pulsos.push({s,tr:tr0,off:k/3,slot:maqs[0].slot,prev:null});}

    // Insumos: una pila de paletas frente a la etapa en la que entran, unida a la máquina por una línea
    const porEtapa=new Map();for(const r of producto.receta){if(r.material==='MAT-LECHE')continue;(porEtapa.get(r.etapa)||porEtapa.set(r.etapa,[]).get(r.etapa)).push(r);}
    for(const [slot,lista] of porEtapa){const e=E.etapas.find(z=>z.slot===slot);if(!e)continue;
      lista.forEach((r,k)=>{const ins=P.insumos.find(i=>i.id===r.material),stock=ins?.stock??0,c=COLOR_INSUMO[r.material]||0xc9b27c,gp=new THREE.Group();
        const alt=Math.max(1,Math.min(5,Math.ceil(Math.log10(Math.max(1,stock))+0.3)));
        for(let j=0;j<alt;j++){const p=caja(1.1,0.14,1.1,MAT.madera());p.position.y=0.07+j*0.85;gp.add(p);const cc=caja(1.0,0.7,1.0,MAT.carton(c));cc.position.y=0.5+j*0.85;gp.add(cc);}
        const px=e.x+(k-(lista.length-1)/2)*2.8,pz=e.m.dim[2]/2+5;gp.position.set(px,0,pz);
        const tx=etiqueta(`${r.material.replace('MAT-','')} · ${r.porCaja} ${r.unidad||'u'} por caja`,{color:ins?.alerta?'#b42318':'#1f2a44',tam:24,escala:0.019,fondo:'rgba(255,255,255,.92)'});tx.position.set(0,alt*0.85+1.4,0);gp.add(tx);
        const t2=etiqueta(`${num(stock)} en existencia`,{color:'#5b6b8c',tam:20,escala:0.016});t2.position.set(0,alt*0.85+0.65,0);gp.add(t2);
        gp.userData={tipo:'insumo',id:r.material,slot};gp.traverse(o=>{if(o.isMesh)o.userData.dueno=gp;});sombra(gp);mundo.add(gp);E.objetos.push(gp);
        const geo=new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(px,0.9,pz-0.6),new THREE.Vector3(px,0.9,pz-1.8),new THREE.Vector3(e.x+(k-(lista.length-1)/2)*1.2,0.9,e.m.dim[2]/2)]);
        const l=new THREE.Line(geo,new THREE.LineDashedMaterial({color:c===0xf2e7c9?0xb48a55:c,dashSize:0.5,gapSize:0.3}));l.computeLineDistances();mundo.add(l);});}

    // Servicios industriales detrás de la línea, unidos a cada etapa
    const sv=linea.servicios.map(id=>P.maquinas.find(m=>m.slot===id)).filter(Boolean),zs=-(prof/2+11);
    sv.forEach((m,i)=>{const sx=cx+(i-(sv.length-1)/2)*Math.max(10,(xFin-xIni)/Math.max(3,sv.length+1)),g=new THREE.Group();g.position.set(sx,0,zs);g.add(modelo(m.forma,m.dim,0x64748b));
      const lamp=new THREE.Mesh(new THREE.SphereGeometry(0.24,16,12),new THREE.MeshStandardMaterial({color:0x94a3b8,emissive:0x94a3b8,emissiveIntensity:0.9}));lamp.position.set(0,m.dim[1]+0.55,0);g.add(lamp);E.lamparas.set(m.slot,lamp);
      const t=etiqueta(`${m.slot} ${NOMBRE_SERVICIO[m.slot]||m.nombre}`,{color:'#1f2a44',tam:28,escala:0.022,fondo:'rgba(255,255,255,.92)'});t.position.set(0,m.dim[1]+1.5,0);g.add(t);
      g.userData={tipo:'etapa',slot:m.slot,n:0};g.traverse(o=>{if(o.isMesh)o.userData.dueno=g;});sombra(g);mundo.add(g);E.etapas.push({slot:m.slot,g,m,x:sx,n:0,servicio:true});E.objetos.push(g);
      const c=COLOR_SERVICIO[m.slot]||0x94a3b8;
      for(const e of E.etapas.filter(z=>!z.servicio)){const geo=new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(sx,m.dim[1]*0.5,zs+m.dim[2]/2),new THREE.Vector3(e.x,1.6,-e.m.dim[2]/2)]);
        const l=new THREE.Line(geo,new THREE.LineDashedMaterial({color:c,dashSize:0.35,gapSize:0.5,transparent:true,opacity:0.45}));l.computeLineDistances();mundo.add(l);}});

    // Producto terminado al final de la ruta
    const gf=new THREE.Group(),total=producto.liberado+producto.inspeccion+producto.retenido,np=Math.min(18,Math.max(1,Math.ceil(total/60)));
    for(let j=0;j<np;j++){const ix=j%6,iz=Math.floor(j/6),b=caja(1.2,0.14,1.0,MAT.madera());b.position.set(ix*1.35,0.07,iz*1.2);gf.add(b);
      const lib=j*60<producto.liberado,cc=caja(1.1,1.0,0.9,MAT.carton(lib?col:producto.retenido&&j*60>=producto.liberado+producto.inspeccion?0xdc2626:0xf59e0b));cc.position.set(ix*1.35,0.65,iz*1.2);gf.add(cc);}
    gf.position.set(xFin+5.5,0,-1.2);
    const ef=etiqueta(`${producto.corto} · ${num(producto.liberado)} cajas liberadas`,{color:hex(col),tam:28,escala:0.023,fondo:'rgba(255,255,255,.92)'});ef.position.set(3.4,2.8,0.6);gf.add(ef);
    const ef2=etiqueta(`${num(producto.inspeccion)} en inspección · ${num(producto.reservadas)} reservadas`,{color:'#5b6b8c',tam:22,escala:0.018,fondo:'rgba(255,255,255,.9)'});ef2.position.set(3.4,2.0,0.6);gf.add(ef2);
    gf.userData={tipo:'final',id:prod};gf.traverse(o=>{if(o.isMesh)o.userData.dueno=gf;});sombra(gf);mundo.add(gf);E.objetos.push(gf);
    const trf=tramo(xFin,xFin+4.8,0.5,0.1);void trf;
    const tit=etiqueta(`${producto.nombre} · línea ${linea.id}`,{color:hex(col),tam:40,escala:0.03});tit.position.set(cx,0.35,prof/2+13);mundo.add(tit);
    marcar(E.sel);
  }

  // ---------- Estado: lámparas, anillos de la etapa que procesa y pulsos ----------
  function estados(P){
    for(const m of P.maquinas){const l=E.lamparas.get(m.slot);if(!l)continue;const c=ESTADO_COLOR(m.estado);l.material.color.setHex(c);l.material.emissive.setHex(c);l.userData.parpadea=/CORRECTIVO|FALLA/.test(m.estado);}
    horaEl.innerHTML=`<b>${String(Math.floor(P.abs%1440/60)).padStart(2,'0')}:${String(Math.floor(P.abs%60)).padStart(2,'0')}</b><small>${P.hoy.slice(8)}/${P.hoy.slice(5,7)}</small>`;
    const linea=P.lineas.find(l=>l.producto===E.prod),ej=P.ejecucion.find(e=>e.linea===linea?.id);
    E.proc=new Set((ej?.etapas||[]).filter(x=>x.estado==='PROCESANDO').map(x=>x.id));
    pie.innerHTML=`${ej?`<span><i style="background:#${(COLOR_PRODUCTO[E.prod]||0x2f6fcb).toString(16).padStart(6,'0')}"></i>${esc(ej.op)} · ${ej.progreso} %</span>`:'<span>Sin orden en ejecución de este producto</span>'}<span><i style="background:#22c55e"></i>Operando</span><span><i style="background:#f59e0b"></i>Preventivo</span><span><i style="background:#ef4444"></i>Correctivo</span><span><i style="background:#8b5cf6"></i>Pruebas / liberación</span>`;
  }
  const huellaDe=(P,prod)=>{const pr=P.productos.find(p=>p.id===prod);return `${prod}|${P.insumos.map(i=>Math.round(Math.log10(Math.max(1,i.stock))*3)+(i.alerta||'')).join()}|${pr?Math.ceil((pr.liberado+pr.inspeccion+pr.retenido)/60)+'/'+pr.liberado+'/'+pr.inspeccion:''}|${Math.round(P.tanques.reduce((t,x)=>t+x.litros,0)/500)}`;};

  // ---------- Ficha de una etapa ----------
  function mostrarFicha(sel){
    if(!sel){ficha.hidden=true;return;}
    const P=E.P,linea=P.lineas.find(l=>l.producto===E.prod),producto=P.productos.find(p=>p.id===E.prod);
    if(sel.tipo==='insumo'){const i=P.insumos.find(x=>x.id===sel.id),r=producto.receta.find(x=>x.material===sel.id);if(!i||!r){ficha.hidden=true;return;}
      ficha.hidden=false;ficha.innerHTML=`<button class="e3d-x" type="button" data-cerrar aria-label="Cerrar">×</button><h3>${esc(i.id)}</h3><p class="e3d-sub">${esc(i.nombre)}</p>
        <dl><div><dt>Entra en</dt><dd>${esc(r.etapa)}</dd></div><div><dt>Cantidad por caja</dt><dd>${r.porCaja} ${esc(r.unidad||'')}</dd></div><div><dt>Existencia</dt><dd>${num(i.stock)} ${esc(i.unidad)}</dd></div><div><dt>Alcanza para</dt><dd>${num(Math.floor(i.stock/r.porCaja))} cajas</dd></div>${i.alerta?`<div><dt>Alerta</dt><dd>${esc(i.alerta)}</dd></div>`:''}</dl>`;return;}
    if(sel.tipo==='final'){ficha.hidden=false;ficha.innerHTML=`<button class="e3d-x" type="button" data-cerrar aria-label="Cerrar">×</button><h3>${esc(producto.id)}</h3><p class="e3d-sub">${esc(producto.nombre)}</p>
      <dl><div><dt>Liberado</dt><dd>${num(producto.liberado)} cajas</dd></div><div><dt>En inspección</dt><dd>${num(producto.inspeccion)} cajas</dd></div><div><dt>Retenido</dt><dd>${num(producto.retenido)} cajas</dd></div><div><dt>Reservado a pedidos</dt><dd>${num(producto.reservadas)} cajas</dd></div></dl>`;return;}
    const e=E.etapas.find(z=>z.slot===sel.slot);if(!e){ficha.hidden=true;return;}
    const m=e.m,t=linea.tiempos.find(x=>x.id===m.slot),ins=producto.receta.filter(r=>r.etapa===m.slot&&r.material!=='MAT-LECHE'),leche=producto.receta.find(r=>r.material==='MAT-LECHE'&&r.etapa===m.slot);
    ficha.hidden=false;ficha.innerHTML=`<button class="e3d-x" type="button" data-cerrar aria-label="Cerrar">×</button><h3>${e.servicio?'Servicio':`Etapa ${e.n}`} · ${esc(m.slot)}</h3><p class="e3d-sub">${esc(m.nombre)}</p>
      <dl><div><dt>Estado</dt><dd>${esc(ESTADO_TEXTO[m.estado]||m.estado)}</dd></div>${m.detalle?`<div><dt>Detalle</dt><dd>${esc(m.detalle)}</dd></div>`:''}
      ${t?`<div><dt>Arranque hasta salir</dt><dd>${min(t.sale-t.entra)}</dd></div><div><dt>Primer producto sale a los</dt><dd>${min(t.sale)}</dd></div>`:''}
      ${m.trabajando?`<div><dt>Procesando</dt><dd>${esc(m.trabajando.op)} · ${m.trabajando.progreso} %</dd></div>`:''}
      ${linea.cuello===m.slot?'<div><dt>Cuello de botella</dt><dd>Fija la velocidad de la línea</dd></div>':''}
      ${leche?`<div><dt>Se descuenta leche</dt><dd>${leche.porCaja} L por caja</dd></div>`:''}
      ${ins.map(r=>`<div><dt>Consume</dt><dd>${esc(r.material.replace('MAT-',''))} · ${r.porCaja} ${esc(r.unidad||'')}/caja</dd></div>`).join('')}</dl>`;
  }
  function marcar(sel){
    E.sel=sel;resaltado.visible=false;if(!sel){ficha.hidden=true;return;}
    const o=E.objetos.find(g=>sel.tipo==='etapa'?g.userData.slot===sel.slot&&g.userData.tipo==='etapa':sel.tipo==='insumo'?g.userData.id===sel.id:g.userData.tipo==='final');
    if(!o){ficha.hidden=true;return;}
    const b=new THREE.Box3().setFromObject(o),tam=b.getSize(new THREE.Vector3()),c=b.getCenter(new THREE.Vector3());resaltado.position.copy(c);resaltado.scale.set(tam.x+0.3,tam.y+0.3,tam.z+0.3);resaltado.visible=true;mostrarFicha(sel);
  }
  ficha.addEventListener('click',e=>{if(e.target.closest('[data-cerrar]'))marcar(null);});
  lienzo.addEventListener('pointermove',e=>{const g=B.golpe(e,E.objetos);lienzo.style.cursor=g?'pointer':'';if(!g){tip.hidden=true;return;}
    const u=g.userData;tip.hidden=false;tip.textContent=u.tipo==='etapa'?`${u.n?u.n+'. ':''}${u.slot} · ${E.etapas.find(z=>z.slot===u.slot)?.m.nombre||''}`:u.tipo==='insumo'?u.id:'Producto terminado';const r=el.getBoundingClientRect();tip.style.left=`${e.clientX-r.left+12}px`;tip.style.top=`${e.clientY-r.top+12}px`;});
  lienzo.addEventListener('pointerleave',()=>{tip.hidden=true;});
  let abajo=null;lienzo.addEventListener('pointerdown',e=>{abajo=[e.clientX,e.clientY];});
  lienzo.addEventListener('pointerup',e=>{if(!abajo||Math.hypot(e.clientX-abajo[0],e.clientY-abajo[1])>5)return;const g=B.golpe(e,E.objetos);marcar(g?{tipo:g.userData.tipo,slot:g.userData.slot,id:g.userData.id}:null);});

  // ---------- Cámaras ----------
  const camEl=el.querySelector('.e3d-camaras');
  function modo(k){
    E.modo=k;camEl.querySelectorAll('[data-cam]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.cam===k));B.ctrl.maxPolarAngle=Math.PI/2-0.02;
    const c=E.centro,d=Math.max(40,E.largo*0.98);
    if(k==='general')B.irA(new THREE.Vector3(c.x+d*0.12,d*0.55,c.z+d*0.82),c.clone());
    else if(k==='cenital'){B.ctrl.maxPolarAngle=Math.PI/2;B.irA(new THREE.Vector3(c.x,d*1.05,c.z+0.1),c.clone());}
  }
  camEl.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.grande!==undefined)return B.alternarGrande();if(b.dataset.cam)modo(b.dataset.cam);});

  B.dibujar=t=>{
    for(const [,l] of E.lamparas)l.material.emissiveIntensity=l.userData.parpadea?0.4+0.8*Math.abs(Math.sin(t/260)):0.9;
    for(const a of E.anillos){const vivo=E.proc?.has(a.slot);a.aro.material.opacity=vivo?0.35+0.3*Math.abs(Math.sin(t/420)):0;}
    for(const p of E.pulsos){const vivo=!E.proc||E.proc.size===0?true:E.proc.has(p.slot)||E.proc.has(p.prev);p.s.visible=true;p.s.material.emissiveIntensity=vivo?0.9:0.25;p.s.scale.setScalar(vivo?1:0.6);
      const u=(t/2400+p.off)%1;p.s.position.lerpVectors(p.tr[0],p.tr[1],u);}
    if(E.modo==='seguir'&&E.proc?.size){const e=E.etapas.find(z=>E.proc.has(z.slot)&&!z.servicio);if(e){const o=B.ctrl.target.clone().lerp(new THREE.Vector3(e.x,0,0),0.05);B.camara.position.add(o.clone().sub(B.ctrl.target));B.ctrl.target.copy(o);}}
  };

  return {el,expandido:()=>B.grande,
    actualizar(v,S){
      const P=v.p3d;if(!P)return;E.P=P;const prod=S?.ui?.a2prod||P.productos[0]?.id;
      const h=huellaDe(P,prod);
      if(h!==E.huella){const cambioProd=E.prod!==prod;E.prod=prod;E.huella=h;construir(P,prod);if(cambioProd)modo('general');}
      estados(P);
    },
    activar(){B.activo=true;B.ajustar();if(!E.vistoInicial&&E.etapas.length){E.vistoInicial=true;modo('general');}},
    pausar(){B.activo=false;}
  };
}
