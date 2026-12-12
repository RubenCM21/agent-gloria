// A5 TMS: el viaje es la unidad de trabajo. Se crea al confirmar una entrega, avanza solo con el reloj global (fases con hora de inicio y fin),
// se ubica por distancia sobre la red vial, lleva temperatura y telemetría, acredita la entrega solo después de descargar y verificar, y se cierra con sus costos reales.
import {registrar,siguienteId,suma,exigir,cliente} from './base.js';
import {absDe,absDeFecha,fechaDeAbs,minDeAbs,MIN_DIA} from './reloj.js';
import {fuenteDeEventos} from './wes.js';
import {contratar} from './terceros.js';
import {TMS_CFG,TARIFAS_TMS,TEXTO_ESTADO} from './tms_cfg.js';
import {posicionEnRuta,nodo as nodoRed,alternativas,puntoEnKm,ID_NODO_CLIENTE,PLANTA_NODO} from './tms_red.js';
import {tms,vehiculo,conductor,auxiliar,hhmm,redondear,cargaDeLineas,viajeVigente,auxiliaresNecesarios} from './tms_flota.js';
import {mejorOpcion,paradaDe,ventanaEntrega,lineaDeTiempo,costoDeViaje,resumenOpcion,atenderParada,tramosDeParadas,cierreDeViaje,rutaCache,conAcceso,factorRed,elegirCamion,textoEleccion} from './tms_plan.js';
import {km as kmGeo} from './tms_red.js';

// Funciones que el resto del sistema registra para evitar importaciones circulares (acreditar entrega, avisar al cliente).
export const ganchos={acreditar:null,despachar:null,avisoCliente:null,verificarSalida:null,retener:null,reprogramar:null,rutaGuia:null,incidenciaEntrega:null};
const A5=(s,o)=>registrar(s,{agente:'A5',...o});
const idViaje=s=>{const T=tms(s);return `VJ-${String((T.seq.V=(T.seq.V||0)+1)).padStart(4,'0')}`;};
export const viajesDe=s=>tms(s).viajes;
export const viajePorId=(s,id)=>tms(s).viajes.find(v=>v.id===id)||null;
export const viajeDeEntrega=(s,c,e)=>tms(s).viajes.find(v=>viajeVigente(v)&&v.paradas.some(p=>p.id===`${c.id}:${e.n}`))||null;
const r5=n=>Math.round(n*1e5)/1e5;
const dec=a=>a.map(p=>[r5(p[0]),r5(p[1])]);

// ---------- Documentos del viaje (sintéticos: no tienen validez tributaria) ----------
export function emitirDoc(s,t,tipo,datos,{caso=null,entrega=null,nota=null}={}){
  const T=tms(s),previo=T.documentos.filter(d=>d.viaje===t.id&&d.tipo===tipo&&d.caso===caso&&d.entrega===entrega&&d.estado==='EMITIDO');
  for(const p of previo)p.estado='REEMPLAZADO';
  const version=T.documentos.filter(d=>d.viaje===t.id&&d.tipo===tipo&&d.caso===caso&&d.entrega===entrega).length+1;
  const d={id:`DOC-${String((T.seq.D=(T.seq.D||0)+1)).padStart(5,'0')}`,tipo,viaje:t.id,caso,entrega,version,estado:'EMITIDO',abs:absDe(s),datos,nota,sintetico:true};
  T.documentos.push(d);t.docs.push(d.id);return d;
}

// ---------- Recursos temporales: se piden al proveedor simulado y se retiran al terminar el servicio ----------
function tomarTemporales(s,t,op){
  const T=tms(s),fecha=op.fecha,c0=t.paradas[0].caso,motivo=`Viaje ${t.id}: la flota propia no cubre ${t.paradas.map(p=>p.nombreCliente).join(', ')} el ${fecha}`;
  const nuevo=(pref)=>{T.seq[pref]=(T.seq[pref]||0)+1;return String(T.seq[pref]).padStart(3,'0');};
  let proveedor=null;
  if(op.v.virtual){
    proveedor=T.proveedores.find(p=>(p.cobertura[op.v.clase]||0)>p.usos.filter(u=>u.fecha===fecha&&u.clase===op.v.clase&&u.estado!=='LIBERADO').length);
    const id=`CAM-EXT-${nuevo('CE')}`,{virtual,clase,...resto}=op.v;
    const v={...structuredClone(resto),id,placa:`EXT-${nuevo('CP')}`,temporal:true,activo:true,estado:'ASIGNADO',proveedor:proveedor?.id,tarifa:op.v.tarifa,claseExterna:clase,propiedad:'TERCERIZADO'};
    s.vehiculos.push(v);t.vehiculo=id;
    proveedor.usos.push({fecha,clase,estado:'ASIGNADO',viaje:t.id,recurso:id});
    const tf=TARIFAS_TMS.find(x=>x.id===v.tarifa),r=contratar(s,{tarifa:tf.id,cantidad:1,caso:c0,agente:'A5',motivo});
    t.contratos.push({gasto:r.id,tarifa:tf.id,concepto:'Vehículo con conductor',base:r.base,previo:true});
    A5(s,{caso:c0,para:'A6',nivel:'ejecuta',titulo:`Toma ${id} (${v.tipo}) de ${proveedor.nombre} para el viaje ${t.id}`,detalle:`${motivo}. Abastecimiento formaliza con el proveedor y Finanzas valida el gasto ${r.id}; no requiere aprobación.`,
      regla:'TMS-08 Si la flota propia no alcanza se contrata un recurso temporal con tarifa establecida; se retira al terminar y queda en el historial.'});
  }
  const crear=(tipo)=>{
    const id=`${tipo==='CONDUCTOR'?'CHO':'AUX'}-EXT-${nuevo(tipo==='CONDUCTOR'?'CC':'CA')}`;
    const base=tipo==='CONDUCTOR'?{id,nombre:'Conductor temporal',categoria:op.v.categoria||'A-IIa',competencias:['SECO','FRIO','MULTITEMP'],costoH:35,licencia:'Por validar con el proveedor'}:{id,nombre:'Auxiliar temporal',categoria:'A-IIa',costoH:22};
    const p=T.proveedores.find(x=>(tipo==='CONDUCTOR'?x.conductores:x.auxiliares)>x.usos.filter(u=>u.fecha===fecha&&u.clase===tipo&&u.estado!=='LIBERADO').length)||T.proveedores[0];
    p.usos.push({fecha,clase:tipo,estado:'ASIGNADO',viaje:t.id,recurso:id});
    return {...base,temporal:true,activo:true,desde:op.tl.iniAbs-absDeFecha(s,fecha,0),hasta:op.tl.finAbs-absDeFecha(s,fecha,0),ausencias:[],proveedor:p.id};
  };
  if(op.conductor.incluido){
    const id=`CHO-EXT-${nuevo('CC')}`;
    s.conductores.push({id,nombre:'Conductor del proveedor',temporal:true,activo:true,incluidoEnVehiculo:true,categoria:'A-IIa',competencias:['SECO','FRIO'],costoH:0,desde:op.tl.iniAbs-absDeFecha(s,fecha,0),hasta:op.tl.finAbs-absDeFecha(s,fecha,0),ausencias:[]});
    t.conductor=id;
  }else if(op.conductor.temporal){
    const c=crear('CONDUCTOR');s.conductores.push(c);t.conductor=c.id;
  }else t.conductor=op.conductor.id;
  t.auxiliares=op.aux.map(a=>{
    if(!a.temporal)return a.id;
    const x=crear('AUXILIAR');s.auxiliares.push(x);return x.id;
  });
  if(t.auxiliares.some(id=>auxiliar(s,id)?.temporal)||conductor(s,t.conductor)?.temporal&&!conductor(s,t.conductor).incluidoEnVehiculo)
    A5(s,{caso:c0,para:'A6',nivel:'ejecuta',titulo:`Toma personal temporal para el viaje ${t.id}`,detalle:`${[conductor(s,t.conductor)?.temporal&&!conductor(s,t.conductor).incluidoEnVehiculo?`conductor ${t.conductor}`:null,...t.auxiliares.filter(id=>auxiliar(s,id)?.temporal).map(id=>`auxiliar ${id}`)].filter(Boolean).join(', ')}. Se paga por hora trabajada al cerrar el viaje.`,
      regla:'TMS-08 El personal temporal se contrata por horas con tarifa establecida y no requiere aprobación.'});
}

