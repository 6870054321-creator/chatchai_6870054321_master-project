#!/usr/bin/env bash
# Controlled latency measurement (§3.10 / step 7.7) in pinned Docker containers on one Linux host.
#
#   bash scripts/bench-docker.sh --target poc|ce [--data data/generated/linksets-100000.json] [--reps 3]
#                                [--requests 20000] [--concurrency 10] [--warmup-seconds 60] [--invalid 0.15]
#
# Layout (4 vCPU host): CPU 0 = OS + Docker daemon, CPU 1 = system under test (1 CPU, 512 MB),
# CPU 2 = CE's MongoDB and nginx (CE only), CPU 3 = load generator. All containers use the host network,
# so requests go over loopback between containers pinned to different CPUs.
# Images are pinned by digest; the CE web server runs the venv and CPython that the conformance runs used.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TARGET=poc; DATA=data/generated/linksets-100000.json; REPS=3; REQ=20000; CONC=10; WARM=60; INVALID=0.15; LABEL=""
while [ $# -gt 0 ]; do case "$1" in
  --target) TARGET="$2"; shift 2;; --data) DATA="$2"; shift 2;; --reps) REPS="$2"; shift 2;;
  --requests) REQ="$2"; shift 2;; --concurrency) CONC="$2"; shift 2;; --warmup-seconds) WARM="$2"; shift 2;;
  --invalid) INVALID="$2"; shift 2;; --label) LABEL="$2"; shift 2;; *) echo "unknown option $1"; exit 2;; esac; done

NODE_IMAGE=mirror.gcr.io/library/node@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a   # node:22-alpine, Node 22.23.5
PY_IMAGE=mirror.gcr.io/library/python@sha256:44cf1793efa7c7a476bb0f2cff81443f4a072c90c1cb127e2924933daa3e8c64   # python:3.12-slim-bookworm
CE_DIR=${CE_DIR:-/home/user/work/ce}; CE_VENV=${CE_VENV:-/home/user/work/ce-venv}
UV_PY=${UV_PY:-/root/.local/share/uv/python/cpython-3.12-linux-x86_64-gnu}; NODE_BIN=${NODE_BIN:-/home/user/work/ce-node/node-v22.23.5-linux-x64/bin/node}   # official nodejs.org build (glibc 2.28+), sha256 checked
# CE calls the GS1 Digital Link Toolkit (node + gs1encoder from npm) at /app/gs1-digitallink-toolkit for every request
CE_TOOLKIT=${CE_TOOLKIT:-/app/gs1-digitallink-toolkit}
SUT_CPU=1; DB_CPU=2; GEN_CPU=3
n=$(basename "$DATA" .json | sed 's/linksets-//'); LABEL=${LABEL:-$TARGET-$n-docker}

cleanup() { docker rm -f bench-poc bench-ce-web >/dev/null 2>&1 || true; }
trap cleanup EXIT

if [ "$TARGET" = poc ]; then
  BASE=http://127.0.0.1:8080
  cleanup
  docker run -d --name bench-poc --network host --cpuset-cpus $SUT_CPU --cpus 1 --memory 512m --memory-swap 512m \
    -v "$ROOT:/app:ro" -w /app -e PORT=8080 -e LOG_REQUESTS=0 -e DATA_FILE="/app/$DATA" \
    -e RESOLVER_ROOT=http://localhost:8080 "$NODE_IMAGE" node src/server.js >/dev/null
else
  BASE=http://127.0.0.1:8090
  # CE as shipped: Flask built-in server (web_server/src/main.py) behind CE's nginx, data in MongoDB 7
  docker update --cpuset-cpus $DB_CPU --cpus 1 --memory 512m --memory-swap 512m ce-mongo ce-proxy >/dev/null
  cleanup
  docker run -d --name bench-ce-web --network host --cpuset-cpus $SUT_CPU --cpus 1 --memory 512m --memory-swap 512m \
    -v "$CE_DIR:$CE_DIR:ro" -v "$CE_VENV:$CE_VENV:ro" -v "$UV_PY:$UV_PY:ro" -v "$NODE_BIN:/usr/bin/node:ro" \
    -v "$CE_TOOLKIT:/app/gs1-digitallink-toolkit:ro" \
    -w "$CE_DIR/web_server/src" -e MONGO_URI=mongodb://gs1resolver:gs1resolver@127.0.0.1:27017 -e FQDN=localhost:8090 \
    -e PYTHONDONTWRITEBYTECODE=1 "$PY_IMAGE" "$CE_VENV/bin/python" -m main >/dev/null
fi
for i in $(seq 1 60); do curl -s -o /dev/null "$BASE/.well-known/gs1resolver" && break; sleep 1; done

mkdir -p "$ROOT/results"
for r in $(seq 1 "$REPS"); do
  docker run --rm --network host --cpuset-cpus $GEN_CPU --cpus 1 -v "$ROOT:/bench:ro" -v "$ROOT/results:/bench/results" \
    -w /bench -e BASE_URL="$BASE" "$NODE_IMAGE" node tests/bench.js --data "$DATA" --mix thesis --invalid "$INVALID" \
    --requests "$REQ" --concurrency "$CONC" --warmup-seconds "$WARM" --seed "$r" --label "$LABEL-r$r"
done
docker stats --no-stream --format '{{.Name}} cpu={{.CPUPerc}} mem={{.MemUsage}}' | grep -E 'bench-|ce-' || true
