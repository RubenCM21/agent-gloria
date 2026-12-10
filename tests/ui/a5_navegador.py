# Prueba de navegador del TMS (A5): mapa GPS en vivo, avance del pedido, camión 3D por fuera y por dentro, pestañas e incidencias.
# El entorno de desarrollo no tiene internet: las teselas del mapa se simulan con una imagen local; en el navegador del usuario son reales.
# Uso: node scripts/dev-server.mjs 3111 &  python3 -I tests/ui/a5_navegador.py  (capturas en /tmp/shots, prefijo a5_)
from playwright.sync_api import sync_playwright
import uuid, struct, zlib, sys, json

PUERTO = sys.argv[1] if len(sys.argv) > 1 else '3111'
BASE = f'http://localhost:{PUERTO}'
SES = str(uuid.uuid4())
ARGS = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]


def png(w=256, h=256, rgb=(226, 232, 240)):
    raw = (b'\x00' + bytes(rgb) * w) * h
    def ch(t, d):
        c = struct.pack('>I', len(d)) + t + d
        return c + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + ch(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + ch(b'IDAT', zlib.compress(raw)) + ch(b'IEND', b'')


TESELA = png()
resultados = []


def ok(cond, texto):
    resultados.append((bool(cond), texto))
    print(('OK   ' if cond else 'FALLA'), texto)


def api(pg, accion, params, rol):
    return pg.evaluate("""async([ses,accion,params,rol])=>{const r=await fetch('/api/sie',{method:'POST',headers:{'x-demo-session':ses,'content-type':'application/json'},body:JSON.stringify({accion,params,rol,idem:crypto.randomUUID()})});return await r.json();}""", [SES, accion, params, rol])


def ver(pg):
    return pg.evaluate("""async(s)=>{const r=await fetch('/api/sie?rol=ejecutivo',{headers:{'x-demo-session':s}});return (await r.json()).vista;}""", SES)


def pixeles_distintos(pg, selector):
    """Colores distintos que se ven en el recuadro (captura real: un lienzo WebGL no se puede leer con drawImage)."""
    from PIL import Image
    import io
    img = Image.open(io.BytesIO(pg.locator(selector).first.screenshot())).convert('RGB').resize((96, 64))
    return len({(r >> 4, g >> 4, b >> 4) for r, g, b in img.getdata()})


with sync_playwright() as p:
    b = p.chromium.launch(args=ARGS)
    ctx = b.new_context(viewport={'width': 1440, 'height': 1000})
    ctx.add_init_script(f"localStorage.setItem('sie-sesion','{SES}')")
    ctx.route('**/tile.openstreetmap.org/**', lambda r: r.fulfill(status=200, content_type='image/png', body=TESELA))
    ctx.route('**/server.arcgisonline.com/**', lambda r: r.fulfill(status=200, content_type='image/png', body=TESELA))
    pg = ctx.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append('console:' + m.text) if m.type == 'error' else None)
    pg.goto(BASE + '/#/'); pg.wait_for_timeout(1200)

    # ---- Un pedido multiproducto que sale a las 10:40 aprox. ----
    api(pg, 'nuevo_pedido', {'lineas': [{'producto': 'PRD-001', 'cajas': 180}, {'producto': 'PRD-003', 'cajas': 60}], 'fecha': '2026-12-18', 'pago': 'CONTADO'}, 'cliente')
    api(pg, 'aceptar_alternativa', {'opcion': 'A'}, 'cliente')
    api(pg, 'enviar_solicitud', {}, 'cliente')
    api(pg, 'avanzar', {'hasta': '2026-12-17'}, 'sistema')
    for ap in [a for a in ver(pg)['aprobaciones'] if a['tipo'] == 'LOTE']:
        api(pg, 'decidir', {'aprobacion': ap['id'], 'decision': 'LIBERAR', 'motivo': 'Resultados conformes'}, ap['rol'])
    # El día de la entrega se avanza por minutos: «avanzar hasta» salta el día completo.
    api(pg, 'reloj_estado', {'corriendo': False}, 'sistema')
    v = ver(pg)
    for _ in range(200):
        if any(t['estado'] == 'EN_RUTA' for t in v['a5']['viajes']):
            break
        api(pg, 'reloj_avanzar', {'minutos': 30 if v['reloj']['fecha'] < '2026-12-18' or v['reloj']['hora'] < '09:30' else 3}, 'sistema')
        v = ver(pg)
    viaje = next((t for t in v['a5']['viajes'] if t['estado'] == 'EN_RUTA'), None)
    ok(viaje, 'hay un viaje en ruta: ' + (viaje['id'] if viaje else 'ninguno'))

    pg.goto(BASE + '/#/agente/A5'); pg.wait_for_timeout(3500)
    pg.screenshot(path='/tmp/shots/a5_torre.png', full_page=True)
    ok(pg.locator('.a5-kpis > div').count() == 6, 'seis indicadores principales')
    ok(pg.locator('.tmsmapa canvas.maplibregl-canvas').count() == 1, 'el mapa de MapLibre está dibujado')
    ok(pg.locator('.mk-cam').count() >= 1, 'hay un camión en el mapa')
    ok(pg.locator('.a5-pedidos li').count() >= 1, 'se lista el pedido con su avance')
    ok(pg.locator('.a5-etapas').count() >= 1, 'el pedido muestra sus etapas')
    ok(pg.locator('.cam3d-lienzo').count() == 1, 'hay camión 3D')
    ok(pixeles_distintos(pg, '.a5-3d') > 8, 'el camión 3D no está en blanco')

    # ---- El camión avanza solo cuando corre el reloj ----
    def pos():
        return pg.evaluate("(()=>{const r=document.querySelector('.mk-cam')?.getBoundingClientRect();return r?[r.x,r.y]:null})()")
    p0 = pos()
    api(pg, 'reloj_estado', {'corriendo': True, 'vel': 60}, 'sistema')
    pg.wait_for_timeout(6000)
    p1 = pos()
    api(pg, 'reloj_estado', {'corriendo': False}, 'sistema')
    ok(p0 and p1 and (abs(p0[0] - p1[0]) + abs(p0[1] - p1[1])) > 2, f'el camión se mueve en el mapa {p0} -> {p1}')
    pg.screenshot(path='/tmp/shots/a5_torre_mov.png', full_page=True)

    # ---- Capas del mapa ----
    pg.click('[data-base="sat"]'); pg.wait_for_timeout(500)
    ok(pg.evaluate("document.querySelector('[data-base=sat]').getAttribute('aria-pressed')") == 'true', 'cambia a satélite')
    pg.click('[data-base="3d"]'); pg.wait_for_timeout(1500)
    pitch = pg.evaluate("document.querySelector('.tmsmapa').__mapa.getPitch()")
    ok(pitch > 40, f'la vista 3D inclina el mapa ({round(pitch)}°)')
    ok(pg.evaluate("document.querySelector('.tmsmapa').__mapa.getZoom()") > 14, 'la vista 3D se acerca al camión')
    pg.screenshot(path='/tmp/shots/a5_mapa_3d.png')
    pg.click('[data-base="calles"]'); pg.wait_for_timeout(900)
    ok(pg.evaluate("document.querySelector('.tmsmapa').__mapa.getPitch()") < 5, 'al volver al mapa plano se quita la inclinación')

    # ---- Camión por dentro ----
    pg.click('.cam3d [data-m="int"]'); pg.wait_for_timeout(800)
    ok(pixeles_distintos(pg, '.a5-3d') > 8, 'camión por dentro se dibuja')
    pg.screenshot(path='/tmp/shots/a5_camion_interior.png')
    pg.click('.cam3d [data-c="sup"]'); pg.wait_for_timeout(500); pg.screenshot(path='/tmp/shots/a5_camion_superior.png')
    pg.click('.cam3d [data-m="ext"]'); pg.click('.cam3d [data-c="libre"]'); pg.wait_for_timeout(500)
    pg.screenshot(path='/tmp/shots/a5_camion_exterior.png')

    # ---- Simular una incidencia ----
    pg.click('.a5-lado [data-a5-simular]'); pg.wait_for_timeout(500)
    pg.screenshot(path='/tmp/shots/a5_simular.png')
    ok(pg.locator('[data-a5-inc-tipo]').count() >= 17, 'el menú ofrece los 17 tipos y la opción al azar')
    pg.click('[data-a5-inc-tipo="LLUVIA"]'); pg.wait_for_timeout(2500)
    v = ver(pg)
    ok(len(v['a5']['incidencias']['activas']) >= 1, 'la incidencia simulada queda activa')
    pg.screenshot(path='/tmp/shots/a5_incidencia.png')

    # ---- Pestañas ----
    for tab in ['flota', 'personal', 'viajes', 'inc', 'his']:
        pg.click(f'[data-tab="a5:{tab}"]'); pg.wait_for_timeout(900)
        pg.screenshot(path=f'/tmp/shots/a5_{tab}.png', full_page=True)
        ok(pg.locator('.a5').count() == 1, f'pestaña {tab} se muestra')
    pg.click('[data-tab="a5:flota"]'); pg.wait_for_timeout(1000)
    ok(pg.locator('.a5-veh').count() == 5, 'la flota lista 5 vehículos propios')
    ok(pixeles_distintos(pg, '.a5-3d') > 8, 'camión 3D de la flota se dibuja')
    pg.click('.a5-veh >> nth=1 >> button'); pg.wait_for_timeout(700)
    pg.screenshot(path='/tmp/shots/a5_flota_veh.png')

    ok(not [e for e in errs if 'favicon' not in e], 'sin errores en la consola: ' + json.dumps(errs[:4]))
    b.close()

fallas = [t for c, t in resultados if not c]
print(f'\n{len(resultados) - len(fallas)} de {len(resultados)} comprobaciones correctas')
sys.exit(1 if fallas else 0)