// ---------- Crear o consolidar el viaje de una entrega ----------
const COSTO_SIN_TEMP=o=>o.costo.total;
export function asignarEntrega(s,c,e,{actor}){
  const T=tms(s),p=paradaDe(s,c,e,e.preparacion?.lineas||e.lineas),fecha=e.fecha;
  const existente=viajeDeEntrega(s,c,e);
  if(existente)return existente;
  // Política del TMS: camión que cubre la hora y la temperatura → con espacio y peso → el que ya tiene pedidos con la entrega más cercana → uno sin pedidos → externo.
  const el=elegirCamion(s,{fecha,parada:p,permitirExterno:true});
  if(!el.ok){
    const motivo=el.descartes.slice(0,3).map(x=>`${x.vehiculo}: ${x.motivo}`).join(' · ');
    exigir(false,`Transporte no puede atender la entrega ${e.n} el ${fecha}: ${motivo||'sin recursos compatibles'}.`,{regla:'TMS-02 Antes de comprometer una entrega se verifica vehículo, conductor, auxiliares y horario'});
  }
  const descartes=el.descartes.slice(0,4).map(x=>`${x.vehiculo}${x.viaje?` (${x.viaje})`:''}: ${x.motivo}`).join(' · ');
  if(el.tipo==='CONSOLIDA'){
    const v=T.viajes.find(x=>x.id===el.viaje),op=el.opcion;
    aplicarOpcion(s,v,op,{reemplaza:true});
    v.conductor=op.conductor.id;v.auxiliares=op.aux.map(a=>a.id);
    v.paradas=op.paradas.map(q=>({...q,estado:q.estado||'PENDIENTE',real:q.real||{}}));
    A5(s,{caso:c.id,para:'A4',nivel:'ejecuta',actor,titulo:`Reserva espacio en ${v.vehiculo} (viaje ${v.id}) para la entrega ${e.n}`,detalle:`${op.paradas.map(q=>q.nombreCliente).join(' → ')}: el camión ya tenía pedidos ese día, tiene espacio y peso disponibles y su entrega más cercana (${el.cercano}) está a ${el.distanciaKm} km. Un solo camión hace ${op.paradas.length} paradas y se ahorra combustible y tiempo.`,
      regla:'TMS-01 Se elige primero un camión que ya sale con pedidos, con espacio, y cuya entrega esté más cerca del cliente; solo si no hay, un camión sin pedidos.',
      datos:[['Ventana',`${p.ventana.desde}–${p.ventana.hasta}`,'Cliente'],['Distancia a la parada más cercana',`${el.distanciaKm} km`,'TMS'],...(descartes?[['Descartados',descartes,'TMS']]:[])]});
    emitirPlan(s,v,{motivo:'consolidación'});
    return v;
  }
  const r={opcion:el.opcion,rechazos:el.descartes};
  const op=r.opcion,t={id:idViaje(s),fecha,estado:'PROGRAMADO',creado:absDe(s),paradas:op.paradas.map(q=>({...q,estado:'PENDIENTE',real:{}})),vehiculo:op.v.id,conductor:null,auxiliares:[],contratos:[],docs:[],eventos:[],version:1,replanes:0,
    temporal:op.temporales>0,cursor:0,traza:[],iot:null,tel:[],real:{},carga:null};
  tomarTemporales(s,t,op);
  aplicarOpcion(s,t,op,{reemplaza:false});
  t.paradas=op.paradas.map(q=>({...q,estado:'PENDIENTE',real:{}}));
  T.viajes.push(t);
  A5(s,{caso:c.id,para:'A4',nivel:'ejecuta',actor,titulo:`${el.tipo==='EXTERNO'?(el.conductorExterno?'Contrata un conductor externo (gasto extra) y programa':'Contrata un camión externo (gasto extra) y programa'):'Programa'} el viaje ${t.id}: ${t.vehiculo} con ${t.conductor}${t.auxiliares.length?` y ${t.auxiliares.join(', ')}`:''}${el.tipo==='VACIO'?' (ningún camión con pedidos tenía espacio y ventana)':''}`,
    detalle:`Sale ${hhmm(t.plan.salidaAbs)}; ${t.paradas.map((q,i)=>`${q.nombreCliente} ${hhmm(t.plan.paradas[i].llegada)}–${hhmm(t.plan.paradas[i].fin)}`).join(' · ')}.`,
    regla:'TMS-02 El viaje se arma con vehículo, conductor y auxiliares compatibles y disponibles en todo el ciclo; la ventana termina cuando se descarga y se verifica.',
    datos:[['Carga',`${t.carga.kg} kg · ${t.carga.m3} m³ · ${t.carga.pallets} pallets`,'WMS'],['Costo previsto',`S/ ${t.costo.previsto.total}`,'TMS'],['Recursos temporales',t.temporal?'Sí':'No','TMS'],
      ...(r.rechazos.length?[['Descartados',r.rechazos.slice(0,3).map(x=>`${x.vehiculo}: ${x.motivo}`).join(' · '),'TMS']]:[])]});
  emitirPlan(s,t,{motivo:'programación'});
  return t;
}
const presupuestoExterno=s=>s.politicas?.presupuestoTransporteExterno??null;

function aplicarOpcion(s,t,op,{reemplaza}){
  const tl=op.tl;
  t.plan={fases:tl.fases.map(f=>({...f})),legs:tl.legs.map(l=>compactarLeg(l)),paradas:tl.plan,iniAbs:tl.iniAbs,cargaIniAbs:tl.cargaIniAbs,cargaFinAbs:tl.cargaFinAbs,salidaAbs:tl.salidaAbs,retornoAbs:tl.retornoAbs,finAbs:tl.finAbs,km:tl.km,kmIda:tl.kmIda,kmVacio:tl.kmVacio};
  if(reemplaza){t.vehiculo=op.v.id||t.vehiculo;t.cursor=0;}
  t.carga=op.carga;t.cabe=op.cabe;
  t.costo={previsto:op.costo,comprometido:t.costo?.comprometido||0,efectivo:null};
  t.etaInicial=t.plan.paradas.map(x=>x.fin);
}
function compactarLeg(l){return {cerrada:l.cerrada,tipo:l.tipo,parada:l.parada,ini:l.ini,fin:l.fin,km:redondear(l.km,3),geom:dec(l.geom),cum:l.cum.map(x=>redondear(x,3)),tramos:l.tramos.map(x=>({...x,t0:redondear(x.t0,2),t1:redondear(x.t1,2),k0:redondear(x.k0,3),k1:redondear(x.k1,3)}))};}

// Documentos del plan y estado de recursos; se reemite (nueva versión) cuando el plan cambia.
function emitirPlan(s,t,{motivo}){
  const v=vehiculo(s,t.vehiculo);
  emitirDoc(s,t,'ORDEN_TRANSPORTE',{viaje:t.id,fecha:t.fecha,vehiculo:t.vehiculo,placa:v?.placa,conductor:t.conductor,auxiliares:t.auxiliares,paradas:t.paradas.map(q=>({pedido:q.caso,entrega:q.n,cliente:q.nombreCliente,destino:q.destino,ventana:`${q.ventana.desde}–${q.ventana.hasta}`}))},{nota:motivo});
  emitirDoc(s,t,'HOJA_RUTA',{viaje:t.id,salida:hhmm(t.plan.salidaAbs),retorno:hhmm(t.plan.retornoAbs),km:t.plan.km,tramos:t.plan.legs.map(l=>({de:l.tipo,km:l.km,salida:hhmm(l.ini),llegada:hhmm(l.fin),vias:[...new Set(l.tramos.map(x=>x.nombre))]})),
    paradas:t.plan.paradas.map((x,i)=>({cliente:t.paradas[i].nombreCliente,llegada:hhmm(x.llegada),fin:hhmm(x.fin),ventanaHasta:hhmm(x.hasta)}))},{nota:motivo});
}

