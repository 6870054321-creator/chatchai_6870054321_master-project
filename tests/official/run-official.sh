#!/usr/bin/env bash
# Runs the official GS1 resolver test suite (github.com/gs1/GS1DL-resolver-testsuite) locally,
# with its tester.php helper served by PHP on 127.0.0.1:8800 and a local TLS front end (nginx in Docker).
# Usage: bash tests/official/run-official.sh --target poc|ce [--label X] [--dl URI]
# Needs: php (curl ext), docker, node + playwright (chromium), openssl, git.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"
CACHE="$HERE/.cache"; SUITE_COMMIT=32597c108ac1ecb9e90ce0081bb3a16e5a61e616
TARGET=poc; LABEL=run; DL=""
while [ $# -gt 0 ]; do case "$1" in
  --target) TARGET="$2"; shift 2;; --label) LABEL="$2"; shift 2;; --dl) DL="$2"; shift 2;;
  *) echo "unknown option $1"; exit 2;; esac; done
case "$TARGET" in
  poc) HOST=resolver.test;; ce) HOST=ce.test;; *) echo "target must be poc or ce"; exit 2;; esac
DL="${DL:-https://$HOST/01/08859999000018}"
mkdir -p "$CACHE"

# 1. Suite source at a pinned commit + offline copies of what it fetches from the web
if [ ! -d "$CACHE/suite" ]; then
  git clone -q https://github.com/gs1/GS1DL-resolver-testsuite.git "$CACHE/suite"
fi
git -C "$CACHE/suite" fetch -q --depth 1 origin "$SUITE_COMMIT" 2>/dev/null || true
git -C "$CACHE/suite" checkout -q "$SUITE_COMMIT"
mkdir -p "$CACHE/suite/public"
sed "s#^const testUri = .*#const testUri = 'http://127.0.0.1:8800/api';#" \
  "$CACHE/suite/GS1DigitalLinkResolverTestSuite.js" > "$CACHE/suite/public/GS1DigitalLinkResolverTestSuite.js"
cp "$CACHE/suite/GS1DigitalLinkToolkit.js" "$CACHE/suite/GS1DigitalLinkResolverTestSuiteStyles.css" "$CACHE/suite/public/"
[ -f "$CACHE/ajv7.min.js" ] || (cd "$CACHE" && npm pack -q ajv-dist@8.17.1 >/dev/null && tar xzf ajv-dist-8.17.1.tgz && cp package/dist/ajv7.min.js . && rm -rf package ajv-dist-8.17.1.tgz)
cp "$CACHE/ajv7.min.js" "$CACHE/suite/public/"
cat > "$CACHE/suite/public/index.html" <<'HTML'
<!doctype html><html><head><meta charset="utf-8"><title>GS1 resolver test suite (local)</title>
<link rel="stylesheet" href="GS1DigitalLinkResolverTestSuiteStyles.css">
<script src="ajv7.min.js"></script><script src="GS1DigitalLinkToolkit.js"></script>
<script src="GS1DigitalLinkResolverTestSuite.js"></script></head>
<body><img id="rotatingcircle" alt=""><div id="gs1ResolverTests"></div></body></html>
HTML
[ -f "$CACHE/linkset/gs1-linkset-schema.json" ] || git clone -q --depth 1 https://github.com/gs1/linkset.git "$CACHE/linkset"
if [ ! -f "$CACHE/linktypes.json" ]; then
  [ -d "$CACHE/webvoc" ] || git clone -q --depth 1 https://github.com/gs1/WebVoc.git "$CACHE/webvoc"
  node "$HERE/build-linktypes.mjs" "$CACHE/webvoc/v1.16/gs1Voc.jsonld" > "$CACHE/linktypes.json"
fi

# 2. Local CA and certificate for resolver.test / ce.test (local test only)
if [ ! -f "$CACHE/certs/server.crt" ]; then
  mkdir -p "$CACHE/certs"; cd "$CACHE/certs"
  openssl req -x509 -newkey rsa:2048 -nodes -days 365 -subj "/CN=Local Test CA" -keyout ca.key -out ca.crt 2>/dev/null
  openssl req -newkey rsa:2048 -nodes -subj "/CN=resolver.test" -keyout server.key -out server.csr 2>/dev/null
  printf 'subjectAltName=DNS:resolver.test,DNS:ce.test\n' > san.ext
  openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 365 -extfile san.ext -out server.crt 2>/dev/null
  cd - >/dev/null
fi
grep -q 'resolver.test' /etc/hosts || echo '127.0.0.1 resolver.test ce.test' >> /etc/hosts

# 3. TLS front end
docker rm -f official-tls >/dev/null 2>&1 || true
docker run -d --name official-tls --network host -v "$HERE/nginx.conf:/etc/nginx/nginx.conf:ro" \
  -v "$CACHE/certs:/certs:ro" nginx:stable >/dev/null

# 4. Prototype instance whose resolver root is https://resolver.test
if [ "$TARGET" = poc ]; then
  [ -f "$CACHE/poc-8081.pid" ] && kill "$(cat "$CACHE/poc-8081.pid")" 2>/dev/null || true
  (cd "$ROOT" && PORT=8081 RESOLVER_ROOT=https://resolver.test INGEST_TOKEN=demo-secret LOG_REQUESTS=0 \
     nohup node src/server.js > "$CACHE/poc-8081.log" 2>&1 & echo $! > "$CACHE/poc-8081.pid")
fi

# 5. tester.php helper (no proxy, trusts the local CA)
[ -f "$CACHE/php.pid" ] && kill "$(cat "$CACHE/php.pid")" 2>/dev/null || true
(cd "$CACHE/suite" && env -u HTTPS_PROXY -u HTTP_PROXY -u https_proxy -u http_proxy \
  nohup php -d curl.cainfo="$CACHE/certs/ca.crt" -d openssl.cafile="$CACHE/certs/ca.crt" \
  -S 127.0.0.1:8800 tester.php > "$CACHE/php.log" 2>&1 & echo $! > "$CACHE/php.pid")
sleep 2

# 6. Run in Chromium and write results
mkdir -p "$ROOT/results"
NODE_EXTRA_CA_CERTS="$CACHE/certs/ca.crt" node "$HERE/runner.mjs" --dl "$DL" --target "$TARGET" --label "$LABEL" --cache "$CACHE" --out "$ROOT/results"
