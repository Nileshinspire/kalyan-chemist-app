#!/usr/bin/env bash
# Export the Convex database and every uploaded file to one ZIP.
# The ZIP holds customer data. Never commit it. Store it in a private place.
#
# Usage:
#   bash scripts/backup-convex.sh            # dev deployment (the live one today)
#   bash scripts/backup-convex.sh --prod     # default production deployment
set -euo pipefail

cd "$(dirname "$0")/.."

EXTRA_FLAG=""
if [ "${1:-}" = "--prod" ]; then
  EXTRA_FLAG="--prod"
fi

STAMP=$(date -u +%Y-%m-%dT%H-%M-%SZ)
OUT="backups/convex-export-${STAMP}.zip"
mkdir -p backups

if [ -f .env.local ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env.local
  set +a
fi

echo "Exporting database and file storage to $OUT"
npx convex export --include-file-storage $EXTRA_FLAG --path "$OUT"

echo
echo "Done: $OUT"
ls -lh "$OUT"
echo "Documents: $(unzip -p "$OUT" '*/documents.jsonl' 2>/dev/null | wc -l)"
echo "Stored files: $(unzip -l "$OUT" | grep -c '_storage/' || true)"
echo
echo "Keep this file private. The repository is public."
