# Prueba de navegador: la vista del cliente sigue el pedido, pide confirmar el destino y abre la vista previa de un documento antes de descargarlo.
# Uso: node scripts/dev-server.mjs 3111 &  python3 -I tests/ui/cliente_vista_previa_navegador.py  (capturas en /tmp/shots)
from playwright.sync_api import sync_playwright
import uuid,sys
SES=str(uuid.uuid4())
ARGS=["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist"]
def api(pg,accion,params,rol):
    r=pg.evaluate("""async([ses,accion,params,rol])=>{const r=await fetch('/api/sie',{method:'POST',headers:{'x-demo-session':ses,'content-type':'application/json'},body:JSON.stringify({accion,params,rol})});return r.json();}""",[SES,accion,params,rol])
    assert r.get('ok'),(accion,r.get('error'))
    return r
with sync_playwright() as p:
    b=p.chromium.launch(args=ARGS)
    ctx=b.new_context(viewport={'width':1440,'height':900}); ctx.add_init_script(f"localStorage.setItem('sie-sesion','{SES}')")
    pg=ctx.new_page(); errs=[]
    pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.on('console',lambda m: errs.append('console:'+m.text) if m.type=='error' and 'ERR_TUNNEL' not in m.text else None)
    pg.goto('http://localhost:3111/#/'); pg.wait_for_timeout(1000)
    api(pg,'reiniciar',{'escenario':'normal'},'sistema')
    api(pg,'nuevo_pedido',{'lineas':[{'producto':'PRD-001','cajas':100}],'fecha':'2026-12-18','pago':'CONTADO'},'cliente')
    api(pg,'aceptar_alternativa',{'opcion':'A'},'cliente')
    pg.goto('http://localhost:3111/#/cliente'); pg.wait_for_timeout(2500)
    assert pg.locator('text=Lugar de entrega').count()>=1,'falta el bloque de lugar de entrega'
    assert pg.locator('text=Historial del pedido').count()>=1,'falta el historial'
    html=pg.content(); assert 'LT-UHT' not in html,'el cliente no debe ver lotes'
    pg.click('text=Cambiar dirección'); pg.wait_for_timeout(400)
    pg.fill('input[name=direccion]','Jr. Los Pinos 123, La Molina, Lima'); pg.keyboard.press('Enter'); pg.wait_for_timeout(1500)
    assert pg.locator('text=Jr. Los Pinos 123').count()>=1,'la dirección nueva no aparece'
    pg.click('button.enlace-doc >> nth=0'); pg.wait_for_timeout(1200)
    assert pg.locator('iframe.previa-hoja').count()==1,'no abrió la vista previa'
    assert pg.locator('text=Descargar').count()>=1 and pg.locator('text=Imprimir').count()>=1
    pg.screenshot(path='/tmp/shots/cliente_previa.png')
    print('OK vista previa y cliente | ERRS',errs[:5]); b.close()
    sys.exit(1 if errs else 0)
