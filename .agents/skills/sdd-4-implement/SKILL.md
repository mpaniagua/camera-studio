---
name: sdd-4-implement
description: Ejecuta la Fase 4 de SDD implementando una tarea atómica específica (TASK-XX) de specs/04-tasks.md respetando estrictamente los contratos congelados de specs/03-design.md. Ideal para Gemini Helium (medium) o Orchestrator. No modifica specs/02-requirements.md ni specs/03-design.md.
---

# Protocolo SDD — Fase 4: Implementación Atómica (`TASK-XX`)

## Entradas Obligatorias
Antes de editar ningún archivo, lee en este orden:
1. `GEMINI.md` (constitución e invariantes de dominio).
2. La entrada exacta de `TASK-XX` en `specs/04-tasks.md`, verifica que sus tareas predecesoras estén marcadas `[x]` y actualiza `TASK-XX` a `[~]` (en progreso) antes de comenzar.
3. Las interfaces, errores y firmas aplicables en `specs/03-design.md`.
4. Los criterios `AC-XXX.Y` referenciados en `specs/02-requirements.md`.

## Reglas Inviolables de Implementación
1. **Alcance Estricto (Zero Gold-Plating):** Modifica o crea EXCLUSIVAMENTE los archivos declarados en `TASK-XX`. Si detectas una deficiencia en otro archivo fuera de alcance, repórtala en una nota al final sin tocar ese archivo.
2. **Fidelidad de Contrato 100 %:** No renombres interfaces, propiedades, tipos de error ni rutas definidas en `specs/03-design.md`.
3. **Anotaciones de Trazabilidad:** Incluye etiquetas JSDoc `@see REQ-XXX (AC-XXX.Y)` en cada función o clase pública implementada.
4. **Cero Supuestos Silenciosos:** Si falta una firma o existe una contradicción real entre `02-requirements.md` y `03-design.md`, DETÉN la implementación y solicita un `/sdd-change`.
5. **Verificación Local Obligatoria:** Al terminar la edición, ejecuta en terminal:
   - `npx tsc --noEmit`
   - La suite unitaria de la tarea (`npx vitest run <archivo_test>`), o bien el comando de verificación declarado en `TASK-XX` / `npx vitest run` si la tarea no tiene test propio.
6. **Cierre de Tarea:** Solo si compilación y pruebas terminan con código de salida `0`, actualiza la casilla de `TASK-XX` a `[x]` en `specs/04-tasks.md` y sugiere la siguiente tarea desbloqueada del DAG.
