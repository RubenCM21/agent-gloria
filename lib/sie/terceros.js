// Terceros y contingencias: todo lo que el sistema contrata solo cuando los recursos propios no alcanzan.
// Cada servicio tiene su tarifa establecida (sintética), queda como gasto en Finanzas y se paga al vencimiento.
import {dinero,IGV,soles,siguienteId,registrar,exigir,sumarDias,fd} from './base.js';

// Tarifas en soles, sin IGV. Son datos de demostración, no precios reales de proveedores.
export const TARIFAS=[
  {id:'CAM_3T',nombre:'Camión de 3 t con chofer',unidad:'servicio',precio:280,kg:3000,m3:14,frio:false},
  {id:'CAM_8T',nombre:'Camión de 8 t con chofer',unidad:'servicio',precio:420,kg:8000,m3:32,frio:false},
  {id:'FRIO_3T',nombre:'Frigorífico de 3 t con chofer',unidad:'servicio',precio:380,kg:3000,m3:14,frio:true},
  {id:'CHOFER',nombre:'Chofer externo',unidad:'día',precio:150},
  {id:'HORA_EXTRA',nombre:'Hora extra de línea (cuadrilla)',unidad:'hora',precio:95},
  {id:'ENCARGADO',nombre:'Encargado temporal de turno',unidad:'turno',precio:220},
  {id:'MAQ_L-UHT',nombre:'Máquina tercerizada UHT',unidad:'hora',precio:420,linea:'L-UHT'},
  {id:'MAQ_L-EVA',nombre:'Máquina tercerizada de evaporada',unidad:'hora',precio:520,linea:'L-EVA'},
  {id:'MAQ_L-FRE',nombre:'Máquina tercerizada de fresca',unidad:'hora',precio:380,linea:'L-FRE'},
  {id:'MAQ_PRO_PRD-001',nombre:'Fabricación tercerizada UHT (EXT-PRO-01)',unidad:'caja',precio:60,producto:'PRD-001'},
  {id:'MAQ_PRO_PRD-002',nombre:'Fabricación tercerizada de evaporada (EXT-PRO-02)',unidad:'caja',precio:150,producto:'PRD-002'},
  {id:'MAQ_PRO_PRD-003',nombre:'Fabricación tercerizada de fresca (EXT-PRO-03)',unidad:'caja',precio:45,producto:'PRD-003'},
  {id:'MANT_EQUIPO',nombre:'Servicio técnico de montacargas',unidad:'servicio',precio:350},
  {id:'ALQ_EQUIPO',nombre:'Alquiler de montacargas con operador',unidad:'día',precio:420},
  {id:'OPERARIO_TEMP',nombre:'Operario temporal de almacén',unidad:'turno',precio:120},
  {id:'REPARACION_RACK',nombre:'Reparación de rack',unidad:'servicio',precio:600},
  {id:'SERVICIO_FRIO',nombre:'Servicio técnico de refrigeración',unidad:'servicio',precio:520},
  {id:'TECNICO_EXT',nombre:'Técnico especializado externo',unidad:'hora',precio:85},
  {id:'REPUESTO',nombre:'Repuesto de equipo (compra especial)',unidad:'unidad',precio:1},
  {id:'EQUIPO_AUX',nombre:'Alquiler de equipo auxiliar (bomba, generador, mesa de transferencia)',unidad:'día',precio:260},
  {id:'CISTERNA_TEMP',nombre:'Cisterna isotérmica temporal de 3 000 L con conductor',unidad:'servicio',precio:650},
  {id:'RECOLECTOR_TEMP',nombre:'Recolector isotérmico temporal con conductor',unidad:'servicio',precio:240}
];
export const HORAS_EXTRA_MAX=4;     // por línea y día; lo que falte se terceriza
export const PLAZO_PAGO_TERCEROS=7; // días

export const tarifa=(s,id)=>{const t=(s.tarifas||TARIFAS).find(x=>x.id===id)||TARIFAS.find(x=>x.id===id);exigir(t,`No hay tarifa para ${id}.`);return t;};

// Registra el servicio contratado y lo deja como gasto por pagar. Quien lo pide queda en la bitácora; Finanzas lo asienta.
export function contratar(s,{tarifa:id,cantidad=1,caso=null,agente,motivo,detalle='',precio=null}){
  const t0=tarifa(s,id),t=precio==null?t0:{...t0,precio:Number(precio)},q=Math.max(0.5,Number(cantidad)||1);
  const base=dinero(t.precio*q),igv=dinero(base*IGV),total=dinero(base+igv);
  const r={id:siguienteId(s,'CTG'),tarifa:id,nombre:t.nombre,unidad:t.unidad,cantidad:q,precio:t.precio,base,igv,total,caso,agente,motivo,detalle,fecha:s.hoy,vence:sumarDias(s.hoy,PLAZO_PAGO_TERCEROS),estado:'POR_PAGAR'};
  (s.contingencias||(s.contingencias=[])).push(r);
  registrar(s,{caso,agente:'A6',para:agente,nivel:'ejecuta',actor:'Agente de Finanzas operativas',titulo:`Registra el gasto ${r.id}: ${t.nombre} (${q} ${t.unidad}${q===1?'':'s'}) por ${soles(total)}`,
    detalle:`${motivo}. Se paga el ${fd(s,r.vence)}.`,regla:'FIN-05 Todo servicio de terceros tiene tarifa establecida, queda como gasto con su causa y se paga al vencimiento.',
    datos:[['Tarifa',`${soles(t.precio)} por ${t.unidad}`,'Tarifario'],['Base',soles(base),'Cálculo'],['IGV 18 %',soles(igv),'Cálculo'],['Total',soles(total),'Cálculo']]});
  return r;
}

// Finanzas paga sola los servicios de terceros al vencer su plazo.
export function pagarTerceros(s){
  let cambio=false;
  for(const g of (s.contingencias||[]).filter(x=>x.estado==='POR_PAGAR'&&x.vence<=s.hoy)){
    const ref=siguienteId(s,'PAG');
    s.movimientos.push({id:siguienteId(s,'MOV'),fecha:s.hoy,ref,tipo:'EGRESO',importe:g.total,cuenta:s.cuentaBancaria,moneda:s.moneda,doc:g.id,caso:g.caso});
    if(s.sistemas.BANCO)s.banco.push({id:siguienteId(s,'BCO'),fecha:s.hoy,ref,tipo:'EGRESO',importe:g.total,cuenta:s.cuentaBancaria,moneda:s.moneda,glosa:`Pago ${g.nombre}`});
    g.estado='PAGADA';g.pago={ref,monto:g.total,fecha:s.hoy};cambio=true;
    registrar(s,{caso:g.caso,agente:'A6',para:'Banco',nivel:'ejecuta',actor:'Agente de Finanzas operativas',titulo:`Pagó ${g.id}: ${soles(g.total)}`,detalle:`${g.nombre}. Referencia ${ref}.`,regla:'FIN-05 Los servicios de terceros se pagan al vencimiento.'});
  }
  return cambio;
}

export const gastoTotal=s=>dinero((s.contingencias||[]).reduce((t,g)=>t+g.base,0));
