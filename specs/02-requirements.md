# Camera Studio — Especificación Formal de Requisitos (Fase 2 SDD)

- **Proyecto:** Camera Studio
- **Versión objetivo:** v1.0 (MVP)
- **Fuentes de verdad:** `GEMINI.md`, `specs/01-discovery.md` (Aprobado)
- **Estado:** Pendiente de aprobación explícita (Compuerta Humana Fase 2)

---

## 1. Glosario de Dominio

### 1.1 Entidades de Catálogos Maestros
Los catálogos maestros de estándares fotográficos inician precargados con datos semilla (mientras que **Proveedores** inicia vacío para registro personal); todos son editables, extensibles y **solo archivables** (nunca se eliminan físicamente; admiten reactivación/desarchivo).

- **Formato de Negativo / Sensor:** Definición de un formato fotográfico que incluye nombre descriptivo, `CategoriaFormato` (`35mm`, `Formato Medio 120`, `Gran Formato` o `Digital`), `prefijoCodigo` para formatos analógicos (ej. `35`, `120`, `4X5`, `5X7`, `8X10`), dimensiones de cuadro o sensor (ej. `24×36 mm`, `6×6 cm`, `4×5"`), `capacidadEstandarExposiciones` (opcional/referencial en rollos; estrictamente `1` en Gran Formato) y estado (`Activo` / `Archivado`).
- **Formato de Película vs. Formato de Cuadro:**
  - En película en rollo (`35mm` y `Formato Medio 120`), un **Rollo** nace asociado a su **categoría/formato de película** (compartiendo el prefijo de código `35` o `120`), mientras que un **Cuerpo** declara uno o más **formatos de cuadro** específicos compatibles (ej. `24×36 Full Frame`, `18×24 Half-Frame`, `6×4.5`, `6×6`, `6×7`). Al cargar el rollo en una sesión analógica, la compatibilidad se valida por categoría y la capacidad estándar se sugiere según el formato de cuadro del cuerpo elegido para esa sesión.
  - En `Gran Formato`, cada tamaño de placa (`4×5"`, `5×7"`, `8×10"`) identifica tanto el formato de película como el cuadro, con su propio prefijo (`4X5`, `5X7`, `8X10`) y capacidad determinista de `1` exposición.
- **Montura de Lente:** Estándar mecánico/óptico de acople entre Cuerpo y Lente (ej. Nikon F, Canon FD, M42, Leica M, Hasselblad V, Copal/Lensboard), con nombre, notas opcionales y estado (`Activo` / `Archivado`).
- **Tipo de Accesorio:** Clasificación de accesorios fotográficos (ej. Prismas/Visores, Respaldos/Magazines, Motores/Winders, Flash, Brackets/Empuñaduras, Chasis/Portaplacas, Filtros, Disparadores/Cables), con nombre, descripción y estado (`Activo` / `Archivado`).
- **Fabricante de Película:** Marca fabricante de emulsiones fotográficas (ej. Kodak, Ilford, Fujifilm, Foma, CineStill, Harman, Adox, Rollei, Lomography, Bergger), con nombre, país/notas opcionales y estado (`Activo` / `Archivado`).
- **Tipo de Película:** Emulsión comercial específica vinculada a `1` Fabricante, con nombre comercial, `ISO/ASA` nominal, `Proceso` recomendado (B&N, C-41, E-6, ECN-2 u otro), lista de categorías/formatos analógicos disponibles (`35mm`, `Formato Medio 120`, `Gran Formato`), notas y estado (`Activo` / `Archivado`).
- **Proceso de Revelado:** Proceso químico estandarizado o personalizado (`B&N`, `C-41`, `E-6`, `ECN-2` y extensibles por el usuario), con nombre, descripción y estado (`Activo` / `Archivado`).
- **Fórmula de Revelado:** Receta o revelador comercial asociado a `1` Proceso (ej. Kodak D-76, Rodinal, HC-110, XTOL, C-41 estándar, recetas caseras), con descripción de preparación/ingredientes, dilución base, temperatura objetivo (°C), secuencia ordenada de **Pasos Sugeridos** y estado (`Activo` / `Archivado`).
- **Paso de Fórmula / Paso de Revelado:** Etapa cronometrada dentro de una fórmula o sesión de revelado (ej. Pre-lavado, Revelado, Paro, Fijado, Lavado, Humectante) compuesta por nombre, duración planificada (en segundos), pauta de agitación en texto libre y configuración opcional estructurada de agitación (`agitacionInicialSeg`, `intervaloAgitacionSeg`, `duracionAgitacionSeg`).
- **Proveedor:** Establecimiento, tienda, laboratorio o taller de soporte fotográfico registrado por el usuario con nombre único (entre registros activos), lista opcional de categorías (`CategoriaProveedor`), información de contacto opcional, dirección/ciudad opcional, sitio web o referencia opcional (texto plano offline), notas opcionales y estado (`Activo` / `Archivado`), sin atributos monetarios (`EXC-005`).

### 1.2 Entidades de Inventario Propio
- **Cuerpo / Cámara:** Cámara física de la colección del usuario con marca, modelo, apodo/identificador personal, número de serie opcional, `TipoCamara`, `TecnologiaCuerpo` (`Analógica` o `Digital`), lista de `Formatos` compatibles coherentes con su tecnología, indicador `aceptaLentesIntercambiables` (si es verdadero, exige `1` Montura obligatoria; si es falso, exige especificaciones del lente integrado: distancia focal en mm y apertura máxima), notas y estado (`Activo` / `Archivado`).
- **Lente:** Objetivo físico de la colección con marca, modelo, distancia focal (fija o rango zoom en mm), apertura máxima (y mínima opcional), `1` Montura obligatoria, `TipoEnfoque` (`MF` o `AF`), diámetro de filtro opcional, notas y estado (`Activo` / `Archivado`).
- **Accesorio:** Componente complementario con nombre/modelo, `1` Tipo de Accesorio obligatorio, lista explícita de **Cuerpos Compatibles** (relación muchos a muchos usada para validación estricta en Kits), notas y estado (`Activo` / `Archivado`).

### 1.3 Entidades Operativas
- **Rollo / Placa (Chasis) de Película:** Unidad física individual de película con identificador interno técnico, **Código de Identificación** autogenerado (`{PREFIJO}-{AÑO}-{NNN}`), referencia a `1` Tipo de Película, referencia a su formato de película analógico, `ModalidadPelicula` (`Rollo` o `Placa/Chasis`), `exposicionesEsperadas` (estrictamente `1` para `Placa/Chasis`; configurable para `Rollo`), `isoEfectivoPlaneado`, etiqueta/identificador de chasis opcional, `EstadoRolloPlaca`, motivo de archivo opcional y notas.
- **Kit:** Combinación reutilizable y validada de equipo compuesta por nombre, `1` Cuerpo, configuración de lentes (si el Cuerpo es de lentes intercambiables: `1` **Lente por defecto** y `0` o más **Lentes adicionales**, todos con la misma Montura del Cuerpo; si es de lente fijo: sin lentes externos), `0` o más **Accesorios** explícitamente compatibles con el Cuerpo, notas y estado (`Activo` / `Archivado`).
- **Sesión Fotográfica *(Entidad Central)*:** Bitácora operativa de una jornada o carga fotográfica con título/descripción, fecha/hora de inicio, fecha/hora de cierre (al finalizar), `TipoSesion` heredado de la tecnología del Cuerpo del Kit (`Analógica` o `Digital`), referencia a `1` Kit, formato de cuadro seleccionado (en sesiones analógicas), referencia obligatoria `1:1` a `1` Rollo/Placa (exclusivamente en sesiones analógicas), ubicación/contexto (texto libre opcional), notas generales y `EstadoSesion` (`En curso`, `Finalizada`, `Archivada`).
- **Exposición / Fotograma:** Registro individual de una toma dentro de una Sesión con número secuencial estrictamente creciente, fecha/hora de toma, **Lente utilizado** (perteneciente al Kit o lente integrado del Cuerpo), `ASA/ISO` efectivo, y campos opcionales de velocidad de obturación, apertura (f-stop), compensación de exposición, filtro, notas y `EstadoExposicion` (`Activa` o `Anulada`).
- **Sesión de Revelado Casero:** Registro operativo de una tanda/tanque de revelado con fecha/hora, `ModoRegistroRevelado` (`Temporizador` o `Manual`), referencia a `1` o más Rollos/Placas, referencia a `1` Proceso y `1` Fórmula/Revelador, dilución utilizada, temperatura real (°C), ajuste push/pull (en pasos), notas de preparación de química de la tanda, secuencia ordenada de pasos con duraciones planificadas y reales, observaciones de resultado del negativo y `EstadoSesionRevelado` (`En curso`, `Pausada`, `Completada`).
- **Archivo de Respaldo JSON:** Documento portátil autodescriptivo con versión de esquema, fecha/hora de generación, estado de contadores consecutivos y la totalidad de los datos locales del usuario (incluyendo registros archivados y anulados).

