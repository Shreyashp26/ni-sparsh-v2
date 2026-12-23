#!/bin/sh
# Asks Rizzy something and prints the answer. Used by the Siri / Shortcuts hookup (see docs/SIRI.md).
#   scripts/siri-ask.sh "open safari"
# Needs Rizzy to be running. Reads the private token from ~/.rizzy/token.
set -eu
TEXT="${1:-}"
[ -n "$TEXT" ] || { echo "Say what you want Rizzy to do." >&2; exit 1; }
HOME_DIR="${RIZZY_HOME:-$HOME/.rizzy}"
PORT="${RIZZY_PORT:-4747}"
TOKEN="$(cat "$HOME_DIR/token")"
# Build the JSON with printf and escape quotes and backslashes, so spoken text cannot break out of it.
ESCAPED=$(printf '%s' "$TEXT" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' | tr '\n' ' ')
RESPONSE=$(curl -s --max-time 60 -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d "{\"text\":\"$ESCAPED\"}" "http://127.0.0.1:$PORT/ask") || { echo "Rizzy is not running."; exit 1; }
# Print only the spoken answer.
printf '%s' "$RESPONSE" | sed -n 's/.*"say":"\(\([^"\\]\|\\.\)*\)".*/\1/p' | sed -e 's/\\"/"/g' -e 's/\\\\/\\/g'
echo
