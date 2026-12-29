"""Generación determinista de datos semilla para los 7 catálogos maestros.

Módulo 100 % puro de biblioteca estándar sin reloj ni generadores aleatorios.
Todos los identificadores usan prefijo ``seed-*`` y el timestamp se inyecta
explícitamente mediante ``now_iso``.

See: REQ-001 (AC-001.1, AC-001.2)
"""

from __future__ import annotations

from camera_studio.domain.types import (
    AccessoryType,
    AgitationConfig,
    AnalogFormatCategory,
    CameraStudioDataset,
    DevFormula,
    DevProcess,
    FilmManufacturer,
    FilmStock,
    FormatCategory,
    FormulaStep,
    IsoTimestamp,
    LensMount,
    NegativeFormat,
    RecordStatus,
)


def create_empty_dataset() -> CameraStudioDataset:
    """Retorna un dataset inmutable con las 16 colecciones vacías.

    See: REQ-001 (AC-001.1, AC-001.2)
    """
    return CameraStudioDataset(
        negative_formats=(),
        lens_mounts=(),
        accessory_types=(),
        film_manufacturers=(),
        film_stocks=(),
        dev_processes=(),
        dev_formulas=(),
        camera_bodies=(),
        lenses=(),
        accessories=(),
        kits=(),
        code_sequences=(),
        film_rolls=(),
        photo_sessions=(),
        exposures=(),
        dev_sessions=(),
    )


def _build_negative_formats(now_iso: IsoTimestamp) -> tuple[NegativeFormat, ...]:
    """Construye los 16 formatos semilla (35mm, 120, Gran Formato y Digital)."""
    specs: tuple[tuple[str, str, FormatCategory, str | None, str, int | None], ...] = (
        ("seed-fmt-35-ff", "35mm Full Frame (24×36)", FormatCategory.MM35, "35", "24×36 mm", 36),
        ("seed-fmt-35-hf", "35mm Half-Frame (18×24)", FormatCategory.MM35, "35", "18×24 mm", 72),
        ("seed-fmt-35-pan", "35mm Panorámico (24×65)", FormatCategory.MM35, "35", "24×65 mm", 20),
        ("seed-fmt-120-645", "120 6×4.5", FormatCategory.MEDIUM_120, "120", "56×41.5 mm", 16),
        ("seed-fmt-120-66", "120 6×6", FormatCategory.MEDIUM_120, "120", "56×56 mm", 12),
        ("seed-fmt-120-67", "120 6×7", FormatCategory.MEDIUM_120, "120", "56×70 mm", 10),
        ("seed-fmt-120-68", "120 6×8", FormatCategory.MEDIUM_120, "120", "56×76 mm", 9),
        ("seed-fmt-120-69", "120 6×9", FormatCategory.MEDIUM_120, "120", "56×84 mm", 8),
        ("seed-fmt-120-617", "120 6×17", FormatCategory.MEDIUM_120, "120", "56×168 mm", 4),
        (
            "seed-fmt-lf-4x5",
            'Gran Formato 4×5"',
            FormatCategory.LARGE_FORMAT,
            "4X5",
            '4×5"',
            1,
        ),
        (
            "seed-fmt-lf-5x7",
            'Gran Formato 5×7"',
            FormatCategory.LARGE_FORMAT,
            "5X7",
            '5×7"',
            1,
        ),
        (
            "seed-fmt-lf-8x10",
            'Gran Formato 8×10"',
            FormatCategory.LARGE_FORMAT,
            "8X10",
            '8×10"',
            1,
        ),
        ("seed-fmt-dig-ff", "Digital Full Frame", FormatCategory.DIGITAL, None, "36×24 mm", None),
        ("seed-fmt-dig-apsc", "Digital APS-C", FormatCategory.DIGITAL, None, "23.5×15.6 mm", None),
        (
            "seed-fmt-dig-mft",
            "Digital Micro Cuatro Tercios",
            FormatCategory.DIGITAL,
            None,
            "17.3×13 mm",
            None,
        ),
        (
            "seed-fmt-dig-mf",
            "Digital Formato Medio",
            FormatCategory.DIGITAL,
            None,
            "43.8×32.9 mm",
            None,
        ),
    )
    return tuple(
        NegativeFormat(
            id=fmt_id,
            name=name,
            category=category,
            code_prefix=code_prefix,
            dimensions=dimensions,
            standard_capacity=standard_capacity,
            status=RecordStatus.ACTIVE,
            created_at=now_iso,
            updated_at=now_iso,
        )
        for fmt_id, name, category, code_prefix, dimensions, standard_capacity in specs
    )


