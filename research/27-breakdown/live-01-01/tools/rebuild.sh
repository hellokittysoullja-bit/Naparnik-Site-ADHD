#!/usr/bin/env bash
# Пересобрать базу после правки plans/*.txt или рамок frames-*.ts (≈25 с; с готовыми делами ещё минута).
#   PY=<python с pymorphy3> bash research/27-breakdown/live-01-01/tools/rebuild.sh [deals]
#   deals — сначала перечитать готовые дела plans/deals*.txt (нужно, только если менялись они)
set -e
cd "$(dirname "$0")/../../../.."
L=research/27-breakdown/live-01-01; PY=${PY:-python3}; BAD=$(mktemp)
if [ "$1" = deals ]; then python3 $L/tools/deals.py | grep -v "не беру" | tail -2; fi
$PY $L/tools/rows.py $L/known.txt.gz "$BAD" | grep -v "^без рода" || true
$PY research/27-breakdown/batch13/tools/nouns.py > "$BAD.n"; head -1 "$BAD.n"
$PY research/27-breakdown/batch13/tools/verbs.py
node scripts/build-step-minutes.mjs | tail -1
node scripts/build-base.mjs
echo "— замечания (строка с «слова шага» в базу не попала):"; grep -v "^повтор" "$BAD" | head -20; rm -f "$BAD" "$BAD.n"
