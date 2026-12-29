---
name: sdd-swarm-dispatch
description: Planifica y coordina una oleada paralela SDD usando /swarm en Google Antigravity. Verifica independencia en el DAG de specs/04-tasks.md, valida Disjoint Write Ownership, asigna workers Gemini Helium en worktrees aislados y consolida el Fan-In con Gemini Neon.
---

# Protocolo SDD — Despacho Multiagente en Paralelo (`/sdd-swarm-dispatch`)

## Etapa 1: Pre-vuelo Obligatorio (Solo Lectura — Gemini Neon `high`)
1. Lee `GEMINI.md`, `specs/03-design.md` y `specs/04-tasks.md`.
2. Confirma que `git status --porcelain` esté vacío y que todas las dependencias previas estén en `[x]`.
3. Emite la **Tabla de Propiedad Disjunta** `W(TASK-XX)` comprobando que no exista ningún archivo repetido entre workers y que se cumpla la convención PEP 420 (sin `__init__.py` en subpaquetes fuera de `src/camera_studio/__init__.py`).
4. Espera aprobación explícita humana antes de lanzar `/swarm`.

## Etapa 2: Contrato Inyectado a Cada Worker (Gemini Helium `medium`)
- Aislamiento en worktree (`workspace: "share"` o `"branch"` al lanzar cada worker en `/swarm`).
- Lista blanca estricta `W(TASK-XX)` (1–2 archivos en `src/camera_studio/` y `tests/`).
- **Prohibición absoluta de editar `specs/04-tasks.md`**, `src/camera_studio/domain/types.py`, `src/camera_studio/domain/errors.py` o `src/camera_studio/main.py` (salvo que una tarea del DAG esté explícitamente asignada a uno de estos tres últimos archivos) y prohibición de crear `__init__.py` en subpaquetes PEP 420.
- Criterios `AC-XXX.Y` / `NFR-XXX` exactos y anotaciones de trazabilidad `See: REQ-XXX (AC-XXX.Y)` en *docstrings* de cada clase y función pública.
- Salida obligatoria en verde en su worktree según el comando de verificación de la tarea: `uv run mypy <archivos> && uv run ruff check <archivos> && uv run pytest <test_file>`.

## Etapa 3: Fan-In y Cierre (Coordinador — Gemini Neon `high`)
1. Ejecuta `./scripts/verify-disjoint-ownership.sh HEAD <ramas_workers...>`. Si falla o hay colisión de archivos, detén la oleada y reporta los archivos en conflicto antes de fusionar.
2. Fusiona ramas verdes en la rama de la oleada.
3. Corre `uv run mypy src tests && uv run ruff check src tests && uv run pytest`.
4. Solo tras `0` errores, marca `[x]` las tareas en `specs/04-tasks.md` y reporta el resultado al usuario.
