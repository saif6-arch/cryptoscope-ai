#!/usr/bin/env python3
"""Verify the live build identity, page asset references, manifest hashes, and cache policy."""
import argparse
import hashlib
import json
import re
import sys
import urllib.error
import urllib.request
import urllib.parse


def fetch(url, accept="*/*"):
    request = urllib.request.Request(url, headers={
        "Accept": accept,
        "Cache-Control": "no-cache, no-store",
        "Pragma": "no-cache",
        "User-Agent": "CryptoScope-deploy-verifier/2.0",
    })
    with urllib.request.urlopen(request, timeout=25) as response:
        return response.read(), {key.lower(): value for key, value in response.headers.items()}, response.status


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", required=True)
    parser.add_argument("--expected-commit", required=True)
    args = parser.parse_args()
    base = args.base_url.rstrip("/")
    nonce = urllib.parse.quote(args.expected_commit, safe="")
    evidence = {"expected_commit": args.expected_commit, "pages": {}}
    try:
        raw, version_headers, status = fetch(base + f"/api/build/version?verify={nonce}", "application/json")
        payload = json.loads(raw.decode("utf-8"))
        actual = payload.get("commit")
        evidence.update({
            "actual_commit": actual,
            "version": payload.get("version"),
            "pages_available": payload.get("pages_available"),
            "pages_expected": payload.get("pages_expected"),
            "version_cache_control": version_headers.get("cache-control", ""),
            "version_http_status": status,
        })
        manifest_raw, manifest_headers, manifest_status = fetch(
            base + f"/static/asset-manifest.json?verify={nonce}", "application/json"
        )
        manifest = json.loads(manifest_raw.decode("utf-8"))
        assets = manifest.get("assets", {})
        evidence["manifest"] = {
            "http_status": manifest_status,
            "cache_control": manifest_headers.get("cache-control", ""),
            "asset_count": len(assets),
        }
        problems = []
        if actual != args.expected_commit:
            problems.append("served build commit does not match expected SHA")
        if "no-store" not in evidence["version_cache_control"].lower():
            problems.append("build version endpoint is not no-store")
        if "no-store" not in evidence["manifest"]["cache_control"].lower():
            problems.append("asset manifest is not no-store")
        for page in ("dashboard", "analysis"):
            html_raw, html_headers, html_status = fetch(
                base + f"/{page}?verify={nonce}", "text/html"
            )
            html = html_raw.decode("utf-8", "replace")
            scripts = re.findall(r'<script[^>]*src=["\']([^"\']+)["\'][^>]*>', html, re.I)
            styles = re.findall(r'<link[^>]*href=["\']([^"\']+\.css(?:\?[^"\']*)?)["\'][^>]*>', html, re.I)
            app_src = next((src for src in scripts if re.search(r"/app(?:\.[a-f0-9]{16})?\.js$", src)), None)
            style_src = next((src for src in styles if re.search(r"/style(?:\.[a-f0-9]{16})?\.css$", src)), None)
            expected_app = assets.get("app.js", {}).get("url")
            expected_style = assets.get("style.css", {}).get("url")
            page_record = {
                "http_status": html_status,
                "cache_control": html_headers.get("cache-control", ""),
                "script_src": scripts,
                "app_script_src": app_src,
                "stylesheet_href": style_src,
                "manifest_app_url": expected_app,
                "manifest_style_url": expected_style,
            }
            evidence["pages"][page] = page_record
            if html_status != 200:
                problems.append(f"/{page} returned HTTP {html_status}")
            if "no-store" not in page_record["cache_control"].lower():
                problems.append(f"/{page} HTML is not no-store")
            if app_src != expected_app:
                problems.append(f"/{page} app script does not match manifest")
            if style_src != expected_style:
                problems.append(f"/{page} stylesheet does not match manifest")
        # Confirm that the manifest's exact content hashes match the served immutable files.
        for logical in ("app.js", "style.css", "js/pages/analysis.js", "js/shared/numeric-polling.js"):
            entry = assets.get(logical)
            if not entry:
                problems.append(f"manifest is missing {logical}")
                continue
            asset_raw, asset_headers, asset_status = fetch(base + entry["url"], "*/*")
            digest = hashlib.sha256(asset_raw).hexdigest()
            if asset_status != 200 or digest != entry.get("sha256"):
                problems.append(f"served asset hash mismatch for {logical}")
            if "immutable" not in asset_headers.get("cache-control", "").lower():
                problems.append(f"hashed asset {logical} is not immutable-cacheable")
        evidence["service_worker"] = {
            "note": "Registration/control status is checked in the live Chromium browser smoke test."
        }
        evidence["status"] = "PASS" if not problems else "FAIL"
        evidence["problems"] = problems
        print(json.dumps(evidence, indent=2))
        return 0 if not problems else 1
    except (urllib.error.URLError, TimeoutError, ValueError, KeyError) as exc:
        evidence.update({"status": "FAIL", "error": str(exc)})
        print(json.dumps(evidence, indent=2))
        return 1


if __name__ == "__main__":
    sys.exit(main())
