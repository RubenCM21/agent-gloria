// A2 · Modelo de decisión de Planeamiento (APS): crea y documenta órdenes de producción, calcula producción adicional (CTP) con la jerarquía
// de decisiones, maneja las propuestas PROP-OP de las cotizaciones y relaciona órdenes con pedidos (pegging).
// Todo es determinista: el modelo de lenguaje nunca inventa cantidades, capacidades ni fechas; cada decisión guarda sus alternativas.
import {sumarDias,siguienteHabil,suma,fd,producto,registrar,siguienteId,exigir,dinero,soles,ReglaError,activoDe} from './base.js';
import {PLANIFICACION,PERSONAL_CFG,EXTERNOS,RUTAS,RECETAS,recursoCfg} from './planta_cfg.js';
import {capacidad,fechasPlan,cobertura,reservadoEnPlan,ganchosPlan,balanceMateriales,atp,arranqueHoras} from './planeamiento.js';
import {apsEstado,AUTO_APS,proyeccion,planearHabitual,lineaLibre,demandaBase,analisisDemanda,ventasReales} from './aps_demanda.js';
import {personalDeLinea,cronograma} from './mes.js';
import {contratar} from './terceros.js';
import {proponerCompra} from './compras.js';
import {acopio,comprarLecheExterna} from './acopio.js';
import {absDe,absDeFecha,fechaDeAbs,hhmm,horaAbs,INICIO_TURNO} from './reloj.js';
import {CALIDAD_CFG} from './calidad_cfg.js';
import {revisarCompromisos} from './cambios.js';
import {CATALOGO,abrirIncidente} from './incidentes_wms.js';
import {crearCaso} from './orquestador.js';
import {aplicarChoqueDemanda} from './aps_demanda.js';

export {apsEstado,AUTO_APS,analisisDemanda,ventasReales};
const MAX_DIAS=30;
const siguienteDia=f=>siguienteHabil(sumarDias(f,1));
const manana=s=>siguienteDia(s.hoy);
const redondear=(n,m)=>Math.ceil(n/m)*m;
export const TIPOS_OP={HABITUAL:'Reposición habitual',ADICIONAL:'Adicional (pedido)',PEDIDO:'Pedido de cliente (reservada)',LIBRE:'Libre (para cualquier pedido)',EMERGENCIA:'Emergencia',RECUPERACION:'Recuperación'};

// ---------------------------------------------------------------- Órdenes de producción
export function crearOP(s,{producto:id,fecha,cantidad,tipo,justificacion,horas=PLANIFICACION.horasTurno,extraHoras=0,alternativas=[],propuesta=null,maquila=null,costo=null,restricciones=[],origen=null,causa=null,inicioAbs=null,fija=false,nueva24=false}){
  const A=apsEstado(s),p=producto(s,id);
  const n=++A.nOP,corto=p.linea.replace('L-','');
  const pl={id:`OP-${corto}-${n}`,producto:id,linea:p.linea,fecha,horas:maquila?0:horas,extraHoras:maquila?0:extraHoras,cantidad,comprometido:0,estado:'PROGRAMADO',lote:null,
    tipo,justificacion,alternativas,propuesta,restricciones,origen,causa,costoEstimado:dinero(costo??p.costo*cantidad),version:1,
    versiones:[{version:1,fecha:s.hoy,hora:hhmm(s.min),cambio:'Creación de la orden',por:AUTO_APS,detalle:justificacion}]};
  if(maquila)pl.maquila=maquila;
  if(inicioAbs!==null&&!maquila)pl.inicioAbs=inicioAbs;
  if(fija)pl.fija=true;
  if(nueva24)pl.nueva24=true;
  s.plan.push(pl);
  registrar(s,{agente:'A2',para:'A3',nivel:'ejecuta',actor:AUTO_APS,titulo:`${pl.id} (${TIPOS_OP[tipo]?.toLowerCase()||tipo}): ${cantidad} cajas de ${p.corto} el ${fd(s,fecha)}`,detalle:justificacion,
    regla:'PLA-10 Cada orden nace de una necesidad justificada y de una programación factible (capacidad, materiales, personal y mantenimiento).',
    datos:[['Tipo',TIPOS_OP[tipo]||tipo,'Planeamiento'],['Cantidad',cantidad,'Planeamiento'],['Fecha',fd(s,fecha),'Calendario'],...(extraHoras?[['Horas adicionales',`${extraHoras} h (14:00–22:00)`,'Turno adicional']]:[]),...(maquila?[['Proveedor',maquila.nombre,'Capacidad externa']]:[]),['Costo estimado',soles(pl.costoEstimado),'Cálculo']]});
  return pl;
}
// Toda modificación deja una versión nueva: nadie sobrescribe una orden sin dejar rastro.
export function modificarOP(s,pl,{cambio,detalle,campos={}}){
  Object.assign(pl,campos);pl.version=(pl.version||1)+1;
  (pl.versiones||(pl.versiones=[])).push({version:pl.version,fecha:s.hoy,hora:hhmm(s.min),cambio,por:AUTO_APS,detalle});
  return pl;
}

// Pedidos que se sirven con la orden y cantidad libre: una OP puede abastecer varios pedidos y un pedido varias OP.
export function pegging(s,pl){
  const filas=[];
  for(const r of s.reservas.filter(x=>x.estado==='ACTIVA'&&x.plan===pl.id)){
    const c=s.casos.find(x=>x.id===r.caso),e=c?.entregas?.find(x=>x.n===r.entrega);
    filas.push({caso:r.caso,pedido:c?.pedido?.id||null,cliente:c?s.clientes.find(k=>k.id===c.cliente)?.nombre:null,entrega:r.entrega,cajas:r.cajas,tipo:r.tipo,fecha:e?.fecha||c?.fechaSolicitada||null});
  }
  if(pl.comprometido>0)filas.push({caso:'PEDIDOS-PREVIOS',cliente:'Pedidos confirmados antes de esta orden',entrega:null,cajas:pl.comprometido,tipo:'FIRME',fecha:fechasPlan(s,pl).entrega});
  const cap=capacidad(s,pl);
  return {filas,comprometidas:suma(filas,f=>f.cajas),libre:Math.max(0,cap.libre),capacidad:cap.producible};
}

const textoFase=(c,id)=>c.etapas.find(e=>e.id===id);
// Documento completo de la orden (lo que muestra «Ver»). La pantalla principal solo muestra código, producto, cantidad, fechas, estado y avance.
export function documentoOP(s,id){
  const pl=s.plan.find(x=>x.id===id);exigir(pl,'Orden no encontrada.',{status:404});
  const p=producto(s,pl.producto),cap=capacidad(s,pl),fx=fechasPlan(s,pl),peg=pegging(s,pl),receta=RECETAS[pl.producto];
  const Q=pl.q??Math.min(cap.qPlan,cap.producible);
  const c=pl.maquila?null:cronograma(s,pl,{Q,paradaMin:pl.paradaMin??cap.horasParada*60});
  const mats=receta.componentes.map(b=>{
    const m=s.materiales.find(x=>x.id===b.material),req=Math.round(Q*b.porCaja*10)/10,camino=suma(s.compras.filter(o=>o.material===b.material&&['ENVIADA','PARCIAL'].includes(o.estado)),o=>o.cantidad-(o.aceptada||0));
    return {material:b.material,nombre:m?.nombre||b.material,unidad:m?.unidad,porCaja:b.porCaja,etapa:b.etapa||null,requerido:req,consumido:pl.consumido?.[b.material]||0,stock:m?.stock??null,enCamino:camino,cubierto:pl.maquila?true:(m?.stock||0)+camino>=req||b.material==='MAT-LECHE'};
  });
  const dependencias=[];
  const ot=s.ordenesTrabajo.find(o=>o.tipo==='CORRECTIVA'&&o.estado==='PROGRAMADA'&&((activoDe(s,o.activo)?.lineas||[])).includes(pl.linea));
  if(ot)dependencias.push(`Reparación ${ot.id} (${ot.activo}) abierta`);
  for(const m of mats.filter(x=>!x.cubierto))dependencias.push(`${m.nombre}: faltan ${Math.round((m.requerido-m.stock-m.enCamino)*10)/10} ${m.unidad||''}`);
  if(cap.limitante)dependencias.push(`Limita la cantidad: ${s.materiales.find(m=>m.id===cap.limitante)?.nombre||cap.limitante}`);
  return {id:pl.id,tipo:pl.tipo||'HABITUAL',tipoTexto:TIPOS_OP[pl.tipo||'HABITUAL'],producto:p.nombre,productoId:p.id,estado:pl.estado,version:pl.version||1,
    cantidad:{programada:pl.cantidad??cap.qPlan,producible:cap.producible,efectiva:Q,comprometida:peg.comprometidas,libre:peg.libre,producida:pl.producido??null},
    pedidos:peg.filas,justificacion:pl.justificacion||'Orden del plan inicial de la planta (reposición programada).',receta:{producto:p.nombre,presentacion:p.presentacion,componentes:receta.componentes.length},
    materiales:mats,lotesPrevistos:[`LT-${pl.id.slice(3)}`],
    ruta:pl.maquila?[`Fabricación externa · ${pl.maquila.nombre}`]:RUTAS[pl.linea].etapas.map(m=>`${m} ${recursoCfg(m).nombre}`),
    maquinas:pl.maquila?[]:RUTAS[pl.linea].etapas,trabajadores:pl.maquila?0:personalDeLinea(pl.linea),
    operaciones:c?c.etapas.map(e=>({maquina:e.id,nombre:e.nombre,entra:e.entra,sale:e.sale,fin:e.fin})):[],
    inicioAbs:c?c.inicio:absDeFecha(s,pl.fecha,INICIO_TURNO),finAbs:c?c.fin:(pl.maquila?absDeFecha(s,pl.fecha,INICIO_TURNO+(pl.maquila.movilizacionH+10)*60):null),
    horas:{turno:pl.horas,adicionales:pl.extraHoras||0,parada:cap.horasParada},
    liberacionCalidad:fx.liberacion,disponibilidadComercial:fx.entrega,costoEstimado:pl.costoEstimado??dinero(p.costo*(pl.cantidad??cap.qPlan)),
    restricciones:[...(pl.restricciones||[]),...(cap.horasParada?[`Parada descontada: ${cap.horasParada} h`]:[]),...(pl.maquila?[`Tarifa de ${pl.maquila.nombre} incluye materias primas, envases, mano de obra y transporte; no incluye el control de Calidad en planta.`]:[])],
    dependencias,alternativas:pl.alternativas||[],propuesta:pl.propuesta||null,incidencia:pl.incidencia||null,versiones:pl.versiones||[{version:1,fecha:s.d0,hora:'06:00',cambio:'Orden del plan inicial',por:AUTO_APS,detalle:'Carga inicial de la planta'}]};
}
// Lo que muestra «Más detalle»: por qué existe, qué necesidad cubre y qué alternativas se consideraron (breve).
export function detalleOP(s,id){
  const d=documentoOP(s,id);
  return {id,tipo:d.tipoTexto,porQue:d.justificacion,necesidad:d.pedidos.length?`Sirve a ${d.pedidos.map(x=>`${x.cajas} cajas de ${x.cliente||x.caso}`).join(', ')}.`:'Todavía no tiene pedidos asignados: es oferta futura libre.',
    libre:d.cantidad.libre,alternativas:d.alternativas.length?d.alternativas:[{nivel:'—',texto:'Orden del plan base: no se compararon alternativas.'}]};
}

// ---------------------------------------------------------------- Producción adicional (CTP)
const personalExtraOk=(t,fecha,linea)=>t.plan.filter(x=>x.estado==='PROGRAMADO'&&!x.maquila&&x.fecha===fecha&&(x.extraHoras||0)>0&&x.linea!==linea).reduce((n,x)=>n+personalDeLinea(x.linea),0)+personalDeLinea(linea)<=PERSONAL_CFG.turnoAdicional+EXTERNOS.operadores.capacidad;
const opTmp=(t,p,fecha,cantidad,extra=0)=>{const op={id:`TMP-${t.plan.length+1}`,producto:p.id,linea:p.linea,fecha,horas:PLANIFICACION.horasTurno,extraHoras:extra,cantidad,comprometido:0,estado:'PROGRAMADO',lote:null,tipo:'TMP'};t.plan.push(op);return op;};

