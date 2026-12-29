# GEMINI.md — Constitución del Proyecto: Camera Studio

> **Documento rector (Fuente de Verdad de Alto Nivel).** Todo agente o flujo SDD debe leer este archivo antes de diseñar, especificar, implementar o verificar cambios en el repositorio.

---

## 1. Identidad y Propósito del Proyecto

- **Nombre:** Camera Studio
- **Versión objetivo:** v1.0 (MVP)
- **Propósito:** Aplicación personal **100 % offline-first** (escritorio y móvil responsive / PWA) para gestionar el inventario de una colección fotográfica propia (cuerpos/cámaras, lentes, accesorios y película), organizar combinaciones reutilizables de equipo (**Kits**), llevar la bitácora operativa de **Sesiones Fotográficas** (analógicas y digitales, exposición por exposición) y conducir y registrar procesos de **Revelado Casero** mediante un temporizador interactivo o registro manual.
- **Prioridad operativa:** La vista principal de entrada son las **Sesiones**; el inventario de equipo, películas, fórmulas y catálogos actúan como soporte maestro.
- **Actor único en v1.0:** Fotógrafo / coleccionista individual. Sin cuentas, autenticación, roles multiusuario ni telemetría (`NFR-006`).
- **Persistencia y portabilidad:** 100 % local en el dispositivo (IndexedDB), sin backend ni sincronización en la nube, con exportación e importación manual atómica de respaldos completos en **JSON**.

---

## 2. Arquitectura, Stack Tecnológico e Infraestructura

### 2.1 Stack Tecnológico Congelado
- **Lenguaje:** TypeScript `5.7+` en modo estricto (`strict: true`, `noUncheckedIndexedAccess: true`; prohibido `any` y tipos implícitos).
- **UI y Build:** React `19` + Vite `6` (`@vitejs/plugin-react`).
- **Estilos y Ergonomía:** Tailwind CSS `4` (`@tailwindcss/vite`) + `lucide-react`. Diseño responsive sin desbordamiento horizontal desde `360 px` (móvil) hasta `1920 px+` (escritorio `>= 1024 px`), áreas táctiles `>= 44 × 44 px` (`NFR-004`) y contraste WCAG 2.1 nivel AA (`>= 4.5:1` texto normal, `>= 3:1` texto grande/temporizador, `NFR-008`).
- **PWA / Offline:** `vite-plugin-pwa` (Workbox `generateSW`, `registerType: 'autoUpdate'`) precacheando el `100 %` del App Shell (`0` llamadas de red en operación offline, `NFR-001`).
- **Persistencia Local:** **IndexedDB nativo** (`camera-studio-db`, versión `2`, `18` objectStores: `appMeta` + `17` colecciones de dominio) encapsulado en `IndexedDbRepository` sin dependencias runtime (prohibido `localStorage` para datos de dominio y abstracciones externas innecesarias).
- **Estado Reactivo:** `Zustand` `5` con selectores puros e índices derivados en memoria.
- **Alertas de Cuarto Oscuro (Browser APIs encapsuladas):** **Web Audio API** (`OscillatorNode`, tonos sintetizados `100 %` offline sin archivos MP3), `navigator.vibrate` y **Screen Wake Lock API** (con degradación elegante si no existe soporte).
- **Pruebas y Verificación:** `Vitest` + `fake-indexeddb` + `@testing-library/react` + `@testing-library/user-event` + `jsdom` (`npx tsc --noEmit`, `npx vitest run` y `npm run verify`).

### 2.2 Infraestructura de Despliegue, Seguridad y Rendimiento (Zero-Backend Static PWA)
- **Modelo de despliegue:** Artefactos estáticos (`npm run build` → `dist/`) servidos exclusivamente sobre **HTTPS** (requisito obligatorio para Service Worker e instalación PWA en escritorio y móvil), sin servidor backend ni funciones serverless (`EXC-001`).
  - **Opción recomendada:** **Cloudflare Pages (Static Assets)** con despliegue desde Git y archivo `_headers`.
  - **Alternativas equivalentes:** GitHub Pages, Vercel (Static Export) o autoalojamiento LAN con Caddy/Nginx + HTTPS local.
