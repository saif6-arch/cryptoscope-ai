#!/usr/bin/env python3
"""Compare a running CryptoScope deployment's exposed build SHA with an expected commit."""
import argparse
import json
import sys
import urllib.error
import urllib.request


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", required=True)
    parser.add_argument("--expected-commit", required=True)
    args = parser.parse_args()
    url = args.base_url.rstrip("/") + "/api/build/version"
    request = urllib.request.Request(url, headers={"Accept": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            payload = json.loads(response.read().decode("utf-8"))
    except (urllib.error.URLError, TimeoutError, ValueError) as exc:
        print(json.dumps({"status": "FAIL", "url": url, "error": str(exc)}))
        return 1
    actual = payload.get("commit")
    result = {
        "status": "PASS" if actual == args.expected_commit else "FAIL",
        "expected_commit": args.expected_commit,
        "actual_commit": actual,
        "version": payload.get("version"),
        "pages_available": payload.get("pages_available"),
        "pages_expected": payload.get("pages_expected"),
    }
    print(json.dumps(result, indent=2))
    return 0 if result["status"] == "PASS" else 1


if __name__ == "__main__":
    sys.exit(main())
