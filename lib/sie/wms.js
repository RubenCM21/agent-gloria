// A4 WMS: paletas (unidades de manipulación con su HU), ubicaciones de rack y registro de cada movimiento.
// Los lotes siguen siendo la fuente del stock; las paletas se mantienen conciliadas con ellos después de cada operación,
// de modo que la suma de paletas de un lote es siempre igual a sus cajas. Cada diferencia deja un movimiento con su causa.
import {siguienteId,ZONAS_CALIDAD,suma,producto} from './base.js';
import {distribucion,PREFIJO,capacidadZona} from '../../public/sie/geometria.js';
import {ALMACENES_ACTIVOS,lugarRack,lugarCuarentena,lugarBloqueo,lugarRecepcion,lugarMuelle,recibirLote,reubicarLote,programarMovimiento,wes} from './wes.js';
import {absDe} from './reloj.js';

// Cajas por paleta (dato maestro razonable: UHT 1 L, lata evaporada 400 g, fresca refrigerada).
export const PALET={'PRD-001':60,'PRD-002':80,'PRD-003':40};
const capacidadPalet=p=>PALET[p]||60;
export {distribucion};

// Solo opera Huachipa (almacén seco y cámara fría). Arequipa queda archivada: sus datos se conservan, pero no está disponible ni recibe traslados.
export const distribuciones=s=>s.almacenes.filter(a=>ALMACENES_ACTIVOS.includes(a.id)).map(a=>({...distribucion(a.id),nombre:a.nombre}));
const capacidadRack=d=>d.filas.length*d.bahias*d.niveles;

// Lugar de contingencia en el piso solo cuando no queda otra posición (queda registrado y a la vista como alerta).
function pisoLibre(w,almacen){
  const usadas=new Set(w.palets.filter(p=>p.almacen===almacen).flatMap(p=>[p.ubicacion,p.destino].filter(Boolean)));
  for(let i=1;;i++){const p=`${PREFIJO[almacen]}-P${String(i).padStart(2,'0')}`;if(!usadas.has(p))return p;}
}
function lugarPara(s,w,almacen,prod,zonaQ){
  const u=zonaQ==='Q-INSP'?lugarCuarentena(w,almacen):zonaQ==='Q-RET'?lugarBloqueo(w,almacen):zonaQ==='Q-RECH'?null:lugarRack(s,almacen,prod);
  return u||pisoLibre(w,almacen);
}

export const mover=(s,w,{tipo,p,desde,hacia,cajas,motivo,ref=null,tarea=null})=>{
  const id=siguienteId(s,'MOV',5);
  w.mov.push({id,n:w.mov.length+1,fecha:s.hoy,abs:absDe(s),ts:Date.now(),tipo,hu:p.id,lote:p.lote,producto:p.producto,almacen:p.almacen,desde,hacia,cajas,motivo,ref,tarea});
};

// Marca la causa del próximo cambio de un lote (despacho, traslado) para que el movimiento quede bien descrito.
export function causaWMS(s,lote,causa){
  const w=s.wms||(s.wms={palets:[],mov:[],causas:{},iniciado:false});
  (w.causas||(w.causas={}))[lote]=causa;
}

