# Registro de decisiones

Este archivo registra decisiones duraderas. Estados permitidos: `propuesta`, `aceptada`, `reemplazada` y `descartada`.

## D-001 — Primera fase ejecutable en un único contenedor

- Fecha: 2026-08-08
- Estado: aceptada
- Decisión: servir el dashboard y la API de monitoreo desde un único contenedor Node.js.
- Razón: reducir piezas operativas durante la primera fase y disponer de un artefacto portable.
- Consecuencias: UI y API comparten origen; el contenedor expone el puerto `8080`; se elimina la infraestructura AWS/CDK anterior.

## D-002 — Lista de endpoints en JSON

- Fecha: 2026-08-08
- Estado: aceptada
- Decisión: usar un array JSON con `url` obligatoria y `id`/`name` opcionales.
- Razón: permitir cambios declarativos sin modificar código.
- Consecuencias: inicialmente se copia `config/sites.json` en la imagen; para persistir ediciones hechas desde la UI se monta `config/` sobre `/app/config` como volumen de lectura/escritura.

## D-007 — Registro DNS editable desde el dashboard

- Fecha: 2026-08-08
- Estado: aceptada
- Decisión: exponer `GET/PUT /sites` y un tab de administración que reemplaza atómicamente el JSON validado.
- Razón: permitir operar el monitor sin editar archivos manualmente ni reconstruir la imagen.
- Consecuencias: el archivo incluido pertenece al usuario `node`; los volúmenes de configuración deben ser escribibles y cada guardado refresca el snapshot del dashboard.

## D-003 — HTTPS como esquema implícito

- Fecha: 2026-08-08
- Estado: aceptada
- Decisión: cuando una URL no incluya esquema, normalizarla a HTTPS.
- Razón: los valores iniciales fueron proporcionados como nombres DNS y el monitoreo debe usar transporte cifrado por defecto.

## D-004 — Sin dependencia de runtime para el servidor local

- Fecha: 2026-08-08
- Estado: aceptada
- Decisión: implementar el servidor con APIs estándar de Node.js 22.
- Razón: mantener pequeña la superficie de dependencias y la imagen de ejecución.

## D-005 — El contenedor es la arquitectura principal y única

- Fecha: 2026-08-08
- Estado: aceptada
- Decisión: retirar del repositorio el stack CDK, Lambdas, DynamoDB, EventBridge y HTTP API anteriores.
- Razón: concentrar el proyecto en un servicio portable y evitar mantener dos implementaciones divergentes.
- Consecuencias: cualquier referencia a AWS en el dashboard describe infraestructura descubierta mediante DNS; no representa recursos administrados por este repositorio.

## D-006 — Detectar infraestructura cloud desde el destino DNS

- Fecha: 2026-08-08
- Estado: aceptada
- Decisión: seguir CNAME observables e incluir `expectedDnsTarget` para Alias opacos; inferir proveedor, servicio, región y ubicación del hostname resultante.
- Razón: mostrar que un servicio enruta hacia AWS API Gateway en `us-east-2` (Ohio, Estados Unidos) sin volver a introducir dependencias de infraestructura AWS.
- Consecuencias: los Alias se verifican indirectamente comparando IPs y el dashboard indica si el target fue observado o configurado y si la comparación coincide.

## D-008 — Geografía cloud estructurada

- Fecha: 2026-08-08
- Estado: aceptada
- Decisión: la detección de región devuelve ubicación, código y nombre de país; el frontend selecciona una bandera SVG a partir del código.
- Razón: evitar banderas fijas o emojis dependientes del sistema y representar correctamente regiones como `ca-central-1`.
- Consecuencias: regiones conocidas muestran una bandera consistente en todas las vistas; regiones desconocidas usan un indicador neutral con su código.

## D-009 — Catálogo completo de regiones y banderas ISO locales

- Fecha: 2026-08-08
- Estado: aceptada
- Decisión: mantener la geografía AWS en `server/cloud-regions.mjs` y empaquetar `flag-icons` para representar países por código ISO.
- Razón: evitar agregar regiones y dibujar banderas manualmente con cada nuevo DNS.
- Consecuencias: las regiones AWS comerciales, China y GovCloud incluidas se resuelven sin red adicional; una región futura aún no catalogada se muestra como no determinada en vez de recibir un país incorrecto.

## D-010 — Historial local de destinos DNS

- Fecha: 2026-08-08
- Estado: aceptada
- Decisión: persistir atómicamente en `config/discovery-history.json` cada destino DNS terminal descubierto, con `firstSeen`, `lastSeen`, estado activo y snapshot de metadata cloud.
- Razón: representar rotaciones y múltiples destinos sin perder rutas observadas anteriormente.
- Consecuencias: el volumen `config/` conserva configuración e historial; los destinos ausentes tras una resolución válida pasan a inactivos, mientras que un fallo DNS transitorio mantiene el último estado conocido. Los IDs eliminados se podan y un ID reutilizado con otro hostname comienza un historial nuevo.