// Completa lo que falta para producir `need` cajas en la orden de prueba: leche externa de emergencia o compras al proveedor (con su plazo).
// No toca el estado real: trabaja sobre una copia y devuelve lo que habría que contratar.
function completarMateriales(t,op,need){
  const compras=[],leche=[];
  for(let i=0;i<5;i++){
    const c=capacidad(t,op);
    const quiere=Math.min(need,c.efectiva);
    if(c.libre>=quiere)return {c,compras,leche,ok:c.libre>=need||c.efectiva<need,limitadaPorHoras:c.efectiva<need};
    const mat=c.limitante;if(!mat)return {c,compras,leche,ok:false};
    const m=t.materiales.find(x=>x.id===mat),porCaja=RECETAS[op.producto].componentes.find(b=>b.material===mat).porCaja,deficit=(quiere-c.porMaterial)*porCaja;
    if(mat==='MAT-LECHE'){
      const prov=t.proveedores.find(x=>x.id==='PRV-LEC-02');
      if(!prov||prov.estado!=='HABILITADO')return {c,compras,leche,ok:false,motivo:'No hay proveedor externo de leche habilitado'};
      const litros=Math.min(prov.capacidad,Math.max(500,Math.ceil(deficit/100)*100));
      const A=acopio(t),v={id:`VX-SIM-${A.viajes.length+1}`,fecha:op.fecha,litros,estado:'EN_RUTA',cisterna:'EXT-LEC',lotes:[],simulado:true};
      A.viajes.push(v);A.externas.push(v.id);
      leche.push({litros,fecha:op.fecha,costo:dinero(litros*1.7*(1+(prov.sobreprecio||0.18)))});
    }else{
      const eta=sumarDias(t.hoy,m.plazoDias);
      if(eta>=op.fecha)return {c,compras,leche,ok:false,motivo:`${m.nombre} llegaría el ${eta}, después de la fecha de la orden`};
      const q=Math.max(m.loteCompra,Math.ceil(deficit/m.loteCompra)*m.loteCompra);
      t.compras.push({id:`OC-SIM-${t.compras.length+1}`,material:mat,cantidad:q,eta,estado:'ENVIADA',aceptada:0,precio:m.precio,simulada:true});
      compras.push({material:mat,nombre:m.nombre,cantidad:q,eta,costo:dinero(q*m.precio),proveedor:m.proveedor});
    }
  }
  return {c:capacidad(t,op),compras,leche,ok:false};
}

function intentarInterno(s,p,cajas,modo,{fechaMax,min,max}){
  const t=structuredClone(s),acciones=[],minimo=PLANIFICACION.cantidadMinima[p.id]||0;
  let falta=cajas,motivo='No hay días de línea disponibles en el horizonte';
  for(let d=min;d<=max&&falta>0;d=siguienteDia(d)){
    const ent=fechasPlan(t,{fecha:d,producto:p.id}).entrega;
    if(fechaMax&&ent>fechaMax){motivo=`La liberación de Calidad no llega antes del ${fechaMax}`;break;}
    const existente=t.plan.find(x=>x.producto===p.id&&x.linea===p.linea&&x.fecha===d&&x.estado==='PROGRAMADO'&&!x.iniciada&&!x.maquila);
    if(existente){
      if(modo!=='AMPLIADO')continue;
      const extra0=existente.extraHoras||0;
      if(extra0>=PLANIFICACION.horasAdicionalMax||!personalExtraOk(t,d,p.linea)){motivo='Sin personal o ventana para el turno adicional';continue;}
      const antes=completarMateriales(t,existente,existente.cantidad||0).c.libre;let mejor=null;
      for(let h=0.5;extra0+h<=PLANIFICACION.horasAdicionalMax+1e-9;h+=0.5){
        existente.extraHoras=extra0+h;
        const r=completarMateriales(t,existente,(existente.cantidad||0)+falta),ganancia=r.c.libre-antes;
        if(ganancia>0)mejor={h,ganancia,r};
        if(ganancia>=falta)break;
      }
      if(!mejor){existente.extraHoras=extra0;continue;}
      existente.extraHoras=extra0+mejor.h;
      const take=Math.min(falta,mejor.ganancia);
      acciones.push({tipo:'AMPLIAR',plan:existente.id,producto:p.id,linea:p.linea,fecha:d,horas:mejor.h,extraHorasTotal:existente.extraHoras,cajas:take,entrega:ent,compras:mejor.r.compras,leche:mejor.r.leche,
        costo:dinero(mejor.h*95+220)});
      falta-=take;continue;
    }
    if(!lineaLibre(t,p.linea,d)){motivo='La línea está ocupada o en reparación';continue;}
    const objetivo=falta<minimo?minimo:falta,op=opTmp(t,p,d,objetivo,0);
    let r=completarMateriales(t,op,objetivo);
    if(modo==='AMPLIADO'&&r.c.libre<objetivo&&personalExtraOk(t,d,p.linea)){
      for(let h=0.5;h<=PLANIFICACION.horasAdicionalMax+1e-9;h+=0.5){
        op.extraHoras=h;r=completarMateriales(t,op,objetivo);
        if(r.c.libre>=objetivo)break;
      }
    }
    const libre=Math.floor(r.c.libre);
    if(libre<=0||(libre<Math.min(minimo,falta))){t.plan.pop();motivo=r.motivo||'Capacidad o materiales insuficientes ese día';continue;}
    op.cantidad=Math.min(objetivo,libre);
    const take=Math.min(falta,op.cantidad),horasExtra=op.extraHoras||0;
    acciones.push({tipo:'NUEVA',producto:p.id,linea:p.linea,fecha:d,cantidad:op.cantidad,cajas:take,extraHoras:horasExtra,entrega:ent,compras:r.compras,leche:r.leche,
      costo:dinero(op.cantidad*p.costo+horasExtra*95+(horasExtra?220:0))});
    falta-=take;
  }
  if(falta>0)return {ok:false,motivo};
  return {ok:true,acciones,entrega:acciones.map(a=>a.entrega).sort().at(-1)};
}

function intentarExterno(s,p,cajas,{fechaMax,min,max}){
  const prov=EXTERNOS.produccion.find(x=>x.producto===p.id);
  if(!prov)return {ok:false,motivo:'No hay proveedor externo compatible'};
  const acciones=[];let falta=cajas,motivo='La capacidad del proveedor no alcanza';
  for(let d=min;d<=max&&falta>0;d=siguienteDia(d)){
    const ocupado=suma(s.plan.filter(x=>x.maquila?.proveedor===prov.id&&x.fecha===d&&x.estado==='PROGRAMADO'),x=>x.maquila.cajas),libre=prov.capacidadDia-ocupado;
    const fin=absDeFecha(s,d,INICIO_TURNO+(prov.movilizacionH+10)*60),llegada=fechaDeAbs(s,fin);
    const ent=fechasPlan(s,{fecha:d,producto:p.id,maquila:{llegada}}).entrega;
    if(fechaMax&&ent>fechaMax){motivo='La fabricación externa más Calidad no llega a la fecha pedida';break;}
    if(libre<=0)continue;
    const take=Math.min(falta,libre);
    acciones.push({tipo:'MAQUILA',proveedor:prov.id,nombre:prov.nombre,producto:p.id,linea:p.linea,fecha:d,llegada,cajas:take,cantidad:take,movilizacionH:prov.movilizacionH,entrega:ent,costo:dinero(take*prov.tarifaCaja),tarifaCaja:prov.tarifaCaja,compras:[],leche:[]});
    falta-=take;
  }
  if(falta>0)return {ok:false,motivo};
  return {ok:true,acciones,entrega:acciones.map(a=>a.entrega).sort().at(-1)};
}

