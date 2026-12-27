#!/usr/bin/env python3
"""Verify live build identity, hashed JS/CSS manifest references, and served bytes."""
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


def get(base_url: str, path: str):
    request = urllib.request.Request(
        base_url.rstrip("/") + path,
        headers={"Cache-Control": "no-cache", "Pragma": "no-cache", "User-Agent": "CryptoScope-deploy-verifier/1.0"},
    )
    with urllib.request.urlopen(request, timeout=25) as response:
        return response.status, response.read(), response.headers


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", required=True)
    parser.add_argument("--origin-url", default="")
    parser.add_argument("--expected-commit", required=True)
    args = parser.parse_args()
    nonce = urllib.parse.quote(args.expected_commit, safe="")
    fingerprint_base = args.origin_url or args.base_url
    status, api_body, _ = get(fingerprint_base, f"/api/build/version?verify={nonce}")
    if status != 200:
        raise SystemExit(f"Build fingerprint endpoint returned HTTP {status}")
    commit = str(json.loads(api_body).get("commit") or "").lower()
    if commit != args.expected_commit.lower():
        raise SystemExit(f"Live API fingerprint mismatch: expected {args.expected_commit}, got {commit or 'missing'}")

    status, manifest_body, _ = get(args.base_url, f"/static/asset-manifest.json?verify={nonce}")
    if status != 200:
        raise SystemExit(f"Asset manifest returned HTTP {status}")
    manifest = json.loads(manifest_body)
    logical_assets = (
        "style.css",
        "js/pages/market-tools.js",
        "js/copilot/controller.js",
        "js/pages/analysis.js",
    )
    entries = {}
    for logical_name in logical_assets:
        entry = manifest.get("assets", {}).get(logical_name)
        if not isinstance(entry, dict) or not entry.get("url") or not entry.get("sha256"):
            raise SystemExit(f"Manifest has no hashed asset entry for {logical_name}")
        entries[logical_name] = entry

    page_specs = (
        ("/risk-calculator", "Risk Calculator"),
        ("/ai-research", "Smart Analyst"),
        ("/analysis", "Asset Intelligence"),
    )
    pages = {}
    for route, label in page_specs:
        status, body, _ = get(args.base_url, f"{route}?verify={nonce}")
        if status != 200:
            raise SystemExit(f"{label} HTML returned HTTP {status}")
        page = AssetParser()
        page.feed(body.decode("utf-8"))
        pages[route] = page

    required_refs = {
        "style.css": ("/risk-calculator", "/ai-research", "/analysis"),
        "js/pages/market-tools.js": ("/risk-calculator", "/ai-research"),
        "js/copilot/controller.js": ("/ai-research",),
        "js/pages/analysis.js": ("/analysis",),
    }
    loaded_hashed_js = []
    loaded_hashed_css = []
    for logical_name, routes in required_refs.items():
        entry = entries[logical_name]
        for route in routes:
            page = pages[route]
            refs = page.stylesheets if logical_name.endswith(".css") else page.sources
            if entry["url"] not in refs:
                raise SystemExit(f"{route} HTML does not reference manifest asset {entry['url']}")
        asset_path = entry["url"] + "?verify=" + nonce
        print(f"Verifying hashed asset {logical_name}: {entry['url']} ({entry.get('size', 'unknown')} bytes)", flush=True)
        last_error = None
        for attempt in range(1, 4):
            try:
                status, asset_body, _ = get(args.base_url, asset_path)
                last_error = None
                break
            except Exception as exc:
                last_error = exc
                if attempt < 3:
                    print(f"Asset fetch attempt {attempt}/3 failed for {logical_name}: {type(exc).__name__}: {exc}; retrying.", flush=True)
                    time.sleep(2)
        if last_error is not None:
            raise SystemExit(f"Unable to fetch hashed asset {logical_name} ({entry['url']}) after 3 attempts: {type(last_error).__name__}: {last_error}")
        if status != 200:
            raise SystemExit(f"Hashed asset returned HTTP {status}: {entry['url']}")
        digest = hashlib.sha256(asset_body).hexdigest()
        if digest != entry["sha256"]:
            raise SystemExit(f"Hashed asset content mismatch for {logical_name}: manifest {entry['sha256']}, live {digest}")
        record = {
            "logical_name": logical_name,
            "url": entry["url"],
            "sha256": digest,
            "http_status": status,
        }
        (loaded_hashed_css if logical_name.endswith(".css") else loaded_hashed_js).append(record)

    print(json.dumps({
        "status": "PASS",
        "commit": commit,
        "loaded_hashed_js": loaded_hashed_js,
        "loaded_hashed_css": loaded_hashed_css,
        "manifest_http_status": 200,
        "risk_calculator_html_http_status": 200,
        "smart_analyst_html_http_status": 200,
        "asset_intelligence_html_http_status": 200,
    }, sort_keys=True))


if __name__ == "__main__":
    main()
