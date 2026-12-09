# Prueba de navegador: simula hechos en PM/A3/A6/QM y revisa historial, documentos y visor. Uso igual que wms_tms_navegador.py
from playwright.sync_api import sync_playwright
import uuid
ARGS=["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist"]
SES=str(uuid.uuid4())
def api(pg,accion,params,rol):
    return pg.evaluate("""async([ses,accion,params,rol])=>{const r=await fetch('/api/sie',{method:'POST',headers:{'x-demo-session':ses,'content-type':'application/json'},body:JSON.stringify({accion,params,rol})});return r.json();}""",[SES,accion,params,rol])
with sync_playwright() as p:
    b=p.chromium.launch(args=ARGS)
    ctx=b.new_context(viewport={'width':1440,'height':1000})
    ctx.add_init_script(f"localStorage.setItem('sie-sesion','{SES}')")
    pg=ctx.new_page(); errs=[]
    pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.on('console',lambda m: errs.append('console:'+m.text) if m.type=='error' else None)
    pg.goto('http://localhost:3111/#/'); pg.wait_for_timeout(1200)
    api(pg,'nuevo_pedido',{'lineas':[{'producto':'PRD-001','cajas':300}],'fecha':'2026-12-18','descuento':8,'pago':'CREDITO'},'cliente')
    api(pg,'aceptar_alternativa',{'opcion':'A'},'cliente')
    for ag in ['PM','A3','A6','QM']:
        pg.goto(f'http://localhost:3111/#/agente/{ag}'); pg.wait_for_timeout(1000)
        pg.click('[data-simular]'); pg.wait_for_timeout(400)
        pg.click('[data-simular-tipo]:not([disabled])'); pg.wait_for_timeout(1200)
    pg.goto('http://localhost:3111/#/agente/PM'); pg.wait_for_timeout(800)
    pg.click('[data-tab="agPM:his"]'); pg.wait_for_timeout(500)
    pg.screenshot(path='/tmp/shots/c_pm_hist.png')
    pg.click('[data-tab="agPM:doc"]'); pg.wait_for_timeout(500)
    pg.click('.enlace-doc'); pg.wait_for_timeout(600)
    pg.screenshot(path='/tmp/shots/c_pm_doc.png')
    pg.keyboard.press('Escape')
    pg.goto('http://localhost:3111/#/agente/A6'); pg.wait_for_timeout(800)
    pg.click('[data-tab="agA6:doc"]'); pg.wait_for_timeout(500)
    pg.screenshot(path='/tmp/shots/c_a6_docs.png')
    print('ERRS',errs[:5]); b.close()