const NIVEL={ORDINARIO:{n:5,texto:'Producción adicional en turno ordinario (06:00–14:00)'},AMPLIADO:{n:6,texto:'Ampliación de horario (14:00–22:00) con personal habilitado'},EXTERNO:{n:8,texto:'Producción tercerizada con proveedor compatible'}};
// Intenta cubrir `cajas` con producción nueva: primero turno ordinario, luego ampliación de horario y por último fabricación externa.
// Si ninguna llega a `fechaMax`, devuelve la alternativa que entrega más temprano (nunca inventa una solución imposible).
// Plan de 24 h: cuando un pedido pasa del stock y de las OP libres, Planeamiento genera una OP NUEVA para ese pedido, con otra fecha: la primera línea libre
// después de las OP ya programadas (las de clientes y las libres no se tocan). Se reparte en varios días si un día no alcanza (tiempo o leche).
export const LECHE_TOPE_DIA=10900;   // ~ lo que el acopio puede traer (12 000 L) dividido entre su margen de 10 %
// Cuántas cajas de una OP tentativa permiten los insumos SIN quitar material a ninguna OP ya programada (ni a las partes ya elegidas de esta misma propuesta).
function insumosPara(s,{id,linea,fecha,ini,q,v,arr,previas=[]}){
  const tmp=(x,i)=>({id:`__CTP24_${i}__`,producto:id,linea,fecha:x.fecha,horas:Math.ceil((arr+x.q/v)*4)/4,extraHoras:0,cantidad:x.q,comprometido:0,estado:'PROGRAMADO',fija:true,inicioAbs:x.ini,lote:null});
  const base=previas.map((a,i)=>tmp({fecha:a.fecha,q:a.cantidad,ini:a.inicioAbs},i));
  const corto=bal=>s.plan.filter(x=>x.estado==='PROGRAMADO'&&!x.iniciada&&!x.maquila&&x.cantidad).filter(x=>{const m=bal.get(x.id);return m&&m.limitante&&m.limitante!=='MAT-LECHE'&&m.porMaterial<x.cantidad;}).map(x=>x.id);
  const n0=s.plan.length;
  try{
    s.plan.push(...base);
    const antes=new Set(corto(balanceMateriales(s)));
    const probar=k=>{const t=tmp({fecha,q:k,ini},'X');s.plan.push(t);const bal=balanceMateriales(s);s.plan.pop();
      const nuevos=corto(bal).filter(x=>!antes.has(x)&&!x.startsWith('__CTP24_')),m=bal.get(t.id);return {ok:!nuevos.length&&(m.porMaterial>=k||m.limitante==='MAT-LECHE'),m};};
    const r=probar(q);
    if(r.ok)return {porMaterial:q};
    // ¿Llega una compra a tiempo? (plazo del proveedor + 1 día de inspección)
    const comps=RECETAS[id].componentes.filter(c=>c.material!=='MAT-LECHE');
    const llega=comps.every(c=>{const mt=s.materiales.find(x=>x.id===c.material);return sumarDias(s.hoy,(mt?.plazoDias||5)+1)<=fecha;});
    if(llega){
      const compras=comps.map(c=>{const mt=s.materiales.find(x=>x.id===c.material),req=Math.ceil(q*c.porCaja),lote=mt.loteCompra||1,cant=Math.max(lote,Math.ceil(req/lote)*lote);
        return {material:mt.id,nombre:mt.nombre,cantidad:cant,eta:sumarDias(s.hoy,mt.plazoDias),costo:dinero(cant*mt.precio),proveedor:mt.proveedor};});
      return {porMaterial:0,comprable:true,compras};
    }
    let lo=0,hi=q;while(hi-lo>10){const mid=Math.floor((lo+hi)/20)*10;if(mid<=lo)break;if(probar(mid).ok)lo=mid;else hi=mid;}
    return {porMaterial:lo};
  }finally{s.plan.length=n0;}
}
function ctp24(s,id,cajas,{fechaMax=null,desde:dIni=null}={}){
  const p=producto(s,id),linea=p.linea,v=s.lineas.find(l=>l.id===linea).velocidad,lpc=RECETAS[id].componentes.find(c=>c.material==='MAT-LECHE').porCaja;
  const arr=arranqueHoras({linea}),inicioMin={'L-UHT':510,'L-FRE':525,'L-EVA':570}[linea]||510;
  // Se busca el primer día (desde mañana) en que la línea tenga tiempo después de sus OP ya programadas y quede leche en el tope del acopio.
  let d=siguienteDia(s.hoy);
  if(p.vidaMinPct&&fechaMax){const lim=sumarDias(fechaMax,Math.ceil(p.vidaUtil*p.vidaMinPct/100)-p.vidaUtil);if(lim>d)d=lim;}
  if(dIni&&dIni>d)d=dIni;
  const acciones=[];let falta=cajas;
  for(let k=0;k<MAX_DIAS&&falta>0;k++,d=sumarDias(d,1)){
    // La OP nueva va DESPUÉS de las OP ya programadas de esa línea ese día (no las mueve), con su limpieza CIP entre una y otra.
    const enLinea=s.plan.filter(x=>x.linea===linea&&x.fecha===d&&x.estado==='PROGRAMADO'&&!x.maquila);
    if(enLinea.some(x=>x.iniciada))continue;
    const cip=RUTAS[linea].cipMin,previas=[...enLinea.map(x=>({ini:x.inicioAbs??absDeFecha(s,d,INICIO_TURNO),horas:(x.horas||0)+(x.extraHoras||0)})),...acciones.filter(a=>a.fecha===d).map(a=>({ini:a.inicioAbs,horas:a.horas}))];
    const desde=previas.length?Math.max(...previas.map(x=>x.ini+x.horas*60))+cip+30:absDeFecha(s,d,inicioMin);
    const usados=s.plan.filter(x=>x.fecha===d&&x.estado==='PROGRAMADO').reduce((t,x)=>t+(x.cantidad||0)*(RECETAS[x.producto].componentes.find(c=>c.material==='MAT-LECHE').porCaja),0)+suma(acciones.filter(a=>a.fecha===d),a=>a.cantidad*lpc);
    // Un mantenimiento programado ese día en la línea también le quita horas a esta OP (así lo descuenta la planta al producir).
    const paradaH=s.paradas.filter(x=>x.linea===linea&&x.fecha===d&&x.estado!=='ANULADA').reduce((t,x)=>t+x.horas,0);
    const porLeche=Math.floor((LECHE_TOPE_DIA-usados)/lpc/10)*10,porTiempo=Math.floor(((absDeFecha(s,d,20*60)-desde)/60-arr-paradaH)*v/10)*10;   // termina a más tardar a las 20:00: el lote se libera antes de que cierre el almacén (22:00)
    let q=Math.min(falta,porLeche,porTiempo);
    if(q<10)continue;
    // Insumos (envases, cajas, etiquetas): la OP nueva no puede dejar sin material a las OP ya programadas. Si el día está más allá del plazo del
    // proveedor, se compra lo que falte; si no, la cantidad se recorta a lo que alcanza.
    const m=insumosPara(s,{id,linea,fecha:d,ini:desde,q,v,arr:arr+paradaH,previas:acciones});
    const compras=[];
    if(m.porMaterial<q){
      if(m.comprable){compras.push(...m.compras);}
      else q=Math.floor(m.porMaterial/10)*10;
    }
    if(q<10)continue;
    const ini=desde,horas=Math.ceil((arr+paradaH+q/v)*4)/4,ent=fechasPlan(s,{fecha:d,producto:id}).entrega;
    acciones.push({tipo:'NUEVA',producto:id,linea,fecha:d,inicioAbs:ini,horas,plan24:true,cantidad:q,cajas:q,extraHoras:0,entrega:ent,compras,leche:[],costo:dinero(q*p.costo+suma(compras,c=>c.costo))});
    falta-=q;
  }
  if(falta>0)return {ok:false,motivo:'No hay días de línea libres en el horizonte',descartadas:[],producto:id,cajas};
  const entrega=acciones.map(a=>a.entrega).sort().at(-1);
  // Perecible repartida en varios días: lo primero que se produce espera hasta la última parte; si así llegaría sin su vida útil mínima,
  // se produce todo más tarde (más cerca de la entrega).
  if(p.vidaMinPct){const lim=sumarDias(entrega,Math.ceil(p.vidaUtil*p.vidaMinPct/100)-p.vidaUtil);if(acciones[0].fecha<lim&&(!dIni||lim>dIni))return ctp24(s,id,cajas,{fechaMax,desde:lim});}
  return {ok:true,producto:id,cajas,modo:'ORDINARIO',nivel:5,nivelTexto:'OP nueva para el pedido, en el primer hueco de la línea después de las OP ya programadas',entrega,tardia:!!(fechaMax&&entrega>fechaMax),acciones,costo:dinero(suma(acciones,a=>a.costo)),descartadas:[],
    justificacion:`OP nueva: ${acciones.map(a=>`${a.cantidad} cajas el ${a.fecha} desde las ${hhmm(a.inicioAbs)}`).join(' + ')}; entrega desde el ${entrega}.`};
}
export function planearAdicional(s,id,cajas,{fechaMax=null,caso=null,pedido=false}={}){
  if(pedido&&s.plan24)return ctp24(s,id,cajas,{fechaMax});
  const p=producto(s,id),max=sumarDias(s.hoy,MAX_DIAS);
  // Perecible (fresca): no se produce tan temprano que llegue sin su vida útil mínima; se fabrica lo más cerca posible de la entrega.
  let min=manana(s);
  if(p.vidaMinPct&&fechaMax){const lim=sumarDias(fechaMax,Math.ceil(p.vidaUtil*p.vidaMinPct/100)-p.vidaUtil);if(lim>min)min=siguienteHabil(lim);}
  const buscar=lim=>{
    const descartadas=[],ok=[];
    const probar=modo=>modo==='EXTERNO'?intentarExterno(s,p,cajas,{fechaMax:lim,min,max}):intentarInterno(s,p,cajas,modo,{fechaMax:lim,min,max});
    if(lim){
      for(const modo of ['ORDINARIO','AMPLIADO','EXTERNO']){
        const r=probar(modo);
        if(r.ok){ok.push({...r,modo});break;}
        descartadas.push({nivel:NIVEL[modo].n,texto:NIVEL[modo].texto,motivo:r.motivo});
      }
      return {ok,descartadas};
    }
    // Sin una fecha que cumplir: se busca la fecha más cercana. Entre las opciones propias gana la que entrega primero (a igual fecha, la más simple); lo tercerizado va solo si nada propio alcanza.
    const propias=[];
    for(const modo of ['ORDINARIO','AMPLIADO']){
      const r=probar(modo);
      if(r.ok)propias.push({...r,modo});else descartadas.push({nivel:NIVEL[modo].n,texto:NIVEL[modo].texto,motivo:r.motivo});
    }
    if(propias.length){
      propias.sort((a,b)=>a.entrega.localeCompare(b.entrega)||NIVEL[a.modo].n-NIVEL[b.modo].n);
      for(const x of propias.slice(1))descartadas.push({nivel:NIVEL[x.modo].n,texto:NIVEL[x.modo].texto,motivo:`entregaría el ${x.entrega}, no antes`});
      ok.push(propias[0]);return {ok,descartadas};
    }
    const r=probar('EXTERNO');
    if(r.ok)ok.push({...r,modo:'EXTERNO'});else descartadas.push({nivel:NIVEL.EXTERNO.n,texto:NIVEL.EXTERNO.texto,motivo:r.motivo});
    return {ok,descartadas};
  };
  let b=buscar(fechaMax),tardia=false;
  if(!b.ok.length&&fechaMax){b=buscar(null);tardia=true;}
  if(!b.ok.length)return {ok:false,motivo:b.descartadas.map(d=>`${d.texto}: ${d.motivo}`).join(' · '),descartadas:b.descartadas,producto:id,cajas};
  const e=b.ok[0];
  const costo=dinero(suma(e.acciones,a=>a.costo)+suma(e.acciones.flatMap(a=>a.leche),l=>l.costo)+suma(e.acciones.flatMap(a=>a.compras),c=>c.costo));
  return {ok:true,producto:id,cajas,modo:e.modo,nivel:NIVEL[e.modo].n,nivelTexto:NIVEL[e.modo].texto,entrega:e.entrega,tardia,acciones:e.acciones,costo,descartadas:b.descartadas,
    justificacion:`${NIVEL[e.modo].texto}: ${e.acciones.map(a=>a.tipo==='MAQUILA'?`${a.cajas} cajas en ${a.nombre} el ${a.fecha}`:a.tipo==='AMPLIAR'?`${a.horas} h más en ${a.plan} el ${a.fecha}`:`${a.cantidad} cajas el ${a.fecha}${a.extraHoras?` con ${a.extraHoras} h adicionales`:''}`).join(' + ')}.`};
}

// ---------------------------------------------------------------- Aplicar un plan de producción adicional al estado real
// Crea las órdenes, contrata lo externo (horas extra, leche, fabricación tercerizada) y deja cada gasto en Finanzas con su causa.
export function aplicarPlan(s,plan,{tipo,caso=null,justificacion,causa=null,propuesta=null}){
  const ops=[];
  for(const a of plan.acciones){
    const p=producto(s,a.producto);
    for(const l of a.leche||[])try{comprarLecheExterna(s,{litros:l.litros,fecha:l.fecha,motivo:`Para ${p.corto.toLowerCase()} del ${fd(s,a.fecha)}`});}catch(e){if(!(e instanceof ReglaError))throw e;}
    for(const c of a.compras||[])try{proponerCompra(s,{material:c.material,cantidad:c.cantidad,complemento:!!a.plan24},{actor:'Agente de Abastecimiento'});}catch(e){if(!(e instanceof ReglaError))throw e;}
    const alternativas=(plan.descartadas||[]).map(d=>({nivel:d.nivel,texto:`${d.texto}: no se usó (${d.motivo})`})).concat([{nivel:plan.nivel,texto:`Elegida: ${plan.nivelTexto}`}]);
    if(a.tipo==='NUEVA'&&a.plan24){
      // Las partes de un mismo pedido que caen el mismo día en la misma línea se juntan en una sola OP (una sola corrida y una sola limpieza).
      const ex=s.plan.find(x=>x.nueva24&&x.estado==='PROGRAMADO'&&!x.iniciada&&x.producto===a.producto&&x.fecha===a.fecha&&caso&&x.casoNuevo===caso);
      if(ex){
        const q=ex.cantidad+a.cantidad,v=s.lineas.find(l=>l.id===ex.linea).velocidad,paradaH=s.paradas.filter(x=>x.linea===ex.linea&&x.fecha===ex.fecha&&x.estado!=='ANULADA').reduce((t,x)=>t+x.horas,0);
        modificarOP(s,ex,{cambio:`Se suman ${a.cantidad} cajas del mismo pedido`,detalle:justificacion,campos:{cantidad:q,horas:Math.ceil((arranqueHoras(ex)+paradaH+q/v)*4)/4,costoEstimado:dinero(q*p.costo)}});
        ops.push(ex.id);continue;
      }
    }
    if(a.tipo==='NUEVA'){
      const op=crearOP(s,{producto:a.producto,fecha:a.fecha,cantidad:a.cantidad,tipo:a.plan24?'PEDIDO':tipo,justificacion,extraHoras:a.extraHoras||0,alternativas,propuesta,causa,costo:a.costo,
        ...(a.plan24?{inicioAbs:a.inicioAbs,horas:a.horas,fija:true,nueva24:true}:{}),
        restricciones:[...(a.compras||[]).map(c=>`${c.nombre}: compra de ${c.cantidad} con llegada el ${c.eta}`),...(a.leche||[]).map(l=>`Leche externa de emergencia: ${l.litros} L`)]});
      if(a.plan24&&caso)op.casoNuevo=caso;
      if(a.extraHoras>0){contratar(s,{tarifa:'HORA_EXTRA',cantidad:a.extraHoras,caso,agente:'A2',motivo:`Turno adicional 14:00–22:00 de ${op.id}`});contratar(s,{tarifa:'ENCARGADO',cantidad:1,caso,agente:'A2',motivo:`Encargado del turno adicional de ${op.id}`});op.encargado='Encargado temporal (externo)';}
      ops.push(op.id);
    }else if(a.tipo==='AMPLIAR'){
      const pl=s.plan.find(x=>x.id===a.plan);
      modificarOP(s,pl,{cambio:`Ampliación de horario: +${a.horas} h (14:00–22:00)`,detalle:justificacion,campos:{extraHoras:a.extraHorasTotal}});
      contratar(s,{tarifa:'HORA_EXTRA',cantidad:a.horas,caso,agente:'A2',motivo:`Turno adicional de ${pl.id}`});
      if(!pl.encargado){contratar(s,{tarifa:'ENCARGADO',cantidad:1,caso,agente:'A2',motivo:`Encargado del turno adicional de ${pl.id}`});pl.encargado='Encargado temporal (externo)';}
      registrar(s,{agente:'A2',nivel:'ejecuta',actor:AUTO_APS,titulo:`${pl.id}: se amplía el horario ${a.horas} h`,detalle:justificacion,regla:'PLA-05 La jornada se amplía solo si hay personal habilitado y servicios; la velocidad de las máquinas no cambia.'});
      ops.push(pl.id);
    }else if(a.tipo==='MAQUILA'){
      const prov=EXTERNOS.produccion.find(x=>x.id===a.proveedor);
      const op=crearOP(s,{producto:a.producto,fecha:a.fecha,cantidad:a.cajas,tipo,justificacion,alternativas,propuesta,causa,costo:a.costo,maquila:{proveedor:prov.id,nombre:prov.nombre,cajas:a.cajas,tarifaCaja:prov.tarifaCaja,movilizacionH:prov.movilizacionH,llegada:a.llegada,calidad:prov.calidad}});
      const g=contratar(s,{tarifa:`MAQ_PRO_${a.producto}`,cantidad:a.cajas,caso,agente:'A3',motivo:`Fabricación externa de ${a.cajas} cajas de ${p.corto.toLowerCase()} (${prov.nombre})`});
      const A=apsEstado(s);A.maquilas.push({id:`MAQ-${String(A.maquilas.length+1).padStart(3,'0')}`,proveedor:prov.id,nombre:prov.nombre,op:op.id,cajas:a.cajas,costo:g.total,gasto:g.id,estado:'CONTRATADA',creada:s.hoy,fecha:a.fecha,llegada:a.llegada,causa:causa||justificacion});
      op.expediente=A.maquilas.at(-1).id;
      registrar(s,{agente:'A3',para:'A6',nivel:'ejecuta',actor:'Agente de Abastecimiento',titulo:`Contrata fabricación externa: ${a.cajas} cajas de ${p.corto} en ${prov.nombre}`,detalle:`Movilización ${prov.movilizacionH} h, tarifa ${soles(prov.tarifaCaja)} por caja (incluye materias primas, envases, mano de obra y transporte). El lote entra a cuarentena y pasa los controles de Calidad antes de despacharse.`,
        regla:'PLA-11 Una fabricación externa no es apta para despacho hasta superar los controles; Finanzas registra el compromiso.',datos:[['Proveedor',prov.nombre,'Capacidad externa'],['Capacidad diaria',`${prov.capacidadDia} cajas`,'Maestro'],['Costo',soles(g.total),'Tarifario']]});
      ops.push(op.id);
    }
  }
  return ops;
}

