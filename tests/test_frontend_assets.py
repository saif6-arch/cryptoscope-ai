"""Static integration checks for the production frontend assets."""
from html.parser import HTMLParser
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
INDEX = ROOT / "static" / "index.html"
PAGES = sorted((ROOT / "static" / "pages").glob("*.html"))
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


def test_literal_javascript_dom_references_exist_across_page_documents():
    page_ids = set()
    for page in PAGES:
        page_ids |= parse_html(page).ids
    page_ids |= parse_html(STRATEGY).ids
    js = APP.read_text(encoding="utf-8")
    referenced = set(re.findall(r'byId\(["\']([^"\']+)["\']\)', js))
    assert not (referenced - page_ids), sorted(referenced - page_ids)


def test_sidebar_links_are_direct_page_routes_and_have_one_active_item():
    expected = {
        "/dashboard", "/analysis", "/global-market", "/scanner",
        "/opportunities", "/market-breadth", "/signals", "/derivatives",
        "/alerts", "/portfolio", "/strategy-lab", "/workspace",
    }
    for page in PAGES:
        parser = parse_html(page)
        links = set()
        active = 0
        class_parser = HTMLParser()
        source = page.read_text(encoding="utf-8")
        for href in expected:
            if f'href="{href}"' in source:
                links.add(href)
        assert links == expected, (page.name, sorted(expected - links))
        active = source.count('aria-current="page"')
        assert active == 1, (page.name, active)
        assert 'class="nav-link active"' in source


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
    js = APP.read_text(encoding="utf-8")
    for page in PAGES:
        html = parse_html(page)
        assert {"primary-sidebar", "mobile-nav-toggle", "sidebar-backdrop"} <= html.ids
    for token in (
        "aria-expanded", "Escape", 'backdrop.addEventListener("click",close)',
        'sidebar.querySelectorAll(".nav-link")',
    ):
        assert token in js, token
