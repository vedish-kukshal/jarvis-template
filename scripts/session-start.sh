#!/usr/bin/env bash
# session-start.sh: the SessionStart hook. Says whether today's daily note exists
# and how many open loops there are, plus two nudges: family call and inbox.
#
# Prints one JSON object: "systemMessage" is shown to the owner, and
# "additionalContext" is added to Claude's context. Always exits 0.
#
# Usage: bash scripts/session-start.sh [vault-dir]

set -u
if [ ! -t 0 ]; then cat >/dev/null 2>&1 || true; fi

VAULT="${1:-${CLAUDE_PROJECT_DIR:-$(pwd)}}"
cd "$VAULT" 2>/dev/null || exit 0

CONFIG="06_Metadata/config.json"
cfg_str() { grep -Eo "\"$1\"[[:space:]]*:[[:space:]]*\"[^\"]*\"" "$CONFIG" 2>/dev/null | head -n1 | sed -E 's/.*:[[:space:]]*"([^"]*)"$/\1/'; }
cfg_num() { grep -Eo "\"$1\"[[:space:]]*:[[:space:]]*[0-9]+" "$CONFIG" 2>/dev/null | head -n1 | grep -Eo '[0-9]+$'; }

NAME="$(cfg_str assistantName)"; NAME="${NAME:-Jarvis}"
ZONE="$(cfg_str timezone)"
TODAY=""
if [ -n "$ZONE" ]; then
  if [ -e "/usr/share/zoneinfo/$ZONE" ]; then
    export TZ="$ZONE"
  else
    # No zone files here (Git Bash on Windows has none): ask Node, which the template needs anyway.
    TODAY="$(node -e 'try { process.stdout.write(new Intl.DateTimeFormat("en-CA", { timeZone: process.argv[1] }).format(new Date())) } catch {}' "$ZONE" 2>/dev/null)"
    case "$TODAY" in [0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]) ;; *) TODAY="" ;; esac
  fi
fi
[ -n "$TODAY" ] || TODAY="$(date +%Y-%m-%d)"
to_epoch() { date -d "$1" +%s 2>/dev/null || date -j -f %Y-%m-%d "$1" +%s 2>/dev/null; }
days_since() {
  local a b
  a="$(to_epoch "$1")" || return 1
  b="$(to_epoch "$TODAY")" || return 1
  echo $(( (b - a + 43200) / 86400 ))
}

DN="Daily Notes"
LATEST="$(ls "$DN" 2>/dev/null | grep -E '^[0-9]{4}-[0-9]{2}-[0-9]{2}\.md$' | sort | tail -n1)"
if [ -f "$DN/$TODAY.md" ]; then
  NOTE="Today's daily note exists ($DN/$TODAY.md)."
  NOTE_SHORT="today's note: written"
elif [ -n "$LATEST" ]; then
  NOTE="Today's daily note does not exist yet. The latest is $DN/$LATEST."
  NOTE_SHORT="today's note: not yet (latest ${LATEST%.md})"
else
  NOTE="There are no daily notes yet."
  NOTE_SHORT="no daily notes yet"
fi

OPEN="$(grep -cE '^[[:space:]]*- \[ \]' TODO.md 2>/dev/null)"; OPEN="${OPEN:-0}"
if [ "$OPEN" = "1" ]; then LOOPS="1 open loop in TODO.md."; else LOOPS="$OPEN open loops in TODO.md."; fi

EXTRA=""
EVERY="$(cfg_num familyCallEveryDays)"
if [ -n "$EVERY" ] && [ "$EVERY" -gt 0 ]; then
  LAST="$(grep -l '#family-call' "$DN"/*.md 2>/dev/null | sed -E 's#^.*/##' | grep -Eo '^[0-9]{4}-[0-9]{2}-[0-9]{2}' | sort | tail -n1)"
  if [ -n "$LAST" ]; then
    AGO="$(days_since "$LAST")"
    if [ -n "$AGO" ] && [ "$AGO" -ge "$EVERY" ]; then
      EXTRA="$EXTRA Family call due: the last one logged was $LAST, $AGO days ago (cadence: every $EVERY days)."
    fi
  else
    EXTRA="$EXTRA No family call logged yet (tag #family-call in a daily note)."
  fi
fi

INBOX="$(ls -A 00_Inbox 2>/dev/null | grep -vE '^\.' | wc -l | tr -d ' ')"
if [ "${INBOX:-0}" -gt 0 ]; then if [ "$INBOX" -eq 1 ]; then EXTRA="$EXTRA 1 item in 00_Inbox."; else EXTRA="$EXTRA $INBOX items in 00_Inbox."; fi; fi

if grep -q '{{' CLAUDE.md 2>/dev/null; then
  EXTRA="$EXTRA CLAUDE.md still has {{placeholders}}: the owner has not been onboarded. Offer /onboard first."
fi

json_escape() { printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g'; }

SUMMARY="$NAME · $TODAY · $NOTE_SHORT · open loops: $OPEN"
CONTEXT="Session start, $TODAY. $NOTE $LOOPS$EXTRA Read CLAUDE.md, 00_Index.md, 06_Metadata/schema.md, the latest daily note and TODO.md before acting."

printf '{"systemMessage":"%s","hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"%s"}}\n' \
  "$(json_escape "$SUMMARY")" "$(json_escape "$CONTEXT")"
exit 0
