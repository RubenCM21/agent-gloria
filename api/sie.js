// API del Centro de Operaciones SIE. Una sola función: lectura de la vista, acciones, chat y laboratorios.
import {respuesta,errorJson,metodo,falla} from '../lib/http.js';
import {ESCENARIOS} from '../lib/sie/maestro.js';
import {nuevaSesion,tick} from '../lib/sie/orquestador.js';
import {ejecutar} from '../lib/sie/motor.js';
import {activarActividad} from '../lib/sie/actividad.js';
import {escenarioOperativo,reiniciarAlameda} from '../lib/sie/escenario.js';
import {traza} from '../lib/sie/torre.js';
import {responder} from '../lib/sie/asistente.js';
import {ROLES,hoyLima} from '../lib/sie/base.js';
import {conSesion} from '../lib/sie/persistencia.js';
import {vista} from '../lib/sie/vista.js';
import {interpretarTurno,atender} from '../lib/sie/conversacion.js';
import {gestionarConversacion} from '../lib/sie/conversacion_acciones.js';
import {chatDe,idCliente} from '../lib/sie/conversaciones.js';
import {avisarCliente} from '../lib/sie/avisos.js';
import {redactarResumen,hechosDelCaso} from '../lib/sie/ia.js';
import {genealogia} from '../lib/sie/planta.js';
import {simularRuta} from '../lib/sie/logistica.js';
import {conciliarBanco,cotejo} from '../lib/sie/finanzas.js';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const rolValido=r=>ROLES[r]?r:'ejecutivo';

// Laboratorios: cálculos puros sobre datos escritos por el usuario; no cambian el estado del caso.
const LABORATORIOS={
  ruta:p=>simularRuta(p),
  cotejo:p=>{
    const n=k=>{const v=Number(p[k]);if(!Number.isFinite(v)||v<0)falla(`Dato inválido: ${k}.`);return v;};
    return cotejo({cantidadOC:n('cantidadOC'),precioOC:n('precioOC'),recibida:n('recibida'),facturada:n('facturada'),precioFactura:n('precioFactura')});
  },
  banco:p=>{
    const limpiar=(lista,nombre)=>{
      if(!Array.isArray(lista)||lista.length>200)falla(`${nombre}: envía hasta 200 movimientos.`);
      return lista.map(m=>{
        const importe=Number(m.importe);
        if(!m.ref||!Number.isFinite(importe)||!/^\d{4}-\d{2}-\d{2}$/.test(m.fecha||''))falla(`${nombre}: cada fila necesita referencia, fecha (AAAA-MM-DD) e importe.`);
        return {ref:String(m.ref).slice(0,40),fecha:m.fecha,importe,tipo:m.tipo==='EGRESO'?'EGRESO':'INGRESO',cuenta:String(m.cuenta||'BCP-SOLES-001').slice(0,30),moneda:String(m.moneda||'PEN').slice(0,3)};
      });
    };
    return conciliarBanco(limpiar(p.erp,'ERP'),limpiar(p.banco,'Banco'),{toleranciaImporte:Number(p.toleranciaImporte)||0,toleranciaDias:p.toleranciaDias===undefined?2:Number(p.toleranciaDias)});
  }
};

