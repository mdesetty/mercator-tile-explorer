#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -lt 2 ]; then
  echo "Usage: npm run extract-region -- <name> <minLon,minLat,maxLon,maxLat> [maxZoom]"
  echo "Example (Tokyo Bay, z0-z14): npm run extract-region -- tokyo 139.2,35.4,140.2,36.0 14"
  exit 1
fi

NAME="$1"
BBOX="$2"
MAXZOOM="${3:-14}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(dirname "$SCRIPT_DIR")"
OUT_FILE="$ROOT_DIR/tiles/${NAME}.pmtiles"

if [ -x "$ROOT_DIR/bin/pmtiles" ]; then
  PMTILES_BIN="$ROOT_DIR/bin/pmtiles"
elif command -v pmtiles >/dev/null 2>&1; then
  PMTILES_BIN="$(command -v pmtiles)"
else
  echo "Error: pmtiles CLI not found. Install from https://github.com/protomaps/go-pmtiles/releases or place the binary at $ROOT_DIR/bin/pmtiles"
  exit 1
fi

LATEST_KEY="$(curl -s https://build-metadata.protomaps.dev/builds.json | node -e "const d = JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(d[d.length - 1].key);")"
SOURCE_URL="https://build.protomaps.com/${LATEST_KEY}"

echo "Extracting ${NAME} (bbox=${BBOX}, maxzoom=${MAXZOOM}) from ${SOURCE_URL}..."
"$PMTILES_BIN" extract --bbox="$BBOX" --maxzoom="$MAXZOOM" "$SOURCE_URL" "$OUT_FILE"
echo "Saved to $OUT_FILE — reload the app or pick '${NAME}' in the basemap switcher!"