// ---------- Posición y ETA ----------
export const faseEn=(t,abs)=>t.plan.fases.find(f=>abs>=f.ini-1e-9&&abs<f.fin-1e-9)||(abs>=t.plan.finAbs?t.plan.fases.at(-1):t.plan.fases[0]);
export function posicionDe(s,t,abs=absDe(s)){
  const f=faseEn(t,abs),planta=nodoRed(PLANTA_NODO).p;
  const en=(p,extra={})=>({p,rumbo:0,km:0,vel:0,fase:f.tipo,...extra});
  if(f.tipo==='RUTA'||f.tipo==='RETORNO'){const pos=posicionEnRuta(t.plan.legs[f.leg],abs);return {...pos,fase:f.tipo,leg:f.leg,progreso:t.plan.legs[f.leg].km?pos.km/t.plan.legs[f.leg].km:1};}
  if(f.tipo==='DETENIDO')return en(f.fijo.p,{rumbo:f.fijo.rumbo||0,fase:'DETENIDO'});
  if(f.parada!==undefined&&['ESPERA','REGISTRO_CLIENTE','DESCARGA','VERIFICACION'].includes(f.tipo))return en(t.paradas[f.parada].punto||nodoRed(t.paradas[f.parada].nodo).p);
  return en(planta);
}
export const etaParada=(t,i)=>t.plan.paradas[i]?{llegada:t.plan.paradas[i].llegada,fin:t.plan.paradas[i].fin,hasta:t.plan.paradas[i].hasta,tarde:t.plan.paradas[i].tarde}:null;
export function estadoDeFase(f,t){
  if(!f)return 'PROGRAMADO';
  switch(f.tipo){
    case 'INSPECCION':return 'EN_PREPARACION';case 'CARGA':return 'EN_CARGA';case 'REGISTRO':return 'LISTO_SALIDA';
    case 'RUTA':return f.parada>0&&t.paradas[f.parada-1]?.estado==='ACREDITADA'?'SIGUIENTE_O_RETORNO':'EN_RUTA';
    case 'DETENIDO':return t.estado==='LISTO_SALIDA'?'LISTO_SALIDA':'EN_RUTA';
    case 'ESPERA':return 'LLEGO_DESTINO';case 'REGISTRO_CLIENTE':case 'DESCARGA':return 'EN_DESCARGA';case 'VERIFICACION':return 'VERIFICACION';
    case 'RETORNO':return 'SIGUIENTE_O_RETORNO';case 'LIMPIEZA':return 'SIGUIENTE_O_RETORNO';default:return 'EN_RUTA';
  }
}

// ---------- IoT: temperatura del aire y del producto ----------
export const ambiente=(s,abs)=>{const m=minDeAbs(abs),base=TMS_CFG.tiempoAmbiente.base,amp=TMS_CFG.tiempoAmbiente.amplitud;return base+amp*Math.sin(2*Math.PI*(m-9*60)/MIN_DIA)+(tms(s).clima.tempAlta&&abs<tms(s).clima.hasta?6:0);};
const hash=(txt)=>{let h=2166136261;for(let i=0;i<txt.length;i++){h^=txt.charCodeAt(i);h=Math.imul(h,16777619);}return (h>>>0)/4294967296;};
export const ruido=(id,abs)=>Math.round((hash(`${id}:${Math.floor(abs)}`)-0.5)*0.24*100)/100;
function iniciarIoT(t,v,abs){
  const aire={},nucleo={};
  for(const c of v.compartimentos)aire[c.id]=c.tipo==='REFRIGERADO'?3:ambienteEstable(abs);
  for(const x of t.carga.porProducto)if(x.frio)nucleo[x.producto]=3;
  t.iot={t:abs,aire,nucleo,minSobre4:{},falla:{},alertas:[],maxNucleo:{}};
}
const ambienteEstable=()=>24;
export function pasoTermico(s,t,hasta){
  const v=vehiculo(s,t.vehiculo);if(!v||!t.iot)return;
  const io=t.iot;
  for(let x=io.t;x<hasta-1e-9;){
    const dt=Math.min(5,hasta-x),mid=x+dt/2;x+=dt;
    const f=faseEn(t,mid),amb=ambiente(s,mid),abierta=f.tipo==='DESCARGA'||f.tipo==='REGISTRO_CLIENTE';
    for(const c of v.compartimentos){
      const fallaC=io.falla[c.id]&&mid>=io.falla[c.id].desde&&(io.falla[c.id].hasta===null||mid<io.falla[c.id].hasta);
      let objetivo,tau;
      if(c.tipo==='REFRIGERADO'){objetivo=fallaC?amb:abierta?3+(amb-3)*0.15:3;tau=fallaC?35:abierta?12:6;}
      else{objetivo=amb;tau=60;}
      io.aire[c.id]+=(objetivo-io.aire[c.id])*(1-Math.exp(-dt/tau));
      const comp=c;
      for(const x2 of t.carga.porProducto.filter(y=>y.frio&&comp.tipo==='REFRIGERADO')){
        const pend=t.paradas.some(q=>q.estado!=='ACREDITADA'&&q.lineas.some(l=>l.producto===x2.producto));
        if(!pend)continue;
        io.nucleo[x2.producto]+=(io.aire[c.id]-io.nucleo[x2.producto])*(1-Math.exp(-dt/120));
        if(io.nucleo[x2.producto]>4)io.minSobre4[x2.producto]=(io.minSobre4[x2.producto]||0)+dt;
        io.maxNucleo[x2.producto]=Math.max(io.maxNucleo[x2.producto]||0,io.nucleo[x2.producto]);
      }
    }
  }
  io.t=hasta;
}
// Regla de Calidad para el frío en tránsito: se retiene si el producto pasa de 6 °C o estuvo más de 60 min sobre 4 °C. Con más de 30 min sobre 4 °C solo se alerta.
export function evaluarTermico(t,producto){
  const io=t.iot,cfg=TMS_CFG.calidadTermica,min=io?.minSobre4?.[producto]||0,max=io?.maxNucleo?.[producto]||0,n=io?.nucleo?.[producto];
  const retener=max>cfg.retenerSobre||min>cfg.retenerMinSobre4;
  return {temperatura:n===undefined?null:redondear(n,1),minSobre4:redondear(min,0),max:redondear(max,1),retener,alerta:!retener&&min>cfg.alertaMinSobre4,motivo:retener?(max>cfg.retenerSobre?`El producto llegó a ${redondear(max,1)} °C (máx. ${cfg.retenerSobre} °C)`:`Estuvo ${redondear(min,0)} min sobre 4 °C (máx. ${cfg.retenerMinSobre4} min)`):null};
}

