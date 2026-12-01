#!/bin/sh
# Starts the peer channel's program, peer.mts, beside this file. bun runs a TypeScript file as it
# is, and so does Node from 22.18 on. With neither on the PATH it says what is needed and fails.
here="$(cd "$(dirname "$0")" && pwd)"
if command -v bun >/dev/null 2>&1; then
  exec bun "$here/peer.mts" "$@"
fi
if command -v node >/dev/null 2>&1 &&
  node -e 'const [major, minor] = process.versions.node.split(".").map(Number); process.exit(major > 22 || (major === 22 && minor >= 18) ? 0 : 1)'; then
  exec node --disable-warning=ExperimentalWarning "$here/peer.mts" "$@"
fi
echo "The peer channel needs bun (https://bun.sh) or Node 22.18 or newer on the PATH." >&2
exit 127
