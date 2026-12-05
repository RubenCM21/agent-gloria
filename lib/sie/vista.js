// Lo que cada rol puede ver. El cliente solo recibe sus propios datos, sin márgenes, costos, stock ni otros clientes.
import {AGENTES,ROLES,suma,producto} from './base.js';
import {ESCENARIOS} from './maestro.js';
import {etapas,tareas,proximoHito} from './orquestador.js';
import {atp,capacidad,mrp} from './planeamiento.js';
import {indicadores,cumplimiento} from './gerencial.js';
import {indicadoresActivo,materialesPara} from './planta.js';
import {exposicion} from './finanzas.js';
import {cargaDe,vehiculoPara} from './logistica.js';
import {conBaseDeDatos} from './persistencia.js';

export const CLIENTE_DEMO='CLI-LA-001';
const catalogo=s=>s.productos.map(({id,corto,nombre,presentacion,precio,imagen})=>({id,corto,nombre,presentacion,precio,imagen}));

export function casoCliente(s,c){
  const q=c.cotizacion;
  const facturas=s.cxc.filter(f=>f.caso===c.id);
  return {
    id:c.id,estado:c.estado,fechaSolicitada:c.fechaSolicitada,pago:c.pago,lineas:c.lineas,
    cotizacion:q?{id:q.id,version:q.version,descuento:q.descuento,subtotal:q.subtotal,igv:q.igv,total:q.total,vigencia:q.vigencia,estado:q.estado,
      lineas:q.lineas.map(({producto,cajas,precio,neto,subtotal})=>({producto,cajas,precio,neto,subtotal}))}:null,
    opciones:(c.opciones||[]).filter(o=>o.aprobada).map(o=>({id:o.id,titulo:o.titulo,entregas:o.entregas.map(e=>({fecha:e.fecha,lineas:e.lineas.map(({producto,cajas})=>({producto,cajas}))}))})),
    enValidacion:(c.opciones||[]).some(o=>!o.aprobada),aceptacion:c.aceptacion?.opcion||null,
    pedido:c.pedido?{id:c.pedido.id,total:c.pedido.total}:null,
    entregas:(c.entregas||[]).map(e=>({n:e.n,fecha:e.fecha,estado:e.estado,lineas:e.lineas.map(({producto,cajas})=>({producto,cajas})),guia:e.guia?.id||null,
      recibidas:e.pod?suma(e.pod.lineas,l=>l.recibidas):null,detenida:!!e.bloqueada})),
    cambios:(c.cambios||[]).filter(x=>x.estado==='POR_CLIENTE').map(x=>({id:x.id,entrega:x.entrega,fechaActual:x.fechaActual,fechaNueva:x.fechaNueva,lineas:x.lineas.map(({producto,cajas})=>({producto,cajas}))})),
    facturas:facturas.map(f=>({id:f.id,total:f.total,saldo:f.saldo,vence:f.vence,estado:f.estado})),
    atenciones:(c.reclamos||[]).map(({id,estado,responsable,respuesta})=>({id,estado,responsable,respuesta:respuesta||null}))
  };
}

export function vista(s,rol){
  const comun={rol,roles:ROLES,hoy:s.hoy,d0:s.d0,escenario:s.escenario,escenarios:ESCENARIOS,persistente:conBaseDeDatos(),
    ia:{deepseek:!!process.env.DEEPSEEK_API_KEY,groq:!!process.env.GROQ_API_KEY},productos:catalogo(s),chat:s.chat.slice(-60)};
  if(rol==='cliente'){
    const cl=s.clientes.find(c=>c.id===CLIENTE_DEMO);
    const casos=s.casos.filter(c=>c.cliente===CLIENTE_DEMO);
    return {...comun,chat:comun.chat.map(({eventos,...m})=>m),soloCliente:true,cliente:{id:cl.id,nombre:cl.nombre,direccion:cl.direccion,ventana:cl.ventana},casos:casos.map(c=>casoCliente(s,c))};
  }
  const casos=s.casos.map(c=>({...c,etapas:etapas(s,c),cumplimiento:cumplimiento(s,c)}));
  const lista=tareas(s);
  const pendientes=s.aprobaciones.filter(a=>a.estado==='PENDIENTE');
  return {
    ...comun,soloCliente:false,
    agentes:AGENTES.map(a=>({...a,decisiones:pendientes.filter(p=>p.agente===a.id).length,tareas:lista.filter(t=>t.agente===a.id&&!t.bloqueo).length,
      eventos:s.eventos.filter(e=>e.agente===a.id).length})),
    clientes:s.clientes.map(c=>({...c,exposicion:exposicion(s,c.id)})),
    politicas:s.politicas,sistemas:s.sistemas,cola:s.cola,casos,tareas:lista,aprobaciones:pendientes,
    decididas:s.aprobaciones.filter(a=>a.estado!=='PENDIENTE').slice(-40).reverse(),eventos:s.eventos,proximoHito:proximoHito(s),
    disponibilidad:s.productos.map(p=>({producto:p.id,...atp(s,p.id,s.hoy)})),
    lotes:s.lotes,reservas:s.reservas.filter(r=>r.estado==='ACTIVA'),almacenes:s.almacenes,
    lineas:s.lineas,plan:s.plan.map(p=>({...p,capacidad:capacidad(s,p),materiales:materialesPara(s,p.producto,capacidad(s,p).efectiva)})),
    paradas:s.paradas,ordenesTrabajo:s.ordenesTrabajo,activos:s.activos.map(a=>({...a,indicadores:indicadoresActivo(a)})),
    materiales:mrp(s),compras:s.compras,proveedores:s.proveedores,
    vehiculos:s.vehiculos,envios:s.casos.flatMap(c=>(c.entregas||[]).filter(e=>e.estado!=='ANULADA').map(e=>{const carga=cargaDe(s,e.lineas),v=vehiculoPara(s,carga);return {caso:c.id,n:e.n,fecha:e.fecha,estado:e.estado,carga,vehiculo:e.guia?.vehiculo||v?.id||null};})),
    cxc:s.cxc,movimientos:s.movimientos,banco:s.banco,conciliaciones:s.conciliaciones.slice(-3),
    gerencial:indicadores(s),
    nombres:Object.fromEntries(s.productos.map(p=>[p.id,producto(s,p.id).corto]))
  };
}
