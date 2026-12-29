#!/usr/bin/env python3
"""Verify live build identity, manifest hashes, and HTML/runtime asset injection."""
from __future__ import annotations

import argparse
import hashlib
import html.parser
import json
import urllib.parse
import urllib.request
import time


class AssetParser(html.parser.HTMLParser):
    def __init__(self):
        super().__init__()
        self.sources = []
        self.stylesheets = []

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        if tag.lower() == "script":
            source = attributes.get("src")
            if source:
                self.sources.append(source)
        elif tag.lower() == "link":
            rel = attributes.get("rel", "").lower().split()
            href = attributes.get("href")
            if href and "stylesheet" in rel:
                self.stylesheets.append(href)


def get(base_url: str, path: str, attempts: int = 4):
    request = urllib.request.Request(
        base_url.rstrip("/") + path,
        headers={"Cache-Control": "no-cache", "Pragma": "no-cache",
                 "Connection": "close",
                 "User-Agent": "CryptoScope-test-deploy-verifier/2.0"},
    )
    last_error = None
    for attempt in range(attempts):
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                return response.status, response.read(), response.headers
        except urllib.error.HTTPError as exc:
            if exc.code not in (502, 503, 504) or attempt == attempts - 1:
                raise
            last_error = exc
        except (urllib.error.URLError, TimeoutError) as exc:
            if attempt == attempts - 1:
                raise
            last_error = exc
        time.sleep(min(2 ** attempt, 4))
    raise last_error


def wait_for_runtime(base_url: str, expected_commit: str, nonce: str, attempts: int = 90, delay: int = 3):
    path = f"/api/build/version/?verify={nonce}"
    last_error = None
    for attempt in range(attempts):
        try:
            status, body, headers = get(base_url, path, attempts=1)
            payload = json.loads(body)
            commit = str(payload.get("commit") or "").lower()
            if status == 200 and commit == expected_commit.lower():
                return status, body, headers
            last_error = RuntimeError(f"Runtime reported unexpected build identity: {commit or payload}")
        except urllib.error.HTTPError as exc:
            if exc.code not in (502, 503, 504):
                raise
            last_error = exc
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
            last_error = exc
        if attempt + 1 < attempts:
            time.sleep(delay)
    raise SystemExit(f"Runtime did not become ready with expected build {expected_commit} after {attempts} checks: {last_error}")

def require_asset(manifest, logical):
    entry = manifest.get("assets", {}).get(logical)
    if not isinstance(entry, dict) or not entry.get("url") or not entry.get("sha256"):
        raise SystemExit(f"Manifest has no content-hashed asset entry for {logical}")
    if not entry["url"].startswith("/static/assets/"):
        raise SystemExit(f"Asset is not content-hashed: {logical} -> {entry['url']}")
    return entry