def _build_lens_mounts(now_iso: IsoTimestamp) -> tuple[LensMount, ...]:
    """Construye las 12 monturas de lente semilla."""
    specs: tuple[tuple[str, str, str], ...] = (
        ("seed-mnt-nikon-f", "Nikon F", "Bayoneta clásica Nikon de 35 mm y digital"),
        ("seed-mnt-canon-fd", "Canon FD", "Montura manual clásica de Canon"),
        ("seed-mnt-canon-ef", "Canon EF", "Montura electrónica Canon EOS"),
        ("seed-mnt-m42", "M42", "Rosca universal M42×1"),
        ("seed-mnt-leica-m", "Leica M", "Bayoneta telemétrica Leica M"),
        ("seed-mnt-pentax-k", "Pentax K", "Bayoneta Pentax K"),
        ("seed-mnt-olympus-om", "Olympus OM", "Montura compacta Olympus OM"),
        ("seed-mnt-sony-e", "Sony E", "Montura mirrorless Sony E / FE"),
        ("seed-mnt-fujifilm-x", "Fujifilm X", "Montura mirrorless Fujifilm X"),
        ("seed-mnt-hasselblad-v", "Hasselblad V", "Sistema formato medio Hasselblad V"),
        ("seed-mnt-mamiya-rbrz", "Mamiya RB/RZ", "Sistema formato medio Mamiya RB67 / RZ67"),
        ("seed-mnt-copal", "Copal / Lensboard", "Tablillas y obturadores de Gran Formato"),
    )
    return tuple(
        LensMount(
            id=mount_id,
            name=name,
            notes=notes,
            status=RecordStatus.ACTIVE,
            created_at=now_iso,
            updated_at=now_iso,
        )
        for mount_id, name, notes in specs
    )


def _build_accessory_types(now_iso: IsoTimestamp) -> tuple[AccessoryType, ...]:
    """Construye los 8 tipos de accesorios semilla."""
    specs: tuple[tuple[str, str, str], ...] = (
        ("seed-acc-type-prism", "Prismas/Visores", "Visores ópticos, pentaprismas y de cintura"),
        (
            "seed-acc-type-back",
            "Respaldos/Magazines de película",
            "Chasis y respaldos intercambiables para formato medio",
        ),
        ("seed-acc-type-motor", "Motores/Winders", "Empuñaduras motorizadas de arrastre"),
        ("seed-acc-type-flash", "Flash", "Flashes de zapata o sincronizados por cable PC"),
        ("seed-acc-type-bracket", "Brackets/Empuñaduras", "Soportes, grips y placas en L"),
        ("seed-acc-type-holder", "Chasis/Portaplacas", "Portaplacas dobles para Gran Formato"),
        ("seed-acc-type-filter", "Filtros", "Filtros de rosca o portafiltros cuadrados"),
        ("seed-acc-type-release", "Disparadores/Cables", "Cables disparadores mecánicos o remotos"),
    )
    return tuple(
        AccessoryType(
            id=type_id,
            name=name,
            description=description,
            status=RecordStatus.ACTIVE,
            created_at=now_iso,
            updated_at=now_iso,
        )
        for type_id, name, description in specs
    )


