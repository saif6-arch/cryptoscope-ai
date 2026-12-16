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
        help="Continue diagnostics when the host does not expose a commit SHA; this does not verify deployment identity.",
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
        status = "UNKNOWN"
        exit_code = 0
        message = "Host does not expose a build commit; live checks may continue, but deployment identity is unverified."
    else:
        status = "PASS" if actual == args.expected_commit else "FAIL"
        exit_code = 0 if status == "PASS" else 1
        message = None
    result = {
        "status": status,
        "expected_commit": args.expected_commit,
        "actual_commit": actual,
        "version": payload.get("version"),
        "pages_available": payload.get("pages_available"),
        "pages_expected": payload.get("pages_expected"),
    }
    if message:
        result["message"] = message
    print(json.dumps(result, indent=2))
    return exit_code


if __name__ == "__main__":
    sys.exit(main())
