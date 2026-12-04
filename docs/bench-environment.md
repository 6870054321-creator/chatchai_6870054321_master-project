# Controlled latency environment (§3.10 / step 7.7)

The P50/P95/P99 numbers in report v5 (§5.3) come from `scripts/bench-docker.sh`. This file describes the setup so the numbers can be reproduced.

## Host

| Item | Value |
|---|---|
| CPU | 4 vCPU, Intel Xeon @ 2.10 GHz (cloud VM) |
| RAM | 16 GB |
| Kernel | Linux 6.18.44 |
| Docker Engine | 29.9.3 |

## CPU and memory pinning

| CPU | What runs there | Limits |
|---|---|---|
| 0 | OS and the Docker daemon | – |
| 1 | System under test: the prototype (`bench-poc`) or the CE web server (`bench-ce-web`) | `--cpuset-cpus 1 --cpus 1 --memory 512m --memory-swap 512m` |
| 2 | CE only: MongoDB 7 (`ce-mongo`) and CE's nginx (`ce-proxy`) | 1 CPU, 512 MB each |
| 3 | Load generator (`tests/bench.js`) | `--cpuset-cpus 3 --cpus 1` |

All containers use `--network host`, so requests go over loopback between containers pinned to different CPUs.

## Images (pinned by digest)

| Role | Image |
|---|---|
| Prototype and load generator | `node:22-alpine` = `mirror.gcr.io/library/node@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a` (Node 22.23.5) |
| CE web server | `python:3.12-slim-bookworm` = `mirror.gcr.io/library/python@sha256:44cf1793efa7c7a476bb0f2cff81443f4a072c90c1cb127e2924933daa3e8c64`, running the CE venv (CPython 3.12.13) mounted read-only |
| CE database | `mongo@sha256:41e8195b2791692695e1dc9bd21cd51d0a3af05fff8ace9304a5c1acf94f1ae1` (mongo:7) |
| CE proxy | `nginx@sha256:755983e0e0e568e4c86297cc91485d7a6f9fb73e42d8a19cdba3eac9e8b8cfc9` (nginx:stable) |

CE is GS1 Resolver CE v3.0 at commit `bf885fd`, run **as shipped**: the Flask built-in server (`web_server/src/main.py`) behind CE's nginx. For every request it spawns `node` to call the GS1 Digital Link Toolkit, so the official nodejs.org Node 22.23.5 linux-x64 binary (sha256 checked) is mounted as `/usr/bin/node`, and the toolkit at `/app/gs1-digitallink-toolkit`.

## Data

- `data/generated/linksets-100000.json`: 100,000 links from `node scripts/generate-data.js --links 100000 --seed 42` (same seed and profile give byte-identical output; see the `.meta.json` file next to it).
- CE gets the same links through `scripts/export-ce.js` and CE's data-entry API (27,935 MongoDB documents, one per identifier).

## Workload

`tests/bench.js --mix thesis --invalid 0.15`:

| Scenario | Share |
|---|---|
| Default link (`/01/{gtin}`) | 55% |
| Typed link (`?linkType=gs1:pip`) | 20% |
| Linkset (`Accept: application/linkset+json`) | 10% |
| Invalid identifier (bad check digit, or a 0950 prefix with a valid check digit) | 15% |

Each run uses a 60-second warm-up, then measures 5,000 requests at concurrency 10 and 1, repeated 3 times with seeds 1, 2 and 3. The report gives the median of the 3 runs.

## Commands

```bash
bash scripts/bench-docker.sh --target poc --reps 3 --requests 5000 --concurrency 10 --warmup-seconds 60 --label poc-100k-c10
bash scripts/bench-docker.sh --target poc --reps 3 --requests 5000 --concurrency 1  --warmup-seconds 60 --label poc-100k-c1
bash scripts/bench-docker.sh --target ce  --reps 3 --requests 5000 --concurrency 10 --warmup-seconds 60 --label ce-100k-c10
bash scripts/bench-docker.sh --target ce  --reps 3 --requests 5000 --concurrency 1  --warmup-seconds 60 --label ce-100k-c1
```

The results go to `results/bench-<label>-r<n>-<timestamp>.json`, and each file records the exact command, client versions and server info under `meta`.

## Limits

- This is a single shared cloud VM, so neighbouring tenants can still add noise. Pinning and 3 repetitions reduce this but do not remove it.
- The load generator shares the host with the system under test, though on its own CPU.
- CE is measured as shipped (a development server plus one Node process per request). It is not a tuned production deployment such as gunicorn.
