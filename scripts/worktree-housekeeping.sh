#!/usr/bin/env bash
# DRY RUN ONLY: lists git worktrees that look safe to remove. It deletes nothing.
# A worktree is listed as a candidate only when:
#   - it has no uncommitted changes, and
#   - its branch has no commits that are not on any remote branch, and
#   - it is not the main checkout.
# Removing candidates needs the owner's yes (docs/DEVELOPMENT-SPEED-PROTOCOL.md section 3).
set -u
repo="${1:-.}"
cd "$repo" || exit 1
main=$(git rev-parse --show-toplevel)
total=0; cand=0; keep=0
while read -r line; do
  case "$line" in worktree\ *) wt="${line#worktree }";; *) continue;; esac
  total=$((total+1))
  [ "$wt" = "$main" ] && continue
  if [ ! -d "$wt" ]; then echo "PRUNABLE (directory gone): $wt"; cand=$((cand+1)); continue; fi
  dirty=$(git -C "$wt" status --porcelain 2>/dev/null | head -1)
  unpushed=$(git -C "$wt" log --oneline HEAD --not --remotes 2>/dev/null | head -1)
  size=$(du -sh "$wt" 2>/dev/null | cut -f1)
  if [ -z "$dirty" ] && [ -z "$unpushed" ]; then echo "CANDIDATE $size $wt"; cand=$((cand+1))
  else echo "KEEP      $size $wt ${dirty:+(uncommitted)}${unpushed:+(unpushed commits)}"; keep=$((keep+1)); fi
done < <(git worktree list --porcelain)
echo "total=$total candidates=$cand keep=$keep (dry run — nothing deleted)"
