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
    parser.add_argument(
        "--allow-unknown",
        action="store_true",
        help="Report a missing build SHA as UNVERIFIED (exit 2), not as a mismatch.",
    )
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
    if actual is None and args.allow_unknown:
        result = {
            "status": "UNVERIFIED",
            "reason": "The deployment exposes no build SHA; runtime checks must establish service health separately.",
            "expected_commit": args.expected_commit,
            "actual_commit": None,
            "version": payload.get("version"),
            "pages_available": payload.get("pages_available"),
            "pages_expected": payload.get("pages_expected"),
        }
        print(json.dumps(result, indent=2))
        return 2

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