// ---------------------------------------------------------------- PROP-OP: propuestas internas durante la cotización
const slim=pr=>pr?{modo:pr.modo,nivel:pr.nivel,nivelTexto:pr.nivelTexto,entrega:pr.entrega,costo:pr.costo,justificacion:pr.justificacion,descartadas:pr.descartadas,
  acciones:pr.acciones.map(a=>({...a}))}:null;
function materialesDe(s,id,cajas){
  return RECETAS[id].componentes.map(b=>{
    const m=s.materiales.find(x=>x.id===b.material),req=Math.round(cajas*b.porCaja*10)/10;
    return {material:b.material,nombre:m?.nombre||b.material,unidad:m?.unidad,requerido:req,stock:m?.stock??0};
  });
}
ganchosPlan.ctp=(s,id,cajas,o)=>planearAdicional(s,id,cajas,{...o,pedido:true});
ganchosPlan.fechaLiberacion=(s,l)=>l.calidad?.evalAbs!=null?fechaDeAbs(s,l.calidad.evalAbs):null;
ganchosPlan.validarPlan=(s,pz,fecha)=>{
  const r=planearAdicional(s,pz.plan.producto,pz.cajas,{fechaMax:fecha,pedido:true});
  return r.ok&&!r.tardia?{ok:true,detalle:`${r.nivelTexto}; entrega desde el ${fd(s,r.entrega)}; costo estimado ${soles(r.costo)}`}:{ok:false,detalle:r.ok?`Solo llegaría el ${fd(s,r.entrega)}`:r.motivo};
};
ganchosPlan.registrarPropuesta=(s,{caso,entrega,producto:id,cajas,plan,fecha})=>{
  const A=apsEstado(s),p=producto(s,id),n=++A.nProp;
  const prop={id:`PROP-OP-${String(n).padStart(3,'0')}`,caso,entrega,producto:id,cajas,plan:slim(plan),estado:'PROPUESTA',creada:s.hoy,hora:hhmm(s.min),vence:sumarDias(s.hoy,s.politicas.reservaDias),fechaMax:fecha,
    fechaEntrega:plan?.entrega||null,costo:plan?.costo||0,materiales:materialesDe(s,id,cajas),historial:[{fecha:s.hoy,estado:'PROPUESTA',detalle:'Creada durante la cotización'}]};
  A.propuestas.push(prop);
  registrar(s,{caso,agente:'A2',para:'A1',nivel:'propone',actor:AUTO_APS,titulo:`${prop.id}: ${cajas} cajas de ${p.corto} con producción adicional`,detalle:`${plan?.justificacion||''} No se consume nada ni se compromete ninguna máquina hasta que el cliente acepte.`,
    regla:'PLA-12 La producción adicional que pide una cotización es solo una propuesta interna: no consume materiales, no compra, no contrata y no toca las OP confirmadas.',
    datos:[['Materiales',prop.materiales.map(m=>`${m.nombre}: ${m.requerido}`).join(' · '),'Receta'],['Entrega desde',fd(s,prop.fechaEntrega||fecha),'Calendario'],['Costo estimado',soles(prop.costo),'Cálculo'],['Vence',fd(s,prop.vence),'Política']]});
  return prop.id;
};
ganchosPlan.validarPropuesta=(s,id)=>{
  const A=apsEstado(s),prop=A.propuestas.find(x=>x.id===id);
  if(!prop||prop.estado==='CONVERTIDA')return {ok:true,detalle:'Ya es una orden firme'};
  if(prop.estado!=='PROPUESTA')return {ok:false,detalle:'La propuesta fue descartada'};
  const r=planearAdicional(s,prop.producto,prop.cajas,{fechaMax:prop.fechaMax,pedido:true});
  return r.ok&&!r.tardia?{ok:true,detalle:'Sigue siendo factible'}:{ok:false,detalle:r.ok?`Ya solo llegaría el ${fd(s,r.entrega)}`:`ya no es factible (${r.motivo})`};
};
ganchosPlan.descartarPropuestas=(s,casoId,motivo)=>{
  for(const pr of apsEstado(s).propuestas.filter(x=>x.caso===casoId&&x.estado==='PROPUESTA')){
    pr.estado='DESCARTADA';pr.descartada={fecha:s.hoy,motivo};pr.historial.push({fecha:s.hoy,estado:'DESCARTADA',detalle:motivo});
    if(/Se reemplaza|recalculada/.test(motivo))continue;   // recálculo interno: queda en el historial de propuestas, sin ruido en la bitácora
    registrar(s,{caso:casoId,agente:'A2',nivel:'ejecuta',actor:AUTO_APS,titulo:`${pr.id} descartada`,detalle:`${motivo}. Se retiran sus asignaciones tentativas; las órdenes de reposición existentes no se tocan y la propuesta queda en el historial.`,
      regla:'PLA-12 Si el cliente rechaza o la reserva vence, la propuesta se cancela sin afectar OP confirmadas.'});
  }
};
// Al confirmar el pedido: se revalidan las condiciones actuales; si siguen siendo factibles, la propuesta se vuelve OP firme (o aprovecha una OP que ya tiene cantidad libre).
ganchosPlan.firmarPropuestas=(s,casoId)=>{
  const A=apsEstado(s),c=s.casos.find(x=>x.id===casoId);
  for(const r of s.reservas.filter(x=>x.estado==='ACTIVA'&&x.caso===casoId&&x.prop)){
    const prop=A.propuestas.find(x=>x.id===r.prop);if(!prop||prop.estado!=='PROPUESTA')continue;
    const e=c?.entregas?.find(x=>x.n===r.entrega),fecha=e?.fecha||prop.fechaMax;
    // 1) ¿Alguna OP existente (por ejemplo la que se creó para otro pedido) ya tiene cantidad libre?
    const cob=cobertura(s,[{producto:r.producto,cajas:r.cajas}],fecha,'__PROP__')[0];
    if(cob&&cob.sinCobertura===0&&cob.futuro.every(f=>f.fecha<=fecha)&&cob.futuro.length){
      r.estado='LIBERADA';r.motivo=`${prop.id} cubierta con producción existente`;
      for(const f of cob.futuro)s.reservas.push({id:siguienteId(s,'RES'),caso:casoId,entrega:r.entrega,producto:r.producto,lote:null,plan:f.ref,prop:null,origenAlmacen:null,cajas:f.cajas,tipo:r.tipo,vence:r.vence,estado:'ACTIVA'});
      for(const pz of cob.piezasStock)s.reservas.push({id:siguienteId(s,'RES'),caso:casoId,entrega:r.entrega,producto:r.producto,lote:pz.ref,plan:null,prop:null,origenAlmacen:null,cajas:pz.cajas,tipo:r.tipo,vence:r.vence,estado:'ACTIVA'});
      prop.estado='CONVERTIDA';prop.ops=cob.futuro.map(f=>f.ref);prop.historial.push({fecha:s.hoy,estado:'CONVERTIDA',detalle:`Cubierta con ${prop.ops.join(', ')}`});
      continue;
    }
    const plan=planearAdicional(s,prop.producto,r.cajas,{fechaMax:fecha,caso:casoId,pedido:true});
    exigir(plan.ok&&!plan.tardia,`${prop.id} ya no es factible: ${plan.ok?`solo llegaría el ${fd(s,plan.entrega)}`:plan.motivo}.`,{regla:'La propuesta se revalida al confirmar el pedido'});
    const ops=aplicarPlan(s,plan,{tipo:'ADICIONAL',caso:casoId,justificacion:`Pedido ${casoId}: ${r.cajas} cajas de ${producto(s,r.producto).corto} sin stock ni producción libre. ${plan.justificacion}`,propuesta:prop.id});
    // La reserva se reparte entre las órdenes creadas, en el orden de sus fechas.
    r.estado='LIBERADA';r.motivo=`${prop.id} convertida en ${ops.join(', ')}`;
    let resto=r.cajas;
    ops.forEach((id,i)=>{const pl=s.plan.find(x=>x.id===id),n=i===ops.length-1?resto:Math.min(resto,plan.acciones[i]?.cajas||resto);
      if(n>0)s.reservas.push({id:siguienteId(s,'RES'),caso:casoId,entrega:r.entrega,producto:r.producto,lote:null,plan:pl.id,prop:null,origenAlmacen:null,cajas:n,tipo:r.tipo,vence:r.vence,estado:'ACTIVA'});resto-=n;});
    prop.estado='CONVERTIDA';prop.ops=ops;prop.historial.push({fecha:s.hoy,estado:'CONVERTIDA',detalle:`Orden firme ${ops.join(', ')}`});
    registrar(s,{caso:casoId,agente:'A2',para:'A1',nivel:'ejecuta',actor:AUTO_APS,titulo:`${prop.id} aceptada: ${ops.join(', ')} es orden firme`,detalle:'Se revalidaron capacidad, materiales y personal con los datos de hoy; las reservas y los compromisos quedan registrados juntos.',
      regla:'PLA-12 Si el cliente acepta y todo sigue siendo factible, la propuesta pasa a OP firme.'});
  }
};
ganchosPlan.crearHabitual=(s,{producto:id,cantidad,fechaIdeal,fechaMin,riesgo,objetivo,pronostico})=>{
  const A=apsEstado(s),p=producto(s,id);
  if(s.plan.some(x=>x.producto===id&&x.tipo==='HABITUAL'&&x.estado==='PROGRAMADO'&&!x.iniciada&&x.fecha>=fechaMin&&fechasPlan(s,x).entrega<=riesgo.fecha&&x.fecha<=fechaIdeal))return false;   // ya hay una reposición que llega a tiempo
  const t=structuredClone(s);
  const fechas=[];for(let d=fechaIdeal;d>=fechaMin;d=sumarDias(d,-1))fechas.push(d);
  for(let d=sumarDias(fechaIdeal,1);d<=sumarDias(fechaIdeal,5);d=sumarDias(d,1))fechas.push(d);
  for(const f of fechas){
    if(!lineaLibre(t,p.linea,f)||!esH(f))continue;
    const op=opTmp(t,p,f,cantidad,0),r=completarMateriales(t,op,cantidad);t.plan.pop();
    const libre=Math.floor(r.c.libre),minimo=PLANIFICACION.cantidadMinima[id]||0;
    if(libre<minimo)continue;
    const q=Math.min(cantidad,libre);
    const just=`Reposición de ${p.corto}: el inventario proyectado baja a ${riesgo.inventario} cajas el ${fd(s,riesgo.fecha)} (seguridad ${Math.ceil(pronostico.diaria*PLANIFICACION.stockSeguridadDias)} cajas, demanda ${pronostico.diaria} cajas/día — ${({ESTIMACION_ACADEMICA:'estimación académica',MIXTO:'pronóstico mixto',HISTORIAL_REAL:'historial real'})[pronostico.fuente]}). Objetivo de cobertura ${objetivo} cajas.`;
    const plan={ok:true,producto:id,cajas:q,modo:'ORDINARIO',nivel:5,nivelTexto:NIVEL.ORDINARIO.texto,entrega:fechasPlan(s,{fecha:f,producto:id}).entrega,tardia:false,
      acciones:[{tipo:'NUEVA',producto:id,linea:p.linea,fecha:f,cantidad:q,cajas:q,extraHoras:0,entrega:fechasPlan(s,{fecha:f,producto:id}).entrega,compras:r.compras,leche:r.leche,costo:dinero(q*p.costo)}],descartadas:[],costo:dinero(q*p.costo)};
    for(const id of aplicarPlan(s,plan,{tipo:'HABITUAL',justificacion:just})){const o=s.plan.find(x=>x.id===id);if(o)o.auto=true;}
    A.decisiones.push({tipo:'REPOSICION',producto:id,fecha:s.hoy,detalle:just});
    return true;
  }
  A.decisiones.push({tipo:'REPOSICION_NO_FACTIBLE',producto:id,fecha:s.hoy,detalle:`${p.corto}: hay riesgo de faltante el ${riesgo.fecha} pero no hay un día de línea con materiales y capacidad para ${cantidad} cajas.`});
  return false;
};
const esH=f=>siguienteHabil(f)===f;

