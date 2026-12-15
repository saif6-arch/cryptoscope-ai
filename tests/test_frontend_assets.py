"""Static integration checks for the production frontend assets."""
from html.parser import HTMLParser
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
INDEX = ROOT / "static" / "index.html"
APP = ROOT / "static" / "app.js"
CSS = ROOT / "static" / "style.css"
STRATEGY = ROOT / "static" / "strategy-lab.html"


class AssetParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids = set()
        self.hash_links = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if attrs.get("id"):
            self.ids.add(attrs["id"])
        href = attrs.get("href", "")
        if href.startswith("#") and href != "#":
            self.hash_links.append(href[1:])


def parse_html(path):
    parser = AssetParser()
    parser.feed(path.read_text(encoding="utf-8"))
    return parser


def test_literal_javascript_dom_references_exist():
    html = parse_html(INDEX)
    js = APP.read_text(encoding="utf-8")
    referenced = set(re.findall(r'byId\(["\']([^"\']+)["\']\)', js))
    assert not (referenced - html.ids), sorted(referenced - html.ids)


def test_navigation_hash_targets_exist():
    html = parse_html(INDEX)
    assert html.hash_links
    assert not (set(html.hash_links) - html.ids), sorted(set(html.hash_links) - html.ids)


def test_main_and_strategy_lab_use_the_same_versioned_stylesheet():
    index = INDEX.read_text(encoding="utf-8")
    strategy = STRATEGY.read_text(encoding="utf-8")
    version = "/static/style.css?v=20261215-ui-rebuild1"
    assert version in index
    assert version in strategy
    assert "<style" not in strategy.lower()


def test_responsive_rtl_design_primitives_are_present_and_css_is_balanced():
    css = CSS.read_text(encoding="utf-8")
    assert css.count("{") == css.count("}")
    for token in (
        ".sidebar", ".mobile-nav-toggle", ".sidebar-backdrop", ".main-content",
        ".metric-grid", ".future-grid", ".portfolio-form", "html[dir=rtl]",
        "@media(max-width:900px)", "@media(max-width:680px)",
    ):
        assert token in css, token


def test_mobile_drawer_has_accessible_open_close_paths():
    html = parse_html(INDEX)
    js = APP.read_text(encoding="utf-8")
    assert {"primary-sidebar", "mobile-nav-toggle", "sidebar-backdrop"} <= html.ids
    for token in (
        'aria-expanded', 'Escape', 'backdrop.addEventListener("click",close)',
        'sidebar.querySelectorAll(".nav-link")',
    ):
        assert token in js, token