def verify_asset(base_url, logical, entry, nonce):
    status, body, _ = get(base_url, entry["url"] + "?verify=" + nonce)
    if status != 200:
        raise SystemExit(f"Hashed asset returned HTTP {status}: {entry['url']}")
    digest = hashlib.sha256(body).hexdigest()
    if digest != entry["sha256"]:
        raise SystemExit(f"Hashed asset content mismatch for {logical}: manifest {entry['sha256']}, live {digest}")
    return {"logical_name": logical, "url": entry["url"], "sha256": digest, "http_status": status}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", required=True)
    parser.add_argument("--expected-commit", required=True)
    args = parser.parse_args()
    nonce = urllib.parse.quote(args.expected_commit, safe="")

    status, api_body, _ = wait_for_runtime(args.base_url, args.expected_commit, nonce)
    commit = str(json.loads(api_body).get("commit") or "").lower()
    if status != 200 or commit != args.expected_commit.lower():
        raise SystemExit("Live API fingerprint mismatch: expected " + args.expected_commit + ", got " + (commit or "missing"))

    status, manifest_body, _ = get(args.base_url, f"/static/asset-manifest.json?verify={nonce}")
    if status != 200:
        raise SystemExit(f"Asset manifest returned HTTP {status}")
    manifest = json.loads(manifest_body)
    logical_assets = (
        "app.js", "style.css", "js/pages/analysis.js",
        "js/shared/theme.js", "js/pages/market-tools.js",
        "js/copilot/controller.js",
    )
    manifest_assets = manifest.get("assets", {})
    if not isinstance(manifest_assets, dict) or not manifest_assets:
        raise SystemExit("Live asset manifest has no hashed assets")
    entries = {name: require_asset(manifest, name) for name in logical_assets}

    pages = {}
    page_specs = (("/dashboard", "Dashboard"), ("/ai-research", "Smart Analyst"), ("/analysis", "Asset Intelligence"))
    for route, label in page_specs:
        status, body, _ = get(args.base_url, f"{route}?verify={nonce}")
        if status != 200:
            raise SystemExit(f"{label} HTML returned HTTP {status}")
        parsed = AssetParser()
        parsed.feed(body.decode("utf-8"))
        pages[route] = parsed

    dashboard_status, dashboard_body, _ = get(args.base_url, f"/dashboard?verify={nonce}")
    if dashboard_status != 200 or b'id="six-assets-grid"' not in dashboard_body:
        raise SystemExit("Dashboard does not expose the nine-asset watchlist container")

    required_html_refs = {
        "app.js": ("/analysis",),
        "style.css": ("/dashboard", "/analysis", "/ai-research"),
        "js/shared/theme.js": ("/ai-research",),
        "js/pages/market-tools.js": ("/ai-research",),
        "js/copilot/controller.js": ("/ai-research",),
    }
    for logical, routes in required_html_refs.items():
        entry = entries[logical]
        for route in routes:
            parsed = pages[route]
            refs = parsed.stylesheets if logical.endswith(".css") else parsed.sources
            if entry["url"] not in refs:
                raise SystemExit(f"{route} HTML does not reference manifest asset {entry['url']} for {logical}")

    # The analysis page's app.js is the module loader. It injects analysis.js
    # dynamically by resolving the logical module against this same manifest.
    status, loader_body, _ = get(args.base_url, entries["app.js"]["url"] + "?verify=" + nonce)
    if status != 200:
        raise SystemExit(f"Hashed app module loader returned HTTP {status}")
    loader_text = loader_body.decode("utf-8")
    if '"pages/analysis.js"' not in loader_text and "'pages/analysis.js'" not in loader_text:
        raise SystemExit("Hashed app.js does not declare the analysis page module for dynamic injection")

    verified = []
    for logical in sorted(manifest_assets):
        entry = require_asset(manifest, logical)
        verified.append(verify_asset(args.base_url, logical, entry, nonce))

    print(json.dumps({
        "status": "PASS",
        "commit": commit,
        "manifest_http_status": 200,
        "manifest_asset_count": len(manifest_assets),
        "dashboard_html_http_status": dashboard_status,
        "analysis_html_http_status": 200,
        "ai_research_html_http_status": 200,
        "hashed_html_injections": {
            "/analysis": [entries["app.js"]["url"], entries["style.css"]["url"]],
            "/ai-research": [entries["js/shared/theme.js"]["url"],
                             entries["js/pages/market-tools.js"]["url"],
                             entries["js/copilot/controller.js"]["url"],
                             entries["style.css"]["url"]],
        },
        "analysis_dynamic_module": entries["js/pages/analysis.js"]["url"],
        "verified_assets": verified,
        "loaded_hashed_js": [item for item in verified if item["logical_name"].endswith(".js")],
        "loaded_hashed_css": [item for item in verified if item["logical_name"].endswith(".css")],
        "note": "HTML references are checked directly; dynamic analysis.js injection is confirmed by the Chromium smoke test after modulesReady.",
    }, sort_keys=True))


if __name__ == "__main__":
    main()