// ---------- Telemetría ----------
function muestrear(s,t,hasta){
  const iv=TMS_CFG.telemetriaMin;
  if(!t.iot||hasta<t.plan.iniAbs)return;
  let x=(t.telUlt??Math.floor((t.plan.iniAbs-1e-6)/iv)*iv)+iv;
  const fin=Math.min(hasta,t.plan.finAbs);
  for(;x<=fin+1e-6;x+=iv){
    pasoTermico(s,t,x);
    const pos=posicionDe(s,t,x),f=faseEn(t,x),v=vehiculo(s,t.vehiculo);
    const gps=t.gpsPerdido&&x>=t.gpsPerdido.desde&&x<t.gpsPerdido.hasta?'PERDIDO':'OK';
    const ult=t.tel.at(-1);
    // Un tramo ya cerrado puede no conservar su geometría: ese instante no se muestrea (el último punto conocido sigue siendo válido).
    const punto=gps==='PERDIDO'&&ult?[ult.lat,ult.lng]:pos.p;
    if(!punto){t.telUlt=x;continue;}
    const aire=Object.fromEntries(Object.entries(t.iot.aire).map(([k,val])=>[k,redondear(val+ruido(`${t.id}${k}`,x),1)]));
    t.tel.push({t:x,lat:r5(punto[0]),lng:r5(punto[1]),vel:gps==='PERDIDO'?0:pos.vel||0,fase:f.tipo,gps,aire,nucleo:Object.fromEntries(Object.entries(t.iot.nucleo).map(([k,val])=>[k,redondear(val,1)])),fuente:'SIMULADO'});
    if(t.tel.length>160)t.tel.splice(0,t.tel.length-160);
    t.telUlt=x;
  }
  pasoTermico(s,t,Math.min(hasta,t.plan.finAbs));
  vigilarTermico(s,t);
}
function vigilarTermico(s,t){
  if(!t.iot)return;
  for(const x of t.carga.porProducto.filter(y=>y.frio)){
    const ev=evaluarTermico(t,x.producto),k=`${x.producto}`;
    if(ev.retener&&!t.iot.alertas.includes(`R${k}`)){
      t.iot.alertas.push(`R${k}`);
      const pos=posicionDe(s,t);
      A5(s,{caso:t.paradas[0].caso,para:'A3',nivel:'alerta',titulo:`Desviación térmica en ${t.vehiculo}: ${x.corto} ${ev.temperatura} °C`,detalle:`${ev.motivo}. Posición ${r5(pos.p[0])}, ${r5(pos.p[1])}. Calidad restringe la carga afectada; Transporte busca alternativas y Finanzas registra el costo.`,
        regla:'QMS-TMS Calidad retiene la carga que supera 6 °C o 60 min sobre 4 °C; el TMS no libera lo que Calidad bloquea.'});
    }else if(ev.alerta&&!t.iot.alertas.includes(`A${k}`)){
      t.iot.alertas.push(`A${k}`);
      A5(s,{caso:t.paradas[0].caso,nivel:'alerta',titulo:`Temperatura en vigilancia en ${t.vehiculo}: ${x.corto} ${ev.temperatura} °C`,detalle:`Lleva ${ev.minSobre4} min sobre 4 °C. Si pasa de ${TMS_CFG.calidadTermica.retenerMinSobre4} min o de ${TMS_CFG.calidadTermica.retenerSobre} °C, Calidad retiene la carga.`,regla:'QMS-TMS Alerta térmica en tránsito.'});
    }
  }
}

// ---------- Avance con el reloj ----------
const R=(s,t)=>t.paradas[0].caso;
export function sincronizarViajes(s,{forzar=false}={}){
  const abs=absDe(s);let cambio=false;
  for(const t of tms(s).viajes.filter(viajeVigente)){
    if(forzar&&abs<t.plan.finAbs)continue;
    cambio=avanzarViaje(s,t,abs)||cambio;
  }
  return cambio;
}
function avanzarViaje(s,t,abs){
  let cambio=false;
  const v=vehiculo(s,t.vehiculo);
  // 1. Fases que empiezan o terminan hasta ahora, en orden.
  for(let guard=0;guard<80&&t.cursor<t.plan.fases.length;guard++){
    const f=t.plan.fases[t.cursor];
    if(!f.iniciada&&abs>=f.ini-1e-6){
      if(!alIniciar(s,t,f,abs)){break;}
      f.iniciada=true;cambio=true;
    }
    if(f.iniciada&&abs>=f.fin-1e-6){
      if(!alTerminar(s,t,f,abs)){break;}
      f.terminada=true;t.cursor++;cambio=true;continue;
    }
    break;
  }
  // 2. Telemetría y temperatura hasta ahora.
  if(t.iot){const antes=t.tel.length;muestrear(s,t,abs);if(t.tel.length!==antes)cambio=true;}
  // 3. Estado visible y espejo por entrega.
  const f=t.cursor>=t.plan.fases.length?t.plan.fases.at(-1):t.plan.fases[t.cursor];
  const nuevo=t.cursor>=t.plan.fases.length?'FINALIZADO':abs<t.plan.iniAbs?'PROGRAMADO':estadoDeFase(f.iniciada?f:t.plan.fases[Math.max(0,t.cursor-1)],t);
  if(nuevo!==t.estado&&t.estado!=='CANCELADO'){t.estado=nuevo;cambio=true;}
  espejar(s,t,abs);
  return cambio;
}

function alIniciar(s,t,f,abs){
  const v=vehiculo(s,t.vehiculo);
  if(f.tipo==='INSPECCION'){
    iniciarIoT(t,v,abs);t.estado='EN_PREPARACION';
    if(v&&!v.temporal)v.estado='EN_USO';
    A5(s,{caso:R(s,t),nivel:'ejecuta',titulo:`Viaje ${t.id}: inspección de ${t.vehiculo} y verificación del conductor`,detalle:`${t.conductor}${t.auxiliares.length?` con ${t.auxiliares.join(', ')}`:''}. Checklist de salida (neumáticos, frenos, luces, documentos, ${v?.frio?'temperatura del compartimento, ':''}combustible ${v?.combustible?.nivelL??'—'} L).`,regla:'TMS-02 Inspección previa a la carga.'});
  }
  if(f.tipo==='CARGA'){t.estado='EN_CARGA';}
  if(f.tipo==='RUTA'&&t.real.salidaAbs===undefined){   // el primer tramo de ruta es la salida (aunque la primera parada se haya retirado)
    // El espacio se reservó al registrar el pedido; si a la hora de salir una entrega aún no tiene guía (no se preparó: anticipo, producción o Calidad),
    // esa parada se libera y el camión sale con las demás. La entrega vuelve a tomar camión cuando esté lista.
    const sinGuia=entregasDe(s,t).filter(x=>tipoPendiente(x.q)&&!x.e.guia&&x.e.estado!=='EN_RUTA');
    if(sinGuia.length){
      for(const {c,e} of sinGuia){delete e.transporte;registrar(s,{caso:c.id,agente:'A5',para:'A4',nivel:'alerta',actor:'Agente de Transporte',titulo:`La entrega ${e.n} no está preparada: se libera su espacio en ${t.vehiculo} (${t.id})`,detalle:'Sin guía de remisión no se carga. Cuando la carga esté lista, Transporte le asigna otro camión.',regla:'TMS-04 Sin guía no sale la carga.'});}
      if(!t.paradas.some(q=>tipoPendiente(q)&&!sinGuia.some(x=>x.q.id===q.id))){t.estado='CANCELADO';liberarCancelado(s,t,'ninguna carga del viaje está preparada');return false;}
      replanificar(s,t,{abs,quitar:sinGuia.map(x=>x.q.id),motivo:'Entregas sin preparar'});
      return false;
    }
    // El camión no sale con la carga a medias: si el piso no terminó, se espera y el resto del viaje se corre.
    const pend=entregasDe(s,t).filter(({e})=>!(e.piso?pisoOk(e):true));
    if(pend.length){
      const fin=Math.max(...pend.flatMap(({e})=>e.piso.tareas.filter(x=>!x.hecha).map(x=>x.finAbs)),abs);
      if(!t.esperaPiso){t.esperaPiso={desde:abs};A5(s,{caso:R(s,t),nivel:'alerta',titulo:`Viaje ${t.id}: la carga aún no está lista, el camión espera en el muelle`,detalle:`Faltan ${pend.length} entrega(s) por terminar en el muelle. No sale con la carga a medias.`,regla:'ALM-05 No sale un camión con la carga a medias.'});}
      if(fin>abs+1e-6||pend.length){desplazarDesde(s,t,f,Math.max(1,Math.ceil(fin-abs)+0.0));return false;}
    }
    t.esperaPiso=null;
    if(salir(s,t,abs)===false)return false;
  }
  if(f.tipo==='DESCARGA'||f.tipo==='REGISTRO_CLIENTE'){const q=t.paradas[f.parada];if(q&&!q.real.inicioServicio){q.real.inicioServicio=abs;q.estado='EN_DESCARGA';}}
  if(f.tipo==='RUTA'||f.tipo==='RETORNO'){/* en ruta */}
  return true;
}
const pisoOk=e=>e.piso.tareas.every(x=>x.hecha);
function entregasDe(s,t){
  return t.paradas.map(q=>{const [cc,nn]=q.id.split(':'),c=s.casos.find(k=>k.id===cc),e=c?.entregas?.find(k=>String(k.n)===nn);return {q,c,e};}).filter(x=>x.c&&x.e);
}
function alTerminar(s,t,f,abs){
  const v=vehiculo(s,t.vehiculo);
  if(f.tipo==='CARGA'){
    t.cargaReal=structuredClone(t.carga);
  }
  if(f.tipo==='REGISTRO'){
    // Listo para salir: se emiten el manifiesto y las guías antes de partir.
    for(const {q,c,e} of entregasDe(s,t))if(e.guia)emitirDoc(s,t,'GRE',{guia:e.guia.id,cliente:q.nombreCliente,destino:q.destino,lineas:e.guia.lineas,peso:e.guia.kg,vehiculo:t.vehiculo,placa:v?.placa,conductor:t.conductor},{caso:c.id,entrega:e.n});
    emitirDoc(s,t,'MANIFIESTO',{viaje:t.id,cargaPlanificada:t.carga.porProducto.map(x=>({producto:x.corto,cajas:x.cajas,pallets:x.pallets})),cargaEfectiva:(t.cargaReal||t.carga).porProducto.map(x=>({producto:x.corto,cajas:x.cajas,pallets:x.pallets}))});
    t.estado='LISTO_SALIDA';
  }
  if(f.tipo==='RUTA'&&f.parada!==undefined&&!f.via){
    const q=t.paradas[f.parada];q.real.llegada=abs;q.estado='EN_DESTINO';
    A5(s,{caso:q.caso,para:'A1',nivel:'ejecuta',titulo:`Viaje ${t.id}: llegó a ${q.nombreCliente} a las ${hhmm(abs)}`,detalle:`La entrega ${q.n} aún no está acreditada: falta descargar y verificar.`,regla:'TMS-06 La llegada del GPS no acredita la entrega.'});
  }
  if(f.tipo==='VERIFICACION'){
    const q=t.paradas[f.parada];
    if(t.iot)pasoTermico(s,t,abs);   // la temperatura se integra hasta el instante de la verificación antes de decidir
    const ok=ganchos.acreditar?ganchos.acreditar(s,t,q,abs):true;
    q.estado='ACREDITADA';q.real.fin=abs;q.real.dentro=abs<=t.plan.paradas[f.parada].hasta+1e-6;
    t.estado='ENTREGA_ACREDITADA';
  }
  if(f.tipo==='RETORNO'){t.real.retornoAbs=abs;}
  if(f.tipo==='LIMPIEZA')cerrar(s,t,abs);
  return true;
}