### 1.4 Enumeraciones Oficiales
| Enumeración | Valores Permitidos |
| :--- | :--- |
| `EstadoRegistroMaestro` | `Activo`, `Archivado` |
| `CategoriaFormato` | `35mm`, `Formato Medio 120`, `Gran Formato`, `Digital` |
| `TecnologiaCuerpo` | `Analógica`, `Digital` |
| `TipoCamara` | `SLR`, `TLR`, `Rangefinder`, `Point & Shoot`, `DSLR`, `Mirrorless`, `Gran Formato`, `Otra` |
| `TipoEnfoque` | `MF`, `AF` |
| `ModalidadPelicula` | `Rollo`, `Placa/Chasis` |
| `EstadoRolloPlaca` | `En Stock`, `Cargado`, `Expuesto (Por revelar)`, `Revelado`, `Archivado` |
| `EstadoSesion` | `En curso`, `Finalizada`, `Archivada` |
| `EstadoExposicion` | `Activa`, `Anulada` |
| `EstadoSesionRevelado` | `En curso`, `Pausada`, `Completada` |
| `ModoRegistroRevelado` | `Temporizador`, `Manual` |
| `CategoriaProveedor` | `Equipo`, `Película`, `Química`, `Laboratorio`, `Servicio / Reparación`, `Otro` |

### 1.5 Reglas de Cálculo Determinista e Invariantes
1. **`INV-01` — Código de Rollo/Placa (`{PREFIJO}-{AÑO}-{NNN}`):**
   - `PREFIJO`: cadena en mayúsculas proveniente del formato de película (ej. `35`, `120`, `4X5`, `5X7`, `8X10`).
   - `AÑO`: año calendario local de creación a 4 dígitos (ej. `2026`).
   - `NNN`: entero estrictamente creciente empezando en `1`, formateado con ceros a la izquierda a un mínimo de 3 dígitos (`001`…`999`, `1000`), con secuencia independiente por par `(PREFIJO, AÑO)`.
   - Una vez asignado a un Rollo/Placa, el código es inmutable y nunca se reutiliza aunque el registro se archive o cambie el prefijo del formato para altas futuras.
2. **`INV-02` — Ciclo de Estados de Rollo/Placa y Relación `1:1`:**
   - Transiciones válidas (grafo acíclico unidireccional):
     - `En Stock` → `Cargado` (automática al iniciar Sesión Analógica)
     - `Cargado` → `Expuesto (Por revelar)` (automática al finalizar Sesión Analógica)
     - `Expuesto (Por revelar)` → `Revelado` (automática al completar Sesión de Revelado)
     - `Revelado` → `Archivado` (manual por el usuario al guardar en archivo físico)
     - `En Stock` → `Archivado` (manual excepcional por baja: dañado, velado o regalado)
   - Ninguna transición inversa ni salto adicional está permitido. Cada Rollo/Placa admite como máximo `1` Sesión Analógica en toda su vida.
3. **`INV-03` — Gran Formato (`Placa/Chasis`):**
   - Capacidad determinista de `1` exposición `Activa` por placa. Solo puede registrarse otra exposición si la anterior fue marcada `Anulada` mientras la sesión permanece `En curso`.
4. **`INV-04` — Validación Estricta de Kits:**
   - Cuerpo de lentes intercambiables: `len(lentesKit) >= 1`, exactamente `1` lente designado por defecto, y para todo lente `L` del Kit: `L.monturaId === Cuerpo.monturaId`.
   - Cuerpo de lente fijo: `len(lentesKit) === 0`.
   - Para todo accesorio `A` del Kit: `Cuerpo.id ∈ A.cuerposCompatiblesIds`.
5. **`INV-05` — Selección de Lente por Exposición:**
   - Nueva exposición hereda `Kit.lentePorDefectoId` (o el lente integrado si el Cuerpo es de lente fijo). Si cambia el lente, el seleccionado debe satisfacer `lenteId ∈ Kit.lentesIds`.
6. **`INV-06` — Sesiones Digitales:**
   - Si `Cuerpo.tecnologia === 'Digital'`, la sesión tiene `tipo === 'Digital'`, `rolloPlacaId === null`, sin tope de fotogramas y excluida de toda cola o tanda de revelado.
7. **`INV-07` — Prohibición Absoluta de Borrado Físico:**
   - Ninguna entidad maestra ni operativa posee operación de eliminación física. El retiro se realiza exclusivamente mediante estado `Archivado` (o `Anulada` en exposiciones).
8. **`INV-08` — Determinismo Temporal del Temporizador de Revelado:**
   - Para un paso en ejecución desde `inicioSegmentoMs` con acumulación previa `acumuladoPrevioMs` y duración planificada `duracionPlanificadaMs`:
     - `tiempoTranscurridoMs = acumuladoPrevioMs + max(0, ahoraMs - inicioSegmentoMs)`
     - `tiempoRestanteMs = max(0, duracionPlanificadaMs - tiempoTranscurridoMs)`
   - En estado `Pausada`, `tiempoTranscurridoMs = acumuladoPrevioMs`.
   - Para una pauta de agitación estructurada (`I = agitacionInicialSeg`, `P = intervaloAgitacionSeg`, `D = duracionAgitacionSeg`), dado `t = tiempoTranscurridoMs / 1000`:
     - Ventana inicial activa si `0 <= t < I`.
     - Si `P > 0` y `D > 0` y `t >= P`, existe ventana recurrente activa cuando `(t mod P) < D` (con `t` dentro de la duración del paso).
9. **`INV-09` — Atomicidad de Respaldo JSON:**
   - La importación valida esquema, tipos, invariantes y referencias antes de escribir y reemplaza todo el conjunto de datos en una operación atómica solo tras confirmación explícita del usuario.

---

## 2. Requisitos Funcionales (Formato EARS)

### Módulo 1: Catálogos Maestros Precargados

- **`REQ-001` (Evento) — Precarga automática de datos semilla:**
  **When** el sistema inicia por primera vez sobre un almacenamiento local vacío, **the system shall** precargar automáticamente los catálogos semilla iniciales (Formatos de Negativo/Sensor de `35mm`, `Formato Medio 120`, `Gran Formato` y `Digital`; Monturas de Lente comunes; Tipos de Accesorios; Fabricantes de Película; Tipos de Película representativos; Procesos `B&N`, `C-41`, `E-6`, `ECN-2` y Fórmulas de Revelado base) en estado `Activo`, sin duplicar ni sobrescribir registros en arranques posteriores.
- **`REQ-002` (Ubicuo) — Gestión de Formatos de Negativo / Sensor:**
  **The system shall** permitir consultar, filtrar, crear y editar Formatos de Negativo/Sensor especificando nombre, categoría (`35mm`, `Formato Medio 120`, `Gran Formato`, `Digital`), prefijo de código (obligatorio en categorías analógicas y normalizado a mayúsculas alfanuméricas), dimensiones de cuadro/sensor y capacidad estándar de exposiciones (`1` obligatorio en `Gran Formato`), garantizando que modificar el prefijo de un formato ya utilizado solo aplique a nuevos rollos/placas sin alterar códigos ya emitidos.
- **`REQ-003` (Ubicuo) — Gestión de Monturas, Tipos de Accesorios y Fabricantes de Película:**
  **The system shall** permitir consultar, filtrar, crear y editar registros de Monturas de Lente, Tipos de Accesorios y Fabricantes de Película, exigiendo un nombre no vacío único (insensible a mayúsculas/minúsculas) entre registros activos del mismo catálogo.
- **`REQ-004` (Ubicuo) — Gestión de Tipos de Película:**
  **The system shall** permitir consultar, filtrar, crear y editar Tipos de Película especificando nombre comercial, referencia obligatoria a un Fabricante activo, ISO/ASA nominal entero positivo, referencia obligatoria a un Proceso de Revelado recomendado, al menos `1` categoría/formato analógico disponible (`35mm`, `Formato Medio 120` o `Gran Formato`) y notas opcionales.
- **`REQ-005` (Ubicuo) — Gestión de Procesos y Fórmulas de Revelado:**
  **The system shall** permitir consultar, filtrar, crear y editar Procesos de Revelado y Fórmulas/Reveladores, donde cada Fórmula incluya nombre, Proceso asociado, descripción de preparación/ingredientes, dilución base, temperatura objetivo (°C) y una lista ordenada de `1` o más pasos sugeridos (nombre, duración positiva en segundos, pauta de agitación en texto libre y parámetros estructurados opcionales `agitacionInicialSeg`, `intervaloAgitacionSeg`, `duracionAgitacionSeg`).
- **`REQ-006` (Evento) — Archivo y reactivación de registros de Catálogos Maestros:**
  **When** el usuario archiva un registro de cualquier Catálogo Maestro, **the system shall** cambiar su estado a `Archivado`, ocultarlo por defecto en los selectores de creación de nuevas entidades, mantenerlo visible en todos los registros históricos que lo referencian y permitir consultarlo mediante filtro y reactivarlo nuevamente a `Activo`.
- **`REQ-007` (Excepción) — Prohibición de borrado físico e integridad de Catálogos Maestros:**
  **If** se intenta eliminar físicamente un registro de Catálogo Maestro o crear/editar un Tipo de Película con formato `Digital`, ISO `<= 0` o referencias inexistentes, **then the system shall** rechazar la operación informando el motivo de validación y preservando el estado previo intacto.