## D-011 — Ambientes y monitoreo de data centers por cookie

- Fecha: 2026-08-08
- Estado: aceptada
- Decisión: clasificar cada sitio con `environment` (`testing` o `production`) y `monitorType` (`dns` o `datacenter`); para data centers, inferir Clayton de `BGDC` y Divisa de `BGCA`, además del identificador y número de nodo (por ejemplo, `BGDCBELAPP01` y `01`) en los segmentos de `JSESSIONID`. Reutilizar la cantidad y pausa de reintentos DNS para muestrear el balanceador HTTP y el historial atómico para conservar los nodos.
- Razón: separar visualmente DNS de pruebas y producción e incorporar infraestructura física que no expone metadata cloud.
- Consecuencias: la cookie se inspecciona solo en memoria, nunca se expone ni persiste; los redirects fuera del origen monitoreado se rechazan; un prefijo desconocido se muestra como **No identificado**. En cada ronda completa, solo quedan activos los nodos detectados; los anteriores permanecen visibles como históricos inactivos. La clasificación general de respuestas HTTP se define en D-013.

## D-012 — Ciclo de monitoreo centralizado en el servidor

- Fecha: 2026-08-29
- Estado: aceptada
- Decisión: ejecutar una ronda al iniciar el servidor y repetirla según `MONITOR_INTERVAL_MS`, conservando en memoria el último snapshot válido. `GET /status` y `GET /status/stream` sirven ese snapshot sin iniciar sondeos; `PUT /sites` solicita una ronda nueva después de guardar la configuración.
- Razón: evitar que cada navegador y cada refresco multipliquen las consultas DNS y HTTP, y establecer un único ritmo operativo para el monitor.
- Consecuencias: las rondas no se superponen; un fallo conserva el último snapshot válido; el frontend puede seguir leyendo periódicamente sin generar tráfico hacia los destinos. Tras un reinicio, la primera lectura espera la ronda inicial y, si todavía no existe un snapshot válido, la API responde `503` con `Retry-After`.

## D-013 — Autenticación o autorización requerida significa servicio alcanzable

- Fecha: 2026-08-29
- Estado: aceptada
- Decisión: considerar `401 Unauthorized` y `403 Forbidden` como evidencia de alcance HTTP para monitores DNS y de data center; su estado será `healthy` o `degraded` según la latencia.
- Razón: varios API Gateway y aplicaciones protegidas rechazan correctamente la URL raíz o una solicitud sin credenciales, lo cual no equivale a una caída de red o del servidor.
- Consecuencias: el dashboard deja de mostrar falsos `down` por autenticación o autorización. Esta señal solo confirma alcance HTTP; timeouts, fallos de conexión, `404` y `5xx` continúan como `down`, y verificar funcionalidad de negocio requiere una ruta de health explícita.

## D-014 — Variante Material aislada para evaluar la nueva interfaz

- Fecha: 2026-08-29
- Estado: reemplazada por D-016
- Decisión: mantener la migración completa a Material UI en `feature/material-ui` y desplegarla en `18081`, paralela al dashboard vigente de `18080`.
- Razón: evaluar navegación, tarjetas, formularios, tabla y topología con Material Design sin reemplazar inmediatamente la interfaz promovida en `master`.
- Consecuencias: la variante agrega `@mui/material`, `@mui/icons-material` y Emotion como dependencias de producción; conserva React Flow y la misma API. El contenedor de `18081` usa `.vigilant-data-material` para evitar escrituras concurrentes sobre el historial de `18080`; ambos registros evolucionan de forma independiente mientras dure la evaluación.

## D-015 — Guardado desacoplado del ciclo de monitoreo

- Fecha: 2026-08-29
- Estado: aceptada
- Decisión: `PUT /sites` responde después de persistir atómicamente la configuración y reconciliar el historial; la ronda solicitada se ejecuta en segundo plano sin mantener abierta la operación de guardado.
- Razón: una ronda puede esperar timeouts de red o una ronda anterior, lo cual hacía que el botón pareciera guardar indefinidamente aunque el JSON ya estuviera escrito.
- Consecuencias: el frontend confirma el guardado de inmediato y distingue que el monitoreo continúa actualizándose. El polling normal publicará el nuevo snapshot cuando la ronda termine; un fallo de esa ronda no convierte un guardado ya confirmado en un error de persistencia.

## D-016 — Material UI como interfaz oficial

- Fecha: 2026-08-29
- Estado: aceptada
- Decisión: promover la variante Material a `master` y al servicio oficial en `18080`, reemplazando la interfaz Metro desplegada.
- Razón: la evaluación paralela cubrió la navegación, métricas, formularios, tabla y topología, y la nueva interfaz fue aceptada para uso principal.
- Consecuencias: `master` contiene Material UI y el contenedor oficial usa `.vigilant-data`. La instancia de evaluación en `18081` queda detenida y aislada; el contenedor Metro anterior y una copia previa de los datos se conservan para rollback.