// Desplaza el resto del plan (a partir de la fase `desde`) `min` minutos, rehaciendo las rutas a la hora real con el tráfico de ese momento.
export function desplazarDesde(s,t,desde,min){
  const i=t.plan.fases.indexOf(desde);
  const delta=Math.max(0,min);if(delta<=0)return;
  for(let k=i;k<t.plan.fases.length;k++){t.plan.fases[k].ini+=delta;t.plan.fases[k].fin+=delta;}
  desde.iniciada=false;
  for(const l of t.plan.legs){if(l.ini>=desde.ini-delta-1e-6){l.ini+=delta;l.fin+=delta;for(const x of l.tramos){x.t0+=delta;x.t1+=delta;}}}
  for(const p of t.plan.paradas){p.llegada+=delta;p.inicioServicio+=delta;p.fin+=delta;p.tarde=redondear(Math.max(0,p.fin-p.hasta),1);p.dentro=p.fin<=p.hasta+1e-6;}
  t.plan.salidaAbs+=desde.tipo==='RUTA'?delta:0;t.plan.retornoAbs+=delta;t.plan.finAbs+=delta;
  t.real.retrasoSalida=(t.real.retrasoSalida||0)+delta;
}

function salir(s,t,abs){
  // Calidad manda: si algún lote quedó bloqueado, esa entrega no sale y el viaje se rehace sin ella.
  const retenidas=[];
  for(const {q,c,e} of entregasDe(s,t).filter(x=>tipoPendiente(x.q))){const m=ganchos.verificarSalida?ganchos.verificarSalida(s,c,e):null;if(m)retenidas.push({q,c,e,m});}
  if(retenidas.length){
    for(const r of retenidas)ganchos.retener(s,r.c,r.e,r.m);
    if(!t.paradas.some(q=>tipoPendiente(q)&&!retenidas.some(r=>r.q.id===q.id))){t.estado='CANCELADO';liberarCancelado(s,t,'Calidad retiene toda la carga');return false;}
    replanificar(s,t,{abs,quitar:retenidas.map(r=>r.q.id),motivo:'Calidad retiene una carga'});
    return false;
  }
  t.real.salidaAbs=abs;t.estado='EN_RUTA';
  const v=vehiculo(s,t.vehiculo);
  for(const {q,c,e} of entregasDe(s,t).filter(x=>tipoPendiente(x.q)))if(ganchos.despachar)ganchos.despachar(s,c,e,t,abs);
  A5(s,{caso:R(s,t),para:'A6',nivel:t.real.retrasoSalida?'alerta':'ejecuta',titulo:`Viaje ${t.id} en ruta: sale ${hhmm(abs)}${t.real.retrasoSalida?` (${Math.round(t.real.retrasoSalida)} min más tarde de lo previsto)`:''}`,
    detalle:`${t.vehiculo} · ${t.conductor}. ${t.paradas.filter(tipoPendiente).length} parada(s), ${t.plan.km} km. Llegada prevista ${t.plan.paradas.map((x,i)=>`${t.paradas[i].nombreCliente} ${hhmm(x.llegada)}`).join(' · ')}.`,regla:'TMS-04 Sale el día comprometido; el stock sale del almacén al despachar.'});
  return true;
}

