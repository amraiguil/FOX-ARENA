#!/usr/bin/env bash
# Rig + export every character in blender/source_map.txt.
# Usage: blender/scripts/prepare_all.sh <raw_assets_dir> [python-with-bpy]
# Each line of source_map.txt: <source_folder> <landmark_file_stem> <game_id>
set -euo pipefail
RAW="$1"; PY="${2:-python3}"
HERE="$(cd "$(dirname "$0")/.." && pwd)"; ROOT="$(cd "$HERE/.." && pwd)"
mkdir -p "$ROOT/public/assets/ui/portraits" "$HERE/validation/reports"
while read -r folder stem id; do
  [ -z "$folder" ] && continue
  case "$folder" in \#*) continue;; esac
  src=$(ls "$RAW/$folder"/*.fbx | head -1)
  mkdir -p "$ROOT/public/assets/characters/$id"
  echo "== $id <- $src"
  "$PY" -I "$HERE/scripts/prepare_character.py" "$src" "$HERE/landmarks/$stem.json" \
     "$ROOT/public/assets/characters/$id/$id.glb" "$ROOT/public/assets/ui/portraits/$id.png" 45000 \
     2>&1 | grep PREP_REPORT | sed 's/^PREP_REPORT //' > "$HERE/validation/reports/$id.json"
  cat "$HERE/validation/reports/$id.json"
done < "$HERE/source_map.txt"