export {planearHabitual,proyeccion,demandaBase,lineaLibre,balanceMateriales,reservadoEnPlan,textoFase,redondear,hhmm,absDe};

ganchosPlan.aplicarPlan=(s,plan,o)=>aplicarPlan(s,plan,o);

// ---------------------------------------------------------------- Reasignación inteligente (§29): backorder processing + pegging
// Un pedido que perdió su suministro puede quedarse con el stock reservado de otro pedido con entrega posterior, pero solo si ese otro pedido
// queda atendido por otro suministro que llega a tiempo, con las mismas condiciones comerciales. Se prueba entera sobre una copia y se confirma de una vez.
const CAUSA_RECHAZO={FECHA:'su entrega no es posterior',ESTADO:'su entrega ya está en preparación o salió',FUENTE:'el suministro no estará disponible a tiempo',REEMPLAZO:'no hay otro suministro que llegue antes de su fecha'};
ganchosPlan.reasignar=(s,{lineas,base,caso,entrega,prueba,causa})=>{
  const A=apsEstado(s),t=prueba();
  const cob0=cobertura(t,lineas,base,null,{cuarentena:true});
  const pend=cob0.map(x=>({producto:x.producto,falta:x.pedido-x.deStock-suma(x.futuro.filter(f=>f.fecha<=base),f=>f.cajas)})).filter(x=>x.falta>0);
  if(!pend.length)return null;
  const hechos=[],rechazos=[];
  const fuenteLista=(r)=>{
    if(r.lote){const l=t.lotes.find(z=>z.id===r.lote);return !!l&&l.estado==='LIBERADO'&&l.vence>base;}
    if(r.plan){const pl=t.plan.find(z=>z.id===r.plan);return !!pl&&pl.estado==='PROGRAMADO'&&fechasPlan(t,pl).entrega<=base;}
    return false;
  };
  for(const x of pend){
    let falta=x.falta;
    const donantes=t.reservas.filter(r=>r.estado==='ACTIVA'&&r.tipo==='FIRME'&&r.producto===x.producto&&r.caso!==caso.id&&(r.lote||r.plan)&&t.casos.some(k=>k.id===r.caso)).map(r=>{
      const k=t.casos.find(z=>z.id===r.caso),e=k.entregas?.find(z=>z.n===r.entrega);return {r,k,e};
    }).filter(d=>d.e).sort((a,b)=>b.e.fecha.localeCompare(a.e.fecha)||b.r.cajas-a.r.cajas);
    for(const d of donantes){
      if(falta<=0||hechos.length>=PLANIFICACION.maxLotesPorReasignacion)break;
      const motivoNo=d.e.fecha<=base?'FECHA':d.e.estado!=='PENDIENTE'?'ESTADO':!fuenteLista(d.r)?'FUENTE':null;
      if(motivoNo){rechazos.push({caso:d.k.id,entrega:d.e.n,motivo:CAUSA_RECHAZO[motivoNo]});continue;}
      const cantidad=Math.min(falta,d.r.cajas),respaldo={res:structuredClone(t.reservas),seq:{...t.seq}};
      const rt=t.reservas.find(y=>y.id===d.r.id);
      rt.cajas-=cantidad;if(rt.cajas<=0){rt.estado='LIBERADA';rt.motivo='Reasignada con reemplazo validado';}
      t.reservas.push({id:siguienteId(t,'RES'),caso:caso.id,entrega,producto:x.producto,lote:rt.lote,plan:rt.plan,origenAlmacen:rt.origenAlmacen||null,cajas:cantidad,tipo:'FIRME',vence:null,estado:'ACTIVA',desdePlan:rt.desdePlan||null,creada:s.hoy});
      const rep=cobertura(t,[{producto:x.producto,cajas:cantidad}],d.e.fecha,null,{cuarentena:true})[0];
      if(rep.sinCobertura>0||rep.futuro.some(f=>f.fecha>d.e.fecha)){
        t.reservas=respaldo.res;t.seq=respaldo.seq;rechazos.push({caso:d.k.id,entrega:d.e.n,motivo:CAUSA_RECHAZO.REEMPLAZO});continue;
      }
      const piezas=[...rep.piezasStock,...rep.futuro.map(({origen,ref,cajas})=>({origen,ref,cajas}))];
      for(const p of piezas)t.reservas.push({id:siguienteId(t,'RES'),caso:d.k.id,entrega:d.r.entrega,producto:x.producto,lote:p.origen==='STOCK'||p.origen==='CUARENTENA'?p.ref:null,plan:p.origen==='PRODUCCION'?p.ref:null,
        origenAlmacen:p.origen==='TRANSFERENCIA'?p.ref:null,cajas:p.cajas,tipo:'FIRME',vence:null,estado:'ACTIVA',desdePlan:p.origen==='CUARENTENA'?'CUARENTENA':null,creada:s.hoy});
      hechos.push({reserva:d.r.id,donante:d.k.id,cliente:s.clientes.find(k=>k.id===d.k.cliente)?.nombre||d.k.cliente,entrega:d.r.entrega,fechaDonante:d.e.fecha,producto:x.producto,cajas:cantidad,desde:d.r.lote||d.r.plan,reemplazo:piezas});
      falta-=cantidad;
    }
    if(falta>0){
      A.decisiones.push({tipo:'REASIGNACION_NO_FACTIBLE',producto:x.producto,fecha:s.hoy,caso:caso.id,detalle:`${producto(s,x.producto).corto}: faltarían ${falta} cajas; ${rechazos.length?`se descartaron ${rechazos.slice(0,4).map(r=>`${r.caso} (${r.motivo})`).join(', ')}`:'no hay pedidos con entrega posterior que cedan stock'}.`});
      return null;
    }
  }
  // Confirmación atómica: recién ahora se tocan las reservas reales.
  const id=`REA-${String(A.reasignaciones.length+1).padStart(3,'0')}`;
  for(const h of hechos){
    const r=s.reservas.find(y=>y.id===h.reserva);
    r.cajas-=h.cajas;if(r.cajas<=0){r.estado='LIBERADA';r.motivo=`Reasignada al caso ${caso.id} (${id}) con reemplazo validado`;}
    for(const p of h.reemplazo)s.reservas.push({id:siguienteId(s,'RES'),caso:h.donante,entrega:h.entrega,producto:h.producto,lote:p.origen==='STOCK'||p.origen==='CUARENTENA'?p.ref:null,plan:p.origen==='PRODUCCION'?p.ref:null,
      origenAlmacen:p.origen==='TRANSFERENCIA'?p.ref:null,cajas:p.cajas,tipo:'FIRME',vence:null,estado:'ACTIVA',desdePlan:p.origen==='CUARENTENA'?'CUARENTENA':null,creada:s.hoy,reasignacion:id});
  }
  const total=suma(hechos,h=>h.cajas);
  A.reasignaciones.push({id,fecha:s.hoy,hora:hhmm(s.min),beneficiario:caso.id,entrega,causa,cajas:total,costo:0,
    movimientos:hechos.map(h=>({donante:h.donante,cliente:h.cliente,entrega:h.entrega,fechaDonante:h.fechaDonante,producto:h.producto,cajas:h.cajas,reservaAnterior:h.desde,reemplazo:h.reemplazo.map(p=>`${p.cajas} de ${p.ref}`)})),
    rechazadas:rechazos.slice(0,6),
    justificacion:`${caso.id} necesitaba ${total} cajas antes que los pedidos a los que se les quitó el suministro; cada uno conserva su fecha con otro suministro verificado.`});
  for(const h of hechos){
    registrar(s,{caso:h.donante,agente:'A2',para:'A1',nivel:'ejecuta',actor:AUTO_APS,titulo:`${id}: ${h.cajas} cajas de su entrega ${h.entrega} cambian de origen sin cambiar la fecha`,
      detalle:`Su suministro anterior (${h.desde}) pasa a ${caso.id}; ahora se atiende con ${h.reemplazo.map(p=>`${p.cajas} de ${p.ref}`).join(' + ')} antes del ${fd(s,h.fechaDonante)}. Mismas condiciones comerciales.`,
      regla:'PLA-13 Se reasigna un suministro reservado solo si su dueño original queda atendido, a tiempo y sin cambiar sus condiciones.',
      datos:[['Reserva anterior',h.desde,'Reservas'],['Nuevo suministro',h.reemplazo.map(p=>p.ref).join(', '),'Reservas'],['Costo',soles(0),'Cálculo']]});
  }
  registrar(s,{caso:caso.id,agente:'A2',para:'A1',nivel:'ejecuta',actor:AUTO_APS,titulo:`${id}: recibe ${total} cajas reasignadas de ${hechos.length} pedido(s) con entrega posterior`,detalle:`${causa}. Ningún otro cliente se ve afectado: cada reserva anterior se liberó recién cuando su reemplazo quedó validado.`,
    regla:'PLA-13 Las reservas se modifican de forma atómica: no se libera la anterior hasta validar el reemplazo.',datos:hechos.map(h=>[`Desde ${h.donante}`,`${h.cajas} cajas (entrega del ${fd(s,h.fechaDonante)})`,'Pegging'])});
  return {id,cajas:total,hechos};
};

// ---------------------------------------------------------------- Falla de máquina: los 12 pasos de §31
// Se abre el registro cuando se detecta la falla (con una estimación inicial de recuperación) y se cierra con lo que Planeamiento decidió.
// Vuelve a calcularse cuando cambia algo: el diagnóstico de Mantenimiento, la llegada de repuestos o la liberación sanitaria de Calidad.
const PASOS=['Recibir máquina, OP, avance y cantidades','Consultar a Calidad lotes y restricciones','Consultar a Mantenimiento el diagnóstico','Identificar OP actuales y futuras afectadas','Conservar las operaciones ya ejecutadas','Calcular el faltante real',
  'Reprogramar las operaciones pendientes','Evaluar máquinas alternativas','Evaluar agrupar o ampliar OP','Evaluar horarios adicionales','Evaluar alquiler o tercerización','Actualizar fechas y compromisos internos'];
