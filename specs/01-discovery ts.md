# Camera Studio — Discovery y Definición del Dominio (Fase 1 SDD)

- **Proyecto:** Camera Studio
- **Versión objetivo:** v1.0 (MVP)
- **Estado:** Aprobado

---

## 1. Propósito, Actores y Modo de Uso

### 1.1 Propósito Central
**Camera Studio** es una aplicación personal para gestionar el inventario de una colección fotográfica propia (cuerpos/cámaras, lentes, accesorios y película), organizar combinaciones reutilizables de equipo (**Kits**), llevar la bitácora operativa de **Sesiones Fotográficas** (analógicas y digitales, incluyendo las condiciones de cada exposición/fotograma) y conducir y registrar el proceso de **Revelado Casero** de negativos con un temporizador interactivo.

La vista y prioridad operativa principal de la aplicación son las **Sesiones**; el inventario de equipo, películas, fórmulas y configuraciones actúan como catálogos maestros de soporte.

### 1.2 Perfil de Usuario (Actor Único en v1.0)
- **Fotógrafo / Coleccionista individual:** Gestiona su propia colección de equipo analógico y digital, planifica y registra sus sesiones en campo (desde el móvil o laptop) y ejecuta y documenta sus revelados caseros. No existen cuentas, autenticación ni roles multiusuario en la v1.0.

### 1.3 Modo de Uso y Operación Offline
- **Offline-first y multi-dispositivo (sin sincronización automática):** Debe funcionar 100% sin conexión a internet tanto en **laptop (escritorio)** como en **teléfono móvil (diseño responsive/PWA)** con persistencia local en el dispositivo.
- **Portabilidad y resguardo manual:** Incluye exportación e importación manual de respaldos completos en formato **JSON** para resguardar la información o trasladarla entre laptop y móvil.

---

## 2. Taxonomía del Dominio

### 2.1 Catálogos Maestros Precargados (Editables y Extensibles)
La aplicación inicia precargada con datos semilla comunes del mundo fotográfico, permitiendo al usuario agregar nuevos registros y archivar los existentes:

