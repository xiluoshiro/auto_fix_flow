#!/usr/bin/env bash
# Capture compact gdb-cli snapshot locally on Machine 2/3 (zero-dependency, <=32KB output).
# Usage:
#   gdb_snapshot.sh --pid <pid> [--binary /path/to/bin] [--max-bytes 32768]
#   gdb_snapshot.sh --core <core_path> --binary /path/to/bin [--max-bytes 32768]

set -euo pipefail

PID=""
CORE=""
BINARY=""
MAX_BYTES="${MAX_BYTES:-32768}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --pid)
      PID="$2"
      shift 2
      ;;
    --core)
      CORE="$2"
      shift 2
      ;;
    --binary)
      BINARY="$2"
      shift 2
      ;;
    --max-bytes)
      MAX_BYTES="$2"
      shift 2
      ;;
    *)
      echo "Unknown argument: $1" >&2
      exit 2
      ;;
  esac
done

if ! command -v gdb >/dev/null 2>&1; then
  echo "[gdb_snapshot] gdb not found in PATH" >&2
  exit 127
fi

GDB_ARGS=(-batch -nx -ex "set pagination off" -ex "set print pretty on" -ex "thread apply all bt" -ex "info locals" -ex "info registers")

if [[ -n "$PID" ]]; then
  if [[ -n "$BINARY" ]]; then
    gdb "${GDB_ARGS[@]}" "$BINARY" "$PID" 2>&1 | head -c "$MAX_BYTES"
  else
    gdb "${GDB_ARGS[@]}" -p "$PID" 2>&1 | head -c "$MAX_BYTES"
  fi
elif [[ -n "$CORE" && -n "$BINARY" ]]; then
  gdb "${GDB_ARGS[@]}" "$BINARY" "$CORE" 2>&1 | head -c "$MAX_BYTES"
else
  echo "Specify either --pid <pid> or (--core <core> --binary <bin>)" >&2
  exit 2
fi