export const PASOS_FALLA=PASOS;
const opsDeLinea=(s,a)=>s.plan.filter(x=>(a.lineas||[]).includes(x.linea)&&!x.maquila);
ganchosPlan.abrirFalla=(s,{activo:a,ot,horas,causa,gravedad,fechaInicio=null})=>{
  const A=apsEstado(s);
  const previa=A.incidencias.find(x=>x.tipo==='FALLA_MAQUINA'&&x.activo===a.id&&x.ot===(ot||null)&&x.estado==='ABIERTA');
  if(previa)return previa;
  const n=++A.nInc,ahora=absDe(s);
  const afectadas=opsDeLinea(s,a).filter(x=>x.estado==='PROGRAMADO'||x.estado==='INTERRUMPIDA').map(x=>x.id);
  const inicio=fechaInicio&&fechaInicio>s.hoy?absDeFecha(s,fechaInicio,INICIO_TURNO):ahora;
  const inc={id:`INC-${String(n).padStart(3,'0')}`,tipo:'FALLA_MAQUINA',estado:'ABIERTA',activo:a.id,maquina:a.nombre,ot:ot||null,causa,gravedad,detectada:{fecha:s.hoy,hora:hhmm(s.min)},inicioAbs:inicio,fecha:fechaDeAbs(s,inicio),hora:hhmm(inicio),
    opInterrumpida:null,avance:null,incompleto:null,lotesBloqueados:[],afectadas,horasEstimadas:horas,
    recuperacion:{estimadaHoras:horas,estimadaHasta:inicio+horas*60+CALIDAD_MIN(),fuente:'Estimación inicial (aún sin diagnóstico confirmado)'},
    antes:Object.fromEntries(s.plan.map(x=>[x.id,{v:x.version||1}])),opsAntes:s.plan.map(x=>x.id),recalculos:[],pasos:[]};
  inc.pasos=[
    {n:1,estado:'PENDIENTE',detalle:`${a.nombre}: la falla empieza el ${fd(s,inc.fecha)} a las ${inc.hora}; Producción informará el avance de la OP en curso`},
    {n:2,estado:'PENDIENTE',detalle:'Calidad informará los lotes de esa máquina que siguen sin decidirse'},
    {n:3,estado:'ESTIMADO',detalle:`${gravedad||'—'} · reparación estimada ${horas} h; la máquina vuelve tras limpieza, pruebas y liberación sanitaria (${horaAbs(s,inicio+horas*60+CALIDAD_MIN())})`},
    {n:4,estado:'HECHO',detalle:afectadas.length?afectadas.join(', '):'Ninguna orden usa esa máquina en el horizonte'},
    {n:5,estado:'PENDIENTE',detalle:'Se conservará lo ya ejecutado cuando la falla ocurra'}];
  A.incidencias.push(inc);
  return inc;
};
// Cuando la falla ocurre de verdad llegan los datos de Producción (OP interrumpida, cantidades) y de Calidad (lotes): se actualizan los pasos 1, 2 y 5.
ganchosPlan.actualizarFalla=(s,incId,{interrumpida,lotes})=>{
  const A=apsEstado(s),inc=A.incidencias.find(x=>x.id===incId);if(!inc)return;
  const pl=interrumpida?s.plan.find(x=>x.id===interrumpida):null,set=(n,estado,detalle)=>{const p=inc.pasos.find(x=>x.n===n);if(p){p.estado=estado;p.detalle=detalle;}};
  inc.opInterrumpida=interrumpida||null;inc.avance=pl?.incompleto?.avance??null;inc.lotesBloqueados=lotes||[];
  inc.incompleto=pl?.incompleto?{cajas:pl.incompleto.cajas,enProceso:pl.incompleto.enProceso,faltan:pl.incompleto.faltan}:null;
  set(1,'HECHO',`${inc.maquina}${interrumpida?`, ${interrumpida} al ${inc.avance??0} %`:', sin orden en curso'}${inc.incompleto?` · ${inc.incompleto.cajas} cajas terminadas y ${inc.incompleto.enProceso} en proceso`:''}`);
  set(2,'HECHO',lotes?.length?`Lotes a inspección extraordinaria: ${lotes.join(', ')}`:'Sin lotes pendientes de esa máquina; los liberados conservan su estado');
  set(5,'HECHO',pl?.incompleto?`Se conservan los consumos y las ${pl.incompleto.cajas} cajas terminadas; la OP no se borra`:'No hay operaciones ejecutadas que perder');
  inc.recalculos.push({n:inc.recalculos.length+1,fecha:s.hoy,hora:hhmm(s.min),motivo:'La falla ocurrió: se recalcula con el avance real',detalle:interrumpida?`${interrumpida} al ${inc.avance??0} %`:'Sin orden en curso'});
};
const CALIDAD_MIN=()=>CALIDAD_CFG.limpiezaPruebasMin+CALIDAD_CFG.liberacionPostMantenimientoMin;
// Después de revisar compromisos se completan los pasos 6–12 con lo que realmente decidió el sistema.
ganchosPlan.cerrarFalla=(s,incId)=>{
  const A=apsEstado(s),inc=A.incidencias.find(x=>x.id===incId);if(!inc)return;
  const nuevas=s.plan.filter(x=>!inc.opsAntes.includes(x.id));
  const modificadas=s.plan.filter(x=>inc.opsAntes.includes(x.id)&&(x.version||1)>(inc.antes[x.id]?.v||1));
  const a=activoDe(s,inc.activo),afectadas=inc.afectadas.map(id=>s.plan.find(x=>x.id===id)).filter(Boolean);
  const cajasAfectadas=suma(afectadas.filter(x=>x.estado==='PROGRAMADO'),x=>Math.max(0,-capacidad(s,x).libre));
  const faltanteReal=Math.max(0,(inc.incompleto?.faltan||0)+cajasAfectadas);
  inc.faltanteReal=faltanteReal;
  const ext=nuevas.filter(x=>x.maquila),hor=[...nuevas.filter(x=>(x.extraHoras||0)>0&&!x.maquila),...modificadas.filter(x=>(x.extraHoras||0)>0)];
  const gastos=(s.contingencias||[]).filter(g=>g.fecha>=(inc.detectada?.fecha||s.hoy)&&g.motivo&&nuevas.concat(modificadas).some(x=>g.motivo.includes(x.id)));
  inc.costo=dinero(suma(gastos,g=>g.total));
  const set=(n,estado,detalle)=>{const p=inc.pasos.find(x=>x.n===n);if(p){p.estado=estado;p.detalle=detalle;}else inc.pasos.push({n,estado,detalle});};
  set(6,'HECHO',faltanteReal>0?`${faltanteReal} cajas de producción/compromiso en riesgo (las perdidas no se restituyen solas)`:'Sin faltante real: la capacidad restante cubre lo comprometido');
  set(7,afectadas.some(x=>x.estado==='PROGRAMADO')?'HECHO':'N/A',afectadas.filter(x=>x.estado==='PROGRAMADO').map(x=>`${x.id}: ${capacidad(s,x).efectiva} cajas de capacidad el ${fd(s,x.fecha)}`).join(' · ')||'No hay órdenes pendientes en esa línea');
  const alt=inc.activo?`${a?.nombre||inc.activo} no tiene máquina gemela en planta; el respaldo es técnico o por tercerización (maestro de capacidad externa)`:'';
  set(8,'EVALUADO',alt);
  set(9,nuevas.length||modificadas.length?'HECHO':'EVALUADO',[...modificadas.map(x=>`${x.id} ampliada/reprogramada (v${x.version})`),...nuevas.map(x=>`${x.id} creada (${TIPOS_OP[x.tipo]?.toLowerCase()||x.tipo})`)].join(' · ')||'Con las órdenes existentes alcanza; no se crearon nuevas');
  set(10,hor.length?'HECHO':'EVALUADO',hor.length?hor.map(x=>`${x.id}: +${x.extraHoras} h (14:00–22:00)`).join(' · '):'No hizo falta ampliar horarios o no hay personal habilitado');
  set(11,ext.length?'HECHO':'EVALUADO',ext.length?ext.map(x=>`${x.id}: ${x.maquila.cajas} cajas en ${x.maquila.nombre}`).join(' · '):'No hizo falta tercerizar');
  const desde=inc.detectada?.fecha||s.hoy;
  const cambiosCasos=[...new Set(s.eventos.filter(e=>e.caso&&e.fecha>=desde&&/sostuvo la promesa|quedó en riesgo|nueva fecha|reasignando suministro|lotes que se liberan/i.test(e.titulo)).map(e=>e.caso))];
  set(12,'HECHO',`Compromisos revisados${cambiosCasos.length?`: ${cambiosCasos.join(', ')}`:''}; costo adicional ${soles(inc.costo)}`);
  inc.opsNuevas=nuevas.map(x=>x.id);inc.opsModificadas=modificadas.map(x=>x.id);
  if(!inc.recalculos.some(r=>r.n===1))inc.recalculos.unshift({n:1,fecha:inc.detectada?.fecha||s.hoy,hora:inc.detectada?.hora||hhmm(s.min),motivo:'Detección de la falla (estimación inicial)',detalle:`Faltante real ${faltanteReal} cajas; ${nuevas.length} OP nuevas, ${modificadas.length} reprogramadas.`});
  inc.recalculos.forEach((r,i)=>r.n=i+1);
};
// Cada vez que Mantenimiento o Calidad confirman algo se vuelve a calcular y se deja constancia en la incidencia abierta de esa máquina.
ganchosPlan.recalcularFalla=(s,{activo,motivo,detalle})=>{
  const A=apsEstado(s),inc=A.incidencias.filter(x=>x.activo===activo&&x.estado==='ABIERTA').at(-1);if(!inc)return null;
  inc.recalculos.push({n:inc.recalculos.length+1,fecha:s.hoy,hora:hhmm(s.min),motivo,detalle:detalle||''});
  const p3=inc.pasos.find(x=>x.n===3);if(p3&&/Diagn/i.test(motivo)){p3.estado='HECHO';p3.detalle=`${detalle||motivo}`;}
  return inc;
};
ganchosPlan.cerrarIncidencia=(s,activo,motivo)=>{
  const A=apsEstado(s);
  for(const inc of A.incidencias.filter(x=>x.activo===activo&&x.estado==='ABIERTA')){
    inc.estado='RESUELTA';inc.cierre={fecha:s.hoy,hora:hhmm(s.min),motivo};
    inc.recalculos.push({n:inc.recalculos.length+1,fecha:s.hoy,hora:hhmm(s.min),motivo,detalle:'La máquina volvió a servicio; el programa se actualiza con la capacidad real'});
  }
};

