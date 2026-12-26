#!/usr/bin/env python3
"""Verify public HTTP entrypoint, manifest references, hashed JS bytes, and build identity."""
from __future__ import annotations

import argparse
import hashlib
import html.parser
import json
import urllib.parse
import urllib.request


class ScriptParser(html.parser.HTMLParser):
    def __init__(self):
        super().__init__()
        self.sources = []

    def handle_starttag(self, tag, attrs):
        if tag.lower() == "script":
            source = dict(attrs).get("src")
            if source:
                self.sources.append(source)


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
        "js/pages/market-tools.js",
        "js/copilot/engine.js",
        "js/copilot/controller.js",
    )
    entries = {}
    for logical_name in logical_assets:
        entry = manifest.get("assets", {}).get(logical_name)
        if not isinstance(entry, dict) or not entry.get("url") or not entry.get("sha256"):
            raise SystemExit(f"Manifest has no hashed JavaScript entry for {logical_name}")
        entries[logical_name] = entry

    status, risk_page_body, _ = get(args.base_url, f"/risk-calculator?verify={nonce}")
    if status != 200:
        raise SystemExit(f"Risk Calculator HTML returned HTTP {status}")
    risk_page = ScriptParser()
    risk_page.feed(risk_page_body.decode("utf-8"))

    status, copilot_page_body, _ = get(args.base_url, f"/ai-research?verify={nonce}")
    if status != 200:
        raise SystemExit(f"Local Copilot HTML returned HTTP {status}")
    copilot_page = ScriptParser()
    copilot_page.feed(copilot_page_body.decode("utf-8"))

    expected_pages = {
        "js/pages/market-tools.js": risk_page.sources,
        "js/copilot/engine.js": copilot_page.sources,
        "js/copilot/controller.js": copilot_page.sources,
    }
    loaded_hashed_js = []
    for logical_name, sources in expected_pages.items():
        entry = entries[logical_name]
        if entry["url"] not in sources:
            page_name = "Risk Calculator" if logical_name == "js/pages/market-tools.js" else "Local Copilot"
            raise SystemExit(f"{page_name} HTML does not reference manifest asset {entry['url']}")
        status, asset_body, _ = get(args.base_url, entry["url"] + "?verify=" + nonce)
        if status != 200:
            raise SystemExit(f"Hashed JavaScript asset returned HTTP {status}: {entry['url']}")
        digest = hashlib.sha256(asset_body).hexdigest()
        if digest != entry["sha256"]:
            raise SystemExit(f"Hashed asset content mismatch for {logical_name}: manifest {entry['sha256']}, live {digest}")
        loaded_hashed_js.append({
            "logical_name": logical_name,
            "url": entry["url"],
            "sha256": digest,
            "http_status": status,
        })

    print(json.dumps({
        "status": "PASS",
        "commit": commit,
        "loaded_hashed_js": loaded_hashed_js,
        "manifest_http_status": 200,
        "risk_calculator_html_http_status": 200,
        "local_copilot_html_http_status": 200,
    }, sort_keys=True))

if __name__ == "__main__":
    main()
