# Vigilant Adventure

Dashboard contenedorizado de observabilidad que comprueba endpoints, sigue su cadena DNS, identifica infraestructura cloud o nodos de data center y la representa como una topología interactiva.

## Iniciar con Docker

La imagen incluye inicialmente [`config/sites.json`](config/sites.json), con estos endpoints. Los destinos terminales descubiertos se conservan en `config/discovery-history.json`, que el servidor crea y actualiza automáticamente:

- `https://ba-alpha-api.bgx-digital.com`
- `https://autenticacionbg.bgx-digital.com`
- `https://ba-alpha-nlb.bgx-digital.com`
- `https://bel-stage-api.bgx-digital.com`

Construye e inicia el servidor:

```bash
docker build -t vigilant-adventure .
docker run --name vigilant-adventure --rm -p 18080:8080 vigilant-adventure
```

Abre `http://localhost:18080`. El estado también está disponible como JSON en `http://localhost:18080/status` y el health check en `http://localhost:18080/healthz`.

La variante Material se mantiene en la rama `feature/material-ui` y puede convivir con el dashboard principal en `18081` usando una copia aislada de la configuración y el historial:

```bash
docker run -d --name vigilant-adventure-material --restart unless-stopped \
  -p 18081:8080 \
  -v "$(pwd)/.vigilant-data-material:/app/config:rw" \
  vigilant-adventure:material-ui
```

El directorio separado evita que dos ciclos de monitoreo escriban simultáneamente el mismo historial. Las ediciones hechas desde una interfaz no se replican automáticamente en la otra.

El proceso servidor ejecuta una única ronda de monitoreo al iniciar y la repite periódicamente. `/status` y `/status/stream` sirven el último snapshot válido desde memoria, por lo que abrir varios dashboards no multiplica los sondeos DNS ni HTTP. Si una ronda se extiende más que el intervalo configurado, no se inicia otra en paralelo.

Para ejecutarlo en segundo plano, agrega `-d`:

```bash
docker run -d --name vigilant-adventure -p 18080:8080 vigilant-adventure
```

### Inyectar el JSON desde el host

La configuración puede editarse desde el tab **DNS registrados**. Para conservar esos cambios fuera del ciclo de vida del contenedor, monta el directorio del host en modo lectura/escritura:

```bash
docker run --name vigilant-adventure --rm -p 18080:8080 \
  -v "$(pwd)/config:/app/config:rw" \
  vigilant-adventure
```

El usuario del contenedor necesita permisos de escritura sobre el directorio `config` del host.

El JSON debe ser un array. `id`, `name` y `url` son obligatorios; si la URL no incluye esquema, se interpreta como HTTPS. `environment` y `monitorType` tienen valores predeterminados. Para un Alias cuyo target no sea visible en DNS público, `expectedDnsTarget` permite declarar y verificar indirectamente el destino esperado:

```json
[
  {
    "id": "my-api",
    "name": "My API",
    "url": "https://api.example.com/health",
    "expectedDnsTarget": "d-example.execute-api.us-east-2.amazonaws.com"
  }
]
```

El monitor sigue CNAME observables. Para un Alias, compara las IP resueltas del nombre público y del target esperado, y muestra `IP MATCH`, `MISMATCH` o `UNVERIFIED`. Un target `execute-api` también permite identificar AWS API Gateway, la región y su ubicación.

Los registros con `monitorType: "datacenter"` toman varias muestras HTTP y leen únicamente el segmento de enrutamiento de `JSESSIONID`. Identificadores como `BGDCBELAPP01` registran el data center y el nodo `01`; el historial conserva nodos anteriores como inactivos y deja activos solo los encontrados en la ronda actual. El valor de la cookie no se expone ni se guarda.

Variables opcionales del contenedor:

| Variable | Predeterminado | Uso |
|---|---:|---|
| `PORT` | `8080` | Puerto HTTP interno |
| `SITES_CONFIG_PATH` | `/app/config/sites.json` | Ruta del JSON |
| `REQUEST_TIMEOUT_MS` | `8000` | Timeout por endpoint |
| `DEGRADED_AFTER_MS` | `1000` | Umbral de latencia degradada |
| `DNS_RECHECK_ATTEMPTS` | `5` | Muestras DNS reforzadas y muestras HTTP para descubrir nodos de data center |
| `DNS_RECHECK_DELAY_MS` | `120` | Separación en milisegundos entre muestras |
| `MONITOR_INTERVAL_MS` | `30000` | Frecuencia del ciclo central de monitoreo; mínimo efectivo de 5000 ms |

## Iniciar sin Docker

Requiere Node.js 20 o superior:

```bash
npm install
npm run build
npm start
```

## Arquitectura

```mermaid
flowchart LR
  Browser[Browser :18080] --> Container[Node.js container :8080]
  Container --> UI[React dashboard]
  Container --> API[GET /status cached snapshot]
  Container --> Scheduler[Server monitoring cycle]
  Scheduler --> Cache[Latest valid snapshot]
  Cache --> API
  Scheduler --> JSON[config/sites.json]
  Scheduler --> History[config/discovery-history.json]
  Scheduler --> DNS[DNS and CNAME chain]
  Scheduler --> Sites[Monitored endpoints]
  Sites --> DataCenters[Physical data center nodes]
  DNS --> Cloud[Cloud provider, service and region]
```

El servidor y el frontend viven en la misma imagen. AWS sólo aparece cuando se detecta como destino de un record DNS; el repositorio no despliega ni administra recursos AWS.

## Ejecutar solo la interfaz en desarrollo

Requiere Node.js 20 o superior.

```bash
npm install
cp .env.example .env.local
npm run dev
```

Sin `VITE_API_URL`, el dashboard funciona con datos demo. Para apuntar el frontend de desarrollo al contenedor:

```dotenv
VITE_API_URL=http://localhost:18080
VITE_POLL_INTERVAL_MS=30000
```

`VITE_POLL_INTERVAL_MS` controla cada cuánto el navegador vuelve a leer el snapshot en caché; no controla ni dispara el sondeo de los destinos. El ciclo real pertenece al servidor y usa `MONITOR_INTERVAL_MS`.

## Comandos útiles

```bash
npm run build         # Type-check y build de producción del frontend
npm test              # Pruebas del dashboard
```

## Consideraciones para producción

- El monitor usa `GET`, porque algunos endpoints no admiten `HEAD`. Conviene apuntarlo a rutas de health livianas.
- Protege `/status` mediante un proxy o capa de autenticación si la topología o los nombres DNS son sensibles.
- No introduzcas secretos en `sites.json`.
- El último snapshot válido se conserva solo en memoria; después de reiniciar, la primera lectura espera que finalice la ronda inicial.
- Un `PUT /sites` persiste la configuración y solicita una ronda nueva al servidor antes de responder.
