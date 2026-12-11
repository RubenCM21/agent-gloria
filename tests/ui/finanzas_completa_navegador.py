# Prueba de navegador: Finanzas completa (A6). Recorre los dos modos (operativas y gerenciales), sus pestañas, sub-pestañas y los detalles que se abren al pulsar.
# Uso: node scripts/dev-server.mjs 3111 &  python3 -I tests/ui/finanzas_completa_navegador.py  (capturas en /tmp/shots, prefijo fin_)
from playwright.sync_api import sync_playwright
import uuid, sys

BASE = f"http://localhost:{sys.argv[1] if len(sys.argv) > 1 else '3111'}"
SES = str(uuid.uuid4())
res = []


def ok(c, t):
    res.append(bool(c)); print(('OK   ' if c else 'FALLA'), t)


def api(pg, accion, params, rol):
    return pg.evaluate("""async([ses,accion,params,rol])=>{const r=await fetch('/api/sie',{method:'POST',headers:{'x-demo-session':ses,'content-type':'application/json'},body:JSON.stringify({accion,params,rol})});return await r.json();}""", [SES, accion, params, rol])


with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1440, 'height': 1000})
    ctx.add_init_script(f"localStorage.setItem('sie-sesion','{SES}')")
    pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append('console:' + m.text) if m.type == 'error' else None)
    pg.goto(BASE + '/#/'); pg.wait_for_timeout(1500)
    api(pg, 'reloj_estado', {'corriendo': False}, 'sistema')
    r = api(pg, 'reloj_avanzar', {'minutos': 60 * 24 * 12}, 'sistema')
    ok(r.get('ok'), 'avanza 12 días con actividad automática')
    pg.goto(BASE + '/#/agente/A6'); pg.wait_for_timeout(1800)

    def ir(tab):
        pg.locator(f'[data-tab="agA6:{tab}"]').first.click(); pg.wait_for_timeout(500)

    def sub(k, v):
        pg.locator(f'[data-ui="{k}:{v}"]').first.click(); pg.wait_for_timeout(400)

    ok(pg.locator('nav.pestanas[aria-label="Finanzas operativas"] [role=tab]').count() == 8, 'Finanzas operativas: 7 pestañas principales y «Más detalle»')
    ok(pg.locator('.modo-fin button').count() == 2, 'se elige entre finanzas operativas y gerenciales')
    ir('resumen'); ok('Dinero disponible' in pg.inner_text('main'), 'resumen: dinero disponible, por cobrar y por pagar en lenguaje claro')
    ok(pg.locator('.ficha-fin').count() == 6, 'el resumen muestra primero las seis cosas principales')
    txt = pg.inner_text('main')
    ok(all(x in txt for x in ['Confirmar pago y entrega', 'Cuentas por cobrar', 'Cuentas por pagar', 'Gastos fijos del mes', 'Gastos imprevistos del mes', 'Presupuesto del mes']), 'las fichas nombran pago y entrega, por cobrar, por pagar, gastos fijos, imprevistos y presupuesto')
    pg.screenshot(path='/tmp/shots/fin_resumen.png', full_page=True)

    ir('pedidos'); ok('Confirmar pago y entrega de pedidos' in pg.inner_text('main') and pg.locator('.pasos-cierre button').count() == 6, 'pago y entrega: pasos hasta cerrar la venta')
    ok('entregado, facturado, cobrado' in pg.inner_text('.regla-cierre'), 'se explica la regla para cerrar una venta')
    for k in ['TODOS', 'EN_CAMINO', 'CERRADO', 'FALTA_PAGO']: sub('finConf', k)
    ok(pg.locator('main table tbody tr').count() > 0, 'pago y entrega: lista de pedidos con su situación')
    pg.screenshot(path='/tmp/shots/fin_pedidos.png', full_page=True)
    ir('fijos'); ok('Planilla' in pg.inner_text('main') and 'Servicios' in pg.inner_text('main') and 'Depreciación' in pg.inner_text('main'), 'gastos fijos: planilla, servicios, impuestos y depreciación')
    ir('imprevistos'); tx = pg.inner_text('main')
    ok('Cuánto costó cada tipo de problema' in tx and 'Cada problema, con su costo' in tx and 'Mantenimiento de máquinas, por tipo' in tx, 'imprevistos: costo de cada tipo de problema, cada problema y mantenimiento por tipo de máquina')
    ok(pg.locator('details.asiento summary', has_text='tarifas y reglas').count() == 1, 'imprevistos: se ve cuánto cuesta cada problema (tarifas y reglas)')
    pg.screenshot(path='/tmp/shots/fin_imprevistos.png', full_page=True)
    ir('presupuesto'); tx = pg.inner_text('main')
    ok('Imprevistos' in tx and 'Gastos fijos' in tx and 'Sin los imprevistos' in tx, 'presupuesto: fijos, operación normal e imprevistos por área')
    pg.screenshot(path='/tmp/shots/fin_presupuesto.png', full_page=True)

    ir('cobros')
    ok(pg.locator('table.datos, table').count() > 0 and 'Facturas' in pg.inner_text('main'), 'cobros: lista de facturas por cobrar')
    pg.locator('[data-ui^="finFactura:"]').first.click(); pg.wait_for_timeout(500)
    ok(pg.locator('.detalle-fin').count() == 1 and 'De dónde viene' in pg.inner_text('.detalle-fin'), 'al pulsar una factura se ve su origen, cobros, fechas y saldo')
    pg.screenshot(path='/tmp/shots/fin_factura.png', full_page=True)
    sub('finCobros', 'abonos'); ok('Cobros recibidos' in pg.inner_text('main'), 'cobros recibidos con fecha, hora y medio')
    sub('finCobros', 'clientes'); ok('Cómo funciona el crédito' in pg.inner_text('main') and 'Historial crediticio' in pg.inner_text('main'), 'clientes: reglas del crédito e historial crediticio')
    pg.locator('[data-ui^="finCliente:"]').nth(0).click(); pg.wait_for_timeout(500)
    ok('Línea de tiempo del crédito' in pg.inner_text('main'), 'el historial del cliente muestra su línea de tiempo')
    pg.screenshot(path='/tmp/shots/fin_clientes.png', full_page=True)
    sub('finCobros', 'cobranza'); ok('Cobranza automática' in pg.inner_text('main'), 'cobranza automática con sus etapas')
    sub('finCobros', 'anticipos')

    ir('pagos'); ok('Cuentas por pagar' in pg.inner_text('main'), 'pagos: cuentas por pagar')
    pg.screenshot(path='/tmp/shots/fin_pagos.png', full_page=True)
    for k in ['programados', 'realizados', 'terceros', 'registro']: sub('finPagos', k)
    ir('tesoreria'); ok(pg.locator('.cuenta-fin').count() == 4, 'tesorería: cuatro cuentas propias')
    pg.screenshot(path='/tmp/shots/fin_tesoreria.png', full_page=True)
    for k in ['conciliacion', 'proyeccion']: sub('finTes', k)
    ir('costos')
    for k in ['logistica', 'inventario', 'kardex', 'hojas']: sub('finCostos', k)
    pg.screenshot(path='/tmp/shots/fin_costos.png', full_page=True)
    ir('contabilidad')
    for k in ['gastos', 'impuestos', 'diario', 'balance', 'cierres', 'activos']: sub('finCont', k)
    ok('Máquinas' in pg.inner_text('main'), 'contabilidad: máquinas y depreciación')
    ir('docs')

    ir('panel'); ok(pg.locator('.indicador').count() == 20, 'panel gerencial: 20 indicadores')
    pg.locator('.indicador').first.click(); pg.wait_for_timeout(400)
    ok('Cómo se calcula' in pg.inner_text('main'), 'al pulsar un indicador se ve su fórmula y su origen')
    pg.screenshot(path='/tmp/shots/fin_panel.png', full_page=True)
    ir('estados')
    for k in ['balance', 'flujo', 'patrimonio', 'coherencia', 'resultados']: sub('finEst', k)
    ir('rentab')
    for k in ['clientes', 'pedidos', 'rutas', 'lotes', 'areas', 'precios', 'productos']: sub('finRent', k)
    ir('presup'); pg.screenshot(path='/tmp/shots/fin_presup.png', full_page=True)
    for k in ['proyeccion', 'capital', 'control']: sub('finPres', k)
    ir('inversion')
    for k in ['reparar', 'oportunidades', 'hipotesis']: sub('finInv', k)
    ir('decisiones')
    ok(pg.locator('nav.pestanas[aria-label="Finanzas gerenciales"] [role=tab]').count() == 6, 'Finanzas gerenciales: 6 pestañas')
    # Simular desde Finanzas: abono incompleto
    ir('resumen'); ir('cobros'); sub('finCobros', 'abonos')
    pg.locator('[data-simular-tipo="A6:abono_incompleto"]').click(); pg.wait_for_timeout(2500)
    ok(not errs, 'sin errores de consola ni de página' + (': ' + errs[0][:150] if errs else ''))
    b.close()
print(f"{sum(res)}/{len(res)} correctas")
sys.exit(0 if all(res) else 1)