// Cierre: libera recursos, calcula costos reales, registra mantenimiento y los indicadores.
function cerrar(s,t,abs){
  const v=vehiculo(s,t.vehiculo),T=tms(s),horas=(abs-t.plan.iniAbs)/60;
  const horasRuta=(t.plan.retornoAbs-t.plan.salidaAbs)/60,tl={iniAbs:t.plan.iniAbs,finAbs:abs,salidaAbs:t.plan.salidaAbs,retornoAbs:t.plan.retornoAbs,km:t.plan.km};
  const cho=conductor(s,t.conductor),auxs=t.auxiliares.map(id=>auxiliar(s,id)).filter(Boolean);
  const real=costoDeViaje(s,{v,tl,conductor:cho?{id:cho.id,costoH:cho.costoH,temporal:cho.temporal,incluido:cho.incluidoEnVehiculo}:null,aux:auxs.map(a=>({id:a.id,costoH:a.costoH,temporal:a.temporal}))});
  const c0=t.paradas[0].caso;
  // Lo temporal se paga por lo realmente trabajado: horas del personal y exceso de horas o km del vehículo externo.
  const extras=[];
  if(cho?.temporal&&!cho.incluidoEnVehiculo)extras.push(['EXT_CONDUCTOR',horas,`Conductor ${cho.id}, ${redondear(horas,2)} h`]);
  for(const a of auxs.filter(x=>x.temporal))extras.push(['EXT_AUXILIAR',horas,`Auxiliar ${a.id}, ${redondear(horas,2)} h`]);
  if(v?.temporal){
    const tf=TARIFAS_TMS.find(x=>x.id===v.tarifa),extraH=Math.max(0,horasRuta+(t.plan.salidaAbs-t.plan.iniAbs)/60-tf.baseHoras),extraK=Math.max(0,t.plan.km-tf.baseKm);
    if(extraH>0.05)extras.push([tf.frio?'EXT_HORA_FRIO':'EXT_HORA_SECO',extraH,`Horas adicionales de ${v.id}`]);
    if(extraK>0.05)extras.push([tf.frio?'EXT_KM_FRIO':'EXT_KM_SECO',extraK,`Km adicionales de ${v.id}`]);
  }
  for(const [tar,cant,txt] of extras){const r=contratar(s,{tarifa:tar,cantidad:cant,caso:c0,agente:'A5',motivo:`${txt} del viaje ${t.id}`});t.contratos.push({gasto:r.id,tarifa:tar,concepto:txt,base:r.base,previo:false});}
  t.costo.efectivo=real;
  t.costo.comprometido=redondear(suma(t.contratos,x=>x.base),2);
  // Liberar recursos; los temporales se retiran y quedan en el historial.
  for(const [lista,id] of [[s.vehiculos,t.vehiculo],[s.conductores,t.conductor],...t.auxiliares.map(a=>[s.auxiliares,a])]){
    const r=lista.find(x=>x.id===id);if(!r)continue;
    if(r.temporal){r.activo=false;r.estado='RETIRADO';r.retiradoAbs=abs;}else if(r.estado==='EN_USO')r.estado='DISPONIBLE';
  }
  for(const p of T.proveedores)for(const u of p.usos.filter(u=>u.viaje===t.id))u.estado='LIBERADO';
  // PM/EAM: kilometraje y horas alimentan el mantenimiento preventivo (no hay fallas automáticas en modo normal).
  if(v){v.kmAcum=redondear((v.kmAcum||0)+t.plan.km,2);v.horasMotor=redondear((v.horasMotor||0)+horasRuta,2);v.km=redondear((v.km||0)+t.plan.km,2);
    v.combustible.nivelL=Math.max(v.combustible.tanqueL*TMS_CFG.combustible.reservaPct,redondear(v.combustible.nivelL-t.costo.efectivo.combustibleL,1));}
  // Indicadores para BI.
  const b=T.bi;
  t.paradas.forEach((q,i)=>{b.puntualidad.push({viaje:t.id,parada:q.id,dentro:!!q.real.dentro,tardeMin:redondear(Math.max(0,(q.real.fin||abs)-t.plan.paradas[i].hasta),1),abs});
    if(t.etaInicial?.[i]!==undefined)b.eta.push({viaje:t.id,parada:q.id,errorMin:redondear(Math.abs((q.real.fin||abs)-t.etaInicial[i]),1)});});
  b.kmTotal=redondear(b.kmTotal+t.plan.km,2);b.kmVacio=redondear(b.kmVacio+t.plan.kmVacio,2);
  b.tiempos.push({viaje:t.id,cicloMin:redondear(abs-t.plan.iniAbs,0),planMin:redondear(t.plan.finAbs-t.plan.iniAbs,0)});
  for(const x of t.carga.porProducto.filter(y=>y.frio))b.termico.push({viaje:t.id,producto:x.producto,cumple:!evaluarTermico(t,x.producto).retener,max:evaluarTermico(t,x.producto).max});
  t.estado='FINALIZADO';t.real.finAbs=abs;
  // Se descarta la geometría pesada; queda el resumen para el historial.
  t.traza=decimar(t.plan.legs);
  for(const l of t.plan.legs){delete l.geom;delete l.cum;}
  emitirDoc(s,t,'REGISTRO_TEMPERATURA',{vehiculo:t.vehiculo,lecturas:t.tel.filter((_,i)=>i%2===0).map(x=>({hora:hhmm(x.t),aire:x.aire,producto:x.nucleo,gps:x.gps}))});
  emitirDoc(s,t,'CIERRE_VIAJE',{viaje:t.id,km:t.plan.km,horas:redondear(horas,2),costoPrevisto:t.costo.previsto.total,costoEfectivo:real.total,entregas:t.paradas.map(q=>({entrega:q.id,cliente:q.nombreCliente,acreditada:q.estado==='ACREDITADA',dentroDeVentana:!!q.real.dentro}))});
  A5(s,{caso:c0,para:'A6',nivel:'ejecuta',titulo:`Viaje ${t.id} finalizado: ${t.paradas.filter(q=>q.real.dentro).length} de ${t.paradas.length} entrega(s) dentro de ventana`,
    detalle:`${t.plan.km} km en ${redondear(horas,1)} h. Costo previsto S/ ${t.costo.previsto.total}, real S/ ${real.total}${t.temporal?` (temporales retirados: ${[t.vehiculo,t.conductor,...t.auxiliares].filter(id=>/EXT/.test(id)).join(', ')})`:''}.`,regla:'TMS-09 El viaje se cierra con costo real, kilometraje y horas; los temporales se retiran y quedan en el historial.'});
}
const decimar=legs=>legs.map(l=>({tipo:l.tipo,km:l.km,geom:(l.geom||[]).filter((_,i,a)=>i%3===0||i===a.length-1)}));

// ---------- Espejo por entrega: lo que el cliente y el resto de agentes ya consumían (e.viaje) ----------
export function espejar(s,t,abs){
  for(const {q,c,e} of entregasDe(s,t)){
    if(e.guia){   // la guía refleja siempre el vehículo y el chofer vigentes del viaje (reemplazos, externos)
      const vv=vehiculo(s,t.vehiculo),tb=t.transbordos?.at(-1);
      e.guia.vehiculo=t.vehiculo;e.guia.conductor=t.conductor;e.guia.externo=!!vv?.temporal;
      if(tb)e.guia.reemplazo={de:tb.de,a:tb.a};
    }
    if(e.estado!=='EN_RUTA'||!e.viaje)continue;
    const idx=t.paradas.findIndex(x=>x.id===q.id);
    const legs=t.plan.legs.filter(l=>l.parada===idx&&!l.cerrada&&l.geom),leg=legs.find(l=>l.fin>abs)||legs.at(-1);
    if(!leg)continue;
    const pos=posicionEnRuta(leg,Math.min(abs,leg.fin)),resto=[pos.p,...leg.geom.slice((pos.i??0)+1)].filter(Boolean);
    e.viaje.tramos=[{ruta:'TMS',nombre:leg.tramos.map(x=>x.nombre)[0]||'Ruta',desde:abs*60000,hechoMin:0,minutos:Math.max(0,leg.fin-Math.max(abs,leg.ini)),puntos:resto.length>1?resto:null}];
    e.viaje.escala=1;e.viaje.salidaMin=minDeAbs(abs);e.viaje.viajeId=t.id;e.viaje.etaAbs=t.plan.paradas[idx].llegada;
  }
}

// ---------- Reloj: cada borde de fase y cada muestra de telemetría es un evento ----------
fuenteDeEventos(s=>{
  const ahora=absDe(s);let m=null;
  const cand=x=>{if(x>ahora+1e-6&&(m===null||x<m))m=x;};
  for(const t of tms(s).viajes.filter(viajeVigente)){
    for(const f of t.plan.fases.slice(t.cursor)){cand(f.ini+1e-4);cand(f.fin+1e-4);}
    if(t.iot&&ahora<t.plan.finAbs){const iv=TMS_CFG.telemetriaMin;cand((Math.floor(ahora/iv)+1)*iv+1e-4);}
  }
  return m;
});

// ---------- Cancelación de una parada (reprogramación o anulación) ----------
export function quitarEntrega(s,c,e,motivo){
  const t=viajeDeEntrega(s,c,e);if(!t)return null;
  const id=`${c.id}:${e.n}`;
  if(!['PROGRAMADO','EN_PREPARACION','EN_CARGA','LISTO_SALIDA'].includes(t.estado))return t;
  const resto=t.paradas.filter(q=>q.id!==id);
  if(!resto.length){
    t.estado='CANCELADO';liberarCancelado(s,t,motivo);return t;
  }
  const ps=resto.map(q=>({...q,carga:cargaDeLineas(s,q.lineas)}));
  const fijo=vehiculo(s,t.vehiculo)?.temporal?null:t.vehiculo;
  const r=mejorOpcion(s,{fecha:t.fecha,paradas:ps,excluirViaje:t.id,fijarVehiculo:fijo,permitirTemporales:false}).opcion||mejorOpcion(s,{fecha:t.fecha,paradas:ps,excluirViaje:t.id,fijarVehiculo:fijo,permitirTemporales:true}).opcion;
  if(r){aplicarOpcion(s,t,r,{reemplaza:false});t.paradas=r.paradas.map(q=>({...q,estado:q.estado||'PENDIENTE',real:q.real||{}}));emitirPlan(s,t,{motivo:`sale la entrega ${e.n}: ${motivo}`});return t;}
  // Sin plan posible para las paradas que quedan: el viaje se cancela y cada una vuelve a buscar camión con la política del TMS.
  t.estado='CANCELADO';liberarCancelado(s,t,motivo);
  for(const q of resto){
    const [cc,nn]=q.id.split(':'),c2=s.casos.find(k=>k.id===cc),e2=c2?.entregas?.find(k=>String(k.n)===nn);
    if(!c2||!e2)continue;
    try{const n=asignarEntrega(s,c2,e2,{actor:'Agente de Transporte'});e2.transporte={viaje:n.id,vehiculo:n.vehiculo,reservado:s.hoy};}catch(err){if(err?.name!=='ReglaError')throw err;delete e2.transporte;}
  }
  return t;
}
function liberarCancelado(s,t,motivo){
  const T=tms(s);
  for(const [lista,id] of [[s.vehiculos,t.vehiculo],[s.conductores,t.conductor],...t.auxiliares.map(a=>[s.auxiliares,a])]){
    const r=lista.find(x=>x.id===id);if(r?.temporal){r.activo=false;r.estado='RETIRADO';}
  }
  for(const p of T.proveedores)for(const u of p.usos.filter(u=>u.viaje===t.id))u.estado='LIBERADO';
  A5(s,{caso:t.paradas[0].caso,nivel:'ejecuta',titulo:`Viaje ${t.id} cancelado: ${motivo}`,detalle:'Se liberan vehículo, conductor y auxiliares; el servicio temporal se cancela sin costo adicional.',regla:'TMS-09 Un viaje sin entregas se cancela y libera sus recursos.'});
}