- **Cabeceras de seguridad (`NFR-006`, reforzando `EXC-004` y `EXC-006`):**
  - `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; worker-src 'self'; manifest-src 'self';`
  - `X-Content-Type-Options: nosniff` y `Referrer-Policy: no-referrer`
  - `Permissions-Policy: geolocation=(), camera=(), microphone=()`
- **Estrategia de datos y rendimiento (`NFR-002`, `NFR-005`, `NFR-007`, `NFR-009`):**
  - **Write-Through Hidratado:** Carga inicial en una única transacción `readonly` multi-store; consultas y filtros en memoria (`p95 <= 150 ms` sobre `1,000` sesiones, `20,000` exposiciones, `500` rollos/placas y `200` artículos de equipo).
  - **Atomic-Write-First:** Toda mutación valida primero con funciones puras de `src/domain/`, ejecuta la transacción `readwrite` multi-store atómica en IndexedDB (todas las escrituras en el mismo turno del bucle de eventos) y actualiza el store solo tras `tx.oncomplete`.
  - **Portabilidad temporal:** Todas las fechas/horas persistidas y exportadas usan **ISO 8601 UTC**. Exportación/importación JSON `<= 3,000 ms` en escritorio y `<= 5,000 ms` en móvil moderno.

### 2.3 Arquitectura Hexagonal (Aislamiento Estricto de Capas)
| Capa | Ruta | Regla de Dependencia |
| :--- | :--- | :--- |
| **Dominio** | `src/domain/` | **100 % TypeScript puro.** Prohibido importar `react`, `react-dom`, `zustand`, capas superiores o usar APIs del navegador (`window`, `document`, `indexedDB`, `localStorage`, `navigator`, `fetch`) o invocar `Date.now()` / `crypto.randomUUID()` directamente (tiempo e IDs siempre inyectados como parámetros puros). |
| **Infraestructura** | `src/infrastructure/` | Define puertos hexagonales (`ports.ts`: `StorageRepositoryPort`, `ClockPort`, `IdGeneratorPort`, `AudioAlertPort`, `FileTransferPort`, `WakeLockPort`) e implementa adaptadores (`db/schema.ts`, `db/indexedDbRepository.ts`, `browser/browserAdapters.ts`). Solo importa desde `src/domain/`. |
| **Aplicación** | `src/application/` | Contenedor DI (`appServices.ts`), casos de uso modulares, selectores derivados (`selectors.ts`) y store Zustand (`store.ts`). Orquesta `src/domain/` y puertos de `src/infrastructure/`. Sin JSX ni imports de `src/ui/`. |
| **Interfaz** | `src/ui/` | Componentes React de presentación y vistas. Solo consumen hooks/selectores/acciones de `src/application/` y tipos de `src/domain/types.ts`; sin lógica de negocio ni acceso directo a IndexedDB. |

---

## 3. Taxonomía del Dominio

1. **8 Catálogos Maestros (7 precargados con semilla idempotente en primer arranque + Proveedores extensible; todos editables, solo archivables y reactivables):**
   - **Formatos de Negativo / Sensor** (`35mm`, `Formato Medio 120`, `Gran Formato`, `Digital`; en rollos se distingue categoría de película vs. formato de cuadro del cuerpo)
   - **Monturas de Lente**
   - **Tipos de Accesorios**
   - **Fabricantes de Película**
   - **Tipos de Película** (solo categorías analógicas, ISO nominal entero positivo y Proceso recomendado)
   - **Procesos de Revelado** (`B&N`, `C-41`, `E-6`, `ECN-2` y personalizados)
   - **Fórmulas de Revelado** (asociadas a `1` Proceso, con `>= 1` paso sugerido y pauta de agitación textual y/o estructurada opcional)
   - **Proveedores** (tiendas de equipo/película/química, laboratorios o talleres de reparación con nombre único activo, categorías opcionales, contacto, dirección, sitio web de referencia y notas; sin campos monetarios por `EXC-005`)