- **`REQ-045` (Ubicuo) — Gestión del Catálogo de Proveedores:**
  **The system shall** permitir consultar, buscar, filtrar (por estado `Activo`/`Archivado` y categoría), crear, editar, archivar y reactivar registros del catálogo de **Proveedores**, exigiendo un nombre no vacío único (insensible a mayúsculas/minúsculas) entre proveedores activos, aceptando categorías opcionales de `CategoriaProveedor` sin duplicados y campos opcionales de contacto, dirección, sitio web de referencia y notas, prohibiendo su borrado físico (`INV-07`), excluyendo datos financieros (`EXC-005`) e incluyéndolos en la exportación y restauración atómica JSON (`INV-09`).

---

### Módulo 2: Inventario de Equipo Propio

- **`REQ-008` (Ubicuo) — Gestión de Cuerpos / Cámaras:**
  **The system shall** permitir consultar, filtrar, crear y editar Cuerpos/Cámaras con marca, modelo, apodo/identificador personal opcional, número de serie opcional, `TipoCamara`, `TecnologiaCuerpo` (`Analógica` o `Digital`), al menos `1` Formato compatible coherente con su tecnología (solo formatos analógicos si es `Analógica`; solo formatos digitales si es `Digital`), indicador `aceptaLentesIntercambiables` y notas.
- **`REQ-009` (Estado) — Validación condicional de lente en Cuerpos:**
  **While** un Cuerpo esté configurado con `aceptaLentesIntercambiables = true`, **the system shall** exigir la selección de exactamente `1` Montura de Lente activa y omitir datos de lente fijo; **while** `aceptaLentesIntercambiables = false`, **the system shall** exigir las especificaciones del lente integrado (distancia focal positiva en mm y apertura máxima positiva) y prohibir asociar una Montura de lente intercambiable.
- **`REQ-010` (Excepción) — Protección estructural de Cuerpos y Lentes referenciados:**
  **If** el usuario intenta modificar la `TecnologiaCuerpo`, el indicador `aceptaLentesIntercambiables` o la `Montura` de un Cuerpo ya referenciado en al menos `1` Kit o Sesión, o intenta modificar la `Montura` de un Lente ya referenciado en al menos `1` Kit o Exposición, **then the system shall** bloquear el cambio estructural indicando la dependencia existente, permitiendo editar únicamente sus atributos descriptivos no estructurales (apodo, serie, notas, marca/modelo).
- **`REQ-011` (Ubicuo) — Gestión de Lentes:**
  **The system shall** permitir consultar, filtrar, crear y editar Lentes con marca, modelo, distancia focal en mm (valor fijo positivo o rango zoom con `focalMin <= focalMax`), apertura máxima positiva (y apertura mínima opcional `>= aperturaMaxima`), referencia obligatoria a `1` Montura de Lente activa, tipo de enfoque (`MF` o `AF`), diámetro de filtro opcional en mm y notas.
- **`REQ-012` (Ubicuo) — Gestión de Accesorios y compatibilidad explícita:**
  **The system shall** permitir consultar, filtrar, crear y editar Accesorios con nombre/modelo, referencia obligatoria a `1` Tipo de Accesorio activo, lista explícita de `0` o más Cuerpos compatibles (relación muchos a muchos) y notas, sin otorgar compatibilidad universal implícita a accesorios sin cuerpos asignados.
- **`REQ-013` (Evento) — Búsqueda, filtrado, archivo y reactivación de Equipo Propio:**
  **When** el usuario busca, filtra, archiva o reactiva Cuerpos, Lentes o Accesorios, **the system shall** filtrar por texto libre, estado (`Activo`/`Archivado`) y atributos propios (tecnología, montura, tipo de accesorio o cuerpo compatible), ocultando los archivados en selectores de creación nueva y conservándolos visibles en historiales de Kits y Sesiones (`INV-07`).

---

### Módulo 3: Gestión de Kits

- **`REQ-014` (Ubicuo) — Creación y edición de Kits:**
  **The system shall** permitir crear, consultar, filtrar y editar Kits compuestos por nombre obligatorio, `1` Cuerpo activo, lentes según las reglas del cuerpo, `0` o más Accesorios compatibles y notas opcionales.
- **`REQ-015` (Estado) — Validación estricta de lentes en Kits (`INV-04`):**
  **While** un Kit tenga asociado un Cuerpo con lentes intercambiables, **the system shall** exigir al menos `1` Lente activo marcado como **Lente por defecto** y permitir `0` o más Lentes adicionales sin duplicados, verificando que todos los lentes del Kit compartan exactamente la misma Montura que el Cuerpo; **while** el Cuerpo sea de lente fijo, **the system shall** impedir agregar lentes externos al Kit.
- **`REQ-016` (Excepción) — Validación estricta de accesorios en Kits (`INV-04`):**
  **If** se intenta agregar a un Kit un Accesorio que no incluya explícitamente al Cuerpo del Kit en su lista de cuerpos compatibles (o un Lente con montura distinta a la del Cuerpo), **then the system shall** rechazar la asignación y mostrar un mensaje claro explicando la incompatibilidad.
- **`REQ-017` (Estado) — Integridad al editar Kits con historial o sesiones activas:**
  **While** un Kit tenga sesiones registradas, **the system shall** impedir cambiar el Cuerpo del Kit y preservar intactos los registros históricos de sesiones `Finalizadas`; además, **if** el usuario intenta retirar del Kit un Lente utilizado en exposiciones activas de una sesión `En curso` de ese Kit, **then the system shall** impedir retirarlo mientras dicha sesión permanezca abierta.
- **`REQ-018` (Evento) — Archivo, reactivación y creación al vuelo de Kits:**
  **When** el usuario archiva o reactiva un Kit, **the system shall** actualizar su visibilidad en selectores nuevos preservando las sesiones históricas; y **when** el usuario solicita crear un Kit al vuelo durante el inicio de una Sesión, **the system shall** aplicar íntegramente las validaciones de `REQ-014` a `REQ-016` y preseleccionar automáticamente el nuevo Kit en la Sesión.

---

### Módulo 4: Inventario y Ciclo de Vida de Rollos y Placas

- **`REQ-019` (Evento) — Alta de Rollos y Placas/Chasis (`En Stock`):**
  **When** el usuario da de alta un Rollo o Placa/Chasis (desde el inventario de película o al vuelo al iniciar una sesión analógica), **the system shall** crearlo en estado `En Stock` validando: referencia a `1` Tipo de Película activo, selección de un formato de película analógico compatible con dicho Tipo de Película, modalidad derivada (`Placa/Chasis` para `Gran Formato`, `Rollo` para `35mm` y `Formato Medio 120`), `exposicionesEsperadas` (forzado a `1` para `Placa/Chasis`, entero positivo configurable para `Rollo`), `isoEfectivoPlaneado` entero positivo (prellenado con el ISO nominal de la película), etiqueta de chasis opcional y notas.
- **`REQ-020` (Evento) — Generación determinista e inmutable de Código (`INV-01`):**
  **When** se crea un nuevo Rollo o Placa/Chasis, **the system shall** generar automáticamente su Código de Identificación único con formato `{PREFIJO}-{AÑO}-{NNN}`, donde `PREFIJO` corresponde al formato de película seleccionado, `AÑO` es el año calendario actual a 4 dígitos y `NNN` es el siguiente entero estrictamente creciente para el par `(PREFIJO, AÑO)` formateado con ceros a la izquierda a al menos 3 dígitos (`001`…`999`, `1000`), persistiendo el consecutivo de forma que jamás se edite ni reutilice.
- **`REQ-021` (Estado) — Máquina de estados estricta del Rollo/Placa (`INV-02`):**
  **The system shall** restringir las transiciones de estado de todo Rollo/Placa exclusivamente a `En Stock → Cargado`, `Cargado → Expuesto (Por revelar)`, `Expuesto (Por revelar) → Revelado`, `Revelado → Archivado` y `En Stock → Archivado`, rechazando cualquier salto no autorizado o transición inversa.
- **`REQ-022` (Excepción) — Relación exclusiva `1:1` entre Rollo/Placa y Sesión Analógica (`INV-02`, `INV-03`):**
  **If** se intenta asociar a una Sesión Analógica un Rollo/Placa cuyo estado sea distinto de `En Stock`, que ya esté vinculado a otra sesión o cuyo formato de película sea incompatible con los formatos del Cuerpo del Kit, **then the system shall** rechazar la operación manteniendo el estado actual sin cambios.
- **`REQ-023` (Evento) — Archivo manual de Rollos/Placas (`INV-07`):**
  **When** el usuario archiva manualmente un Rollo/Placa en estado `Revelado` (archivo físico) o en estado `En Stock` (baja por daño, velado o regalo, permitiendo registrar un motivo opcional), **the system shall** transicionar el registro a `Archivado` de manera irreversible sin eliminar sus datos ni liberar su código.
- **`REQ-024` (Ubicuo) — Consulta y trazabilidad de Rollos y Placas:**
  **The system shall** permitir listar, buscar por código y filtrar Rollos/Placas por estado del ciclo de vida, Tipo de Película, categoría/formato y modalidad, mostrando acceso directo a su Sesión Fotográfica y a su Sesión de Revelado cuando existan.

---

### Módulo 5: Sesiones Fotográficas y Bitácora de Exposiciones *(Entidad Central)*

- **`REQ-025` (Ubicuo) — Vista principal operativa de Sesiones:**
  **The system shall** presentar el módulo de **Sesiones Fotográficas** como vista principal de entrada, mostrando las sesiones `En curso` priorizadas al inicio seguidas de las `Finalizadas` ordenadas por fecha descendente, con búsqueda por título/ubicación/código de rollo y filtros por tipo (`Analógica`/`Digital`), estado (`En curso`/`Finalizada`/`Archivada`) y Kit.
