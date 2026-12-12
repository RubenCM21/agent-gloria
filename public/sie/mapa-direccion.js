// Selector de ubicación de entrega para el chat del cliente.
// El cliente busca su dirección (buscador de OpenStreetMap) o hace clic en el mapa; el punto exacto, la dirección y el enlace de Google Maps
// se envían al agente comercial, que se los pasa a Transporte. El mapa usa MapLibre (empaquetado en /vendor, sin CDN) con teselas de OpenStreetMap.
// Nota: integrar el buscador propio de Google Maps necesita una clave de API de Google; el enlace de Google Maps sí funciona sin clave.
import {esc} from './escena-util.js';

const LIMA={lat:[-12.6,-11.5],lng:[-77.3,-76.6]};
const dentro=(la,ln)=>la>=LIMA.lat[0]&&la<=LIMA.lat[1]&&ln>=LIMA.lng[0]&&ln<=LIMA.lng[1];
export const enlaceGoogle=([la,ln])=>`https://www.google.com/maps/search/?api=1&query=${la.toFixed(6)},${ln.toFixed(6)}`;
const NOMINATIM='https://nominatim.openstreetmap.org';

let carga=null;
function cargarMapLibre(){
  if(carga)return carga;
  carga=new Promise((ok,mal)=>{
    if(window.maplibregl)return ok(window.maplibregl);
    const css=document.createElement('link');css.rel='stylesheet';css.href='/vendor/maplibre/maplibre-gl.css';document.head.append(css);
    const js=document.createElement('script');js.src='/vendor/maplibre/maplibre-gl.js';js.onload=()=>ok(window.maplibregl);js.onerror=()=>mal(new Error('No cargó el mapa'));document.head.append(js);
  });
  return carga;
}
const estilo={version:8,sources:{osm:{type:'raster',tiles:['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],tileSize:256,maxzoom:19,attribution:'© OpenStreetMap'}},layers:[{id:'osm',type:'raster',source:'osm'}]};

// Dirección legible a partir del resultado del buscador: vía, número y distrito.
function direccionDe(r){
  const a=r?.address||{};
  const via=a.road||a.pedestrian||a.residential||a.neighbourhood||'';
  const num=a.house_number?` ${a.house_number}`:'';
  const distrito=a.city_district||a.suburb||a.town||a.city||'';
  const t=[`${via}${num}`.trim(),distrito,'Lima'].filter(Boolean).join(', ');
  return t.length>=8?t:(r?.display_name||'').split(',').slice(0,3).join(',').trim();
}

// Abre el selector. `inicial`: {direccion, punto:[lat,lng]}. Devuelve una promesa con {direccion, punto} o null si se cancela.
export function abrirMapaDireccion({inicial=null}={}){
  return new Promise(resolver=>{
    const dlg=document.createElement('dialog');dlg.className='hoja mapa-dir';
    dlg.innerHTML=`<header><h2>Ubicación de entrega</h2><button type="button" class="cerrar" data-x aria-label="Cerrar">✕</button></header>
      <div class="hoja-cuerpo">
        <form class="mapa-dir-buscar"><input name="q" type="search" placeholder="Busca tu dirección: Av. Nicolás Ayllón 2314, Ate" value="${esc(inicial?.direccion||'')}" aria-label="Dirección"><button class="boton chico" type="submit">Buscar</button></form>
        <ul class="mapa-dir-res" hidden></ul>
        <div class="mapa-dir-lienzo" style="height:340px;border-radius:8px;overflow:hidden;background:#e9eef5"></div>
        <p class="mapa-dir-ayuda">Haz clic en el mapa o arrastra el marcador hasta la puerta exacta.</p>
        <label class="field">Dirección que verá Transporte<input name="direccion" maxlength="160" value="${esc(inicial?.direccion||'')}"></label>
        <p class="mapa-dir-punto"></p>
        <p class="hoja-error" role="alert"></p>
      </div>
      <footer><button type="button" class="boton suave" data-x>Cancelar</button><button type="button" class="boton" data-ok>Usar esta ubicación</button></footer>`;
    document.body.append(dlg);dlg.showModal();
    const $=q=>dlg.querySelector(q),err=t=>{$('.hoja-error').textContent=t||'';};
    let punto=inicial?.punto?[...inicial.punto]:null,mapa=null,marca=null,lib=null;
    const pintarPunto=()=>{$('.mapa-dir-punto').innerHTML=punto?`Coordenadas ${punto[0].toFixed(6)}, ${punto[1].toFixed(6)} · <a href="${enlaceGoogle(punto)}" target="_blank" rel="noopener">Ver en Google Maps</a>`:'Aún no marcas un punto.';};
    const fijar=(p,{mover=true}={})=>{
      punto=p;pintarPunto();err('');
      if(!mapa)return;
      if(!marca){marca=new lib.Marker({draggable:true,color:'#1f6feb'}).setLngLat([p[1],p[0]]).addTo(mapa);marca.on('dragend',()=>{const l=marca.getLngLat();fijar([l.lat,l.lng],{mover:false});inversa();});}
      else marca.setLngLat([p[1],p[0]]);
      if(mover)mapa.flyTo({center:[p[1],p[0]],zoom:Math.max(mapa.getZoom(),16)});
    };
    async function inversa(){
      if(!punto)return;
      try{const r=await fetch(`${NOMINATIM}/reverse?format=jsonv2&addressdetails=1&lat=${punto[0]}&lon=${punto[1]}&accept-language=es`);const d=await r.json();const t=direccionDe(d);if(t)$('[name=direccion]').value=t;}catch{}
    }
    const cerrar=v=>{try{mapa?.remove();}catch{}dlg.close();dlg.remove();resolver(v);};
    dlg.addEventListener('click',e=>{
      if(e.target.closest('[data-x]'))return cerrar(null);
      const li=e.target.closest('[data-res]');
      if(li){const [la,ln]=li.dataset.res.split(',').map(Number);$('[name=direccion]').value=li.dataset.dir;$('.mapa-dir-res').hidden=true;fijar([la,ln]);return;}
      if(e.target.closest('[data-ok]')){
        const direccion=$('[name=direccion]').value.trim();
        if(!punto)return err('Marca el punto de entrega en el mapa.');
        if(!dentro(punto[0],punto[1]))return err('La ubicación debe estar en Lima Metropolitana o Callao.');
        if(direccion.length<8)return err('Escribe la dirección completa (calle, número y distrito).');
        return cerrar({direccion,punto:[Math.round(punto[0]*1e6)/1e6,Math.round(punto[1]*1e6)/1e6],mapa:enlaceGoogle(punto)});
      }
    });
    dlg.addEventListener('cancel',e=>{e.preventDefault();cerrar(null);});
    $('.mapa-dir-buscar').addEventListener('submit',async e=>{
      e.preventDefault();const q=$('[name=q]').value.trim();if(q.length<4)return err('Escribe al menos calle y distrito.');
      err('');const ul=$('.mapa-dir-res');ul.hidden=false;ul.innerHTML='<li>Buscando…</li>';
      try{
        const r=await fetch(`${NOMINATIM}/search?format=jsonv2&addressdetails=1&limit=5&countrycodes=pe&viewbox=-77.3,-11.5,-76.6,-12.6&bounded=1&accept-language=es&q=${encodeURIComponent(q)}`);
        const d=await r.json();
        ul.innerHTML=d.length?d.map(x=>`<li><button type="button" class="boton suave chico" data-res="${x.lat},${x.lon}" data-dir="${esc(direccionDe(x))}">${esc(x.display_name)}</button></li>`).join(''):'<li>No encontré esa dirección. Marca el punto directamente en el mapa.</li>';
      }catch{ul.innerHTML='<li>El buscador no responde. Marca el punto directamente en el mapa.</li>';}
    });
    pintarPunto();
    cargarMapLibre().then(L=>{
      lib=L;
      const c=punto||[-12.0464,-77.0428];
      mapa=new L.Map({container:$('.mapa-dir-lienzo'),style:estilo,center:[c[1],c[0]],zoom:punto?16:11,attributionControl:{compact:true}});
      mapa.addControl(new L.NavigationControl({showCompass:false}),'bottom-right');
      mapa.on('click',ev=>{fijar([ev.lngLat.lat,ev.lngLat.lng],{mover:false});inversa();});
      mapa.on('load',()=>{if(punto)fijar(punto,{mover:false});});
    }).catch(()=>{$('.mapa-dir-lienzo').innerHTML='<p style="padding:1rem">No se pudo cargar el mapa. Escribe la dirección completa en el chat.</p>';});
  });
}