2. **Inventario de Equipo Propio:**
   - **Cuerpos / Cámaras** (`Analógica` o `Digital`; formatos compatibles coherentes con su tecnología; lente intercambiable con Montura obligatoria o lente fijo con focal y apertura máxima)
   - **Lentes** (Montura obligatoria, distancia focal fija o rango zoom `focalMin <= focalMax`, apertura, enfoque `MF`/`AF`)
   - **Accesorios** (Tipo de Accesorio + relación muchos a muchos explícita de Cuerpos compatibles; lista vacía no implica compatibilidad universal)
3. **Entidades Operativas:**
   - **Rollos / Placas (Chasis) de Película** (`Rollo` o `Placa/Chasis`) y **Secuencias de Código** (`CodeSequence`)
   - **Kits** (reutilizables y creables al vuelo al iniciar sesión)
   - **Sesiones Fotográficas** *(Entidad Central)* (`En curso`, `Finalizada`, `Archivada`; admite múltiples sesiones `En curso` simultáneas, incluso con el mismo Cuerpo para respaldos intercambiables)
   - **Exposiciones / Fotogramas** (`Activa` o `Anulada`, sin renumeración)
   - **Sesiones de Revelado Casero** (modos `Temporizador` o `Manual`; estados `En curso`, `Pausada`, `Completada`; admite tandas multi-formato con advertencia confirmable de proceso cruzado)

---

## 4. Invariantes y Reglas de Negocio Inviolables

1. **`INV-01` — Generación Determinista e Inmutable de Código de Rollo/Placa (`{PREFIJO}-{AÑO}-{NNN}`):**
   - `PREFIJO`: proviene en mayúsculas alfanuméricas del Formato de Película (ej. `35`, `120`, `4X5`, `5X7`, `8X10`). Cambiar el prefijo del formato solo afecta nuevas altas sin alterar códigos ya emitidos.
   - `AÑO`: año calendario local de alta a 4 dígitos (ej. `2026`).
   - `NNN`: entero estrictamente creciente rellenado con ceros a al menos 3 dígitos (`001`…`999`, `1000`), independiente por par `(PREFIJO, AÑO)` persistido en `codeSequences`. Jamás se edita ni reutiliza un código aunque el registro se archive.
2. **`INV-02` — Ciclo de Estados del Rollo/Placa y Relación `1:1` con Sesión Analógica:**
   - Grafo acíclico estricto de transiciones permitidas: `En Stock → Cargado`, `Cargado → Expuesto (Por revelar)`, `Expuesto (Por revelar) → Revelado`, `Revelado → Archivado` y la baja excepcional `En Stock → Archivado` (irreversible, con motivo opcional). Prohibida cualquier transición inversa o salto adicional.
   - Un rollo/placa `En Stock` solo puede asociarse a **una única sesión analógica** (`1:1`); no puede cargarse en dos sesiones simultáneas ni reutilizarse tras exponerse.
   - Transiciones automáticas atómicas: iniciar sesión analógica → `Cargado`; finalizar sesión → `Expuesto (Por revelar)`; completar sesión de revelado → `Revelado`.
3. **`INV-03` — Gran Formato (`Placa/Chasis`) y Tope de Exposiciones:**
   - Cada placa/chasis es una unidad individual con código autogenerado propio, relación `1:1` con su sesión y capacidad determinista de **`1` exposición `Activa`** por placa (solo admite otra toma si la anterior fue marcada `Anulada` con la sesión `En curso`).
   - En `Rollo` (35mm/120), alcanzar o superar `exposicionesEsperadas` muestra una advertencia visual informativa sin bloquear fotogramas adicionales.
   - Varias placas o rollos en `Expuesto (Por revelar)` pueden agruparse en una misma sesión de revelado.
