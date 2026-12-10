// Mapa GPS en vivo del TMS (MapLibre). Muestra solo lo que ayuda a decidir: camiones orientados, ruta recorrida y pendiente,
// retorno, alternativas del viaje elegido, tráfico por color, cierres e incidencias. El mapa base es una capa más: si no carga
// (sin internet, bloqueo o falla del proveedor) la red vial del sistema sigue visible y la pantalla lo dice.
import {esc} from './escena-util.js';

const TRAFICO={Bajo:'#2f9e62',Medio:'#e0a82e',Alto:'#d6453d',Cerrada:'#7a1b1b'};
const AZUL='#1f6feb';
const CENTRO=[-76.935,-12.0];
let cargaLib=null;
function cargarMapLibre(){
  if(cargaLib)return cargaLib;
  cargaLib=new Promise((ok,mal)=>{
    if(window.maplibregl)return ok(window.maplibregl);
    const css=document.createElement('link');css.rel='stylesheet';css.href='/vendor/maplibre/maplibre-gl.css';document.head.append(css);
    const js=document.createElement('script');js.src='/vendor/maplibre/maplibre-gl.js';js.onload=()=>ok(window.maplibregl);js.onerror=()=>mal(new Error('No cargó MapLibre'));document.head.append(js);
  });
  return cargaLib;
}

