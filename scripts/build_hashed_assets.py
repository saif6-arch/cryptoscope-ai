#!/usr/bin/env python3
"""Generate immutable content-hashed JavaScript/CSS assets and rewrite HTML references."""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
from pathlib import Path

REFERENCE = re.compile(
    r"""(?P<quote>["'])(?P<url>/static/(?!assets/)[A-Za-z0-9_./-]+\.(?:js|css))(?P<query>\?[^"']*)?(?P=quote)"""
)

HASHED_REFERENCE = re.compile(
    r"""(?P<quote>["'])/static/assets/(?P<logical>[A-Za-z0-9_./-]+?)\.[a-f0-9]{16}\.(?P<ext>js|css)(?P<query>\?[^"']*)?(?P=quote)"""
)


def build(static_root: Path) -> dict:
    static_root = static_root.resolve()
    assets_root = static_root / "assets"
    if assets_root.exists():
        shutil.rmtree(assets_root)
    assets_root.mkdir(parents=True)

    sources = sorted(
        path for suffix in ("*.js", "*.css")
        for path in static_root.rglob(suffix)
        if "assets" not in path.relative_to(static_root).parts
    )
    manifest = {"version": 1, "assets": {}}
    for source in sources:
        if not source.is_file():
            continue
        relative = source.relative_to(static_root).as_posix()
        content = source.read_bytes()
        digest = hashlib.sha256(content).hexdigest()
        extension = source.suffix
        if relative == "app.js":
            output_relative = f"assets/app.{digest[:16]}{extension}"
        elif relative == "style.css":
            output_relative = f"assets/style.{digest[:16]}{extension}"
        else:
            logical_parent = Path(relative).parent
            output_relative = (Path("assets") / logical_parent / f"{source.stem}.{digest[:16]}{extension}").as_posix()
        output = static_root / output_relative
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_bytes(content)
        manifest["assets"][relative] = {
            "url": "/static/" + output_relative,
            "sha256": digest,
            "size": len(content),
        }

    for html_path in sorted(static_root.rglob("*.html")):
        source = html_path.read_text(encoding="utf-8")

        # Normalize references from a previous build before deriving new hashes.
        # This keeps repeated builds correct after a source asset changes.
        source = HASHED_REFERENCE.sub(
            lambda match: (
                f'{match.group("quote")}/static/{match.group("logical")}.{match.group("ext")}'
                f'{match.group("query") or ""}{match.group("quote")}'
            ),
            source,
        )

        def replace_reference(match: re.Match) -> str:
            logical = match.group("url").removeprefix("/static/")
            entry = manifest["assets"].get(logical)
            if not entry:
                raise ValueError(f"HTML references an unbuilt asset: {logical} ({html_path})")
            return (
                match.group("quote")
                + entry["url"]
                + (match.group("query") or "")
                + match.group("quote")
            )

        rewritten = REFERENCE.sub(replace_reference, source)
        html_path.write_text(rewritten, encoding="utf-8")

    manifest_path = static_root / "asset-manifest.json"
    manifest_path.write_text(json.dumps(manifest, sort_keys=True, separators=(",", ":")) + "\n", encoding="utf-8")
    return manifest


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1] / "static")
    args = parser.parse_args()
    manifest = build(args.root)
    print(f"Generated {len(manifest['assets'])} immutable JS/CSS assets and {args.root / 'asset-manifest.json'}")


if __name__ == "__main__":
    main()
