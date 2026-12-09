// Simulación con semilla: cada agente puede recibir un hecho aleatorio pero reproducible (misma semilla y mismo estado, mismo hecho).
// El hecho entra por las mismas funciones que usa el negocio, así que las reglas, los controles y la bitácora lo tratan como cualquier otro.
import {registrar,pedirAprobacion,siguienteId,exigir,ReglaError,sumarDias,siguienteHabil,esHabil,soles,fd,dinero,AGENTES} from './base.js';
import {registrarParada,decidirLote} from './planta.js';
import {recibirCompra} from './compras.js';
import {conteo,incidenteRuta} from './logistica.js';
import {abonoSinIdentificar,registrarFacturaProveedor} from './finanzas.js';
import {crearCaso} from './orquestador.js';

const ACTOR='Simulación';
const mulberry=a=>()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};
const semillaBase=(s,n)=>{let h=2166136261;for(const c of `${s.escenario}|${s.d0}|${n}`)h=Math.imul(h^c.charCodeAt(0),16777619);return h>>>0;};
const azar=r=>({r,entre:(a,b)=>a+Math.floor(r()*(b-a+1)),elige:l=>l[Math.floor(r()*l.length)]});

// ---------- Hechos por agente ----------
function pedidoNuevo(s,x){
  const cl=x.elige(s.clientes.filter(c=>c.estado==='HABILITADO')),p=x.elige(s.productos),cajas=x.entre(4,20)*10;
  const fecha=siguienteHabil(sumarDias(s.hoy,x.entre(4,9)));
  const {caso}=crearCaso(s,{cliente:cl.id,lineas:[{producto:p.id,cajas}],fecha,pago:cl.linea?'CREDITO':'CONTADO',descuento:x.elige([0,0,3,5,7]),canal:'Simulación'});
  caso.simulado=true;
  return {titulo:`${cl.nombre.replace(/ (S\.A\.C\.|E\.I\.R\.L\.|S\.R\.L\.)$/,'')} pide ${cajas} cajas de ${p.corto}`,detalle:`Para el ${fd(s,fecha)}. Comercial cotiza y consulta disponibilidad.`,ref:{tipo:'caso',id:caso.id},incidente:false};
}
function reclamo(s,x){
  const c=[...s.casos].reverse().find(k=>!k.simulado&&k.estado==='ABIERTO');
  exigir(c,'No hay un pedido abierto sobre el cual reclamar.');
  const detalle=x.elige(['Dos cajas llegaron con el empaque golpeado','La factura no consigna la orden de compra del cliente','Pide confirmar la hora de llegada del camión','Solicita ampliar el plazo de pago de la próxima entrega']);
  const id=siguienteId(s,'ATN');
  c.reclamos.push({id,tema:'RECLAMO',detalle,estado:'ABIERTO',creado:s.hoy,responsable:'Ejecutivo comercial'});
  const a=pedirAprobacion(s,{caso:c.id,agente:'A1',tipo:'ATENCION',rol:'ejecutivo',ref:id,titulo:'Reclamo del cliente',detalle,regla:'Lo que el agente no puede decidir se escala con responsable y plazo.',prioridad:'alta',opciones:[{id:'RESPONDER',texto:'Responder al cliente'}]});
  return {titulo:`Reclamo en ${c.id}: ${detalle.toLowerCase()}`,detalle:'Escalado al ejecutivo comercial.',ref:{tipo:'aprobacion',id:a.id},incidente:true};
}
function ajusteDeLinea(s,x){
  const orden=x.elige(s.plan.filter(p=>p.estado==='PROGRAMADO'&&p.fecha>=s.hoy&&p.fecha<=sumarDias(s.hoy,4)));
  exigir(orden,'No hay órdenes de producción próximas.');
  const l=s.lineas.find(k=>k.id===orden.linea),fecha=orden.fecha;
  const horas=x.elige([0.5,1,1.5,2]),motivo=x.elige(['Cambio de formato más largo de lo previsto','Atasco de envases en la entrada de la línea','Ajuste de temperatura de esterilización']);
  s.paradas.push({id:siguienteId(s,'PAR'),linea:l.id,activo:null,fecha,horas,tipo:'NO_PLANIFICADA',estado:'REAL',motivo,ot:null});
  registrar(s,{agente:'A2',para:'A0',nivel:'alerta',actor:ACTOR,titulo:`${l.nombre} pierde ${horas} h el ${fd(s,fecha)}: ${motivo.toLowerCase()}`,detalle:'Planeamiento descuenta la parada de la capacidad y revisa lo ya prometido.',regla:'PLA-02 La capacidad descuenta las horas de parada y lo que limitan los materiales.',datos:[['Línea',l.nombre,'PP'],['Horas',horas,'Planta']]});
  return {titulo:`${l.nombre} pierde ${horas} h`,detalle:`${motivo}. Orden ${orden.id}.`,ref:null,incidente:true};
}
function entregaDeProveedor(s,x){
  const o=x.elige(s.compras.filter(c=>['ENVIADA','PARCIAL'].includes(c.estado)&&c.eta<=s.hoy));
  exigir(o,'No hay compras que deban llegar hoy.');
  const pendiente=o.cantidad-o.aceptada,m=s.materiales.find(k=>k.id===o.material);
  const recibido=Math.max(1,Math.round(pendiente*x.elige([0.6,0.75,0.9,1]))),aceptado=Math.max(0,Math.round(recibido*x.elige([0.92,0.97,1])));
  recibirCompra(s,{compra:o.id,recibido,aceptado},{actor:ACTOR});
  return {titulo:`${o.proveedorNombre.replace(/ \(ficticio\)/,'')} entrega ${recibido} de ${pendiente} ${m.unidad} de ${m.nombre.toLowerCase()}`,detalle:`Se aceptan ${aceptado}.`,ref:{tipo:'compra',id:o.id},incidente:recibido<pendiente||aceptado<recibido};
}
function retrasoProveedor(s,x){
  const o=x.elige(s.compras.filter(c=>c.estado==='ENVIADA'&&c.eta>s.hoy));
  exigir(o,'No hay compras en camino.');
  const dias=x.entre(1,3);o.eta=sumarDias(o.eta,dias);
  const m=s.materiales.find(k=>k.id===o.material);
  registrar(s,{agente:'A3',para:'A2',nivel:'alerta',actor:ACTOR,titulo:`${o.proveedorNombre.replace(/ \(ficticio\)/,'')} atrasa ${o.id} ${dias} día${dias>1?'s':''}`,detalle:`${m.nombre}: nueva llegada ${fd(s,o.eta)}. Planeamiento revisa la capacidad de las órdenes que lo usan.`,regla:'ABA-02 Se sigue cada orden hasta su llegada; un atraso se informa a Planeamiento.',datos:[['Orden',o.id,'MM'],['Nueva llegada',fd(s,o.eta),'Proveedor']]});
  return {titulo:`${o.id} se atrasa ${dias} día${dias>1?'s':''}`,detalle:`${m.nombre}, llegada ${fd(s,o.eta)}.`,ref:{tipo:'compra',id:o.id},incidente:true};
}
function conteoCiclico(s,x){
  const l=x.elige(s.lotes.filter(k=>k.estado==='LIBERADO'&&k.cajas>6));
  exigir(l,'No hay lotes liberados para contar.');
  const dif=x.elige([-1,-2,-2,-3,-5,1,2]),contado=l.cajas+dif;
  const antes=s.aprobaciones.length;
  conteo(s,{lote:l.id,contado},{actor:ACTOR});
  const ap=s.aprobaciones.length>antes?s.aprobaciones.at(-1):null;
  return {titulo:`Conteo de ${l.id}: ${dif>0?(dif===1?'sobra':'sobran'):(dif===-1?'falta':'faltan')} ${Math.abs(dif)} caja${Math.abs(dif)===1?'':'s'}`,detalle:ap?'Fuera de tolerancia: lo decide el Jefe de Almacén.':'Dentro de tolerancia: se ajusta solo y queda registrado.',ref:ap?{tipo:'aprobacion',id:ap.id}:null,incidente:true};
}
function incidenteEnRuta(s,x){
  const lista=[];
  for(const c of s.casos)for(const e of c.entregas||[])if(e.estado==='EN_RUTA'&&e.viaje)lista.push({c,e});
  const t=x.elige(lista);exigir(t,'No hay camiones en ruta.');
  const tipo=x.elige(['TRAFICO','TRAFICO','BLOQUEO']);
  incidenteRuta(s,t.c,{entrega:t.e.n,tipo},{actor:ACTOR});
  return {titulo:`${tipo==='BLOQUEO'?'Vía bloqueada':'Tráfico'} en la entrega ${t.e.n} de ${t.c.id}`,detalle:'El camión toma otra ruta y se recalcula la llegada.',ref:null,incidente:true};
}
function depositoSinIdentificar(s,x){
  const monto=x.entre(5,80)*100;
  const mov=abonoSinIdentificar(s,{monto,glosa:'Depósito en ventanilla sin voucher'});
  const a=s.aprobaciones.at(-1);
  return {titulo:`Depósito de ${soles(monto)} sin identificar`,detalle:`Referencia ${mov.ref}. No se aplica hasta que Tesorería lo identifique.`,ref:{tipo:'aprobacion',id:a.id},incidente:true};
}
function facturaDeProveedorDistinta(s,x){
  const o=x.elige(s.compras.filter(c=>c.aceptada>0&&!c.factura));
  exigir(o,'No hay recepciones sin factura de proveedor.');
  const cantidad=x.elige([o.aceptada,o.aceptada,o.aceptada+Math.ceil(o.aceptada*0.05)]),precio=dinero(o.precio*x.elige([1,1.03,1.08]));
  const f=registrarFacturaProveedor(s,o,{cantidad,precio},{actor:ACTOR});
  const bloqueada=f.estado==='BLOQUEADA';
  return {titulo:`Llega la factura ${f.id} de ${o.proveedorNombre.replace(/ \(ficticio\)/,'')}`,detalle:bloqueada?'No coincide con la orden y la recepción: queda bloqueada.':'Coincide con la orden y la recepción.',ref:{tipo:'compra',id:o.id},incidente:bloqueada};
}
function fallaDeEquipo(s,x){
  const a=x.elige(s.activos.filter(k=>!s.ordenesTrabajo.some(o=>o.activo===k.id&&o.tipo==='CORRECTIVA'&&['PROGRAMADA','EN_CURSO'].includes(o.estado))));
  exigir(a,'Todas las máquinas ya tienen una falla abierta.');
  const horas=x.elige([2,3,4,6,8]),motivo=x.elige(['Vibración anormal en el motor','Fuga en el sello','Sensor de temperatura fuera de rango','Rodamiento recalentado']);
  const fecha=esHabil(s.hoy)?s.hoy:siguienteHabil(s.hoy);
  const ot=registrarParada(s,{activo:a.id,horas,fecha,motivo},{actor:ACTOR});
  return {titulo:`Falla en ${a.nombre.toLowerCase()}: ${horas} h`,detalle:motivo,ref:{tipo:'ot',id:ot.id},incidente:true};
}
function loteFueraDeEspecificacion(s,x){
  const l=x.elige(s.lotes.filter(k=>['EN_INSPECCION','LIBERADO'].includes(k.estado)&&k.cajas>0));
  exigir(l,'No hay lotes para inspeccionar.');
  const parametro=x.elige([['Acidez titulable','0,17 %','máximo 0,16 %'],['Recuento de aerobios mesófilos','4,2 × 10² UFC/ml','máximo 3 × 10² UFC/ml'],['Sedimento','visible','sin sedimento']]);
  decidirLote(s,{lote:l.id,decision:'RETENER',motivo:`${parametro[0]} fuera de especificación: ${parametro[1]} (${parametro[2]})`},{actor:ACTOR});
  return {titulo:`Lote ${l.id} retenido: ${parametro[0].toLowerCase()} fuera de especificación`,detalle:`${parametro[1]} (${parametro[2]}).`,ref:{tipo:'lote',id:l.id},incidente:true};
}

