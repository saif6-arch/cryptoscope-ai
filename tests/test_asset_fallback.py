"""Regression tests for hashed asset generation and runtime fallback."""
import gzip as gzip_module
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

import pytest
from starlette.middleware import Middleware
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import Response

ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT / "scripts" / "build_hashed_assets.py"
HASHED = re.compile(r"/static/assets/[A-Za-z0-9_./-]+\.[a-f0-9]{16}\.(?:js|css)")
GZIP_MAGIC = b"\x1f\x8b"


def _build(static_root: Path) -> dict:
    subprocess.run(
        [sys.executable, str(BUILD), "--root", str(static_root)],
        check=True,
        capture_output=True,
        text=True,
    )
    return json.loads((static_root / "asset-manifest.json").read_text(encoding="utf-8"))


def _refs(html: str) -> set[str]:
    return set(HASHED.findall(html))


def _copy_static(tmp_path: Path) -> Path:
    static = tmp_path / "static"
    shutil.copytree(ROOT / "static", static, ignore=shutil.ignore_patterns("assets"))
    return static


def _make_page(root: Path, filler: str = "") -> None:
    (root / "pages").mkdir(parents=True, exist_ok=True)
    (root / "app.js").write_text("/* canonical */", encoding="utf-8")
    (root / "style.css").write_text("/* canonical */", encoding="utf-8")
    (root / "pages" / "dashboard.html").write_text(
        "<!doctype html><html><head>"
        '<link rel="stylesheet" href="/static/assets/style.7a53438932e1c774.css">'
        '<script defer src="/static/assets/app.79d23e0d7ad9001e.js"></script>'
        f"</head><body><p>dashboard</p>{filler}</body></html>",
        encoding="utf-8",
    )


# Build-time behavior -------------------------------------------------------

def test_first_build_hashes_and_rewrites_all_project_html(tmp_path):
    static = _copy_static(tmp_path)
    manifest = _build(static)
    assert manifest["assets"]
    for html_path in static.rglob("*.html"):
        refs = _refs(html_path.read_text(encoding="utf-8"))
        for ref in refs:
            assert (static / ref.removeprefix("/static/")).is_file(), (html_path, ref)
    assert manifest["assets"]["app.js"]["url"] in _refs(
        (static / "index.html").read_text(encoding="utf-8")
    )


def test_rebuild_without_changes_is_stable(tmp_path):
    static = tmp_path / "static"
    (static / "pages").mkdir(parents=True)
    (static / "app.js").write_text("/* app */", encoding="utf-8")
    (static / "pages" / "index.html").write_text(
        '<script src="/static/app.js?v=7"></script>', encoding="utf-8"
    )
    _build(static)
    first = (static / "pages" / "index.html").read_text(encoding="utf-8")
    _build(static)
    assert (static / "pages" / "index.html").read_text(encoding="utf-8") == first


def test_rebuild_after_source_change_retargets_html(tmp_path):
    static = tmp_path / "static"
    (static / "pages").mkdir(parents=True)
    app_js = static / "app.js"
    app_js.write_text("/* app */", encoding="utf-8")
    page = static / "pages" / "index.html"
    page.write_text('<script src="/static/app.js"></script>', encoding="utf-8")

    _build(static)
    first = _refs(page.read_text(encoding="utf-8"))
    app_js.write_text("/* app changed */", encoding="utf-8")
    manifest = _build(static)
    second = _refs(page.read_text(encoding="utf-8"))

    assert first != second
    assert manifest["assets"]["app.js"]["url"] in second
    for ref in second:
        assert (static / ref.removeprefix("/static/")).is_file()


def test_query_string_survives_hashing_and_rebuild(tmp_path):
    static = tmp_path / "static"
    (static / "pages").mkdir(parents=True)
    (static / "app.js").write_text("/* app */", encoding="utf-8")
    page = static / "pages" / "index.html"
    page.write_text('<script src="/static/app.js?v=7"></script>', encoding="utf-8")

    _build(static)
    first = page.read_text(encoding="utf-8")
    assert re.search(r"/static/assets/app\.[a-f0-9]{16}\.js\?v=7", first)
    _build(static)
    assert page.read_text(encoding="utf-8") == first


# Runtime behavior ---------------------------------------------------------

@pytest.fixture()
def static_dir(tmp_path, monkeypatch):
    from app import main

    root = tmp_path / "static"
    (root / "js" / "pages").mkdir(parents=True)
    (root / "app.js").write_text("/* canonical */", encoding="utf-8")
    (root / "js" / "pages" / "market-tools.js").write_text("/* canonical */", encoding="utf-8")
    monkeypatch.setattr(main, "STATIC_DIR", root)
    return root


def _rewrite(html: str) -> str:
    from app import main

    return main.HASHED_ASSET_REFERENCE.sub(main._replace_hashed_asset, html.encode()).decode()


def test_hashed_asset_present_is_untouched(static_dir):
    (static_dir / "assets").mkdir()
    (static_dir / "assets" / "app.aaaaaaaaaaaaaaaa.js").write_text("x", encoding="utf-8")
    source = '<script defer src="/static/assets/app.aaaaaaaaaaaaaaaa.js"></script>'
    assert _rewrite(source) == source


