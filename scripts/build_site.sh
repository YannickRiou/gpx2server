#!/usr/bin/env bash
# Assemble the GitHub Pages site: the form (docs/), the Python engine that the page runs in the
# browser with Pyodide, the fonts and the theme thumbnails. Everything is served from the same
# origin, at the versions pinned by the submodules.
#
#   build_site.sh [_site]
#
# GPX2MAP, GPX2ANIM and GPX2CORE may point to other checkouts (local tests).
set -euo pipefail
OUT="${1:-_site}"
HERE="$(cd "$(dirname "$0")/.." && pwd)"
MAP="${GPX2MAP:-$HERE/gpx2map}"
ANIM="${GPX2ANIM:-$HERE/gpx2anim}"
CORE="${GPX2CORE:-$MAP/core}"
[[ -f "$CORE/engine.py" ]] || { echo "engine.py is missing: git submodule update --init --recursive"; exit 1; }

rm -rf "$OUT"
mkdir -p "$OUT/engine/core" "$OUT/themes"
cp -r "$HERE/docs/." "$OUT/"
cp "$CORE/engine.py" "$CORE/render.py" "$OUT/engine/core/"
cp "$MAP/gpx2map.py" "$ANIM/gpx2anim.py" "$OUT/engine/"
for f in "$MAP"/examples/ayguelongue_*.png; do
    t="$(basename "$f" .png)"; cp "$f" "$OUT/themes/${t#ayguelongue_}.png"
done
bash "$HERE/scripts/fonts.sh" "$OUT/engine/core/fonts"
touch "$OUT/.nojekyll"
find "$OUT" -type f | sort
