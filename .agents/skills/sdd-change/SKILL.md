---
name: sdd-change
description: Ejecuta el Delta Loop de SDD cuando cambian o se agregan requisitos en un proyecto existente. Calcula el Blast Radius sobre 02-requirements.md, 03-design.md y 04-tasks.md preservando IDs inmutables y tareas [x]. Usar con Gemini Neon (high/xhigh). No edita src/ hasta aprobación humana.
---

# Protocolo SDD — Delta Loop (`/sdd-change`)

## Reglas Inviolables
1. **Contexto Previo:** Antes de calcular el *Blast Radius*, lee `GEMINI.md`, `specs/02-requirements.md`, `specs/03-design.md` y `specs/04-tasks.md` (y `specs/05-verification.md` si existe).
2. **Prohibido tocar `src/` en el primer turno:** Un `/sdd-change` SIEMPRE comienza con un Informe de Análisis de Impacto (*Blast Radius*).
3. **Inmutabilidad de IDs:**
   - Jamás renumeres `REQ-XXX`, `AC-XXX.Y` ni `TASK-XX`.
   - Requisitos retirados se marcan `[DEPRECATED]`.
   - Requisitos nuevos continúan la secuencia correlativa libre (ej. `REQ-043`).
4. **Clasificación de Tareas en `specs/04-tasks.md`:**
   - `[x]` Intactas: No afectadas por el cambio (no se re-ejecutan).
   - `[~]` Modificadas (requieren re-ejecución): Tareas previamente completadas cuyo contrato o lógica cambió.
   - `[ ]` Nuevas: Tareas adicionales al final del correlativo (`TASK-22`, `TASK-23`, ...).
5. **Compuerta de Aprobación:** Presenta el *Blast Radius*, los diffs exactos propuestos para `02-requirements.md`, `03-design.md` y `04-tasks.md`, y la ruta ordenada de re-ejecución. Espera confirmación explícita del usuario antes de sobrescribir los specs, pasar a `/sdd-4-implement` y re-ejecutar `/sdd-5-verify` sobre los criterios afectados.
