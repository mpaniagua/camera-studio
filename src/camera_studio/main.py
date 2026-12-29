"""Ensamblado principal de la aplicación FastAPI de Camera Studio.

Configura el ciclo de vida (``lifespan``) con inicialización SQLite e idempotencia
de datos semilla, middleware de cabeceras de seguridad, activos estáticos 100 %
locales, los 6 routers REST bajo ``/api/v1/*`` y los 9 routers SSR Jinja2 + HTMX.

See: REQ-001, REQ-025, REQ-039, NFR-001, NFR-006, NFR-008
"""

from __future__ import annotations

from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request, Response
from fastapi.staticfiles import StaticFiles

from camera_studio import __version__
from camera_studio.api.dependencies import (
    PendingRestoreStore,
    register_domain_exception_handlers,
)
from camera_studio.api.routers import (
    backup,
    catalogs,
    developing,
    gear,
    rolls,
    sessions,
)
from camera_studio.api.schemas import HealthResponse
from camera_studio.application.services import (
    create_runtime_dependencies,
    initialize_application_storage,
)
from camera_studio.config import AppSettings, load_settings
from camera_studio.ui.routers import (
    backup_pages,
    catalogs_pages,
    dev_timer_pages,
    developing_pages,
    gear_pages,
    kits_pages,
    rolls_pages,
    session_detail_pages,
    sessions_pages,
)

STATIC_DIR: Path = Path(__file__).resolve().parent / "ui" / "static"

SECURITY_HEADERS: dict[str, str] = {
    "Content-Security-Policy": (
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
        "img-src 'self' data:; connect-src 'self'; form-action 'self'; frame-ancestors 'none';"
    ),
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "geolocation=(), camera=(), microphone=()",
}


def create_app(settings: AppSettings | None = None) -> FastAPI:
    """Construye y configura la instancia principal de Camera Studio.

    Args:
        settings: Configuración opcional inyectada para pruebas o despliegue.
            Si se omite, se carga desde variables de entorno mediante ``load_settings()``.

    See: REQ-001, REQ-025, REQ-039, NFR-001, NFR-006, NFR-008
    """
    resolved_settings = settings if settings is not None else load_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        if getattr(app.state, "deps", None) is None:
            app.state.deps = create_runtime_dependencies(
                resolved_settings.database_url,
                enable_cache=resolved_settings.enable_cache,
            )
        initialize_application_storage(app.state.deps)
        if getattr(app.state, "pending_restores", None) is None:
            app.state.pending_restores = PendingRestoreStore()
        try:
            yield
        finally:
            deps = getattr(app.state, "deps", None)
            if deps is not None:
                deps.repository.close()

    app = FastAPI(
        title="Camera Studio",
        version=__version__,
        lifespan=lifespan,
    )

    register_domain_exception_handlers(app)

    @app.middleware("http")
    async def security_headers_middleware(
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        response = await call_next(request)
        for header_name, header_value in SECURITY_HEADERS.items():
            response.headers[header_name] = header_value
        return response

    app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")

    @app.get("/api/v1/health", response_model=HealthResponse, tags=["Operación"])
    def health_check() -> HealthResponse:
        """Verifica disponibilidad del servidor local-first de Camera Studio.

        See: NFR-001
        """
        return HealthResponse(status="ok", version=__version__)

    # 6 routers REST bajo /api/v1/* (sin rutas DELETE por INV-07)
    app.include_router(catalogs.router)
    app.include_router(gear.router)
    app.include_router(rolls.router)
    app.include_router(sessions.router)
    app.include_router(developing.router)
    app.include_router(backup.router)

    # 9 routers SSR (rutas estáticas registradas antes que paramétricas)
    app.include_router(sessions_pages.router)
    app.include_router(session_detail_pages.router)
    app.include_router(developing_pages.router)
    app.include_router(dev_timer_pages.router)
    app.include_router(rolls_pages.router)
    app.include_router(kits_pages.router)
    app.include_router(gear_pages.router)
    app.include_router(catalogs_pages.router)
    app.include_router(backup_pages.router)

    return app