const HECHOS={A1:[pedidoNuevo,reclamo],A2:[ajusteDeLinea],A3:[entregaDeProveedor,retrasoProveedor],A4:[conteoCiclico],A5:[incidenteEnRuta],A6:[depositoSinIdentificar,facturaDeProveedorDistinta],PM:[fallaDeEquipo],QM:[loteFueraDeEspecificacion]};
export const SIMULABLES=Object.keys(HECHOS);

// Estado vivo de lo simulado: sigue al objeto afectado, no es una etiqueta fija.
export function estadoCorrida(s,c){
  const r=c.ref;if(!r)return 'RESUELTO';
  if(r.tipo==='ot')return s.ordenesTrabajo.find(o=>o.id===r.id)?.estado==='CERRADA'?'RESUELTO':'ABIERTO';
  if(r.tipo==='aprobacion')return s.aprobaciones.find(a=>a.id===r.id)?.estado==='PENDIENTE'?'ABIERTO':'RESUELTO';
  if(r.tipo==='compra'){const o=s.compras.find(k=>k.id===r.id);return !o||['RECIBIDA','ANULADA'].includes(o.estado)&&(!o.factura||o.factura.estado!=='BLOQUEADA')?'RESUELTO':'ABIERTO';}
  if(r.tipo==='lote')return s.lotes.find(l=>l.id===r.id)?.estado==='RETENIDO'?'ABIERTO':'RESUELTO';
  if(r.tipo==='caso')return ['CERRADO','ANULADO'].includes(s.casos.find(k=>k.id===r.id)?.estado)?'RESUELTO':'ABIERTO';
  return 'RESUELTO';
}

