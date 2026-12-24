#!/usr/bin/env bash
set -euo pipefail
tmpdir="$(mktemp -d)"
trap 'rm -rf "$tmpdir"' EXIT
npx --yes esbuild@0.25.0 static/style.css --minify --outfile="$tmpdir/style.css"
cp "$tmpdir/style.css" static/style.css
while IFS= read -r -d '' source; do
  relative="${source#static/}"
  target="$tmpdir/$relative"
  mkdir -p "$(dirname "$target")"
  npx --yes esbuild@0.25.0 "$source" --minify --outfile="$target"
  cp "$target" "$source"
done < <(find static -type f -name '*.js' -print0)
