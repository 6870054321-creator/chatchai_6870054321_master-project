#!/usr/bin/env bash
# ชุดทดสอบความสอดคล้อง N-01–N-29 (+ T-01–T-12, S-01–S-05) กับระบบที่เลือก
#
#   bash conformance.sh                      # ต้นแบบ: เปิด server ให้ถ้ายังไม่เปิด แล้วรัน
#   bash conformance.sh --label before       # ตั้งชื่อผล (results/conformance-poc-before-*.md)
#   bash conformance.sh --target ce          # Resolver CE ที่ BASE_URL (ค่าเริ่มต้น http://localhost:8080)
#   BASE_URL=https://… GTIN=… bash conformance.sh --target gs1th --label baseline
#
# ตัวเลือกอื่นส่งต่อให้ tests/conformance/run-conformance.js (--only N-05,N-12 / --no-ts)
set -euo pipefail
cd "$(dirname "$0")"

TARGET=poc; ARGS=(); WITH_TS=1
while [ $# -gt 0 ]; do
  case "$1" in
    --target) TARGET="$2"; shift 2 ;;
    --no-ts) WITH_TS=0; shift ;;
    *) ARGS+=("$1"); shift ;;
  esac
done
[ "$WITH_TS" = 1 ] && ARGS+=(--with-ts)

STARTED=0
if [ "$TARGET" = poc ]; then
  B="${BASE_URL:-http://localhost:8080}"
  if ! curl -sf "$B/health" >/dev/null 2>&1; then
    mkdir -p results
    echo "เปิดต้นแบบที่ $B (INGEST_TOKEN=demo-secret, ข้อมูล data/linksets.json)"
    INGEST_TOKEN="${INGEST_TOKEN:-demo-secret}" LOG_REQUESTS=0 PORT="${B##*:}" RESOLVER_ROOT="$B" \
      node src/server.js > results/conformance-server.log 2>&1 &
    SERVER_PID=$!; STARTED=1
    trap '[ "$STARTED" = 1 ] && kill "$SERVER_PID" 2>/dev/null || true' EXIT
    for _ in $(seq 1 50); do curl -sf "$B/health" >/dev/null 2>&1 && break; sleep 0.2; done
  else
    echo "ใช้ต้นแบบที่เปิดอยู่แล้วที่ $B (ต้องเปิดด้วย INGEST_TOKEN=demo-secret และข้อมูลยังไม่ถูกแก้)"
  fi
fi

node tests/conformance/run-conformance.js --target "$TARGET" "${ARGS[@]}"