- **`REQ-026` (Evento) — Inicio de Sesión Analógica:**
  **When** el usuario inicia una Sesión seleccionando un Kit cuyo Cuerpo es `Analógica`, **the system shall** exigir la selección de un Rollo/Placa en estado `En Stock` compatible por categoría de formato con el Cuerpo (o permitir crearlo al vuelo), permitir elegir el formato de cuadro del Cuerpo cuando soporte más de uno sugiriendo automáticamente `exposicionesEsperadas` del rollo (`1` fijo en Gran Formato), crear la sesión en estado `En curso` con fecha/hora de inicio y transicionar atómicamente el Rollo/Placa a `Cargado`.
- **`REQ-027` (Evento) — Inicio de Sesión Digital (`INV-06`):**
  **When** el usuario inicia una Sesión seleccionando un Kit cuyo Cuerpo es `Digital`, **the system shall** crear la sesión en estado `En curso` con tipo `Digital` y fecha/hora de inicio sin solicitar ni permitir vincular Rollo/Placa, sin límite de exposiciones y excluyéndola por completo del flujo de revelado.
- **`REQ-028` (Estado) — Concurrencia de Sesiones `En curso`:**
  **While** existan sesiones `En curso`, **the system shall** permitir iniciar y operar simultáneamente múltiples sesiones `En curso` adicionales (analógicas o digitales), incluyendo múltiples sesiones analógicas con el mismo Cuerpo para soportar respaldos/magazines intercambiables, manteniendo siempre la unicidad `1:1` por Rollo/Placa.
- **`REQ-029` (Evento) — Registro rápido de Exposiciones / Fotogramas (`INV-05`):**
  **When** el usuario agrega una nueva Exposición dentro de una Sesión `En curso`, **the system shall** asignar automáticamente el siguiente número secuencial entero positivo, la fecha/hora actual, el `ASA/ISO` efectivo por defecto (heredado del rollo en sesiones analógicas o de la última exposición en sesiones digitales, editable por el usuario) y el **Lente utilizado** preseleccionado con el Lente por defecto del Kit (o el lente integrado del Cuerpo si es de lente fijo), aceptando como opcionales velocidad de obturación, apertura (f-stop), compensación de exposición, filtro y notas.
- **`REQ-030` (Excepción) — Validación de Lente y Tope de Exposiciones (`INV-03`, `INV-05`):**
  **If** al registrar o editar una Exposición se intenta asignar un Lente que no pertenece al Kit de la sesión, **then the system shall** rechazar la operación; **if** la sesión utiliza una `Placa/Chasis` de Gran Formato y ya posee `1` exposición en estado `Activa`, **then the system shall** bloquear el alta de una nueva exposición; **if** la sesión utiliza un `Rollo` (35mm o 120) y el conteo de exposiciones activas iguala o supera `exposicionesEsperadas`, **then the system shall** mostrar una advertencia visual informativa sin impedir registrar fotogramas adicionales.
- **`REQ-031` (Evento) — Edición y anulación no destructiva de Exposiciones (`INV-07`):**
  **When** el usuario edita los atributos de una Exposición (tanto en sesiones `En curso` como `Finalizadas`) o marca una Exposición errónea como `Anulada`, **the system shall** guardar los cambios sin eliminar físicamente ningún registro ni renumerar las exposiciones existentes, descontando las exposiciones anuladas del contador de exposiciones activas.
- **`REQ-032` (Evento) — Finalización de Sesión Fotográfica (`INV-02`):**
  **When** el usuario marca una Sesión `En curso` como `Finalizada` (incluso si registra `0` exposiciones), **the system shall** registrar su fecha/hora de cierre, impedir el alta de nuevas exposiciones en dicha sesión y, si la sesión es `Analógica`, transicionar atómicamente su Rollo/Placa asociado de `Cargado` a `Expuesto (Por revelar)`.
- **`REQ-033` (Evento) — Archivo y consulta histórica de Sesiones (`INV-07`):**
  **When** el usuario archiva una Sesión en estado `Finalizada` (o la restaura a `Finalizada`), **the system shall** actualizar únicamente la visibilidad operativa de la sesión ocultándola de la vista por defecto pero manteniéndola accesible mediante filtro de archivadas, sin alterar el estado del Rollo/Placa ni sus exposiciones.

---

### Módulo 6: Revelado Casero y Temporizador Interactivo

- **`REQ-034` (Ubicuo) — Cola de Rollos y Placas pendientes de revelar:**
  **The system shall** mostrar en el módulo de **Revelado** la cola de todos los Rollos y Placas en estado `Expuesto (Por revelar)` con su código, Tipo de Película, formato/modalidad, Proceso recomendado, ISO efectivo y referencia a su sesión de origen, excluyendo siempre las sesiones digitales (`INV-06`).
