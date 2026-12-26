#!/bin/bash
# SessionStart hook — prune worktrees and local branches that provably hold no work.
#
# Runs scripts/prune-git-hygiene.mjs --auto in the BACKGROUND and returns at once.
# --auto means: --apply, at most once per 6h (stamp in ~/.lh-hygiene/last-run),
# single-flight lock, 5-minute time box, output appended to ~/.lh-hygiene/hygiene.log.
# The safety rules (never main, never locked/dirty/unmerged/busy/young, no --force,
# `git branch -d` only) live in the script; read its header before changing them.
#
# A hook that can fail or slow a session start is a hook that gets removed, so
# every path here exits 0 and nothing is waited on.

dir="${CLAUDE_PROJECT_DIR:-.}"
script="$dir/scripts/prune-git-hygiene.mjs"
[ -f "$script" ] || exit 0
command -v node >/dev/null 2>&1 || exit 0
mkdir -p "$HOME/.lh-hygiene" 2>/dev/null || exit 0

# One copy of each background job at a time. On 2026-12-25 six sessions started
# together, each saw the same old report, and six stranded-work scans ran at
# once for over 16 minutes (one held 799 MB) until this 8 GB Mac ran out of
# memory. "Is the stamp old?" is not a lock: every session asks before any
# session has answered.
#
#   run_once <name> <function>
#
# runs the function in the background while holding ~/.lh-hygiene/<name>.lock (a
# directory: mkdir is atomic), or does nothing when another session holds it.
# A job with a stamp or a report checks its age INSIDE the function, so a
# session that gets the lock just after a finished run does not repeat it.
# Every new background job here goes through run_once
# (src/test/hygieneHookRunsOneCopy.test.ts).
take_lock() { # $1 = lock directory, $2 = pid of the job's shell
  mkdir "$1" 2>/dev/null && { echo "$2" >"$1/pid"; return 0; }
  lock_is_abandoned "$1" || return 1
  # Only one session may clear an abandoned lock, and it looks again once it
  # may: without this, a slow session deletes the lock a fast one just took.
  if ! mkdir "$1.clearing" 2>/dev/null; then
    [ -n "$(find "$1.clearing" -maxdepth 0 -mmin +120 2>/dev/null)" ] && rmdir "$1.clearing" 2>/dev/null
    return 1
  fi
  got=1
  if lock_is_abandoned "$1"; then
    rm -rf "$1"
    mkdir "$1" 2>/dev/null && { echo "$2" >"$1/pid"; got=0; }
  fi
  rmdir "$1.clearing" 2>/dev/null
  return $got
}
# Left by a crash: over 2 hours old and its shell is gone. A slow job that is
# still running keeps its lock however old it is.
lock_is_abandoned() {
  [ -n "$(find "$1" -maxdepth 0 -mmin +120 2>/dev/null)" ] || return 1
  holder=$(cat "$1/pid" 2>/dev/null)
  [ -n "$holder" ] || return 0
  case "$(ps -o command= -p "$holder" 2>/dev/null)" in *git-hygiene*) return 1 ;; esac
  return 0
}
run_once() {
  (
    trap '' HUP
    lock="$HOME/.lh-hygiene/$1.lock"
    # $$ is the hook's own pid even in here, and macOS bash 3.2 has no BASHPID.
    take_lock "$lock" "$(exec sh -c 'echo $PPID')" || exit 0
    trap 'rm -rf "$lock"' EXIT
    trap 'exit 1' INT TERM
    "$2"
  ) >>"$HOME/.lh-hygiene/hygiene.log" 2>&1 </dev/null &
}

# Not through run_once: the script takes its own lock (~/.lh-hygiene/lock).
(cd "$dir" && nohup node "$script" --auto >>"$HOME/.lh-hygiene/hygiene.log" 2>&1 </dev/null &) >/dev/null 2>&1