def _build_film_manufacturers(now_iso: IsoTimestamp) -> tuple[FilmManufacturer, ...]:
    """Construye los 10 fabricantes de película semilla."""
    specs: tuple[tuple[str, str, str], ...] = (
        ("seed-mfg-kodak", "Kodak", "Estados Unidos"),
        ("seed-mfg-ilford", "Ilford", "Reino Unido"),
        ("seed-mfg-fujifilm", "Fujifilm", "Japón"),
        ("seed-mfg-foma", "Foma", "República Checa"),
        ("seed-mfg-cinestill", "CineStill", "Estados Unidos"),
        ("seed-mfg-harman", "Harman", "Reino Unido"),
        ("seed-mfg-adox", "Adox", "Alemania"),
        ("seed-mfg-rollei", "Rollei", "Alemania"),
        ("seed-mfg-lomography", "Lomography", "Austria"),
        ("seed-mfg-bergger", "Bergger", "Francia"),
    )
    return tuple(
        FilmManufacturer(
            id=mfg_id,
            name=name,
            country_or_notes=country,
            status=RecordStatus.ACTIVE,
            created_at=now_iso,
            updated_at=now_iso,
        )
        for mfg_id, name, country in specs
    )


def _build_dev_processes(now_iso: IsoTimestamp) -> tuple[DevProcess, ...]:
    """Construye los 4 procesos químicos base de revelado."""
    specs: tuple[tuple[str, str, str], ...] = (
        ("seed-proc-bw", "B&N", "Revelado tradicional blanco y negro"),
        ("seed-proc-c41", "C-41", "Proceso estándar para negativo a color"),
        ("seed-proc-e6", "E-6", "Proceso estándar para diapositiva a color"),
        ("seed-proc-ecn2", "ECN-2", "Proceso cinematográfico para película con remjet"),
    )
    return tuple(
        DevProcess(
            id=proc_id,
            name=name,
            description=description,
            status=RecordStatus.ACTIVE,
            created_at=now_iso,
            updated_at=now_iso,
        )
        for proc_id, name, description in specs
    )


def _build_film_stocks(now_iso: IsoTimestamp) -> tuple[FilmStock, ...]:
    """Construye los 13 tipos de película representativos."""
    all_analog: tuple[AnalogFormatCategory, ...] = (
        AnalogFormatCategory.MM35,
        AnalogFormatCategory.MEDIUM_120,
        AnalogFormatCategory.LARGE_FORMAT,
    )
    roll_only: tuple[AnalogFormatCategory, ...] = (
        AnalogFormatCategory.MM35,
        AnalogFormatCategory.MEDIUM_120,
    )

    specs: tuple[
        tuple[str, str, str, int, str, tuple[AnalogFormatCategory, ...], str], ...
    ] = (
        (
            "seed-stock-trix-400",
            "Kodak Tri-X 400",
            "seed-mfg-kodak",
            400,
            "seed-proc-bw",
            all_analog,
            "Grano clásico de alto contraste y amplia latitud",
        ),
        (
            "seed-stock-portra-400",
            "Kodak Portra 400",
            "seed-mfg-kodak",
            400,
            "seed-proc-c41",
            all_analog,
            "Negativo color profesional con tonos de piel naturales",
        ),
        (
            "seed-stock-gold-200",
            "Kodak Gold 200",
            "seed-mfg-kodak",
            200,
            "seed-proc-c41",
            roll_only,
            "Negativo color cálido de uso cotidiano",
        ),
        (
            "seed-stock-ektar-100",
            "Kodak Ektar 100",
            "seed-mfg-kodak",
            100,
            "seed-proc-c41",
            all_analog,
            "Grano ultrafino y alta saturación de color",
        ),
        (
            "seed-stock-hp5-400",
            "Ilford HP5 Plus 400",
            "seed-mfg-ilford",
            400,
            "seed-proc-bw",
            all_analog,
            "Emulsión versátil ideal para empuje (push)",
        ),
        (
            "seed-stock-fp4-125",
            "Ilford FP4 Plus 125",
            "seed-mfg-ilford",
            125,
            "seed-proc-bw",
            all_analog,
            "Grano fino y excelente nitidez para luz diurna",
        ),
        (
            "seed-stock-delta-100",
            "Ilford Delta 100",
            "seed-mfg-ilford",
            100,
            "seed-proc-bw",
            all_analog,
            "Emulsión de grano tabular de altísima resolución",
        ),
        (
            "seed-stock-delta-400",
            "Ilford Delta 400",
            "seed-mfg-ilford",
            400,
            "seed-proc-bw",
            roll_only,
            "Grano tabular rápido con tonos suaves",
        ),
        (
            "seed-stock-fomapan-100",
            "Fomapan 100 Classic",
            "seed-mfg-foma",
            100,
            "seed-proc-bw",
            all_analog,
            "Emulsión pancromática clásica económica",
        ),
        (
            "seed-stock-fomapan-400",
            "Fomapan 400 Action",
            "seed-mfg-foma",
            400,
            "seed-proc-bw",
            all_analog,
            "Emulsión rápida de aspecto tradicional",
        ),
        (
            "seed-stock-provia-100f",
            "Fujifilm Provia 100F",
            "seed-mfg-fujifilm",
            100,
            "seed-proc-e6",
            all_analog,
            "Diapositiva de color neutro y grano muy fino",
        ),
        (
            "seed-stock-velvia-50",
            "Fujifilm Velvia 50",
            "seed-mfg-fujifilm",
            50,
            "seed-proc-e6",
            all_analog,
            "Diapositiva de alta saturación para paisaje",
        ),
        (
            "seed-stock-cinestill-800t",
            "CineStill 800T",
            "seed-mfg-cinestill",
            800,
            "seed-proc-c41",
            roll_only,
            "Balanceada para tungsteno, sin capa remjet",
        ),
    )
    return tuple(
        FilmStock(
            id=stock_id,
            name=name,
            manufacturer_id=manufacturer_id,
            nominal_iso=nominal_iso,
            recommended_process_id=process_id,
            available_categories=categories,
            notes=notes,
            status=RecordStatus.ACTIVE,
            created_at=now_iso,
            updated_at=now_iso,
        )
        for stock_id, name, manufacturer_id, nominal_iso, process_id, categories, notes in specs
    )


