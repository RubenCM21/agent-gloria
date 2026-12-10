// Las escenas 3D viven fuera del HTML que se repinta cada pocos segundos: se crean una vez y se vuelven a colgar en su lugar.
const cargadores={
  wms:()=>import('./almacen3d.js').then(m=>m.crearAlmacen3D()),
  planta:()=>import('./planta3d.js').then(m=>m.crearPlanta3D()),
  proceso:()=>import('./proceso3d.js').then(m=>m.crearProceso3D()),
  maquinas:()=>import('./maquinas3d.js').then(m=>m.crearMaquinas3D()),
  tms:()=>import('./tms-mapa.js').then(m=>m.crearMapaTMS()),
  cam3d:()=>Promise.all([import('./camion3d.js'),import('./tms.js')]).then(([m,t])=>{
    const c=m.crearCamion3D();
    return {el:c.el,activar:c.activar,pausar:c.pausar,expandido:c.expandido,actualizar(v,S){const d=t.datosCamion(v,S);if(d)c.mostrar(d);}};
  })
};
const vivas={},cargando={};

export function montarEscenas(raiz,S){
  const presentes=new Set();
  for(const nodo of raiz.querySelectorAll('[data-escena]')){
    const clave=nodo.dataset.escena;presentes.add(clave);
    (async()=>{
      if(!vivas[clave]){cargando[clave]??=cargadores[clave]().then(i=>(vivas[clave]=i));await cargando[clave];}
      const i=vivas[clave];if(!nodo.isConnected)return;
      if(i.el.parentElement!==nodo&&!i.expandido?.())nodo.replaceChildren(i.el);
      i.actualizar(S.v,S);i.activar();
    })().catch(err=>{nodo.innerHTML='<p class="e3d-sin">No se pudo cargar la vista 3D.</p>';console.error(err);});
  }
  for(const [k,i] of Object.entries(vivas))if(!presentes.has(k))i.pausar();
}
export const escenaViva=clave=>vivas[clave]||null;
