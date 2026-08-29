# Backlog de mejoras

Última actualización: 2026-08-29

Este archivo prioriza mejoras observadas en la variante Material. Los elementos completados conservan su fecha para mantener trazabilidad.

## Completado

- [x] **Separar el guardado del refresco de monitoreo** (2026-08-29). `PUT /sites` confirma cuando la configuración y el historial quedaron persistidos; la ronda DNS/HTTP continúa en segundo plano. El botón tiene timeout, vuelve a su estado normal al recibir respuesta y muestra una confirmación visible sin abandonar el registro.

## Prioridad alta

- [ ] Distinguir globalmente los estados **configuración guardada**, **monitoreo actualizándose** y **snapshot actualizado**, incluyendo una notificación persistente al navegar.
- [ ] Evitar resultados ambiguos cuando la persistencia tenga éxito pero falle una operación posterior; comunicar con precisión qué parte se completó.
- [ ] Validar en el formulario los campos obligatorios, URLs, IDs duplicados y combinaciones inválidas antes de enviar.
- [ ] Mostrar frescura operativa: última ronda exitosa, edad del snapshot, ronda en curso, duración y último error del monitor.
- [ ] Proteger el registro y los endpoints administrativos; definir autenticación y controles contra sondeos de destinos internos no autorizados.
- [ ] Agregar pruebas de petición pendiente, timeout, error de red, refresco fallido y guardado confirmado con monitoreo aún en curso.

## Prioridad media

- [ ] Detectar cambios pendientes, deshabilitar **Guardar** cuando no haya modificaciones y advertir al abandonar el tab.
- [ ] Cancelar o ignorar refrescos de frontend obsoletos cuando coincidan polling, actualización manual y navegación.
- [ ] Incorporar búsqueda, filtros, agrupación y filas compactas al registro para manejar listas grandes.
- [ ] Revisar las métricas: separar latencia de servicios alcanzables y timeouts, unificar etiquetas en español y mostrar tendencias.
- [ ] Implementar o retirar los controles decorativos sin acción, como notificaciones y avatar de usuario.

## Prioridad baja

- [ ] Reducir el bundle de banderas y cargar únicamente los recursos requeridos por los países visibles.
- [ ] Evaluar si `/status/stream` sigue aportando valor ahora que entrega un snapshot ya almacenado en memoria; simplificarlo si no se requiere transmisión progresiva.
