#!/usr/bin/env bash
# Regenerate the downloadable browser-extension zip served by the web app.
# The Browser tab's "Download extension" button links to /marshal-extension.zip,
# which is this file. Re-run whenever packages/browser-extension changes.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/packages"
OUT="$ROOT/apps/web/public/marshal-extension.zip"

cd "$SRC"
rm -f "$OUT"
zip -rq "$OUT" browser-extension -x "*.DS_Store"

VERSION="$(grep '"version"' browser-extension/manifest.json | head -1 | sed -E 's/.*"version"[^"]*"([^"]+)".*/\1/')"
echo "Packed browser-extension v$VERSION -> $OUT ($(du -h "$OUT" | cut -f1))"
