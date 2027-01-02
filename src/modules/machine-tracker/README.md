# Machine Tracker — `src/modules/machine-tracker/`

> **FROZEN (owner lock).** Part of the production flow BOM out → Machine Tracker → Ready. Do not change anything here without the owner's clear "yes" (skill `shantaz-erp-frozen-modules`).

## What it does
Production flow after the BOM is issued: Active Builds, the Production Rack View, stages, Finish & Transfer, Accept (signature + team), ON HOLD, pull-back (sender undo), Pending Jobs / issues on a machine, during-work checklists, Ready Machines, the staff "My Dashboard", the delay-reasons card and Super Admin machine deletion.

## Screens
- Machine Tracker page (nav id `machines`) — summary boxes, Active Builds, Rack View, Ready
- Finish & Transfer, Accept, Hold, Remove-from-rack and Delete popups (inside MachinePage.jsx); the Raise Pending Item (Report an issue) popup is in RaiseIssueModal.jsx, the Fill rack and Start Production popups in StartProductionModals.jsx (moved out unchanged, 2026-12-17)
- Staff "My Dashboard" panel (StaffMyDashboard.jsx)
- Admin "Ready machines" popup (ReadyMachinesPopup.jsx, mounted by the app shell)
- Embedded BOM Outward section at the top (the `bomSection` prop = OutwardPage from modules/inventory)

