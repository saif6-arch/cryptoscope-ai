"""Regression tests for real page URLs and page-scoped initialization."""
from pathlib import Path
import re
ROOT=Path(__file__).resolve().parents[1]

def test_all_page_urls_are_registered():
    source=(ROOT/"app"/"main.py").read_text(encoding="utf-8")
    for slug in ["dashboard","analysis","market-scanner","signals","derivatives","order-book","alerts","portfolio","market-breadth","global-market","opportunities","strategy-lab","workspace"]:
        assert f'@app.get("/{slug}"' in source

def test_page_router_selects_page_specific_content():
    source=(ROOT/"static"/"page-router.js").read_text(encoding="utf-8")
    for slug in ["dashboard","analysis","market-scanner","signals","derivatives","order-book","alerts","portfolio","market-breadth","global-market","opportunities","strategy-lab","workspace"]:
        assert f'"/{slug}"' in source
    assert 'node.cloneNode(true)' in source

def test_legacy_handlers_are_safe_when_a_module_is_not_on_page():
    source=(ROOT/"static"/"app.js").read_text(encoding="utf-8")
    assert 'byId("breadth-refresh")?.addEventListener' in source
    assert 'if (byId("chart"))' in source