def _build_dev_formulas(now_iso: IsoTimestamp) -> tuple[DevFormula, ...]:
    """Construye las 5 fórmulas base de revelado con sus pasos ordenados."""
    return (
        DevFormula(
            id="seed-form-d76",
            name="Kodak D-76",
            process_id="seed-proc-bw",
            preparation_notes="Revelador en polvo clásico; mezclar 1 parte de stock con 1 de agua.",
            base_dilution="1+1",
            target_temp_c=20.0,
            steps=(
                FormulaStep(
                    id="seed-step-d76-1",
                    order=1,
                    name="Pre-lavado",
                    duration_seconds=60,
                    agitation_notes="Inversiones suaves los primeros 30 segundos.",
                    agitation_config=AgitationConfig(
                        initial_seconds=30,
                        interval_seconds=0,
                        duration_seconds=0,
                    ),
                ),
                FormulaStep(
                    id="seed-step-d76-2",
                    order=2,
                    name="Revelado",
                    duration_seconds=585,
                    agitation_notes="30 s iniciales continuos, luego 10 s cada minuto.",
                    agitation_config=AgitationConfig(
                        initial_seconds=30,
                        interval_seconds=60,
                        duration_seconds=10,
                    ),
                ),
                FormulaStep(
                    id="seed-step-d76-3",
                    order=3,
                    name="Baño de paro",
                    duration_seconds=60,
                    agitation_notes="Agitación continua suave.",
                    agitation_config=AgitationConfig(
                        initial_seconds=60,
                        interval_seconds=0,
                        duration_seconds=0,
                    ),
                ),
                FormulaStep(
                    id="seed-step-d76-4",
                    order=4,
                    name="Fijado",
                    duration_seconds=300,
                    agitation_notes="30 s iniciales y 5 s cada 30 segundos.",
                    agitation_config=AgitationConfig(
                        initial_seconds=30,
                        interval_seconds=30,
                        duration_seconds=5,
                    ),
                ),
                FormulaStep(
                    id="seed-step-d76-5",
                    order=5,
                    name="Lavado final",
                    duration_seconds=600,
                    agitation_notes="Agua corriente a 20 °C o cambios repetidos.",
                    agitation_config=None,
                ),
            ),
            status=RecordStatus.ACTIVE,
            created_at=now_iso,
            updated_at=now_iso,
        ),
        DevFormula(
            id="seed-form-rodinal",
            name="Rodinal",
            process_id="seed-proc-bw",
            preparation_notes="Concentrado líquido de muy larga vida útil; alta acutancia.",
            base_dilution="1+50",
            target_temp_c=20.0,
            steps=(
                FormulaStep(
                    id="seed-step-rodinal-1",
                    order=1,
                    name="Revelado",
                    duration_seconds=780,
                    agitation_notes="30 s iniciales, luego 10 s cada minuto.",
                    agitation_config=AgitationConfig(
                        initial_seconds=30,
                        interval_seconds=60,
                        duration_seconds=10,
                    ),
                ),
                FormulaStep(
                    id="seed-step-rodinal-2",
                    order=2,
                    name="Baño de paro",
                    duration_seconds=60,
                    agitation_notes="Agitación continua suave.",
                    agitation_config=AgitationConfig(
                        initial_seconds=60,
                        interval_seconds=0,
                        duration_seconds=0,
                    ),
                ),
                FormulaStep(
                    id="seed-step-rodinal-3",
                    order=3,
                    name="Fijado",
                    duration_seconds=300,
                    agitation_notes="30 s iniciales y 5 s cada 30 segundos.",
                    agitation_config=AgitationConfig(
                        initial_seconds=30,
                        interval_seconds=30,
                        duration_seconds=5,
                    ),
                ),
                FormulaStep(
                    id="seed-step-rodinal-4",
                    order=4,
                    name="Lavado final",
                    duration_seconds=600,
                    agitation_notes="Agua corriente a 20 °C.",
                    agitation_config=None,
                ),
            ),
            status=RecordStatus.ACTIVE,
            created_at=now_iso,
            updated_at=now_iso,
        ),
        DevFormula(
            id="seed-form-hc110",
            name="Kodak HC-110",
            process_id="seed-proc-bw",
            preparation_notes=(
                "Concentrado siruposo; dilución B equivalente a 1+31 desde concentrado."
            ),
            base_dilution="Dilución B",
            target_temp_c=20.0,
            steps=(
                FormulaStep(
                    id="seed-step-hc110-1",
                    order=1,
                    name="Revelado",
                    duration_seconds=450,
                    agitation_notes="30 s iniciales, luego 5 s cada 30 segundos.",
                    agitation_config=AgitationConfig(
                        initial_seconds=30,
                        interval_seconds=30,
                        duration_seconds=5,
                    ),
                ),
                FormulaStep(
                    id="seed-step-hc110-2",
                    order=2,
                    name="Baño de paro",
                    duration_seconds=60,
                    agitation_notes="Agitación continua.",
                    agitation_config=AgitationConfig(
                        initial_seconds=60,
                        interval_seconds=0,
                        duration_seconds=0,
                    ),
                ),
                FormulaStep(
                    id="seed-step-hc110-3",
                    order=3,
                    name="Fijado",
                    duration_seconds=300,
                    agitation_notes="30 s iniciales y 5 s cada 30 segundos.",
                    agitation_config=AgitationConfig(
                        initial_seconds=30,
                        interval_seconds=30,
                        duration_seconds=5,
                    ),
                ),
                FormulaStep(
                    id="seed-step-hc110-4",
                    order=4,
                    name="Lavado final",
                    duration_seconds=600,
                    agitation_notes="Agua corriente a 20 °C.",
                    agitation_config=None,
                ),
            ),
            status=RecordStatus.ACTIVE,
            created_at=now_iso,
            updated_at=now_iso,
        ),
        DevFormula(
            id="seed-form-xtol",
            name="Kodak XTOL",
            process_id="seed-proc-bw",
            preparation_notes="Revelador de grano fino a base de ascorbato.",
            base_dilution="Stock",
            target_temp_c=20.0,
            steps=(
                FormulaStep(
                    id="seed-step-xtol-1",
                    order=1,
                    name="Revelado",
                    duration_seconds=420,
                    agitation_notes="30 s iniciales, luego 10 s cada minuto.",
                    agitation_config=AgitationConfig(
                        initial_seconds=30,
                        interval_seconds=60,
                        duration_seconds=10,
                    ),
                ),
                FormulaStep(
                    id="seed-step-xtol-2",
                    order=2,
                    name="Baño de paro",
                    duration_seconds=60,
                    agitation_notes="Agitación continua.",
                    agitation_config=AgitationConfig(
                        initial_seconds=60,
                        interval_seconds=0,
                        duration_seconds=0,
                    ),
                ),
                FormulaStep(
                    id="seed-step-xtol-3",
                    order=3,
                    name="Fijado",
                    duration_seconds=300,
                    agitation_notes="30 s iniciales y 5 s cada 30 segundos.",
                    agitation_config=AgitationConfig(
                        initial_seconds=30,
                        interval_seconds=30,
                        duration_seconds=5,
                    ),
                ),
                FormulaStep(
                    id="seed-step-xtol-4",
                    order=4,
                    name="Lavado final",
                    duration_seconds=600,
                    agitation_notes="Agua corriente a 20 °C.",
                    agitation_config=None,
                ),
            ),
            status=RecordStatus.ACTIVE,
            created_at=now_iso,
            updated_at=now_iso,
        ),
        DevFormula(
            id="seed-form-c41",
            name="C-41 Estándar",
            process_id="seed-proc-c41",
            preparation_notes=(
                "Kit C-41 de 3 baños (revelador, blanqueador-fijador y estabilizador)."
            ),
            base_dilution="Kit estándar",
            target_temp_c=38.0,
            steps=(
                FormulaStep(
                    id="seed-step-c41-1",
                    order=1,
                    name="Pre-calentamiento",
                    duration_seconds=60,
                    agitation_notes="Baño de agua a 38 °C para temperar el tanque.",
                    agitation_config=None,
                ),
                FormulaStep(
                    id="seed-step-c41-2",
                    order=2,
                    name="Revelador color",
                    duration_seconds=195,
                    agitation_notes="30 s iniciales continuos, luego 4 inversiones cada 30 s.",
                    agitation_config=AgitationConfig(
                        initial_seconds=30,
                        interval_seconds=30,
                        duration_seconds=5,
                    ),
                ),
                FormulaStep(
                    id="seed-step-c41-3",
                    order=3,
                    name="Blanqueador-Fijador (Blix)",
                    duration_seconds=390,
                    agitation_notes="30 s iniciales continuos, luego 4 inversiones cada 30 s.",
                    agitation_config=AgitationConfig(
                        initial_seconds=30,
                        interval_seconds=30,
                        duration_seconds=5,
                    ),
                ),
                FormulaStep(
                    id="seed-step-c41-4",
                    order=4,
                    name="Lavado final",
                    duration_seconds=180,
                    agitation_notes="Agua templada entre 35 y 40 °C.",
                    agitation_config=None,
                ),
                FormulaStep(
                    id="seed-step-c41-5",
                    order=5,
                    name="Estabilizador",
                    duration_seconds=60,
                    agitation_notes="Agitación muy suave para evitar burbujas.",
                    agitation_config=AgitationConfig(
                        initial_seconds=15,
                        interval_seconds=0,
                        duration_seconds=0,
                    ),
                ),
            ),
            status=RecordStatus.ACTIVE,
            created_at=now_iso,
            updated_at=now_iso,
        ),
    )


def create_seed_dataset(now_iso: IsoTimestamp) -> CameraStudioDataset:
    """Genera el dataset inicial con los 7 catálogos precargados y sin datos operativos.

    Todos los registros nacen en ``RecordStatus.ACTIVE`` con IDs deterministas
    ``seed-*`` y marcas temporales iguales a ``now_iso``.

    See: REQ-001 (AC-001.1, AC-001.2)
    """
    return CameraStudioDataset(
        negative_formats=_build_negative_formats(now_iso),
        lens_mounts=_build_lens_mounts(now_iso),
        accessory_types=_build_accessory_types(now_iso),
        film_manufacturers=_build_film_manufacturers(now_iso),
        film_stocks=_build_film_stocks(now_iso),
        dev_processes=_build_dev_processes(now_iso),
        dev_formulas=_build_dev_formulas(now_iso),
        camera_bodies=(),
        lenses=(),
        accessories=(),
        kits=(),
        code_sequences=(),
        film_rolls=(),
        photo_sessions=(),
        exposures=(),
        dev_sessions=(),
    )
