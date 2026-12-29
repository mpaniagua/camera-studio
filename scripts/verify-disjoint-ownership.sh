#!/usr/bin/env bash
# scripts/verify-disjoint-ownership.sh
# Uso: ./scripts/verify-disjoint-ownership.sh <rama_base> <rama_worker_1> <rama_worker_2> ...
set -euo pipefail

if [ "$#" -lt 2 ]; then
  echo "Uso: $0 <rama_base> <rama_worker_1> [rama_worker_2 ...]"
  exit 1
fi

BASE_BRANCH="$1"
shift

TMP_FILE="$(mktemp)"
trap 'rm -f "$TMP_FILE"' EXIT

for BRANCH in "$@"; do
  git diff --name-only "${BASE_BRANCH}...${BRANCH}" | while read -r FILE; do
    if [[ -n "$FILE" ]]; then
      echo "${FILE}|${BRANCH}" >> "$TMP_FILE"
    fi
  done
done

COLLISIONS=$(cut -d'|' -f1 "$TMP_FILE" | sort | uniq -d || true)

if [[ -n "$COLLISIONS" ]]; then
  echo "ERROR SDD SWARM: Se detectaron colisiones de escritura entre workers:"
  for FILE in $COLLISIONS; do
    OWNERS=$(grep "^${FILE}|" "$TMP_FILE" | cut -d'|' -f2 | tr '\n' ' ')
    echo "  - ${FILE} modificado por: ${OWNERS}"
  done
  exit 1
fi

echo "[SDD Swarm Gate] Propiedad disjunta verificada (0 colisiones entre $# ramas worker)."
