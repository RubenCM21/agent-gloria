// Seguimiento GPS sobre un mapa de calles real (OpenStreetMap con Leaflet) y rutas por calle (OSRM).
// El servidor decide la ruta, la hora y el avance; aquí el camión se dibuja sobre la geometría de la calle usando el mismo avance
// (misma fórmula que el servidor), así lo que se ve coincide con la guía y con la hora de llegada.
// Sin internet no hay calles: se dibuja el esquema de rutas del sistema y el aviso lo dice.
import {estadoViaje} from './mapa.js';
import {esc} from './escena-util.js';

const COLOR={Bajo:'#2f9e62',Medio:'#e0a82e',Alto:'#d6453d'};
const OSRM='https://router.project-osrm.org/route/v1/driving';
const TESELAS='https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const CLAVE_CACHE='sie-osrm-v2:';

let leaflet=null;
function cargarLeaflet(){
  if(leaflet)return leaflet;
  leaflet=new Promise((ok,mal)=>{
    if(window.L)return ok(window.L);
    const css=document.createElement('link');css.rel='stylesheet';css.href='/vendor/leaflet/leaflet.css';document.head.append(css);
    const js=document.createElement('script');js.src='/vendor/leaflet/leaflet.js';js.onload=()=>ok(window.L);js.onerror=()=>mal(new Error('No cargó Leaflet'));document.head.append(js);
  });
  return leaflet;
}