export function sincronizarWMS(s){
  const w=s.wms||(s.wms={palets:[],mov:[],causas:{},iniciado:false});
  w.causas=w.causas||{};wes(s);
  for(const l of s.lotes){
    if(!ALMACENES_ACTIVOS.includes(l.almacen))continue;            // Arequipa está archivada: no tiene paletas en el WMS
    const causa=w.causas[l.id]||null;delete w.causas[l.id];
    const zonaQ=ZONAS_CALIDAD[l.estado]||null;
    const total=()=>suma(w.palets.filter(p=>p.lote===l.id),p=>p.cajas);
    // Salidas: primero las paletas incompletas, luego las más antiguas.
    if(total()>l.cajas){
      let resto=total()-l.cajas;
      const delMuelle=p=>causa?.staging&&p.staging===causa.staging?0:1;
      const orden=w.palets.filter(p=>p.lote===l.id).sort((a,b)=>delMuelle(a)-delMuelle(b)||a.cajas-b.cajas||a.id.localeCompare(b.id));
      for(const p of orden){
        if(resto<=0)break;
        const q=Math.min(p.cajas,resto);
        const tipo=causa?.tipo==='SALIDA'?'SALIDA':causa?.tipo==='TRASLADO'?'TRASLADO':'AJUSTE';
        mover(s,w,{tipo,p,desde:p.ubicacion,hacia:tipo==='SALIDA'?'DESPACHO':tipo==='TRASLADO'?'EN TRÁNSITO':'AJUSTE',cajas:q,motivo:causa?.motivo||`Ajuste de inventario del lote ${l.id}`,ref:causa?.ref||null});
        p.cajas-=q;resto-=q;
      }
      for(const p of w.palets.filter(x=>x.cajas<=0&&x.tarea))for(const t of wes(s).tareas.filter(y=>y.paleta===p.id&&y.estado!=='COMPLETADA'))t.estado='CANCELADA';
      w.palets=w.palets.filter(p=>p.cajas>0);
    }
    // Entradas: paletas completas y una última incompleta. Lo que llega de producción entra por recepción y el WES lo lleva a cuarentena.
    if(total()<l.cajas){
      let falta=l.cajas-total();
      const cap=capacidadPalet(l.producto),nuevas=[];
      const porProduccion=l.fase==='RECEPCION';
      const tipo=!w.iniciado?'APERTURA':porProduccion||(l.origen&&/^OP-/.test(l.origen))?'INGRESO':'AJUSTE';
      const motivo=!w.iniciado?'Saldo inicial':causa?.motivo||(/^OP-/.test(l.origen||'')?`Producción ${l.origen}`:`Ajuste de inventario del lote ${l.id}`);
      while(falta>0){
        const q=Math.min(cap,falta);
        const ub=porProduccion&&w.iniciado?(lugarRecepcion(w,l.almacen)||pisoLibre(w,l.almacen)):lugarPara(s,w,l.almacen,l.producto,zonaQ);
        const p={id:siguienteId(s,'HU',6),lote:l.id,producto:l.producto,almacen:l.almacen,ubicacion:ub,cajas:q,ingreso:s.hoy,ingresoAbs:absDe(s)};
        w.palets.push(p);nuevas.push(p);
        mover(s,w,{tipo,p,desde:tipo==='APERTURA'?'—':'PRODUCCIÓN',hacia:ub,cajas:q,motivo,ref:causa?.ref||l.origen||null});
        falta-=q;
      }
      if(porProduccion&&w.iniciado)recibirLote(s,l,{pallets:nuevas});
    }
    // Si el estado de calidad cambió, el WES lleva cada paleta a la zona que le toca (con su recorrido y su tiempo).
    reubicarLote(s,l);
    const primera=w.palets.filter(p=>p.lote===l.id&&!p.staging).sort((a,b)=>a.ubicacion.localeCompare(b.ubicacion))[0]||w.palets.find(p=>p.lote===l.id);
    l.ubicacion=zonaQ||primera?.ubicacion||l.ubicacion;
  }
  reintentarCuarentena(s);
  w.iniciado=true;
}

// Paletas que quedaron en recepción porque la cuarentena estaba llena: se reintenta cuando se libera un lugar.
function reintentarCuarentena(s){
  const w=s.wms;
  for(const p of w.palets.filter(x=>x.ubicacion.startsWith('REC-')&&!x.tarea)){
    const l=s.lotes.find(x=>x.id===p.lote);if(!l||!['EN_INSPECCION'].includes(l.estado))continue;
    const q=lugarCuarentena(w,p.almacen);if(!q)break;
    programarMovimiento(s,p,{hacia:q,tipo:'RECEPCION_UBIC',ref:l.id,motivo:`Recepción del lote ${l.id}: a cuarentena`});
  }
}

// Picking: la mercancía sale del rack hacia el muelle de despacho. Si la paleta se toma completa, se mueve ella; si se toma una parte,
// queda el resto en el rack y una paleta nueva (nueva HU) con lo recogido pasa al muelle. El stock del lote no cambia hasta el despacho.
// Cada traslado es una tarea del WES con su operario, su montacargas y su recorrido; devuelve la hora (reloj) en que termina el último.
export function pickear(s,{lote,cajas,ref,motivo,minimo=null}){
  const w=s.wms||(s.wms={palets:[],mov:[],causas:{},iniciado:false});
  const orden=w.palets.filter(p=>p.lote===lote&&!p.staging&&!p.tarea).sort((a,b)=>a.cajas-b.cajas||a.id.localeCompare(b.id));
  let falta=cajas,fin=minimo??absDe(s);
  for(const p of orden){
    if(falta<=0)break;
    const q=Math.min(p.cajas,falta),destino=lugarMuelle(w,p.almacen)||pisoLibre(w,p.almacen);
    let mover_=p;
    if(q<p.cajas){
      // Extracción parcial: la paleta nueva nace en la misma posición y viaja al muelle; la original queda con el resto.
      mover_={id:siguienteId(s,'HU',6),lote,producto:p.producto,almacen:p.almacen,ubicacion:p.ubicacion,cajas:q,ingreso:p.ingreso,ingresoAbs:p.ingresoAbs,parcialDe:p.id};
      p.cajas-=q;w.palets.push(mover_);
    }
    mover_.staging=ref;
    const t=programarMovimiento(s,mover_,{hacia:destino,tipo:'PICKING',minimo,ref,motivo});
    if(t)fin=Math.max(fin,t.fin);else{mover(s,w,{tipo:'PICKING',p:mover_,desde:mover_.ubicacion,hacia:destino,cajas:q,motivo,ref});mover_.ubicacion=destino;}
    falta-=q;
  }
  return fin;
}
// Carga: cuando empieza, las paletas del muelle pasan a la puerta del camión (transpaleta, o montacargas si no hay).
export function cargarPaletas(s,ref,{minimo=null}={}){
  const w=s.wms;if(!w)return minimo??absDe(s);let fin=minimo??absDe(s);
  for(const p of w.palets.filter(x=>x.staging===ref&&!x.tarea&&zonaDe(x.ubicacion)==='DSP'&&x.ubicacion!=='DESPACHO')){
    const t=programarMovimiento(s,p,{hacia:'DESPACHO',tipo:'CARGA',minimo,ref,motivo:`Carga al camión (${ref})`,equipo:'TRANSPALETA'})||programarMovimiento(s,p,{hacia:'DESPACHO',tipo:'CARGA',minimo,ref,motivo:`Carga al camión (${ref})`});
    if(t)fin=Math.max(fin,t.fin);
  }
  return fin;
}
// Si la entrega se mueve o se cancela, lo que estaba en el muelle vuelve al rack.
export function devolverPicking(s,ref){
  const w=s.wms;if(!w)return;
  for(const p of w.palets.filter(x=>x.staging===ref)){
    for(const t of wes(s).tareas.filter(y=>y.paleta===p.id&&y.estado!=='COMPLETADA'))t.estado='CANCELADA';
    p.tarea=null;p.destino=null;
    const hacia=lugarRack(s,p.almacen,p.producto)||pisoLibre(w,p.almacen),desde=p.ubicacion;
    const t=programarMovimiento(s,p,{hacia,tipo:'UBICACION',ref,motivo:'La entrega cambió: la mercancía del muelle vuelve al rack'});
    p.staging=null;
    if(!t){p.ubicacion=hacia;mover(s,w,{tipo:'REUBICAR',p,desde,hacia,cajas:p.cajas,motivo:'La entrega cambió: la mercancía del muelle vuelve al rack',ref});}
  }
}