export function simular(s,{agente,semilla},{actor}){
  exigir(SIMULABLES.includes(agente),'Ese agente no tiene hechos simulables.');
  s.sim||(s.sim={n:0,corridas:[]});
  s.sim.n+=1;
  const base=semilla===undefined||semilla===''||semilla===null?semillaBase(s,s.sim.n):Number(semilla)>>>0;
  const x=azar(mulberry(base));
  const orden=[...HECHOS[agente]];for(let i=orden.length-1;i>0;i--){const j=Math.floor(x.r()*(i+1));[orden[i],orden[j]]=[orden[j],orden[i]];}
  const id=`SIM-${String(s.sim.n).padStart(3,'0')}`,n0=s.eventos.length;
  let r=null,ultimo=null;
  for(const hecho of orden){
    const copia=structuredClone(s);
    try{r=hecho(s,x);break;}
    catch(e){if(!(e instanceof ReglaError))throw e;ultimo=e;Object.keys(s).forEach(k=>delete s[k]);Object.assign(s,copia);}
  }
  const nombre=AGENTES.find(a=>a.id===agente)?.nombre;
  if(!r){
    registrar(s,{agente:'A0',nivel:'consulta',actor:ACTOR,titulo:`Simulación de ${nombre} sin efecto`,detalle:ultimo?.message||'No hay condiciones para generar un hecho ahora.',regla:'La simulación solo genera hechos posibles con el estado actual.'});
    s.eventos.at(-1).sim=id;
    return {id,aplicado:false,mensaje:ultimo?.message||'No hay condiciones para generar un hecho ahora.'};
  }
  const corrida={id,fecha:s.hoy,agente,semilla:base,titulo:r.titulo,detalle:r.detalle,ref:r.ref,incidente:r.incidente};
  s.sim.corridas.push(corrida);
  for(const e of s.eventos.slice(n0))e.sim=id;
  registrar(s,{agente:'A0',nivel:'consulta',actor:actor||ACTOR,titulo:`${id}: ${r.titulo}`,detalle:`${r.detalle} Semilla ${base}: con la misma semilla y el mismo estado se repite.`,regla:'Los hechos simulados entran por las reglas normales del negocio.'});
  s.eventos.at(-1).sim=id;
  return {id,aplicado:true,titulo:r.titulo,semilla:base};
}
