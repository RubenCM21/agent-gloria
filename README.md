# Centro SIE: siete agentes y un orquestador (PC4)

La página principal (`/`) es el **Centro SIE** (GE703, Grupo 6, caso Gloria): seis agentes de negocio (Comercial, Planeamiento y producción, Abastecimiento, Almacenes WMS, Transporte TMS y Finanzas), dos módulos con autoridad propia (Mantenimiento PM y Calidad QMS) y el orquestador A0. La demostración comercial anterior sigue en `/clasico.html`.

## Qué hay dentro

- **Agentes con reglas, no con IA:** cada decisión sale de reglas deterministas con su dato y su fuente; una persona decide solo los controles que quedan (contraoferta de descuento, lote, pago o abono fuera de regla, ajuste, compra sobre el límite). Los problemas de operación —internos o en ruta— los resuelven los agentes entre sí. La IA solo interpreta el chat y redacta resúmenes, y el sistema funciona sin ella.
- **Política inteligente de descuentos:** cada cliente guarda en el CRM su historial (pedidos entregados, meses con compras, puntualidad de pago). Con él y con el pedido, `lib/sie/politica.js` puntúa de 0 a 100 (cantidad 30, volumen mensual 10, variedad 10, frecuencia 15, fidelidad 15, historial de pagos 20), lo convierte en un máximo de hasta 10 %, lo limita por margen de cada producto y toma el menor. Hasta 5 % lo acepta el Ejecutivo comercial; más de 5 % y hasta el máximo, Jefatura Comercial, que puede autorizar, rechazar u ofrecer otro porcentaje exacto. El cálculo es interno: Jefatura solo escribe el porcentaje de su contraoferta (y un motivo, si quiere) y el sistema no deja pasar el máximo calculado (Alameda: 8,5 %). La política tiene versión (`2026-12-v1`) y se configura en un único lugar; la evaluación se guarda con cada cotización. El cliente solo ve respuestas naturales, sin costos, márgenes ni puntajes. El historial de los clientes de demostración es sintético.
- **Comercial A1 y portal del cliente:** el cliente ve su pedido completo (productos, precio, descuento, entregas con su horario, forma de pago y crédito) y lo confirma conversando: el agente no pide confirmar el pedido hasta que entrega, horario, pago y precio estén confirmados, y después no vuelve a ofrecer alternativas. DeepSeek solo interpreta el mensaje; las respuestas salen de textos predefinidos. Si el pedido pasa la línea de crédito, el exceso se abona antes a la deuda y solo queda pendiente el crédito (se paga tras la entrega, en abonos o de una vez); sin crédito, se paga al entregar. El horario se cambia por chat para todos los pedidos, solo para uno o para una entrega, siempre con confirmación.
- **Incidentes sin personas:** *externos* (accidente, bloqueo, tráfico): el TMS recalcula ruta y busca otro vehículo o chofer (o contrata uno externo), A1 le avisa al cliente el atraso y debe aceptarlo; si no, le propone esperar, entrega mañana a primera hora u otros días hasta que acepte. *Internos* (máquina, lote): se resuelven solos con otro lote, horas extra, máquina tercerizada o encargado temporal, sin avisar al cliente. Cada servicio de terceros tiene tarifa en `lib/sie/terceros.js` y Finanzas lo registra como gasto y lo paga a los 7 días.
- **A4 WMS autónomo (Huachipa y cámara fría):** el almacén se administra solo; la persona supervisa y provoca incidentes con **Simular**. Recepción física (3 min por lote, 2 min por paleta), cuarentena automática y ubicación progresiva; el motor de calidad (`lib/sie/calidad.js`, parámetros en `calidad_cfg.js`) libera o bloquea con sorteos reproducibles (normal 95/5, falla no grave 95/5, falla grave y lote en inspección 100 % bloqueo, bloqueo directo con 5/94/1 máquinas con problema) y deja cada sorteo en el registro. Más de 14 tipos de incidente (`incidentes_wms.js`) se resuelven en 10 pasos con costo extraordinario, y el conteo cíclico diario (`conteos.js`) recuenta antes de ajustar. El reloj global (pausa, ×1 a ×1800, +1 h, +1 día) corre en el navegador y el servidor lo recalcula al consultar. La vista (`almacen3d.js`, `agentes.js`) tiene gemelo digital 3D con modos general, isométrico, planta y perspectiva del operario o montacargas, pantalla completa sin reiniciar la escena, filtros, búsqueda con ficha, e inventario con solo disponible, cuarentena e inspección (reservado y bloqueado, en las fichas). Three.js va empaquetado en `public/vendor` (`node scripts/vendor-three.mjs`), sin CDN.
- **Planta 3D, modelo de decisión y Abastecimiento:** en Planeamiento hay tres pestañas nuevas: *Modelo de decisión* (lo que lee el agente, la escalera de 9 pasos y por qué se eligió cada orden especial y qué alternativas se descartaron), *Máquinas y mantenimiento* (las 18 fichas con calendario; Calidad y Mantenimiento ya no son pestañas principales: Calidad vive en Almacenes y Mantenimiento dentro de Planeamiento) y *Planta 3D* (gemelo digital con máquinas, tanques, cisternas, insumos y producto terminado, cada uno con su código y sus relaciones). Abastecimiento tiene Insumos, Recetas (con cajas a producir), Acopio de leche y Compras y contrataciones. Módulos: `lib/sie/vista_planta3d.js`, `public/sie/planta3d.js`, `public/sie/abastecimiento.js`, `public/sie/planeamiento.js`.
- **A5 Transporte (TMS) autónomo:** el agente programa solo —sin aprobaciones rutinarias— los viajes de Huachipa a Lima con una heurística de ventanas de tiempo (VRPTW: no se afirma optimalidad), asigna vehículo, conductor y auxiliares (hasta 50 cajas ninguno, 51–200 uno, más de 200 dos) y contrata un temporal solo cuando falta recurso. La Torre de control muestra lo esencial: seis indicadores, el **mapa GPS en vivo** (calles, satélite y vista 3D que sigue al camión), cada pedido con su avance por etapas y el **camión 3D por fuera y por dentro** con la carga planificada y la efectiva. El resto vive en las pestañas Flota y disponibilidad, Personal, Viajes, Incidencias e Historial y documentos. Las 17 incidencias (tráfico, cierres, lluvia, avería, falla de frío, GPS, personal, cliente ausente, rechazo…) se simulan con **Simular** y se resuelven en 12 pasos; los servicios externos (tráfico, clima, GPS) son simulados y se puede cortar su conexión: el sistema muestra el último dato válido y lo marca. La cotización y la confirmación del pedido revalidan el transporte sin reservar nada hasta confirmar. Módulos: `lib/sie/tms_*.js`, `lib/sie/vista_a5.js`, `public/sie/tms*.js`, `public/sie/camion3d.js`.
- **Vista del almacén:** pestaña «Almacén» con cifras (libre, reservado, en inspección, retenido, rechazado, en el muelle), el almacén 3D con rótulos y filtros por estado, y un panel por zonas que enfoca la línea elegida; la pestaña «Existencias» lista paletas por lote y estado.
- **Vista previa de documentos:** toda ficha, guía, factura o certificado se abre primero en una vista previa (el mismo archivo que se descarga) con «Descargar» e «Imprimir o guardar en PDF».
- **Vista del cliente:** línea del pedido de principio a fin, lugar de entrega que confirma o cambia, entregas con avance y hora estimada, avisos de incidentes con lo que debe confirmar (nueva fecha, ventana de recepción), historial y documentos suyos, sin lotes ni costos.
- **Proceso del almacén:** el día de la entrega, picking, packing, verificación, muelle y carga corren en tiempo real comprimido con su hora y sus recursos; las paletas pasan del rack al muelle y el camión sale al terminar.
- **Contabilidad de partida doble:** libro mayor derivado de las operaciones, cuatro estados financieros, proyección de caja y presupuesto.
- **Documentos y trazabilidad:** cada agente tiene Operación, Documentos e Historial; los documentos salen del estado, están marcados «SIMULADO — SIN VALIDEZ TRIBUTARIA» y apuntan a los que los respaldan.
- **Simular:** cada agente ofrece hechos aleatorios con semilla (reproducibles) y un menú que dice qué falta cuando un hecho no es posible. Historial consolidado de incidentes en el orquestador.
- **La empresa funciona sola (actividad automática):** una simulación de eventos discretos con semilla genera por cliente solicitudes (Poisson, ~7 por día hábil entre 12 clientes con los mismos tres productos, de 1 a 3 productos por pedido, cantidades dentro de un rango por tipo de cliente, descuento aleatorio, entrega de 1 a 7 días hábiles después de pedir, pago a crédito o contado y abonos que suman el total antes del plazo; sin pedidos automáticos de La Alameda, que se reserva para las pruebas reales), respuestas a cada cotización (acepta ≈80 %, modifica ≈15 %, rechaza ≈5 %, ajustado por plazo y condiciones; una sola decisión por versión) y pagos según la conducta de cada cliente. Con la misma semilla y el mismo estado se repite todo; recargar no vuelve a sortear (`lib/sie/actividad.js`, cola de la agenda del WES). Las averías, bloqueos, fallas de transporte, morosidad extraordinaria y crisis de liquidez **solo** ocurren con *Simular*. La persona solo descarga documentos, simula problemas o confirma alguna excepción.
- **Escenario fijo de demostración (sin pedidos aleatorios):** al abrir la aplicación se carga una foto fija de la empresa: 13 clientes con su crédito y ventana, ~50 pedidos en todas las etapas (cotizados, confirmados, en producción, en almacén, cargados, entregados, facturados y cobrados), almacenes a más de la mitad, camiones con viajes reservados para los próximos días y cuentas por cobrar con abonos a medias. Hay una foto por día de la semana (`data/escenario/base-<día>.json.gz`, generada con `node --import ./tests/entorno.mjs scripts/generar-escenario.mjs`; hay que regenerarla si cambia el motor o `VERSION`), así los fines de semana siguen siendo fines de semana. Todos los pedidos del guion llegan antes de hoy: durante el día nada consume el stock disponible y la prueba con La Alameda da el mismo resultado a cualquier hora (250 cajas de UHT, 300 de evaporada y 90 de fresca). Entregas (ley de entregas): lunes a viernes 8:00–18:00 y sábados 8:00–12:00; domingos y feriados nacionales del Perú (2026–2028, incluidos Jueves y Viernes Santo) no se entrega. La ventana de cada cliente se recorta a ese horario, el chat no acepta horarios fuera de él y, si al correr el escenario a la fecha real una entrega cae en feriado, pasa al primer día hábil con camión. «Simular» sigue siendo lo único que provoca hechos extraordinarios.
- **Plan de producción de 24 horas:** la planta trabaja todo el día. Hay pedidos, OP de clientes y entregas para los 10 días siguientes: las entregas se fabrican en una OP del cliente el día anterior (o hasta 2–3 días antes si ese día ya no hay leche o tiempo; cada OP de clientes termina a más tardar a las 20:00). Las OP de clientes (tipo *Pedido de cliente*) tienen cantidad exacta reservada y hora fija, desde las 08:30 cuando ya llegó la leche del acopio. En los 7 primeros días no hay OP libres; del día 8 al 10, en los huecos de cada línea, Planeamiento pone **OP libres** (tipo *Libre*): no están reservadas y las toma el primer pedido que las necesite. Su cantidad sale del tiempo del hueco (velocidad y arranque de la línea, limpieza CIP entre órdenes) y de la leche que queda en el día (tope de 9 500 L programados). La fresca tiene a lo más una OP libre por semana, con menos cajas que la UHT y la evaporada de ese día, y nunca se toma de una OP tan temprana que llegue sin su vida útil mínima. Abastecimiento compra a tiempo los envases de las OP libres. Las OP de clientes no ofrecen capacidad libre (`fija`).
- **Cotización Comercial ↔ Almacén ↔ Planeamiento:** Comercial pregunta a Almacén por el stock; si falta, pregunta a Planeamiento por una OP libre que lo cubra y le dice al cliente la fecha («250 listas en almacén y el resto de la producción del domingo»). Si el pedido pasa del stock más las OP libres, Planeamiento propone una **OP nueva con otra fecha** (después de las OP ya programadas), lo que agrega opciones de entrega; esa OP se registra solo cuando el cliente acepta el pedido. Al registrarlo, cada OP que lo abastece queda marcada como reservada (a nombre de quién, cuántas cajas y una versión nueva de la OP) y Almacén informa el stock que queda.
- **Camión según la política del TMS (en la cotización y al registrar):** primero los camiones que cubren la hora y la temperatura (la fresca solo va refrigerada), luego se descartan los que no tienen espacio o no soportan el peso; entre los que ya tienen pedidos ese día gana el que tiene la entrega más cercana al cliente (consolidación: menos combustible y tiempo); si ninguno, un camión sin pedidos. El horario de un camión es el de sus conductores propios. Si el cliente pide una hora sin camión, se le ofrece la más cercana; si no la acepta, se contrata un camión (o conductor) externo como gasto extra. Al registrar el pedido se reserva el espacio en ese camión, esa ventana y esa fecha. El picking, packing y verificación se adelantan desde las 14:00 de la víspera (turno de tarde del almacén) y la carga se hace a la hora del viaje: en un día normal todas las entregas llegan dentro de su ventana.
- **Ubicación exacta en el mapa:** La Alameda tiene una dirección real (Av. Nicolás Ayllón 2314, Ate; coordenadas aproximadas). En el chat, «📍 Elegir en el mapa» abre un mapa (MapLibre con OpenStreetMap y su buscador): el cliente busca o marca la puerta exacta y el sistema guarda dirección, coordenadas y el enlace de Google Maps. Comercial se lo pasa a Transporte, el TMS calcula la ruta hasta ese punto (red vial más el acceso a la puerta) y, si el pedido ya está registrado, vuelve a elegir el camión con su política (se mantiene si sigue siendo el mejor). Integrar el buscador propio de Google Maps necesitaría una clave de API de Google; el enlace de Google Maps funciona sin clave.
- **Crédito y pagos de La Alameda:** al contado se cobra contra la entrega. A crédito, al facturar se le avisa el plazo y la fecha límite, y durante los últimos 7 días recibe un recordatorio diario en su chat con el saldo; puede abonar desde el chat («quiero abonar», «abono 1500») tantas veces como quiera hasta pagar todo, y cada abono queda registrado en banco y en su historial.
- **Reinicios:** con el reloj real, a medianoche de Lima la sesión vuelve al escenario del nuevo día (las mismas OP, pedidos y entregas, corridos) y el caso de La Alameda empieza limpio. Adelantar el reloj de la simulación no reinicia nada: todo sigue según lo planeado. El botón **«Reiniciar caso Alameda»** borra solo lo registrado para La Alameda (chat, cotización, pedido, sus OP, viajes, facturas y abonos) y deja la operación de los demás clientes exactamente donde iba, a la misma hora simulada (también se pierden los hechos provocados con «Simular»).
- **Orquestación como centro de control:** 8 pestañas (estado general con embudo de pedidos, riesgos, decisiones pendientes y estado de cada agente; flujo entre agentes, procesos con trazabilidad completa, incidencias combinadas con su línea de 8 estados, decisiones, historial y documentos, asistente y operación). Las incidencias combinadas (`lib/sie/torre.js`) provocan varios hechos a la vez; cada módulo responde con sus reglas y el Orquestador solo coordina y registra.
- **Finanzas con dos modos en español claro:** *operativas* (lo principal primero: resumen con seis fichas, confirmar pago y entrega de cada pedido hasta cerrar la venta, por cobrar con historial crediticio, por pagar, gastos fijos, imprevistos con el costo de cada problema y presupuesto del mes con el efecto de los imprevistos; en «Más detalle»: tesorería con cuatro cuentas, costos e inventarios, contabilidad y activos, historial y documentos) y *gerenciales* para decidir (panel gerencial, estados financieros, rentabilidad y costos, presupuesto y proyecciones, inversiones y escenarios, decisiones y desempeño). Se alimenta de `lib/sie/fin_ops.js` y `lib/sie/fin_vista2.js`; el abono inicial, el plazo y los abonos de cada cliente quedan en su historial.
- **Asistente de consultas:** responde con consultas deterministas a los registros (caja, facturas, pedidos en riesgo, rentabilidad, máquinas, proveedores…), cada respuesta con sus referencias; si no puede, lo dice. No usa un modelo de lenguaje para evitar cifras inventadas.
- **Reloj:** +1 día, siguiente hito, reproducir a ×1, ×2 o ×4 y puntos de control (guardar y volver).

