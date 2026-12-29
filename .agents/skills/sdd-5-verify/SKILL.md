---
name: sdd-5-verify
description: Ejecuta la Fase 5 de SDD auditando el código implementado contra cada criterio AC-XXX.Y y NFR-XXX de specs/02-requirements.md. Genera pruebas 1:1 en Vitest, valida flujos críticos con /browser y redacta specs/05-verification.md. Usar con Gemini Neon (high/xhigh).
---

# Protocolo SDD — Fase 5: Verificación 1:1 y Auditoría QA

## Principio Rector
Actúa con mentalidad escéptica de Ingeniero QA Senior. Asume que el código tiene fallos ocultos en casos borde hasta demostrar lo contrario con pruebas ejecutables reales.

## Procedimiento Obligatorio
1. **Auditoría Estática de Contratos y Estado:**
   - Verifica en `specs/04-tasks.md` que todas las tareas `TASK-XX` estén marcadas `[x]`.
   - Ejecuta `npx tsc --noEmit` y verifica que `src/domain/` no contenga imports de `react`, `react-dom`, ni referencias a APIs del navegador (`window`, `document`, `indexedDB`, `localStorage`, `navigator`, `fetch`).
2. **Mapeo 1:1 de Criterios (`AC-XXX.Y`):**
   - Inspecciona todos los criterios de `specs/02-requirements.md`.
   - En `tests/sdd_5_verify.test.ts`, cada bloque `it(...)` DEBE iniciar con el identificador exacto del criterio: `it('AC-041.1: rechaza programar ACEITADO en flauta SINTETICO', ...)`.
   - Incluye pruebas de estrés de rendimiento usando los umbrales exactos definidos en `NFR-001` de `specs/02-requirements.md` (por ejemplo: 200 fabricantes, 100 materiales, 500 flautas, 50,000 sesiones y 5,000 citas en < 150 ms).
3. **Bucle Acotado de Reparación (Máx. 3 intentos):**
   - Ejecuta `npx vitest run`.
   - Si falla una prueba, diagnostica si el defecto está en el código (`src/`) o en la prueba (`tests/`). Nunca alteres una aserción para "hacer pasar" un bug que viola un `AC-XXX.Y`.
   - Si tras 3 ciclos persiste el fallo, detente y escala al humano con un informe de causa raíz.
4. **Verificación E2E Visual (`/browser`):** Levanta `npm run dev` y valida los flujos críticos de interfaz en escritorio (≥ 1024px) y móvil (≥ 360px).
5. **Reporte Congelado:** Genera `specs/05-verification.md` con tabla de trazabilidad completa, métricas de ejecución, evidencia de `/browser` y veredicto final (`APROBADO` o `RECHAZADO`).
