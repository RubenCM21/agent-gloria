# Prueba de navegador (Playwright + Chrome con WebGL por software): corre el caso 300/200 y captura A4/A5.
# Uso: node scripts/dev-server.mjs 3111 &  python3 -I tests/ui/wms_tms_navegador.py  (capturas en /tmp/shots)
from playwright.sync_api import sync_playwright
import uuid
ARGS=["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist"]
SES=str(uuid.uuid4())
def api(pg,accion,params,rol):
    return pg.evaluate("""async([ses,accion,params,rol])=>{const r=await fetch('/api/sie',{method:'POST',headers:{'x-demo-session':ses,'content-type':'application/json'},body:JSON.stringify({accion,params,rol})});return r.json();}""",[SES,accion,params,rol])
def ver(pg):
    return pg.evaluate("""async(s)=>{const r=await fetch('/api/sie?rol=ejecutivo',{headers:{'x-demo-session':s}});return (await r.json()).vista;}""",SES)
with sync_playwright() as p:
    b=p.chromium.launch(args=ARGS)
    ctx=b.new_context(viewport={'width':1440,'height':1000})
    ctx.add_init_script(f"localStorage.setItem('sie-sesion','{SES}')")
    pg=ctx.new_page()
    errs=[]
    pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.on('console',lambda m: errs.append('console:'+m.text) if m.type=='error' else None)
    pg.goto('http://localhost:3111/#/'); pg.wait_for_timeout(1200)
    api(pg,'nuevo_pedido',{'lineas':[{'producto':'PRD-001','cajas':300}],'fecha':'2026-12-18','descuento':8,'pago':'CREDITO'},'cliente')
    ap=[a for a in ver(pg)['aprobaciones'] if a['tipo']=='DESCUENTO'][0]
    api(pg,'decidir',{'aprobacion':ap['id'],'decision':'APROBAR','motivo':'Volumen y potencial'},ap['rol'])
    api(pg,'aceptar_alternativa',{'opcion':'A'},'cliente')
    api(pg,'cobrar',{'factura':'F001-000090','monto':2000,'referencia':'OP-ABONO-1'},'tesoreria')
    api(pg,'enviar_solicitud',{},'cliente')
    api(pg,'avanzar',{'hasta':'2026-12-17'},'sistema')
    ap=[a for a in ver(pg)['aprobaciones'] if a['tipo']=='LOTE' and a['ref']=='LT-UHT-1113'][0]
    api(pg,'decidir',{'aprobacion':ap['id'],'decision':'LIBERAR','motivo':'Resultados conformes'},ap['rol'])
    pg.goto('http://localhost:3111/#/agente/A4'); pg.wait_for_timeout(3500)
    pg.screenshot(path='/tmp/shots/b_a4_general.png')
    # clic en el centro de una paleta: usar el pick por coordenadas probando una rejilla
    sel=None
    for y in range(480,860,18):
        for x in range(560,760,18):
            pg.mouse.click(x,y); pg.wait_for_timeout(40)
            if pg.query_selector('.e3d-ficha:not([hidden])'): sel=(x,y);break
        if sel:break
    print('seleccion en',sel)
    pg.wait_for_timeout(300); pg.screenshot(path='/tmp/shots/b_a4_ficha.png')
    for tab in ['inv','mov','sal']:
        pg.click(f'[data-tab="a4:{tab}"]'); pg.wait_for_timeout(500); pg.screenshot(path=f'/tmp/shots/b_a4_{tab}.png')
    # transporte
    api(pg,'avanzar',{'hasta':'2026-12-18'},'sistema')
    for _ in range(80):
        if ver(pg)['viajes']: break
        pg.wait_for_timeout(3000)
    pg.goto('http://localhost:3111/#/agente/A5'); pg.wait_for_timeout(2500)
    pg.click('[data-v]'); pg.wait_for_timeout(6000)
    pg.screenshot(path='/tmp/shots/b_a5_sigue.png')
    for tab in ['viajes','flota','rutas']:
        pg.click(f'[data-tab="a5:{tab}"]'); pg.wait_for_timeout(500); pg.screenshot(path=f'/tmp/shots/b_a5_{tab}.png')
    print('ERRS',errs[:6])
    b.close()