1. **Formatos de Negativo / Sensor**
   - *Atributos clave:* Nombre, categoría (35mm, Formato Medio 120, Gran Formato, Digital), prefijo de código para rollos/placas (ej. `35`, `120`, `4X5`, `5X7`, `8X10`), dimensiones de cuadro/sensor, capacidad estándar de exposiciones (opcional/referencial; 1 para placas de gran formato), estado (Activo / Archivado).
   - *Semilla inicial:* 35mm (Full Frame 24×36, Half-Frame 18×24, Panorámico), Formato Medio 120 (6×4.5, 6×6, 6×7, 6×8, 6×9, 6×17), Gran Formato (4×5", 5×7", 8×10"), Digital (Full Frame, APS-C, Micro Cuatro Tercios, Formato Medio Digital).
2. **Monturas de Lente**
   - *Atributos clave:* Nombre (ej. Nikon F, Canon FD, Canon EF, M42, Leica M, Pentax K, Hasselblad V, Mamiya RB/RZ, Copal/Lensboard), notas, estado (Activo / Archivado).
3. **Tipos de Accesorios**
   - *Atributos clave:* Nombre, descripción, estado (Activo / Archivado).
   - *Semilla inicial:* Prismas/Visores, Respaldos/Magazines de película, Motores/Winders, Flash, Brackets/Empuñaduras, Chasis/Portaplacas, Filtros, Disparadores/Cables.
4. **Fabricantes de Película**
   - *Atributos clave:* Nombre, país/notas opcionales, estado (Activo / Archivado).
   - *Semilla inicial:* Kodak, Ilford, Fujifilm, Foma, CineStill, Harman, Adox, Rollei, Lomography, Bergger.
5. **Tipos de Película**
   - *Atributos clave:* Nombre comercial, referencia a Fabricante, ISO/ASA nominal, tipo/proceso recomendado (B&N, C-41, E-6, ECN-2), formatos disponibles (35mm, 120, Gran Formato), notas, estado (Activo / Archivado).
   - *Semilla inicial:* Películas más comunes de 35mm, 120 y Gran Formato (ej. Kodak Tri-X 400, Portra 400, Gold 200, Ektar 100, Ilford HP5 Plus 400, FP4 Plus 125, Delta 100/400, Fomapan 100/400, Fujifilm Provia/Velvia/Superia, CineStill 800T, etc.).
6. **Procesos y Fórmulas de Revelado**
   - *Procesos:* B&N, C-41, E-6, ECN-2 (extensible).
   - *Fórmulas / Reveladores:* Nombre (ej. Kodak D-76, Rodinal, HC-110, XTOL, C-41 estándar, recetas caseras), proceso asociado, descripción de preparación/ingredientes (para recetas caseras o diluciones de trabajo), dilución base, temperatura objetivo, pasos sugeridos (nombre del paso, duración, pauta de agitación), estado (Activo / Archivado).

### 2.2 Inventario de Equipo Propio
1. **Cuerpos / Cámaras**
   - *Atributos clave:* Marca, modelo, apodo/identificador personal, número de serie (opcional), tipo de cámara (SLR, TLR, Snapshot/Point & Shoot, DSLR, Mirrorless, Rangefinder, Gran Formato/View Camera, etc.), tecnología (**Analógica** o **Digital**), formato(s) de negativo/sensor compatibles, indicador de lentes intercambiables:
     - Si acepta lentes intercambiables: referencia obligatoria a una **Montura**.
     - Si es de lente fijo: especificaciones del lente integrado (distancia focal y apertura máxima).
   - Notas, estado (Activo / Archivado).
2. **Lentes**
   - *Atributos clave:* Marca, modelo, distancia focal (fija o rango zoom, en mm), apertura máxima (y mínima opcional), referencia obligatoria a **Montura**, tipo de enfoque (Manual Focus / Autofocus), diámetro de filtro (opcional), notas, estado (Activo / Archivado).
3. **Accesorios**
   - *Atributos clave:* Nombre/modelo, referencia a **Tipo de Accesorio**, lista de **Cuerpos/Cámaras compatibles** (relación muchos a muchos; requerida para validación estricta en Kits), notas, estado (Activo / Archivado).

### 2.3 Entidades Operativas Principales
1. **Rollos / Placas (Chasis) de Película**
   - *Atributos clave:* ID interno técnico, **Código de identificación autogenerado** (formato `{PREFIJO_FORMATO}-{AÑO}-{CONSECUTIVO}`, ej. `35-2026-001`, `120-2026-001`, `4X5-2026-001`), referencia a **Tipo de Película**, referencia a **Formato de Negativo**, modalidad (`Rollo` o `Placa/Chasis`), exposiciones esperadas (1 para Placa/Chasis; configurable según rollo/formato para 35mm y 120), ISO/ASA efectivo planeado (box speed o push/pull), etiqueta/identificador de chasis (opcional en gran formato), estado del ciclo de vida, notas.
2. **Kits**
   - *Atributos clave:* Nombre del kit, referencia a **1 Cuerpo** (analógico o digital), si el cuerpo acepta lentes intercambiables: **1 Lente por defecto** y **0 o más Lentes adicionales del kit** (todos con la misma montura del cuerpo), **0 o más Accesorios** compatibles con ese cuerpo, notas, estado (Activo / Archivado).
3. **Sesiones Fotográficas (Entidad Central)**
   - *Atributos clave:* Título/descripción, fecha de inicio, fecha de cierre (cuando termina), tipo heredado del cuerpo del kit (**Analógica** o **Digital**), referencia a **1 Kit**, ubicación/contexto (texto libre opcional), notas generales, estado (En curso / Finalizada).
   - *Vínculo con película:*
     - En **Sesión Analógica**: referencia obligatoria **1 a 1** a un **Rollo o Placa/Chasis** (compatible con el formato del cuerpo del kit).
     - En **Sesión Digital**: **sin rollo ni revelado**.
4. **Exposiciones / Fotogramas**
   - *Atributos clave:* Referencia a la Sesión (y derivadamente al Kit y al Rollo/Placa si es analógica), número secuencial de fotograma, fecha y hora de toma, **Lente utilizado** (asignado automáticamente al lente por defecto del kit, con posibilidad de cambiarlo por otro lente incluido en el mismo kit), ASA/ISO efectivo, velocidad de obturación, apertura (f-stop), compensación de exposición / filtro / notas de la toma (texto libre).
5. **Sesiones de Revelado Casero**
   - *Atributos clave:* Fecha y hora de revelado, referencia a **1 o más Rollos/Placas** en estado `Expuesto (Por revelar)` revelados en la misma tanda/tanque, referencia a **Proceso** y **Fórmula/Revelador**, dilución utilizada, temperatura real, ajuste push/pull (en pasos), notas de preparación de química utilizada en esa tanda, lista ordenada de pasos ejecutados con tiempos planificados y reales (registrados con el temporizador interactivo) y observaciones de resultado del negativo.

---

## 3. Flujos Operativos Principales

### 3.1 Gestión de Catálogos y Colección
- El usuario consulta, filtra, crea y edita registros de cuerpos, lentes, accesorios, formatos, monturas, fabricantes, tipos de película y fórmulas de revelado.
- Para retirar equipo vendido, dañado o en desuso, el usuario utiliza la acción **Archivar**; los elementos archivados dejan de ofrecerse en selectores de creación nueva, pero siguen visibles en el historial de kits, sesiones y revelados pasados.

### 3.2 Inicio y Ejecución de Sesión Fotográfica
1. Desde la vista principal de **Sesiones**, el usuario inicia una nueva sesión.
2. Selecciona un **Kit** existente o crea un **Kit al vuelo** (con validación estricta de montura y accesorios compatibles).
3. Según el tipo de cuerpo del Kit:
   - **Si es Analógico:** Selecciona un **Rollo o Placa/Chasis** disponible (`En Stock`) compatible con el formato del cuerpo, o crea uno **al vuelo** (la app genera automáticamente su código `PREFIJO-AÑO-NNN`). Al confirmar la sesión, el rollo/placa pasa automáticamente a estado `Cargado`.
   - **Si es Digital:** Se crea la sesión directamente sin asignar rollo ni habilitar flujo de revelado.
4. **Registro diario de exposiciones:** Durante la sesión, el usuario agrega exposiciones/fotogramas registrando ASA, velocidad, apertura y notas. El lente se preselecciona con el **lente por defecto del kit**, permitiendo elegir otro lente perteneciente al mismo kit en cada fotograma.
5. **Cierre de sesión / terminado de rollo:** Al concluir la sesión, el usuario la marca como `Finalizada`. Si es analógica, el rollo/placa pasa automáticamente a estado `Expuesto (Por revelar)`, quedando listo en la cola de revelado.

### 3.3 Revelado Casero con Temporizador Interactivo
1. El usuario abre el módulo de **Revelado** y visualiza los rollos/placas pendientes en estado `Expuesto (Por revelar)`.
2. Crea una sesión de revelado seleccionando uno o varios rollos/placas compatibles para revelar juntos, eligiendo el proceso, la fórmula/revelador, dilución, temperatura, notas de preparación de química y secuencia de pasos (ej. Pre-lavado → Revelado → Paro → Fijado → Lavado → Humectante).
3. Ejecuta el **temporizador interactivo paso a paso** directamente en la app:
   - Muestra el paso activo, tiempo restante/transcurrido y recordatorios de agitación configurados en el paso.
   - Permite iniciar, pausar, reanudar, avanzar al siguiente paso y registrar los tiempos efectivamente ejecutados.
4. Al finalizar y guardar el revelado, todos los rollos/placas incluidos transicionan automáticamente a estado `Revelado` (y posteriormente el usuario puede marcarlos como `Archivado` cuando ya estén guardados en archivo físico).

### 3.4 Respaldo y Restauración Offline (JSON)
- **Exportar:** Genera y descarga un archivo `.json` con la versión del esquema y la totalidad de los catálogos, inventario, kits, sesiones, exposiciones y sesiones de revelado.
- **Importar:** Permite cargar un archivo `.json` de respaldo, valida su estructura e integridad antes de aplicar cambios y solicita confirmación explícita al usuario antes de restaurar/reemplazar los datos locales.

---

## 4. Reglas de Negocio, Cálculos Deterministas e Invariantes

1. **Generación de código de Rollo/Placa (`{PREFIJO}-{AÑO}-{NNN}`):**
   - El prefijo proviene del formato de negativo seleccionado (ej. `35`, `120`, `4X5`).
   - El año corresponde al año calendario de alta del rollo/placa (4 dígitos, ej. `2026`).
   - El consecutivo es un entero de al menos 3 dígitos rellenado con ceros a la izquierda (`001`, `002`, ..., `999`, `1000`), independiente por combinación `(PREFIJO, AÑO)` y estrictamente creciente (nunca se reutiliza un código aunque el rollo se archive).
2. **Ciclo de estados determinista del Rollo/Placa y relación 1:1 con Sesión:**
   - Estados válidos en orden estricto: `En Stock` → `Cargado` → `Expuesto (Por revelar)` → `Revelado` → `Archivado`.
   - Un rollo/placa en estado `En Stock` solo puede vincularse a **una única sesión analógica** (relación 1 a 1). No puede asignarse a dos sesiones simultáneas ni reutilizarse en otra sesión una vez expuesto.
   - Al iniciar una sesión analógica, el rollo/placa pasa a `Cargado`. Al cerrar la sesión, pasa a `Expuesto (Por revelar)`. Al completar una sesión de revelado que lo incluya, pasa a `Revelado`.
3. **Modelado de Gran Formato (Placas/Chasis):**
   - Cada placa/chasis de gran formato se registra como una unidad individual con su propio código autogenerado (ej. `4X5-2026-001`), relación 1:1 con su sesión y capacidad determinista de **1 exposición por placa**.
   - Varias placas en estado `Expuesto (Por revelar)` pueden agruparse en una misma sesión de revelado si comparten proceso/tanda.
4. **Validación estricta en formación de Kits:**
   - Si el cuerpo acepta lentes intercambiables, el Kit exige al menos 1 lente (marcado como **lente por defecto**) y todos los lentes agregados al kit deben coincidir exactamente con la **montura** del cuerpo.
   - Si el cuerpo es de lente fijo, el Kit no permite agregar lentes externos y las exposiciones usan el lente integrado del cuerpo.
   - Todo accesorio agregado al Kit debe estar explícitamente marcado como compatible con el cuerpo del Kit.
5. **Cambio de lente por exposición:**
   - Cada nueva exposición hereda automáticamente el lente por defecto del Kit de la sesión.
   - El usuario puede cambiar el lente de esa exposición únicamente por otro lente que forme parte del mismo Kit (manteniendo coherencia con el equipo llevado a la sesión).
6. **Sesiones Digitales:**
   - Un Kit cuyo cuerpo es `Digital` genera una sesión digital: no solicita ni permite asociar rollos/placas y queda excluido del flujo de revelado. Permite registrar exposiciones libremente sin tope de fotogramas de película.
7. **Prohibición de borrado físico (Solo Archivar):**
   - Ninguna entidad maestra ni operativa (cuerpos, lentes, accesorios, tipos de accesorios, formatos, monturas, fabricantes, tipos de película, fórmulas, kits, rollos/placas, sesiones, revelados) se borra físicamente de la base local para preservar la integridad referencial histórica y la secuencia de códigos.
   - Los catálogos e inventario se retiran mediante estado **Archivado** (ocultos por defecto en selectores de creación nueva, pero consultables con filtro y visibles en registros históricos).
8. **Determinismo del Temporizador de Revelado:**
   - El temporizador debe calcular tiempo restante/transcurrido usando marcas temporales de reloj (timestamps) y no solo conteos de intervalos, de modo que siga siendo preciso si la pestaña móvil entra en segundo plano o se bloquea brevemente la pantalla.

---

## 5. Matriz de Exclusiones MVP (v1.0) y Backlog Futuro

### 5.1 Fuera de Alcance en v1.0 (Exclusiones Explícitas)
Las siguientes capacidades quedan explícitamente **excluidas de la versión 1.0** y registradas para consideración en versiones posteriores (v2.0+):

| Capacidad Excluida en v1.0 | Motivo de Exclusión en MVP | Versión Sugerida |
| :--- | :--- | :--- |
| **Sincronización en la nube y cuentas multiusuario** | El MVP es para un solo usuario 100% offline con respaldo manual JSON. | v2.0+ |
| **Control de lotes de química preparada (stock/agotamiento de botellas)** | En v1.0 el revelado registra la fórmula, dilución y notas de preparación por tanda sin rastrear agotamiento acumulado por botella. | v2.0 |
| **Subida de imágenes escaneadas, fotos de equipo u hojas de contacto** | Evita complejidad de almacenamiento binario pesado offline en navegador/móvil en v1.0. | v2.0 |
| **Fotómetro integrado por cámara del móvil y cálculo automático de reciprocidad** | Requiere acceso a sensores/cámara y tablas de fallo de reciprocidad por emulsión fuera del núcleo de bitácora. | v2.0+ |
| **Valuación económica, control de gastos/precios y alertas de caducidad de película** | Fuera del flujo operativo central de sesiones y revelado. | v2.0+ |
| **Geoposicionamiento GPS automático por fotograma** | Se cubre en v1.0 con campo de texto libre de ubicación/notas sin permisos de geolocalización. | v2.0+ |
| **Uso de adaptadores de montura / salto de validación estricta en Kits** | En v1.0 los Kits aplican validación estricta de montura y compatibilidad de accesorios. | v2.0+ |