// ---------- Replanificación desde la posición actual (incidencias, cambios de recursos, paradas que salen del viaje) ----------
// Nunca reinicia desde la planta: el vehículo termina el tramo en que está y desde ese nodo se calcula la ruta restante con los eventos vigentes.
const cumGeom=g=>{const c=[0];for(let i=1;i<g.length;i++)c.push(c[i-1]+kmGeo(g[i-1],g[i]));return c;};
export const tipoPendiente=q=>q.estado!=='ACREDITADA'&&q.estado!=='RETIRADA';
export function replanificar(s,t,{abs=absDe(s),detenerMin=0,quitar=[],evitar=[],motivo='',via=null}={}){
  const v=vehiculo(s,t.vehiculo),pbv=v.pbv,fecha=t.fecha,fases=t.plan.fases,cur=Math.min(t.cursor,fases.length-1),f=fases[cur];
  if(f.tipo==='LIMPIEZA'||f.tipo==='DETENIDO'||t.cursor>=fases.length)return {ok:true,omitido:true};
  const d=Math.max(0,detenerMin),auxN=t.auxiliares.length;
  for(const id of quitar){const q=t.paradas.find(x=>x.id===id);if(q)q.estado='RETIRADA';}
  const rest=t.paradas.map((q,i)=>({...q,idx:i,carga:cargaDeLineas(s,q.lineas)})).filter(tipoPendiente);
  const restoNoActual=idx=>rest.filter(q=>q.idx!==idx);
  const nuevasFases=[],nuevosLegs=[],plan=[];
  let hasta=null;     // índice hasta el que se conserva el plan anterior
  let nodoIni,tIni,legsBase=t.plan.legs.length,kmPrevio=0;
  const quedaPlan=(k)=>{if(plan.length){t.plan.paradas[k]=plan.at(-1);plan.length=0;}};
  if((f.tipo==='RUTA'&&f.iniciada)||f.tipo==='RETORNO'){
    const leg=t.plan.legs[f.leg],pos=posicionEnRuta(leg,Math.min(abs,leg.fin-1e-6)),tr=pos.tramo;
    const trazaG=[...leg.geom.slice(0,(pos.i??0)+1),pos.p];
    const resto=[pos.p,...leg.geom.slice((pos.i??0)+1,tr.i1+1)],restoKm=cumGeom(resto).at(-1),tFinTramo=Math.max(abs,tr.t1)+d;
    const objetivo=f.tipo==='RUTA'&&tipoPendiente(t.paradas[f.parada])?{...rest.find(q=>q.idx===f.parada)}:(rest[0]||null);
    const nodoDestino=objetivo?objetivo.nodo:PLANTA_NODO;
    const nb=tr.b==='PUNTO'?tr.a:tr.b;   // en el acceso al cliente se recalcula desde el último nodo de la red
    const r1=via?rutaCache(s,{desde:nb,hasta:via.nodo,abs:tFinTramo,pbv,evitar}):null;
    if(via&&!r1)return {ok:false,motivo:'No hay camino hacia el punto de reabastecimiento.'};
    const tSalidaVia=r1?r1.fin+via.min:tFinTramo;
    const r2=conAcceso(rutaCache(s,{desde:via?via.nodo:nb,hasta:nodoDestino,abs:tSalidaVia,pbv,evitar}),{hasta:objetivo?.punto||null,factor:factorRed(s,tSalidaVia)});
    if(!r2)return {ok:false,motivo:`No hay camino transitable desde la posición actual hacia ${objetivo?objetivo.nombreCliente:'la planta'}.`};
    const rPrim=r1||r2;
    t.traza.push({geom:dec(trazaG),hasta:abs,leg:f.leg});
    leg.geom=trazaG;leg.cum=cumGeom(trazaG);leg.km=redondear(pos.km,3);leg.fin=abs;leg.cerrada=true;leg.tramos=leg.tramos.filter(x=>x.t0<abs-1e-6).map(x=>x.t1>abs?{...x,t1:abs,k1:pos.km}:x);
    const geom=[...resto,...rPrim.geom.slice(1)],off=resto.length-1;
    const tipoLeg=objetivo?(objetivo.idx===0?'IDA':'ENTRE_PARADAS'):'RETORNO';
    const combinado={tipo:tipoLeg,parada:objetivo?objetivo.idx:null,ini:abs+d,fin:rPrim.fin,km:redondear(restoKm+rPrim.km,3),geom:dec(geom),cum:cumGeom(geom).map(x=>redondear(x,3)),
      tramos:[{...tr,t0:abs+d,t1:tFinTramo,k0:0,k1:restoKm,i0:0,i1:off},...rPrim.tramos.map(x=>({...x,k0:x.k0+restoKm,k1:x.k1+restoKm,i0:x.i0+off,i1:x.i1+off}))]};
    t.plan.legs=t.plan.legs.slice(0,f.leg+1);t.plan.legs.push(combinado);
    nuevasFases.push({...f,fin:abs,terminada:true,iniciada:true,truncada:true});
    if(d>0)nuevasFases.push({tipo:'DETENIDO',ini:abs,fin:abs+d,fijo:{p:dec([pos.p])[0],rumbo:pos.rumbo||0},iniciada:true,motivo});
    const base={ini:abs+d,fin:rPrim.fin,iniciada:true,leg:t.plan.legs.length-1};
    nuevasFases.push(objetivo?{tipo:'RUTA',parada:objetivo.idx,via:!!via,...base}:{tipo:'RETORNO',via:!!via,...base});
    let tt=rPrim.fin,nodoAct=nodoDestino;
    if(via){
      nuevasFases.push({tipo:'DETENIDO',ini:r1.fin,fin:tSalidaVia,fijo:{p:dec([nodoRed(via.nodo).p])[0],rumbo:0},motivo:via.motivo||'Reabastecimiento'});
      t.plan.legs.push({...r2,parada:objetivo?objetivo.idx:null,tipo:tipoLeg,geom:dec(r2.geom),cum:r2.cum.map(x=>redondear(x,3))});
      nuevasFases.push(objetivo?{tipo:'RUTA',parada:objetivo.idx,ini:tSalidaVia,fin:r2.fin,leg:t.plan.legs.length-1}:{tipo:'RETORNO',ini:tSalidaVia,fin:r2.fin,leg:t.plan.legs.length-1});
      tt=r2.fin;
    }
    if(objetivo){
      tt=atenderParada(s,{fecha,p:objetivo,i:objetivo.idx,llegada:tt,auxN,fases:nuevasFases,plan});quedaPlan(objetivo.idx);
      const sig=restoNoActual(objetivo.idx);
      const r=tramosDeParadas(s,{fecha,v,paradas:sig,nodo:nodoAct,t:tt,auxN,pbv,fases:nuevasFases,legs:t.plan.legs,plan,desdePunto:objetivo.punto||null});
      if(!r.ok)return r;
      asignarPlan(t,plan,sig);tt=r.t;nodoAct=r.nodo;
      const c=cierreDeViaje(s,{v,pbv,nodo:nodoAct,t:tt,fases:nuevasFases,legs:t.plan.legs,desdePunto:r.punto});
      if(!c.ok)return c;
      t.plan.retornoAbs=c.retornoAbs;t.plan.finAbs=c.finAbs;
    }else{
      nuevasFases.push({tipo:'LIMPIEZA',ini:tt,fin:tt+TMS_CFG.tiempos.limpieza});
      t.plan.retornoAbs=tt;t.plan.finAbs=tt+TMS_CFG.tiempos.limpieza;
    }
    t.plan.fases=[...fases.slice(0,cur),...nuevasFases];t.cursor=cur+1;
  }else{
    // Antes de salir o dentro de una parada: se conserva lo hecho y se rehace lo que sigue.
    let anclaIdx,nodo,tt;
    const enParada=f.parada!==undefined&&['ESPERA','REGISTRO_CLIENTE','DESCARGA','VERIFICACION'].includes(f.tipo);
    if(enParada){
      const k=f.parada;
      if(quitar.includes(t.paradas[k]?.id)){
        nuevasFases.push({...f,fin:abs,terminada:true,iniciada:true,truncada:true});anclaIdx=cur;nodo=t.paradas[k].nodo;tt=abs+d;
      }else{
        const ultimo=fases.findIndex((x,i)=>i>=cur&&x.tipo==='VERIFICACION'&&x.parada===k);
        if(d>0)for(let i=cur;i<=ultimo;i++){if(i===cur)fases[i].fin+=d;else{fases[i].ini+=d;fases[i].fin+=d;}}
        anclaIdx=ultimo;nodo=t.paradas[k].nodo;tt=fases[ultimo].fin;
        if(d>0&&t.plan.paradas[k]){const p=t.plan.paradas[k];p.fin+=d;p.tarde=redondear(Math.max(0,p.fin-p.hasta),1);p.dentro=p.fin<=p.hasta+1e-6;}
      }
    }else{
      const reg=fases.findIndex(x=>x.tipo==='REGISTRO');
      anclaIdx=reg;nodo=PLANTA_NODO;tt=Math.max(fases[reg].fin,abs)+d;
      if(d>0){fases[reg].fin=tt;t.plan.salidaAbs=tt;}
    }
    const sig=rest.filter(q=>enParada?q.idx!==f.parada:true);
    const maxLeg=Math.max(-1,...fases.slice(0,anclaIdx+1).map(x=>x.leg===undefined?-1:x.leg));
    t.plan.legs=t.plan.legs.slice(0,maxLeg+1);
    const r=tramosDeParadas(s,{fecha,v,paradas:sig,nodo,t:tt,auxN,pbv,fases:nuevasFases,legs:t.plan.legs,plan,desdePunto:enParada?(t.paradas[f.parada]?.punto||null):null});
    if(!r.ok)return r;
    asignarPlan(t,plan,sig);
    const c=cierreDeViaje(s,{v,pbv,nodo:r.nodo,t:r.t,fases:nuevasFases,legs:t.plan.legs,desdePunto:r.punto});
    if(!c.ok)return c;
    t.plan.fases=[...fases.slice(0,anclaIdx+1),...nuevasFases];
    if(!enParada&&f.tipo!=='RUTA')t.plan.salidaAbs=tt;
    t.plan.retornoAbs=c.retornoAbs;t.plan.finAbs=c.finAbs;
    if(quitar.length&&enParada&&quitar.includes(t.paradas[f.parada]?.id)){t.cursor=cur+1;}
  }
  t.plan.legs=t.plan.legs.map(l=>l.geom?compactarLeg(l):l);
  // Totales, costos y documentos con nueva versión.
  t.plan.kmIda=redondear(suma(t.plan.legs.filter(l=>l.tipo!=='RETORNO'),l=>l.km),2);t.plan.kmVacio=redondear(suma(t.plan.legs.filter(l=>l.tipo==='RETORNO'),l=>l.km),2);t.plan.km=redondear(t.plan.kmIda+t.plan.kmVacio,2);
  t.carga=cargaDeLineas(s,t.paradas.filter(tipoPendiente).flatMap(q=>q.lineas));
  t.costo.previsto=costoDeViaje(s,{v,tl:{iniAbs:t.plan.iniAbs,finAbs:t.plan.finAbs,salidaAbs:t.plan.salidaAbs,retornoAbs:t.plan.retornoAbs,km:t.plan.km},conductor:(c=>c?{id:c.id,costoH:c.costoH,temporal:c.temporal,incluido:c.incluidoEnVehiculo}:null)(conductor(s,t.conductor)),aux:t.auxiliares.map(id=>auxiliar(s,id)).filter(Boolean).map(a=>({id:a.id,costoH:a.costoH,temporal:a.temporal}))});
  t.replanes++;t.version++;
  emitirDoc(s,t,'HOJA_RUTA',{viaje:t.id,version:t.version,salida:hhmm(t.plan.salidaAbs),retorno:hhmm(t.plan.retornoAbs),km:t.plan.km,motivo,paradas:t.paradas.filter(tipoPendiente).map(q=>({cliente:q.nombreCliente,fin:hhmm(t.plan.paradas[t.paradas.indexOf(q)].fin)}))},{nota:motivo});
  return {ok:true};
}
function asignarPlan(t,plan,lista){lista.forEach((q,i)=>{if(plan[i])t.plan.paradas[q.idx]=plan[i];});plan.length=0;}

