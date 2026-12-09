# Prueba de navegador del seguimiento GPS: corre el caso 300/200 hasta que el camión sale y mira el mapa.
# El entorno de desarrollo no tiene internet: las teselas y el ruteo (OSRM) se simulan con respuestas locales; en el navegador del usuario son reales.
# Uso: node scripts/dev-server.mjs 3111 &  python3 -I tests/ui/gps_navegador.py  (capturas en /tmp/shots)
from playwright.sync_api import sync_playwright
import uuid, json, math, struct, zlib, re
SES=str(uuid.uuid4())
def png(w=256,h=256,rgb=(226,232,240)):
    fila=b'\x00'+bytes(rgb)*w
    raw=fila*h
    def ch(t,d): c=struct.pack('>I',len(d))+t+d; return c+struct.pack('>I',zlib.crc32(t+d)&0xffffffff)
    return b'\x89PNG\r\n\x1a\n'+ch(b'IHDR',struct.pack('>IIBBBBB',w,h,8,2,0,0,0))+ch(b'IDAT',zlib.compress(raw))+ch(b'IEND',b'')
TESELA=png()
def osrm(route):
    m=re.search(r'driving/([-\d.]+),([-\d.]+);([-\d.]+),([-\d.]+)',route.request.url)
    lng0,lat0,lng1,lat1=map(float,m.groups())
    rutas=[]
    for k,(amp,dur) in enumerate([(0.0,52),(0.012,60),(-0.015,71)]):
        pts=[]
        for i in range(0,241):
            t=i/240
            pts.append([lng0+(lng1-lng0)*t+amp*math.sin(t*math.pi*3)*0.5, lat0+(lat1-lat0)*t+amp*math.sin(t*math.pi)+0.002*math.sin(t*60)])
        rutas.append({'duration':dur*60,'distance':14000+k*1800,'geometry':{'type':'LineString','coordinates':pts}})
    route.fulfill(status=200,content_type='application/json',body=json.dumps({'code':'Ok','routes':rutas}))
def api(pg,accion,params,rol):
    return pg.evaluate("""async([ses,accion,params,rol])=>{const r=await fetch('/api/sie',{method:'POST',headers:{'x-demo-session':ses,'content-type':'application/json'},body:JSON.stringify({accion,params,rol})});return r.json();}""",[SES,accion,params,rol])
def ver(pg):
    return pg.evaluate("""async(s)=>{const r=await fetch('/api/sie?rol=ejecutivo',{headers:{'x-demo-session':s}});return (await r.json()).vista;}""",SES)
with sync_playwright() as p:
    b=p.chromium.launch()
    ctx=b.new_context(viewport={'width':1440,'height':1000})
    ctx.add_init_script(f"localStorage.setItem('sie-sesion','{SES}')")
    ctx.route('**/tile.openstreetmap.org/**',lambda r:r.fulfill(status=200,content_type='image/png',body=TESELA))
    ctx.route('**/router.project-osrm.org/**',osrm)
    pg=ctx.new_page(); errs=[]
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
    api(pg,'avanzar',{'hasta':'2026-12-18'},'sistema')
    # El día de la entrega el almacén trabaja en tiempo real (picking, packing, carga); el camión sale al terminar.
    for _ in range(80):
        v=ver(pg)
        if v['viajes']: break
        pg.wait_for_timeout(3000)
    print('viajes en ruta:',len(v['viajes']))
    pg.goto('http://localhost:3111/#/agente/A5'); pg.wait_for_timeout(3000)
    print('mapa leaflet:',pg.locator('.leaflet-container').count(),'| teselas:',pg.locator('.leaflet-tile').count(),'| camiones:',pg.locator('.gps-camion').count(),'| rutas svg/canvas:',pg.locator('.leaflet-overlay-pane path, .leaflet-overlay-pane canvas').count())
    pg.screenshot(path='/tmp/shots/g_a5_1.png')
    x0=pg.evaluate("document.querySelector('.gps-camion')?.getBoundingClientRect().x")
    pg.wait_for_timeout(5000)
    x1=pg.evaluate("document.querySelector('.gps-camion')?.getBoundingClientRect().x")
    print('el camión se mueve:',x0,x1)
    pg.screenshot(path='/tmp/shots/g_a5_2.png')
    print('ERRS',errs[:6]); b.close()
