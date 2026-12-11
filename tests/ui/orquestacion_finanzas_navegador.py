# Prueba de navegador: Centro de control de Orquestación (A0) y Finanzas (A6) con actividad automática.
# Uso: node scripts/dev-server.mjs 3111 &  python3 -I tests/ui/orquestacion_finanzas_navegador.py  (capturas en /tmp/shots, prefijo of_)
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
    r = api(pg, 'reloj_avanzar', {'minutos': 60 * 24 * 4}, 'sistema')
    ok(r.get('ok'), 'avanza 4 días y la actividad automática genera trabajo')

    pg.goto(BASE + '/#/agente/A0'); pg.wait_for_timeout(1500)
    ok(pg.locator('[role=tab][data-tab="agA0:general"]').count() == 1, 'Orquestación muestra sus pestañas')
    ok(pg.locator('.auto-caja').count() == 1, 'estado general muestra la actividad automática')
    pg.screenshot(path='/tmp/shots/of_general.png', full_page=True)

    pg.locator('[data-tab="agA0:flujo"]').click(); pg.wait_for_timeout(600)
    ok(pg.locator('svg.grafo-flujo .nodo').count() == 9, 'flujo: 9 nodos de agentes')
    pg.screenshot(path='/tmp/shots/of_flujo.png', full_page=True)

    pg.locator('[data-tab="agA0:procesos"]').click(); pg.wait_for_timeout(600)
    n = pg.locator('[data-traza]').count()
    ok(n > 0, f'procesos: {n} procesos con trazabilidad')
    pg.locator('[data-traza]').first.click(); pg.wait_for_timeout(1200)
    ok(pg.locator('.traza').count() == 1, 'la trazabilidad del proceso se abre')
    pg.screenshot(path='/tmp/shots/of_traza.png', full_page=True)

    pg.locator('[data-tab="agA0:incidencias"]').click(); pg.wait_for_timeout(600)
    ok(pg.locator('[data-combo]').count() >= 8, 'incidencias: menú de simulaciones combinadas')
    pg.locator('[data-combo="moroso_y_pagos"]:not([disabled])').first.click() if pg.locator('[data-combo="moroso_y_pagos"]:not([disabled])').count() else pg.locator('[data-combo="aleatoria"]').click()
    pg.wait_for_timeout(3000)
    ok(pg.locator('.estados-inc li').count() >= 7, 'la incidencia muestra su línea de estados')
    pg.screenshot(path='/tmp/shots/of_incidencias.png', full_page=True)

    pg.locator('[data-tab="agA0:decisiones"]').click(); pg.wait_for_timeout(500)
    pg.locator('[data-tab="agA0:historial"]').click(); pg.wait_for_timeout(500)
    pg.locator('[data-tab="agA0:asistente"]').click(); pg.wait_for_timeout(500)
    pg.fill('#q-asistente', '¿Cuánto dinero tenemos disponible?'); pg.locator('form[data-forma=consulta] button').click(); pg.wait_for_timeout(2500)
    ok(pg.locator('.respuesta li').count() > 0, 'asistente responde con hechos verificables')
    pg.fill('#q-asistente', 'blablabla xyz'); pg.locator('form[data-forma=consulta] button').click(); pg.wait_for_timeout(2000)
    ok('límite' in pg.locator('.respuesta').inner_text().lower() or pg.locator('.respuesta .aviso').count() > 0, 'pregunta desconocida: declara su límite')
    pg.screenshot(path='/tmp/shots/of_asistente.png', full_page=True)
    pg.locator('[data-tab="agA0:operacion"]').click(); pg.wait_for_timeout(500)
    ok(pg.locator('.recorrido, ol.recorrido, section h2').count() > 0, 'operación y sistemas sigue disponible')

    pg.goto(BASE + '/#/agente/A6'); pg.wait_for_timeout(1500)
    for k in ['resumen', 'cobros', 'pagos', 'tesoreria', 'costos', 'contabilidad', 'docs', 'panel', 'estados', 'rentab', 'presup', 'inversion', 'decisiones']:
        pg.locator(f'[data-tab="agA6:{k}"]').first.click(); pg.wait_for_timeout(500)
        ok(pg.locator('.contenido section, main section, main table, main dl').count() > 0, f'finanzas: pestaña {k} se pinta')
        pg.screenshot(path=f'/tmp/shots/of_fin_{k}.png', full_page=True)

    ok(not errs, 'sin errores de consola: ' + '; '.join(errs[:4]))
    b.close()
print(f"\n{sum(res)}/{len(res)} comprobaciones")
sys.exit(0 if all(res) else 1)
