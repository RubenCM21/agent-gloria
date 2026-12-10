# Prueba de navegador de la pantalla de Planeamiento (no corre con `npm test`: necesita Chromium y el servidor local).
#   env -u DATABASE_URL -u POSTGRES_URL node scripts/dev-server.mjs 3111 &
#   python3 -I tests/e2e/a2_planeamiento.py http://localhost:3111
# Recorre las seis pestañas con un pedido nuevo (cotización que exige producir) y comprueba que cada una dibuja y no hay errores de consola.
import sys,uuid
from playwright.sync_api import sync_playwright
BASE=sys.argv[1] if len(sys.argv)>1 else 'http://localhost:3111'
SES=str(uuid.uuid4()); fallas=[]
def ok(c,m):
    print(('OK   ' if c else 'FALLA ')+m)
    if not c: fallas.append(m)
def api(pg,accion,params,rol='sistema'):
    r=pg.evaluate("""async([ses,accion,params,rol])=>{const r=await fetch('/api/sie',{method:'POST',headers:{'x-demo-session':ses,'content-type':'application/json'},body:JSON.stringify({accion,params,rol})});return await r.json()}""",[SES,accion,params,rol])
    if not r.get('ok'): print('  (api)',accion,r.get('error'))
    return r
with sync_playwright() as p:
    b=p.chromium.launch(); ctx=b.new_context(viewport={'width':1440,'height':1000}); ctx.add_init_script(f"localStorage.setItem('sie-sesion','{SES}')")
    pg=ctx.new_page(); errs=[]
    pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.on('console',lambda m: errs.append('console:'+m.text) if m.type=='error' and 'ERR_TUNNEL' not in m.text else None)
    pg.goto(BASE+'/#/agente/A2'); pg.wait_for_timeout(1800)
    api(pg,'nuevo_pedido',{'lineas':[{'producto':'PRD-001','cajas':700}],'fecha':'2026-12-22','descuento':0,'pago':'CREDITO'},'cliente')
    pg.reload(); pg.wait_for_timeout(1800)
    ok(pg.locator('button[data-tab^="a2:"]').count()==6,'Hay seis pestañas de Planeamiento')
    ok(pg.locator('main table.tabla tbody tr').count()>=3,'El programa lista las órdenes')
    ok(pg.locator('[data-a2-det]').count()>=3,'Cada orden tiene «Más detalle»')
    pg.locator('[data-a2-det]').first.click(); pg.wait_for_timeout(300)
    ok(pg.locator('.op-detalle').count()==1,'«Más detalle» despliega la orden')
    pg.screenshot(path='/tmp/e/a2_programa.png',full_page=True)
    for k in ['calendario','demanda','capacidad','incidencias','historial']:
        pg.locator(f'button[data-tab="a2:{k}"]').click(); pg.wait_for_timeout(500)
        ok(pg.locator('main section, main .gantt').count()>0,f'La pestaña {k} dibuja')
        pg.screenshot(path=f'/tmp/e/a2_{k}.png',full_page=True)
        if k=='calendario':
            ok(pg.locator('.g-fila').count()>=18,'El Gantt muestra las 18 máquinas')
            ok(pg.locator('.g-barra.prod').count()>=1,'El Gantt muestra barras de producción')
        if k=='demanda': ok(pg.locator('svg.proy').count()==3,'Hay una proyección por producto')
    ok(not errs,'Sin errores de consola: '+'; '.join(errs[:3]))
    b.close()
print('RESULTADO:','TODO OK' if not fallas else f'{len(fallas)} fallas')
sys.exit(1 if fallas else 0)