## Files
| file | lines |
|---|---|
| `DelayReasonsCard.jsx` | 126 |
| `MachinePage.jsx` | 5263 |
| `ReadyMachinesPopup.jsx` | 61 |
| `StaffEmpty.jsx` | 14 |
| `StaffMyDashboard.jsx` | 110 |
| `TrialGroupControls.jsx` (2026-12-14 owner 13:54 / 13:57: "Join machine" picker, "Unjoin", "Joined with <serial>" on Trial cards; migration 104) | 125 |
| `RackEmptyAge.jsx` + `rackEmptyAge.js` + `rackEmptyAge.css` (2026-12-14 owner 17:58: an empty rack unit not filled for more than 48 h turns red, "Not filled for N days"; reads machine_log.rack_left_slot / rack_left_at, migration 108) | 18 + 59 |
| `storeDeskRows.js` | 2026-12-31 (bug hunt E) — store desk helpers: a rack machine (BOM Issued) counts under Assembly; a rack-parked hand-over reads "On rack — waiting to be sent"; tested in `tests/bughunt1231.test.mjs` |
| `StoreDeskView.jsx` (2026-12-31 owner 10:16 + 10:25, rule 44 reworded) — a store login (may issue a BOM, no department, no accept / finish: `isStoreDesk`) sees the view-only store desk: To give (pending-stock `StoreToGive`) + machines by department (tap to list); the Production Rack View with Fill Rack shows below it; loaded on demand through `storeDeskLazy.jsx` (React.lazy + SafeBoundary) | 70 + 15 |
| `StoreDeskMore.jsx` + `storeDeskMore.css` (2027-01-01 owner 09:54) — the store desk's Work to complete (For Stores / I raised, with the existing Issue now and Give / Close of To give) and the department dashboard: one tile per department (Rack, Assembly, Mechanical, Electrical, Trial, Ready) with working / to accept / on hold / late / parts pending; tap a tile for its machines (where, now, how long, hold reason, late, open jobs with who raised them, Serials read-only, Add pending only where the database accepts it, Issue now). Loaded in parallel with `StoreDeskView.jsx` by `storeDeskLazy.jsx`; the serial sheet comes in as a prop | new |
| `storeDeptBoard.js` (2027-01-01 owner 09:54) — pure helpers of `StoreDeskMore.jsx`: tile grouping (rack machines on their own Rack tile, rule-53 owner otherwise), tile counts, machine state text, `storeAddPendingState` (mirrors the insert policies: unscoped login only, never a held machine), Work to complete actions; tested in `tests/storeDeskDepts.test.mjs` | new |
| `storePartSerials.js` (2027-01-01 owner 10:34) — `isStorePartSerialEditor`: the store (outward.bom + inward.submit, or the Stores department; never an admin path) may correct / add PART serials; mirrors DB migration 121 `store_part_serial_editor()`; used by `serialCorrection.js` and `StoreDeskMore.jsx` | new |
| `raiseIssueLazy.jsx` (2026-12-31 owner 17:21 / 17:23) — loads the Report an issue popup (`RaiseIssueModal.jsx`, now with "Stores (part needed)" and the Item Master part) on demand (React.lazy + SafeBoundary); the popup gets ModalX / ReasonChips / VoiceNoteRecorder / FocusDialog as its `kit` prop so it never imports the page chunk | 15 |
| `startProductionLazy.jsx` | loads `StartProductionModals.jsx` (Fill rack slot / Start production popups) on demand — size budget (2027-01-02) | 20 |
| `trialGroupRules.js` (2026-12-14: pure Trial-group helpers — members, join candidates by serial ending, who may join, group certificate block, Ready pre-check; up to 3 machines) | 125 |
| `trialGroupHandlers.js` (2026-12-14: `handleJoinTrialGroup` / `handleLeaveTrialGroup`, DB `join_trial_group` / `leave_trial_group`, migration 104; `finishTrialWithGroup` sends a joined group to Ready with one certificate) | 120 |
| `machineJoinRules.js` (2026-12-21, owner 12-18 19:08 / 12-21 11:38: pure — paired-BOM auto-join plan, join list of unpaired Active Builds in any department, Unjoin rule, "TM15 · NAME (serial)" label, group Trial → Ready wait message; same rules as migration 115) | 84 |
| `machineJoinView.js` (2026-12-21: the screen side of the join rules — Join button / list, group Trial → Ready wait text, "now in <department>", merged Active Builds card rows; kept out of the app shell chunk) | 109 |
| `machineJoinHandlers.js` (2026-12-21: `handleJoinMachines` / `handleLeaveMachineGroup` / `handleAutoJoinPaired`; local write first, then RPC `join_machine_group` / `leave_machine_group` / `auto_join_paired_machine`, migration 115; uses the Trial join when all are in Trial) | 125 |
| `PairedAutoJoin.js` (2026-12-21: renders nothing; mounted once in App.jsx, joins paired-BOM machines with the same serial, each pair tried once per session) | 32 |
| `machineJoinLazy.js` (2026-12-21, size budget: the app shell imports `createMachineJoinHandlers` / `PairedAutoJoin` from here; it loads `machineJoinHandlers.js` on first use — pure loading change) | 52 |
| `JoinedGroupCard.jsx` (2026-12-21, owner 13:42: one card per join group in Active Builds; 2027-01-01 owner 13:13: also in To accept, and repeated member step bars rest when all members are in one department, e.g. Ready — "A + B" header, serials, step bar or per-member departments, ONE Finish → Ready; members keep their own card body; rendering only; 2027-01-02 owner 10:57: the members' photos side by side at the top, member photos rest, members side by side on a wide card, Ready login list merged too); 2027-01-02 owner 14:35: phone shows ONE row per member (photo, model + S/N, status chip) that opens that member\'s full card, one at a time; laptop keeps all open) | 238 |
| `joinedJump.js` (2026-12-21, owner 13:36: tap "Joined with:" → scroll to and highlight the partner card; DOM only) | 39 |
| `groupMembersCache.js` (2026-12-21, watcher #717: reads a join group through `trial_group_members` — partners department RLS hides — for the "Joined with" line and the Trial → Ready wait check; read only) | 67 |
| `dispatch.js` + `dispatchHandlers.js` + `dispatchLazy.jsx` (light entry, the rest loads on demand) + `DispatchControls.jsx` + `DispatchSheet.jsx` + `gatePassPrint.js` (2026-12-18 owner 11:18, item 11: 🚚 Dispatch on a Ready card — vehicle, date, driver, transporter, invoice, address, photo, notes, signature; Dispatched section with search, Print gate pass GP-<year>-NNNN, Undo dispatch for Admin / Super Admin; `handleDispatchMachine` / `handleUndoDispatch`; data `stores/dispatchStore.js`, migration 114) | 140 + 95 + 190 + 170 + 95 |
| `prodHeadTidy.js` + `readyInfoFacts.js` + `ReadyInfoSheet.jsx` (2027-01-02 owner 13:32: the Production Head's top area has no duplicate Send to Mechanical — `PH_TOP_RACK_SEND` guards the old Awaiting release cards off, My work today lands on the rack crate; tapping a machine in Ready to dispatch opens the "Ready to dispatch" sheet — what this is, BOM, serial, trial, joined partner, ONE Dispatch + View report / View trial certificate; its own lazy chunk, hosted by dispatchLazy.jsx like the Dispatch sheet) | 15 + 55 + 65 |
| `checklists.jsx` | 142 |
| `constants.js` | 22 |
| `handlers.js` | 1163 |
| `hooks.js` | 17 |
| `index.js` | 5 |
| `parts.jsx` | 61 |
| `Machine3DButton.jsx` | 49 |
| `Machine3DSheet.jsx` | 144 |
| `MyWork.jsx` | 144 |
| `TimeRing.jsx` | 27 |
| `CardStepper.jsx` (2026-12-16: the Active Builds card stepper, moved out of `MachinePage.jsx`; 2026-12-23 owner 18:22, fix 10: Assembly is step 1 — the same five steps Assembly → Mechanical → Electrical → Trial → Ready as the header and staff cards; display only) | 90 |
| `cardSteps.js` (2026-12-23 owner 18:22, fix 10: the card stepper's Assembly step state and the 5-step count; pure, tested by `tests/mtActiveGroups.test.mjs`) | 12 |
| `activeGroups.js` (2026-12-23 owner 18:22, fix 13: Active Builds under department headings in line order — stable, not a late-first reorder — and the department buttons All / Assembly / Mechanical / Electrical / Trial; display only, tested by `tests/mtActiveGroups.test.mjs`) | 60 |
| `mtFlow.js` + `MtFlow.jsx` + `src/mt-flow.css` (entry CSS, like `src/mt-rows.css`; the MT page CSS chunk is at its size budget) (2026-12-24 owner 16:30, MT A to Z / world-class P1, display only: the **Factory line** strip — one box per stage whose number is the length of the list its tap opens; **Needs action** — one row per machine with ONE button that runs the page's own opener behind the card's gate (disabled buttons show their reason); the card's one status **band**; one page order for every role via CSS `order` (Rack View untouched, only lower); tested by `tests/mtFlow.test.mjs` and `tests/e2e/mt-factory-line.mjs`) | 520 |
| `mtFlowLazy.jsx` + `MtCardBand.jsx` (2026-12-25 owner 10:37, keep the structure, look like the video; display only): `mtFlowLazy.jsx` loads the Factory line / Needs action (`MtFlow.jsx`) on demand with a same-size placeholder, handing in Count / tapHaptic / the `mtFlow.js` rules via `setUi`; `MtCardBand.jsx` holds the card band (`CardBand`: left colour band, status pill, `TimeRing` time vs target). |
| `MtFilterBar.jsx` + `mtPolish1225.css` (2026-12-25 owner 11:52, the station tap must happen clearly; display only): `FilterBar` above the machine cards ("Showing Mechanical · 3 machines" + Show all, same height in every state, list cross-fade, none under reduced motion), loaded on demand by `mtFlowLazy.jsx`; `mtPolish1225.css` = selected station fill, one section-head size, Needs action names wrap, KPI tiles equal height. |
| `mtLine2.css` + `MtNavSummary.jsx` (2026-12-25 owner 14:48 "the factory line looks bad / next level / don't change the logic", 14:49 "easier to use", 15:04 "decision aap lo" on "every count in ONE place"; display only): `mtLine2.css` = the Factory line as ONE solid segmented track (equal stations, count + status chips on one baseline, Ready green, selected tinted + ringed, a soft light on the rail only on screen; phone 3 × 2); `MtNavSummary.jsx` = the band's summary line — the six summary boxes (same counts, same taps, `data-mt-nav` / `data-summary-card`), loaded on demand by `mtFlowLazy.jsx`. |
| `MtLoadingCards.jsx` (2026-12-24 owner 15:40, MT bugs B fix 1: loading cards until the first data load, instead of an empty state; `tests/mtBugsB.test.mjs`) | 15 |
| `bannerQueue.js` (2026-12-24 owner 15:40, MT bugs B fix 5: arrival / deadline banners wait their turn, one at a time; `tests/mtBugsB.test.mjs`) | 25 |
| `../../mt-rows.css` (not in this folder: loaded with the first-download CSS from `src/main.jsx` so this module's CSS chunk stays in its size budget; 2026-12-23 owner 18:22, fixes 12 + 13 + 5: the card's three rows — one main action, the work buttons, the grey Records row with History / PDFs / reports / serials / Delete — the department buttons and headings, the grey "Waiting for admin to accept" row; layout only, nothing hidden) | 70 |
| `RaiseIssueModal.jsx` (2026-12-17: the "Report an issue" popup — raises a pending item against the department that must fix it; moved out of `MachinePage.jsx` unchanged, pure move for the size cap; MachinePage passes its state and `onRaisePendingItem`) | 131 |
| `StartProductionModals.jsx` (2026-12-17: the Production Rack "Fill <slot>" popup and the "Start Production" popup; moved out of `MachinePage.jsx` unchanged, pure move for the size cap; MachinePage passes its state and handlers) | 206 |
| `cardTimerText.js` (2026-12-17 owner 11:15: the Active Builds card timer chip words — late reads "Took · Target · late"; pure, copy only) | 11 |
| `liveChrome.js` (2026-12-17 owner 16:26, display only, installed by `useMtMotion`: header pill Live / Reconnecting… / Offline — showing saved data, "Offline mode" in the local build; phone pull-to-refresh → `requestRefresh` of `src/realtime/liveStatus.js`; a cancelled touch never refreshes) + `holdPartArrived.js` (pure: hold with the "Material not arrived" chip or a chip-less typed not-arrived reason AND the owed part(s) in stock or received) + `PartArrivedHoldLine.jsx` (the green "Part has arrived — you can release the hold" line; its button opens the existing Release ON HOLD sheet) + `mtPremiumLive.css` | 190 |
| `reasonChips.js` (2026-12-18 owner 11:04: the quick reason chip lists for Release ON HOLD, late Finish delay reason, Work completed remark and Report an issue + pure `applyReasonChip` / `activeReasonChip`; a chip only writes text into the existing box) + `ReasonChips.jsx` (the 44 px chip row, same `.mtx-chip` look as the Hold chips; `data-reason-chip`) | 71 |
| `lateMachines.js` (2026-12-18 owner 11:04, pure: the ONE late list — every late count on the page and the Today "late" chip filter read it; a single card's late rule is unchanged and passed in) + `partsBlocking.js` (pure: open owed / not-issued part lines grouped by part, "N machines waiting · N in stock"; view gate admin / head / Stores) + `PartsBlockingPanel.jsx` ("Parts machines are waiting for" panel, collapsed on a phone, tap a part → its machines) (inline styles; gets `owedPartLines` from the page) + `PartsBlockingLazy.jsx` (loads the panel in its own small chunk: the page chunk is at its size budget) + `partsBlockingGate.js` (the view gate) + `checklistProgress.js` (pure: ticked / total of the latest During-Work response in the current department) + `CkProgress.jsx` ("· 6/8" inside the existing Fill checklist button) | 220 |
| `deptPhone.js` (2026-12-31 owner 11:32, pure: the "my department" tile sets On hold · Working · Sent by me · To accept · On rack built only from the board's own lists, the tile filter CSS, the plain-words Remarks / Problems rows, the card state word) + `DeptPhone.jsx` (phone-only tiles, card state head, Remarks / Problems block; display only) + `deptPhoneLazy.jsx` (loads them in their own small chunk, warmed at once so they paint with the board; tiles keep their height while loading) + `deptPhone.css` | 381 |
| `MtRareSheets.jsx` (2027-01-01 owner 16:08, PURE MOVE out of MachinePage.jsx for the page chunk size budget: Issue detail popup, Machine report sheet, report viewer, Admin Delete machine, Admin Pull back, rack-send undo, Sender Undo — each block verbatim as a component, same-named props) + `mtRareSheetsLazy.jsx` (loads them in their own small chunk, download started when the tracker chunk loads; fixed shape checked by `scripts/split-accounting.mjs` E2) | 324 |
| `DeptPhoneMore.jsx` (2027-01-02 owner 14:42, "कम स्क्रॉल, पूरी जानकारी": department phone only — the compact work card's **More** row (every secondary action one tap away) and the **Pending jobs** drawer opened from the left menu entry `src/app/layout/DeptJobsEntry.jsx` via `src/shared/deptJobsNav.js`; display only, own lazy chunk through `deptPhoneLazy.jsx`) + `deptPhoneMore.css` | 130 |
| `SonuStaff.jsx` (2026-12-31 owner 14:16 / 16:53 / 16:56: Assembly staff "Ready to assemble" rack cards with ONE "Start assembly" = the crate's Assemble handler + permission, and the "Rack <slot>" / "Direct — no rack" badge on every Assembly card; display only, own lazy chunk through `deptPhoneLazy.jsx`) + `sonuRackCards.js` (its pure helpers) + `sonuStaff.css` + `sonuStaffView.js` (pure: "Done — put back on rack <slot>" finish words, "On rack <slot> — waiting for <Dept>" Sent on row) | 170 |
| `deptTake.jsx` (2027-01-01 owner 09:43 / 09:51, migration 119: "Take from rack" for the receiving department — `useDeptTake`, `DeptTakeButton`, `CrateTakeButton`, `takeAcceptTitle`; opens the same Accept popup, releases on confirm) + `takeFromRack.js` (`createTakeFromRack` → `handleTakeFromRack`, wired in `handlers.js`) | 110 |
| `fastCore.js` (`makeFastSheet`, `mtSaving`, `loadFast`, `prefetchOnIdle`) + `MtSavingPill.jsx` + `fastSave.js` (own chunk: `mtSigIdCache`, `startOptimisticAccept`, `fastAcceptAnswer`, `fastFinishAnswer`) — 2027-01-01 owner 16:08, fast buttons: Accept (not Ready) and Finish & Transfer close their sheet when the handler starts its first write (`onStarted`), the card shows the accepted machine at once (put back if refused), the save runs on behind a small "Saving…" pill, a failure shows a red message with "Try again" that reopens the sheet with the kept draft; the signature id is read once per user; first-send follow-ups save together (`runPendingSaves` + `together`) | 164 |
| `oneSave.js` (own chunk, loaded by `handlers.js`, prefetched by `fastSave.js`) — 2027-01-01 owner 16:08, part 2 of the fast buttons, migration 125: ONE server call for Finish & Transfer (`mt_finish_transfer_v1`) and Accept (`mt_accept_handover_v1`) instead of 6–10; same rows (the stores' own row mappers), SECURITY INVOKER so the caller's RLS decides exactly as before; function missing → remembered for the session and the old request-by-request path runs unchanged; a refused follow-up row keeps the same "tap to retry" / red "not saved" messages; tested in `tests/mtOneSaveRpc.test.mjs` and `tests/db/125_mt_one_save_rpc_tests.sql` | 430 |
| `StaffMyDashboard.jsx` (since 2026-12-31 loaded on demand when "My Dashboard" is tapped — React.lazy in MachinePage, own chunk) | — |
| `adminPreview.js` (2026-12-31 owner 15:08, pure: the six "What to do now" lists On hold · Accept late · On rack · Problems · Parts missing · Late, built only from the page's own lists, each row with what / who / since / what to do and the act its button opens) + `AdminPreview.jsx` (boxes + the list a box opens; buttons call the page's own openers; display only) + `adminPreview.css`; loaded by `mtFlowLazy.jsx` `AdminPreview` in its own chunk (placeholder `.adp-wait` in `src/mt-flow.css`) | 427 |
| `machine3dControls.js` | 87 |
| `machine3dModel.js` | 103 |
| `machine3dParts.js` | 9 |
| `machine3dScene.js` | 210 |
| `mtDraft.js` | 124 |
| `mtMotion.js` | 351 |
| `mtUx.js` | 230 |
| `mtSafety.js` (2026-12-07 regression fixes: send, retry, hold and accept helpers; pure) | 102 |
| `mtReliability.js` (2026-12-21 owner 17:53: `withBusy` / `acceptBusyAnswer` — Take from Rack and Accept never stay greyed out; 2026-12-15 owner 23:27, reliability fixes with no logic change: a thrown save never leaves a dialog on "Saving…" (`settleSave`), one toast's timer never clears a newer toast (`showOwnToast`), a refused Change stage / failed Assemble goes back to what the database kept (`rollbackStageRow`, `restoreRackRows`), a second Assemble / Accept tap while saving is ignored (`claimStart`, `isBusyResult`); pure) | 65 |
| `failText.js` (2026-12-16 copy polish #671: the body text of a failure toast — a permission / sign-in refusal from the server says "This action is not available. Tell your admin.", a real handler message is shown as it is, no message says "Check your internet and try again."; pure) | 21 |
| `mtGuards.js` (2026-12-07 guards, hunt findings 3/5/8: cancelled-link repair, Ready needs the certificate, second acceptor; pure, DB injected) | 91 |
| `readyRules.js` (2026-12-09 owner: an open pending job refuses Trial → Ready only — card button, Finish & Transfer, Accept into Ready; pure. 2026-12-09 14:08: no new pending job at Accept into Ready) | 49 |
| `mtBugsA1224.js` + `pullBackJobs.js` + `pullBackRule.js` (2026-12-24, owner ~15:40 "fix the mistakes as you go"): `certModalSeed` — Finish → Ready opens the saved certificate; `cardTimerAt` / `cardTimerLate` — card timer frozen at the send, red only by the Late list rule; `pullBackJobsToClose` + `closePullBackJobs` — pull-back / Undo closes (never deletes) the jobs the cancelled send created. Test `tests/mtBugsA1224.test.mjs` | 62 + 46 |
| `useIdleReady.js` (moved verbatim from MachinePage.jsx, 2026-12-07) | 29 |
| `ReadyCard.jsx` + `readyCard.css` (2026-12-16, owner: one Machine Ready card after THIS user accepts into Ready) | 52 |
| `readyCardFacts.js` (read-only facts for the Ready card; opens it after the appreciation overlay) | 53 |
| `timeRing.js` | 55 |
| `rackSerials.js` (2026-12-10 owner: critical parts + serials of a rack machine, view model over `rptCriticalItems`; 14:35: pure correction helpers `locateSerial` / `findSerialElsewhere` / `serialCorrectionError` / `apply*SerialFix`; 15:09: quick reasons `SERIAL_FIX_REASONS`; 2026-12-14 11:49: Admin too, `serialAddTarget` / `machineSerialClash` / `applyMachineSerialChange`) | 299 |
| `RackCriticalSerials.jsx` (rack-card chip + the Rack Details "Critical Serials" tab and its label; read-only except the Super Admin's correct-serial sheet; 15:09: `MachineSerialsButton` on every board card; 2026-12-14 11:49: Admin / Super Admin "Edit serial numbers": pencil, + Add serial, main serial Change) + `rackSerials.css` | 348 |
| `mtKeyboard.js` (2026-12-11 owner K2: on a phone the box being typed in comes up above the soft keyboard; installed by `useMtMotion`, layout / scroll only) | 120 |
| `lazyReports.jsx` (2026-12-11 owner item 10: the Company / Customer / On-hold / Pending-jobs report screens load on demand — `React.lazy` + `importWithReload`, a skeleton while loading, `SafeBoundary` on failure; warmed when idle) | 84 |
| `serialCorrection.js` (2026-12-10 owner 14:35: `handleCorrectCriticalSerial`, Super Admin corrects one critical serial in its source record; DB `correct_critical_serial`, migration 084; 2026-12-14 11:49: Admin too + `handleAddCriticalSerial` / `handleChangeMachineSerial`, DB `add_critical_serial` / `change_machine_serial`, migration 103) | 118 |
| `MachineJobsSheet.jsx` (2026-12-14 owner 11:54 / 11:57: "Pending jobs (N)" on the production card instead of the 3D button; its sheet LEFT = parts owed to the machine with status + Part received, RIGHT = by department: checklist remarks, Report Issue calls, owed work, ON HOLD; the red ON HOLD banner, the checklist-remarks note, the Part received "Received by" + signature block, the Accept "Still pending" list and the detail's jobs history; display only) + `mtJobsSheet.css` | 327 |
| `CalledInSheet.jsx` (2026-12-18 owner 10:59: "Called for this machine" at the top of the View pending sheet — the Called button's items for that machine, from `calledJobsForMachine`; read-only rows + Mark done in the jobs list / Show all called; inline styles, the MT CSS chunk is at its budget) | 60 |
| `MtDesk.jsx` + `mtDesk.css` + `mtDesk.js` (2027-01-01 owner 18:37–18:54: "Operate any department" for the Production Head / "Find a machine, job or dispatch" for Admin under What to do now — By department with the page's own openers, Pending jobs with who called / completed, Dispatched search; `DispatchedDialog` = the top Dispatched pop-up; own chunk from `AdminPreview.jsx`; display only) | 265 |
| `jobWho.js` (2027-01-01 owner 18:39: who called a pending job and who completed it — person · department · IST time; pure) | 53 |
| `NavDispatched.jsx` (2027-01-01 owner 18:54: "Dispatched (N)" at the end of the top summary line on every tab, opens the Dispatched pop-up; own chunk from `MtNavSummary.jsx`) | 40 |
| `machineJobsView.js` (2026-12-14: pure view model for that sheet — `machineJobsView`, `machineRemarks`, `holdInfo`, `partStatus`, `receiveRequirement` / `receiveMissing`) | 157 |
| `timelineFlags.js` (2026-12-14 owner 13:37: which timeline stage carries the HOLD / "Waiting accept" / "Accept · Late" pill; display only) + `TimelinePills.jsx` (those pills, placed above the stage dot) | 99 |
| `mtPolish.js` (`MT_JOURNEY`, `journeyIndex`, `jumpToList` — tile tap brings the list into view) + `mtPolish.css` (card action groups main · work · records · danger with equal 40 / 44 px heights and one icon + text style, name / serial / timer hierarchy, 28 px pending pill, solid sticky header, paused timer, reduced motion). 2026-12-16 00:08 / 00:12 (owner): the "⋯ More" card menu (`CardMoreMenu.jsx`) and the 6-stop card journey (`JourneyPreStops.jsx`) of 15 Dec are removed — every action is visible on the card again, 4-step stepper back | 230 |
| `MtJumpChips.jsx` + `mtJump.js` + `mtJump.css` (2026-12-17, owner 14:04, layout batch 3): "Machines (N) ↓" / "Rack ↓" chips in the admin Today row and the staff "Your machines" panel scroll to the first card / `[data-mt-rack-section]` under the sticky header (sections never reordered); `rackWhyFirst` prints a Fill Rack reason once per rack model. Display only; tests `tests/mtLayoutBatch3.test.mjs`, `tests/e2e/mt-layout-batch3.mjs` | 70 |
| `FinishPhoto.jsx` + `lazyFinishPhoto.jsx` + `finishPhoto.js` + `finishPhoto.css` (2026-12-18, owner item 4, 11:13): OPTIONAL photo at Finish & Transfer ("Add photo (optional)", camera / file picker, compressed, thumbnail + Remove; never required), saved after a successful send through `handleUploadAttachment` as a machine attachment named `finish-photo-h<handoverId>`; "Photo from <Dept>" on the next department's card and Accept sheet, list under Stage History. Tests `tests/finishPhoto.test.mjs`, `tests/e2e/mt-finish-photo.mjs` | 138 + 67 + 76 |
| `lazyTrialCert.jsx` (2026-12-18, size budget): the Trial Certificate fill / view modals (`TrialCertificateModal`, `TrialCertificatePrintModal` from `modules/trial-certificate/index.js`) load on demand — same names and props, warmed when idle, SafeBoundary + importWithReload. Keeps the Machine Tracker page chunk inside `docs/perf/size-budget.json` without raising it | 41 |
| `MtTopActions.jsx` + `mtTopActions.js` (2026-12-18, owner 11:04): staff "Your machines" top card shows the full card's actions (Finish, Checklist, Report Issue, Mark jobs done, Certificate, Put on hold) under the primary next step; gates and openers are the full card's own (`topActs` in MachinePage), display only. Tests `tests/mtTopActions.test.mjs`, `tests/e2e/mt-staff-top-actions.mjs` | 68 |
| `mtPremium.jsx` + `mtPremium.css` (2026-12-17, owner 16:26, premium items 1 + 2): re-exports `StageIcon` / `PartThumb`, `partPhotoFor(items)` (one cached part-photo index per Item Master object) and `MissingPhotos` (photos on the card "Missing: …" chip; a phone shows the first part's photo). Kept out of `MachinePage.jsx` (line cap). Display only; tests `tests/mtPremiumIconsPhotoInk.test.mjs`, `tests/e2e/mt-premium-icons-photo.mjs` | 40 |
| `stepEmpty.js` (2027-01-02, owner 13:32 dead-buttons audit): `STEP_EMPTY` — the plain message a staff route step (Rack · Accept · Work · Send) shows on tap when its list is empty (no section drawn); the tap used to do nothing. Test `tests/deadButtons0102.test.mjs`, browser `tests/e2e/dead-buttons.mjs` | 9 |
| `usePhoneWidth.js` (2026-12-21 owner 18:21: true at ≤ 767 px; the phone-only Active Build card "Details" toggle) | 21 |
| `MyWorkToday.jsx` (2026-12-21 owner 17:53: phone "+N ›" scroll cue, `hiddenRight`; the admin Late row = the page's `lateNow`) + `myWorkToday.js` + `mwtBuild.js` (styles: the "My work today" panel section at the end of `src/world-ui.css`) (2026-12-17, owner 16:34): the compact "My work today" panel first on the page, per role (admin: Awaiting accept / On hold / Late / Pending jobs / Racks to fill; worker: accept / in your department — late / checklists / jobs; Production Head grouped per department; Stores: Parts owed to machines), counted from the lists the page already shows; each row jumps to the exact card (`jumpTo`). Embedded in a head's existing "My work today" panel. Display + navigation only; tests `tests/myWorkToday.test.mjs`, `tests/e2e/mt-my-work-today.mjs` | 170 |
| `journey.js` + `JourneyBar.jsx` + `journey.css` + `journeyLazy.jsx` (2026-12-18, owner 11:13, item 1 "machine journey"; `journeyLazy.jsx` loads the line and the History PDF on demand, MT size budget): `machineJourney()` = time in each department from recorded hand-overs (`sentAt` / `acceptedAt` / `actualDurationMinutes`) and `departmentEnteredAt`; unknown data gives no segment, never a guess. `JourneyRow` = one compact line on the Active Builds card (strip in department colours + icons; hover / tap shows exact IST dates) and the "History PDF" button (admin / heads). Display only; tests `tests/mtJourney.test.mjs`, `tests/e2e/mt-journey-pdf.mjs` | 50 |
| `HistoryPdf.jsx` + `historyPdf.css` (2026-12-18, owner 11:22, item 15): the INTERNAL full-history PDF ("Internal — not for customer"): journey with entered / left IST dates, who accepted / finished + signatures, holds, pending jobs and calls, checklists, photos. Loaded only when tapped; prints with `printWithTitle` (body class `print-mt-history`). Read only | 150 |
| `BoardingPass.jsx` (2026-12-15 owner item 6, 23:20, UI only: the "boarding pass" at the top of Finish & Transfer and Accept — From → To with a big arrow, model + serial in mono, Target / Actual (Accept: Window / Waiting) and Status, checklist / pending / signature chips; `FinishPass`, `AcceptPass`, display only) + `boardingPass.css` (ticket notch + perforation, slide-up entrance, reduced motion) | 230 |
| `mtHeader.js` + `mtHeader.css` (2026-12-15 owner item 4, UI only: on a phone the top bar collapses to a slim "Machine Tracker + ⋯" strip on a finger scroll down and comes back on scroll up / ⋯ / the top; transform + opacity only, reduced motion instant; `installCompactHeader` — installed by `useMtMotion`, CSS @imported by `mtMotion.css`, the ⋯ is a DOM button it adds to the header — `nextHeaderCollapsed`, `createHeaderController`, `ensureMoreButton`) | 253 |
| `mtMotionPack.js` (2026-12-15 owner 23:37, display only: `trackLate` — one cue when a machine turns late, late dot paused off screen; `listMotionQuiet`) + `useMtListMotion.js` (the admin card list fades in after a summary tile tap, with the shared `useRowMotion` look, decided after the commit) + `mtMotionPack.css` (Trial Certificate sheet enter / step fade, calm late ring, compositor header flash, kept space for Delay reasons / Rack View, reduced motion) | 150 |
| `mtTabOrder.js` (2026-12-16 polish 2, owner 2026-12-15 23:37, keyboard only: `useMtTabOrder` — Tab / Shift+Tab on a card's action row follow the visual order, Finish & Transfer first and Delete last; no button moves or hides) + `mtPolish2.css` (laptop type floor: no text under 11 px on the board; phone journey line wraps; phone build tag in the right gutter; dark tick boxes) | 100 |
| `boardStamp.js` + `cardClock.js` + `MtCardTick.jsx` + `mtPaint.js` (2026-12-18, owner 11:04, MT phone speed, plumbing only): `useBoardStamp` — the DeferredBoard stamp changes only when board data changes (every page `useState` is tracked; sheet-only states are left out); `MtCardTick` — each admin card has its own minute tick (one shared 60 s timer, 4 cards per task); `waitForPaint` — Finish / Accept / Hold paint their busy state before the same save. Tests `tests/mtPhoneSpeed.test.mjs`, `tests/e2e/mt-phone-speed.mjs` | 137 |

`index.js` is the public surface — the app shell and other modules import only from it:
`MachinePage`, `ReadyMachinesPopup`

## How it plugs into the app
The screens here are presentational: state and every write (handler) still live in the app shell
`src/app/App.jsx` and come in as props. Handlers wired into this module's components:

| component | prop | App.jsx handler(s) |
|---|---|---|
| `<MachinePage>` | `onUpdateTrialCertificate` | `handleUpdateTrialCertificate` |
| `<MachinePage>` | `onUpdateStage` | `handleUpdateMachineStage` |
| `<MachinePage>` | `onNavigate` | `goToPage` |
| `<MachinePage>` | `bomSection` | `handleUpdateStock`, `handleSetItemDefaultRate`, `handleUpdateBOM`, `handleCreateBOM`, `handleRenameBOM`, `handleAddOutward`, `raiseNotIssuedJobs`, `handleClearPending`, `handleCreateMachine`, `handleAbortMachineCreate`, `handleRemoveRackMachine`, `handleDuplicateBOM`, `handleDeleteBOM`, `computeBOMDeletionInfo`, `handleCreateChecklistTemplate`, `handleUpdateChecklistTemplate`, `handleDeleteChecklistTemplate`, `flashSaveError` |
| `<MachinePage>` | `onStartProduction` | `handleStartProduction` |
| `<MachinePage>` | `onRemoveRackMachine` | `handleRemoveRackMachine` |
| `<MachinePage>` | `onUpdateBOM` | `handleUpdateBOM` |
| `<MachinePage>` | `onFinishTransfer` | `handleFinishTransfer` |
| `<MachinePage>` | `onAcceptHandover` | `handleAcceptHandover` |
| `<MachinePage>` | `onRegisterSignature` | `handleRegisterSignature` |
| `<MachinePage>` | `onUploadAttachment` | `handleUploadAttachment` |
| `<MachinePage>` | `onDeleteAttachment` | `handleDeleteAttachment` |
| `<MachinePage>` | `onResolvePendingItem` | `handleResolvePendingItem` |
| `<MachinePage>` | `onReceivePendingItem` | `handleReceivePendingItem` |
| `<MachinePage>` | `onIssuePendingPart` | `handleIssuePendingPart` |
| `<MachinePage>` | `onPullBackHandover` | `handlePullBackHandover` |
| `<MachinePage>` | `onDeleteMachine` | `handleDeleteMachine` |
| `<MachinePage>` | `onSetMachineHold` | `handleSetMachineHold` |
| `<MachinePage>` | `onRaisePendingItem` | `handleRaisePendingItem` |
| `<MachinePage>` | `onReleaseHandover` | `handleReleaseHandover` |
| `<MachinePage>` | `onAssignRackSlot` | `handleAssignRackSlot` |
| `<MachinePage>` | `onReserveRackSlot` | `handleReserveRackSlot` |
| `<MachinePage>` | `onFillRack` | `handleFillRack` |
| `<MachinePage>` | `onSubmitDuringWorkChecklist` | `handleSubmitDuringWorkChecklist` |
| `<ReadyMachinesPopup>` | `onOk` | `markReadySeen` |
| `<ReadyMachinesPopup>` | `onView` | `markReadySeen` |

**Phase C (docs/SHELL-CONTEXT.md, modules/c-machine-tracker; owner/handler yes for Trial,
27 Nov 2026):** the Machine Tracker writes — `handleUpdateMachineStage`, `handleStartProduction`,
`handleReserveRackSlot`, `handleFillRack`, `handleAssignRackSlot` (+ its helper `clearRackSlot`),
`handleFinishTransfer`, `handleAcceptHandover` (+ `acceptHistoryEntry`, `promoteAcceptedMachine`),
`handleSubmitDuringWorkChecklist`, `handlePullBackHandover`, `handleSetMachineHold`,
`handleDeleteMachine`, `handleReleaseHandover`, `handleUploadAttachment`, `handleDeleteAttachment` —
live in this folder's `handlers.js` (moved verbatim, `createMachineTrackerHandlers(shell)`,
`requiresShell` 8). `acceptHistoryEntry` / `promoteAcceptedMachine` are returned too: App.jsx's
stuck-accept repair (`repairStuckAcceptRef`, run from an effect) still calls them.
`markReadySeen` uses `useCallback`, so it lives in `hooks.js` (`useMachineTrackerHooks({ readyUid,
setReadySeen })`, called by App.jsx at the hook's old place, above the auth gate — same hook order).
The pending-item writes are in `modules/pending-jobs/handlers.js`, the certificate write in
`modules/trial-certificate/handlers.js`, the BOM-issue writes in `modules/inventory/handlers.js`.
App.jsx passes every one of them to the pages exactly as before (the table above).
`handleOverrideRating` (admin department-rating override; only its `guarded.overrideRating` wrapper
references it, no page does today) moved into `handlers.js` as well (modules/c-mt-override-rating,
pure move) — removing it is a separate owner decision, never part of a move.

Depends on other modules (imported through their `index.js`): `modules/bom`, `modules/pending-jobs`, `modules/reports`, `modules/trial-certificate`, `modules/whatsapp`
Shared code used: `src/shared/components/LeadIcon.jsx`, `src/shared/components/OfflineBanner.jsx`, `src/shared/components/SafeBoundary.jsx`, `src/shared/format.js`, `src/shared/machineStages.js`, `src/shared/ui/SignaturePad.jsx`, `src/shared/ui/Topbar.jsx`, `src/shared/voice/VoiceNote.jsx`
Lower layers used: `src/realtime/`, `src/stores/`, `src/utils/`
Used by: `app/App.jsx (shell)`

## Data: stores, tables, functions
Store functions called (by this module directly, or by the handlers above):
- `src/auth/AuthContext.jsx` → `useAuth`
- `src/auth/auditStore.js` → `appendAuditWithUser`
- `src/stores/attachmentsStore.js` → `deleteAttachment`
- `src/stores/attachmentsStore.js` → `signedUrlFor`
- `src/stores/attachmentsStore.js` → `uploadAttachment`
- `src/stores/bomsStore.js` → `bomCreate`
- `src/stores/bomsStore.js` → `bomDelete`
- `src/stores/bomsStore.js` → `bomRename`
- `src/stores/bomsStore.js` → `bomUpdate`
- `src/stores/checklistsStore.js` → `createResponse`
- `src/stores/checklistsStore.js` → `createTemplate`
- `src/stores/checklistsStore.js` → `deleteTemplate`
- `src/stores/checklistsStore.js` → `updateTemplate`
- `src/stores/handoverStore.js` → `adminCancelHandover`
- `src/stores/handoverStore.js` → `fetchHandoverById`
- `src/stores/handoverStore.js` → `handoverAccept`
- `src/stores/handoverStore.js` → `handoverCreate`
- `src/stores/handoverStore.js` → `releaseHandover`
- `src/stores/itemsStore.js` → `fetchItems`
- `src/stores/itemsStore.js` → `itemUpdate`
- `src/stores/itemsStore.js` → `updateStockAndHistory`
- `src/stores/machinesStore.js` → `fetchMachineLockState`
- `src/stores/machinesStore.js` → `fetchMachines`
- `src/stores/machinesStore.js` → `machineAppendHistory`
- `src/stores/machinesStore.js` → `machineCreate`
- `src/stores/machinesStore.js` → `machineDelete`
- `src/stores/machinesStore.js` → `machineUpdate`
- `src/stores/machinesStore.js` → `updateMachineBomKey`
- `src/stores/outwardStore.js` → `createOutward`
- `src/stores/outwardStore.js` → `deleteOutwardByIssueId`
- `src/stores/outwardStore.js` → `updateOutwardRef`
- `src/stores/pendingItemsStore.js` → `createPendingItem`
- `src/stores/pendingItemsStore.js` → `pendingItemIsDone`
- `src/stores/pendingItemsStore.js` → `pendingItemIsOpen`
- `src/stores/pendingItemsStore.js` → `pendingItemIsPart`
- `src/stores/pendingItemsStore.js` → `pendingItemRemaining`
- `src/stores/pendingItemsStore.js` → `pendingItemStage`
- `src/stores/pendingItemsStore.js` → `receivePendingItem`
- `src/stores/pendingItemsStore.js` → `receivePendingPart`
- `src/stores/pendingItemsStore.js` → `resolvePendingItem`
- `src/stores/pendingStore.js` → `bulkCreatePending`
- `src/stores/pendingStore.js` → `clearAllPending`
- `src/stores/pendingStore.js` → `pendingDelete`
- `src/stores/pendingStore.js` → `updatePendingBomKey`
- `src/stores/ratingsStore.js` → `createRating`
- `src/stores/signaturesStore.js` → `getMySignature`
- `src/stores/signaturesStore.js` → `reauthenticateByPassword`
- `src/stores/signaturesStore.js` → `saveMySignature`

Database tables touched through those stores: `audit_log`, `bom_definitions`, `checklist_responses`, `checklist_templates`, `department_ratings`, `employee_signatures`, `handover_events`, `item_history`, `items`, `machine_attachments`, `machine_log`, `outward_log`, `pending_handover_items`, `pending_item_receipts`, `pending_log`, `users`
Database functions (RPC): `machine_append_history`, `receive_pending_part`
Migrations this module relies on (by file name in `supabase/migrations/`): `021_dept_workflow_phase_a`, `022_dept_checklists`, `023_pending_handover_items`, `024_machine_attachments`, `025_department_ratings`, `027_machine_dept_durations`, `029_dept_employees`, `030_dept_roster_view`, `031_accept_team_snapshot`, `035_role_machine_permissions`, `036_rack_release`, `038_rack_release_policy`, `044_handover_admin_pullback`, `045_machine_rack_slot`, `047_rack_set_guard`, `048_rack_set_serial_guard`, `049_rack_unit_guard`, `050_handover_main_employee_ref`, `051_admin_cleanup`, `053_go_live_security`, `055_machine_hold`, `057_accept_signature`, `058_department_rls`, `060_super_admin_delete_machine`, `063_machine_history_append`, `064_realtime_publication`, `084_correct_critical_serial`, `103_mt_admin_serial_edit`
Edge Functions / serverless: 
- `voice-transcribe` (mic → text in the during-work / pending-job boxes; secret `GEMINI_API_KEY`)
- `whatsapp-send` (optional stage alerts via modules/whatsapp helpers)

## Permissions (`canDo(module, action)` keys checked here or in its handlers)
`inward.submit`, `machines.accept`, `machines.finishTransfer`, `machines.release`, `machines.updateStage`, `outward.bom`, `outward.delete`
The database (RLS policies) is the real enforcer; the UI gates only hide buttons.

## Audit event types (written by this module or its handlers)
`acting_main_assigned`, `attachment_deleted`, `attachment_uploaded`, `bom_created`, `bom_deleted`, `bom_duplicated`, `bom_renamed`, `bom_updated`, `checklist_submitted_accept`, `checklist_submitted_finish`, `checklist_template_created`, `checklist_template_deleted`, `checklist_template_updated`, `department_rated`, `handover_cancel_unlinked`, `handover_overrun_narrated`, `handover_pulled_back`, `handover_released`, `handover_sent`, `inventory_edit`, `machine_created`, `machine_deleted`, `machine_issue_aborted`, `machine_rack_removed`, `outward_bom`, `outward_manual`, `pending_cleared`, `pending_item_completed_on_receipt`, `pending_item_issued`, `pending_item_raised`, `pending_item_received`, `pending_item_resolved`, `production_started`, `rack_crate_filled`, `rack_slot_assigned`, `rack_slot_released`, `signature_registered`, `stock_adjust`, `trial_certificate_updated`
Every audit type is also listed in `AUDIT_EVENT_TYPES` in `tests/regression.test.mjs` when it must never disappear.

## Tests
Unit / static tests that read this module: `tests/moduleSwitch.test.mjs`, `tests/popupHost.test.mjs`, `tests/rackSlots.test.mjs`, `tests/readyPopup.test.mjs`, `tests/staffMode.test.mjs`; plus `tests/regression.test.mjs` (inventory + size floor for this folder).
Browser suites (`tests/e2e/`): `go-live-workflows`, `delete-machine`, `staff-hold`, `sender-undo`, `take-from-rack`, `transfer-pending-item`, `pending-part-or-comment`, `part-received-completes`, `mt-polish`, `mt-search`, `my-dashboard`, `delay-reasons`, `ready-popup`, `arrival-alert`, `assembly-start-checklist`, `compact-checklist`, `back-closes-popup`, `voice-note`, `voice-transcribe`, `bom-photo`, `mobile-sweep`, `offline`, `live-sync`, `harden-stress`, `time-ring`

## How to verify it
Open Machine Tracker as admin and as a department staff user: summary boxes, Rack View, one machine through Finish & Transfer → Accept, put it ON HOLD and release, pull a hand-over back, raise and resolve a pending job.

Automated: `npm test && npm run build`, then `E2E_ONLY=<suite> scripts/ship.sh check` for the suites above (full `scripts/ship.sh check` before any PR).

## Deploy / replace this module in the Live ERP
See `docs/MODULE-PROMOTION.md`. In short:
1. Copy this whole folder from the Trial ERP over `src/modules/machine-tracker/` in Live (replace, do not merge by hand).
2. Diff `index.js`: every name other modules import must still be exported (`npm run build` fails if not).
3. The handlers in `handlers.js` / `hooks.js` travel with the folder. Run `node scripts/module-check.mjs machine-tracker --against <live>`: section 5b lists shell keys and the `createMachineTrackerHandlers(shell)` line Live's App.jsx still needs (one-time App.jsx step; also the `useMachineTrackerHooks({ … })` line). **Machine Tracker is LOCKED in ERP LIVE: nothing moves there without the owner's "haan".**
4. Apply any NEW migration the change needs (additive, in number order, BEFORE merging) and redeploy any Edge Function listed above that changed.
5. `npm test`, `npm run build`, the browser suites listed above, then merge; Vercel deploys `main`.