// ---------- Cambio de ventana de una entrega: se revalida contra el viaje ----------
export function actualizarVentana(s,c,e){
  const t=viajeDeEntrega(s,c,e);if(!t)return {ok:true};
  const i=t.paradas.findIndex(q=>q.id===`${c.id}:${e.n}`),q=t.paradas[i],v=ventanaEntrega(s,c,e),antes={ventana:q.ventana,desdeMin:q.desdeMin,hastaMin:q.hastaMin};
  const nuevo=()=>{q.ventana={desde:v.desde,hasta:v.hasta};q.desdeMin=minDeHora(v.desde);q.hastaMin=minDeHora(v.hasta);};
  const volver=()=>Object.assign(q,antes);
  nuevo();
  if(!['PROGRAMADO','EN_PREPARACION','EN_CARGA','LISTO_SALIDA'].includes(t.estado)){volver();return {ok:false,motivo:'el viaje ya salió.'};}
  const ps=t.paradas.filter(tipoPendiente).map(x=>({...x,carga:cargaDeLineas(s,x.lineas)}));
  const temporal=vehiculo(s,t.vehiculo)?.temporal;
  if(temporal){
    const base=absDeFecha(s,t.fecha,0),pl=t.plan.paradas[i];
    pl.hasta=base+q.hastaMin;pl.tarde=redondear(Math.max(0,pl.fin-pl.hasta),1);pl.dentro=pl.fin<=pl.hasta+1e-6;
    if(!pl.dentro||pl.inicioServicio<base+q.desdeMin-1e-6){volver();pl.hasta=base+antes.hastaMin;pl.tarde=redondear(Math.max(0,pl.fin-pl.hasta),1);pl.dentro=pl.fin<=pl.hasta+1e-6;return {ok:false,motivo:'el vehículo temporal asignado no llega en ese horario.'};}
  }else{
    const r=mejorOpcion(s,{fecha:t.fecha,paradas:ps,excluirViaje:t.id,fijarVehiculo:t.vehiculo,permitirTemporales:false});
    if(!r.opcion){volver();return {ok:false,motivo:r.rechazos[0]?.motivo||'no hay recursos propios libres en ese horario.'};}
    aplicarOpcion(s,t,r.opcion,{reemplaza:true});t.conductor=r.opcion.conductor.id;t.auxiliares=r.opcion.aux.map(a=>a.id);
    emitirPlan(s,t,{motivo:`cambio de ventana de la entrega ${e.n}`});
  }
  if(e.guia&&ganchos.rutaGuia)e.guia.ruta=ganchos.rutaGuia(s,t,i);
  return {ok:true};
}
const minDeHora=h=>{const m=/^(\d{1,2}):(\d{2})$/.exec(String(h||''));return m?Number(m[1])*60+Number(m[2]):0;};
