# Owner rules (LOGIC LOCK)

The business rules the owner decided, one line each. Every rule is pinned by a test of the
same name in `tests/ownerRules.test.mjs` (runs in `npm test`). The test name IS the rule, with the date
the owner decided it when known.

**Changing a rule in this file needs the owner's yes in chat; update the test in the same PR.**
Never loosen a test to make it pass. A rule marked TODO is the owner's decision but main does not
follow it yet: its test runs as `todo` (reported, not failing). The PR that makes main follow the
rule removes the `todo` and changes the status here to "locked" in the same PR.
A rule marked UNCONFIRMED has no owner source yet: it stays `todo` and no code changes for it until the owner says yes.

Sources: `docs/FEATURE-MAP.md`, the module READMEs, the owner profile and the owner decisions of
2026-12-06 (local copies of the project docs), and the code comments that record owner decisions.

| # | Rule = test name | Status |
|---|---|---|
| 1 | BOM issue offers the destination popup: Save to Rack or Direct Production (rack BOMs only) | locked |
| 2 | Fill Rack on an empty rack unit reserves that exact slot and opens that rack's own BOM | locked |
| 3 | A rack slot holds one machine, of its own model only | locked |
| 4 | Fill Rack is never hidden because of stock (2026-12-07) | TODO: not on main yet (main still refuses Fill Rack when a part is short: bomFillCheck has no `fillable` flag and handleFillRack gates on chk.ok (fix/fill-rack-shortage not merged)) |
| 5 | Short parts at BOM issue go to the Stores owed pending list and never block the rack fill (2026-12-07) | TODO: not on main yet (main blocks a rack fill with short parts ('every component must be issued in full'); short lines do not become Stores owed jobs yet (fix/fill-rack-shortage not merged)) |
| 6 | Direct Production is allowed with short parts; the short parts go to Stores pending (2026-12-07) | TODO: not on main yet (main disables Direct Production while any part is short (fix/direct-production not merged)) |
| 7 | A part not issued at BOM Outward becomes a job owed by Stores on that machine (no stock moves) | locked |
| 8 | Owed work stays on the raising department's list after the machine is transferred; the department holding the machine may also close it (restored to pre-6-Dec behaviour, owner 7 Dec 11:01) | locked |
| 9 | The assigned department, the department holding the machine (BOM Issued = Assembly) or an admin can close a pending job; Stores parts may be received by inward users (restored to pre-6-Dec behaviour, owner 7 Dec 11:01) | locked |
| 10 | A machine with an open pending job cannot go from Trial to Ready; pending jobs never block any other stage move (2026-12-09) | locked (owner's yes in chat 2026-12-09 12:14 IST: every other stage may be crossed with jobs open, Trial → Ready may not. Faults and owed jobs alike; a fully received part counts as done. The card's Finish Trial → Ready button, Finish & Transfer Trial → Ready and Accept into Ready refuse and name the open jobs: `machine-tracker/readyRules.js`, tests `tests/readyPendingJobs.test.mjs`, `tests/e2e/pending-blocks-ready.mjs`. Owner 2026-12-09 14:08 IST: an Accept INTO Ready never raises a NEW pending job either — the Accept screen hides "Anything still pending from Trial? + Add Pending Item" for it and `handleAcceptHandover` refuses any row sent anyway (`acceptMayRaisePending` / `readyAcceptNewJobsError`, tests `tests/readyAcceptNoNewPending.test.mjs`, `tests/e2e/pending-blocks-ready.mjs`); every other Accept keeps the box) |
| 11 | Part received means fitted: the received part is issued straight to the machine (2026-12-06) | locked |
| 12 | READY is reached only through the Trial Certificate: Change stage to Ready is refused (2026-10-30) | locked |
| 13 | Finish & Transfer to Ready without a Trial Certificate is refused (2026-10-30) | locked |
| 14 | READY is final: a Ready machine never changes stage again (2026-10-30) | locked |
| 15 | Ready accept is admin-only | locked (owner's yes in chat 2026-12-15 16:01 IST: "ready-made machine accepts सिर्फ admin ... मैं किसी को देना चाहूँ तो वो दे सकता हूँ". Accept into Ready needs Machines → Accept into Ready (`acceptReady`): Admin / Super Admin by default, the owner can give it to any role in Role Management or to one user. Enforced in `canAcceptHandover` / `handleAcceptHandover` and in the database (migration 110, restrictive policy `handover_events_accept_ready`); tests `tests/readyAcceptPermission.test.mjs`, `tests/db/110_ready_accept_permission_tests.sql`. Every other department's Accept is unchanged) |
| 16 | A signature is required on every Accept (2026-11-02) | locked |
| 17 | A machine ON HOLD allows only Release: no start production, Change stage, Finish & Transfer, Accept, rack fill / remove / send, pull back, Trial Certificate, Report Issue, During-Work checklist or adding / removing files until the hold is released; viewing stays open (2026-12-09; Report Issue, checklist and files added 2026-12-09 12:09 IST) | locked |
| 18 | Trial → Ready over the target needs a typed reason (a correction never asks) | locked |
| 19 | The Assembly head starts the build himself; a production head without Finish & Transfer cannot (2026-11-04) | locked |
| 20 | Only a Super Admin can delete a machine (2026-11-03) | locked |
| 21 | The sender can take a machine back within 5 minutes, before accept; after that only an admin (2026-11-03) | locked |
| 22 | Hold reasons are quick buttons plus 'Other' with the worker's own text (2026-11-06) | locked |
| 23 | Time ON HOLD does not count toward the department timer (2026-12-06) | locked |
| 24 | The reason box and mic show only when a checklist point is marked ✗ Not done | locked |
| 25 | Every unticked checklist point needs a reason and becomes a pending job (2026-10-30) | locked |
| 26 | Timers count only working days: Tuesday (weekly off) is skipped (2026-12-06) | locked |
| 27 | Timers skip holidays too (2026-12-06) | locked |
| 28 | An admin can make any off day a working day, and that override wins (2026-12-06) | locked |
| 29 | A working day counts its full 24 hours: there is no factory-hours setting (2026-12-06) | locked |
| 30 | The working calendar is IST, whatever time zone the phone is set to (2026-12-06) | locked |
| 31 | Times show as 'Xh Ym' under 1 day and 'N days H h' at 1 day or more (2026-12-06) | locked |
| 32 | The bell reminds admins 2 days before, 1 day before and on an off day; only Super Admin / Admin change it (2026-12-06) | locked |
| 33 | A machine not accepted within 2 hours shows ON HOLD (overdue); a rack machine's clock starts at its release (2026-12-06) | locked |
| 34 | Near-limit warning at 80% of department time: once, dismissible, never for a machine on hold (2026-11-06) | locked |
| 35 | Delete = Archive with Restore: an archived item comes back, nothing is hard-deleted (2026-11-05) | locked |
| 36 | Clear Demo Data: Super Admin / Admin only, typed ARCHIVE, BOMs unticked by default, archives never deletes (2026-12-06) | locked |
| 37 | An admin can undo a wrong manual Inward / Outward entry from the last 24 hours only (2026-12-05) | locked |
| 38 | The inward row of a PO receive is the qty that actually arrived (2026-12-05, migration 075) | locked |
| 39 | Editing an item never changes its stock (stock moves only through the stock engine) | locked |
| 40 | Item status: stock ≤ 0 or below 15% of minimum is Critical, at or below minimum is Low, else Safe | locked |
| 41 | Idle stock = stock > 0 and no movement for 90 days; show-only (2026-12-05) | locked |
| 42 | Only a Super Admin can Reverse Receive or delete a PO record | locked |
| 43 | Only Super Admin manages logins (Add, Edit, Reset PW, Disable, Delete) (2026-12-06) | locked |
| 44 | The store keeper sees Machine Tracker read-only (browse departments, rack fill / direct-production issue, parts to give); no production actions (2026-12-31) | locked (owner 2026-12-31 10:16 "मशीन ट्रैकर के एक्सेस में ... डिपार्टमेंट पे क्लिक करके देख सकते हैं कितने कितने मशीन है ... कर कुछ नहीं सकता ... इफ कोई मशीन में उसको बात देना बाकी है तो उसको शो होना चाहिए" and 10:25 "उसको रैक व्यू भी होना चाहिए, उसमें फिल रैक वो भी कर सकना चाहिए"; replaces "The store keeper does not see Machine Tracker (2026-11-04)". the page is given in Role Management as on Live (Machine Tracker ON, accept / finish / send-off-rack OFF); the built-in default and migration 092 are unchanged; MachinePage isStoreDesk (may issue a BOM, no department, no accept / finish) shows StoreDeskView + the Production Rack View) |
| 45 | The Ready popup and the Data health check are for Super Admin / Admin only (2026-12-05) | locked |
| 46 | ERP screens are English only: the Hindi guard stays in place and is not widened (2026-12-05) | locked |
| 47 | The Dashboard always opens on the Line view; 3D only when tapped and never remembered (2026-11-06) | locked |
| 48 | The tap vibration is very light (10 ms) and on unless switched off (2026-11-06) | locked |
| 49 | Release ON HOLD needs a written reason of 3+ letters, saved in history and the audit log; every logged-in user may release (2026-12-09) | locked |
| 50 | Trial Certificate sign-off: the main signer (Machine Set and Trial By, name + signature) is required to confirm; optional Check By Service Engineer and Assisted By (Technician); reports show only who signed (2026-12-09) | locked |
| 51 | No mistake may reach Live. Every change must pass the static safety check (undefined names), unit tests, build, and a smoke e2e that opens every main page and every Machine Tracker card for each role, BEFORE Live promotion. Fast mode may skip waiting for the full e2e only for the Trial merge — never for Live. Live needs ONE full test run (ci + full `e2e`, never "e2e (affected)") green on the exact code promoted: either Trial main's own run, or the merged PR head's run when Trial main's tree hash equals that head's tree hash (identical code is not tested twice; scripts/promote-to-live.sh names the path in the Live PR body). (2026-12-14; one-run rule 2027-01-02 14:02) | locked |
| 52 | Every LIVE deployment needs the owner's separate, explicit approval for that one release: the promote script refuses unless LIVE_APPROVAL holds the owner's dated words and LIVE_APPROVAL_SHA is the exact Trial main commit approved; the protection is permanent (2026-12-21) | locked |
| 53 | A machine sent by Finish & Transfer belongs to the receiving department until it is accepted: it is counted and listed as the receiver's incoming (waiting to accept), a late accept is the receiver's ON HOLD, never the sender's; a rack-parked hand-over is unchanged, and pull-back returns it to the sender (2026-12-31) | locked |
| 54 | The receiving department takes its own machine off the rack: any login of the hand-over's department (staff and heads, with Accept machine) taps Take from rack, which opens the same Accept popup; only Confirm Acceptance releases it from the rack and accepts it, Cancel changes nothing; the Production Head / Admin Send off rack stays (2027-01-01) | locked |

