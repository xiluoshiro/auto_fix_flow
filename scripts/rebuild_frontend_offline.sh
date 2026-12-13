#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [[ -d "${SCRIPT_DIR}/frontend" ]]; then
  BASE_DIR="${SCRIPT_DIR}"
elif [[ -d "${SCRIPT_DIR}/../frontend" ]]; then
  BASE_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
else
  echo "ERROR: frontend/ directory not found near ${SCRIPT_DIR}" >&2
  exit 1
fi

FRONTEND_DIR="${BASE_DIR}/frontend"
BUILDER_IMAGE="${BUILDER_IMAGE:-autofixflow-frontend-builder:latest}"
RUNTIME_IMAGE="${RUNTIME_IMAGE:-autofixflow-frontend:latest}"
PACK_IMAGE=0

for arg in "$@"; do
  case "$arg" in
    --pack-image)
      PACK_IMAGE=1
      ;;
    -h|--help)
      echo "Usage: $0 [--pack-image]"
      echo "  Builds frontend/dist/ offline using ${BUILDER_IMAGE}."
      echo "  --pack-image  Also repackages ${RUNTIME_IMAGE} completely offline."
      exit 0
      ;;
    *)
      echo "Unknown option: $arg" >&2
      exit 2
      ;;
  esac
done

if ! docker image inspect "${BUILDER_IMAGE}" >/dev/null 2>&1; then
  echo "ERROR: ${BUILDER_IMAGE} not found. Run: docker load -i autofixflow-frontend-builder.tar" >&2
  exit 1
fi

mkdir -p "${FRONTEND_DIR}/dist"

echo "[1/2] Building frontend/dist/ offline via ${BUILDER_IMAGE}..."
DOCKER_MOUNTS=(
  -v "${FRONTEND_DIR}/src:/app/src"
  -v "${FRONTEND_DIR}/public:/app/public"
  -v "${FRONTEND_DIR}/index.html:/app/index.html"
  -v "${FRONTEND_DIR}/dist:/app/dist"
)
for cfg_file in tsconfig.json tsconfig.app.json tsconfig.node.json vite.config.ts tailwind.config.js postcss.config.js; do
  if [[ -f "${FRONTEND_DIR}/${cfg_file}" ]]; then
    DOCKER_MOUNTS+=(-v "${FRONTEND_DIR}/${cfg_file}:/app/${cfg_file}")
  fi
done

docker run --rm "${DOCKER_MOUNTS[@]}" "${BUILDER_IMAGE}" npm run build
echo "Built offline assets at: ${FRONTEND_DIR}/dist"

if [[ "${PACK_IMAGE}" -eq 1 ]]; then
  if ! docker image inspect "${RUNTIME_IMAGE}" >/dev/null 2>&1; then
    echo "ERROR: Base runtime image ${RUNTIME_IMAGE} not found locally." >&2
    exit 1
  fi
  echo "[2/2] Repackaging ${RUNTIME_IMAGE} completely offline (DOCKER_BUILDKIT=0)..."
  TMP_DF="$(mktemp "${FRONTEND_DIR}/.Dockerfile.offline.XXXXXX")"
  cleanup() {
    rm -f "${TMP_DF}"
  }
  trap cleanup EXIT

  cat > "${TMP_DF}" <<EOF
FROM ${RUNTIME_IMAGE}
COPY dist/ /usr/share/nginx/html/
COPY nginx.conf /etc/nginx/conf.d/default.conf
EOF

  DOCKER_BUILDKIT=0 docker build -f "${TMP_DF}" -t "${RUNTIME_IMAGE}" "${FRONTEND_DIR}"
  echo "Updated ${RUNTIME_IMAGE}. Restart with:"
  echo "  docker-compose -f docker-compose.prod.yml up -d frontend"
else
  echo "[2/2] Skipped image repackaging (--pack-image not set)."
  echo "You can mount ./frontend/dist:/usr/share/nginx/html:ro or rerun with --pack-image."
fi
