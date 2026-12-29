---
name: sdd-2-req
description: Ejecuta la Fase 2 de SDD transformando specs/01-discovery.md en specs/02-requirements.md con Glosario, requisitos EARS (REQ-XXX), criterios Given-When-Then (AC-XXX.Y), NFR-XXX y Matriz de Exclusiones. Usar con Gemini Neon (high/xhigh). No escribir código en src/.
---

# Protocolo SDD — Fase 2: Especificación Formal de Requisitos (EARS)

## Reglas Estrictas
1. **Fuente Única:** Lee `GEMINI.md` y `specs/01-discovery.md`. Si `specs/01-discovery.md` no existe o no está aprobado, detente y solicita completar primero la Fase 1 (`sdd-1-elicit`). No inventes funcionalidades listadas en la Matriz de Exclusiones.
2. **Prohibición de Detalles de Implementación:** En `02-requirements.md` describe el comportamiento observable del sistema, NO nombres de librerías UI ni algoritmos internos de React.
3. **Estructura Obligatoria de `specs/02-requirements.md`:**
   - **Sección 1: Glosario de Dominio** (definición unívoca de cada entidad, enumeración y regla de cálculo).
   - **Sección 2: Requisitos Funcionales en EARS** agrupados por módulos (`REQ-001` en adelante), etiquetando explícitamente el patrón: `(Ubicuo)`, `(Evento)`, `(Estado)`, `(Opcional)` o `(Excepción)`.
   - **Sección 3: Criterios de Aceptación (`AC-XXX.Y`)** en formato `Given / When / Then`. Cada requisito crítico debe tener al menos un *Happy Path* y un *Caso Límite* o *Caso Error*.
   - **Sección 4: Requisitos No Funcionales (`NFR-XXX`)** con métricas numéricas verificables (latencia en ms, rangos, privacidad, compatibilidad).
   - **Sección 5: Matriz de Exclusiones MVP**.
4. **Compuerta Humana:** Al finalizar, presenta un resumen de conteos (`REQ`, `AC`, `NFR`) y espera aprobación explícita antes de continuar a la Fase 3.