Rule 51 source: owner in chat, 2026-12-14 14:40 (after the 14:39 Live incident, PR #617 "TrialGroupControls is not
defined"): "गलती हो ही ना वैसा काम करो, गलती तो करनी ही नहीं है, और कभी हो ही ना सके उसके लिए काम कर लो। ओनर एमडी में डाल दो, आपको ये पढ़ के ही काम करना है".
Enforced by: `scripts/check-undefined.mjs` (step "Static safety check" in the `ci` job, and
`tests/checkUndefined.test.mjs` inside `npm test`, so the Live repo's `npm test` runs it on every promotion),
`npm test`, `npm run build`, and `tests/e2e/page-smoke.mjs` (always picked by `scripts/e2e-pick.py` for any app-code change;
every main page + every Machine Tracker card list for admin, production head and staff).

Rule 54 source: owner in chat, 2027-01-01 09:43: "मैकेनिकल का जो भी स्टाफ है ना, बराबर, वो रैक से मशीन ले सकना चाहिए, वो सिस्टम बोला रहा वो क्यों है नहीं, वो कर दो"
and 09:51: "टेक फ्रॉम रैक रहेगा तब उसका एक पॉपअप दे देना तभी फिर से कंफर्म है ना ... एक्सेप्ट वाला ही ... एक्सेप्ट करते उस समय जो प्रोसेस करता है ना मैकेनिकल वाला, वो हो जाना चाहिए".
Before this, only machines.release (Production Head / Admin) could release a rack machine; the department saw "Waiting for your head to take it".
Enforced by: `supabase/migrations/119_mt_take_from_rack.sql` (`mt_take_from_rack`: active caller in the hand-over's to_department with
machines.accept, or machines.release / configDept / Admin; pending, rack release needed, not released, not ON HOLD; no policy widened),
`src/utils/rackTake.js` (`mayTakeFromRack`), `src/modules/machine-tracker/deptTake.jsx` (button + Accept popup, release on confirm),
`src/modules/machine-tracker/takeFromRack.js` (`handleTakeFromRack`). Tests: `tests/mechTakeFromRack.test.mjs`,
`tests/db/119_mt_take_from_rack_tests.sql`, `tests/e2e/mech-take-from-rack.mjs`.

Rule 53 source: owner in chat, 2026-12-31 10:13: "इलेक्ट्रिकल वाला ने अपना काम कर दिया, वो आगे ट्रांसफर कर दिया है ... ट्रायल वाला ने
एक्सेप्ट नहीं किया है, तो भी इलेक्ट्रिकल में शो होते हैं, या इलेक्ट्रिकल में होल्ड में या कुछ होता है, तो ट्रायल के होल्ड में चले जाने चाहिए ... एक डिपार्टमेंट
अगर ट्रांसफर कर दिया है तो जिसने ट्रांसफर कर दिया उसकी जिम्मेदारी खत्म हो गई है ... वो लॉजिक से काम करना चाहिए". Rule 33 is kept (a late accept
still shows ON HOLD), it is only counted under the receiver. Enforced by: `src/utils/ownerDept.js` (`ownerDeptOf`, the one owner-department
rule), used by Machine Tracker's department buttons / headings / Factory line / Needs action / On HOLD / Today line / "In your department"
(`activeGroups.js`, `mtFlow.js`, `mtUx.js todayCounts`, `MachinePage.jsx`); `lateMachines.js`, the Dashboard production line
(`productionLine.js`) and the bell already followed it. Tests: `tests/ownerDept.test.mjs`, `tests/e2e/mt-receiver-owns.mjs`.
Who may ACT (hold, close a job) is still enforced by the database on the machine's current department; this rule changes counting and listing.

Rule 52 source: owner in chat, 2026-12-21 19:00: "Every LIVE deployment requires separate, explicit owner approval."
and 19:11: "Keep the LIVE approval protection permanently. Do not remove it. Ensure approval is specific to each
release. Preserve all existing integrations, architecture and release workflow exactly as they are."
It supersedes the 18:45 auto-promote rule (`docs/OWNER-DECISIONS.md`). Enforced by: `scripts/promote-to-live.sh`
(exits 3 before any write unless `LIVE_APPROVAL` + `LIVE_APPROVAL_SHA` match), `tests/permanentStandards.test.mjs`
(order + behaviour test with stubbed gh/git), and `scripts/logic-lock.mjs` (the script, the test and the standards
docs are lock files). Rejected UI features: `docs/UI-UX-DESIGN-STANDARDS.md` (owner chat decisions 2026-12).

## Process rules

How work reaches main, not how the ERP behaves. These are pinned by their own test file and a CI
step, not by `tests/ownerRules.test.mjs`.

| # | Rule | Pinned by | Status |
|---|---|---|---|
| P1 | Fix the root cause, and every bug fix gets a test, so the same bug can never come back (owner's yes in chat, 2026-12-07 16:39). A PR whose title starts with `fix` or whose branch starts with `fix/` must add or modify a file under `tests/`; escape hatch: label `no-test-needed` or a PR-body line `No test needed: <reason>` | `scripts/fix-needs-test.mjs` (step "Fix PR must ship a test" in the `ci` job), `tests/fixNeedsTest.test.mjs`, CLAUDE.md rule 14 | locked |
| P2 | Old logic is never removed or changed silently: only ADD and GUARD (owner's yes in chat, 2026-12-07 17:08: "logic kabhi na badle uske liye kya karna chahiye vo bhi kar dena"). A PR that removes or weakens an entry of `docs/FEATURES.json` or a rule here, deletes a line holding a FEATURES.json evidence string from `src/`, or removes / changes a line of `src/**/*Rules.js`, `src/**/handlers.js`, `src/stores/*.js` or `supabase/migrations/*` needs the label `owner-approved-logic` AND a PR-body line `Owner approval: <date> <time> "<the owner's words>"` | `scripts/logic-lock.mjs` (step "Logic lock" in the `ci` job), `tests/logicLock.test.mjs`, `tests/featureInventory.test.mjs`, CLAUDE.md top block + rule 15 | locked |

Machine Tracker, Pending Jobs and Trial Certificate are LOCKED in Trial (logic-lock); any change to an existing line needs the owner's approval (owner 2026-12-09 09:37; every file under `src/modules/machine-tracker/`, `src/modules/pending-jobs/`, `src/modules/trial-certificate/` is protected by `scripts/logic-lock.mjs`).