## Ejecutar en local

```bash
npm install            # solo instala pg
npm run local          # http://localhost:3111 (sin DATABASE_URL usa memoria)
npm test               # pruebas de reglas, orquestación, WMS, contabilidad, simulación y documentos
python3 -I tests/e2e/a4_3d.py http://localhost:3111   # navegador: 3D del A4 (ver cabecera del archivo)
npm run check          # sintaxis de todos los archivos
```

Copia `.env.example` a `.env` si quieres probar con base de datos o IA. En Vercel las variables van en *Settings → Environment Variables* (nunca en el repositorio).

## Pruebas de navegador

`tests/ui/*.py` usan Playwright con Chrome y WebGL por software: arrancan contra `npm run local` y guardan capturas en `/tmp/shots`.

```bash
npm run local &
python3 -I tests/ui/wms_tms_navegador.py   # desactualizado desde el A4 autónomo (ya no hay aprobaciones de lote)
python3 -I tests/ui/planta3d_navegador.py # Planta 3D, modelo de decisión de Planeamiento y Abastecimiento (puerto 3111)
python3 -I tests/ui/proceso_wms_navegador.py # desactualizado: busca la pestaña a4:pro, que ya no existe
python3 -I tests/ui/a5_navegador.py      # A5: mapa 3D, camión por fuera y dentro, pestañas e incidencia (puerto 3111)
python3 -I tests/ui/simulacion_documentos_navegador.py
python3 -I tests/ui/cliente_vista_previa_navegador.py
```

