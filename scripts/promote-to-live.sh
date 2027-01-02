#!/usr/bin/env bash
# Rule 51: promote Trial main to Live ONLY after ONE full test run (ci + full e2e) is green on the exact code promoted.
# Owner 2027-01-02 14:02 ("एक ही जगह जाँच करो, 2 जगह मत करो"): accepted proof is EITHER (a) Trial main's own ci + e2e
# green on that commit, OR (b) Trial main's tree hash equals the tree of the merged PR's head, whose ci AND full `e2e`
# gate (never "e2e (affected)") are completed/success — identical tree = identical code, so it is not tested twice.
# Owner 2026-12-21 19:00: EVERY Live release needs the owner's separate explicit approval for THAT release.
# Refuse unless LIVE_APPROVAL holds the owner's dated words for this release, e.g.
#   LIVE_APPROVAL='2026-12-21 20:10 "haan, speed wala live karo"' LIVE_APPROVAL_SHA=<approved Trial main sha> scripts/promote-to-live.sh "<desc>"
# LIVE_APPROVAL must be the owner's REAL words, copied exactly from the owner's chat message with its date and time.
# Never generate, paraphrase or assume it on the owner's behalf (owner 2026-12-21 19:17: "Record the owner's genuine
# approval and the exact approved commit for traceability. Do not generate or assume approval on my behalf.").
# The words and the full approved SHA are recorded permanently in the Live PR body (and git history); a line is also
# appended to Live's LIVE-VERSION.txt, but Live's own promote-from-trial.sh may rewrite that file on a later release.
_approval_re='^20[0-9]{2}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2} "[^"]{2,}"$'
if [[ "${LIVE_APPROVAL:-}" == *$'\n'* || "${LIVE_APPROVAL:-}" == *$'\r'* ]] || ! [[ "${LIVE_APPROVAL:-}" =~ $_approval_re ]]; then
  echo "REFUSED: no owner approval for this Live release (set LIVE_APPROVAL='YYYY-MM-DD HH:MM \"owner words\"')"; exit 3