// Ubicaciones desde donde se saca una cantidad de un lote, en el mismo orden en que el WMS descuenta las paletas.
export function ubicacionesPicking(s,lote,cajas){
  const orden=(s.wms?.palets||[]).filter(p=>p.lote===lote).sort((a,b)=>a.cajas-b.cajas||a.id.localeCompare(b.id));
  const sel=[];let falta=cajas;
  for(const p of orden){if(falta<=0)break;sel.push(p.ubicacion);falta-=p.cajas;}
  return sel.length>3?`${sel.slice(0,3).join(', ')} +${sel.length-3}`:sel.join(', ');
}

// Zona física de una ubicación.
export const zonaDe=u=>u.startsWith('Q-INSP')?'INSP':u.startsWith('Q-RET')?'RET':u.startsWith('Q-RECH')?'RECH':u.startsWith('DSP-')||u==='DESPACHO'?'DSP':u.startsWith('REC-')||u==='RECEPCIÓN'?'REC':/-P\d+$/.test(u)?'PISO':'RACK';

// Vista del WMS: ocupación, paletas con su estado, inventario por producto y lote (con peso y volumen) y los últimos movimientos.
export function vistaWMS(s){
  const w=s.wms||{palets:[],mov:[]};
  const reservado=id=>suma(s.reservas.filter(r=>r.estado==='ACTIVA'&&r.lote===id),r=>r.cajas);
  // FEFO: por almacén y producto, el lote liberado que vence primero es el que debe salir primero.
  const fefo=new Set();
  for(const a of s.almacenes)for(const p of s.productos){
    const l=s.lotes.filter(x=>x.almacen===a.id&&x.producto===p.id&&x.estado==='LIBERADO'&&x.cajas>0).sort((x,y)=>x.vence.localeCompare(y.vence))[0];
    if(l)fefo.add(l.id);
  }
  const lotes=Object.fromEntries(s.lotes.map(l=>[l.id,l]));
  const activos=new Set(ALMACENES_ACTIVOS);
  const palets=w.palets.filter(p=>activos.has(p.almacen)).map(p=>{const l=lotes[p.lote],pr=producto(s,p.producto);return {id:p.id,lote:p.lote,producto:p.producto,nombre:pr.corto,almacen:p.almacen,ubicacion:p.ubicacion,cajas:p.cajas,
    capacidad:capacidadPalet(p.producto),estado:l.estado,fase:l.fase||null,vence:l.vence,reservado:reservado(l.id),fefo:fefo.has(l.id)&&l.estado==='LIBERADO',ingreso:p.ingreso,
    zona:zonaDe(p.ubicacion),staging:p.staging||null,destino:p.destino||null,tarea:p.tarea||null,kg:Math.round(p.cajas*pr.kg*10)/10,m3:Math.round(p.cajas*pr.m3*1000)/1000};});
  const dist=distribuciones(s);
  return {
    almacenes:dist.map(d=>{
      const mios=palets.filter(p=>p.almacen===d.id),rackUsado=mios.filter(p=>p.zona==='RACK').length;
      return {...d,paletas:mios.length,cajas:suma(mios,p=>p.cajas),ocupacion:Math.round(rackUsado/capacidadRack(d)*1000)/10,posiciones:capacidadRack(d),
        zonasCap:Object.fromEntries(Object.keys(d.zonas).map(z=>[z,capacidadZona(d,z)]))};
    }),
    hoy:s.hoy,palets,movimientos:w.mov.slice(-300).reverse(),totalMovimientos:w.mov.length
  };
}