// ---------- Geometría de calles ----------
const rad=g=>g*Math.PI/180;
const metros=(a,b)=>{const dl=rad(b[0]-a[0]),dn=rad(b[1]-a[1]),h=Math.sin(dl/2)**2+Math.cos(rad(a[0]))*Math.cos(rad(b[0]))*Math.sin(dn/2)**2;return 12742000*Math.asin(Math.sqrt(h));};
function conLargo(puntos){
  const acum=[0];for(let i=1;i<puntos.length;i++)acum.push(acum[i-1]+metros(puntos[i-1],puntos[i]));
  return {puntos,acum,total:acum.at(-1)||1};
}
function enFraccion(g,f){
  const objetivo=Math.min(1,Math.max(0,f))*g.total;
  let i=1;while(i<g.acum.length-1&&g.acum[i]<objetivo)i++;
  const a=g.puntos[i-1],b=g.puntos[i],tramo=(g.acum[i]-g.acum[i-1])||1,t=Math.min(1,Math.max(0,(objetivo-g.acum[i-1])/tramo));
  const punto=[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
  const rumbo=Math.atan2((b[1]-a[1])*Math.cos(rad(a[0])),b[0]-a[0])*180/Math.PI;
  return {punto,rumbo};
}
const adelgazar=(pts,max=500)=>{if(pts.length<=max)return pts;const paso=pts.length/max,r=[];for(let i=0;i<max;i++)r.push(pts[Math.floor(i*paso)]);r.push(pts.at(-1));return r;};

// Rutas por calle desde la planta a cada cliente (con alternativas). Se guardan en el navegador para no volver a pedirlas.
async function rutasDeCalle(planta,cliente){
  const clave=CLAVE_CACHE+cliente.id;
  try{const g=localStorage.getItem(clave);if(g)return JSON.parse(g);}catch{}
  const url=`${OSRM}/${planta[1]},${planta[0]};${cliente.punto[1]},${cliente.punto[0]}?overview=full&geometries=geojson&alternatives=true`;
  const r=await fetch(url,{signal:AbortSignal.timeout(9000)});
  if(!r.ok)throw new Error(`OSRM ${r.status}`);
  const j=await r.json();
  if(!j.routes?.length)throw new Error('Sin rutas');
  const lista=j.routes.map(x=>({min:x.duration/60,km:x.distance/1000,puntos:adelgazar(x.geometry.coordinates.map(([lng,lat])=>[lat,lng]))}));
  try{localStorage.setItem(clave,JSON.stringify(lista));}catch{}
  return lista;
}

export function crearGPS(){
  const el=document.createElement('div');el.className='gps';
  el.innerHTML=`<div class="gps-mapa"></div>
    <div class="gps-sup"><div class="gps-viajes"></div><div class="gps-leyenda"><span><i style="background:${COLOR.Bajo}"></i>Fluido</span><span><i style="background:${COLOR.Medio}"></i>Medio</span><span><i style="background:${COLOR.Alto}"></i>Congestionado</span></div></div>
    <aside class="gps-ficha" hidden></aside><p class="gps-aviso" hidden></p>`;
  const nodoMapa=el.querySelector('.gps-mapa'),ficha=el.querySelector('.gps-ficha'),aviso=el.querySelector('.gps-aviso'),barra=el.querySelector('.gps-viajes');
  const E={L:null,mapa:null,datos:null,huella:'',geom:{},calles:new Map(),capaRutas:null,capaNodos:null,camiones:new Map(),sel:null,seguir:true,offset:0,activo:false,fallos:0,cargadas:0,encuadrado:false};

  async function iniciar(){
    if(E.mapa)return;
    try{E.L=await cargarLeaflet();}catch{aviso.hidden=false;aviso.textContent='No se pudo cargar el mapa.';return;}
    const L=E.L;
    E.mapa=L.map(nodoMapa,{zoomControl:false,attributionControl:true,zoomSnap:0.25,preferCanvas:true}).setView([-12.0,-76.98],11);
    L.control.zoom({position:'bottomright'}).addTo(E.mapa);
    const capa=L.tileLayer(TESELAS,{maxZoom:19,attribution:'© OpenStreetMap'}).addTo(E.mapa);
    capa.on('tileload',()=>{E.cargadas++;aviso.hidden=true;});
    capa.on('tileerror',()=>{if(++E.fallos>=4&&!E.cargadas){aviso.hidden=false;aviso.textContent='Sin conexión al mapa de calles: se muestra el esquema de rutas del sistema.';}});
    E.capaRutas=L.layerGroup().addTo(E.mapa);E.capaNodos=L.layerGroup().addTo(E.mapa);
    E.mapa.on('dragstart',()=>{E.seguir=false;});
    if(E.datos)pintarBase();
  }

  // Geometría de cada opción de ruta: de la calle si se pudo pedir, del esquema del sistema si no.
  async function resolverGeometrias(d){
    const planta=d.mapa.planta.punto;
    await Promise.all(d.mapa.clientes.map(async c=>{
      const opciones=[...(d.mapa.rutas[c.id]||[])].sort((a,b)=>a.viajeMin-b.viajeMin);
      let calles=null;
      try{calles=(await rutasDeCalle(planta,c)).sort((a,b)=>a.min-b.min);}catch{}
      opciones.forEach((o,i)=>{
        const real=calles?.[Math.min(i,calles.length-1)];
        E.geom[o.id]={g:conLargo(real?real.puntos:(o.puntos||[planta,c.punto])),calle:!!real};
      });
    }));
    E.huella='';pintarBase();
  }

  function pintarBase(){
    if(!E.mapa||!E.datos)return;
    const L=E.L,d=E.datos;
    E.capaRutas.clearLayers();E.capaNodos.clearLayers();
    const enUso=new Set((d.viajes||[]).map(x=>x.rutaId));
    for(const c of d.mapa.clientes){
      for(const o of d.mapa.rutas[c.id]||[]){
        const g=E.geom[o.id];if(!g)continue;
        const uso=enUso.has(o.id);
        if(uso)L.polyline(g.g.puntos,{color:'#ffffff',weight:11,opacity:.95}).addTo(E.capaRutas);
        L.polyline(g.g.puntos,{color:COLOR[o.trafico]||COLOR.Medio,weight:uso?7:o.principal?4:3,opacity:uso?1:o.principal?.75:.45,dashArray:uso||o.principal?null:'6 7'})
          .bindTooltip(`${esc(o.nombre)} · ${o.viajeMin} min · ${o.km} km`,{sticky:true}).addTo(E.capaRutas);
      }
      L.marker(c.punto,{icon:L.divIcon({className:'gps-nodo',html:`<span class="gps-pin"></span><b>${esc(String(c.nombre).replace(/ (S\.A\.C\.|E\.I\.R\.L\.|S\.R\.L\.)$/,''))}</b>`,iconSize:[0,0]})}).addTo(E.capaNodos);
    }
    L.marker(d.mapa.planta.punto,{icon:L.divIcon({className:'gps-nodo planta',html:`<span class="gps-pin"></span><b>${esc(d.mapa.planta.nombre)}</b>`,iconSize:[0,0]}),zIndexOffset:500}).addTo(E.capaNodos);
    if(!E.encuadrado){
      const todos=Object.values(E.geom).flatMap(x=>x.g.puntos);
      if(todos.length){E.mapa.fitBounds(L.latLngBounds(todos),{padding:[40,40]});E.encuadrado=true;}
    }
  }

  const icono=(L,x)=>L.divIcon({className:'gps-camion',html:`<span class="gps-flecha"></span><b>${esc(x.vehiculo.placa)}</b>`,iconSize:[0,0]});

  function ponerCamion(x,est,clave){
    const L=E.L,geom=E.geom[x.rutaId];
    let punto=est.punto,rumbo=0;
    if(geom){const r=enFraccion(geom.g,est.progreso/100);punto=r.punto;rumbo=r.rumbo;}
    if(!punto)return null;
    let m=E.camiones.get(clave);
    if(!m){m=L.marker(punto,{icon:icono(L,x),zIndexOffset:1000}).addTo(E.mapa);m.on('click',()=>{E.sel=clave;E.seguir=true;E.huella='';pintarFicha();});E.camiones.set(clave,m);}
    m.setLatLng(punto);
    const f=m.getElement()?.querySelector('.gps-flecha');if(f)f.style.transform=`rotate(${rumbo}deg)`;
    return {punto,rumbo};
  }

  function pintarFicha(){
    const d=E.datos,v=(d?.viajes||[]).find(x=>`${x.caso}:${x.n}`===E.sel);
    if(!v){ficha.hidden=true;return;}
    const k=`${v.caso}:${v.n}`;
    ficha.hidden=false;
    ficha.innerHTML=`<header><div><h3>${esc(v.vehiculo.placa)}</h3><small>${esc(v.vehiculo.conductor)}</small></div><button class="gps-x" aria-label="Cerrar">×</button></header>
      <p class="gps-dest">${esc(v.cliente)}<small>${esc(v.direccion)}</small></p>
      <div class="gps-barra"><i data-gbarra="${esc(k)}"></i></div>
      <dl><div><dt>Llegada</dt><dd data-geta="${esc(k)}">—</dd></div><div><dt>Por recorrer</dt><dd data-gresta="${esc(k)}">—</dd></div><div><dt>Velocidad</dt><dd><span data-gvel="${esc(k)}">0</span> km/h</dd></div><div><dt>Ventana</dt><dd>${esc(v.ventana.desde)}–${esc(v.ventana.hasta)}</dd></div></dl>
      <p class="gps-ruta">${esc(v.ruta.nombre)}</p>
      ${v.viaje.incidentes.length?`<ul class="gps-inc">${v.viaje.incidentes.map(i=>`<li>${esc(i.hora)} · ${i.tipo==='BLOQUEO'?'vía bloqueada':'tráfico'} en ${esc(i.desde)}; sigue por ${esc(i.hacia)}</li>`).join('')}</ul>`:''}`;
  }

  function pintarBarra(){
    const lista=E.datos?.viajes||[];
    barra.innerHTML=lista.length?lista.map(x=>{const k=`${x.caso}:${x.n}`;return `<button data-v="${esc(k)}" aria-pressed="${E.sel===k}">${esc(x.vehiculo.placa)} <small>${esc(x.cliente.replace(/ (S\.A\.C\.|E\.I\.R\.L\.|S\.R\.L\.)$/,''))}</small></button>`;}).join(''):'<span class="gps-nada">Sin camiones en ruta</span>';
  }

  barra.addEventListener('click',e=>{const b=e.target.closest('[data-v]');if(!b)return;E.sel=b.dataset.v;E.seguir=true;pintarBarra();pintarFicha();});
  ficha.addEventListener('click',e=>{if(e.target.closest('.gps-x')){E.sel=null;ficha.hidden=true;pintarBarra();}});

  function cuadro(){
    if(!el.isConnected||document.hidden||!E.mapa||!E.datos)return;
    const ahora=E.simAhora?E.simAhora():Date.now(),vivos=new Set();
    for(const x of E.datos.viajes||[]){
      const clave=`${x.caso}:${x.n}`;vivos.add(clave);
      const est=estadoViaje(x.viaje,ahora),r=ponerCamion(x,est,clave);
      if(E.sel===clave){
        const q=a=>ficha.querySelector(`[data-${a}="${clave}"]`);
        q('gbarra')&&(q('gbarra').style.width=`${est.progreso.toFixed(1)}%`);
        q('geta')&&(q('geta').textContent=est.eta);
        q('gresta')&&(q('gresta').textContent=est.llegado?'Llegó':`${Math.max(1,Math.ceil(est.restanteMin))} min`);
        q('gvel')&&(q('gvel').textContent=est.llegado?0:Math.round(32+10*Math.sin(est.progreso/9)));
        if(E.seguir&&r)E.mapa.panTo(r.punto,{animate:false});
      }
    }
    for(const [k,m] of E.camiones)if(!vivos.has(k)){m.remove();E.camiones.delete(k);}
  }
  setInterval(cuadro,250);

  return {el,
    actualizar(d,S){
      E.simAhora=S?.simAhora||(()=>Date.now());E.datos=d;
      const huella=JSON.stringify([(d.viajes||[]).map(x=>[x.caso,x.n,x.rutaId,x.viaje.incidentes.length,x.viaje.tramos.length]),d.mapa.clientes.map(c=>c.id)]);
      iniciar().then(()=>{
        if(!E.mapa)return;
        if(!E.resolviendo){E.resolviendo=true;resolverGeometrias(d);}
        if(huella!==E.huella){
          E.huella=huella;
          if(!E.sel||!(d.viajes||[]).some(x=>`${x.caso}:${x.n}`===E.sel))E.sel=d.viajes?.[0]?`${d.viajes[0].caso}:${d.viajes[0].n}`:null;
          pintarBase();pintarBarra();pintarFicha();
        }
      });
    },
    activar(){E.activo=true;setTimeout(()=>E.mapa?.invalidateSize(),60);},
    pausar(){E.activo=false;}
  };
}
