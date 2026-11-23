#!/usr/bin/env bash
# Package dist/ for hosts that only serve common web file types (e.g. Claude artifacts):
# converts .glb models to embedded glTF JSON and rewrites the bundle's model paths.
# Usage: npm run build && scripts/package-artifact.sh <out_dir>
set -euo pipefail
OUT="$1"; ROOT="$(cd "$(dirname "$0")/.." && pwd)"
rm -rf "$OUT" && cp -r "$ROOT/dist" "$OUT"
find "$OUT" -type d -empty -delete
for g in "$OUT"/assets/characters/*/*.glb "$OUT"/assets/hub/*/*.glb "$OUT"/assets/arenas/*/*.glb; do python3 "$ROOT/scripts/glb_to_embedded_gltf.py" "$g" "${g%.glb}.gltf.json" && rm "$g"; done
sed -i 's#\.glb"#.gltf.json"#g; s#\.glb`#.gltf.json`#g' "$OUT"/assets/index-*.js
python3 - "$OUT/index.html" <<'PY'
import re, sys
p = sys.argv[1]; s = open(p).read()
head = re.search(r'<head>(.*)</head>', s, re.S).group(1)
body = re.search(r'<body>(.*)</body>', s, re.S).group(1)
head = re.sub(r'\s*<meta charset="UTF-8" />', '', head)
head = re.sub(r'\s*<meta name="viewport"[^>]*>', '', head).replace('<title>FOX FIGHTERS</title>', '')
open(p, 'w').write('<title>FOX FIGHTERS</title>\n<meta name="claude:viewport-fit-sides" content="cover">\n' + head.strip() + '\n' + body.strip() + '\n')
PY
echo "packaged into $OUT"