// ---------------------------------------------------------------- Calendario de máquinas (Gantt por máquina y por línea)
// Cada máquina muestra, en una línea de tiempo común, producción por OP, preparación y arranque, limpieza CIP, mantenimiento (preventivo/correctivo),
// pruebas e inspección sanitaria, esperas e indisponibilidad. No se inventan intervalos: todos salen de los cronogramas y las órdenes de trabajo.
export function calendarioMaquinas(s,{desde=null,dias=4}={}){
  const ini=desde??absDeFecha(s,s.hoy,0),fin=ini+dias*1440,filas=[],balCal=balanceMateriales(s);
  const lim=(a,b)=>b>ini&&a<fin;
  const E=s.mes?.cip||[];
  for(const a of s.activos){
    const ls=a.lineas||(a.linea?[a.linea]:[]),barras=[];
    for(const pl of s.plan.filter(x=>!x.maquila&&['PROGRAMADO','TERMINADO','INTERRUMPIDA'].includes(x.estado)&&(ls.length===0?false:ls.includes(x.linea)))){
      if(pl.estado==='TERMINADO'&&pl.finReal!=null&&pl.finReal<ini)continue;
      const cap=pl.estado==='PROGRAMADO'?capacidad(s,pl,balCal):null,Q=pl.q??cap?.qPlan??pl.cantidad??0;
      const c=cronograma(s,pl,{Q:Math.max(0,Math.min(Q,pl.estado==='INTERRUMPIDA'?pl.incompleto?.planificadas??Q:Q)),paradaMin:pl.paradaMin??(cap?cap.horasParada*60:0)});
      const e=c.etapas.find(x=>x.id===a.id);if(!e)continue;
      const fin2=pl.estado==='INTERRUMPIDA'?(pl.finReal??e.fin):e.fin;
      if(!lim(e.entra,fin2))continue;
      if(pl.estado==='PROGRAMADO'&&c.paradaMin>0&&e.entra-c.paradaMin<e.entra&&lim(e.entra-c.paradaMin,e.entra)&&false)barras.push({tipo:'ESPERA'});
      barras.push({tipo:pl.estado==='INTERRUMPIDA'?'INTERRUMPIDA':'PRODUCCION',ini:Math.max(ini,e.entra),fin:Math.min(fin,fin2),op:pl.id,producto:pl.producto,estado:pl.estado,etiqueta:`${pl.id}`});
    }
    for(const cip of E.filter(x=>ls.includes(x.linea)&&x.estado!=='ANULADA'&&(a.id==='M16'||a.servicio)))if(lim(cip.ini,cip.fin))barras.push({tipo:'LIMPIEZA',ini:Math.max(ini,cip.ini),fin:Math.min(fin,cip.fin),etiqueta:cip.id,op:cip.orden});
    for(const ot of s.ordenesTrabajo.filter(o=>o.activo===a.id&&o.estado!=='CANCELADA')){
      const i0=ot.iniAbs??absDeFecha(s,ot.fecha,INICIO_TURNO),f0=ot.finAbs??i0+ot.horas*60;
      if(ot.tipo==='CORRECTIVA'&&ot.fases?.length){
        for(const f of ot.fases)if(lim(f.ini,f.fin))barras.push({tipo:'CORRECTIVO',fase:f.fase,ini:Math.max(ini,f.ini),fin:Math.min(fin,f.fin),etiqueta:ot.id,estado:ot.estado});
      }else if(lim(i0,f0))barras.push({tipo:ot.tipo==='PREVENTIVA'?'PREVENTIVO':'CORRECTIVO',ini:Math.max(ini,i0),fin:Math.min(fin,f0),etiqueta:ot.id,estado:ot.estado});
    }
    if(a.intervencion)for(const f of a.intervencion.fases)if(!['REPARACION','DIAGNOSTICO','ESPERA_RECURSOS','PRUEBAS_TECNICAS','MANTENIMIENTO','INSTALACION'].includes(f.fase)&&lim(f.ini,f.fin))barras.push({tipo:f.fase==='LIMPIEZA_PRUEBAS'?'PRUEBAS':'INSPECCION_SANITARIA',ini:Math.max(ini,f.ini),fin:Math.min(fin,f.fin),etiqueta:f.fase==='LIMPIEZA_PRUEBAS'?'Limpieza y pruebas':'Liberación sanitaria'});
    barras.sort((x,y)=>x.ini-y.ini);
    filas.push({id:a.id,nombre:a.nombre,lineas:ls,estado:estadoDe(s,a),barras});
  }
  return {desde:ini,hasta:fin,ahora:absDe(s),dias,filas,maquilas:s.plan.filter(x=>x.maquila&&x.estado!=='TERMINADO').map(x=>({op:x.id,proveedor:x.maquila.nombre,cajas:x.maquila.cajas,ini:absDeFecha(s,x.fecha,INICIO_TURNO),fin:absDeFecha(s,x.fecha,INICIO_TURNO)+(x.maquila.movilizacionH+10)*60}))};
}
ganchosPlan.calendarioMaquinas=calendarioMaquinas;
const estadoDe=(s,a)=>{const iv=a.intervencion;if(iv&&absDe(s)<iv.hasta)return 'INTERVENCION';const ls=a.lineas||[];return ls.length&&s.plan.some(p=>!p.maquila&&ls.includes(p.linea)&&p.iniciada&&p.estado==='PROGRAMADO')?'OPERANDO':'DISPONIBLE';};

// ---------------------------------------------------------------- Protección de lo ya comprometido
// Una orden con pedidos confirmados antes (comprometido) que pierde capacidad por una parada no puede dejar a esos clientes sin producto: Planeamiento primero reprograma la propia orden
// (ampliar su horario con personal habilitado) y, si no alcanza, programa una orden de recuperación solo por las cajas que realmente faltan.
ganchosPlan.protegerComprometidos=(s,causa)=>{
  const A=apsEstado(s);
  for(const pl of s.plan.filter(x=>x.estado==='PROGRAMADO'&&!x.iniciada&&!x.maquila&&(x.comprometido||0)>0).sort((a,b)=>a.fecha.localeCompare(b.fecha)||a.id.localeCompare(b.id))){
    const cap=capacidad(s,pl),deficit=pl.comprometido-cap.efectiva;
    if(deficit<=0){if(pl.protegido)delete pl.protegido;continue;}
    if(pl.protegido?.deficit===deficit)continue;
    pl.protegido={deficit,fecha:s.hoy};
    const p=producto(s,pl.producto);
    // 1) La misma orden, con horas adicionales.
    let plan=null;
    const t=structuredClone(s),tp=t.plan.find(x=>x.id===pl.id),extra0=pl.extraHoras||0;
    if(personalExtraOk(t,pl.fecha,pl.linea)){
      for(let h=0.5;extra0+h<=PLANIFICACION.horasAdicionalMax+1e-9;h+=0.5){
        tp.extraHoras=extra0+h;
        const r=completarMateriales(t,tp,pl.comprometido);
        if(r.c.efectiva>=pl.comprometido&&r.c.producible>=pl.comprometido){
          plan={ok:true,producto:pl.producto,cajas:deficit,modo:'AMPLIADO',nivel:6,nivelTexto:NIVEL.AMPLIADO.texto,entrega:fechasPlan(s,pl).entrega,tardia:false,descartadas:[{nivel:5,texto:NIVEL.ORDINARIO.texto,motivo:'La propia orden se puede reprogramar sin crear otra'}],
            acciones:[{tipo:'AMPLIAR',plan:pl.id,producto:pl.producto,linea:pl.linea,fecha:pl.fecha,horas:h,extraHorasTotal:extra0+h,cajas:deficit,entrega:fechasPlan(s,pl).entrega,compras:r.compras,leche:r.leche,costo:0}],costo:0,
            justificacion:`${NIVEL.AMPLIADO.texto}: ${h} h más en ${pl.id} el ${pl.fecha}.`};
          break;
        }
      }
    }
    // 2) Una orden de recuperación solo por lo que falta.
    if(!plan){const r=planearAdicional(s,pl.producto,deficit,{fechaMax:fechasPlan(s,pl).entrega});if(r.ok)plan=r;}
    if(!plan){
      A.decisiones.push({tipo:'COMPROMISO_SIN_RESPALDO',producto:pl.producto,fecha:s.hoy,detalle:`${pl.id}: ${deficit} cajas de pedidos confirmados quedan sin respaldo y no hay cómo producirlas.`});
      registrar(s,{agente:'A2',nivel:'alerta',actor:AUTO_APS,titulo:`${pl.id}: ${deficit} cajas comprometidas sin respaldo`,detalle:`${causa}. No hay horario, personal ni proveedor externo que las cubra; se informa a Comercial.`,regla:'PLA-14 Lo ya confirmado se protege antes que cualquier pedido nuevo.'});
      continue;
    }
    const antes=pl.version||1;
    const ops=aplicarPlan(s,plan,{tipo:'RECUPERACION',justificacion:`${causa}: ${pl.id} perdió capacidad y tiene ${pl.comprometido} cajas de pedidos confirmados. ${plan.justificacion}`,causa});
    if(plan.modo!=='AMPLIADO'){
      const nueva=s.plan.find(x=>x.id===ops[0]);
      if(nueva){const mover=Math.min(deficit,pl.comprometido);pl.comprometido-=mover;nueva.comprometido=(nueva.comprometido||0)+mover;modificarOP(s,pl,{cambio:`Pasan ${mover} cajas comprometidas a ${nueva.id}`,detalle:causa});}
    }
    A.decisiones.push({tipo:'PROTECCION_COMPROMISOS',producto:pl.producto,fecha:s.hoy,detalle:`${pl.id}: ${plan.justificacion}`,op:pl.id,version:antes});
    delete pl.protegido;
  }
};

// ---------------------------------------------------------------- Bloqueo de lote (§30)
// Cuando Calidad bloquea un lote, Planeamiento no espera al vencimiento de la entrega: identifica las cantidades y los pedidos, retira lo bloqueado del ATP y busca primero
// existencias libres, lotes por liberar, OP con cantidad libre y reasignaciones; solo si nada alcanza programa producción por lo que realmente falta.
const PASOS_BLOQUEO=['Identificar cantidades afectadas','Identificar pedidos relacionados','Retirar el suministro bloqueado del ATP','Consultar existencias libres','Consultar OP futuras','Evaluar reasignaciones','Calcular nueva producción','Evaluar horarios adicionales','Evaluar producción externa','Coordinar preparación y transporte'];
export const PASOS_BLOQUEO_LOTE=PASOS_BLOQUEO;
ganchosPlan.abrirBloqueo=(s,{lote:l,causa})=>{
  const A=apsEstado(s),n=++A.nInc,p=producto(s,l.producto);
  const mapa=new Map();
  for(const r of s.reservas.filter(x=>x.estado==='ACTIVA'&&x.lote===l.id)){
    const k=`${r.caso}:${r.entrega}`,c=s.casos.find(z=>z.id===r.caso),e=c?.entregas?.find(z=>z.n===r.entrega);
    const f=mapa.get(k)||{caso:r.caso,cliente:c?s.clientes.find(z=>z.id===c.cliente)?.nombre||c.cliente:'Pedidos previos',entrega:r.entrega??null,cajas:0,fecha:e?.fecha||null,estado:e?.estado||null};
    f.cajas+=r.cajas;mapa.set(k,f);
  }
  const inc={id:`INC-${String(n).padStart(3,'0')}`,tipo:'BLOQUEO_LOTE',estado:'ABIERTA',lote:l.id,producto:l.producto,cajas:l.cajas,causa,detectada:{fecha:s.hoy,hora:hhmm(s.min)},fecha:s.hoy,hora:hhmm(s.min),
    pedidos:[...mapa.values()],libreAlDetectar:atp(s,l.producto,s.hoy).disponible,opsLibres:(bl=>suma(s.plan.filter(x=>x.producto===l.producto&&x.estado==='PROGRAMADO'),x=>Math.max(0,capacidad(s,x,bl).libre)))(balanceMateriales(s)),
    opsAntes:s.plan.map(x=>x.id),antes:Object.fromEntries(s.plan.map(x=>[x.id,{v:x.version||1}])),reasigAntes:A.reasignaciones.length,recalculos:[],pasos:[]};
  A.incidencias.push(inc);
  return inc;
};
ganchosPlan.cerrarBloqueo=(s,incId)=>{
  const A=apsEstado(s),inc=A.incidencias.find(x=>x.id===incId);if(!inc)return;
  const p=producto(s,inc.producto),l=s.lotes.find(x=>x.id===inc.lote);
  const nuevas=s.plan.filter(x=>!inc.opsAntes.includes(x.id)),modificadas=s.plan.filter(x=>inc.opsAntes.includes(x.id)&&(x.version||1)>(inc.antes[x.id]?.v||1));
  const reas=A.reasignaciones.slice(inc.reasigAntes);
  const ext=nuevas.filter(x=>x.maquila),horas=[...nuevas.filter(x=>!x.maquila&&(x.extraHoras||0)>0),...modificadas.filter(x=>(x.extraHoras||0)>0)];
  const cajasPedidos=suma(inc.pedidos,x=>x.cajas);
  const nuevasCajas=suma(nuevas.filter(x=>!x.maquila),x=>x.cantidad||0)+suma(ext,x=>x.maquila.cajas);
  const abiertos=inc.pedidos.map(x=>s.casos.find(c=>c.id===x.caso)).filter(Boolean).flatMap(c=>(c.cambios||[]).filter(k=>['POR_CLIENTE','POR_PLANEAMIENTO'].includes(k.estado)).map(k=>`${c.id} (${k.id})`));
  inc.pasos=[
    {n:1,estado:'HECHO',detalle:`${inc.lote}: ${inc.cajas} cajas de ${p.corto}${l?` · estado ${l.estado}`:''}`},
    {n:2,estado:'HECHO',detalle:inc.pedidos.length?inc.pedidos.map(x=>`${x.caso}${x.entrega?` E${x.entrega}`:''} ${x.cajas} cajas`).join(' · '):'Ningún pedido tenía reservado ese lote'},
    {n:3,estado:'HECHO',detalle:'Un lote retenido o en inspección extraordinaria no cuenta como suministro firme'},
    {n:4,estado:'HECHO',detalle:`Había ${inc.libreAlDetectar} cajas libres y aptas de ${p.corto} al detectarlo`},
    {n:5,estado:'HECHO',detalle:`${inc.opsLibres} cajas libres en OP futuras de ${p.corto}`},
    {n:6,estado:reas.length?'HECHO':'EVALUADO',detalle:reas.length?reas.map(r=>`${r.id}: ${r.cajas} cajas de ${r.movimientos.length} pedido(s)`).join(' · '):'No hizo falta o no había pedidos posteriores que cedieran stock'},
    {n:7,estado:nuevas.length?'HECHO':'EVALUADO',detalle:nuevas.length?nuevas.map(x=>`${x.id} (${TIPOS_OP[x.tipo]?.toLowerCase()||x.tipo}): ${x.cantidad||x.maquila?.cajas} cajas`).join(' · '):`No se creó ninguna OP de reemplazo: ${cajasPedidos?'el stock y las OP existentes cubren lo afectado':'no había nada comprometido'}`},
    {n:8,estado:horas.length?'HECHO':'EVALUADO',detalle:horas.length?horas.map(x=>`${x.id}: +${x.extraHoras} h`).join(' · '):'No hizo falta ampliar horarios'},
    {n:9,estado:ext.length?'HECHO':'EVALUADO',detalle:ext.length?ext.map(x=>`${x.id}: ${x.maquila.cajas} cajas en ${x.maquila.nombre}`).join(' · '):'No hizo falta producción externa'},
    {n:10,estado:'HECHO',detalle:abiertos.length?`Se propone nueva fecha al cliente: ${abiertos.join(', ')}`:inc.pedidos.length?'Las entregas conservan su fecha y ventana; Almacén rehace la preparación con el nuevo origen':'Sin entregas que coordinar'}];
  inc.opsNuevas=nuevas.map(x=>x.id);inc.opsModificadas=modificadas.map(x=>x.id);inc.faltanteReal=Math.max(0,nuevasCajas);
  inc.estado=abiertos.length?'ABIERTA':'RESUELTA';inc.cierre=abiertos.length?null:{fecha:s.hoy,hora:hhmm(s.min),motivo:'Compromisos sostenidos'};
  inc.recalculos=[{n:1,fecha:inc.fecha,hora:inc.hora,motivo:'Bloqueo de Calidad',detalle:`${cajasPedidos} cajas de pedidos afectadas; ${nuevas.length} OP nuevas, ${reas.length} reasignaciones`}];
};

