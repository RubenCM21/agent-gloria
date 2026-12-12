# Matriz de cumplimiento — Centro SIE (GE703, Grupo 6, Gloria)

Frente a `Especificacion_Maestra_SIE_Gloria_para_Claude.md`, §19. Estado según el código y las pruebas que existen hoy; **Cumple** solo si hay una prueba automática o de navegador que lo demuestra. «Parcial» y «No cumple» se explican en la última columna.

Resultado de la última corrida: `npm test` → 345 pruebas, 0 fallas; `npm run check` → sintaxis correcta en todos los archivos. Navegador (Playwright + Chrome con WebGL por software): `tests/ui/wms_tms_navegador.py`, `proceso_wms_navegador.py`, `gps_navegador.py` y `simulacion_documentos_navegador.py`, sin errores de consola. El mapa de calles y el ruteo se probaron con respuestas simuladas porque el entorno de desarrollo no tiene internet.

| ID | Requisito | Archivos | Estado | Prueba / límite |
|---|---|---|---|---|
| P01 | Estado inicial 820 cajas, seis lotes, sin transacciones; fecha Lima y reloj pausado | `lib/sie/maestro.js`, `orquestador.js` | Parcial | `sie_contabilidad` (apertura sin ventas ni deudas) y comprobación de 6 lotes / 820 cajas. El reloj parte pausado pero en la fecha fija del escenario (D0 = 15/12/2026), no en la hora real de Lima. |
| P02 | «300 cajas de leche entera» → UHT; carrito editable; sin Markdown crudo | `conversacion.js`, `lib/ai.js` | Cumple | Pruebas heredadas `conversacion_natural`, `dialogo`, `casos_completos_chat`. |
| P03 | Tres intenciones en una frase sin perder datos | `conversacion.js` | Cumple | `lenguaje_informal`, `reglas_flexibles`, `memoria_conversacion`. |
| P04 | Descuentos 5/10 %, margen por SKU, volumen, contraoferta de Jefatura | `politica.js`, `comercial.js`, `motor.js` | Cumple | `sie_descuentos` (17 pruebas: puntaje por criterio, tope por margen, mínimo de los tres, decisor por porcentaje, contraoferta con porcentaje exacto, evaluación guardada por cotización, vista del cliente sin datos internos) y `sie_excepciones`. El historial de los clientes de demostración es sintético. |
| P05 | Regresión Alameda S/ 29 056,32 | — | Parcial | No hay prueba con esa cifra. El caso de referencia del Centro SIE (300 cajas, 8 %) da S/ 19 540,80 y está probado en `sie_recorrido`. |
| P06 | Crédito automático; exceso → abono/contado; pago no verificado no habilita | `comercial.js`, `finanzas.js` | Cumple | `sie_excepciones` (crédito excedido, abono pendiente, ABONO sin identificar). |
| P07 | 100 UHT con stock; 300 con faltante; 20 en inspección solo condicional | `planta.js`, `base.js` | Cumple | `sie_recorrido` («disponible 200 = 260 − 40 − 20»), `sie_excepciones`. |
| P08 | Pedido grande exige CTP sin promesa inventada | `planta.js` | Cumple | `sie_recorrido` (capacidad 150 libre; materiales limitan la orden). |
| P09 | OP parcialmente comprometida; sin doble asignación | `planta.js` | Parcial | Cubierto por el recorrido 300/200; no hay prueba con varias OP y varios pedidos a la vez. |
| P10 | Cotización no reserva; confirmación atómica e idempotente | `motor.js` | Cumple | `sie_excepciones` («Cotización vencida…», «Evento duplicado… no se procesa dos veces»). |
| P11 | Dos clientes compiten por stock/crédito | — | No cumple | Un solo cliente demostrativo; no hay prueba de competencia entre dos. |
| P12 | Horarios 09–10 y 09:30–10:45 validados con recurso real | `logistica.js` | Parcial | Se valida fecha (domingo, feriado, mismo día) y ventana básica; no se interpretan rangos libres con descarga y dirección. |
| P13 | Otro camión/conductor, consolidación, transporte temporal con costos | `logistica.js` | No cumple | Flota propia fija; no hay contratación temporal ni consolidación. |
| P14 | OP respeta máquinas, personal, materiales, mantenimiento, cuarentena | `planta.js`, `mantenimiento.js` | Parcial | Máquinas, materiales y paradas sí; personal y capacidad de cuarentena no. |
| P15 | Plan diario sin producir de más ni ventas artificiales | `planta.js` | Cumple | Las ventas simuladas están desactivadas por defecto; el plan no crea pedidos. |
| P16 | Falla durante OP conserva producido y replanifica | `planta.js`, `mantenimiento.js` | Cumple | `sie_excepciones` (falla correctiva, primer lote reforzado), `sie_simulador`. |
| P17 | Reparación sin evidencia no reanuda | `mantenimiento.js` | Parcial | La orden se cierra por el técnico; la liberación sanitaria no se modela aparte. |
| P18 | Faltante de insumos → MRP y proveedor alterno | `abastecimiento.js` | Parcial | MRP y compra con límite delegado probados; proveedor alterno y tanques no. |
| P19 | Lote en cuarentena hasta liberar; no vender antes | `calidad.js`, `wms.js` | Cumple | `sie_wms` (producción a inspección, liberar sube al rack), `sie_excepciones`. |
| P20 | Rechazo parcial/total activa trazabilidad y replanifica | `calidad.js` | Cumple | `sie_excepciones` (rechazo, retención con reasignación de cobertura). |
| P21 | WMS 3D con HU, lote, posición y cantidad; movimiento por pasillos | `wms.js`, `public/sie/almacen3d.js` | Cumple | `sie_wms` (6 pruebas) + `sie_a4_wms` (21 pruebas, incluye estadísticas con semilla) + `tests/e2e/a4_3d.py` (navegador). |
| P22 | Picking parcial, FEFO, vida útil; falla de montacargas replanifica | `wms.js`, `tareas.js` | Parcial | FEFO y picking parcial (queda el resto en el rack y una HU nueva pasa al muelle) probados en `sie_piso`; no hay competencia entre tareas por equipo ni falla de montacargas. |
| P23 | Packing/staging/carga por tiempo y recursos; salida a tránsito | `tareas.js`, `logistica.js` | Parcial | `sie_piso`: el día de la entrega corren picking, packing, verificación, muelle y carga con las tasas de la especificación; el camión sale al terminar la última y salen las paletas del muelle. Personal y equipos son fijos, no se reparten entre varias entregas. |
| P24 | Capacidad de ubicación/muelle/vehículo; pallets, volumen, peso, frío | `wms.js`, `logistica.js` | Parcial | Capacidad de ubicación y carga por peso/frío probadas (`sie_excepciones`, tres productos); muelles no. |
| P25 | Ruta sobre red vial, marcador progresivo; bloqueo recalcula ETA | `tms_red.js`, `tms_plan.js`, `tms_viaje.js`, `tms_inc.js`, `public/sie/tms-mapa.js` | Parcial | Marcador progresivo desde la posición real del camión, cierre de vía y lluvia recalculan desde donde está y la llegada no se adelanta (`sie_a5_obligatorias`, pruebas 17-18, y `tests/ui/a5_navegador.py`). La red es **académica** (23 nodos, 35 tramos), no OpenStreetMap; el mapa de fondo lo carga el navegador y no se pudo verificar con internet real (solo con teselas simuladas). Tráfico, clima y GPS son simulados y se pueden cortar (`tms_ext.js`).
| P26 | Accidente y falla simultáneos no detienen lo independiente | `motor.js`, `simulador.js` | Cumple | `sie_simulador` («cada módulo genera un hecho… no rompe WMS ni contabilidad»). |
| P27 | Cambio de fecha valida vida útil y conserva la promesa original | `comercial.js` | Cumple | `sie_excepciones` (leche fresca 70 %, cambio de fecha del cliente). |
| P28 | GPS llegada sin POD no entrega; POD sin pago no cancela deuda | `tms_viaje.js`, `finanzas.js` | Cumple | `sie_a5_obligatorias` pruebas 28-30: la llegada por GPS no cierra la entrega; el ePOD sale solo tras descarga y verificación; la factura a crédito sigue pendiente hasta el cobro.
| P29 | GRE y expediente con ID por pedido/viaje; documentos simulados identificados | `documentos.js` | Parcial | `sie_documentos` (4 pruebas, traza cotización→factura, sello «SIMULADO»). La guía lleva remitente, destinatario con RUC, puntos de partida y llegada, motivo, modalidad, vehículo, conductor y peso; un solo destinatario, sin versiones ni rectificación; no se emite boleta. |
| P30 | Anticipo y entrega parcial sin duplicar | `finanzas.js` | Cumple | `sie_excepciones` («Anticipo: 40 %…», «la factura lo descuenta»). |
| P31 | Pago duplicado/no identificado no reduce saldo | `finanzas.js` | Cumple | `sie_excepciones` (abono sin identificar), `sie_contabilidad`. |
| P32 | Cotejo a tres vías; bloquea solo lo cuestionado; conciliación | `finanzas.js` | Cumple | `sie_excepciones` («orden 100, recibido 90, facturado 100»; conciliación de seis estados). |
| P33 | Costo extraordinario, presupuesto y rentabilidad coherentes | `finanzas.js`, `gerencial.js` | Parcial | `sie_contabilidad` (comprometido vs ejecutado). Costos extraordinarios de transporte no se prorratean al pedido. |
| P34 | Libro balanceado; ejemplo S14; caja ≠ utilidad | `contabilidad.js` | Cumple | `sie_contabilidad` («S14: … utilidad 3 000 al entregar, caja cero»). |
| P35 | Cuatro estados + proyección cuadran con fuentes | `contabilidad.js`, `gerencial.js` | Cumple | `sie_contabilidad` (balance cuadra en cada etapa). |
| P36 | Evento perdido de entrega → alerta de factura pendiente y recuperación sin duplicar | `orquestador.js` | Parcial | Idempotencia y reanudación tras caída probadas (`sie_excepciones`). El A0 no tiene bandeja de salida persistente; la recuperación de un evento perdido no está demostrada. |
| P37 | Simular por módulo con recurso elegible; semilla reproduce; solución depende del estado | `simulador.js`, `vista.js` | Cumple | `sie_simulador` (6 pruebas) + navegador (menú, aleatoria, tipos con su condición). |
| P38 | Reloj pausado/acelerado/salto; checkpoint y restauración | `reloj.js`, `motor.js` | Parcial | `sie_reloj` (volver a un punto restaura exacto; solo 3 puntos). Velocidades ×1/×2/×4, no hasta 86 400×. |
| P39 | Reinicio de chat conserva pedidos; reinicio exacto; recarga conserva datos | `motor.js`, `lib/sie/repo.js` | Parcial | Persistencia en Postgres con memoria como respaldo; probada con memoria. La prueba contra Supabase real depende de la `DATABASE_URL` de Vercel. |
| P40 | Cliente no ve a otros ni internos; control de acceso en backend | `vista.js` | Parcial | `sie_orquestacion` («Vista del cliente… nunca márgenes, costos, stock»). Un solo cliente, así que «otro cliente» no se puede probar. |
| P41 | IA o ruteo caído: degradación honesta | `lib/ai.js` | Cumple | `resiliencia`, `ai`; sin claves el sistema funciona con reglas. |
| P42 | Navegación real de interfaces y documentos; 3D y mapa sincronizados; BI con ND | `public/sie/*` | Parcial | Navegador: recorrido de agentes, documentos, menú Simular. BI muestra ND donde no hay partidas (`sie_contabilidad`); no hay prueba visual del BI completo. |