4. **`INV-04` — Validación Estricta en Kits y Protección Estructural:**
   - Cuerpo con lentes intercambiables: exige `>= 1` lente (marcado como **lente por defecto**) y `0` o más lentes adicionales sin duplicados; **todos** deben coincidir exactamente con la montura del cuerpo.
   - Cuerpo de lente fijo: prohíbe lentes externos; las exposiciones usan el lente integrado.
   - Accesorios: todo accesorio del Kit debe listar explícitamente al cuerpo del Kit como compatible.
   - Protección de historial: Cuerpos/Lentes ya referenciados bloquean cambios estructurales (tecnología, lente intercambiable, montura); Kits con sesiones bloquean cambio de cuerpo y retiro de lentes usados en sesiones `En curso`.
5. **`INV-05` — Selección de Lente por Exposición:**
   - Cada nueva exposición hereda automáticamente el lente por defecto del Kit (o lente integrado) y solo permite sustituirlo por otro lente perteneciente al mismo Kit.
6. **`INV-06` — Sesiones Digitales:**
   - Un Kit con cuerpo `Digital` genera una sesión digital: `filmRollId === null` (prohibido vincular película), sin tope de fotogramas y excluida por completo del flujo de revelado.
7. **`INV-07` — Prohibición Absoluta de Borrado Físico (Solo Archivar / Anular):**
   - Ninguna entidad maestra ni operativa se borra físicamente (`StorageRepositoryPort` no expone `deleteRecord`).
   - Catálogos, equipo, kits y sesiones usan estado `Archivado` (ocultos en selectores nuevos, visibles en historiales y reactivables); exposiciones usan `Anulada` sin renumerar; Rollos/Placas usan `Archivado` irreversible.
8. **`INV-08` — Determinismo y Persistencia del Temporizador de Revelado (`NFR-003`):**
   - Tiempo transcurrido, tiempo restante y ventanas de agitación DEBEN calcularse contra marcas temporales de reloj (*timestamps*) y acumulados de pausa (deriva `<= 1 s` tras suspensiones de hasta `60 min`), nunca por conteo acumulativo de intervalos.
   - Todo cambio de estado del temporizador (`timerState`) se persiste inmediatamente en IndexedDB para reanudación exacta tras recarga o cierre accidental (`REQ-039`).
9. **`INV-09` — Integridad y Atomicidad de Respaldo JSON:**
   - La exportación incluye `schemaVersion`, `exportedAt` (ISO 8601 UTC), `codeSequences` y el `100 %` de los datos locales (incluyendo archivados y anulados).
   - La importación valida sintaxis, versión, unicidad de IDs/códigos, integridad referencial completa e invariantes críticos antes de escribir; exige confirmación explícita del usuario y reemplaza la base en una única transacción atómica (`replaceAllData`), dejando intactos los datos locales si falla o se cancela.

---

## 5. Matriz de Exclusiones MVP (v1.0 — Prohibido Implementar)

Los agentes **NO** deben diseñar ni implementar ninguna de estas capacidades en v1.0:
- **`EXC-001`:** Sincronización en la nube, backend remoto o cuentas multiusuario.
- **`EXC-002`:** Control de lotes, stock o agotamiento acumulado por botella de química preparada.
- **`EXC-003`:** Subida o almacenamiento de imágenes escaneadas, fotos de equipo u hojas de contacto.
- **`EXC-004`:** Fotómetro integrado por cámara del móvil o cálculo automático de fallo de reciprocidad.
- **`EXC-005`:** Valuación económica, control de gastos/precios o alertas de caducidad de película.
- **`EXC-006`:** Geoposicionamiento GPS automático por fotograma (solo texto libre).
- **`EXC-007`:** Adaptadores de montura o excepciones a la validación estricta de Kits.

---

## 6. Gobernanza SDD, Política de Modelos y Reglas de Ejecución

### 6.1 Política Obligatoria de Modelos (Paso a Paso y `/swarm` con Orchestrator)

Esta asignación de modelos es **obligatoria** tanto en ejecución secuencial paso a paso como en ejecución paralela por **`/swarm`** (coordinada mediante **Orchestrator**):

