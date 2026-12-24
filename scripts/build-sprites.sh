#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT_DIR="${ROOT_DIR}/static/sprites"
mkdir -p "${OUT_DIR}"

node --experimental-strip-types "${ROOT_DIR}/scripts/build-equipment-icons.ts"

if command -v spreet >/dev/null 2>&1; then
    spreet "${ROOT_DIR}/icons" "${OUT_DIR}/power"
    spreet --retina "${ROOT_DIR}/icons" "${OUT_DIR}/power@2x"
elif command -v podman >/dev/null 2>&1; then
    podman run --rm -v "${ROOT_DIR}:/work:Z" ghcr.io/flother/spreet:latest /work/icons /work/static/sprites/power
    podman run --rm -v "${ROOT_DIR}:/work:Z" ghcr.io/flother/spreet:latest --retina /work/icons /work/static/sprites/power@2x
elif command -v docker >/dev/null 2>&1; then
    docker run --rm -v "${ROOT_DIR}:/work" ghcr.io/flother/spreet:latest /work/icons /work/static/sprites/power
    docker run --rm -v "${ROOT_DIR}:/work" ghcr.io/flother/spreet:latest --retina /work/icons /work/static/sprites/power@2x
else
    echo "error: install spreet (cargo install spreet) or provide podman/docker" >&2
    exit 1
fi

echo "Built sprites in ${OUT_DIR}"
