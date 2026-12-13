#!/usr/bin/env bash
set -euo pipefail

BUNDLE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TAR_FILE="${BUNDLE_DIR}/autofixflow-images.tar"

echo "[1/3] Checking Docker and docker-compose..."
if ! command -v docker >/dev/null 2>&1; then
  echo "ERROR: docker not found in PATH" >&2
  exit 1
fi
if ! command -v docker-compose >/dev/null 2>&1; then
  echo "WARNING: docker-compose not found in PATH (required for startup)" >&2
fi

if [[ ! -f "$TAR_FILE" ]]; then
  echo "ERROR: $TAR_FILE not found" >&2
  exit 1
fi

if [[ -f "${BUNDLE_DIR}/SHA256SUMS.txt" ]] && command -v sha256sum >/dev/null 2>&1; then
  echo "[2/3] Verifying SHA256 checksum..."
  (cd "$BUNDLE_DIR" && sha256sum -c SHA256SUMS.txt)
else
  echo "[2/3] Skipping SHA256 check (SHA256SUMS.txt or sha256sum missing)."
fi

echo "[3/3] Loading offline Docker images via docker load..."
docker load -i "$TAR_FILE"

echo ""
echo "Loaded AutoFixFlow images:"
docker images | grep -E "autofixflow|postgres|valkey" || true

echo ""
echo "Next steps:"
echo "  - Machine 1 (Control Plane):"
echo "      cp .env.prod.example .env && vi .env"
echo "      docker-compose -f docker-compose.prod.yml up -d"
echo "  - Machine 2/3/N (Elastic Runner Node):"
echo "      cp .env.runner.example .env.runner && vi .env.runner"
echo "      mkdir -p /var/lib/autofix/ccache /var/lib/autofix/workspaces"
echo "      docker-compose -f docker-compose.runner.yml up -d"