## Resumen

- Cumple: 20 de 42. Parcial: 20. No cumple: 2 (P11, P13).
- Los «Parcial» son límites reales; ninguno se oculta con datos decorativos.

## Limitaciones conocidas

1. **Calles reales sin verificar en vivo.** El mapa y las rutas por calle se piden desde el navegador a OpenStreetMap y al servidor público de OSRM; sin internet se muestra el esquema de rutas del sistema. El servidor sigue con 3 opciones por cliente.
2. **Reloj.** Fecha de arranque fija (15/12/2026), tope ×4 en reproducción; sin hora real de Lima.
3. **Un cliente y una flota propia.** No hay competencia entre clientes ni transporte externo.
4. **Documentos derivados del estado.** No hay versionado, rectificación ni GRE con varios destinatarios.
5. **A0 sin bandeja de salida persistente.** Cubre duplicados y caída, no pérdida de eventos.
6. **VRP, muestreo detallado de calidad y personal de producción** no están modelados.
7. **Ventas simuladas de fondo** desactivadas por defecto.
8. **Tiempos de calidad y mantenimiento.** Nada dura un día completo salvo las esperas externas listadas abajo. Cuarentena de un lote: 20, 40 o 60 min según sus cajas (hasta 150, 300 o más; máximo 1 h). Inspección: 1, 2 o 3 h según las cajas. Liberar un lote por calidad no demora: es el resultado de lo anterior. Liberar una máquina: 1 h sin limpieza y 2 h con limpieza (3 h en UHT, evaporadores y esterilizadores). Mantenimiento preventivo y correctivo: de 1 a 8 h (el correctivo, de 1 a 5 h de reparación más diagnóstico, espera, pruebas y liberación). Esperas que pasan de un día y que se dejaron por ser externas: repuesto especial 24 h (`EXTERNOS.repuestos.plazoH`), reacondicionado 72 h, instalación de un activo nuevo 12 h, movilización de maquila 6–12 h, plazo de proveedores en días y revisión de condición cada 24 h. Las pruebas del recorrido 300/200 se movieron a las nuevas fechas (entregas el D+2 y el D+3, porque la producción se libera el mismo día).
9. **Pruebas contra Supabase real** no se corrieron desde el entorno de desarrollo (sin acceso); se verificó el despliegue y `/api/health`.