def test_missing_hashed_asset_falls_back_to_canonical(static_dir):
    source = '<script defer src="/static/assets/app.bbbbbbbbbbbbbbbb.js"></script>'
    assert _rewrite(source) == '<script defer src="/static/app.js"></script>'


def test_missing_hashed_and_canonical_assets_are_untouched(static_dir):
    (static_dir / "app.js").unlink()
    source = '<script defer src="/static/assets/app.cccccccccccccccc.js"></script>'
    assert _rewrite(source) == source


def test_nested_asset_and_query_string_are_preserved(static_dir):
    source = '<script defer src="/static/assets/js/pages/market-tools.dddddddddddddddd.js?v=3"></script>'
    assert _rewrite(source) == '<script defer src="/static/js/pages/market-tools.js?v=3"></script>'


def test_path_traversal_is_rejected(static_dir):
    source = '<script defer src="/static/assets/../../etc/passwd.eeeeeeeeeeeeeeee.js"></script>'
    assert _rewrite(source) == source


# HTTP integration and gzip path -------------------------------------------

def test_dashboard_rewrites_missing_hashed_assets(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient
    from app import main

    root = tmp_path / "static"
    _make_page(root)
    monkeypatch.setattr(main, "STATIC_DIR", root)

    response = TestClient(main.app).get("/dashboard")

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/html")
    assert "/static/style.css" in response.text
    assert "/static/app.js" in response.text
    assert "/static/assets/" not in response.text
    assert "<p>dashboard</p>" in response.text


def test_dashboard_keeps_hashed_assets_when_files_exist(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient
    from app import main

    root = tmp_path / "static"
    _make_page(root)
    (root / "assets").mkdir()
    (root / "assets" / "app.79d23e0d7ad9001e.js").write_text("/* built */", encoding="utf-8")
    (root / "assets" / "style.7a53438932e1c774.css").write_text("/* built */", encoding="utf-8")
    monkeypatch.setattr(main, "STATIC_DIR", root)

    response = TestClient(main.app).get("/dashboard")
    assert response.status_code == 200
    assert "/static/assets/app.79d23e0d7ad9001e.js" in response.text
    assert "/static/assets/style.7a53438932e1c774.css" in response.text


class _GzipProbe(BaseHTTPMiddleware):
    """Capture the response after GZipMiddleware and pass its compressed bytes outward."""

    def __init__(self, app):
        super().__init__(app)
        self.seen = {}

    async def dispatch(self, request, call_next):
        response = await call_next(request)
        if not response.headers.get("content-type", "").lower().startswith("text/html"):
            return response

        body = b"".join([chunk async for chunk in response.body_iterator])
        self.seen = {
            "content_encoding": response.headers.get("content-encoding"),
            "magic": body[:2],
            "raw": body,
        }
        headers = dict(response.headers)
        headers.pop("content-length", None)
        return Response(
            content=body,
            status_code=response.status_code,
            headers=headers,
            background=response.background,
        )


def _find_probe(stack):
    node = stack
    while node is not None:
        if isinstance(node, _GzipProbe):
            return node
        node = getattr(node, "app", None)
    raise AssertionError("GZip probe not found in middleware stack")


@pytest.fixture()
def gzip_probe():
    from app import main

    app = main.app
    saved_stack = app.middleware_stack
    saved_user = list(app.user_middleware)
    app.user_middleware.insert(1, Middleware(_GzipProbe))
    app.middleware_stack = app.build_middleware_stack()
    try:
        yield _find_probe(app.middleware_stack)
    finally:
        app.user_middleware = saved_user
        app.middleware_stack = saved_stack


def test_gzip_is_observed_before_outer_html_middleware_decompresses_it(
    tmp_path, monkeypatch, gzip_probe
):
    from fastapi.testclient import TestClient
    from app import main

    root = tmp_path / "static"
    _make_page(root, "<p>" + ("x" * 4000) + "</p>")
    monkeypatch.setattr(main, "STATIC_DIR", root)

    response = TestClient(main.app).get(
        "/dashboard", headers={"Accept-Encoding": "gzip"}
    )
    seen = gzip_probe.seen

    assert seen["content_encoding"] == "gzip"
    assert seen["magic"] == GZIP_MAGIC
    assert gzip_module.decompress(seen["raw"]).startswith(b"<!doctype html>")
    assert response.status_code == 200
    assert "/static/app.js" in response.text
    assert "/static/assets/" not in response.text
    assert "x" * 4000 in response.text
    assert "content-encoding" not in {key.lower() for key in response.headers}
    assert "transfer-encoding" not in {key.lower() for key in response.headers}
    assert int(response.headers["content-length"]) == len(response.content)
    assert response.headers["cache-control"] == main.HTML_NO_CACHE_HEADERS["Cache-Control"]


def test_small_html_is_not_gzipped_before_the_probe(tmp_path, monkeypatch, gzip_probe):
    from fastapi.testclient import TestClient
    from app import main

    root = tmp_path / "static"
    (root / "pages").mkdir(parents=True)
    (root / "pages" / "dashboard.html").write_text(
        "<!doctype html><html><body>tiny</body></html>", encoding="utf-8"
    )
    monkeypatch.setattr(main, "STATIC_DIR", root)

    TestClient(main.app).get("/dashboard", headers={"Accept-Encoding": "gzip"})
    assert gzip_probe.seen["content_encoding"] is None
    assert gzip_probe.seen["magic"] != GZIP_MAGIC
