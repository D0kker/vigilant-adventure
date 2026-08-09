# Contexto vivo del proyecto

Última actualización: 2026-08-09

## Propósito

Vigilant Adventure es un dashboard de observabilidad para consultar endpoints HTTP, resolver sus DNS y mostrar salud, latencia y topología. El objetivo inmediato es obtener una versión local y contenedorizada sencilla antes de evolucionar el despliegue.

## Estado actual

- Frontend React 19 + Vite + TypeScript y React Flow.
- Servidor Node.js sin dependencias externas en `server/server.mjs`.
- El mismo proceso sirve la UI, `GET /status` y `GET /healthz` en el puerto `8080`.
- Imagen multi-stage definida en `Dockerfile`, basada en Node.js 22 Alpine y ejecutada como usuario `node`.
- Los endpoints se cargan en cada consulta desde `config/sites.json`; el tab **DNS registrados** permite listarlos, agregarlos, editarlos y eliminarlos mediante `GET/PUT /sites`.
- El monitor sigue CNAME y admite `expectedDnsTarget` para verificar indirectamente Alias que el DNS público no expone.
- La UI usa un lenguaje visual Metro y separa los monitores en los ambientes **Pruebas** y **Producción**. Los hosts `bgx-digital.com` están en Pruebas; `bgeneral.cloud` y los monitores de data center están en Producción.
- Además del monitoreo DNS/cloud, se admite `monitorType: "datacenter"`. Zona Segura (`https://zonasegurac.bgeneral.com/`) identifica Clayton (`BGDC`) o Divisa (`BGCA`) y el nodo (por ejemplo, `BGDCBELAPP01`, nodo `01`) a partir del segmento de enrutamiento de `JSESSIONID`. Cada snapshot toma cinco muestras, persiste los nodos descubiertos y representa cada uno en su propio cuadro con el identificador completo en minúsculas; solo quedan activos los observados en esa ronda. El valor de la cookie nunca se devuelve al frontend ni se persiste.
- Cada snapshot conserva en `config/discovery-history.json` los destinos DNS terminales y nodos físicos observados, incluyendo destinos anteriores inactivos y su metadata. Los monitores de data center descartan del historial los CNAME heredados `tf*.bgeneral.com`, porque no representan nodos físicos. Una resolución puede mantener varios destinos activos; los fallos DNS transitorios no desactivan el último estado conocido.
- `ba-alpha-api.bgx-digital.com` tiene como target esperado `d-994eslc409.execute-api.us-east-2.amazonaws.com`, identificado como AWS API Gateway en `us-east-2` (Ohio, Estados Unidos).
- `bmcom-uat-api.bgx-digital.com` se detecta como AWS API Gateway en `ca-central-1` (Montreal, Canadá). La bandera se selecciona mediante el país detectado, no con un valor fijo en la UI.
- `apibgsa.bgeneral.cloud` se detecta como AWS API Gateway en `sa-east-1` (São Paulo, Brasil).
- `apiconnect-lb.bgeneral.cloud` se detecta como Elastic Load Balancing en `eu-central-1` (Frankfurt, Alemania).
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

Durante la validación del 2026-08-08 varios endpoints DNS resolvieron, pero la raíz HTTP respondió `403`; para monitores DNS/cloud ese código continúa siendo `down`. Únicamente los monitores `datacenter` consideran `401` y `403` como evidencia de que el servidor está alcanzable y calculan `healthy`/`degraded` según su latencia.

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
4. Después: definir frecuencia de comprobación, retención del historial y estrategia de despliegue del contenedor.

## Política de agentes

- Trabajo complejo: GPT-5.6 Sol con esfuerzo `high` como responsable principal.
- Investigación e implementación independientes: GPT-5.6 Terra.
- Comprobaciones mecánicas independientes: GPT-5.6 Luna.
- El agente principal revisa siempre la integración y ejecuta la validación final.

## Preguntas abiertas

- ¿Qué rutas HTTP de health deben consultarse en ambos servicios?
- ¿Un `401`/`403` debe significar servicio alcanzable o estado `down`?
- ¿El monitoreo debe ejecutarse bajo demanda, periódicamente y con caché, o ambos?
- ¿Dónde se desplegará el contenedor y qué observabilidad/historial necesitará?
