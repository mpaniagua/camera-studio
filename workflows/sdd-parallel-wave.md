# Workflow SDD: Ejecución Paralela con Auditoría y Fan-In Seguro

## Parámetros de Entrada
- `wave_name`: Nombre de la oleada (ej. `wave-1-domain`, `wave-3-ui-batch1`)
- `tasks`: Lista de tareas disjuntas de `specs/04-tasks.md` (ej. `TASK-06,TASK-07,TASK-08,TASK-10`)

## Etapa 1: Pre-vuelo y Partición de Contratos (Secuencial — Gemini Neon `high`)
- Leer `GEMINI.md`, `specs/03-design.md` y `specs/04-tasks.md`.
- Validar rama limpia y dependencias en `[x]`.
- Emitir el Manifiesto de Propiedad Disjunta `W(TASK-XX)` y pausar para aprobación humana.

## Etapa 2: Implementación Concurrente en Worktrees (Paralelo `/swarm` — Gemini Helium `medium`)
- Desplegar 1 *Git Worktree* por cada `TASK-XX` en `tasks`.
- Cada worker implementa únicamente `W(TASK-XX)` con `@see REQ-XXX` y prueba unitaria.
- Prohibido editar `specs/04-tasks.md` o contratos congelados.
- Salida verde obligatoria: `npx tsc --noEmit && npx vitest run <test_file>`.

## Etapa 3: Compuerta de Colisiones y Fusión (Determinista)
- Ejecutar `./scripts/verify-disjoint-ownership.sh HEAD <ramas_workers...>`. Si falla o hay colisiones, detener la oleada y reportar los archivos en conflicto.
- Crear `feat/${wave_name}` desde `HEAD` (si aún no existe) y fusionar las ramas verificadas hacia ella.

## Etapa 4: Persistent Reviewer + Parallel Fixers (Gemini Neon `high` + Workers Helium `medium`)
- Revisor Persistente (Gemini Neon): auditar el *diff* integrado contra `GEMINI.md` y `specs/02-requirements.md`, corriendo `npm run verify`.
- Si hay hallazgos: despachar lotes disjuntos a reparadores Helium y re-validar (máx. 2 rondas). Si persisten hallazgos tras la ronda 2, escalar al usuario sin marcar `[x]`.
- Con `0` hallazgos: marcar `[x]` las tareas en `specs/04-tasks.md` y esperar confirmación para `git commit`.
