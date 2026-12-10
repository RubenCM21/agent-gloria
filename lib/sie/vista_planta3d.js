// Datos del gemelo 3D de la planta. Solo lee el estado: no decide nada ni cambia el reloj.
// Cada pieza viaja con su código y con las piezas con las que se relaciona (máquina ↔ insumo ↔ producto ↔ orden ↔ lote), para que la escena
// pueda mostrar la ficha de lo que se toca sin volver a consultar al servidor.
import {RECURSOS_CFG,RUTAS,RECETAS,ACOPIO,cuelloDeLinea} from './planta_cfg.js';
import {enEjecucion,vistaEjecucion,offsets} from './mes.js';
import {vistaAcopio} from './acopio.js';
import {absDe} from './reloj.js';

const FORMA={BOMBAS_FILTROS:'bomba',ESTANDARIZACION:'tanque',UHT_PAST:'intercambiador',PASTEURIZADOR:'intercambiador',LLENADORAS:'llenadora',EMPAQUETADORAS:'empaquetadora',
  EVAPORADORES:'torre',CERRADORAS:'llenadora',ESTERILIZADORES:'autoclave',REFRIGERACION:'frio',CIP:'cip',SERVICIOS:'caldera'};

export function vistaPlanta3D(s,{maquinas,a3}){
  const ahora=absDe(s),porId=new Map(maquinas.map(m=>[m.id,m]));
  const ejec=enEjecucion(s,ahora).map(p=>{const e=vistaEjecucion(s,p,ahora);return {op:p.id,producto:p.producto,linea:p.linea,progreso:e.progreso,terminadas:e.terminadas,Q:e.Q,etapas:e.etapas.map(x=>({id:x.id,estado:x.estado,procesadas:x.procesadas}))};});
  const enMarcha=new Map();for(const e of ejec)for(const x of e.etapas)if(x.estado==='PROCESANDO')enMarcha.set(x.id,e);
  const insumosPor=id=>Object.entries(RECETAS).flatMap(([prod,r])=>r.componentes.filter(c=>c.etapa===id).map(c=>({material:c.material,producto:prod,porCaja:c.porCaja,unidad:c.unidad})));
  const lineasDe=id=>Object.entries(RUTAS).filter(([,r])=>r.etapas.includes(id)||r.servicios.includes(id)).map(([l])=>l);
  const maq=RECURSOS_CFG.map(cfg=>{
    const act=s.activos.find(a=>(a.slot||a.id)===cfg.id),m=act?porId.get(act.id):null,ins=insumosPor(cfg.id),prox=s.ordenesTrabajo.filter(o=>o.activo===act?.id&&['PROGRAMADA','EN_CURSO','ABIERTA'].includes(o.estado)).slice(0,3).map(o=>({id:o.id,tipo:o.tipo,fecha:o.fecha}));
    const op=enMarcha.get(cfg.id);
    return {id:act?.id||cfg.id,slot:cfg.id,nombre:cfg.nombre,familia:cfg.familia,forma:FORMA[cfg.familia]||'caja',pos:cfg.pos,dim:cfg.dim,modo:cfg.modo,lineas:lineasDe(cfg.id),
      estado:m?.estado||'DISPONIBLE',detalle:m?.detalle||'',condicion:m?.condicion||null,disponibilidad:m?.indicadores?.disponibilidad??null,ot:m?.ot||null,proximas:prox,
      trabajando:op?{op:op.op,producto:op.producto,progreso:op.progreso}:null,
      insumos:[...new Map(ins.map(x=>[x.material,x])).values()].map(x=>x.material),productos:[...new Set(ins.map(x=>x.producto).concat(lineasDe(cfg.id).map(l=>RUTAS[l].producto)))],
      personal:cfg.personal??null};
  });
  const A=vistaAcopio(s);
  const tanques=ACOPIO.tanques.map(t=>{const v=A.tanques.find(x=>x.id===t.id)||{};return {id:t.id,nombre:t.nombre,capacidadL:t.capacidadL,litros:v.litros||0,pct:v.pct||0,temperatura:v.temperatura??4,pos:t.pos,lotes:(v.lotes||[]).map(l=>l.id).slice(0,4)};});
  const cisternas=A.cisternas.map(c=>({id:c.id,nombre:c.datos?.nombre||c.nombre||c.id,estado:c.estado,capacidadL:c.datos?.capacidadL||3000}));
  const viajes=A.viajes.map(v=>({id:v.id,cisterna:v.cisterna,estado:v.estado,litros:v.litros,progreso:v.progreso,centro:v.centro}));
  const insumos=(a3?.insumos||[]).map(i=>({id:i.id,nombre:i.nombre,unidad:i.unidad,stock:i.stock??i.disponible??0,alerta:i.alerta||null,
    etapas:[...new Set(Object.values(RECETAS).flatMap(r=>r.componentes.filter(c=>c.material===i.id).map(c=>c.etapa)))],
    productos:Object.entries(RECETAS).filter(([,r])=>r.componentes.some(c=>c.material===i.id)).map(([p])=>p)}));
  const productos=s.productos.map(p=>{
    const ls=s.lotes.filter(l=>l.producto===p.id&&l.cajas>0),por=e=>ls.filter(l=>l.estado===e).reduce((t,l)=>t+l.cajas,0);
    const reservadas=s.reservas.filter(r=>r.estado==='ACTIVA'&&ls.some(l=>l.id===r.lote)).reduce((t,r)=>t+r.cajas,0);
    return {id:p.id,nombre:p.nombre,corto:p.corto,linea:p.linea,liberado:por('LIBERADO'),inspeccion:por('EN_INSPECCION'),retenido:por('RETENIDO'),reservadas,
      lotes:ls.slice(-4).map(l=>({id:l.id,cajas:l.cajas,estado:l.estado,vence:l.vence})),receta:RECETAS[p.id].componentes.map(c=>({material:c.material,porCaja:c.porCaja,unidad:c.unidad,etapa:c.etapa}))};
  });
  const lineas=Object.entries(RUTAS).map(([id,r])=>{const cu=cuelloDeLinea(id);
    return {id,producto:r.producto,etapas:r.etapas,servicios:r.servicios,intermedios:r.intermedios||[],tiempos:offsets(id).map(o=>({id:o.id,entra:o.entra,sale:o.sale})),cuello:cu.maquina,cajasHora:cu.cajasHora};});
  return {maquinas:maq,tanques,cisternas,viajes,insumos,productos,lineas,ejecucion:ejec,hoy:s.hoy,abs:ahora};
}