fi
# The approval is tied to ONE release: LIVE_APPROVAL_SHA must be the exact Trial main commit the owner approved.
case "${LIVE_APPROVAL_SHA:-}" in ????????*) ;; *) echo "REFUSED: LIVE_APPROVAL_SHA (the approved Trial commit) is missing"; exit 3;; esac
echo "Owner approval: $LIVE_APPROVAL (release = Trial ${LIVE_APPROVAL_SHA})"
R=shantaztechnofoods/mihir-trial
sha=$(gh api repos/$R/commits/main --jq .sha)
case "$sha" in "$LIVE_APPROVAL_SHA"*) ;; *) echo "REFUSED: Trial main is now ${sha:0:7}, but the owner approved ${LIVE_APPROVAL_SHA:0:7}. Ask the owner again for this release."; exit 3;; esac
echo "Trial main $sha"
TRIAL_DIR=${PROMOTE_TRIAL_DIR:-/home/claude/mihir-trial}   # override only for tests (stubbed gh/git)
# Path (b) (owner 2027-01-02 14:02): the merged PR head already ran the full suite on the same tree → no second run.
GATE=""
pr=$(gh api "repos/$R/commits/$sha/pulls" --jq "[.[]|select(.merged_at != null and .merge_commit_sha == \"$sha\")][0]|\"\(.number) \(.head.sha)\"" 2>/dev/null)
pn=${pr%% *}; ph=${pr##* }
if [[ "$pn" =~ ^[0-9]+$ && "$ph" =~ ^[0-9a-f]{40}$ ]]; then
  git -C "$TRIAL_DIR" fetch -q origin main "+refs/pull/$pn/head:refs/remotes/origin/pr/$pn" 2>/dev/null
  mt=$(git -C "$TRIAL_DIR" rev-parse "$sha^{tree}" 2>/dev/null); ht=$(git -C "$TRIAL_DIR" rev-parse "$ph^{tree}" 2>/dev/null)
  if [[ "$mt" =~ ^[0-9a-f]{40}$ && "$mt" == "$ht" ]]; then
    hr=$(gh api "repos/$R/commits/$ph/check-runs?per_page=100" --jq '[.check_runs[]|select(.name=="e2e" or .name=="ci")|"\(.name)=\(.status)/\(.conclusion)"]|join(" ")')
    echo "Trial main tree $mt == PR #$pn head $ph tree; head checks: $hr"
    if echo "$hr" | grep -q "e2e=completed/success" && echo "$hr" | grep -q "ci=completed/success" && ! echo "$hr" | grep -qE "(e2e|ci)=completed/(failure|cancelled|timed_out)"; then
      GATE="Trial main tree == PR #$pn head tree (head $ph), whose full e2e was green (ci + e2e completed/success; owner rule 51: one full test run on the exact code)."
    elif echo "$hr" | grep -qE "(e2e|ci)=completed/(failure|cancelled|timed_out)"; then
      echo "PR_HEAD_E2E_NOT_GREEN: PR #$pn head has the same tree as Trial main but its ci/e2e is not green — not promoting"; exit 1
    fi
  else echo "Trial main tree ${mt:0:12} != PR #$pn head tree ${ht:0:12} — waiting for Trial main's own ci + e2e"
  fi
fi
[ -n "$GATE" ] && echo "$GATE"
for i in $(seq 1 80); do
  [ -n "$GATE" ] && break
  r=$(gh api "repos/$R/commits/$sha/check-runs?per_page=60" --jq '[.check_runs[]|select(.name=="e2e" or .name=="ci")|"\(.name)=\(.status)/\(.conclusion)"]|join(" ")')
  echo "$(date +%H:%M) $r"
  echo "$r" | grep -q "e2e=completed/success" && echo "$r" | grep -q "ci=completed/success" && break
  echo "$r" | grep -qE "e2e=completed/(failure|cancelled)" && { echo "MAIN_E2E_NOT_GREEN"; exit 1; }
  sleep 30
done
[ -n "$GATE" ] || echo "$r" | grep -q "e2e=completed/success" || { echo TIMEOUT; exit 1; }
[ -n "$GATE" ] || GATE="Promotion after Trial main full e2e green on $sha (owner rule 51)."
T=${sha:0:7}
LIVE_DIR=${PROMOTE_LIVE_DIR:-/home/claude/erp-live}
cd "$TRIAL_DIR" && git fetch -q origin
cd "$LIVE_DIR" && git fetch -q origin main && git switch -q main && git merge -q --ff-only origin/main
P=$(grep -oE 'MIHIR TRIAL commit [0-9a-f]+' LIVE-VERSION.txt | awk '{print $4}')
bash scripts/promote-from-trial.sh $T --relock --release promote/trial-$T --trial-repo "$TRIAL_DIR" >/dev/null 2>&1 || { echo PROMOTE_FAIL; exit 1; }
for f in .github/pull_request_template.md scripts/fix-needs-test.mjs scripts/logic-lock.mjs tests/dbBackupTrial.test.mjs tests/fixNeedsTest.test.mjs tests/logicLock.test.mjs tests/speedGuard.test.mjs; do [ -f $f ] && git rm -q $f; done
git diff --quiet $P $T -- supabase/functions/_shared/dbBackupCore.js && git checkout origin/main -- supabase/functions/_shared/dbBackupCore.js
# Traceability (owner 2026-12-21 19:17): append ONE line, never rewrite the file.
printf '%s %s approved: %s\n' "$(date +%Y-%m-%d)" "$sha" "$LIVE_APPROVAL" >> LIVE-VERSION.txt && git add LIVE-VERSION.txt
git commit -q --amend --no-edit
git diff --stat origin/main | tail -1
git push -q origin HEAD 2>&1 | grep -v remote
N=$(gh api repos/mihirshantaz-afk/erp-live/pulls -f title="ERP LIVE promotion: MIHIR TRIAL $T ($1)" -f head=$(git branch --show-current) -f base=main -f body="$GATE $1
Owner approval: $LIVE_APPROVAL
Approved Trial commit: $LIVE_APPROVAL_SHA
Trial main SHA promoted: $sha (equals the approved commit; checked before any write, owner rule 52)" --jq .number)
echo "Live PR $N"
L=mihirshantaz-afk/erp-live
for i in $(seq 1 30); do s=$(gh api repos/$L/pulls/$N --jq .head.sha); c=$(gh api "repos/$L/commits/$s/check-runs" --jq '[.check_runs[]|.conclusion]|join(",")'); [[ "$c" =~ ^(success,?)+$ ]] && { gh api -X PUT repos/$L/pulls/$N/merge -f sha=$s -f merge_method=merge --jq .merged; break; }; [[ "$c" == *failure* ]] && { echo LIVE_CI_FAIL; exit 1; }; sleep 15; done
sleep 70; m=$(gh api repos/$L/commits/main --jq .sha); gh api repos/$L/commits/$m/statuses --jq '.[0]|"\(.state) \(.description)"'; date +%H:%M
