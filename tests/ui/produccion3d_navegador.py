# Prueba de navegador: esquema 3D del proceso por producto y máquinas en 3D con su horario.
# Uso: node scripts/dev-server.mjs 3111 &  python3 -I tests/ui/produccion3d_navegador.py  (capturas en /tmp/shots, prefijo pr_)
from playwright.sync_api import sync_playwright
import uuid, sys, io

BASE = f"http://localhost:{sys.argv[1] if len(sys.argv) > 1 else '3111'}"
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
    return len({(r >> 4, g >> 4, b >> 4) for r, g, b in img.get_flattened_data()}) if hasattr(img, 'get_flattened_data') else len({(r >> 4, g >> 4, b >> 4) for r, g, b in img.getdata()})


with sync_playwright() as p:
    b = p.chromium.launch(args=ARGS)
    ctx = b.new_context(viewport={'width': 1440, 'height': 1000})
    ctx.add_init_script(f"localStorage.setItem('sie-sesion','{SES}')")
    pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append('console:' + m.text) if m.type == 'error' else None)
    pg.goto(BASE + '/#/'); pg.wait_for_timeout(1200)
    api(pg, 'reloj_estado', {'corriendo': False}, 'sistema')
    api(pg, 'reloj_hasta', {'fecha': '2026-12-17', 'hora': '11:00'}, 'sistema')

    pg.goto(BASE + '/#/agente/A2'); pg.wait_for_timeout(1200)
    pg.locator('button[data-tab="a2:producto"]').click(); pg.wait_for_timeout(4500)
    ok(pg.locator('.e3d-proceso canvas').count() == 1, 'el esquema 3D del proceso está en pantalla')
    ok(pg.locator('.a3-prod button').count() == 3, 'se puede elegir entre los tres productos')
    n_uht = pg.locator('tbody tr').count()
    ok(colores(pg, '.e3d-proceso canvas') > 25, 'la escena del proceso tiene variedad de colores')
    pg.screenshot(path='/tmp/shots/pr_proceso_uht.png', full_page=True)
    pg.locator('.a3-prod button[data-ui="a2prod:PRD-002"]').click(); pg.wait_for_timeout(3500)
    n_eva = pg.locator('tbody tr').count()
    ok(n_eva == n_uht + 1, f'la evaporada tiene una etapa más que la UHT ({n_uht} → {n_eva})')
    pg.screenshot(path='/tmp/shots/pr_proceso_eva.png', full_page=True)
    for modo in ['cenital', 'seguir', 'general']:
        pg.locator(f'.e3d-proceso [data-cam="{modo}"]').click(); pg.wait_for_timeout(1200)
    pg.screenshot(path='/tmp/shots/pr_proceso_cam.png')

    pg.locator('button[data-tab="a2:calendario"]').click(); pg.wait_for_timeout(4500)
    ok(pg.locator('.e3d-maquinas canvas').count() == 1, 'las máquinas en 3D están en pantalla')
    ok(pg.locator('.chip-maq').count() == 18, 'hay un acceso por cada una de las 18 máquinas')
    ok(colores(pg, '.e3d-maquinas canvas') > 25, 'la escena de máquinas tiene variedad de colores')
    pg.screenshot(path='/tmp/shots/pr_maquinas.png', full_page=True)
    pg.locator('.chip-maq', has_text='M05').click(); pg.wait_for_timeout(2500)
    ok(pg.locator('.ficha-maq').count() == 1, 'al elegir una máquina aparece su horario')
    ok('M05' in pg.locator('.ficha-maq h3').inner_text(), 'el horario es el de la máquina elegida')
    pg.screenshot(path='/tmp/shots/pr_maquina_ficha.png', full_page=True)
    ok(pg.locator('.ficha-maq .g-barra').count() >= 1, 'el horario trae al menos una barra programada')

    graves = [e for e in errs if 'favicon' not in e and 'tile' not in e.lower()]
    ok(not graves, 'sin errores en la consola' + (': ' + ' | '.join(graves[:4]) if graves else ''))
    b.close()
print(f'{sum(res)}/{len(res)} correctas'); sys.exit(0 if all(res) else 1)
