# Prueba de navegador del gemelo digital 3D del A4 (no corre con `npm test`: necesita Chromium y el servidor local).
#   env -u DATABASE_URL -u POSTGRES_URL node scripts/dev-server.mjs 3111 &
#   python3 -I tests/e2e/a4_3d.py http://localhost:3111
# Comprueba: el lienzo dibuja, el reloj corre, el 3D se amplía y se pliega sin reiniciar la escena, la perspectiva del operario cambia la imagen,
# la búsqueda abre la ficha, el filtro de calidad se aplica y no hay errores de consola.
import sys,uuid,io
from playwright.sync_api import sync_playwright
from PIL import Image,ImageChops,ImageStat
BASE=sys.argv[1] if len(sys.argv)>1 else 'http://localhost:3111'
SES=str(uuid.uuid4())
ARGS=["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist"]
fallas=[]
def ok(cond,msg):
    print(('OK   ' if cond else 'FALLA ')+msg)
    if not cond: fallas.append(msg)
def api(pg,accion,params,rol='sistema'):
    r=pg.evaluate("""async([ses,accion,params,rol])=>{const r=await fetch('/api/sie',{method:'POST',headers:{'x-demo-session':ses,'content-type':'application/json'},body:JSON.stringify({accion,params,rol})});return await r.json()}""",[SES,accion,params,rol])
    if not r.get('ok'): print('  (api)',accion,r.get('error'))
    return r
def imagen(loc): return Image.open(io.BytesIO(loc.screenshot())).convert('RGB')
def distinta(a,b,minimo=40):
    # Cuenta píxeles que cambian de verdad (un montacargas que se mueve cambia pocos píxeles frente a todo el lienzo).
    if a.size!=b.size: b=b.resize(a.size)
    d=ImageChops.difference(a,b).convert('L').point(lambda v:255 if v>30 else 0)
    return d.histogram()[255]>=minimo
with sync_playwright() as p:
    b=p.chromium.launch(args=ARGS)
    ctx=b.new_context(viewport={'width':1440,'height':1000}); ctx.add_init_script(f"localStorage.setItem('sie-sesion','{SES}')")
    pg=ctx.new_page(); errs=[]
    pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.on('console',lambda m: errs.append('console:'+m.text) if m.type=='error' and 'ERR_TUNNEL' not in m.text else None)
    pg.goto(BASE+'/#/agente/A4'); pg.wait_for_timeout(2000)
    api(pg,'nuevo_pedido',{'lineas':[{'producto':'PRD-001','cajas':300}],'fecha':'2026-12-18','descuento':8,'pago':'CREDITO'},'cliente')
    g=pg.evaluate("async(ses)=>{const r=await fetch('/api/sie?rol=sistema',{headers:{'x-demo-session':ses},cache:'no-store'});return await r.json()}",SES)
    for a in [a for a in g['vista']['aprobaciones'] if a['estado']=='PENDIENTE']:
        api(pg,'decidir',{'aprobacion':a['id'],'decision':'APROBAR','motivo':'Volumen'},a['rol'])
    api(pg,'aceptar_alternativa',{'opcion':'A'},'cliente'); api(pg,'enviar_solicitud',{},'cliente')
    api(pg,'reloj_hasta',{'fecha':'2026-12-16','hora':'14:02'})
    api(pg,'reloj_estado',{'corriendo':True,'vel':60})
    pg.reload(); pg.wait_for_timeout(3500)
    e3d=pg.locator('.e3d-alm3').first
    ok(e3d.count()==1,'El 3D del almacén está en la vista general')
    lienzo=e3d.locator('canvas.e3d-lienzo')
    ok(lienzo.bounding_box()['width']>300,'El lienzo tiene tamaño')
    im0=imagen(lienzo); ext=ImageStat.Stat(im0).stddev
    ok(sum(ext)>10,'El lienzo dibuja algo (no está en blanco)')
    # El reloj global corre y la escena se mueve
    h0=pg.inner_text('#reloj-hora'); pg.wait_for_timeout(4000); h1=pg.inner_text('#reloj-hora')
    ok(h0!=h1,f'El reloj global avanza ({h0} -> {h1})')
    ok(distinta(im0,imagen(lienzo)),'La escena cambia con el tiempo (paletas y montacargas en movimiento)')
    # Ampliar y plegar sin reiniciar la escena
    pg.evaluate("document.querySelector('.e3d-alm3 canvas').__marca=1")
    pg.click('button[data-grande]'); pg.wait_for_timeout(800)
    ok(pg.locator('body > .e3d-grande').count()==1,'Ampliar saca el 3D a pantalla completa')
    pg.wait_for_timeout(3500)   # llegan sondeos mientras está ampliado
    ok(pg.locator('body > .e3d-grande').count()==1,'Un refresco de datos no cierra la vista ampliada')
    pg.click('.e3d-grande button[data-grande]'); pg.wait_for_timeout(800)
    ok(pg.locator('.e3d-grande').count()==0,'Cerrar vuelve a la vista normal')
    ok(pg.evaluate("document.querySelector('.e3d-alm3 canvas').__marca===1"),'La escena es la misma (no se reinició)')
    # Perspectiva del operario
    antes=imagen(e3d.locator('canvas.e3d-lienzo'))
    pg.click('button[data-cam="operador"]'); pg.wait_for_timeout(1500)
    ok(pg.locator('button[data-cam="operador"][aria-pressed="true"]').count()==1,'Se activa la perspectiva del operador')
    ok(pg.locator('select[data-op] option').count()>=1,'Se puede elegir el equipo')
    ok(distinta(antes,imagen(e3d.locator('canvas.e3d-lienzo'))),'La imagen cambia a la del operador')
    pg.click('button[data-cam="general"]'); pg.wait_for_timeout(800)
    # Filtro de calidad
    pg.click('button[data-cat="CUARENTENA"]'); pg.wait_for_timeout(500)
    ok(pg.locator('button[data-cat="CUARENTENA"][aria-pressed="true"]').count()==1,'El filtro de cuarentena se aplica')
    pg.click('button[data-cat=""]'); pg.wait_for_timeout(300)
    # Búsqueda y ficha
    pg.fill('.e3d-buscar input','LT-UHT-1113'); pg.press('.e3d-buscar input','Enter'); pg.wait_for_timeout(1200)
    ficha=pg.locator('.e3d-ficha:not([hidden])')
    ok(ficha.count()==1 and 'LT-UHT-1113' in ficha.inner_text(),'Buscar un lote lo enfoca y abre su ficha')
    pg.screenshot(path='/tmp/shots/e2e_a4_3d.png')
    ok(not errs,'Sin errores de consola ni excepciones'+(' '+str(errs[:3]) if errs else ''))
    b.close()
print('RESULTADO:','TODO OK' if not fallas else f'{len(fallas)} falla(s)')
sys.exit(1 if fallas else 0)