## Rutas reales (opcional)

El A5 calcula sus rutas sobre una **red académica** de 23 nodos y 35 tramos (`lib/sie/tms_red.js`), no sobre las calles reales: el mapa de fondo (OpenStreetMap o satélite) lo carga el navegador y necesita internet; sin él, el mapa sigue mostrando la red y los camiones. Las opciones de ruta del maestro (A1) pueden usar geometría real: con internet, `node scripts/importar-red-vial.mjs` la descarga desde OSRM y la guarda en `lib/sie/red-vial.js`.

## Más documentación

`MATRIZ_CUMPLIMIENTO.md` (qué cumple, qué es parcial y qué falta frente a la especificación), `GUIA_CENTRO_SIE.md`, `FLUJO_PC4.md` y `ENTREGA_DOCENTE.md`.

---

# Agente Comercial Gloria — PC3 y PC4 SIE (UNI)

Prototipo académico **independiente del proyecto previo**. Asesor B2B de productos lácteos, diseñado para **Comercial La Alameda S.A.C.** y clientes mayoristas/distribuidores.

**Abrir la demostración:** [Agente Comercial Gloria en Vercel](https://agente-comercial-gloria.vercel.app/) · [Video de prueba](https://youtu.be/c_QibJL2jXM) · [Código en GitHub](https://github.com/sebascarl28/Agente-Comercial-Gloria).

El video documenta un recorrido; para la evaluación en vivo, abrir la página y pulsar **Nueva simulación** antes de iniciar cada caso.

## Qué incluye el prototipo

- Interfaz responsive blanca y azul: chat principal, Clientes, Productos (con imágenes ilustrativas), Cotizaciones, Pedidos, Stock/Lotes, Plan de Producción, Finanzas y Jefatura Comercial.
- **DeepSeek** interpreta primero el lenguaje natural cuando hay una clave configurada; después se prueban Groq y su segundo modelo como respaldo. El backend, no la IA, consulta PostgreSQL y aplica reglas de negocio. Si ninguna API responde, el chat funciona en modo guiado (mensajes más limitados; se indica en pantalla).
- **La Alameda**: línea de crédito sintética de **S/ 30 000 a 30 días** aprobada previamente.
- Stock inicial de UHT: **250 cajas liberadas + 40 en inspección que NO cuentan como disponibles**; producción programada de **50 adicionales**, disponibles tentativamente a los seis días desde la carga del SQL.
- Caso normal y excepción por stock, opciones de entrega parcial voluntaria o por faltante, fechas propuestas por el cliente y sugeridas por el ERP simulado.
- Descuentos: el máximo sale de la política inteligente (puntaje del cliente y del pedido, tope por margen, límite de 10 %). El Ejecutivo acepta hasta 5 %; Jefatura Comercial, más de 5 % hasta el máximo, y puede contraofertar. El cliente debe aceptar el descuento ofrecido.
- Crédito: nueva empresa inicia en **S/ 0**; solicita opcionalmente una línea; Finanzas aprueba, contraoferta o rechaza y el cliente acepta/rechaza el monto antes de activar la línea.
- Pago contado, crédito aprobado o esquema académico de **anticipo 40 % + saldo 60 %**. La tabla PAGOS registra vencimientos, **no** cobros reales.
- Resumen al existir cotización; el pedido solo se registra cuando pago/entregas están acordados, no hay aprobaciones pendientes y el backend revalida stock y crédito. Las unidades en planes PP-PI se asignan **condicionalmente**: no equivalen a stock liberado ni fecha logística garantizada.
- Historial de versiones de cotización, bandejas internas por rol y conversaciones almacenadas en la base de datos.

## 1. Crear base de datos nueva en Supabase

1. Ve a <https://supabase.com/dashboard> y crea un **proyecto nuevo** para este repositorio. No utilices el proyecto anterior si deseas mantenerlos independientes.
2. En **SQL Editor**, ejecuta en orden `sql/01_esquema.sql`, `sql/02_datos_demo.sql`, `sql/03_simulaciones_aisladas.sql`, `sql/04_cotizaciones_multiproducto.sql` y `sql/05_escenario_pc3_360.sql`; para la PC4 agrega `sql/06_recorrido_postpedido.sql` (recorrido del pedido hasta el cobro; ver `FLUJO_PC4.md`). El de la PC3 instala el escenario académico sin cambiar los datos base de la demo normal; el de la PC4 solo crea funciones y no toca tablas existentes. Si el proyecto ya funciona, no vuelvas a ejecutar los scripts de instalación; aplica solo migraciones pendientes.
3. En **Project Settings → Database → Connection string**, copia el URI del **Session Pooler** (o el método de conexión disponible). Revisa si el entorno de Vercel necesita IPv4. Usa `sslmode=require` cuando corresponda.
4. Una contraseña que contenga caracteres reservados como `@`, `#`, `/` debe ir codificada en la URL (`@` se convierte en `%40`).

El esquema crea las tablas `clientes`, `contactos_cliente`, `direcciones_entrega`, `productos`, `stock_lotes`, `plan_produccion`, `cotizaciones`, `cotizacion_detalle`, `historial_cotizaciones`, `solicitudes_credito`, `solicitudes_descuento`, `pedidos`, `entregas`, `pagos`, `reservas_stock`, `asignaciones_produccion` y `conversaciones`.

> **Datos ficticios:** los RUC, celulares, contactos, correos y direcciones precargados son deliberadamente de ejemplo. Las imágenes SVG son ilustraciones creadas para esta demo, no fotografías oficiales de productos Gloria.

## 2. Código y despliegue

Repositorio: **`sebascarl28/Agente-Comercial-Gloria`**. El código vive en `public/` (interfaz), `api/` (endpoints), `lib/` (reglas y servicios), `sql/` (instalación y escenarios PC3 y PC4) y `tests/` (pruebas). Los cambios se revisan en una rama y se unen a `main` mediante una pull request. Vercel despliega automáticamente los cambios de `main` si el proyecto conserva su integración con GitHub.

## 3. Configurar Vercel

1. Si aún no existe el proyecto en Vercel, entra a <https://vercel.com/new> y selecciona **Import Git Repository** → `sebascarl28/Agente-Comercial-Gloria`.
2. Si solicita framework, elige **Other**. El proyecto ya contiene `vercel.json` con `outputDirectory=public` y funciones en `api/`.
3. En **Project Settings → Environment Variables**, configura las claves indicadas a continuación. Para el despliegue inicial puedes añadírselas antes del primer Deploy.
4. Para la instalación inicial pulsa **Deploy**. Después, comprueba en **Deployments** que el commit unido a `main` termine en **Ready / Production**. La URL raíz `/` abre el chat.

### Variables de entorno (credenciales de servicios, SOLO Vercel)

| Variable | Contenido |
|---|---|
| `DATABASE_URL` | URI privado PostgreSQL de **tu nuevo proyecto Supabase**. |
| `GROQ_API_KEY` | Tu clave de Groq para respaldo de la conversación. |
| `GROQ_MODEL` | `openai/gpt-oss-120b` (puedes sustituir por un modelo soportado en tu cuenta). |
| `DEEPSEEK_API_KEY` | (Opcional) Clave de DeepSeek. Si existe, se usa primero. Solo en Vercel o en tu `.env` local; nunca en el repositorio. |
| `DEEPSEEK_MODEL` | (Opcional) `deepseek-flash` por defecto. |
| `GROQ_MODEL_RESPALDO` | (Opcional) Segundo modelo de Groq; por defecto `openai/gpt-oss-20b`. |
| `IA_PROVEEDOR_PRIMERO` | (Opcional) `groq` para invertir la prioridad; sin esta variable, DeepSeek va primero. |

En ningún caso compartas `DATABASE_URL` ni claves Groq en chat, capturas de pantalla o archivos GitHub. Finanzas y Jefatura no requieren contraseña en esta demostración; sus decisiones siguen validadas por las reglas comerciales del backend.

**Importante:** esta demo sin acceso por roles permite que cualquier visitante de la URL use Finanzas y Jefatura en su propia sesión de simulación y consuma cuota de Groq. No usar con datos reales. Si Vercel protege los previews, el evaluador debe usar el dominio público de producción.

## 4. Probar en el navegador

1. Selecciona **Comercial La Alameda S.A.C.** en el chat.
2. Escribe **«Necesito 300 cajas de leche UHT»**. Debería indicar **250 libres y 50 previstas** tras producción. También puedes pulsar **Cotizar**.
3. Ve a **Opciones de entrega**, elige dos entregas o propón fechas propias y acepta la propuesta.
4. Solicita **8 %**. El agente crea una solicitud pendiente.
5. Abre **Jefatura Comercial**, revisa el margen y autoriza por ejemplo **8 %** sin introducir PIN. Al regresar al chat, el cliente debe **Aceptar descuento**.
6. Selecciona **Opciones de pago → Crédito aprobado** (La Alameda ya tiene S/ 30 000).
7. Verifica que el resumen permite **Confirmar pedido**. El ERP revalida stock, asignaciones, crédito y aprobaciones antes de registrar.
8. **Clientes → Registrar nuevo cliente**. Usa un RUC de prueba de 11 dígitos no existente, elige `MAYORISTA` o `DISTRIBUIDOR`, luego **Solicitar crédito**. En Finanzas aprueba, contraoferta o rechaza. La decisión queda pendiente de aceptación del cliente; una oferta aprobada no activa la línea por sí sola.

Para una prueba normal que **no consuma** las 250 cajas UHT, cotiza por ejemplo **100 cajas de evaporada**; así podrás ejecutar después la excepción de UHT en la misma base de datos.

Más ideas en `PRUEBAS_PC3.md`.

## 5. Arquitectura y límites

```text
Navegador: public/index.html + styles.css + app.js
    ↓  API HTTPS de Vercel (demo pública sin contraseñas de acceso)
api/chat.js → lib/ai.js (Groq: interpreta/intenta conversar)
api/action.js → lib/service.js (cotizaciones, clientes, pagos, entregas, confirmación)
api/gestion.js → lib/service.js (decisiones de Finanzas y Jefatura validadas por reglas)
api/bootstrap.js → lectura del catálogo, stock y estado
    ↓
lib/db.js → PostgreSQL de Supabase (DATABASE_URL, solo en servidor)
```

- El chat **no inventa** stock, precio, crédito, descuentos autorizados ni promesas de entrega: se calculan/consultan en el backend. Si Groq falla, se usa un analizador guiado limitado.
- Una cotización admite hasta tres variedades de leche. El backend valida cantidades, descuentos y entregas por producto; cambiar una cantidad obliga a revisar la entrega y cualquier descuento autorizado.
- No integra SAP real, pasarela de pago, correos ni servicios de transportes; **simula integraciones** ERP (QM/PP-PI/stock/crédito) de forma auditable.
- Límite académico de seguridad: el acceso a las áreas es libre en esta demo. No emplear para operaciones con clientes verdaderos ni para producción empresarial. No hospedar datos personales reales.
- Se sugieren fechas mediante inventario y producción; el sistema no confirma automáticamente una fecha logística ni libera un lote que sigue en inspección.

## 6. Pruebas técnicas

Con Node.js 20 o posterior:

```bash
npm install
npm test
npm run check
```

Para ejecución local de API/cliente se necesita configuración del proyecto de Vercel y las variables privadas; puedes usar `npx vercel dev` con la cuenta correspondiente.

## 7. Guía para evaluar el agente

| Aspecto solicitado | Implementación y evidencia |
|---|---|
| Propósito, entradas y salidas | Atiende pedidos B2B. Recibe texto del cliente, variedad, cajas, fechas, pago y dirección; entrega cotización versionada, propuesta por producto y, tras confirmación, pedido. |
| Fuentes y herramientas | Catálogo, lotes liberados, planes de producción, línea de crédito y direcciones sintéticos en PostgreSQL; navegador, API de Vercel y proveedor de IA. No hay SAP real. |
| Reglas, permisos y responsable | `lib/service.js` valida stock, Calidad, margen, crédito y reserva. El cliente acepta entregas y ofertas. Jefatura decide descuentos especiales y Finanzas el crédito. En esta demo las pestañas no tienen autenticación; las decisiones son académicas. |
| Escalamiento y bitácora | Descuentos superiores a 5 % pasan a Jefatura; crédito insuficiente a Finanzas; falta de cobertura a Planeamiento. Las conversaciones, versiones y aprobaciones quedan registradas por simulación. |
| Supuestos y datos | Soles, cajas, IGV 18 %, crédito de ejemplo S/ 30 000 a 30 días y productos/direcciones ficticios. Las fechas logísticas son propuestas, nunca promesas; producción prevista depende de Calidad. |
| Uso de IA y validación humana | DeepSeek/Groq proponen interpretaciones. El servicio valida antes de actuar; el cliente acepta condiciones y el humano decide excepciones comerciales. El equipo debe revisar el recorrido en vivo y las cifras del resumen. |
| Fallos | Consultar `/api/health?groq=1` y Vercel → Logs. Si falla IA, probar el proveedor siguiente o reglas guiadas; si falla base de datos, revisar `DATABASE_URL`/pooler. Más detalles en `ENTREGA_DOCENTE.md`. |

**Caso normal reproducible:** pulsa **Nueva simulación**, cotiza 10 cajas de fresca y 20 de evaporada, solicita fechas separadas, acepta las entregas, elige pago y confirma tras el resumen. **Excepción prioritaria:** inicia **Caso PC3 · 360 cajas**, observa 340 disponibles y 20 condicionadas a producción y liberación de Calidad, acepta una propuesta viable y muestra la autorización humana del descuento. Consulta `PRUEBAS_PC3.md` para resultados esperados; la validación observada se obtiene ejecutando las pruebas (`npm test`) y la demostración en vivo. El [video de prueba](https://youtu.be/c_QibJL2jXM) respalda la explicación, sin sustituir la ejecución en directo.

---

**Hecho para una evaluación académica en GE703 – Sistemas Integrados Empresariales.**
