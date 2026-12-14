#!/usr/bin/env bash
# auto-sync.sh: the Stop hook. Commits the vault after each turn, and pushes it
# when there is a remote the owner has confirmed is private.
#
#   - Never blocks Claude: every path exits 0. Problems go to .git/auto-sync.log.
#   - Not a git repo, or no remote: skips quietly (with no remote it still commits locally).
#   - Never commits anything .gitignore excludes, even a file that was tracked before.
#   - Never commits a change that looks like a secret.
#   - Never waits for a password prompt.
#
# Usage: bash scripts/auto-sync.sh [vault-dir]   (the hook passes nothing; it uses $CLAUDE_PROJECT_DIR)

set -u

export GIT_TERMINAL_PROMPT=0
export GCM_INTERACTIVE=Never

# Drain the hook's JSON input so the pipe closes cleanly. Skipped when run by hand.
if [ ! -t 0 ]; then cat >/dev/null 2>&1 || true; fi

VAULT="${1:-${CLAUDE_PROJECT_DIR:-$(pwd)}}"
cd "$VAULT" 2>/dev/null || exit 0

# Not a git repository: nothing to sync.
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || exit 0
# Only sync when the vault is the top of its own repository, never a parent repo.
[ -z "$(git rev-parse --show-prefix 2>/dev/null)" ] || exit 0

GITDIR="$(git rev-parse --absolute-git-dir)"
LOG="$GITDIR/auto-sync.log"
log() { printf '[%s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*" >> "$LOG"; }

CONFIG="06_Metadata/config.json"
cfg_bool() { # cfg_bool <key> <default>
  local v
  v="$(grep -Eo "\"$1\"[[:space:]]*:[[:space:]]*(true|false)" "$CONFIG" 2>/dev/null | head -n1 | grep -Eo '(true|false)$')"
  echo "${v:-$2}"
}

[ "$(cfg_bool commit true)" = "true" ] || exit 0

# One sync at a time. mkdir is atomic; a lock older than five minutes is stale.
LOCKDIR="$GITDIR/auto-sync.lock.d"
if ! mkdir "$LOCKDIR" 2>/dev/null; then
  now="$(date +%s)"
  made="$(stat -c %Y "$LOCKDIR" 2>/dev/null || stat -f %m "$LOCKDIR" 2>/dev/null || echo "$now")"
  if [ $((now - made)) -gt 300 ]; then
    rm -rf "$LOCKDIR"
    mkdir "$LOCKDIR" 2>/dev/null || { log "lock busy; skipped"; exit 0; }
  else
    log "another sync is running; skipped"
    exit 0
  fi
fi
trap 'rmdir "$LOCKDIR" 2>/dev/null' EXIT

# Refuse to touch a repository that is mid-merge, mid-rebase or detached.
BRANCH="$(git symbolic-ref --short -q HEAD)" || { log "detached HEAD; skipped"; exit 0; }
for state in MERGE_HEAD rebase-merge rebase-apply CHERRY_PICK_HEAD; do
  if [ -e "$GITDIR/$state" ]; then log "$state in progress; skipped"; exit 0; fi
done
if [ -n "$(git diff --name-only --diff-filter=U 2>/dev/null)" ]; then
  log "unmerged files; skipped"
  exit 0
fi

# Decide whether this run may push.
REMOTE="$(git remote 2>/dev/null | head -n1)"
PUSH=no
if [ -n "$REMOTE" ] && [ "$(cfg_bool push true)" = "true" ]; then
  if [ "$(cfg_bool remoteConfirmedPrivate false)" = "true" ]; then
    PUSH=yes
  else
    log "remote '$REMOTE' is not confirmed private (autoSync.remoteConfirmedPrivate in $CONFIG); committing locally only"
  fi
fi

# Pull first, fast-forward only, so two machines don't drift apart. Never merges.
if [ "$PUSH" = yes ] && git rev-parse -q --verify '@{u}' >/dev/null 2>&1; then
  if ! git pull --ff-only --quiet >>"$LOG" 2>&1; then
    log "pull --ff-only failed; committing locally, not pushing. Run 'git pull --rebase' by hand."
    PUSH=no
  fi
fi

# Stage. git add -A already skips untracked files that .gitignore excludes.
git add -A >>"$LOG" 2>&1 || { log "git add failed"; exit 0; }

# A file that was tracked before it was added to .gitignore: leave it out.
IGNORED_TRACKED="$(git ls-files -ci --exclude-standard 2>/dev/null)"
if [ -n "$IGNORED_TRACKED" ]; then
  printf '%s\n' "$IGNORED_TRACKED" | while IFS= read -r f; do git reset -q -- "$f" 2>/dev/null; done
  log "left out tracked files that .gitignore excludes (run 'git rm --cached' on them): $(printf '%s ' $IGNORED_TRACKED)"
fi

# Secret guard: if an added line looks like a credential, commit nothing.
SECRET_RE='(sk-[A-Za-z0-9_-]{20,}|Bearer [A-Za-z0-9._~+/=-]{20,}|[0-9]{8,10}:[A-Za-z0-9_-]{35}|-----BEGIN [A-Z ]*PRIVATE KEY-----|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{36}|xox[abprs]-[A-Za-z0-9-]{10,})'
if git diff --cached -U0 --no-color 2>/dev/null | grep -E '^\+' | grep -Eq "$SECRET_RE"; then
  git reset -q
  log "a staged change looks like a secret; nothing committed. Move it to .env, then the next turn will sync."
  printf '%s\n' '{"systemMessage":"auto-sync: a change looks like a secret (API key or token), so nothing was committed. Move it to .env. Details in .git/auto-sync.log."}'
  exit 0
fi

# Nothing staged: nothing to do.
if git diff --cached --quiet 2>/dev/null; then exit 0; fi

if ! git commit -q -m "vault: auto-sync $(date '+%Y-%m-%d %H:%M')" >>"$LOG" 2>&1; then
  log "commit failed (is user.name and user.email set?)"
  exit 0
fi

[ "$PUSH" = yes ] || exit 0

if git rev-parse -q --verify '@{u}' >/dev/null 2>&1; then
  git push --quiet >>"$LOG" 2>&1 || { log "push failed; the commit is safe locally"; exit 0; }
else
  git push --quiet -u "$REMOTE" "$BRANCH" >>"$LOG" 2>&1 || { log "push failed; the commit is safe locally"; exit 0; }
fi
log "synced $BRANCH to $REMOTE"
exit 0