- **`REQ-035` (Evento) — Configuración de Sesión de Revelado por tanda:**
  **When** el usuario crea una Sesión de Revelado, **the system shall** permitir seleccionar `1` o más Rollos/Placas en estado `Expuesto (Por revelar)` (permitiendo mezclar distintos formatos y modalidades en la misma tanda, p. ej. 35mm + 120 o varias placas 4×5"), elegir Proceso, Fórmula/Revelador, dilución utilizada, temperatura real (°C), ajuste push/pull (en pasos), notas de preparación de química de la tanda y editar/reordenar la secuencia de pasos precargada desde la Fórmula.
- **`REQ-036` (Excepción) — Validación de elegibilidad y advertencia de proceso cruzado:**
  **If** se intenta incluir en una Sesión de Revelado un Rollo/Placa cuyo estado sea distinto de `Expuesto (Por revelar)` o que ya forme parte de otra Sesión de Revelado `En curso` o `Pausada`, **then the system shall** rechazar la selección; **if** alguno de los Rollos/Placas seleccionados tiene un Proceso recomendado distinto al Proceso de la tanda, **then the system shall** mostrar una advertencia visible de proceso cruzado solicitando confirmación explícita antes de continuar.
- **`REQ-037` (Estado) — Temporizador Interactivo Determinista por Marcas Temporales (`INV-08`):**
  **While** una Sesión de Revelado esté activa en modo `Temporizador`, **the system shall** calcular en todo momento el tiempo transcurrido y el tiempo restante del paso activo a partir de marcas temporales de reloj (*timestamps*) y acumulados de pausa, proveyendo controles para `Iniciar`, `Pausar`, `Reanudar`, `Avanzar al siguiente paso`, `Saltar paso` y `Finalizar revelado`, registrando para cada paso tanto su duración planificada como la duración real ejecutada.
- **`REQ-038` (Opcional) — Pautas de agitación y alertas audiovisuales/hápticas:**
  **Where** un paso de revelado incluya configuración estructurada de agitación (`agitacionInicialSeg`, `intervaloAgitacionSeg`, `duracionAgitacionSeg`) o pauta textual, **the system shall** mostrar el estado visual de agitación (en agitación vs. reposo y cuenta regresiva al próximo evento) y emitir alertas sonoras opcionales (con control inmediato de silencio/activar sonido) y vibración en dispositivos móviles compatibles al iniciar/finalizar una agitación y al completarse cada paso.
- **`REQ-039` (Estado) — Persistencia y reanudación del Temporizador ante cierre o recarga:**
  **While** una Sesión de Revelado se encuentre en estado `En curso` o `Pausada`, **the system shall** persistir localmente en cada cambio de estado el paso activo, las marcas temporales de inicio/pausa y las duraciones reales ya registradas, de modo que si la aplicación se recarga o se cierra accidentalmente el usuario pueda reanudar exactamente desde el tiempo real transcurrido sin perder progreso.
- **`REQ-040` (Evento) — Modo de Registro Manual de Sesión de Revelado:**
  **When** el usuario elige registrar una Sesión de Revelado en modo `Manual` (sin ejecutar el cronómetro en vivo), **the system shall** permitir ingresar manualmente los tiempos ejecutados por paso y observaciones de resultado y guardar directamente la sesión como `Completada`, aplicando las mismas validaciones de tanda de `REQ-035` y `REQ-036`.
- **`REQ-041` (Evento) — Cierre de Sesión de Revelado y transición atómica de Rollos/Placas (`INV-02`):**
  **When** se completa y guarda una Sesión de Revelado (tanto al finalizar el temporizador como en modo manual), **the system shall** registrar las observaciones de resultado del negativo, marcar la sesión como `Completada` y transicionar atómicamente todos los Rollos/Placas incluidos de `Expuesto (Por revelar)` a `Revelado`.

---

### Módulo 7: Portabilidad, Respaldo y Restauración Offline (JSON)

- **`REQ-042` (Evento) — Exportación completa de respaldo JSON (`INV-09`):**
  **When** el usuario solicita exportar un respaldo, **the system shall** generar y descargar un archivo `.json` que incluya la versión de esquema, fecha/hora de exportación en ISO 8601, secuencias activas de consecutivos de códigos y el `100 %` de las entidades locales (catálogos, equipo, kits, rollos/placas, sesiones, exposiciones y revelados, incluyendo registros archivados y anulados).
- **`REQ-043` (Evento) — Validación previa y restauración atómica con confirmación (`INV-09`):**
  **When** el usuario selecciona un archivo `.json` para importar, **the system shall** validar su estructura, versión de esquema soportada, unicidad de identificadores/códigos e integridad referencial completa; si la validación es exitosa, presentar un resumen cuantitativo de los datos a restaurar, exigir confirmación explícita de reemplazo total y, solo tras confirmarla, reemplazar atómicamente todos los datos locales.
- **`REQ-044` (Excepción) — Rechazo seguro de respaldos inválidos o corruptos (`INV-09`):**
  **If** el archivo JSON seleccionado es sintácticamente inválido, corresponde a una versión de esquema no soportada, contiene referencias rotas o viola invariantes críticos (códigos de rollo duplicados, ciclos de estado inválidos o kits con montura incompatible), **then the system shall** rechazar la importación mostrando la lista de errores detectados y garantizar que los datos locales existentes permanezcan `100 %` inalterados.

---

## 3. Criterios de Aceptación (`AC-XXX.Y` — `Given / When / Then`)

### Módulo 1: Catálogos Maestros

- **`AC-001.1` *(Happy Path — REQ-001)*:**
  - **Given** que la aplicación se abre por primera vez con almacenamiento local vacío,
  - **When** finaliza la inicialización,
  - **Then** los catálogos de Formatos (incluyendo `35mm`, `120`, `Gran Formato` y `Digital`), Monturas, Tipos de Accesorios, Fabricantes, Tipos de Película, Procesos (`B&N`, `C-41`, `E-6`, `ECN-2`) y Fórmulas base están disponibles en estado `Activo`.
- **`AC-001.2` *(Caso Límite — REQ-001)*:**
  - **Given** que el usuario ya editó el nombre de una fórmula semilla y archivó un fabricante,
  - **When** recarga o reinicia la aplicación posteriormente,
  - **Then** el sistema no vuelve a duplicar los datos semilla ni revierte las ediciones o archivos del usuario.
- **`AC-002.1` *(Happy Path — REQ-002)*:**
  - **Given** que el usuario se encuentra en el catálogo de Formatos,
  - **When** crea un formato `6×12 Panorámico` en categoría `Formato Medio 120` con prefijo `120`, dimensiones `56×112 mm` y capacidad `6`,
  - **Then** el formato se guarda en estado `Activo` y queda disponible para asignarse a cuerpos analógicos.
- **`AC-002.2` *(Caso Límite — REQ-002)*:**
  - **Given** que ya existe el rollo emitido `4X5-2026-001` bajo el formato `4×5"`,
  - **When** el usuario edita el prefijo del formato `4×5"` a `45`,
  - **Then** el rollo existente conserva inmutable su código `4X5-2026-001` y los nuevos rollos/placas creados con ese formato usan el nuevo prefijo `45-2026-001`.
- **`AC-003.1` *(Caso Error — REQ-003)*:**
  - **Given** que existe una Montura activa llamada `Nikon F`,
  - **When** el usuario intenta crear otra Montura llamada `nikon f`,
  - **Then** el sistema rechaza el registro informando que el nombre ya existe en el catálogo activo.
- **`AC-004.1` *(Happy Path — REQ-004)*:**
  - **Given** que existen el Fabricante `Ilford` y el Proceso `B&N` activos,
  - **When** el usuario crea el Tipo de Película `Ilford Delta 3200` con ISO `3200`, proceso `B&N` y formatos `35mm` y `Formato Medio 120`,
  - **Then** el Tipo de Película queda disponible para alta de rollos en esas dos categorías.
- **`AC-004.2` *(Caso Error — REQ-004 / REQ-007)*:**
  - **Given** que el usuario crea un Tipo de Película,
  - **When** ingresa ISO `0` o intenta asociar un formato de categoría `Digital`,
  - **Then** el sistema rechaza la operación indicando los campos inválidos.
- **`AC-005.1` *(Happy Path — REQ-005)*:**
  - **Given** que existe el Proceso `B&N`,
  - **When** el usuario crea la fórmula casera `Caffenol-C-M` con ingredientes, dilución `1+0`, temperatura `20 °C` y 4 pasos (incluyendo agitación inicial `30 s`, cada `60 s` durante `10 s` en el paso de Revelado),
  - **Then** la fórmula se guarda y puede seleccionarse al iniciar una Sesión de Revelado.
- **`AC-005.2` *(Caso Error — REQ-005)*:**
  - **Given** que el usuario crea o edita una Fórmula de Revelado,
  - **When** intenta guardarla sin pasos o con un paso de duración `0` segundos,
  - **Then** el sistema bloquea el guardado exigiendo al menos 1 paso con duración mayor a `0`.
- **`AC-006.1` *(Happy Path — REQ-006)*:**
  - **Given** que la Montura `M42` está referenciada por un cuerpo existente,
  - **When** el usuario archiva la Montura `M42`,
  - **Then** `M42` deja de aparecer en el selector al crear un cuerpo o lente nuevo, sigue mostrándose en el cuerpo histórico y aparece al activar el filtro de archivados con opción de reactivarla.
- **`AC-006.2` *(Happy Path — REQ-006)*:**
  - **Given** que la Montura `M42` está en estado `Archivado`,
  - **When** el usuario ejecuta la acción `Reactivar`,
  - **Then** su estado vuelve a `Activo` y reaparece en los selectores de creación nueva.
- **`AC-007.1` *(Caso Error — REQ-007)*:**
  - **Given** cualquier entidad de Catálogo Maestro en estado `Activo` o `Archivado`,
  - **When** se inspeccionan las acciones disponibles o se intenta invocar un borrado físico,
  - **Then** no existe operación de eliminación física y el registro permanece íntegro en el almacenamiento local.
- **`AC-045.1` *(Happy Path — REQ-045)*:**
  - **Given** que el usuario se encuentra en la pestaña `Proveedores` dentro del módulo de **Catálogos**,
  - **When** crea un proveedor `Foto Regis` con categorías `Equipo` y `Película`, contacto `ventas@ejemplo.test`, dirección `CDMX`, sitio web `fotoregis.example` y notas `Entrega local`,
  - **Then** el proveedor se persiste en IndexedDB en estado `Activo` y aparece en el listado filtrable por texto y categoría.
- **`AC-045.2` *(Caso Error — REQ-045)*:**
  - **Given** que existe un proveedor activo llamado `Foto Regis`,
  - **When** el usuario intenta crear o reactivar otro proveedor llamado `foto regis` o guarda un proveedor con nombre vacío o categoría no permitida,
  - **Then** el sistema rechaza la operación informando el error de validación y conserva intacto el estado previo.
- **`AC-045.3` *(Happy Path — REQ-045 / REQ-006 / REQ-007)*:**
  - **Given** que existe el proveedor activo `Lab Analógico Centro`,
  - **When** el usuario lo archiva y posteriormente activa el filtro `Archivados` y ejecuta `Reactivar`,
  - **Then** no existe acción de borrado físico, el proveedor cambia a `Archivado`, luego vuelve a `Activo` y sus datos permanecen íntegros.
- **`AC-045.4` *(Caso Límite — REQ-045 / REQ-042 / REQ-043)*:**
  - **Given** que existen proveedores activos y archivados locales, y además un archivo de respaldo previo en `schemaVersion: 1` sin colección `suppliers`,
  - **When** el usuario exporta un respaldo JSON actual o importa el respaldo `v1` válido tras confirmar,
  - **Then** la exportación genera `schemaVersion: 2` incluyendo el `100 %` de los proveedores, y la importación del respaldo `v1` se restaura atómicamente normalizando `suppliers: []` sin fallar.

### Módulo 2: Inventario de Equipo Propio

- **`AC-008.1` *(Happy Path — REQ-008 / REQ-009)*:**
  - **Given** que existen la Montura `Nikon F` y el Formato `35mm Full Frame (24×36)`,
  - **When** el usuario registra el Cuerpo `Nikon FM2n`, tipo `SLR`, tecnología `Analógica`, formato `35mm Full Frame`, `aceptaLentesIntercambiables = true` y Montura `Nikon F`,
  - **Then** el Cuerpo se guarda en estado `Activo` y queda disponible para formar Kits analógicos.
- **`AC-008.2` *(Caso Error — REQ-008)*:**
  - **Given** que el usuario registra un Cuerpo con tecnología `Analógica`,
  - **When** intenta asignarle el formato `Digital APS-C`,
  - **Then** el sistema rechaza la selección indicando incompatibilidad entre tecnología del cuerpo y categoría del formato.
- **`AC-009.1` *(Happy Path — REQ-009)*:**
  - **Given** que el usuario registra una cámara compacta `Olympus XA` con `aceptaLentesIntercambiables = false`,
  - **When** ingresa lente fijo `35 mm` y apertura máxima `f/2.8`,
  - **Then** el sistema guarda el Cuerpo sin solicitar Montura externa.
- **`AC-009.2` *(Caso Error — REQ-009)*:**
  - **Given** que el usuario registra un Cuerpo con `aceptaLentesIntercambiables = true`,
  - **When** intenta guardarlo sin seleccionar una Montura,
  - **Then** el sistema rechaza el guardado exigiendo una Montura obligatoria.
- **`AC-010.1` *(Caso Error — REQ-010)*:**
  - **Given** que el Cuerpo `Nikon FM2n` ya pertenece a un Kit registrado,
  - **When** el usuario intenta cambiar su Montura de `Nikon F` a `Canon FD` o su tecnología a `Digital`,
  - **Then** el sistema bloquea la edición estructural mostrando que el Cuerpo ya está en uso en Kits/Sesiones.
- **`AC-010.2` *(Happy Path — REQ-010)*:**
  - **Given** que el Cuerpo `Nikon FM2n` ya pertenece a un Kit con sesiones pasadas,
  - **When** el usuario actualiza únicamente su apodo y notas,
  - **Then** el sistema guarda los cambios descriptivos sin afectar la integridad del Kit ni de las sesiones.
- **`AC-010.3` *(Caso Error — REQ-010)*:**
  - **Given** que el Lente `Nikkor 50mm f/1.4` ya pertenece a un Kit o Exposición,
  - **When** el usuario intenta modificar su Montura,
  - **Then** el sistema bloquea el cambio para preservar la coherencia histórica y de Kits.
- **`AC-011.1` *(Happy Path — REQ-011)*:**
  - **Given** que existe la Montura `Canon EF` activa,
  - **When** el usuario crea un lente zoom `Canon 24-70mm f/2.8` con focal `24` a `70 mm`, apertura máxima `2.8`, enfoque `AF` y Montura `Canon EF`,
  - **Then** el Lente se guarda en estado `Activo`.
- **`AC-011.2` *(Caso Error — REQ-011)*:**
  - **Given** que el usuario crea un lente zoom,
  - **When** ingresa `focalMin = 70` y `focalMax = 24`,
  - **Then** el sistema rechaza el guardado exigiendo `focalMin <= focalMax`.
- **`AC-012.1` *(Happy Path — REQ-012)*:**
  - **Given** que existen los Cuerpos `Hasselblad 500C/M` y `Nikon FM2n` y el Tipo de Accesorio `Respaldos/Magazines`,
  - **When** el usuario crea el Accesorio `Magazine A12` marcando como compatible únicamente a `Hasselblad 500C/M`,
  - **Then** el Accesorio se guarda asociado exclusivamente a ese Cuerpo.
- **`AC-013.1` *(Happy Path — REQ-013)*:**
  - **Given** que el Lente `Nikkor 28mm f/2.8` está en estado `Activo`,
  - **When** el usuario lo archiva y luego activa el filtro `Archivados` y ejecuta `Reactivar`,
  - **Then** primero desaparece de los selectores de nuevos Kits (manteniéndose en sesiones históricas) y tras reactivarse vuelve a estar seleccionable.

### Módulo 3: Gestión de Kits

- **`AC-014.1` *(Happy Path — REQ-014 / REQ-015)*:**
  - **Given** que `Nikon FM2n` tiene Montura `Nikon F` y existen dos lentes `Nikon F` (`50mm` y `28mm`) más un accesorio `Flash SB-15` compatible con `Nikon FM2n`,
  - **When** el usuario crea el Kit `Calle 35mm` seleccionando `Nikon FM2n`, `50mm` como lente por defecto, `28mm` como lente adicional y `Flash SB-15`,
  - **Then** el Kit se guarda en estado `Activo`.
- **`AC-015.1` *(Caso Error — REQ-015 / REQ-016)*:**
  - **Given** que `Nikon FM2n` tiene Montura `Nikon F` y el Lente `Canon FD 50mm` tiene Montura `Canon FD`,
  - **When** el usuario intenta agregar `Canon FD 50mm` a un Kit con `Nikon FM2n`,
  - **Then** el sistema rechaza la operación indicando incompatibilidad de montura (`INV-04`).
- **`AC-015.2` *(Caso Error — REQ-015)*:**
  - **Given** que el Cuerpo `Olympus XA` es de lente fijo (`aceptaLentesIntercambiables = false`),
  - **When** el usuario intenta crear un Kit agregándole un lente externo,
  - **Then** el sistema impide asignar lentes externos y permite guardar el Kit únicamente con el Cuerpo y accesorios compatibles.
- **`AC-015.3` *(Caso Error — REQ-015)*:**
  - **Given** que `Nikon FM2n` acepta lentes intercambiables,
  - **When** el usuario intenta guardar un Kit sin asignar ningún lente o sin designar un Lente por defecto,
  - **Then** el sistema rechaza el guardado exigiendo al menos 1 lente y 1 lente por defecto.
- **`AC-016.1` *(Caso Error — REQ-016)*:**
  - **Given** que el Accesorio `Magazine A12` solo es compatible con `Hasselblad 500C/M`,
  - **When** el usuario intenta incluir `Magazine A12` en un Kit con `Nikon FM2n`,
  - **Then** el sistema rechaza la operación indicando que el accesorio no es compatible con el Cuerpo seleccionado (`INV-04`).
- **`AC-017.1` *(Caso Error — REQ-017)*:**
  - **Given** que el Kit `Calle 35mm` tiene una sesión `En curso` donde el fotograma `#1` usó el lente adicional `28mm`,
  - **When** el usuario edita el Kit e intenta retirar el lente `28mm` o cambiar el Cuerpo,
  - **Then** el sistema bloquea ambos cambios mientras el lente esté referenciado por la sesión activa / el Kit tenga sesiones asociadas.
- **`AC-017.2` *(Happy Path — REQ-017)*:**
  - **Given** que el Kit `Calle 35mm` tiene una sesión `Finalizada` en el pasado,
  - **When** el usuario agrega un nuevo lente compatible `105mm` al Kit,
  - **Then** el nuevo lente queda disponible para futuras sesiones sin alterar los registros de la sesión finalizada.
- **`AC-018.1` *(Happy Path — REQ-018)*:**
  - **Given** que el usuario está en el flujo de iniciar una nueva Sesión,
  - **When** elige crear un Kit al vuelo con un Cuerpo y lente compatible,
  - **Then** el Kit se valida bajo `INV-04`, se persiste en el inventario de Kits y queda seleccionado automáticamente en la Sesión en creación.

### Módulo 4: Rollos y Placas

- **`AC-019.1` *(Happy Path — REQ-019 / REQ-020)*:**
  - **Given** que no existen rollos previos de `35mm` en el año `2026`,
  - **When** el usuario crea un Rollo de `Kodak Tri-X 400` en formato `35mm` con `36` exposiciones esperadas,
  - **Then** el sistema asigna automáticamente el código `35-2026-001`, modalidad `Rollo`, ISO efectivo `400` y estado `En Stock`.
- **`AC-019.2` *(Happy Path — REQ-019 / REQ-020)*:**
  - **Given** que el usuario da de alta una placa de `Ilford FP4 Plus 125` en formato `4×5"` con etiqueta de chasis `Chasis #3 - Lado A`,
  - **When** confirma el alta,
  - **Then** el sistema asigna el código `4X5-2026-001`, modalidad `Placa/Chasis`, fuerza `exposicionesEsperadas = 1` y estado `En Stock`.
- **`AC-020.1` *(Caso Límite — REQ-020)*:**
  - **Given** que ya existen `35-2026-001` (archivado) y `35-2026-002` (en stock), y ningún rollo `120` en `2026`,
  - **When** el usuario crea un nuevo rollo `35mm` y luego un rollo `120` en `2026`,
  - **Then** el rollo `35mm` recibe `35-2026-003` (sin reutilizar `001`) y el rollo `120` recibe `120-2026-001` (secuencia independiente por prefijo y año).
- **`AC-020.2` *(Caso Límite — REQ-020)*:**
  - **Given** que el consecutivo actual de `(35, 2026)` es `999`,
  - **When** el usuario crea un nuevo rollo `35mm` en `2026`,
  - **Then** el sistema asigna el código `35-2026-1000` sin truncar dígitos.
- **`AC-021.1` *(Caso Error — REQ-021)*:**
  - **Given** que el rollo `35-2026-002` está en estado `Expuesto (Por revelar)`,
  - **When** se intenta transicionarlo nuevamente a `En Stock`, `Cargado` o directamente a `Archivado`,
  - **Then** el sistema rechaza la transición por violar la máquina de estados (`INV-02`).
- **`AC-022.1` *(Caso Error — REQ-022)*:**
  - **Given** que el rollo `35-2026-002` ya está en estado `Cargado` en la Sesión A,
  - **When** el usuario intenta iniciar la Sesión B usando `35-2026-002`,
  - **Then** el sistema no lo ofrece como disponible y rechaza la vinculación preservando la relación `1:1`.
- **`AC-023.1` *(Happy Path — REQ-023)*:**
  - **Given** que el rollo `35-2026-004` está en estado `En Stock` y se veló accidentalmente,
  - **When** el usuario ejecuta `Archivar` con motivo `Velado al abrir empaque`,
  - **Then** el rollo pasa a `Archivado` con el motivo registrado, no puede cargarse en sesiones, no puede reactivarse y su código `35-2026-004` nunca se reutiliza.
- **`AC-023.2` *(Happy Path — REQ-023)*:**
  - **Given** que el rollo `35-2026-001` está en estado `Revelado`,
  - **When** el usuario ejecuta `Archivar`,
  - **Then** su estado pasa a `Archivado` manteniendo visibles su sesión y su registro de revelado.
- **`AC-024.1` *(Happy Path — REQ-024)*:**
  - **Given** que existen rollos en distintos estados (`En Stock`, `Cargado`, `Expuesto (Por revelar)`, `Revelado`, `Archivado`),
  - **When** el usuario filtra por código `120-2026` o por estado `En Stock`,
  - **Then** el sistema muestra únicamente los rollos coincidentes junto con sus vínculos a sesión y revelado cuando existan.

### Módulo 5: Sesiones Fotográficas y Exposiciones

- **`AC-025.1` *(Happy Path — REQ-025)*:**
  - **Given** que existen 2 sesiones `En curso`, 3 `Finalizadas` y 1 `Archivada`,
  - **When** el usuario abre la aplicación,
  - **Then** aterriza directamente en la vista de **Sesiones**, con las 2 sesiones `En curso` en primer lugar, seguidas de las 3 `Finalizadas` más recientes, y la `Archivada` oculta hasta activar el filtro de archivadas.
- **`AC-026.1` *(Happy Path — REQ-026)*:**
  - **Given** que existe un Kit con `Hasselblad 500C/M` (formato compatible `6×6`, categoría `Formato Medio 120`, capacidad estándar `12`) y un rollo `120-2026-001` en estado `En Stock`,
  - **When** el usuario inicia una Sesión Analógica con ese Kit y ese rollo,
  - **Then** el sistema sugiere `12` exposiciones esperadas, crea la sesión en estado `En curso` y cambia atómicamente `120-2026-001` a `Cargado`.
- **`AC-026.2` *(Caso Error — REQ-026 / REQ-022)*:**
  - **Given** que el Kit tiene un Cuerpo `35mm` y el rollo `120-2026-001` es categoría `Formato Medio 120`,
  - **When** se intenta iniciar una Sesión Analógica vinculando `120-2026-001` con ese Kit,
  - **Then** el sistema rechaza la operación por incompatibilidad de formato entre Cuerpo y Rollo.
- **`AC-027.1` *(Happy Path — REQ-027)*:**
  - **Given** que existe un Kit con un Cuerpo `Digital` (`Fujifilm X-T5`),
  - **When** el usuario inicia una Sesión con ese Kit,
  - **Then** la sesión se crea en estado `En curso` y tipo `Digital` sin solicitar Rollo/Placa, permite agregar más de 100 exposiciones sin tope y nunca aparece en el módulo de Revelado (`INV-06`).
- **`AC-027.2` *(Caso Error — REQ-027)*:**
  - **Given** un Kit cuyo Cuerpo es `Digital`,
  - **When** se intenta crear la sesión enviando un `rolloPlacaId`,
  - **Then** el sistema rechaza la operación indicando que las sesiones digitales no admiten película.
- **`AC-028.1` *(Happy Path — REQ-028)*:**
  - **Given** que el Cuerpo `Hasselblad 500C/M` ya tiene una Sesión Analógica `En curso` con `120-2026-001` (respaldo A12 #1),
  - **When** el usuario inicia una segunda Sesión Analógica simultánea con el mismo Cuerpo/Kit usando el rollo `120-2026-002` en estado `En Stock` (respaldo A12 #2),
  - **Then** ambas sesiones coexisten en estado `En curso` y ambos rollos quedan en estado `Cargado`, cada uno vinculado `1:1` a su sesión.
- **`AC-029.1` *(Happy Path — REQ-029)*:**
  - **Given** que una Sesión Analógica `En curso` usa el Kit `Calle 35mm` (lente por defecto `50mm`, adicional `28mm`) y un rollo con ISO efectivo `400`,
  - **When** el usuario agrega una Exposición llenando solo velocidad `1/250` y apertura `f/5.6` (dejando filtro y notas vacíos),
  - **Then** la exposición se guarda como fotograma `#1` en estado `Activa` con fecha/hora actual, ASA `400` y lente `50mm` asignados automáticamente.
- **`AC-029.2` *(Happy Path — REQ-029)*:**
  - **Given** que una Sesión `En curso` usa una cámara `Point & Shoot` de lente fijo (`Olympus XA`),
  - **When** el usuario agrega una Exposición dejando velocidad y apertura vacías y escribiendo solo una nota `Retrato ventana`,
  - **Then** el sistema guarda la exposición con el lente integrado de `Olympus XA` sin exigir velocidad ni apertura.
- **`AC-030.1` *(Caso Error — REQ-030)*:**
  - **Given** que el Kit de la sesión contiene únicamente `50mm` y `28mm`,
  - **When** se intenta registrar una exposición asignando un lente `135mm` que existe en el inventario pero no pertenece al Kit,
  - **Then** el sistema rechaza la operación (`INV-05`).
- **`AC-030.2` *(Caso Error — REQ-030 / INV-03)*:**
  - **Given** que una Sesión Analógica usa la placa de Gran Formato `4X5-2026-001` y ya tiene `1` exposición `Activa`,
  - **When** el usuario intenta registrar una segunda exposición,
  - **Then** el sistema bloquea la acción indicando que una placa de Gran Formato admite máximo `1` exposición activa.
- **`AC-030.3` *(Caso Límite — REQ-030)*:**
  - **Given** que una Sesión Analógica usa un rollo `35mm` con `exposicionesEsperadas = 36` y ya tiene `36` exposiciones activas,
  - **When** el usuario agrega el fotograma `#37`,
  - **Then** el sistema muestra una advertencia visual de que se superó la capacidad esperada, pero permite guardar el fotograma `#37`.
- **`AC-031.1` *(Happy Path — REQ-031)*:**
  - **Given** que una sesión tiene los fotogramas `#1`, `#2` y `#3` activos,
  - **When** el usuario marca el fotograma `#2` como `Anulada`,
  - **Then** el fotograma `#2` permanece visible en el historial con estado `Anulada` (sin borrado físico), `#3` conserva su número `#3` y el contador de exposiciones activas pasa a `2`.
- **`AC-031.2` *(Caso Límite — REQ-031 / REQ-030)*:**
  - **Given** una sesión de Gran Formato `En curso` cuya exposición `#1` fue marcada `Anulada`,
  - **When** el usuario registra una nueva exposición de reemplazo,
  - **Then** el sistema permite registrar el fotograma `#2` como la única exposición `Activa` de la placa.
- **`AC-032.1` *(Happy Path — REQ-032)*:**
  - **Given** que una Sesión Analógica está `En curso` con el rollo `35-2026-001` en estado `Cargado`,
  - **When** el usuario finaliza la sesión,
  - **Then** la sesión pasa a `Finalizada` con fecha/hora de cierre y `35-2026-001` cambia atómicamente a `Expuesto (Por revelar)`, apareciendo de inmediato en la cola de Revelado.
- **`AC-032.2` *(Caso Límite — REQ-032)*:**
  - **Given** que una Sesión Analógica está `En curso` con `0` exposiciones registradas,
  - **When** el usuario la finaliza,
  - **Then** el sistema permite cerrarla, registra la fecha de cierre y pasa su rollo a `Expuesto (Por revelar)`.
- **`AC-033.1` *(Happy Path — REQ-033)*:**
  - **Given** que una sesión `Finalizada` ya fue revelada,
  - **When** el usuario la archiva,
  - **Then** la sesión pasa a estado `Archivada`, se oculta de la lista principal por defecto, conserva sus exposiciones y el rollo mantiene su estado `Revelado`.

### Módulo 6: Revelado Casero y Temporizador Interactivo

- **`AC-034.1` *(Happy Path — REQ-034)*:**
  - **Given** que existen un rollo `35-2026-001` en `Expuesto (Por revelar)`, un rollo `120-2026-001` en `Cargado` y una sesión `Digital` finalizada,
  - **When** el usuario abre la cola de Revelado,
  - **Then** únicamente `35-2026-001` aparece en la cola de pendientes.
- **`AC-035.1` *(Happy Path — REQ-035)*:**
  - **Given** que `35-2026-001` (35mm, B&N) y `120-2026-002` (120, B&N) están en estado `Expuesto (Por revelar)`,
  - **When** el usuario crea una Sesión de Revelado seleccionando ambos rollos, el Proceso `B&N`, la fórmula `Kodak D-76` (`1+1`, `20 °C`, push `+1`) y ajusta la duración del paso de Revelado,
  - **Then** el sistema crea la tanda con ambos formatos combinados y la secuencia de pasos personalizada.
- **`AC-036.1` *(Caso Límite — REQ-036)*:**
  - **Given** que `35-2026-005` es película `E-6` en estado `Expuesto (Por revelar)`,
  - **When** el usuario lo selecciona en una tanda con Proceso `C-41`,
  - **Then** el sistema despliega una advertencia explícita de proceso cruzado (`E-6` en `C-41`) y permite continuar únicamente tras confirmación del usuario.
- **`AC-036.2` *(Caso Error — REQ-036)*:**
  - **Given** que `35-2026-001` ya está incluido en una Sesión de Revelado en estado `En curso`,
  - **When** se intenta incluir `35-2026-001` en una segunda Sesión de Revelado simultánea,
  - **Then** el sistema rechaza la operación indicando que el rollo ya tiene un revelado activo.
- **`AC-037.1` *(Happy Path — REQ-037)*:**
  - **Given** que una Sesión de Revelado inicia el paso `Revelado` con duración planificada de `600 s` en el instante `T0`,
  - **When** el usuario pausa en `T0 + 120 s`, espera `30 s` en pausa, reanuda en `T0 + 150 s` y avanza al siguiente paso en `T0 + 630 s`,
  - **Then** el sistema calcula exactamente `600 s` de duración real ejecutada (excluyendo los `30 s` de pausa) y avanza al siguiente paso registrando planificado `600 s` / real `600 s`.
- **`AC-037.2` *(Caso Límite — REQ-037 / INV-08)*:**
  - **Given** que el temporizador inicia un paso de `300 s` en `T0` y la pestaña móvil pasa a segundo plano o se bloquea la pantalla durante `185 s`,
  - **When** la pestaña vuelve a primer plano en `T0 + 185 s`,
  - **Then** el temporizador muestra inmediatamente `115 s` restantes (`185 s` transcurridos) con deriva `≤ 1 s`.
- **`AC-038.1` *(Happy Path — REQ-038)*:**
  - **Given** que el paso activo tiene `agitacionInicialSeg = 30`, `intervaloAgitacionSeg = 60` y `duracionAgitacionSeg = 10`, con sonido activado,
  - **When** el tiempo transcurrido alcanza `0 s` y luego `60 s`,
  - **Then** el sistema muestra el indicador visual de `Agitar ahora`, emite el aviso sonoro (y vibración si el dispositivo la soporta) y al pulsar `Silenciar` detiene inmediatamente futuras señales sonoras manteniendo el indicador visual.
- **`AC-039.1` *(Caso Límite — REQ-039)*:**
  - **Given** que una Sesión de Revelado está `En curso` en el paso 2 (`Revelado`) con `90 s` transcurridos,
  - **When** el usuario recarga o cierra y reabre la aplicación `45 s` después,
  - **Then** el sistema recupera automáticamente la sesión activa en el paso 2 mostrando `135 s` transcurridos reales sin perder el registro del paso 1.
- **`AC-040.1` *(Happy Path — REQ-040 / REQ-041)*:**
  - **Given** que la placa `4X5-2026-001` está en estado `Expuesto (Por revelar)`,
  - **When** el usuario registra un revelado en modo `Manual` ingresando tiempos reales por paso y notas `Densidad correcta`,
  - **Then** la Sesión de Revelado se guarda en estado `Completada` y `4X5-2026-001` transiciona automáticamente a `Revelado`.
- **`AC-041.1` *(Happy Path — REQ-041)*:**
  - **Given** que una Sesión de Revelado por temporizador incluye `35-2026-001` y `120-2026-002`,
  - **When** el usuario completa el último paso y guarda el revelado con sus observaciones,
  - **Then** la sesión pasa a `Completada` y tanto `35-2026-001` como `120-2026-002` transicionan atómicamente a `Revelado` y salen de la cola de pendientes.

### Módulo 7: Respaldo y Restauración JSON

- **`AC-042.1` *(Happy Path — REQ-042)*:**
  - **Given** que existen catálogos, equipo (incluyendo 1 cuerpo archivado), kits, rollos, sesiones, exposiciones (incluyendo 1 anulada) y revelados,
  - **When** el usuario ejecuta `Exportar respaldo JSON`,
  - **Then** el sistema descarga un archivo `.json` válido que contiene la versión de esquema, marca temporal ISO 8601, secuencias de consecutivos y el `100 %` de los registros activos, archivados y anulados.
- **`AC-043.1` *(Happy Path — REQ-043)*:**
  - **Given** que el usuario carga un archivo `.json` de respaldo válido en un dispositivo destino,
  - **When** el sistema muestra el resumen de entidades a restaurar y el usuario confirma explícitamente el reemplazo,
  - **Then** toda la base local se reemplaza atómicamente por el contenido del respaldo, preservando intactos los consecutivos de códigos de rollo para nuevas altas.
- **`AC-043.2` *(Caso Límite — REQ-043)*:**
  - **Given** que el usuario carga un archivo `.json` válido y el sistema solicita confirmación,
  - **When** el usuario cancela la confirmación,
  - **Then** los datos locales previos permanecen completamente intactos.
- **`AC-044.1` *(Caso Error — REQ-044)*:**
  - **Given** que existen datos locales válidos y el usuario intenta importar un archivo `.json` con sintaxis corrupta o con una Exposición que referencia un `lenteId` inexistente o un código de rollo duplicado,
  - **When** se ejecuta la validación previa,
  - **Then** el sistema rechaza la importación mostrando el detalle de los errores y conserva el `100 %` de los datos locales sin modificación alguna.

---

## 4. Requisitos No Funcionales (`NFR-XXX`)

| ID | Categoría | Requisito Verificable |
| :--- | :--- | :--- |
| **`NFR-001`** | **Disponibilidad Offline** | Tras la primera carga, el `100 %` de las operaciones de los Módulos 1 a 7 deben funcionar sin conexión a internet (`0` llamadas de red requeridas y `0` errores de funcionalidad en modo offline/PWA). |
| **`NFR-002`** | **Rendimiento Local** | Las operaciones de consulta, búsqueda, filtrado y registro de exposiciones deben completarse en `≤ 150 ms` (p95) sobre un conjunto de datos de al menos `1,000` sesiones, `20,000` exposiciones, `500` rollos/placas y `200` artículos de equipo. |
| **`NFR-003`** | **Precisión del Temporizador (`INV-08`)** | El cálculo de tiempo transcurrido y restante del temporizador de revelado debe mantener una deriva `≤ 1,000 ms` (`1 s`) respecto al reloj del sistema incluso después de suspensión de pestaña o bloqueo de pantalla de hasta `60 min`, con refresco visual de al menos cada `250 ms` en pantalla activa. |
| **`NFR-004`** | **Diseño Responsive y Ergonomía Táctil** | La interfaz debe ser `100 %` operativa sin desbordamiento horizontal (`0 px` de scroll horizontal no deseado) desde `360 px` (móvil vertical) hasta `1920 px+` (escritorio, layout optimizado desde `≥ 1024 px`), garantizando áreas táctiles de al menos `44 × 44 px` en controles principales de toma y temporizador. |
| **`NFR-005`** | **Atomicidad e Integridad de Datos** | Toda operación compuesta (inicio/cierre de sesión analógica con cambio de estado de rollo, cierre de sesión de revelado con transición masiva de rollos e importación completa JSON) debe garantizar atomicidad (`0` estados parcialmente aplicados ante errores o cierres abruptos). |
| **`NFR-006`** | **Privacidad y Almacenamiento Local** | El `100 %` de los datos permanece exclusivamente en el dispositivo local del usuario; `0` envío de telemetría, `0` sincronización automática externa y `0` cuentas o autenticación en v1.0. |
| **`NFR-007`** | **Rendimiento de Respaldo JSON** | La exportación y la importación completa (con validación estructural y referencial) de una base de `1,000` sesiones y `20,000` exposiciones debe ejecutarse en `≤ 3,000 ms` en escritorio y `≤ 5,000 ms` en móvil moderno. |
| **`NFR-008`** | **Idioma y Accesibilidad Visual** | El `100 %` de la interfaz, etiquetas y mensajes de validación debe presentarse en español; la legibilidad debe cumplir contraste mínimo `4.5:1` en texto normal y `3:1` en texto grande e indicadores activos del temporizador (WCAG 2.1 nivel AA). |
| **`NFR-009`** | **Consistencia Temporal y Portabilidad** | Todas las fechas/horas persistidas y exportadas en JSON deben utilizar formato estándar ISO 8601 (UTC o con desplazamiento explícito) para evitar corrupción temporal al trasladar respaldos entre dispositivos con distinta configuración regional. |

---

## 5. Matriz de Exclusiones MVP (v1.0 — Prohibido Implementar)

Ningún agente ni tarea de diseño o implementación en v1.0 debe incorporar las siguientes capacidades:

| ID | Capacidad Excluida en v1.0 | Límite Observado en v1.0 | Versión Sugerida |
| :--- | :--- | :--- | :--- |
| **`EXC-001`** | **Sincronización en la nube, backend remoto y cuentas multiusuario** | Uso estrictamente individual, `100 %` offline y portabilidad manual vía JSON (`REQ-042`–`REQ-044`). | v2.0+ |
| **`EXC-002`** | **Control de lotes, stock o agotamiento acumulado de química preparada** | Las sesiones de revelado registran fórmula, dilución y notas de preparación por tanda sin rastrear capacidad restante por botella. | v2.0 |
| **`EXC-003`** | **Subida o almacenamiento de imágenes escaneadas, fotos de equipo u hojas de contacto** | No se almacenan archivos de imagen ni binarios multimedia; toda bitácora es estructurada y textual. | v2.0 |
| **`EXC-004`** | **Fotómetro integrado por cámara del móvil y cálculo automático de fallo de reciprocidad** | Los valores de exposición (ASA, velocidad, apertura, compensación) son ingresados manualmente por el fotógrafo. | v2.0+ |
| **`EXC-005`** | **Valuación económica, control de gastos/precios y alertas de caducidad de película** | No existen campos monetarios, reportes financieros ni vencimientos/alertas de expiración de rollos. | v2.0+ |
| **`EXC-006`** | **Geoposicionamiento GPS automático por fotograma** | La ubicación o contexto de sesión/toma se registra únicamente como texto libre opcional sin permisos de geolocalización. | v2.0+ |
| **`EXC-007`** | **Adaptadores de montura y excepciones a la validación estricta de Kits** | Los Kits exigen coincidencia exacta de montura Cuerpo-Lente y compatibilidad explícita Cuerpo-Accesorio sin excepciones (`INV-04`). | v2.0+ |
