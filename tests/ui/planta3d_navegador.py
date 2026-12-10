# Prueba de navegador: gemelo 3D de la planta, modelo de decisión de Planeamiento y pantalla de Abastecimiento.
# Uso: node scripts/dev-server.mjs 3111 &  python3 -I tests/ui/planta3d_navegador.py  (capturas en /tmp/shots, prefijo p3_)
from playwright.sync_api import sync_playwright
import uuid, sys, io

PUERTO = sys.argv[1] if len(sys.argv) > 1 else '3111'
BASE = f'http://localhost:{PUERTO}'
SES = str(uuid.uuid4())
ARGS = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
res = []


def ok(c, t):
    res.append(bool(c)); print(('OK   ' if c else 'FALLA'), t)


def api(pg, accion, params, rol):
    return pg.evaluate("""async([ses,accion,params,rol])=>{const r=await fetch('/api/sie',{method:'POST',headers:{'x-demo-session':ses,'content-type':'application/json'},body:JSON.stringify({accion,params,rol})});return await r.json();}""", [SES, accion, params, rol])


def colores(pg, selector):
    from PIL import Image
    img = Image.open(io.BytesIO(pg.locator(selector).first.screenshot())).convert('RGB').resize((96, 64))
    return len({(r >> 4, g >> 4, b >> 4) for r, g, b in img.getdata()})


