---
---
name: sdd-1-elicit
description: Ejecuta la Fase 1 de Spec-Driven Development (Discovery y Elicitación Socrática) para producir specs/01-discovery.md. Úsalo al iniciar un proyecto nuevo o un módulo mayor antes de escribir requisitos formales o código. No lo uses para escribir código en src/.
---

# Protocolo SDD — Fase 1: Discovery y Elicitación Socrática

## Reglas de Ejecución
1. **Contexto previo:** Antes de preguntar, lee `GEMINI.md` y cualquier documento existente en `specs/` para no re-preguntar invariantes o decisiones ya fijadas.
2. **Prohibición de código y EARS:** En esta fase NO redactes código fuente, esquemas TypeScript ni requisitos EARS formales.
3. **Entrevista Socrática Acotada:** Formula entre 4 y 6 preguntas concretas y numeradas por turno. Si el usuario duda en una decisión técnica o de dominio, ofrece exactamente 2 opciones con sus pros y contras.
4. **Dimensiones Obligatorias a Descubrir:**
   - Propósito central, perfil de usuario y modo de uso (individual/multiusuario, online/offline).
   - Entidades del dominio y taxonomías clave (catálogos maestros, atributos críticos y relaciones).
   - Flujos operativos principales (creación, uso diario, mantenimiento y reportes).
   - Reglas de negocio duras, cálculos deterministas y casos borde (fechas, límites, borrados).
   - Matriz explícita de exclusiones para la versión 1.0 (MVP).
5. **Criterio de Cierre:** Cuando todas las dimensiones estén despejadas o el usuario indique "generar discovery", redacta `specs/01-discovery.md` con estructura ejecutiva (Propósito y Actores, Taxonomía del Dominio, Flujos Principales, Reglas e Invariantes, y Matriz de Exclusiones MVP) y solicita aprobación explícita antes de dar la fase por congelada.
