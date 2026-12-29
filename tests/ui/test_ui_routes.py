"""Pruebas de integración de rutas SSR, activos locales y cabeceras de seguridad.

See: REQ-001, REQ-025, REQ-039, INV-07, NFR-001, NFR-006, NFR-008
"""

from __future__ import annotations

import pytest
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient

from camera_studio import __version__
from camera_studio.config import AppSettings
from camera_studio.main import SECURITY_HEADERS, create_app


def test_health_and_security_headers(tmp_sqlite_url: str) -> None:
    """Verifica /api/v1/health y las cuatro cabeceras de seguridad obligatorias.

    See: NFR-001, NFR-006
    """
    app = create_app(AppSettings(database_url=tmp_sqlite_url))
    with TestClient(app) as client:
        response = client.get("/api/v1/health")
        assert response.status_code == 200
        assert response.json() == {"status": "ok", "version": __version__}
        for header_name, expected_value in SECURITY_HEADERS.items():
            assert response.headers.get(header_name) == expected_value


@pytest.mark.parametrize(
    "asset_path",
    [
        "/static/css/app.css",
        "/static/js/htmx.min.js",
        "/static/js/timer.js",
        "/static/icon.svg",
    ],
)
def test_static_assets_served_locally_and_non_empty(
    tmp_sqlite_url: str,
    asset_path: str,
) -> None:
    """Verifica que los activos estáticos se sirven localmente sin CDN.

    See: NFR-001
    """
    app = create_app(AppSettings(database_url=tmp_sqlite_url))
    with TestClient(app) as client:
        response = client.get(asset_path)
        assert response.status_code == 200
        assert len(response.content) > 0
        for header_name, expected_value in SECURITY_HEADERS.items():
            assert response.headers.get(header_name) == expected_value


@pytest.mark.parametrize(
    "route_path",
    [
        "/",
        "/sesiones",
        "/revelado",
        "/rollos",
        "/kits",
        "/equipo?tab=cuerpos",
        "/equipo?tab=lentes",
        "/equipo?tab=accesorios",
        "/catalogos?tab=formats",
        "/catalogos?tab=mounts",
        "/catalogos?tab=accessory-types",
        "/catalogos?tab=manufacturers",
        "/catalogos?tab=film-stocks",
        "/catalogos?tab=processes",
        "/catalogos?tab=formulas",
        "/respaldo",
    ],
)
def test_full_ssr_pages_spanish_offline_and_secured(
    tmp_sqlite_url: str,
    route_path: str,
) -> None:
    """Verifica que cada vista SSR responde 200 en español sin URLs externas.

    See: REQ-001, REQ-025, NFR-001, NFR-006, NFR-008
    """
    app = create_app(AppSettings(database_url=tmp_sqlite_url))
    with TestClient(app) as client:
        response = client.get(route_path)
        assert response.status_code == 200
        html = response.text
        assert 'lang="es"' in html
        assert "http://" not in html
        assert "https://" not in html
        for header_name, expected_value in SECURITY_HEADERS.items():
            assert response.headers.get(header_name) == expected_value


@pytest.mark.parametrize(
    "partial_path",
    [
        "/sesiones/modal-inicio",
        "/kits/campos-equipo",
    ],
)
def test_htmx_partial_routes_respond_offline(
    tmp_sqlite_url: str,
    partial_path: str,
) -> None:
    """Verifica que las rutas parciales HTMX estáticas no colisionen y sean offline.

    See: REQ-015, REQ-026, NFR-001
    """
    app = create_app(AppSettings(database_url=tmp_sqlite_url))
    with TestClient(app) as client:
        response = client.get(partial_path, headers={"HX-Request": "true"})
        assert response.status_code == 200
        assert "http://" not in response.text
        assert "https://" not in response.text


def test_no_delete_routes_registered_anywhere(tmp_sqlite_url: str) -> None:
    """Verifica la prohibición absoluta de rutas HTTP DELETE en toda la app.

    See: INV-07, REQ-007
    """
    app = create_app(AppSettings(database_url=tmp_sqlite_url))
    delete_routes = [
        route.path
        for route in app.routes
        if isinstance(route, APIRoute) and route.methods is not None and "DELETE" in route.methods
    ]
    assert delete_routes == []