| Tipo de Actividad / Fase SDD | Modelo Obligatorio | Aplicación (Paso a Paso y `/swarm`) |
| :--- | :--- | :--- |
| **Análisis, Especificación y Diseño** (`sdd-1-elicit`, `sdd-2-req`, `sdd-3-design`, `sdd-change`) | **Gemini Neon** (`high` / `xhigh`) | Redacción y revisión de `specs/01-discovery.md`, `02-requirements.md`, `03-design.md`, `04-tasks.md` y análisis de *Blast Radius*. |
| **Planificación de Oleadas, Pre-vuelo y Fan-In** (`sdd-swarm-dispatch`) | **Gemini Neon** (`high` / `xhigh`) vía **Orchestrator** | Validación de dependencias del DAG, tabla de *Disjoint Write Ownership* `W(TASK-XX)`, resolución de conflictos y consolidación de ramas. |
| **Generación de Código / Implementación Atómica** (Fase 4 — `TASK-XX`) | **Gemini Helium (pensamiento medio / `medium`)** | **Paso a paso (`sdd-4-implement`):** ejecutar cada `TASK-XX` con **Gemini Helium (`medium`)** (directo o delegado por **Orchestrator**).<br>**Por `/swarm` (`sdd-swarm-dispatch`):** el **Orchestrator** despacha todos los workers de código en worktrees aislados fijados a **Gemini Helium (`medium`)**. |
| **Verificación y Auditoría 1:1** (`sdd-5-verify`) | **Gemini Neon** (`high` / `xhigh`) | Auditoría de cumplimiento contra `AC-XXX.Y` / `NFR-XXX`, validación de flujos críticos y redacción de `specs/05-verification.md`. |

- **Regla de escalamiento:** Si durante la generación de código con **Gemini Helium (`medium`)** se detecta ambigüedad, falta de contrato o contradicción entre `02-requirements.md` y `03-design.md`, el agente debe detener la edición sin improvisar contratos y escalar el análisis a **Gemini Neon** mediante `sdd-change`.

### 6.2 Flujo Secuencial y Reglas de Ejecución para Agentes

- **Flujo Secuencial con Compuerta Humana:**
  1. `specs/01-discovery.md` (`sdd-1-elicit`)
  2. `specs/02-requirements.md` (`sdd-2-req`)
  3. `specs/03-design.md` + `specs/04-tasks.md` (`sdd-3-design`)
  4. Implementación atómica por `TASK-XX` (`sdd-4-implement` paso a paso o `sdd-swarm-dispatch` por oleadas)
  5. Auditoría 1:1 y `specs/05-verification.md` (`sdd-5-verify`)
  - Cambios posteriores sobre specs aprobados pasan obligatoriamente por el Delta Loop (`sdd-change`).
- **Prohibición de Código Prematuro:** No escribir ni modificar archivos en `src/` durante Fases 1, 2, 3 ni en el turno de análisis de impacto de `sdd-change`.
- **Inmutabilidad de Identificadores:** Jamás renumerar `REQ-XXX`, `AC-XXX.Y`, `NFR-XXX`, `EXC-XXX` ni `TASK-XX`.
- **Fidelidad de Contratos, Propiedad Disjunta y Zero Gold-Plating:** En Fase 4, modificar exclusivamente los archivos declarados en `W(TASK-XX)` (en `/swarm`, nunca editar `specs/04-tasks.md` desde un worker), respetando `100 %` las firmas de `specs/03-design.md` e incluyendo JSDoc `@see REQ-XXX (AC-XXX.Y)` en cada clase o función pública.
- **Verificación Obligatoria:** Toda tarea o integración Fan-In debe cerrar con `0` errores en `npx tsc --noEmit` y `npx vitest run` (`npm run verify`).
- **Idioma:** Documentación, especificaciones (`specs/`), errores de dominio e interfaz de usuario en **español**. Los identificadores de código TypeScript (tipos, interfaces, funciones y archivos) se escriben en **inglés**, salvo los valores literales de dominio definidos en `specs/03-design.md`.