with sync_playwright() as p:
    b = p.chromium.launch(args=ARGS)
    ctx = b.new_context(viewport={'width': 1440, 'height': 1000})
    ctx.add_init_script(f"localStorage.setItem('sie-sesion','{SES}')")
    pg = ctx.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append('console:' + m.text) if m.type == 'error' else None)
    pg.goto(BASE + '/#/'); pg.wait_for_timeout(1200)
    api(pg, 'reloj_estado', {'corriendo': False}, 'sistema')
    api(pg, 'reloj_hasta', {'fecha': '2026-12-17', 'hora': '11:00'}, 'sistema')

    # ---- Navegación: no hay pestañas independientes de Calidad ni Mantenimiento ----
    pg.goto(BASE + '/#/agente/A2'); pg.wait_for_timeout(1500)
    nav = pg.locator('#barra nav').inner_text()
    ok('Módulos especializados' not in nav and 'Mantenimiento (PM)' not in nav and 'Calidad (QMS)' not in nav, 'la barra lateral ya no tiene Calidad ni Mantenimiento como pestañas principales')

    # ---- Modelo de decisión ----
    pg.locator('button[data-tab="a2:decision"]').click(); pg.wait_for_timeout(600)
    pg.screenshot(path='/tmp/shots/p3_decision.png', full_page=True)
    ok(pg.locator('.escalera li').count() == 9, 'la escalera de decisión muestra los 9 niveles')
    ok(pg.locator('text=Lo que lee ahora').count() >= 1, 'muestra lo que lee Planeamiento ahora')

    # ---- Máquinas y mantenimiento (calendario dentro de Producción) ----
    pg.locator('button[data-tab="a2:calendario"]').click(); pg.wait_for_timeout(600)
    ok(pg.locator('.maquina').count() >= 18, 'las 18 fichas de máquina están dentro de Planeamiento')
    pg.screenshot(path='/tmp/shots/p3_mant.png', full_page=True)

    # ---- Planta 3D ----
    pg.locator('button[data-tab="a2:planta"]').click(); pg.wait_for_timeout(5000)
    sel = '.e3d-planta3 canvas'
    ok(pg.locator(sel).count() == 1, 'el lienzo 3D de la planta está en pantalla')
    pg.screenshot(path='/tmp/shots/p3_planta_general.png')
    ok(colores(pg, sel) > 25, 'la escena tiene variedad de colores (no es un lienzo vacío)')
    for modo in ['cenital', 'iso', 'trabajador', 'general']:
        pg.locator(f'.e3d-planta3 [data-cam="{modo}"]').click(); pg.wait_for_timeout(1300)
        pg.screenshot(path=f'/tmp/shots/p3_planta_{modo}.png')
    pg.fill('.e3d-planta3 input[type=search]', 'M05'); pg.keyboard.press('Enter'); pg.wait_for_timeout(1500)
    ok(pg.locator('.e3d-planta3 .e3d-ficha:not([hidden])').count() == 1, 'buscar un código abre la ficha')
    ok('Llenado aséptico' in pg.locator('.e3d-planta3 .e3d-ficha').inner_text(), 'la ficha es la de la máquina M05')
    ok(pg.locator('.e3d-planta3 .p3-rel').count() >= 3, 'la ficha trae relaciones que se pueden seguir')
    pg.screenshot(path='/tmp/shots/p3_planta_ficha.png')
    pg.locator('.e3d-planta3 .p3-rel').first.click(); pg.wait_for_timeout(1200)
    ok(pg.locator('.e3d-planta3 .e3d-ficha h3').inner_text() != '', 'seguir una relación abre la ficha de lo relacionado')
    for cod, texto in [('MAT-ETQ', 'Etiqueta'), ('TQ-LC-1', 'Tanque'), ('PRD-001', 'Leche UHT'), ('CIS-01', 'Cisterna')]:
        pg.fill('.e3d-planta3 input[type=search]', cod); pg.keyboard.press('Enter'); pg.wait_for_timeout(900)
        ok(texto in pg.locator('.e3d-planta3 .e3d-ficha').inner_text(), f'{cod}: ficha con sus datos')
    pg.screenshot(path='/tmp/shots/p3_planta_cisterna.png')

    # ---- Abastecimiento ----
    pg.goto(BASE + '/#/agente/A3'); pg.wait_for_timeout(1200)
    ok(pg.locator('button[data-tab="a3:insumos"]').count() == 1, 'Abastecimiento tiene sus pestañas')
    pg.locator('button[data-ui^="a3ins:"]').first.click(); pg.wait_for_timeout(500)
    ok(pg.locator('.ficha-insumo').count() == 1, 'la ficha del insumo se abre al elegirlo')
    pg.screenshot(path='/tmp/shots/p3_a3_insumos.png', full_page=True)
    pg.locator('button[data-tab="a3:recetas"]').click(); pg.wait_for_timeout(500)
    antes = pg.locator('[data-pc=req]').first.inner_text()
    pg.fill('[data-a3-cajas]', '300'); pg.wait_for_timeout(300)
    despues = pg.locator('[data-pc=req]').first.inner_text()
    ok(antes != despues, f'la receta se recalcula con las cajas: {antes} → {despues}')
    pg.screenshot(path='/tmp/shots/p3_a3_recetas.png', full_page=True)
    pg.locator('button[data-tab="a3:acopio"]').click(); pg.wait_for_timeout(500)
    ok(pg.locator('.tanque').count() == 2, 'el acopio muestra el nivel de los dos tanques')
    pg.screenshot(path='/tmp/shots/p3_a3_acopio.png', full_page=True)
    pg.locator('button[data-tab="a3:compras"]').click(); pg.wait_for_timeout(500)
    pg.screenshot(path='/tmp/shots/p3_a3_compras.png', full_page=True)

    # ---- Calidad dentro de Almacén ----
    pg.goto(BASE + '/#/agente/A4'); pg.wait_for_timeout(1200)
    pg.locator('button[data-tab="a4:cal"]').click(); pg.wait_for_timeout(600)
    ok(pg.locator('text=Todos los lotes').count() >= 1, 'Calidad y lotes vive dentro de Almacén')

    graves = [e for e in errs if 'favicon' not in e and 'tile' not in e.lower()]
    ok(not graves, 'sin errores en la consola' + (': ' + ' | '.join(graves[:4]) if graves else ''))
    b.close()
print(f'{sum(res)}/{len(res)} correctas')
sys.exit(0 if all(res) else 1)
