#!/usr/bin/env bash
# Runs one command with the project's API keys from 1Password, so keys never sit in a file or the
# shell history. The keys and where they live are listed in .env.op at the repo root;
# 1Password asks for Touch ID and fills them in for that command only.
#
#   scripts/with_keys.sh python3 scripts/audio/generate_music.py tokyo_a
#   scripts/with_keys.sh python3 scripts/audio/generate_voice.py --audition
#
# Needs the 1Password CLI (brew install 1password-cli) with "Integrate with 1Password CLI" turned
# on in the 1Password app (Settings > Developer). See scripts/audio/README.md.
set -euo pipefail

repo=$(cd "$(dirname "$0")/.." && pwd)
[ $# -gt 0 ] || { echo "usage: scripts/with_keys.sh <command> [args...]" >&2; exit 2; }
command -v op >/dev/null || {
  echo "with_keys.sh: needs the 1Password CLI: brew install 1password-cli, then turn on" \
    "'Integrate with 1Password CLI' in the 1Password app (Settings > Developer)" >&2
  exit 2
}
exec op run --env-file="$repo/.env.op" -- "$@"