const estilo=()=>({version:8,sources:{
  osm:{type:'raster',tiles:['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],tileSize:256,maxzoom:19,attribution:'© OpenStreetMap'},
  sat:{type:'raster',tiles:['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],tileSize:256,maxzoom:19,attribution:'Imágenes © Esri'}},
  layers:[{id:'fondo',type:'background',paint:{'background-color':'#e8eef6'}},
    {id:'osm',type:'raster',source:'osm'},
    {id:'sat',type:'raster',source:'sat',layout:{visibility:'none'}}]});

const vacio={type:'FeatureCollection',features:[]};
const linea=(coords,props={})=>({type:'Feature',properties:props,geometry:{type:'LineString',coordinates:coords.map(([la,ln])=>[ln,la])}});
const rumboMedio=(a,b,t)=>{let d=((b-a+540)%360)-180;return (a+d*t+360)%360;};

// Posición del camión en el instante `abs` (minutos simulados), según las muestras que entrega el servidor.
export function enPista(pista,abs){
  if(!pista?.length)return null;
  if(abs<=pista[0][0])return {p:[pista[0][1],pista[0][2]],r:pista[0][3]};
  for(let i=1;i<pista.length;i++){
    if(abs<=pista[i][0]){const a=pista[i-1],b=pista[i],t=Math.min(1,Math.max(0,(abs-a[0])/((b[0]-a[0])||1)));
      return {p:[a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t],r:rumboMedio(a[3],b[3],t)};}
  }
  const z=pista.at(-1);return {p:[z[1],z[2]],r:z[3]};
}

const SVG_CAMION=(color,frio)=>`<svg viewBox="0 0 28 52" width="26" height="48" aria-hidden="true"><rect x="3" y="2" width="22" height="33" rx="3" fill="#fff" stroke="${color}" stroke-width="2.4"/>${frio?'<rect x="8" y="9" width="12" height="3" rx="1.5" fill="#38b6ff"/>':''}<rect x="4" y="37" width="20" height="13" rx="4" fill="${color}"/><rect x="7" y="41" width="14" height="4" rx="1.5" fill="#cfe2ff"/></svg>`;

export function crearMapaTMS(){
  const el=document.createElement('div');el.className='tmsmapa';
  el.innerHTML=`<div class="tmsmapa-lienzo"></div>
    <div class="tmsmapa-barra"><div class="tmsmapa-base" role="group" aria-label="Tipo de mapa"><button data-base="calles" aria-pressed="true">Mapa</button><button data-base="sat" aria-pressed="false">Satélite</button><button data-base="3d" aria-pressed="false">3D</button></div>
      <button class="tmsmapa-btn" data-seguir aria-pressed="true" title="El mapa acompaña al camión elegido">Seguir camión</button>
      <button class="tmsmapa-btn" data-pant aria-label="Pantalla completa" title="Pantalla completa">⛶</button></div>
    <div class="tmsmapa-leyenda" aria-label="Leyenda del tráfico"><span><i style="background:${TRAFICO.Bajo}"></i>Fluido</span><span><i style="background:${TRAFICO.Medio}"></i>Lento</span><span><i style="background:${TRAFICO.Alto}"></i>Congestionado</span><span><i class="cerr"></i>Cerrado</span></div>
    <ul class="tmsmapa-capas" aria-label="Estado de las capas"></ul>
    <p class="tmsmapa-sin" hidden>No se pudo iniciar el mapa en este navegador.</p>`;
  const lienzo=el.querySelector('.tmsmapa-lienzo'),capas=el.querySelector('.tmsmapa-capas');
  const E={mapa:null,lib:null,base:'calles',seguir:true,tilesOk:null,errores:0,viajes:[],a5:null,sel:null,activo:false,marcas:new Map(),paradas:[],inc:new Map(),clientes:new Map(),planta:null,fijoRed:'',timer:0,S:null,listo:false,ultimoSeguir:0,huellaRutas:''};

  // El estado de cada fuente sale del servidor (qué es real, qué es simulado y cuánto tiene el último dato); el mapa base además avisa si el navegador no logra bajar teselas.
  function fuente(id){return (E.a5?.conexion?.fuentes||[]).find(f=>f.id===id)||null;}
  function pintarCapas(){
    const a=E.a5;if(!a)return;
    const c=a.conexion||{};
    const item=(ok,txt,tit)=>`<li class="${ok?'ok':'no'}" title="${esc(tit||'')}">${ok?'●':'○'} ${esc(txt)}</li>`;
    const lista=(c.fuentes||[]).map(f=>{
      if(f.id==='MAPA'){const caido=f.estado==='CAIDA'||E.tilesOk===false;return item(!caido,caido?(f.estado==='CAIDA'?f.texto:'Mapa base: sin conexión'):'Mapa base: en línea',f.detalle);}
      if(f.id==='CLIMA'&&f.estado!=='CAIDA')return item(true,c.clima==='LLUVIA'?'Clima: lluvia (simulado)':'Clima: despejado (simulado)',f.detalle);
      return item(f.estado!=='CAIDA',f.texto,f.detalle);
    });
    lista.push(item(true,c.red==='ACADEMICA'?'Red vial: académica':'Red vial','Red de 23 nodos y 35 tramos del corredor Huachipa–Lima; no es el mapa completo de calles.'));
    capas.innerHTML=lista.join('');
  }
  function aplicarBaseVisible(){
    const m=E.mapa;if(!m||!E.listo)return;
    const caido=fuente('MAPA')?.estado==='CAIDA';
    m.setLayoutProperty('osm','visibility',!caido&&E.base!=='sat'?'visible':'none');
    m.setLayoutProperty('sat','visibility',!caido&&E.base==='sat'?'visible':'none');
  }

  // ---------- Inicio ----------
  async function iniciar(){
    let lib;try{lib=await cargarMapLibre();}catch(e){el.querySelector('.tmsmapa-sin').hidden=false;lienzo.hidden=true;console.error(e);return;}
    E.lib=lib;
    let mapa;
    try{mapa=new lib.Map({container:lienzo,style:estilo(),center:CENTRO,zoom:11.6,pitch:0,maxPitch:75,attributionControl:{compact:true},fadeDuration:120,cooperativeGestures:false});}
    catch(e){el.querySelector('.tmsmapa-sin').hidden=false;lienzo.hidden=true;console.error(e);return;}
    E.mapa=mapa;el.__mapa=mapa;   // visible para las pruebas de navegador
    mapa.addControl(new lib.NavigationControl({visualizePitch:true,showCompass:true}),'bottom-right');
    mapa.on('error',ev=>{
      const msg=String(ev?.error?.message||'');
      if(/tile|Failed to fetch|NetworkError|Load failed|AJAXError|403|404|429/i.test(msg)||ev?.sourceId){E.errores++;if(E.errores>=3&&E.tilesOk!==false){E.tilesOk=false;pintarCapas();}}
    });
    mapa.on('data',ev=>{if(ev.sourceId&&ev.sourceId!=='red'&&ev.dataType==='source'&&ev.tile&&E.tilesOk===false&&E.errores<3){E.tilesOk=true;pintarCapas();}});
    mapa.on('sourcedata',ev=>{if((ev.sourceId==='osm'||ev.sourceId==='sat')&&ev.tile&&E.errores===0&&E.tilesOk===null){E.tilesOk=true;pintarCapas();}});
    mapa.on('dragstart',()=>{if(E.seguir){E.seguir=false;marcarSeguir();}});
    mapa.on('rotate',()=>girarMarcas());
    mapa.on('load',()=>{
      mapa.addSource('red',{type:'geojson',data:vacio});
      mapa.addLayer({id:'red-casing',type:'line',source:'red',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#ffffff','line-width':['interpolate',['linear'],['zoom'],10,3.5,15,9],'line-opacity':.85}});
      mapa.addLayer({id:'red-trafico',type:'line',source:'red',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':['match',['get','trafico'],'Bajo',TRAFICO.Bajo,'Medio',TRAFICO.Medio,'Alto',TRAFICO.Alto,'Cerrada',TRAFICO.Cerrada,'#8aa0bf'],'line-width':['interpolate',['linear'],['zoom'],10,2,15,5.5],'line-opacity':.8}});
      mapa.addLayer({id:'red-cerrada',type:'line',source:'red',filter:['==',['get','cerrada'],true],paint:{'line-color':'#ffffff','line-width':['interpolate',['linear'],['zoom'],10,1,15,2.5],'line-dasharray':[1.2,1.2]}});
      for(const [id,color,ancho,punteado,op] of [['alt','#7a5cd6',3,[1.6,1.4],.9],['retorno','#8fb4f3',3.5,[1.2,1.2],.9],['pendiente',AZUL,5.5,null,1],['hecha','#6b7a99',5,null,.85]]){
        mapa.addSource(id,{type:'geojson',data:vacio});
        mapa.addLayer({id:`${id}-casing`,type:'line',source:id,layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#ffffff','line-width':ancho+3,'line-opacity':.9*(id==='alt'?0.0:1)}});
        mapa.addLayer({id,type:'line',source:id,layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':color,'line-width':ancho,'line-opacity':['case',['==',['get','sel'],true],op,op*.45],...(punteado?{'line-dasharray':punteado}:{})}});
      }
      E.listo=true;
      if(E.a5)aplicar();
    });
    el.addEventListener('click',clic);
    new ResizeObserver(()=>mapa.resize()).observe(el);
    document.addEventListener('fullscreenchange',()=>{el.classList.toggle('tmsmapa-completa',document.fullscreenElement===el);setTimeout(()=>mapa.resize(),60);});
    E.timer=setInterval(cuadro,300);
  }
  iniciar();

  // ---------- Controles ----------
  function marcarBase(){for(const b of el.querySelectorAll('[data-base]'))b.setAttribute('aria-pressed',String(b.dataset.base===E.base));}
  function marcarSeguir(){el.querySelector('[data-seguir]').setAttribute('aria-pressed',String(E.seguir));}
  function ponerBase(b){
    E.base=b;marcarBase();const m=E.mapa;if(!m||!E.listo)return;
    aplicarBaseVisible();
    E.pausaSeguir=Date.now()+800;   // el seguimiento no interrumpe la transición de inclinación
    if(b==='3d'){m.easeTo({pitch:62,zoom:Math.max(m.getZoom(),15.4),duration:700});E.seguir=true;marcarSeguir();}
    else m.easeTo({pitch:0,bearing:0,duration:600});
  }
  function clic(e){
    const b=e.target.closest('button');if(!b)return;
    if(b.dataset.base){ponerBase(b.dataset.base);e.stopPropagation();return;}
    if(b.dataset.seguir!==undefined){E.seguir=!E.seguir;marcarSeguir();e.stopPropagation();return;}
    if(b.dataset.pant!==undefined){if(document.fullscreenElement===el)document.exitFullscreen();else el.requestFullscreen?.();e.stopPropagation();return;}
  }

  // ---------- Datos ----------
  const marcaCamion=v=>{
    const b=document.createElement('button');b.type='button';b.dataset.a5Ver=v.id;
    b.innerHTML=`<span class="mk-giro"></span><span class="mk-tag"></span>`;return b;
  };
  function estiloCamion(b,v,sel){
    const perdido=v.gps?.estado&&v.gps.estado!=='OK',color=perdido?'#8896ad':v.riesgo?'#d98a1d':AZUL;
    b.classList.add('mk-cam');b.classList.toggle('sel',!!sel);b.classList.toggle('perdido',!!perdido);b.classList.toggle('riesgo',!!v.riesgo);
    b.querySelector('.mk-giro').innerHTML=SVG_CAMION(color,v.vehiculo.frio);
    b.querySelector('.mk-tag').textContent=perdido?`${v.vehiculo.placa} · sin señal`:v.vehiculo.placa;
    b.title=`${v.vehiculo.placa} · ${v.texto}`;b.setAttribute('aria-label',`Camión ${v.vehiculo.placa}: ${v.texto}. Ver detalle`);
  }
  function girarMarcas(){
    const br=E.mapa?.getBearing()||0;
    for(const m of E.marcas.values())m.el.querySelector('.mk-giro').style.transform=`rotate(${(m.rumbo||0)-br}deg)`;
  }
  function puntoFijo(clase,html,lngLat,titulo,boton){
    const n=document.createElement(boton?'button':'div');if(boton){n.type='button';Object.assign(n.dataset,boton);}
    n.className=clase;n.innerHTML=html;if(titulo)n.title=titulo;
    return new E.lib.Marker({element:n,anchor:'center'}).setLngLat(lngLat).addTo(E.mapa);
  }

  function aplicar(){
    const a=E.a5,m=E.mapa;if(!a||!m||!E.listo)return;
    // red vial
    const hr=a.red.tramos.map(t=>t.trafico+(t.cerrada?'x':'')).join('');
    if(hr!==E.fijoRed){E.fijoRed=hr;m.getSource('red').setData({type:'FeatureCollection',features:a.red.tramos.map(t=>linea(t.geom,{id:t.id,trafico:t.trafico,cerrada:!!t.cerrada,tipo:t.tipo,nombre:t.nombre}))});}
    // planta
    if(!E.planta){E.planta=puntoFijo('mk-planta','<span>Planta</span>',[a.planta.p[1],a.planta.p[0]],'Planta Huachipa');}
    // viajes activos
    const activos=a.viajes.filter(v=>v.estado!=='FINALIZADO'&&v.estado!=='CANCELADO'&&v.pista?.length);
    const ids=new Set(activos.map(v=>v.id));
    for(const [id,mk] of E.marcas)if(!ids.has(id)){mk.marker.remove();E.marcas.delete(id);}
    for(const v of activos){
      let mk=E.marcas.get(v.id);
      if(!mk){const b=marcaCamion(v);mk={el:b,rumbo:v.pos?.rumbo||0,marker:new E.lib.Marker({element:b,anchor:'center'}).setLngLat([v.pos.p[1],v.pos.p[0]]).addTo(E.mapa)};E.marcas.set(v.id,mk);}
      estiloCamion(mk.el,v,v.id===E.sel);
    }
    E.viajes=activos;
    // rutas
    const f={hecha:[],pendiente:[],retorno:[],alt:[]};
    for(const v of activos){
      const s=v.id===E.sel;
      if(v.ruta.hecha.length>1)f.hecha.push(linea(v.ruta.hecha,{sel:s}));
      if(v.ruta.pendiente.length>1)f.pendiente.push(linea(v.ruta.pendiente,{sel:s}));
      if(v.ruta.retorno?.length>1)f.retorno.push(linea(v.ruta.retorno,{sel:s}));
      if(s)for(const alt of v.alternativas||[])if(alt.geom?.length>1)f.alt.push(linea(alt.geom,{sel:true,id:alt.id}));
    }
    for(const k of Object.keys(f))m.getSource(k)?.setData({type:'FeatureCollection',features:f[k]});
    // paradas del viaje elegido y clientes
    for(const p of E.paradas)p.remove();E.paradas=[];
    const sel=activos.find(v=>v.id===E.sel)||activos[0];
    if(sel){
      sel.paradas.filter(p=>!p.retirada).forEach((p,i)=>{
        const c=a.clientes.find(x=>x.nombre===p.cliente);if(!c)return;
        const hecho=p.etapa>=6;
        E.paradas.push(puntoFijo(`mk-parada${hecho?' hecha':''}${p.dentro===false?' tarde':''}`,`<b>${i+1}</b><span>${esc(hecho?(p.fin||'Entregado'):(p.llegada||'—'))}</span>`,[c.punto[1],c.punto[0]],`${p.cliente}: ${hecho?'entregado':`llega ${p.llegada||'—'} (ventana ${p.ventana.desde}–${p.ventana.hasta})`}`));
      });
    }
    // incidencias activas
    const idsI=new Set(a.incidencias.activas.map(i=>i.id));
    for(const [id,mk] of E.inc)if(!idsI.has(id)){mk.remove();E.inc.delete(id);}
    for(const i of a.incidencias.activas){
      if(!i.punto||E.inc.has(i.id))continue;
      E.inc.set(i.id,puntoFijo(`mk-inc g-${String(i.gravedad||'').toLowerCase()}`,'<span>!</span>',[i.punto[1],i.punto[0]],`${i.nombre}${i.ubicacion?` · ${i.ubicacion}`:''}`,{a5Inc:i.id}));
    }
    pintarCapas();aplicarBaseVisible();
    cuadro(true);
  }

  // ---------- Movimiento (a partir de las muestras del servidor, sin pedir nada) ----------
  function cuadro(forzar){
    const m=E.mapa;if(!m||!E.listo||!E.S||!E.a5)return;
    if(!forzar&&(!E.activo||document.hidden||!el.isConnected))return;
    const abs=Math.max(E.a5.abs,E.S.simAhora()/60000);
    for(const v of E.viajes){
      const mk=E.marcas.get(v.id);if(!mk)continue;
      const q=enPista(v.pista,abs)||{p:v.pos.p,r:v.pos.rumbo};
      mk.marker.setLngLat([q.p[1],q.p[0]]);mk.rumbo=q.r;
      mk.el.querySelector('.mk-giro').style.transform=`rotate(${q.r-(m.getBearing()||0)}deg)`;
      mk.actual=q.p;
    }
    const s=E.marcas.get(E.sel);
    if(E.seguir&&s?.actual&&Date.now()-E.ultimoSeguir>250&&Date.now()>(E.pausaSeguir||0)){
      E.ultimoSeguir=Date.now();
      const o={center:[s.actual[1],s.actual[0]],duration:300,easing:t=>t,essential:true};
      if(E.base==='3d'){o.bearing=s.rumbo;o.pitch=62;if(m.getZoom()<14.5)o.zoom=15.4;}
      else if(m.getZoom()<12.5)o.zoom=13.5;
      m.easeTo(o);
    }
  }

  function ajustarVista(){
    const m=E.mapa;if(!m||!E.listo||E.encuadrado||!E.a5)return;
    E.encuadrado=true;
    const pts=[[E.a5.planta.p[1],E.a5.planta.p[0]],...E.a5.clientes.map(c=>[c.punto[1],c.punto[0]])];
    const b=new E.lib.LngLatBounds(pts[0],pts[0]);pts.forEach(p=>b.extend(p));
    m.fitBounds(b,{padding:48,maxZoom:13,duration:0});
  }

  return {el,
    actualizar(v,S){
      E.S=S;E.a5=v.a5;
      const id=S.ui?.a5viaje;
      const vs=v.a5.viajes,porDefecto=vs.find(x=>x.estado==='EN_RUTA')||vs.find(x=>x.estado!=='FINALIZADO')||vs[0];
      const nuevo=(vs.find(x=>x.id===id)||porDefecto)?.id||null;
      const cambio=nuevo!==E.sel;E.sel=nuevo;
      if(E.listo){ajustarVista();aplicar();if(cambio&&E.sel){E.seguir=true;marcarSeguir();}}
    },
    activar(){E.activo=true;setTimeout(()=>E.mapa?.resize(),50);},
    pausar(){E.activo=false;},
    expandido:()=>document.fullscreenElement===el,
    ver(id){E.sel=id;E.seguir=true;marcarSeguir();cuadro(true);}
  };
}
