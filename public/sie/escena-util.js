// Utilidades compartidas por las escenas 3D.
import * as THREE from '/vendor/three-sie.js';

export const esc=t=>String(t??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const hex=n=>`#${n.toString(16).padStart(6,'0')}`;

// Texto como sprite. Con `px` el tamaño es el del texto en píxeles de pantalla (usa `aPantalla` cada cuadro).
export function etiqueta(texto,{color='#1f2a44',tam=34,escala=0.032,fondo=null,sobre=false}={}){
  const c=document.createElement('canvas'),g=c.getContext('2d');
  const fuente=`700 ${tam}px Figtree, system-ui, sans-serif`;
  g.font=fuente;
  const w=Math.ceil(g.measureText(texto).width)+(fondo?28:16),h=tam+(fondo?20:16);
  c.width=w;c.height=h;g.font=fuente;
  if(fondo){g.fillStyle=fondo;g.beginPath();g.roundRect(0,0,w,h,h/2.6);g.fill();}
  g.fillStyle=color;g.textBaseline='middle';g.fillText(texto,fondo?14:8,h/2+1);
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=4;
  const s=new THREE.Sprite(new THREE.SpriteMaterial({map:t,transparent:true,depthWrite:false,depthTest:!sobre}));
  s.scale.set(w*escala,h*escala,1);s.userData.px=[w,h];s.userData.k=escala;s.renderOrder=sobre?10:1;
  return s;
}
