# Contexto vivo del proyecto

Última actualización: 2026-08-29

## Propósito

Vigilant Adventure es un dashboard de observabilidad para consultar endpoints HTTP, resolver sus DNS y mostrar salud, latencia y topología. El objetivo inmediato es obtener una versión local y contenedorizada sencilla antes de evolucionar el despliegue.

## Estado actual

- Frontend React 19 + Vite + TypeScript y React Flow.
- Servidor Node.js sin dependencias externas en `server/server.mjs`.
- El mismo proceso sirve la UI, `GET /status` y `GET /healthz` en el puerto `8080`.
- El servidor es dueño del ciclo de monitoreo: ejecuta una ronda al iniciar y luego cada `MONITOR_INTERVAL_MS` (30 segundos por defecto, mínimo 5 segundos), sin superponer rondas. Conserva el último snapshot válido en memoria; `GET /status` y `GET /status/stream` solo leen esa caché y no vuelven a sondear por navegador.
- Un cambio mediante `PUT /sites` persiste primero la configuración y responde sin esperar sondeos de red; después solicita una ronda nueva en segundo plano. Si una ronda periódica falla, se conserva el último snapshot válido y el siguiente intervalo vuelve a intentarlo.
- La imagen Material vigente fue promovida localmente el 2026-08-29 como `vigilant-adventure:20260829-material-savefix` y `vigilant-adventure:latest`: corre saludable en `18080`, usa `restart: unless-stopped` y monta `.vigilant-data` sobre `/app/config`. Conserva 11 sitios; un guardado idéntico respondió `200` en 21 ms y `checkedAt` avanzó después, validando el refresco asíncrono. El contenedor Metro anterior permanece detenido como `vigilant-adventure-rollback-pre-material-20260829` con la imagen `vigilant-adventure:20260829-compact-topology`. Antes de promover se respaldaron `sites.json` y `discovery-history.json` en `.vigilant-data/backups/20260829-pre-material-promotion/`.
- Imagen multi-stage definida en `Dockerfile`, basada en Node.js 22 Alpine y ejecutada como usuario `node`.
- Los endpoints se cargan en cada ronda desde `config/sites.json`; el tab **DNS registrados** permite listarlos, agregarlos, editarlos y eliminarlos mediante `GET/PUT /sites`.
- El monitor sigue CNAME y admite `expectedDnsTarget` para verificar indirectamente Alias que el DNS público no expone.
- La UI oficial usa Material UI con tema oscuro, app bar, navegación, métricas, tabs, tabla, registro DNS, diálogos y nodos de topología. Separa los monitores en los ambientes **Pruebas** y **Producción**: los hosts `bgx-digital.com` están en Pruebas; `bgeneral.cloud` y los monitores de data center están en Producción.
- **Live topology** usa un viewport compacto de 520 px en escritorio y 440 px en pantallas pequeñas; React Flow ajusta dentro de ese espacio todos los destinos activos e históricos y vuelve a encajarlos al cambiar el ambiente o el tamaño disponible.
- La evaluación paralela en `18081` terminó al promover Material a `master`. Su contenedor permanece detenido como `vigilant-adventure-material-evaluation-20260829` y conserva `.vigilant-data-material`; no comparte escrituras con el volumen oficial.
- Además del monitoreo DNS/cloud, se admite `monitorType: "datacenter"`. Zona Segura (`https://zonasegurac.bgeneral.com/`) identifica Clayton (`BGDC`) o Divisa (`BGCA`) y el nodo (por ejemplo, `BGDCBELAPP01`, nodo `01`) a partir del segmento de enrutamiento de `JSESSIONID`. Cada snapshot toma cinco muestras, persiste los nodos descubiertos y representa cada uno en su propio cuadro con el identificador completo en minúsculas; solo quedan activos los observados en esa ronda. El valor de la cookie nunca se devuelve al frontend ni se persiste.
- Cada snapshot conserva en `config/discovery-history.json` los destinos DNS terminales y nodos físicos observados, incluyendo destinos anteriores inactivos y su metadata. Los monitores de data center descartan del historial los CNAME heredados `tf*.bgeneral.com`, porque no representan nodos físicos. Una resolución puede mantener varios destinos activos; los fallos DNS transitorios no desactivan el último estado conocido.
- `ba-alpha-api.bgx-digital.com` tiene como target esperado `d-994eslc409.execute-api.us-east-2.amazonaws.com`, identificado como AWS API Gateway en `us-east-2` (Ohio, Estados Unidos).
- `bmcom-uat-api.bgx-digital.com` se detecta como AWS API Gateway en `ca-central-1` (Montreal, Canadá). La bandera se selecciona mediante el país detectado, no con un valor fijo en la UI.
- `apibgsa.bgeneral.cloud` se detecta como AWS API Gateway en `sa-east-1` (São Paulo, Brasil).
- `apiconnect-lb.bgeneral.cloud` se detecta como Elastic Load Balancing en `eu-central-1` (Frankfurt, Alemania).
- Las respuestas HTTP `401` y `403` demuestran que el endpoint es alcanzable y se clasifican como `healthy` o `degraded` según la latencia. Los timeouts, errores de conexión, `404` y `5xx` continúan como `down`.
- La arquitectura contenedorizada es la única arquitectura del proyecto. AWS puede aparecer como proveedor detectado a partir de un destino DNS, pero este repositorio no despliega recursos AWS.

## Endpoints monitoreados inicialmente

- `https://ba-alpha-api.bgx-digital.com`
- `https://autenticacionbg.bgx-digital.com`
- `https://ba-alpha-nlb.bgx-digital.com`
- `https://bel-stage-api.bgx-digital.com`
- `https://bmcom-uat-api.bgx-digital.com`
- `https://apibgsa.bgeneral.cloud`
- `https://apiconnect-lb.bgeneral.cloud`
- `https://zonasegurac.bgeneral.com/` (infraestructura física por cookie)

Durante la validación del 2026-08-29 varios endpoints DNS resolvieron y la raíz HTTP respondió `403`. Ese código se considera evidencia de que el servidor está alcanzable; no demuestra que una operación de negocio o una ruta autenticada esté funcionando.

## Comandos principales

```bash
npm test
npm run build
docker build -t vigilant-adventure .
docker run --name vigilant-adventure --rm -p 18080:8080 vigilant-adventure
```

Para montar la configuración desde el host:

```bash
docker run --name vigilant-adventure --rm -p 18080:8080 \
  -v "$(pwd)/config:/app/config:rw" \
  vigilant-adventure
```

## Camino acordado

1. Fase actual: JSON incluido dentro de la imagen.
2. JSON editable desde la UI y persistible en el host mediante un volumen de lectura/escritura.
3. Detectar el proveedor, servicio, región y ubicación a partir de la cadena DNS.
4. Ciclo central de monitoreo en el servidor y snapshot compartido entre todos los dashboards.
5. Después: definir retención del historial y estrategia de despliegue del contenedor.

## Política de agentes

- Trabajo complejo: GPT-5.6 Sol con esfuerzo `high` como responsable principal.
- Investigación e implementación independientes: GPT-5.6 Terra.
- Comprobaciones mecánicas independientes: GPT-5.6 Luna.
- El agente principal revisa siempre la integración y ejecuta la validación final.

## Preguntas abiertas

- ¿Qué rutas HTTP de health deben consultarse en ambos servicios?
- ¿Dónde se desplegará el contenedor y qué observabilidad/historial necesitará?
