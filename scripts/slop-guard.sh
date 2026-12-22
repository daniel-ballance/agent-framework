#!/usr/bin/env bash
# Run Slop Guard at the commit pinned in .github/workflows/guard.yml, from a cache outside this checkout.
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)
pin=$(sed -nE 's/^ *SLOP_GUARD_PIN: "([0-9a-f]{40})"$/\1/p' "$root/.github/workflows/guard.yml")
[[ -n "$pin" ]] || { echo 'No SLOP_GUARD_PIN in .github/workflows/guard.yml' >&2; exit 2; }

cache=${XDG_CACHE_HOME:-"$HOME/.cache"}/slop-guard/checkouts
if [[ ! -d "$cache/$pin" ]]; then
  mkdir -p "$cache"
  staging=$(mktemp -d "$cache/.fetch.XXXXXXXX")
  trap 'rm -rf -- "$staging"' EXIT
  git init --quiet "$staging"
  git -C "$staging" fetch --quiet --depth 1 https://github.com/daniel-ballance/slop-guard.git "$pin"
  git -C "$staging" checkout --quiet --detach FETCH_HEAD
  mv -T "$staging" "$cache/$pin"
  trap - EXIT
fi
SLOP_GUARD_PIN=$pin exec "$cache/$pin/bin/guard" "$@"
