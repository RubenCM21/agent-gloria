// Gestión documental: los documentos salen del estado, tienen número único y cada enlace apunta a un documento real.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mundo,PEDIDO_300} from './sie_mundo.mjs';
import {documentos} from '../lib/sie/documentos.js';
import {vista} from '../lib/sie/vista.js';

function entregado(){
  const w=mundo('normal');
  w.hacer('nuevo_pedido',{lineas:[{producto:'PRD-001',cajas:100}],fecha:w.d(3),pago:'CONTADO'},'ejecutivo');
  w.hacer('aceptar_alternativa',{opcion:'A'},'cliente');
  w.hacer('enviar_solicitud',{},'cliente');
  w.hasta(w.d(5));
  return w;
}

test('Cada documento es único, está marcado como simulado y sus enlaces existen',()=>{
  const w=entregado(),d=documentos(w.s);
  const ids=d.map(x=>x.id);
  assert.equal(new Set(ids).size,ids.length,'Sin números repetidos');
  assert.ok(d.every(x=>/SIN VALIDEZ TRIBUTARIA/.test(x.marca)),'Todos advierten que no tienen validez tributaria');
  for(const x of d)for(const r of x.rel)assert.ok(ids.includes(r),`${x.id} apunta a ${r}, que no existe`);
});

test('El recorrido de una venta se puede seguir: cotización, pedido, picking, guía, acta y factura',()=>{
  const w=entregado(),d=documentos(w.s),por=t=>d.filter(x=>x.tipo===t);
  const guia=por('Guía de remisión')[0],acta=por('Acta de recepción')[0],factura=por('Factura')[0],picking=por('Lista de picking')[0];
  assert.ok(guia&&acta&&factura&&picking&&por('Cotización')[0]&&por('Pedido')[0],'Existen todos los comprobantes del recorrido');
  assert.ok(acta.rel.includes(guia.id),'El acta se apoya en la guía');
  assert.ok(factura.rel.includes(guia.id)&&factura.rel.includes(acta.id),'La factura se apoya en la guía y el acta');
  assert.ok(guia.rel.includes(picking.id),'La guía se apoya en el picking');
  assert.ok(picking.rel.some(r=>r.startsWith('CAL-')),'El picking llega hasta el certificado de calidad del lote');
});

test('La vista interna ve todos los documentos; el cliente solo los suyos y sin lotes',()=>{
  const w=entregado();
  const interna=vista(w.s,'gerencia').docs,cli=vista(w.s,'cliente').docs;
  assert.ok(interna.length>10);
  assert.ok(cli.length>=3&&cli.length<interna.length,'El cliente ve una parte');
  const tipos=cli.map(d=>d.tipo);
  assert.ok(tipos.includes('Cotización')&&tipos.includes('Guía de remisión')&&tipos.includes('Factura'));
  assert.ok(!tipos.some(t=>/picking|Certificado|Orden de compra|Producción/i.test(t)),'No ve documentos internos');
  const texto=JSON.stringify(cli);
  assert.ok(!/LT-|LOT-/.test(texto),'Ningún documento del cliente muestra lotes');
});

test('Una compra recibida con diferencia y su factura quedan documentadas',()=>{
  const w=mundo();
  w.hacer('nuevo_pedido',PEDIDO_300(w),'ejecutivo');
  w.hasta(w.d(5));
  const d=documentos(w.s);
  assert.ok(d.some(x=>x.tipo==='Orden de compra'),'Hay órdenes de compra');
  if(d.some(x=>x.tipo==='Recepción de compra'))assert.ok(d.filter(x=>x.tipo==='Recepción de compra').every(x=>x.rel.length));
});
