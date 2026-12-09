# Prueba de navegador del proceso del WMS: pedido normal, día de la entrega, tareas de piso y movimiento del rack al muelle.
# Uso: node scripts/dev-server.mjs 3111 &  python3 -I tests/ui/proceso_wms_navegador.py  (capturas en /tmp/shots)
from playwright.sync_api import sync_playwright
import uuid
SES=str(uuid.uuid4())
ARGS=["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist"]
def api(pg,accion,params,rol):
    return pg.evaluate("""async([ses,accion,params,rol])=>{const r=await fetch('/api/sie',{method:'POST',headers:{'x-demo-session':ses,'content-type':'application/json'},body:JSON.stringify({accion,params,rol})});return r.json();}""",[SES,accion,params,rol])
def ver(pg):
    return pg.evaluate("""async(s)=>{const r=await fetch('/api/sie?rol=ejecutivo',{headers:{'x-demo-session':s}});return (await r.json()).vista;}""",SES)
with sync_playwright() as p:
    b=p.chromium.launch(args=ARGS)
    ctx=b.new_context(viewport={'width':1440,'height':1000}); ctx.add_init_script(f"localStorage.setItem('sie-sesion','{SES}')")
    pg=ctx.new_page(); errs=[]
    pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.on('console',lambda m: errs.append('console:'+m.text) if m.type=='error' else None)
    pg.goto('http://localhost:3111/#/escenario'); pg.wait_for_timeout(500)
    pg.goto('http://localhost:3111/#/'); pg.wait_for_timeout(1000)
    api(pg,'reiniciar',{'escenario':'normal'},'sistema')
    api(pg,'nuevo_pedido',{'lineas':[{'producto':'PRD-001','cajas':100}],'fecha':'2026-12-18','pago':'CONTADO'},'ejecutivo')
    api(pg,'aceptar_alternativa',{'opcion':'A'},'cliente')
    api(pg,'enviar_solicitud',{},'cliente')
    api(pg,'avanzar',{'hasta':'2026-12-18'},'sistema')
    v=ver(pg); sal=v['wms']['proceso']['salidas']
    print('salidas:',len(sal),'| tareas:',[ (t['nombre'],t['estado']) for t in sal[0]['piso']['tareas']] if sal and sal[0]['piso'] else None)
    pg.goto('http://localhost:3111/#/agente/A4'); pg.wait_for_timeout(2500)
    pg.click('[data-tab="a4:pro"]'); pg.wait_for_timeout(600)
    pg.screenshot(path='/tmp/shots/p_proceso_1.png')
    pg.wait_for_timeout(25000)
    pg.screenshot(path='/tmp/shots/p_proceso_2.png')
    pg.click('[data-tab="a4:3d"]'); pg.wait_for_timeout(2500)
    pg.screenshot(path='/tmp/shots/p_3d.png')
    pg.click('[data-tab="a4:mov"]'); pg.wait_for_timeout(500); pg.screenshot(path='/tmp/shots/p_mov.png')
    print('ERRS',errs[:6]); b.close()
