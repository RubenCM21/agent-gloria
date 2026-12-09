// A4 WMS: paletas (unidades de manipulación con su HU), ubicaciones de rack y registro de cada movimiento.
// Los lotes siguen siendo la fuente del stock; las paletas se mantienen conciliadas con ellos después de cada operación,
// de modo que la suma de paletas de un lote es siempre igual a sus cajas. Cada diferencia deja un movimiento con su causa.
import {siguienteId,ZONAS_CALIDAD,suma,producto} from './base.js';

// Cajas por paleta (dato maestro razonable: UHT 1 L, lata evaporada 400 g, fresca refrigerada).
export const PALET={'PRD-001':60,'PRD-002':80,'PRD-003':40};
const capacidadPalet=p=>PALET[p]||60;
const PREFIJO={'ALM-HUA':'H','ALM-FRIO':'F','ALM-AQP':'A'};

// Distribución física de cada almacén (metros; x al este, z al sur). El cliente dibuja el 3D con estos números.
function distribucion(id){
  const g={
    'ALM-HUA':{nombre:'Huachipa',ancho:46,fondo:34,filas:['A','B','C','D'],bahias:12,paso:2.9,x0:7,z:{A:5,B:6.5,C:10.2,D:11.7},pasillos:[3.2,8.35,13.55],niveles:3,
      zonas:{RECEPCION:{x:2,z:22,w:14,d:10},INSP:{x:19,z:20,w:14,d:5.4},RET:{x:19,z:26,w:14,d:2.8},RECH:{x:19,z:29.4,w:14,d:2.8},DESPACHO:{x:35,z:22,w:9.5,d:10}}},
    'ALM-FRIO':{nombre:'Cámara fría',ancho:30,fondo:24,filas:['A','B'],bahias:8,paso:2.6,x0:5,z:{A:5,B:6.5},pasillos:[3.2,8.35],niveles:3,
      zonas:{RECEPCION:{x:2,z:14,w:9,d:8},INSP:{x:13,z:13,w:9,d:3.6},RET:{x:13,z:17,w:9,d:2.4},RECH:{x:13,z:19.6,w:9,d:2.4},DESPACHO:{x:23.5,z:14,w:5.5,d:8}}},
    'ALM-AQP':{nombre:'Arequipa',ancho:26,fondo:22,filas:['A'],bahias:6,paso:2.9,x0:5,z:{A:5},pasillos:[3],niveles:3,
      zonas:{RECEPCION:{x:2,z:12,w:8,d:8},INSP:{x:11,z:11.5,w:8,d:3.6},RET:{x:11,z:15.5,w:8,d:2},RECH:{x:11,z:17.8,w:8,d:2},DESPACHO:{x:20,z:12,w:5,d:8}}}
  }[id];
  return {id,prefijo:PREFIJO[id],...g};
}
export const distribuciones=s=>s.almacenes.map(a=>({...distribucion(a.id),nombre:a.nombre}));
const capacidadRack=d=>d.filas.length*d.bahias*d.niveles;

// Posiciones de rack en orden de llenado: nivel bajo primero, luego por bahía (cerca del muelle) y fila.
function posicionesRack(d){
  const l=[];
  for(let n=1;n<=d.niveles;n++)for(let b=1;b<=d.bahias;b++)for(const f of d.filas)l.push(`${d.prefijo}-${f}${String(b).padStart(2,'0')}-${n}`);
  return l;
}
const RACKS={};
const rack=id=>RACKS[id]||(RACKS[id]=posicionesRack(distribucion(id)));

function libre(w,almacen,zonaQ){
  const usadas=new Set(w.palets.filter(p=>p.almacen===almacen).map(p=>p.ubicacion));
  if(zonaQ){for(let i=1;;i++){const u=`${zonaQ}-${String(i).padStart(2,'0')}`;if(!usadas.has(u))return u;}}
  const u=rack(almacen).find(x=>!usadas.has(x));
  if(u)return u;
  for(let i=1;;i++){const p=`${PREFIJO[almacen]}-P${String(i).padStart(2,'0')}`;if(!usadas.has(p))return p;}   // piso de contingencia
}

const mover=(s,w,{tipo,p,desde,hacia,cajas,motivo,ref=null})=>{
  const id=siguienteId(s,'MOV',5);
  w.mov.push({id,n:w.mov.length+1,fecha:s.hoy,ts:Date.now(),tipo,hu:p.id,lote:p.lote,producto:p.producto,almacen:p.almacen,desde,hacia,cajas,motivo,ref});
};

// Marca la causa del próximo cambio de un lote (despacho, traslado) para que el movimiento quede bien descrito.
export function causaWMS(s,lote,causa){
  const w=s.wms||(s.wms={palets:[],mov:[],causas:{},iniciado:false});
  (w.causas||(w.causas={}))[lote]=causa;
}