## A5 Transporte (TMS)

`tests/sie_a5_obligatorias.test.js` tiene 34 pruebas, una por cada comprobación obligatoria del §27 de la especificación del A5 (pedido pequeño sin auxiliar, consolidación, ventanas, vehículo/conductor/auxiliar temporal, incidencias con 12 pasos, falla de frío, sustitución, sobrecostos, carga y descarga progresivas, ePOD, facturación, persistencia, reloj, caída de conexión y real frente a simulado). `tests/ui/a5_navegador.py` cubre el mapa, el 3D y las pestañas en un navegador real.

**Limitaciones declaradas:**
- La programación firme se arma el día anterior (guía y hoja de ruta); al confirmar el pedido solo se revalida la factibilidad del transporte, sin reservar recursos hasta ese momento.
- La cotización no deja un registro propio en el TMS: la evaluación vive en las verificaciones del pedido.
- La red vial es académica; las APIs externas (tráfico, clima, GPS) son simuladas y las teselas del mapa no se pudieron probar con internet real.
- Con lluvia, el regreso a planta puede cambiar décimas de minuto por el perfil horario del tráfico; las entregas nunca se adelantan.
- El código 3D del navegador (`camion3d.js`) solo se verifica en el navegador, no en Node.

## Planeamiento, Abastecimiento, Producción, Calidad y Mantenimiento (pruebas obligatorias)

