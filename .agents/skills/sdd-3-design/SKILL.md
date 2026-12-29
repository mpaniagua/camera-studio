---
name: sdd-3-design
description: Ejecuta la Fase 3 de SDD produciendo specs/03-design.md (arquitectura hexagonal, contratos TypeScript congelados, esquema IndexedDB, jerarquía de errores) y specs/04-tasks.md (DAG de tareas atómicas TASK-XX). Usar con Gemini Neon (high/xhigh). No escribir código en src/.
---

# Protocolo SDD — Fase 3: Diseño Arquitectónico Congelado y DAG de Tareas

## Reglas Inviolables
1. **Fuente Única:** Lee `GEMINI.md` y `specs/02-requirements.md`. Si `specs/02-requirements.md` no existe o no está aprobado, detente y solicita completar primero la Fase 2 (`sdd-2-req`).
2. **Aislamiento de Capas:** `src/domain/` DEBE ser 100% TypeScript puro sin imports de React, DOM o `window`. `src/infrastructure/` encapsula IndexedDB y descargas de archivos. `src/application/` maneja estado reactivo y casos de uso. `src/ui/` solo renderiza y despacha acciones.
3. **Contratos Congelados:** En `specs/03-design.md` define explícitamente cada `interface`, `type`, firma de función exportada, clase de error y nombre de `objectStore` / índice en IndexedDB. No dejes tipos implícitos ni `any`.
4. **Descomposición Atómica (DAG) en `specs/04-tasks.md`:**
   - Orden estricto *bottom-up*: Tipos/Errores -> Utilidades Puras -> Dominio -> Infraestructura -> Store -> Vistas UI -> Integración App.
   - Cada `TASK-XX` toca **estrictamente 1 o 2 archivos**.
   - Declara explícitamente `Depende de: [TASK-YY]` y `Paralelizable con: [TASK-ZZ]` para habilitar ejecución concurrente con `/swarm`.
   - Declara los `REQ-XXX` y `AC-XXX.Y` cubiertos y un comando de verificación objetivo.
5. **Compuerta Humana:** Al finalizar, presenta un resumen del diseño (capas, contratos, `objectStores`) y del total de tareas en el DAG, y espera aprobación explícita antes de iniciar la implementación en `src/`.