export function sincronizarWMS(s){
  const w=s.wms||(s.wms={palets:[],mov:[],causas:{},iniciado:false});
  w.causas=w.causas||{};
  for(const l of s.lotes){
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
      w.palets=w.palets.filter(p=>p.cajas>0);
    }
    // Entradas: paletas completas y una última incompleta.
    if(total()<l.cajas){
      let falta=l.cajas-total();
      const cap=capacidadPalet(l.producto);
      const tipo=!w.iniciado?'APERTURA':causa?.tipo==='TRASLADO'||/-HUA$/.test(l.id)?'INGRESO':l.origen&&/^OP-/.test(l.origen)?'INGRESO':'AJUSTE';
      const motivo=!w.iniciado?'Saldo inicial':causa?.motivo||(/^OP-/.test(l.origen||'')?`Producción ${l.origen}`:/-HUA$/.test(l.id)?'Traslado desde Arequipa':`Ajuste de inventario del lote ${l.id}`);
      while(falta>0){
        const q=Math.min(cap,falta);
        const ub=libre(w,l.almacen,zonaQ);
        const p={id:siguienteId(s,'HU',6),lote:l.id,producto:l.producto,almacen:l.almacen,ubicacion:ub,cajas:q,ingreso:s.hoy};
        w.palets.push(p);
        mover(s,w,{tipo,p,desde:tipo==='APERTURA'?'—':/-HUA$/.test(l.id)?'EN TRÁNSITO':'RECEPCIÓN',hacia:ub,cajas:q,motivo,ref:causa?.ref||l.origen||null});
        falta-=q;
      }
    }
    // Reubicación por estado de calidad.
    for(const p of w.palets.filter(x=>x.lote===l.id)){
      const enQ=p.ubicacion.startsWith('Q-');
      if(zonaQ?!p.ubicacion.startsWith(zonaQ):enQ){
        const desde=p.ubicacion,hacia=libre(w,p.almacen,zonaQ);
        p.ubicacion=hacia;
        const h=l.historial?.at(-1);
        mover(s,w,{tipo:'REUBICAR',p,desde,hacia,cajas:p.cajas,motivo:h?.detalle||'Cambio de estado de calidad',ref:l.id});
      }
    }
    const primera=w.palets.filter(p=>p.lote===l.id&&!p.staging).sort((a,b)=>a.ubicacion.localeCompare(b.ubicacion))[0]||w.palets.find(p=>p.lote===l.id);
    l.ubicacion=zonaQ||primera?.ubicacion||l.ubicacion;
  }
  w.iniciado=true;
}

// Picking: la mercancía sale del rack hacia el muelle de despacho. Si la paleta se toma completa, se mueve ella; si se toma una parte,
// queda el resto en el rack y una paleta nueva (nueva HU) con lo recogido pasa al muelle. El stock del lote no cambia hasta el despacho.
export function pickear(s,{lote,cajas,ref,motivo}){
  const w=s.wms||(s.wms={palets:[],mov:[],causas:{},iniciado:false});
  const orden=w.palets.filter(p=>p.lote===lote&&!p.staging).sort((a,b)=>a.cajas-b.cajas||a.id.localeCompare(b.id));
  let falta=cajas;
  for(const p of orden){
    if(falta<=0)break;
    const q=Math.min(p.cajas,falta),destino=libre(w,p.almacen,'DSP');
    if(q===p.cajas){mover(s,w,{tipo:'PICKING',p,desde:p.ubicacion,hacia:destino,cajas:q,motivo,ref});p.ubicacion=destino;p.staging=ref;}
    else{
      const n={id:siguienteId(s,'HU',6),lote,producto:p.producto,almacen:p.almacen,ubicacion:destino,cajas:q,ingreso:p.ingreso,staging:ref};
      mover(s,w,{tipo:'PICKING',p:n,desde:p.ubicacion,hacia:destino,cajas:q,motivo,ref});
      p.cajas-=q;w.palets.push(n);
    }
    falta-=q;
  }
}
// Si la entrega se mueve o se cancela, lo que estaba en el muelle vuelve al rack.
export function devolverPicking(s,ref){
  const w=s.wms;if(!w)return;
  for(const p of w.palets.filter(x=>x.staging===ref)){
    const hacia=libre(w,p.almacen,null),desde=p.ubicacion;
    p.ubicacion=hacia;p.staging=null;
    mover(s,w,{tipo:'REUBICAR',p,desde,hacia,cajas:p.cajas,motivo:'La entrega cambió: la mercancía del muelle vuelve al rack',ref});
  }
}

// Ubicaciones desde donde se saca una cantidad de un lote, en el mismo orden en que el WMS descuenta las paletas.
export function ubicacionesPicking(s,lote,cajas){
  const orden=(s.wms?.palets||[]).filter(p=>p.lote===lote).sort((a,b)=>a.cajas-b.cajas||a.id.localeCompare(b.id));
  const sel=[];let falta=cajas;
  for(const p of orden){if(falta<=0)break;sel.push(p.ubicacion);falta-=p.cajas;}
  return sel.length>3?`${sel.slice(0,3).join(', ')} +${sel.length-3}`:sel.join(', ');
}

// Vista del WMS: ocupación, paletas con su estado y los últimos movimientos.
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
  const palets=w.palets.map(p=>{const l=lotes[p.lote];return {id:p.id,lote:p.lote,producto:p.producto,nombre:producto(s,p.producto).corto,almacen:p.almacen,ubicacion:p.ubicacion,cajas:p.cajas,
    capacidad:capacidadPalet(p.producto),estado:l.estado,vence:l.vence,reservado:reservado(l.id),fefo:fefo.has(l.id)&&l.estado==='LIBERADO',ingreso:p.ingreso,
    zona:p.ubicacion.startsWith('Q-INSP')?'INSP':p.ubicacion.startsWith('Q-RET')?'RET':p.ubicacion.startsWith('Q-RECH')?'RECH':p.ubicacion.startsWith('DSP-')?'DSP':/-P\d+$/.test(p.ubicacion)?'PISO':'RACK',staging:p.staging||null};});
  return {
    almacenes:distribuciones(s).map(d=>{
      const mios=palets.filter(p=>p.almacen===d.id),rackUsado=mios.filter(p=>!p.ubicacion.startsWith('Q-')&&!/-P\d+$/.test(p.ubicacion)).length;
      return {...d,paletas:mios.length,cajas:suma(mios,p=>p.cajas),ocupacion:Math.round(rackUsado/capacidadRack(d)*1000)/10,posiciones:capacidadRack(d)};
    }),
    hoy:s.hoy,palets,movimientos:w.mov.slice(-300).reverse(),totalMovimientos:w.mov.length
  };
}