`tests/sie_obligatorias.test.js` tiene las 42 pruebas obligatorias O01–O42 (§63 de la especificación): lotes bloqueados y reasignación, emergencias y agrupación, ampliación de horario, capacidad externa y maquila, simulación de conflicto, ejecución progresiva, preventivo, correctivo, MTBF/MTTR, reemplazo, compra de repuestos, vehículos, liberación sanitaria, WMS, costos y documentos, reloj y simultaneidad. Resultado: 42/42; el conjunto completo (`npm test`) pasa 544/544.
`tests/sie_planta3d.test.js` valida la forma de la vista 3D. `tests/ui/planta3d_navegador.py` recorre en un navegador real la Planta 3D, el Modelo de decisión y Abastecimiento (20 comprobaciones).

**Limitaciones declaradas:**
- La marca «habitual» y la política de cuarentena operan solo sobre el stock libre; el modelo antiguo de `comprometido` convive con el nuevo.
- Las inversiones por reemplazo todavía no pasan a Finanzas (Finanzas y Orquestador quedan para la fase siguiente).
- Las cisternas de acopio se ven en la Planta 3D, no en el mapa GPS de Transporte.
- La escena 3D solo se verifica en el navegador (WebGL por software), no en Node; los modelos son geométricos, no escaneados.
- `tests/ui/wms_tms_navegador.py` y `tests/ui/proceso_wms_navegador.py` están desactualizados desde antes de este cambio.

## Finanzas, Orquestador y actividad automática

