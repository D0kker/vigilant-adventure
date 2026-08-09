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

El JSON debe ser un array. `id` y `name` son opcionales; `url` es obligatorio y, si no incluye esquema, se interpreta como HTTPS. Para un Alias cuyo target no sea visible en DNS público, `expectedDnsTarget` permite declarar y verificar indirectamente el destino esperado:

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
  Container --> API[GET /status]
  API --> JSON[config/sites.json]
  API --> History[config/discovery-history.json]
  API --> DNS[DNS and CNAME chain]
  API --> Sites[Monitored endpoints]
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

## Comandos útiles

```bash
npm run build         # Type-check y build de producción del frontend
npm test              # Pruebas del dashboard
```

## Consideraciones para producción

- El monitor usa `GET`, porque algunos endpoints no admiten `HEAD`. Conviene apuntarlo a rutas de health livianas.
- Protege `/status` mediante un proxy o capa de autenticación si la topología o los nombres DNS son sensibles.
- No introduzcas secretos en `sites.json`.
- Añade caché o un ciclo central de monitoreo antes de exponer el dashboard a muchos usuarios; actualmente cada consulta a `/status` comprueba los destinos.
