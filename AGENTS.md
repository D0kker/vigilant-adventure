# Instrucciones persistentes del proyecto

## Al comenzar una sesión

- Lee `docs/PROJECT_CONTEXT.md` antes de proponer o realizar cambios.
- Lee `docs/DECISIONS.md` cuando la tarea afecte arquitectura, despliegue, configuración o monitoreo.
- Comprueba el estado real del repositorio; la documentación orienta, pero el código es la evidencia final.
- Responde en español salvo que el usuario solicite otro idioma.

## Forma de trabajo

- Para trabajo complejo, usa GPT-5.6 Sol con esfuerzo `high` como agente principal. Cuando haya subtareas realmente independientes y el usuario autorice delegación, usa agentes GPT-5.6 Terra para investigación e implementación y GPT-5.6 Luna para comprobaciones mecánicas. El agente principal siempre revisa la integración y ejecuta la validación final.
- Conserva los cambios existentes del usuario y evita operaciones destructivas sin autorización explícita.
- Para cambios funcionales, implementa y valida en proporción al riesgo.
- Antes de agregar dependencias de producción, explica brevemente la necesidad.
- No guardes credenciales, tokens ni secretos en el repositorio, logs, memoria o archivos JSON versionados.
- Solicita aprobación para acciones con efectos externos relevantes, escritura fuera del workspace o permisos amplios.

## Mantener la continuidad

- Si una tarea cambia el estado, los comandos, la arquitectura o el roadmap, actualiza `docs/PROJECT_CONTEXT.md` en el mismo cambio.
- Si se toma una decisión arquitectónica duradera o se reemplaza una anterior, regístrala en `docs/DECISIONS.md` con fecha, estado, razón y consecuencias.
- No conviertas ideas tentativas en decisiones aceptadas. Regístralas como preguntas abiertas.
- Mantén estos documentos concisos y elimina información que haya quedado obsoleta.

## Verificación actual

- Frontend o servidor: ejecuta `npm test` y `npm run build`.
- Contenedor: construye la imagen y comprueba `/healthz` y `/status` cuando Docker esté disponible.
- Documentación/configuración solamente: revisa enlaces, comandos y ejecuta `git diff --check`.