// ---------------------------------------------------------------- Cierre de día del Planeamiento
// Cada madrugada: se descartan las propuestas que vencieron sin aceptación y se revisa la reposición habitual (sin esperar a que el stock llegue a cero).
ganchosPlan.cambioDeDia=s=>{
  const A=apsEstado(s);
  for(const pr of A.propuestas.filter(x=>x.estado==='PROPUESTA'&&x.vence<s.hoy)){
    pr.estado='DESCARTADA';pr.descartada={fecha:s.hoy,motivo:'Venció sin que el cliente la aceptara'};pr.historial.push({fecha:s.hoy,estado:'DESCARTADA',detalle:'Venció sin que el cliente la aceptara'});
  }
  planearHabitual(s);
};

// ---------------------------------------------------------------- Acciones explícitas de Planeamiento
// Ampliar el horario de una orden programada (14:00–22:00): solo con personal habilitado ese día, sin aumentar la velocidad de las máquinas.
export function ampliarHorario(s,{orden,horas},{actor}={}){
  const pl=s.plan.find(x=>x.id===orden);
  exigir(pl,'Orden de producción no encontrada.',{status:404});
  exigir(pl.estado==='PROGRAMADO'&&!pl.iniciada&&!pl.maquila,'Solo se amplía el horario de una orden programada que todavía no empezó.');
  const h=Number(horas);exigir(Number.isFinite(h)&&h>=0.5&&h<=PLANIFICACION.horasAdicionalMax,`Las horas adicionales van de 0.5 a ${PLANIFICACION.horasAdicionalMax} h.`);
  const extra0=pl.extraHoras||0;
  exigir(extra0+h<=PLANIFICACION.horasAdicionalMax+1e-9,`${pl.id} ya tiene ${extra0} h adicionales; el máximo es ${PLANIFICACION.horasAdicionalMax} h (ventana 14:00–22:00).`,{regla:'PLA-05 La ventana adicional es de 14:00 a 22:00'});
  const t=structuredClone(s),tp=t.plan.find(x=>x.id===pl.id);
  exigir(personalExtraOk(t,pl.fecha,pl.linea),'No hay personal habilitado para otro turno adicional ese día: no se extiende la jornada de un trabajador inexistente.',{regla:'PLA-05 Sin personal real no hay horas adicionales'});
  tp.extraHoras=extra0+h;
  const antes=capacidad(s,pl).efectiva,r=completarMateriales(t,tp,Math.max(pl.cantidad||0,capacidad(t,tp).efectiva));
  const plan={ok:true,producto:pl.producto,cajas:capacidad(t,tp).efectiva-antes,modo:'AMPLIADO',nivel:6,nivelTexto:NIVEL.AMPLIADO.texto,entrega:fechasPlan(s,pl).entrega,tardia:false,descartadas:[],costo:0,
    acciones:[{tipo:'AMPLIAR',plan:pl.id,producto:pl.producto,linea:pl.linea,fecha:pl.fecha,horas:h,extraHorasTotal:extra0+h,cajas:capacidad(t,tp).efectiva-antes,entrega:fechasPlan(s,pl).entrega,compras:[],leche:[],costo:0}],
    justificacion:`${NIVEL.AMPLIADO.texto}: ${h} h más en ${pl.id} el ${pl.fecha}.`};
  aplicarPlan(s,plan,{tipo:'EMERGENCIA',justificacion:`Pedido de ${actor||'Planeamiento'}: ${plan.justificacion}`});
  return {orden:pl.id,horasAdicionales:pl.extraHoras,cajasMas:plan.cajas,efectiva:capacidad(s,pl).efectiva};
}
export function activarHabitual(s,{activo},{actor}={}){
  const A=apsEstado(s);A.habitual=activo===true||activo==='true'||activo===1||activo==='1';
  registrar(s,{agente:'A2',nivel:'ejecuta',actor:actor||AUTO_APS,titulo:`Reposición habitual ${A.habitual?'activada':'desactivada'}`,detalle:A.habitual?'Cada día Planeamiento revisa el inventario proyectado y programa la producción de reposición solo cuando hace falta.':'Planeamiento ya no programa reposición automática: solo atiende pedidos y emergencias.',
    regla:'PLA-01 La reposición habitual no espera a que el stock llegue a cero ni produce de más.'});
  if(A.habitual)planearHabitual(s);
  return {habitual:A.habitual};
}
export function planificarAhora(s,p,{actor}={}){
  const hecho=planearHabitual(s,{forzar:true});
  registrar(s,{agente:'A2',nivel:'ejecuta',actor:actor||AUTO_APS,titulo:hecho?'Planeamiento reprogramó la reposición':'Planeamiento revisó la reposición: no hace falta producir',detalle:'Se calculó el inventario proyectado con lo liberado, lo que se libera y lo programado.',regla:'PLA-01 La reposición habitual no espera a que el stock llegue a cero ni produce de más.'});
  return {creadas:hecho};
}

// ---------------------------------------------------------------- Simulaciones del Planeamiento (§37)
// Cada simulación entra por las funciones normales del negocio: nada se cambia sin una causa registrada.
export const SIMULACIONES_APS=[
  {id:'demanda',nombre:'Aumento súbito de la demanda',falta:()=>null,fn:(s,x)=>{
    const p=x.elige(s.productos),factor=x.elige([1.5,1.8,2,2.4]),dias=x.entre(5,10);
    aplicarChoqueDemanda(s,{producto:p.id,factor,dias,causa:`Campaña imprevista de ${p.corto.toLowerCase()} (simulación)`});
    const antes=s.plan.length;planearHabitual(s,{forzar:true});
    return {titulo:`La demanda de ${p.corto} sube ×${factor} por ${dias} días`,detalle:`Planeamiento recalcula el inventario proyectado y programa ${s.plan.length-antes} orden(es) de reposición si hace falta.`,ref:null,incidente:true,severidad:factor>=2?'alta':'media',magnitud:`×${factor}`};}},
  {id:'suministro',nombre:'Reducción del suministro de un insumo',falta:s=>s.compras.some(c=>c.estado==='ENVIADA'&&c.eta>s.hoy)?null:'No hay compras en camino',fn:(s,x)=>{
    const o=x.elige(s.compras.filter(c=>c.estado==='ENVIADA'&&c.eta>s.hoy)),m=s.materiales.find(k=>k.id===o.material),f=x.elige([0.5,0.6,0.7]),antes=o.cantidad;
    o.cantidad=Math.max(1,Math.round(o.cantidad*f/10)*10||1);
    registrar(s,{agente:'A3',para:'A2',nivel:'alerta',actor:'Simulación',titulo:`${o.proveedorNombre.replace(/ \(ficticio\)/,'')} reduce ${o.id}: ${antes} → ${o.cantidad} ${m.unidad}`,detalle:`${m.nombre}: el proveedor informa menos disponibilidad. Planeamiento recalcula materiales y capacidad.`,regla:'ABA-06 Un recorte del proveedor se refleja de inmediato en el balance de materiales.'});
    revisarCompromisos(s,`Reducción de ${o.id}`);
    return {titulo:`${o.id} se reduce a ${o.cantidad} ${m.unidad}`,detalle:`${m.nombre}. Abastecimiento repone y Planeamiento revisa lo comprometido.`,ref:{tipo:'compra',id:o.id},incidente:true,severidad:'media',magnitud:`${Math.round((1-f)*100)} %`};}},
  {id:'conflicto',nombre:'Conflicto de recursos: dos líneas piden turno adicional el mismo día',falta:s=>{const d=diaConflicto(s);return d?null:'No hay dos órdenes de líneas distintas el mismo día';},fn:(s,x)=>{
    const d=diaConflicto(s),[a,b]=d.ordenes,h=x.elige([2,3,4]),res=[];
    for(const o of [a,b])try{res.push(`${o.id}: +${ampliarHorario(s,{orden:o.id,horas:h},{actor:'Simulación'}).horasAdicionales} h`);}catch(e){if(!(e instanceof ReglaError))throw e;res.push(`${o.id}: rechazada (${e.message.replace(/\.$/,'')})`);}
    return {titulo:`Dos líneas piden ${h} h adicionales el ${fd(s,d.fecha)}`,detalle:res.join(' · '),ref:null,incidente:true,severidad:'media',magnitud:`${h} h × 2`};}},
  {id:'saturacion',nombre:'Saturación de almacenamiento',falta:s=>CATALOGO.find(t=>t.id==='ZONA_SATURADA').falta(s),fn:(s)=>{
    const r=abrirIncidente(s,'ZONA_SATURADA');if(!r.ok)throw new Error(r.mensaje);
    return {titulo:r.titulo,detalle:'La cuarentena se llena: Planeamiento retiene lo que termina hasta que haya lugar y Almacén libera espacio.',ref:{tipo:'incidente',id:r.id},incidente:true,severidad:'media',magnitud:'zona llena'};}},
  {id:'simultaneas',nombre:'Tres pedidos grandes llegan a la vez',falta:s=>s.clientes.some(c=>c.estado==='HABILITADO')?null:'No hay clientes habilitados',fn:(s,x)=>{
    const fecha=siguienteHabil(sumarDias(s.hoy,x.entre(5,8))),nombres=[];
    for(const p of [x.elige(s.productos),x.elige(s.productos),x.elige(s.productos)]){
      const cl=x.elige(s.clientes.filter(c=>c.estado==='HABILITADO')),cajas=x.entre(15,30)*10;
      const {caso}=crearCaso(s,{cliente:cl.id,lineas:[{producto:p.id,cajas}],fecha,pago:cl.linea?'CREDITO':'CONTADO',descuento:0,canal:'Simulación'});caso.simulado=true;
      nombres.push(`${cajas} de ${p.corto}`);
    }
    return {titulo:`Tres solicitudes para el ${fd(s,fecha)}: ${nombres.join(', ')}`,detalle:'Planeamiento atiende cada cotización con los mismos recursos: la primera que se confirme reserva primero y las demás se recalculan.',ref:null,incidente:true,severidad:'media',magnitud:'3 pedidos'};}}
];
function diaConflicto(s){
  const porDia=new Map();
  for(const p of s.plan.filter(x=>x.estado==='PROGRAMADO'&&!x.iniciada&&!x.maquila&&x.fecha>s.hoy&&x.fecha<=sumarDias(s.hoy,8))){const l=porDia.get(p.fecha)||[];l.push(p);porDia.set(p.fecha,l);}
  for(const [fecha,l] of [...porDia].sort((a,b)=>a[0].localeCompare(b[0]))){
    const lineas=new Set(l.map(x=>x.linea));if(lineas.size>=2){const o=[...lineas].slice(0,2).map(li=>l.find(x=>x.linea===li));return {fecha,ordenes:o};}
  }
  return null;
}