export default async function handler(req,res){
  try{
    metodo(req,['GET','POST']);
    const sesion=req.headers['x-demo-session'];
    if(typeof sesion!=='string'||!UUID.test(sesion))falla('Sesión ausente o inválida. Recarga la página.',400);
    if(req.method==='GET'){
      const rol=rolValido(req.query?.rol||new URL(req.url,'http://x').searchParams.get('rol'));
      const cliente=String(req.query?.cliente||new URL(req.url,'http://x').searchParams.get('cliente')||'').slice(0,40)||null;
      // Cada consulta es también el «reloj» del tiempo real: si un camión ya llegó a destino, el TMS registra la entrega y se guarda.
      const salida=await conSesion(sesion,s=>{
        // El reloj de simulación corre solo si está en marcha; lo que avanza sin guardarse se recalcula igual en la siguiente consulta.
        const copia=structuredClone(s);
        const migrada=!copia.actividad;                // una sesión guardada antes de la actividad automática se incorpora una sola vez
        if(migrada)activarActividad(copia);
        if(tick(copia,Date.now())||migrada){avisarCliente(s,copia);return {estado:copia,salida:vista(copia,rol,{cliente})};}
        return {salida:vista(copia,rol,{cliente})};
      });
      return respuesta(res,200,{ok:true,vista:salida});
    }
    const cuerpo=typeof req.body==='string'?JSON.parse(req.body||'{}'):req.body||{};
    const {accion,params={},idem=null}=cuerpo,rol=rolValido(cuerpo.rol);
    const cliente=typeof (cuerpo.cliente??params.cliente)==='string'?String(cuerpo.cliente??params.cliente).slice(0,40):null;
    if(typeof accion!=='string')falla('Falta la acción.');
    if(JSON.stringify(cuerpo).length>60000)falla('Solicitud demasiado grande.',413);

    if(accion==='reiniciar'){
      const escenario=ESCENARIOS[params.escenario]?params.escenario:'libre';
      const salida=await conSesion(sesion,previo=>{
        // Reinicio explícito: conserva los parámetros de la actividad automática (semilla y configuración) salvo que se indiquen otros.
        // «Reiniciar» vuelve al escenario operativo de hoy con el reloj en la hora real. Los escenarios guiados de laboratorio siguen disponibles por nombre.
        // «Reiniciar» borra solo el caso de La Alameda y deja todo lo demás donde iba; «todo» rearma el día completo.
        const s=params.escenario&&ESCENARIOS[params.escenario]&&params.escenario!=='libre'?nuevaSesion(escenario,{auto:true,hoy:hoyLima(),semilla:params.semilla??previo?.actividad?.semilla})
          :params.todo===true?escenarioOperativo():reiniciarAlameda(previo);
        return {estado:s,salida:vista(s,rol,{cliente})};});
      return respuesta(res,200,{ok:true,vista:salida});
    }
    if(accion==='conversacion'){
      // Nueva conversación, nueva negociación o cancelar la cotización: acciones explícitas, siempre sobre UN cliente.
      const modo=String(params.modo||'');
      if(!['nueva_conversacion','nueva_negociacion','cancelar_cotizacion'].includes(modo))falla('Acción de conversación desconocida.');
      const salida=await conSesion(sesion,s=>{const r=gestionarConversacion(s,{cliente,modo});return {estado:r.estado,salida:{vista:vista(r.estado,rol,{cliente:r.cliente}),respuesta:r.respuesta}};});
      return respuesta(res,200,{ok:true,...salida});
    }
    if(accion==='chat'){
      const mensaje=typeof params.mensaje==='string'?params.mensaje.trim():'';
      // Ubicación elegida en el mapa del chat: dirección y coordenadas (se validan en el servidor).
      const u=params.ubicacion,ubicacion=u&&typeof u==='object'&&typeof u.direccion==='string'&&Array.isArray(u.punto)&&u.punto.length===2?{direccion:u.direccion.trim().slice(0,160),punto:u.punto.map(Number)}:null;
      if(!mensaje||mensaje.length>600)falla('Escribe un mensaje de hasta 600 caracteres.');
      // La llamada a la IA se hace fuera de la transacción; las reglas se aplican sobre el estado vigente.
      // Cada mensaje trae su identificador: si llega dos veces (doble clic, reintento por lentitud) se procesa una sola vez y se devuelve el mismo resultado.
      const idem=typeof params.idem==='string'&&/^[\w-]{8,64}$/.test(params.idem)?params.idem:null;
      let salida=null;
      for(let intento=0;intento<3&&!salida;intento++){
        const previo=await conSesion(sesion,s=>({salida:{repetido:idem&&s.chatIdem?.[idem]?true:false}}));
        if(previo.repetido){salida=await conSesion(sesion,s=>({salida:{vista:vista(s,rol,{cliente}),respuesta:s.chatIdem[idem],repetido:true}}));break;}
        const antes=await conSesion(sesion,s=>({salida:s}));
        const turno=await interpretarTurno(antes,mensaje,{cliente});
        const largo=chatDe(antes,cliente).length;
        // Si la negociación avanzó mientras la IA interpretaba (otro mensaje u otra pestaña), se interpreta de nuevo contra el estado vigente.
        salida=await conSesion(sesion,s=>{
          if(idem&&s.chatIdem?.[idem])return {salida:{vista:vista(s,rol,{cliente}),respuesta:s.chatIdem[idem],repetido:true}};
          if(chatDe(s,cliente).length!==largo&&intento<2)return {salida:null};
          const r=atender(s,mensaje,turno,{cliente:idCliente(s,cliente),ubicacion});
          if(idem){const m=r.estado.chatIdem||(r.estado.chatIdem={});m[idem]=r.respuesta;const k=Object.keys(m);if(k.length>40)delete m[k[0]];}
          return {estado:r.estado,salida:{vista:vista(r.estado,rol,{cliente}),respuesta:r.respuesta}};});
      }
      if(!salida)falla('La conversación cambió mientras se procesaba tu mensaje. Vuelve a enviarlo.',409);
      return respuesta(res,200,{ok:true,...salida});
    }
    if(accion==='resumen_ia'){
      const hechos=await conSesion(sesion,s=>{
        const c=s.casos.find(x=>x.id===params.caso)||s.casos.at(-1);
        return {salida:c?hechosDelCaso(s,c):null};
      });
      if(!hechos)falla('Aún no hay un caso que resumir.');
      return respuesta(res,200,{ok:true,resumen:{...await redactarResumen(hechos),hechos}});
    }
    if(accion==='traza'){
      const salida=await conSesion(sesion,s=>({salida:traza(s,String(params.tipo||''),String(params.id||''))}));
      return respuesta(res,200,{ok:true,resultado:salida});
    }
    if(accion==='consultar'){
      const pregunta=typeof params.pregunta==='string'?params.pregunta.trim().slice(0,300):'';
      if(pregunta.length<4)falla('Escribe una pregunta de al menos 4 letras.');
      const r=await conSesion(sesion,s=>({salida:responder(s,pregunta)}));
      // Respuesta 100 % verificable: cada afirmación sale de un registro. No se pasa por un modelo de lenguaje para no arriesgar cifras inventadas.
      return respuesta(res,200,{ok:true,resultado:r});
    }
    if(accion==='genealogia'){
      const salida=await conSesion(sesion,s=>({salida:genealogia(s,params.lote)}));
      return respuesta(res,200,{ok:true,resultado:salida});
    }
    if(accion.startsWith('lab_')){
      const lab=LABORATORIOS[accion.slice(4)];
      if(!lab)falla('Laboratorio desconocido.');
      return respuesta(res,200,{ok:true,resultado:lab(params)});
    }

    const salida=await conSesion(sesion,s=>{
      const r=ejecutar(s,{accion,params,rol,idem});
      if(r.ok&&rol!=='cliente'&&!r.pendiente&&!r.duplicado)avisarCliente(s,r.estado);
      return {estado:r.estado,salida:{ok:r.ok,error:r.error,regla:r.regla,mensaje:r.mensaje,pendiente:r.pendiente,duplicado:r.duplicado,reintentos:r.reintentos||undefined,
        resultado:['enviar_solicitud','hito_pedido'].includes(accion)?r.resultado:undefined,vista:vista(r.estado,rol,{cliente})}};
    });
    respuesta(res,200,salida);
  }catch(err){
    if(err?.name==='ReglaError')return respuesta(res,err.status||400,{ok:false,error:err.message,regla:err.regla});
    if(err instanceof SyntaxError)return respuesta(res,400,{ok:false,error:'Solicitud mal formada.'});
    errorJson(res,err);
  }
}
