#!/usr/bin/env bash
# Install frontend dependencies.
#
# Until @tollbooth-dpyc/web 4.7.0 is on npm, this packs the 4.7.0 candidate
# (tollbooth-web#151, branch feat/prf-fallback-and-courier-form) from a
# sibling checkout or a fresh clone, then installs that tarball. After 4.7.0
# is published, drop this script and return CI to `npm ci`.
set -euo pipefail
cd "$(dirname "$0")/.."
WEB_REF="${WEB_REF:-feat/prf-fallback-and-courier-form}"
WEB_SRC="${WEB_SRC:-}"
REPO_ROOT="$(cd .. && pwd)"
if [[ -z "$WEB_SRC" && -d "$REPO_ROOT/../tollbooth-web/.git" ]]; then
  WEB_SRC="$REPO_ROOT/../tollbooth-web"
fi
TMP=""
if [[ -z "$WEB_SRC" ]]; then
  TMP="$(mktemp -d)"
  git clone --depth 1 --branch "$WEB_REF" https://github.com/lonniev/tollbooth-web.git "$TMP"
  WEB_SRC="$TMP"
fi
PACK_DIR="$(mktemp -d)"
trap 'rm -rf "${TMP:-}" "${PACK_DIR}"' EXIT
(cd "$WEB_SRC" && npm ci && npm run build && npm pack --pack-destination "$PACK_DIR")
PACK="$(ls "$PACK_DIR"/tollbooth-dpyc-web-*.tgz | tail -1)"
npm pkg set "dependencies.@tollbooth-dpyc/web=file:${PACK}"
npm install