# Stranded work on THIS machine (docs/OPEN.md Q1146): branches, worktree HEADs,
# uncommitted and untracked worktree files, stash entries whose CONTENT is not
# on main. Written at most every 3h, in the background; session-start.sh prints
# the last report, so every session sees it. GitHub's half runs in CI
# (branch-prune.yml, job `stranded`).
stranded="$dir/scripts/stranded-work.mjs"
report="$HOME/.lh-hygiene/stranded.json"
stranded_scan() {
  [ -f "$stranded" ] && [ -z "$(find "$report" -mmin -180 2>/dev/null)" ] || return 0
  cd "$dir" && nice node "$stranded" --local --report "$report" >>"$HOME/.lh-hygiene/stranded.log" 2>&1
}
run_once stranded-scan stranded_scan
# Weekly disk cleanup (owner, 2026-10-04: "make this automatic"). At most once a
# week (stamp ~/.lh-hygiene/disk-last-run), in the background:
#   - the npm download cache (it re-downloads on demand);
#   - worktree FOLDERS of finished work: unlocked, nothing uncommitted, last
#     commit older than 3 days. `git worktree remove` keeps the branch, so no
#     commit is lost; a folder with uncommitted changes is never touched (the
#     stranded report above names it instead).
disk_stamp="$HOME/.lh-hygiene/disk-last-run"
disk_cleanup() {
  [ -z "$(find "$disk_stamp" -mtime -7 2>/dev/null)" ] || return 0
  touch "$disk_stamp"
  command -v npm >/dev/null 2>&1 && npm cache clean --force >/dev/null 2>&1
  cd "$dir" && git worktree list --porcelain | awk '/^worktree /{print $2}' | while read -r w; do
    [ "$w" = "$(git rev-parse --show-toplevel)" ] && continue
    git worktree list --porcelain | grep -A3 "^worktree $w\$" | grep -q '^locked' && continue
    [ -n "$(git -C "$w" status --porcelain 2>/dev/null)" ] && continue
    [ -z "$(git -C "$w" log -1 --since='3 days ago' --format=%h 2>/dev/null)" ] || continue
    git worktree remove "$w" 2>/dev/null && echo "$(date -u +%FT%TZ) disk-cleanup removed worktree folder $w (branch kept)"
  done
}
run_once disk-cleanup disk_cleanup
# Weekly backup of every LOCAL branch and stash entry (owner, 2026-10-04: 62 of
# 99 branches existed only on this Mac; "be sure it never happens again").
# One git bundle per week in ~/.lh-backups (the newest 4 kept), so work that
# never reached GitHub survives a lost worktree or a bad prune. Off-Mac copy:
# the owner decides after the triage (docs/OPEN.md Q1304).
bak_stamp="$HOME/.lh-hygiene/branch-backup-last-run"
branch_backup() {
  [ -z "$(find "$bak_stamp" -mtime -7 2>/dev/null)" ] || return 0
  touch "$bak_stamp"
  cd "$dir" || exit 0
  mkdir -p "$HOME/.lh-backups"
  i=0
  git stash list --format=%H 2>/dev/null | while read -r h; do git update-ref "refs/stash-backup/s$i" "$h"; i=$((i+1)); done
  out="$HOME/.lh-backups/local-branches-$(date +%Y-%m-%d).bundle"
  git bundle create "$out" --branches $(git for-each-ref --format='%(refname)' refs/stash-backup) >/dev/null 2>&1 \
    && git bundle verify "$out" >/dev/null 2>&1 \
    && echo "$(date -u +%FT%TZ) branch-backup wrote $out" \
    && ls -1t "$HOME"/.lh-backups/local-branches-*.bundle 2>/dev/null | tail -n +5 | while read -r old; do rm -f "$old"; done
}
run_once branch-backup branch_backup
# Session-start housekeeping the owner asked for on 2026-10-04 ("this should
# never ever happen in the future"), each step safe to repeat:
#   1. the main checkout's main fast-forwards to origin/main when it has no
#      tracked changes (it fell 266 commits behind while sessions worked in
#      worktrees);
#   2. agent worktree folders that are fully committed and untouched for 24h are
#      removed even when an ended session still holds their lock (the branch is
#      always kept, and the weekly bundle above holds it);
#   3. the daily morning audit notes (docs/audit/morning/*.md, written by the
#      morning routine) are never read, so git ignores them and they are
#      deleted (owner, 2026-10-04);
#   4. lead logs in ~/.lh-tools/logs older than 14 days are deleted, and
#      screenshot images in ~/.lh-shots untouched for a day (they are temporary;
#      only image files, never the prompts, notes and queues kept there).
housekeeping() {
  cd "$dir" || exit 0
  git fetch -q origin main 2>/dev/null
  if [ "$(git rev-parse --abbrev-ref HEAD 2>/dev/null)" = main ] && [ -z "$(git status --porcelain --untracked-files=no)" ]; then
    git merge -q --ff-only origin/main 2>/dev/null && echo "$(date -u +%FT%TZ) main fast-forwarded to $(git rev-parse --short HEAD)"
  fi
  git worktree list --porcelain | awk '/^worktree /{print $2}' | while read -r w; do
    [ "$w" = "$(git rev-parse --show-toplevel)" ] && continue
    case "$w" in */.claude/worktrees/agent-*) ;; *) continue ;; esac
    [ -n "$(git -C "$w" status --porcelain 2>/dev/null)" ] && continue
    # Touched in the last 24h, or the check itself failed: keep it (fail safe).
    recent=$(find "$w" -path "$w/node_modules" -prune -o -mtime -1 -print 2>/dev/null | head -1) || continue
    [ -n "$recent" ] && continue
    git worktree unlock "$w" 2>/dev/null
    git worktree remove "$w" 2>/dev/null && echo "$(date -u +%FT%TZ) removed finished agent folder $w (branch kept)"
  done
  # Morning audit notes are never read (owner, 2026-10-04): delete them.
  find docs/audit/morning -name '*.md' -type f -delete 2>/dev/null
  find "$HOME/.lh-tools/logs" -type f -mtime +14 -delete 2>/dev/null
  # Screenshots are temporary (owner, 2026-10-04: "I never review screenshots
  # ever"): the lead looks, records the review, sends the owner the few that
  # matter in chat. Screenshot IMAGES in ~/.lh-shots untouched for a day go.
  # Only images: ~/.lh-shots also holds browser-lane prompts, sign-in notes,
  # decision logs and work queues that jobs read every day (2026-12-05 this line
  # deleted all of them because it matched every file type).
  find "$HOME/.lh-shots" -type f \( -iname '*.png' -o -iname '*.jpg' -o -iname '*.jpeg' -o -iname '*.webp' -o -iname '*.gif' \) -mtime +0 -delete 2>/dev/null
  find "$HOME/.lh-shots" -mindepth 1 -type d -empty -delete 2>/dev/null
}
run_once housekeeping housekeeping
# Weekly: nothing old piles up (owner, 2026-10-04: "never happen again, all this
# old stuff piling up and/or getting lost"). Backups in ~/.lh-backups older than
# 28 days go (the weekly branch bundle keeps its own newest 4; morning/ stays).
# Scratch folders ~/.lh-* and ~/lh-archive untouched for 14 days go, EXCEPT the
# folders the tools use (KEEP below, plus any the repo's scripts name) and any
# folder holding a git checkout (a code copy is reported, never deleted) or a key
# or secret (reported too: on 2026-12-25 this step deleted ~/.lh-ota, the only
# folder with the iOS live-update signing key, named in docs/ but not in scripts).
pile_stamp="$HOME/.lh-hygiene/pileup-last-run"
pile_up() {
  [ -z "$(find "$pile_stamp" -mtime -7 2>/dev/null)" ] || return 0
  touch "$pile_stamp"
  find "$HOME/.lh-backups" -maxdepth 1 -type f -mtime +28 -delete 2>/dev/null
  KEEP=" .lh-backups .lh-shots .lh-tools .lh-wt .lh-hygiene .lh-pglite .lh-gate .lh-e2e-shared .lh-audit .lh-browse .lh-b-ws .lh-ota "
  named=$(cd "$dir" && git grep -h -o -E '\.lh-[A-Za-z0-9_-]+' -- docs scripts .claude .github e2e package.json 2>/dev/null | sort -u | tr '\n' ' ')
  # The repo always names some; an empty list means the look failed: delete nothing.
  [ -n "$named" ] || { echo "$(date -u +%FT%TZ) pile-up: could not read the folder names the repo uses; nothing deleted"; return 0; }
  for p in "$HOME"/.lh-* "$HOME/lh-archive"; do
    [ -e "$p" ] || continue
    b=$(basename "$p")
    case "$KEEP $named " in *" $b "*) continue ;; esac
    case "$b" in .lh-browser.lock*) continue ;; esac
    recent=$(find "$p" -mtime -14 -print 2>/dev/null | head -1) || continue
    [ -n "$recent" ] && continue
    # Keys and secrets are never deleted, and neither is a folder that cannot be read.
    secret=$(find "$p" \( -iname '*.pem' -o -iname '*.p8' -o -iname '*.p12' -o -iname '*.key' -o -iname '.env*' -o -iname '*secret*' -o -iname '*credential*' \) -print 2>/dev/null) || secret="(could not read all of it)"
    if [ -n "$secret" ]; then
      echo "$(date -u +%FT%TZ) pile-up: $p holds keys or secrets; NOT deleted, look at it"; continue
    fi
    if [ -n "$(find "$p" -maxdepth 3 -name .git -print 2>/dev/null | head -1)" ]; then
      echo "$(date -u +%FT%TZ) pile-up: $p holds a git checkout; NOT deleted, look at it"; continue
    fi
    rm -rf "$p" && echo "$(date -u +%FT%TZ) pile-up: removed $p (untouched 14 days)"
  done
}
run_once pile-up pile_up
exit 0