`tests/sie_actividad.test.js` (A01–A15; A16 de 90 días con `SIE_LARGO=1`) cubre la generación automática: demanda entera sin domingos, una decisión por versión de cotización, rechazo sin reservas firmes, documentos derivados reales, reproducibilidad por semilla, recarga sin volver a sortear, avance fino igual a salto, pausa y reanudación, libro y balance cuadrados tras 30 días y ningún incidente extraordinario sin *Simular*. `tests/sie_torre_finanzas.test.js` (T01–T15) cubre torre de control (flujo solo con traspasos reales, trazabilidad, incidencias combinadas con estados, hitos cronológicos), simulaciones de morosidad y de liquidez, antigüedad de saldos que suma las cuentas por cobrar, indicadores con fórmula y fuente, programación de pagos y asistente (respuestas con referencias; lo desconocido declara su límite). `tests/ui/orquestacion_finanzas_navegador.py` recorre las 8 pestañas de cada agente en un navegador real (20 comprobaciones).

**Limitaciones declaradas:**
- Finanzas completa (`lib/sie/fin_ops.js`, `lib/sie/fin_vista2.js`, `lib/sie/fin_principal.js`, `public/sie/finanzas.js`): confirmación de pago y entrega de cada pedido (se cierra al estar entregado, facturado, cobrado y conciliado), gastos fijos, imprevistos con su costo y su efecto en el presupuesto por área, tarifario de cada problema; cuentas por cobrar con cobros (fecha, hora, medio, saldo antes y después), historial crediticio por cliente (abono inicial, pago o cambio a «sin crédito», puntualidad, calificación), cuentas por pagar con prioridad y programación, cuatro cuentas de tesorería con barrido automático, activos fijos con depreciación, planilla, servicios, IGV y renta académicos, costo por lote y por viaje, kardex, 20 indicadores y proyección de caja a 7/30/90 días. Pruebas en `tests/sie_finanzas_completa.test.js` (43), `tests/sie_datos_diarios.test.js` (7) y `tests/ui/finanzas_completa_navegador.py` (26).
- Regla de crédito aplicada: si el pedido pasa la línea, el cliente debe hacer un abono inicial (o un anticipo, si no tiene deuda) igual a lo que se pasa, sin superar el valor del pedido; hasta que Finanzas lo confirma el pedido no avanza; si no paga, puede cambiar a pago sin crédito y pagar todo en la entrega; con crédito paga por abonos libres o el total antes del plazo; todo queda en su historial.
- Parámetros académicos (no son datos de Gloria): vida útil 10 años, valor residual 10 %, valor de compra = 85 % del costo de reposición, pago a cuenta de renta 1.5 %, planilla y servicios por centro, reserva mínima S/ 50 000.
- Se muestran como ND: VAN y TIR de reemplazo, proyección a 12 meses con menos de 90 días de historia, valor de vehículos, indicadores sin base de cálculo. Las «cuotas» son abonos libres dentro del plazo, no un cronograma fijo.
- Quedan fuera: costeo por OP al detalle de energía y mano de obra reales (se muestra a costo estándar con los materiales a escala), conciliación con un banco real, y facturación electrónica real.
- Corregido: la exigencia de abono/anticipo se multiplicaba entre pedidos del mismo cliente (anticipos de S/ 700 000 y facturas con saldo negativo); ahora nunca supera el valor del propio pedido.
- El asistente no usa DeepSeek: son consultas deterministas (decisión deliberada para no inventar cifras). La clave de DeepSeek vive solo en Vercel (`DEEPSEEK_API_KEY`) y la usa el chat comercial.
- Con muchas incidencias simultáneas, el replaneamiento (`balanceMateriales`/`capacidad`) es lento (varios segundos por avance de horas); el estado crece (la bitácora `eventos` no tiene tope; ≈5 MB tras 30 días simulados).
- La calibración de la demanda (5 solicitudes/día hábil, 80/15/5) es una referencia del curso, no un dato de Gloria.
- `tests/ui/wms_tms_navegador.py` y `tests/ui/proceso_wms_navegador.py` siguen desactualizados.

`tests/sie_escenario.test.js` cubre el escenario fijo: fotos vigentes para los 7 días, mismos datos con fechas corridas, nada se entrega hoy, almacenes a más de la mitad, los 5 camiones con viaje, ninguna tarea humana de los clientes automáticos y que adelantar el reloj no cambia el día real del escenario.
