// src/modules/machine-tracker/MachinePage.jsx — moved verbatim from the former single-file src/App.jsx
// (module-folder split, 2026-11-04). Behaviour is unchanged; see this folder's README.md.
import React, { useEffect, useRef, useMemo, useDeferredValue } from "react"; import { sameId } from "../../utils/sameId.js";   // 2026-12-14 (owner 17:58): safe id compare
import { StoreDeskView } from "./storeDeskLazy.jsx";
import { pendingHandoverOf, ownerDeptOf, sentAwayFrom, isSentAhead } from "../../utils/ownerDept.js";   // 2026-12-31 (owner 10:13, rule 53): a transferred machine belongs to the receiving department
import { localIsoDate } from "../../stores/localDate.js";
import { flushSync } from "react-dom";
import { Wrench, User, Boxes, AlertOctagon, Trash2, Bell, History } from "lucide-react";
import { appreciate } from "../../shared/motion/appreciation.js";
import { LeadIcon, LeadLabel, Glyph } from "../../shared/components/LeadIcon.jsx";
import SafeBoundary from "../../shared/components/SafeBoundary.jsx";
import { useProgressiveCount } from "../../shared/components/useProgressiveCount.js";
import MoreRowsNote from "../../shared/components/MoreRowsNote.jsx";
import { DEPARTMENT_SEQUENCE, readDeptWorkflowSettings, isClosedDay, nextDepartment, computeElapsedMinutes, computeOverrun, isHoldOverdue, heldMinutes, handoverClockStart, machineDeptTimer, isRackReleaseHop, formatDuration, canAcceptHandover, canAcceptIntoReady, canFinishTransfer, canStartAssembly, canConfigureDept, workerIdsOf, canResumeAccept, partialSaveText, newSendKey, acceptTiming, acceptClockMinutes, acceptClockFor } from "../../utils/handoverLogic.js";
import { pendingItemIsPart, pendingItemIsDone, pendingItemIsOpen, pendingItemStage, pendingItemRemaining } from "../../stores/pendingItemsStore.js";
import { formatRatingBadge, summarizeMachineRatings } from "../../utils/ratingLogic.js";
import { startChecklistResponse, toggleAnswer, setAnswerRemark, validateChecklistAnswers, checklistProblemText, pickTemplate, setAllAnswers, hasChecklistResponse } from "../../utils/checklistLogic.js";
import { reconcileTeam, readTeamMemory, writeTeamMemory } from "../../utils/teamMemory.js";
import { reconcileOpenRecord } from "../../realtime/liveRecord.js";
import { useOnline } from "../../shared/components/OfflineBanner.jsx";
import { pulseOffline } from "../../utils/online.js";
import { isVoiceAttachment, voiceNotesFor } from "../../utils/voiceNote.js";
import { PHYSICAL_RACK_LAYOUT, physicalRackFamily, rackCapacityFor, buildFamilyRacks, slotLabel, rackViewLog, pairSlotOf, bomFillCheck, rCrateIssues, rackBoms } from "../../utils/rackSlots.js";
import { BomPhotoThumb } from "../bom/index.js";
import { Machine3DButton } from "./Machine3DButton.jsx";
import { MachineJobsSheet, MachineJobsBody, PendingJobsButton, HoldBanner, RemarksNote, ReceiveSignBlock, AcceptStillPending, JobsHistoryList, HoldMetaLine } from "./MachineJobsSheet.jsx";   // 2026-12-14 (owner 11:54 / 11:57): Pending jobs (N) replaces the card's 3D button
import { machineJobsView, machineRemarks, holdInfo, receiveRequirement, receiveMissing, RECEIVE_MISSING_TEXT } from "./machineJobsView.js";
import { timelineFlags } from "./timelineFlags.js"; import { StagePills, OffTimelineHoldPill } from "./TimelinePills.jsx";   // 2026-12-14 13:37 (owner): HOLD / Waiting accept pill on the stuck timeline stage
import { ChecklistBulkBar, ChecklistRows, flagChecklist } from "./checklists.jsx";
import { MT_FILTER_LABELS, RACK_UNIT_COLORS, RACK_UNIT_STATUS, RACK_UNIT_STATUS_ORDER } from "./constants.js";
import { DelayReasonsCard, rackFillShortWhy } from "./DelayReasonsCard.jsx"; import { RackEmptyAge } from "./RackEmptyAge.jsx";   // 2026-12-14 17:58 (owner): empty > 48 h → red "Not filled for N days"
import { AttachmentLink, ModalX, SenderUndoButton } from "./parts.jsx";
import { FinishPhotoPicker, FinishPhotoThumb, FinishPhotoHistory, saveFinishPhoto } from "./lazyFinishPhoto.jsx";   // 2026-12-18 (owner item 4, 11:13): optional photo at Finish & Transfer (loads on demand)
import { importWithReload } from "../../utils/lazyImport.js";
// 2026-12-31: "My Dashboard" (opened by a tap, read-only) loads in its own chunk — room in the tracker chunk for the Sonu rack cards
const StaffMyDashLazy = React.lazy(() => importWithReload(() => import("./StaffMyDashboard.jsx")).then((m) => ({ default: m.StaffMyDashboard })));
const StaffMyDashboard = (p) => <React.Suspense fallback={null}><StaffMyDashLazy {...p} /></React.Suspense>;
import { StaffEmpty } from "./StaffEmpty.jsx";
import { MtLoadingCards } from "./MtLoadingCards.jsx"; import { pushBanner, shiftBanner } from "./bannerQueue.js";   // 2026-12-24 (owner 15:40, MT bugs B fixes 1 + 5)
import { CRITICAL_MODES, JobHistory, PendingJobRows, cleanPendingJobs, emptyPendingJob, flagField, pendingItemsProblem, canActOnPendingJob, dbUnscopedBy, pendingJobNeedsClose, fitToastTitle, newReceiptKey, calledJobsFor } from "../pending-jobs/index.js";
import { JobChecklistGroup, JobsDrawerHead, JobsDrawerDoneBar, JobDetailLines, jobCanBulkDone, owedPartLines } from "../pending-jobs/index.js";   // 2026-12-15 (owner item 5, 23:20): the drawer as a checklist + Mark selected done
import { RPT_PERIODS, canOpenReport, machineReportRef, printWithTitle, resolveReportMaster, rptCompany } from "../reports/index.js"; import { AtoZMachineReport, CustomerMachineReport, OnHoldReport, PendingJobsReport } from "./lazyReports.jsx";   // 2026-12-11 (owner item 10): report screens load on demand
import { TrialCertificateModal, TrialCertificatePrintModal } from "./lazyTrialCert.jsx";   // 2026-12-18: loads on demand (MT size budget) — same names, same props
import { waAlertTime, waDispatch } from "../whatsapp/index.js";
import { fmtDate, svgDataUri } from "../../shared/format.js";
import { displayDay } from "../../shared/displayDay.js";   // 2026-12-23 (MT audit M7): Ready day on the Ready login list (ISO or "20 Dec 2026")
import { DISPLAY_STAGES, DISPLAY_STAGE_COLORS, MACHINE_STAGES, STAGE_COLORS, displayStageOf } from "../../shared/machineStages.js";
import { SignaturePad } from "../../shared/ui/SignaturePad.jsx";
import { FocusDialog } from "../../shared/ui/useDialogFocus.js";
import "../../shared/ui/a11yTouch.css";   // 2026-12-15 (owner 23:37): 44px targets, lite / phone blur off, focus ring, TC check boxes
import { focusMachineCard } from "../../shared/ui/focusCard.js";   // 2026-12-15 (owner 23:37): focus back on the card after Accept / Finish; 44px targets, lite blur, contrast
import { Topbar } from "../../shared/ui/Topbar.jsx";
import { readMtView, saveMtView } from "../../utils/mtViewMemory.js";   // 2026-12-26 (owner 2026-12-25 16:49): MT keeps its place for the session (display only)
import { VoiceNoteLine, VoiceNoteRecorder, VoicePlayButton } from "../../shared/voice/VoiceNote.jsx";
import Count from "../../shared/ui/Count.jsx";
import { RaiseIssueModal } from "./raiseIssueLazy.jsx"; import { FillSlotModal, StartProdModal } from "./StartProductionModals.jsx";   // 2026-12-17: pure move (chaukidar 16 size cap)
import { toast as sonnerToast } from "../../shared/ui/toast.js";
import { useMtMotion, leftToDoText } from "./mtMotion.js";
import "./mtMotion.css";
import "./mtPolish.css"; import { useMtListMotion } from "./useMtListMotion.js";   // 2026-12-15 motion pack: list fade after a tile tap (+ mtMotionPack.css)
import "./mtPolish2.css"; import { useMtTabOrder } from "./mtTabOrder.js";   // 2026-12-16 polish 2: card Tab order + laptop type floor, phone header, dark tick boxes (UI only)
import "./mtCards3.css";   // 2026-12-17 14:04 (owner, batch 3): Called badge, compact phone card, one checklist style, chip tap area (UI only)
import { nextStepFor, checklistLeftFor, checklistLabel, HOLD_REASON_CHIPS, HOLD_OTHER, composeHoldReason, holdReasonError, nearLimitList, deadlineAlertPlan, deadlineAlertText, deadlineAlertKey, readDismissed, writeDismissed, headDepartmentsFor, sortByUrgency, myWorkSummary, isAdminOnlyAccept, sentTodayCount, shortLeft, todayCounts, readyLoginSummary, machinesInReady } from "./mtUx.js";
import { lateMachines } from "./lateMachines.js";   // 2026-12-18 (owner 11:04): ONE late list for every late count
import { PartsBlockingLazy as PartsBlockingPanel } from "./PartsBlockingLazy.jsx";   // 2026-12-18 (owner 11:14, item 7)
import { canSeePartsBlocking } from "./partsBlockingGate.js";
import { checklistProgressFor } from "./checklistProgress.js";
import { CkProgress } from "./CkProgress.jsx";   // 2026-12-18 (owner 11:14, item 10)
import { NextStepButton, NearLimitStrip, MyWorkPanel, TodayLine } from "./MyWork.jsx";
import { TimeRing } from "./TimeRing.jsx";
// 2026-12-15 23:20 (owner item 6): boarding-pass look for Finish & Transfer / Accept (UI only)
import { FinishPass, AcceptPass } from "./BoardingPass.jsx";
// 2026-12-17 (owner 11:15): the "Departments called" button is no longer a second bell
import { PhoneCall } from "lucide-react";
import { calledJobsForMachine, calledScopeDepartments, WorkToComplete, preloadWorkToComplete, jobByLine, PendingWho } from "../pending-jobs/index.js";   // 2026-12-18 10:59 (owner): Called items on the card sheet
import { ClipboardList, ChevronDown } from "lucide-react"; import { usePhoneWidth } from "./usePhoneWidth.js";   // 2026-12-17 14:04 (owner, batch 3 item 4): the one checklist icon on every card
import { useIdleReady } from "./useIdleReady.js";
import { tapHaptic } from "../../utils/haptics.js";
import { pickDraft, draftHasInput, writeDraft, readDraft, clearDraft, applyDraft, DRAFT_RESTORED_TEXT, shouldClearDraftOnClose } from "./mtDraft.js";
import { settleSave, isBusyResult, showOwnToast, acceptBusyAnswer, withBusy } from "./mtReliability.js";
import { isSupabaseEnabled } from "../../config/env.js";
import { followUpRetryDescription, retryToastsToClear, finishVerb, holdAllowedByDb } from "./mtSafety.js"; import { trialToReadyBlock, acceptMayRaisePending } from "./readyRules.js"; import { TrialGroupControls } from "./TrialGroupControls.jsx"; import { finishTrialWithGroup } from "./trialGroupHandlers.js"; import { trialGroupMembers } from "./trialGroupRules.js";   // 2026-12-09 (owner): Trial → Ready refused while a pending job is open; |// 2026-12-14 (owner 13:54 / 13:57): join Trial machines, one certificate, Ready together (migration 104)
import { certModalSeed, cardTimerAt, cardTimerLate } from "./mtBugsA1224.js"; import { partReceiveRoute, stockOfCode, partInStoreText } from "../pending-jobs/index.js";   // 2026-12-24 (owner ~15:40 "fix the mistakes as you go"): MT bug fixes A
import { trialTimeOf } from "./trialGroupHandlers.js";   // 2026-12-16 (owner): each joined Trial machine keeps its own Trial time
import { joinedGroupWaitMessage } from "./machineJoinView.js"; import { hasFreshGroup, ensureGroupMembers, withGroupMembers } from "./groupMembersCache.js";   // 2026-12-21 (owner 12-18 19:08): a joined group goes to Ready only when every machine is accepted in Trial
import { TrialGroupBadge } from "./TrialGroupControls.jsx";   // 2026-12-21 13:36 (owner): the joined line on the My work cards too
import { joinedCardReducer, joinedCardElement } from "./JoinedGroupCard.jsx"; import { memberHidesReadyFinish, mergedGroupOf } from "./machineJoinView.js";   // 2026-12-21 13:42 (owner): one card per join group in Active Builds
import { joinedAcceptList } from "./machineJoinView.js";   // 2027-01-01 (owner 13:13): a joined set handed to a department is ONE card in "To accept" too
import { DispatchButton, DispatchPanel, isDispatched, mayDispatch, openDispatchSheet } from "./dispatchLazy.jsx";   // 2026-12-18 (owner 11:18, item 11): Dispatch + gate pass after Ready (migration 114)
import { ReadyCard } from "./ReadyCard.jsx"; import { claimReadyCard, releaseReadyCard } from "../../shared/readyCardClaim.js"; import { whenAppreciationGone } from "./readyCardFacts.js";   // 2026-12-16 10:26 (owner): ONE Machine Ready card replaces the two Ready toasts
import { holdBlockMsg, releaseReasonError, mayReleaseHold } from "../../utils/holdRule.js";
import { ReasonChips } from "./ReasonChips.jsx";   // 2026-12-18 (owner 11:04): quick reason chips on Release / late Finish / Work completed (+ Report Issue)
import { failText, NO_NET_TEXT } from "./failText.js";   // 2026-12-16: toast body — permission → "not available", nothing → "check your internet"
import { readDepartmentHeads } from "../../utils/departmentHeads.js";
import { installBigMoments } from "../../shared/motion/bigMoments.js"; import { RackSerialsChip, RackSerialsTabLabel, RackSerialsPanel, MachineSerialsButton } from "./RackCriticalSerials.jsx"; import { jumpToList } from "./mtPolish.js"; import { CardStepper } from "./CardStepper.jsx"; import { ALL_DEPTS, activeViewList, deptCounts, withDeptHeadings, activeBreakdown } from "./activeGroups.js"; import { isReadyNow } from "../../utils/readyRule.js"; import { formatReadyDate } from "../../utils/readyDate.js";   // 2026-12-15 (owner 17:48): tile jump (UI polish batch 1); 2026-12-16 00:08 (owner): the card keeps its earlier layout, no ⋯ More / 6-stop journey | 2026-12-10 (owner 11:04 IST): critical serials on the rack, read-only
import { cardTimerText } from "./cardTimerText.js";
import { PartArrivedHoldLine } from "./PartArrivedHoldLine.jsx";   // 2026-12-17 (owner 16:26): "Part has arrived" on a held card (UI only; the Live pill + pull-to-refresh are installed by useMtMotion → liveChrome.js)
import { JourneyRow } from "./journeyLazy.jsx";   // 2026-12-18 (owner 11:13 item 1 / 11:22 item 15): card journey line + internal History PDF, display only
import { useState, beginBoardTrack, useBoardStamp } from "./boardStamp.js"; import { MtCardTick } from "./MtCardTick.jsx"; import { paintOnce } from "./mtPaint.js";   // 2026-12-18 (owner 11:04): MT phone speed — board redraws only when board data changes, per-card minute tick, "Saving…" painted before the save
import { MtJumpChips } from "./MtJumpChips.jsx"; import { rackWhyFirst } from "./mtJump.js"; import { StageIcon, PartThumb, MissingPhotos, partPhotoFor } from "./mtPremium.jsx";   // 2026-12-17 (owner 16:26, premium items 1 + 2: department icons, part photos) | 2026-12-17 (owner 14:04, MT layout batch 3): "Machines (N) ↓" / "Rack ↓" jump chips near the top
import { MyWorkToday } from "./MyWorkToday.jsx"; import { buildMyWorkToday, goMyWorkRow, heldList } from "./mwtBuild.js";   // 2026-12-17 (owner 16:34): "My work today" per role
import { FilterBar as MtFilterBar } from "./mtFlowLazy.jsx";   // 2026-12-25 11:52 (owner): the filter bar above the cards (same on-demand chunk)
import { FactoryLine, NeedsAction } from "./mtFlowLazy.jsx"; import { CardBand } from "./MtCardBand.jsx"; import { comingInto, FLOW_DEPTS } from "./mtFlow.js";   // 2026-12-24 16:30 (owner: MT A to Z, world-class P1): Factory line · Needs action · card band · one page order (UI only; styles in src/mt-flow.css, entry CSS like mt-rows.css)
import { DeptTilesLazy, DeptCardHeadLazy, DeptRemarksLazy } from "./deptPhoneLazy.jsx";   // 2026-12-31 11:32 (owner): department phone screens — my tiles, card state, Remarks / Problems (display only, own chunk)
import { RackJumpLazy, CrateStartLazy, RackBadgeLazy } from "./deptPhoneLazy.jsx"; import { rackBackStep, rackBackLabel, sentOnText, fromDeptWord } from "./sonuStaffView.js";   // 2026-12-31 (owner 14:16 / 16:53 / 16:56): Sonu rack cards + badges (own chunk), rack-return words
import { useDeptTake, takeAcceptTitle, CrateTakeButton } from "./deptTake.jsx";   // 2027-01-01 (owner 09:43 / 09:51, migration 119): Take from rack = the Accept popup, release + accept on confirm
import { AdminPreview } from "./mtFlowLazy.jsx";   // 2026-12-31 15:08 (owner): "What to do now" for Admin / Production Head (display only, own chunk)
import { isStorePartSerialEditor } from "./storePartSerials.js";
import { makeFastSheet, loadFast, prefetchOnIdle } from "./fastCore.js"; import { MtSavingPill } from "./MtSavingPill.jsx";   // 2027-01-01 (owner 16:08): fast buttons — the sheet closes on Confirm, the save runs on behind a small "Saving…" pill

// Staff view building blocks (phone first). Defined once at module level so a
// re-render (the 60 s timer tick, a toast, a dialog opening) updates the cards
// in place instead of re-creating them — the cards no longer re-play their
// entrance and the counts can roll. Same markup as before; `mid` (machine id)
// lets the motion layer follow a card from one section to the next.
// 2026-11-05 (fast tap) — renders `render()` like the inline block it
// replaces, but only when `stamp` changes. MachinePage passes a
// useDeferredValue() of a per-render stamp, so in the tap's urgent render the
// stamp is still the previous one: React keeps the board as it is and paints
// the sheet / toast at once; the deferred (interruptible) render that follows
// carries the new stamp and draws the board from that render's own, current
// values. Nothing is skipped for good — the board is always at most one
// background render behind. `urgent` (optional) lists state that must show
// in the same frame — a controlled <select> inside the cards, an expand
// toggle — and re-renders the block at once when one of them changes. The
// department board holds buttons only, so it needs none.
// 2026-11-05 (fast tap) — focus only. The Confirm button the worker just
// pressed still held focus when React removed the closing sheet; Chrome then
// recalculated style + layout for the whole page in the middle of that commit
// (≈30 ms at 4x CPU) and again for the frame. Letting go of focus at the tap,
// before anything on the page has changed, costs almost nothing. Focus lands
// on <body> — where it landed anyway once the sheet was removed. Called only
// after the sheet's own checks pass (a refused tap keeps its focus).
function releaseSheetFocus() {
  try {
    const a = typeof document !== "undefined" ? document.activeElement : null;
    if (a && a !== document.body && typeof a.blur === "function" && a.closest && a.closest(".modal-backdrop")) a.blur();
  } catch { /* focus housekeeping must never break an action */ }
}

// 2026-11-05 (fast tap) — run a purely visual extra (success seal, toast)
// right after the next paint, so the tap's own frame only closes the sheet.
// The toast library measures its height on mount (a forced layout); after the
// paint the page is clean and that read is cheap.
function afterPaint(fn) {
  const run = () => { try { fn(); } catch { /* decoration must never break an action */ } };
  try { requestAnimationFrame(() => setTimeout(run, 0)); } catch { setTimeout(run, 0); }
}

const sameList = (a, b) => a === b || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => Object.is(x, b[i])));
const DeferredBoard = React.memo(function DeferredBoard({ render }) { return render(); },
  (a, b) => a.stamp === b.stamp && sameList(a.urgent, b.urgent));

function StaffSection({ title, count, hint, children }) {
  return (
    <div className="wu-section" data-staff-section={title}>
      <div className="wu-section-head">
        <h2 className="wu-section-title">{title}</h2>
        <span className={`wu-count${count ? " is-on" : ""}`}><span className="sr-only">{count} machines</span><Count value={count} aria-hidden="true" /></span>
        {hint && <span className="wu-section-hint">{hint}</span>}
      </div>
      {children}
    </div>
  );
}
function StaffCard({ children, tone, mid }) {
  return <div className="mt-card no-lift wu-card" data-tone={tone || undefined} data-mt-mid={mid != null ? mid : undefined}>{children}</div>;
}
// The grey Confirm button says what is still missing, in words (display only).
function LeftToDo({ text, ...rest }) {
  if (!text) return null;
  return (
    <div className="mt-left" role="status" {...rest}>
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
      <span>{text}</span>
    </div>
  );
}

// MT audit 2026-12-23 (M11, owner 11:26): a finger-driven phone / tablet (no hover, coarse pointer) gets no autofocus
// on open, so the on-screen keyboard does not cover the quick-pick chips / the sheet button. A laptop keeps it.
const fingerFirst = () => { try { return !!(typeof window !== "undefined" && window.matchMedia && window.matchMedia("(hover: none) and (pointer: coarse)").matches); } catch { return false; } };

if (typeof window !== "undefined") preloadWorkToComplete();   // 2026-12-31: Work to complete is ready before the staff view paints (no layout shift)

export function MachinePage({ machineLog, outwardLog = [], onIssuePendingPart = null, onUpdateTrialCertificate = null, onSaveTrialVideo = null, onSkipTrialVideo = null, trialGroupApi = null, dispatchApi = null, canView = () => true, onUpdateStage, onNavigate = () => {}, canDo = () => true, bomDefs = {}, onStartProduction, onRemoveRackMachine, onUpdateBOM,
  // 2026-10-30 — the BOM Outward section (an embedded OutwardPage), or null
  // when this role may not issue a BOM.
  bomSection = null,
  // Shortfall rows from BOM Outward. Used to show, on the rack, which
  // components a machine sitting there is still waiting for — the store needs
  // that before anyone tries to start production on it. Optional: [] simply
  // hides the indicator.
  pendingLog = [],
  // Phase A props (optional — the page keeps working if any are missing)
  handovers = [], settings = {}, onFinishTransfer, onAcceptHandover, onRegisterSignature, currentUser = null,
  // Phase B props (optional — fall back to [] when migrations not applied)
  checklistTemplates = [], pendingHandoverItems = [], attachments = [], deptRatings = [],
  // 2026-11-01 — for the full machine report opened from a card.
  checklistResponses = [],
  // 2026-10-30 — Item Master, so a pending job can name the missing part by code.
  items = {},
  onUploadAttachment, onDeleteAttachment, onResolvePendingItem, onReceivePendingItem, onPullBackHandover, onSetMachineHold, onDeleteMachine = null, onCorrectCriticalSerial = null, onAddCriticalSerial = null, onChangeMachineSerial = null,
  // Migration 028 — During-Work checklist handler. Optional; button hides when
  // no template is configured for the machine's current department.
  onSubmitDuringWorkChecklist,
  // Migration 029 — list of all users (for the Finish-modal worker + Main
  // Employee pickers). Empty array when Supabase isn't enabled or the list
  // hasn't loaded yet; UI falls back to a text hint in that case.
  allUsers = [],
  // Phase 1 — raise a pending item mid-work (Trial finds a fault that belongs
  // to an earlier department). Optional: the button hides when absent.
  onRaisePendingItem,
  // Migration 036 — a production head releases a machine off the rack.
  onReleaseHandover, onTakeFromRack,   // 2027-01-01 (owner 09:43 / 09:51, migration 119): the receiving department takes from the rack (deptTake.jsx)
  // 2026-10-31 — rack slots (brief §14): pin a rack machine to one slot, or
  // reserve an empty slot for the next BOM set issued for that model.
  onAssignRackSlot, onReserveRackSlot, onFillRack,
  // Material-arrived badge. A critical part issued later from Pending Stock is
  // already recorded as a `pending_fulfilled` audit row, but nothing told the
  // department waiting on it that it had arrived — they found out by asking.
  // Read-only: the badge is derived, nothing new is stored.
  auditLog = [],
  // 2026-11-03 — { filter, n }: the admin Ready popup's "View in Machine
  // Tracker" opens this page on a given filter (n changes per request).
  filterRequest = null,
  // 2026-12-24 (owner 15:40, MT bugs B fix 1): false until App's first data load has finished —
  // loading cards show instead of an empty state ("No machines yet", "No machine is in your department").
  dataReady = true }) {
  beginBoardTrack();   // 2026-12-18 (MT phone speed): before the first useState — see boardStamp.js
  // motion3 (visual only): hand-over glide on the card stepper + Ready sparkle
  useEffect(() => { installBigMoments(); }, []);
  // 2026-12-26 (owner 2026-12-25 16:49): coming back to Machine Tracker in the same browser tab opens the
  // tab / filter / station / search you left (src/utils/mtViewMemory.js); a Dashboard request still wins.
  const [mtView0] = useState(() => readMtView(currentUser?.username || currentUser?.id, { filterRequest }));
  const [filter,   setFilter]   = useState(mtView0.filter);
  // 2026-10-30 — page layout: two tabs (Production / Transfer & Accept), the
  // Departments Called panel behind a header bell, and a collapsible BOM
  // section. Each remembers nothing it shouldn't: the BOM fold is the only
  // per-browser preference.
  const [mtTab,       setMtTab]       = useState(mtView0.mtTab);
  const [searchQ,     setSearchQ]     = useState(mtView0.searchQ);
  const [deptPick,    setDeptPick]    = useState(mtView0.deptPick);   // 2026-12-23 (owner 18:22, fix 13): Active Builds department button (activeGroups.js ALL_DEPTS)
  useEffect(() => {
    if (!filterRequest || !filterRequest.filter) return;
    setMtTab("production"); setSearchQ(""); setFilter(filterRequest.filter);
  }, [filterRequest?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  const [showCalled,  setShowCalled]  = useState(false);
  // Open by default on a wide screen; on a phone the six BOM cards would push
  // the machines a full screen down, so it starts folded there. An explicit
  // choice is remembered either way.
  const [bomOpen,     setBomOpen]     = useState(() => {
    try { const v = localStorage.getItem("erp_mt_bom_open"); if (v !== null) return v === "1"; } catch {}
    return typeof window === "undefined" || window.innerWidth >= 768;
  });
  const toggleBom = () => setBomOpen((v) => { try { localStorage.setItem("erp_mt_bom_open", v ? "0" : "1"); } catch {} return !v; });
  const [expanded, setExpanded] = useState(null);
  const [stageMap, setStageMap] = useState({});
  // Phase 1 — "Update Stage" is a legacy Phase-A escape hatch that skips the
  // whole handover chain (no signature, no checklist, no rating, no handover
  // row). It stays for admins to correct mistakes and is hidden from operators,
  // who use Finish & Transfer. Role keys mirror authStore.DEFAULT_ROLES.
  const isAdminUser = currentUser?.role === "super_admin" || currentUser?.role === "Admin";
  const canStorePartSerials = isStorePartSerialEditor(currentUser, canDo);   // 2027-01-01 (owner 13:04): the store (Piyush) edits PART serials from any department card and from the rack; main serial stays Admin
  // 2026-11-24 — Report Master (Settings → Report Master) decides who may open each report.
  const canOpenRep = (kind) => canOpenReport(resolveReportMaster(settings?.report || {}), kind, currentUser?.role);
  // Phase 1 — raise-issue modal: { machine } while open.
  const [raiseModal, setRaiseModal] = useState(null);
  // 2026-11-01 — machine whose full report is open (id), or null.
  const [reportMachineId, setReportMachineId] = useState(null);
  // Prints only the report: the body class hides the rest of the page.
  const printMachineReport = () => {
    const m = machineLog.find((x) => sameId(x.id, reportMachineId));
    printWithTitle(machineReportRef(m), { bodyClass: "print-machine-report" });
  };
  // 2026-11-03 — the four PDF reports. reportsMenu = the "Reports" chooser is
  // open; reportDoc = { kind: "customer"|"company"|"hold"|"pending", machineId }
  // is the report on screen (the Company report also opens via reportMachineId).
  const [reportsMenu, setReportsMenu] = useState(false);
  const [reportDoc, setReportDoc] = useState(null);
  const [readyCard, setReadyCard] = useState(null);   // 2026-12-16 (owner): { machineId, readyAt } after THIS user accepts into Ready
  const [reportPick, setReportPick] = useState("");
  const [holdPeriod, setHoldPeriod] = useState("this_month");
  const [pendIncludeDone, setPendIncludeDone] = useState(false);
  const [pendDept, setPendDept] = useState("");
  const openReport = (kind, machineId = null) => { setReportsMenu(false); setReportMachineId(null); setReportDoc({ kind, machineId }); };
  const closeReports = () => { setReportDoc(null); setReportMachineId(null); };
  const printReportDoc = () => {
    if (!reportDoc) return;
    const m = machineLog.find((x) => sameId(x.id, reportDoc.machineId));
    const day = localIsoDate();
    const title = reportDoc.kind === "customer" ? `CR-${m ? `${m.bomKey}-${m.serialNo || m.id}` : day}`
      : reportDoc.kind === "company" ? machineReportRef(m)
      : reportDoc.kind === "hold" ? `On-hold-report-${holdPeriod}-${day}` : `Pending-jobs-report-${day}`;
    printWithTitle(title, { bodyClass: "print-machine-report" });
  };
  // 2026-10-30 — pending jobs: part lookup + receive/complete actions.
  // Item Master by code — the rack crate face and the rack details panel both
  // ask it for stock when they run bomFillCheck. It used to live inside the
  // panel's own block, where the crate face could not see it (2026-11-01).
  const itemByCode = useMemo(() => {
    const by = {};
    Object.values(items || {}).forEach((l) => (Array.isArray(l) ? l : []).forEach((i) => { if (i && i.code) by[i.code] = i; }));
    return by;
  }, [items]);
  const inventoryFlat = useMemo(() => Object.entries(items || {}).flatMap(([cat, list]) => (list || []).map((i) => ({ code: i.code, name: i.name, unit: i.unit, category: cat }))), [items]);
  const [attachAsk, setAttachAsk] = useState(null); // { kind: "upload"|"delete", machine, file, a, busy }
  const [jobAction, setJobAction] = useState(null); // { item, action: "receive"|"complete", notes, busy, error }
  // 2026-10-31 — machine whose pending jobs are open in the card drawer.
  const [jobsDrawer, setJobsDrawer] = useState(null); // machine id
  const [jobsPick, setJobsPick] = useState({ mid: null, ids: [], open: [] }); // 2026-12-15 (owner item 5): ticked rows + opened details in the drawer
  const [jobsSheet, setJobsSheet] = useState(null);   // 2026-12-14 (owner) — machine id whose "Pending jobs" sheet is open
  const [jobsView,  setJobsView]  = useState("open"); // Pending Jobs tab: open | done | all
  const [pullBack,  setPullBack]  = useState(null);   // { handover, reason, busy, error } — admin pull back
  const [undoAsk,   setUndoAsk]   = useState(null);   // { handover, busy } — 2026-11-03 sender Undo (5 min)
  const [deleteModal, setDeleteModal] = useState(null); // { machine, reason, busy, error } — Super Admin machine deletion (2026-11-03)
  const [holdModal, setHoldModal]  = useState(null);   // { machine, release, reason, busy, error } — manual ON HOLD / release (2026-11-02)
  const [raiseText,  setRaiseText]  = useState("");
  const [raiseDept,  setRaiseDept]  = useState("");
  const [raiseErr,   setRaiseErr]   = useState("");
  const [raiseBusy,  setRaiseBusy]  = useState(false);
  const [raisePart,  setRaisePart]  = useState(emptyPendingJob()); // optional missing part on a reported issue
  // 2026-11-04 (owner) — the 🎤 inside a text box only writes TEXT into
  // that box (no audio saved), so it is offered wherever the box is shown.
  const canVoice = true;
  const voiceUserName = (id) => {
    if (!id) return "";
    const u = (allUsers || []).find((x) => x.id === id);
    if (u) return u.fullName || u.username || "";
    return currentUser && currentUser.id === id ? (currentUser.fullName || currentUser.username || "") : "";
  };

  const [toast,    setToast]    = useState(null);
  // Phase 1 motion (visual only): cards glide between sections, the route
  // pill slides, closing sheets animate out. See ./mtMotion.js.
  const mtRootRef = useRef(null);
  useMtMotion(mtRootRef); useMtListMotion(mtRootRef);   // 2026-12-15 motion pack item 5: list fade (display only)
  useMtTabOrder(mtRootRef);   // 2026-12-16 polish 2 (owner 2026-12-15 23:37): Tab on a card follows the visual order (keyboard only; no button moves)
  const [issuePopup, setIssuePopup] = useState(null); // pendingHandoverItem for the detail popup
  const [startProd, setStartProd] = useState(null); // rack object { key, label, ready, capacity }
  const [startSel,  setStartSel]  = useState(() => new Set()); // selected rack-machine ids
  const [startErr,  setStartErr]  = useState("");
  // 2026-06-02 — confirm-modal state for rack remove. Feature 3 (rack remove)
  // shipped without these declarations in MachinePage, so referencing them
  // inside the Start Production modal threw ReferenceError and blanked the
  // page on any rack-card click. This restores the state + the confirm modal
  // render so both Outward and Machine Tracker can remove rack machines.
  const [removeRackConfirm, setRemoveRackConfirm] = useState(null); // { machineId, serialNo, bomKey }


  // Phase A — department workflow state.
  const workflow = readDeptWorkflowSettings(settings);
  // Minute-tick to re-render HOLD badges + overrun chips without a cron. Zero
  // network traffic; just forces a React re-render every 60s. Clock drift is
  // minor over a 2h accept window.
  const [nowTick, setNowTick] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 60000);
    return () => clearInterval(id);
  }, []);
  const [finishModal, setFinishModal] = useState(null); // { machine, toDepartment, narration }
  // Migration 032 — Trial Certificate modal state.
  const [trialCertModal,     setTrialCertModal]     = useState(null); // { machine, editOnly? }
  const [trialCertViewModal, setTrialCertViewModal] = useState(null); // machine object
  // Migration 028 — During-Work checklist runtime modal.
  const [duringWorkModal, setDuringWorkModal] = useState(null); // { machine, template, answers, busy, error }
  // 2026-11-03 — Assembly "Before Starting Work" checklist, asked when a rack
  // machine's Assemble is pressed. { queue: [machine], idx, ids, template, answers, marks, busy, error, after }
  const [startChk, setStartChk] = useState(null);
  const [acceptModal, setAcceptModal] = useState(null); // { handover, password, sigSvg, busy, error }
  // 2026-11-03 — offline: Confirm Acceptance is disabled (popup keeps the
  // signature / team / ticks) and a tap pulses the "No internet" banner.
  const online = useOnline();
  // ── 2026-11-06 (worker-ease) — offline draft of the open Accept / Finish &
  // Transfer popup. Written ONLY while offline; removed when the popup closes
  // (successful save or explicit cancel). A reload / closed tab keeps it.
  const draftStorage = () => { try { return window.localStorage; } catch { return null; } };
  const draftFreshRef = useRef({ accept: null, finish: null });
  // Leaving the page is not a cancel: the unmount flag (cleaned up first,
  // as it is declared first) keeps the draft when the whole page goes away.
  const draftUnmountRef = useRef(false);
  useEffect(() => { draftUnmountRef.current = false; return () => { draftUnmountRef.current = true; }; }, []);
  const acceptDraftId = acceptModal ? acceptModal.handover?.machineId : null;
  const finishDraftId = finishModal ? finishModal.machine?.id : null;
  // 2026-12-06 (weak-wifi safety) — the draft is now kept while the popup is
  // open whether or not the device reports online (weak wifi still reads as
  // online), and cleared only after a fully successful save: a close after a
  // failed save keeps it (draftOutcomeRef).
  const draftOutcomeRef = useRef({ accept: { saved: false, failed: false }, finish: { saved: false, failed: false } });
  useEffect(() => {
    if (!acceptModal || !acceptModal.handover) return;
    const d = pickDraft("accept", acceptModal, acceptModal.handover.id, currentUser?.id);
    if (draftHasInput(d, draftFreshRef.current.accept)) writeDraft(draftStorage(), "accept", acceptModal.handover.machineId, d);
  }, [acceptModal]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!finishModal || !finishModal.machine) return;
    const m = finishModal.machine;
    const d = pickDraft("finish", finishModal, `${m.currentDepartment || m.stage}|${m.departmentEnteredAt || ""}`);
    if (draftHasInput(d, draftFreshRef.current.finish)) writeDraft(draftStorage(), "finish", m.id, d);
  }, [finishModal]); // eslint-disable-line react-hooks/exhaustive-deps
  // Popup closed in this session (saved or cancelled) → its draft goes.
  useEffect(() => { if (acceptDraftId == null) return undefined; const id = acceptDraftId; draftOutcomeRef.current.accept = { saved: false, failed: false }; return () => { if (!draftUnmountRef.current && shouldClearDraftOnClose(draftOutcomeRef.current.accept)) clearDraft(draftStorage(), "accept", id); }; }, [acceptDraftId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (finishDraftId == null) return undefined; const id = finishDraftId; draftOutcomeRef.current.finish = { saved: false, failed: false }; return () => { if (!draftUnmountRef.current && shouldClearDraftOnClose(draftOutcomeRef.current.finish)) clearDraft(draftStorage(), "finish", id); }; }, [finishDraftId]); // eslint-disable-line react-hooks/exhaustive-deps
  // "Sent, but 2 jobs not saved — tap to retry": the failed follow-up saves
  // (with their data) stay in the toast until retried successfully.
  // 2026-12-07 — ONE message (the failed items and the reason are in this
  // toast; no second red toast per item), one toast per hand-over (stable id),
  // and it goes away by itself when the hand-over is taken back (Undo /
  // pull-back); a Retry after that saves nothing (the handler re-reads it).
  const retryToastsRef = useRef({});
  const offerFollowUpRetry = (res, verb, handoverId) => {
    if (!res || !Array.isArray(res.failedSaves) || !res.failedSaves.length || typeof res.retryFailedSaves !== "function") return false;
    const toastId = `mt-retry-${handoverId ?? verb}`;
    if (handoverId != null) retryToastsRef.current[String(handoverId)] = toastId;
    sonnerToast.warning(partialSaveText(res.failedSaves, verb), {
      id: toastId,
      duration: Infinity,
      description: followUpRetryDescription(res.failedSaves),
      action: { label: "Retry", onClick: async () => {
        let again;
        try { again = await res.retryFailedSaves(); } catch (e) { again = { success: true, failedSaves: res.failedSaves, retryFailedSaves: res.retryFailedSaves }; }
        if (again && again.cancelled) {
          if (handoverId != null) delete retryToastsRef.current[String(handoverId)];
          sonnerToast.dismiss(toastId);
          showToast("Nothing saved", again.error || "The transfer was taken back.", "warning");
          return;
        }
        if (!offerFollowUpRetry(again, verb, handoverId)) {
          if (handoverId != null) delete retryToastsRef.current[String(handoverId)];
          sonnerToast.success("All saved");
        }
      } },
    });
    return true;
  };
  useEffect(() => {
    for (const id of retryToastsToClear(retryToastsRef.current, handovers)) {
      sonnerToast.dismiss(retryToastsRef.current[id]);
      delete retryToastsRef.current[id];
    }
  }, [handovers]);
  const [transferBusy, setTransferBusy] = useState(false);

  // Pending handovers filtered to those awaiting acceptance.
  const pendingHandovers = (handovers || []).filter((h) => h && h.status === "pending");
  // Migration 036 — sent, but parked on the rack until a production head
  // releases it to the receiving department. Pre-036 rows read as false.
  // 2026-10-31 — only a PENDING hand-over parks a machine on the rack. A
  // pulled-back (cancelled) or released one must not keep the rack showing
  // "Assembled · Ready" with an active Transfer button.
  const isAwaitingRelease = (h) => !!(h && h.status === "pending" && h.releaseRequired && !h.releasedAt);
  const { machineOfHandover, acceptLateNow, acceptHeldNow } = acceptClockFor(machineLog, nowTick);   // 2026-12-11 (owner, J3): the accept clock stops while the machine is ON HOLD
  const askableHandovers  = pendingHandovers.filter((h) => !isAwaitingRelease(h));
  const overdueHandovers = pendingHandovers.filter((h) => !isAwaitingRelease(h) && acceptLateNow(h));

  // ── WhatsApp trigger: deadline exceeded (once per handover) ──
  const waDeadlineAlertedRef = React.useRef(new Set());
  useEffect(() => {
    if (!settings.waNotifyDeadline || !settings.waApiKey || !overdueHandovers.length) return;
    const newOverdue = overdueHandovers.filter((h) => !waDeadlineAlertedRef.current.has(h.id));
    if (!newOverdue.length) return;
    (async () => {
      try {
        for (const h of newOverdue) {
          const machine = machineLog.find((m) => sameId(m.id, h.machineId));
          const waited = formatDuration(acceptTiming(h).minutes);   // 2026-12-07 (Rule 1) — working minutes, one formatter
          const msg = `🔴 Deadline Exceeded\nMachine: ${machine?.bomKey || "?"}${machine?.serialNo ? ` [${machine.serialNo}]` : ""}\n${h.fromDepartment} → ${h.toDepartment}\nWaiting: ${waited} (limit ${h.acceptTimeoutMinutes ? formatDuration(h.acceptTimeoutMinutes) : "?"})`;
          const params = [
            "Deadline Exceeded",
            `${machine?.bomKey || "?"}${machine?.serialNo ? ` (${machine.serialNo})` : ""}`,
            `${h.fromDepartment} to ${h.toDepartment}`,
            `Waiting ${waited}, limit ${h.acceptTimeoutMinutes ? formatDuration(h.acceptTimeoutMinutes) : "?"}`,
            waAlertTime(),
          ];
          const phones = [settings.waOwnerPhone, settings.waGroupNumbers].filter(Boolean).join(",");
          waDispatch(settings, phones, msg, params);
          waDeadlineAlertedRef.current.add(h.id);
        }
      } catch (e) { console.warn("[WhatsApp] deadline effect error", e); }
    })();
  }, [overdueHandovers, settings.waNotifyDeadline, settings.waApiKey, settings.waOwnerPhone, settings.waGroupNumbers, settings.waPhoneId, machineLog]);

  // Smart Notifications — priority: "urgent" 🔴 / "warning" 🟡 / "info" 🟢 (default)
  const showToast = (text, sub, priority) => {
    const p = priority || "info";
    const dur = p === "urgent" ? 6000 : p === "warning" ? 4500 : 3000;
    showOwnToast(setToast, { text, sub, priority: p }, dur);   // 2026-12-15: an older toast's timer never clears a newer one
  };
  // Big red message when any save did not reach the server.
  useEffect(() => {
    const onFail = () => showToast("❌ Not saved", "Check your internet, then press the button again.", "urgent");
    window.addEventListener("erp-save-failed", onFail);
    return () => window.removeEventListener("erp-save-failed", onFail);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Open the Finish & Transfer modal for a given machine.
  // Everyone who may be recorded as having worked in a department today:
  // ERP logins assigned to it, plus the factory workers from Settings →
  // Employees. Same two filters the Finish-modal picker renders from, pulled
  // out so the remembered-crew pre-selection is reconciled against exactly the
  // list the operator is about to see — never against a stale idea of it.
  const eligibleWorkerIds = (dept) => {
    if (!dept) return [];
    const logins = (allUsers || [])
      .filter((u) => u && u.status !== "disabled" && Array.isArray(u.departments) && u.departments.includes(dept))
      .map((u) => u.id);
    const workers = (settings?.employeeMembers || [])
      .filter((m) => m && m.active && Array.isArray(m.departments) && m.departments.includes(dept))
      .map((m) => `emp:${m.id}`);
    return [...logins, ...workers];
  };

  const openFinishModal = (machine) => {
    const toDepartment = nextDepartment(machine.currentDepartment || machine.stage);
    if (!toDepartment) {
      showToast("No further department", `${machine.bomKey} is at ${machine.stage} — no transfer possible.`);
      return;
    }
    const fromDepartment = machine.currentDepartment || machine.stage;
    // Migration 032 — Trial → Ready uses the full Trial Certificate form instead of the normal finish modal.
    if (fromDepartment === "Trial" && toDepartment === "Ready") {
      const openJobsMsg = trialToReadyBlock({ fromDepartment, toDepartment, pendingItems: pendingHandoverItems, machineId: machine.id }); if (openJobsMsg) { showToast("Cannot move to Ready", openJobsMsg, "urgent"); return; }   // 2026-12-09 12:14 (owner): say which jobs, before the certificate is filled
      if (!hasFreshGroup(machine)) { ensureGroupMembers(machine).then(() => openFinishModal(machine)); return; }   // read members RLS hides first (migration 115)
      const joinWait = joinedGroupWaitMessage(withGroupMembers(machineLog, machine), machine, bomDefs); if (joinWait) { showToast("Joined machines go to Ready together", joinWait, "urgent"); return; }   // 2026-12-21: wait for every joined machine
      setTrialCertModal({ machine });
      return;
    }
    // Migration 028 — BOM-scoped checklist lookup, with legacy dept-only
    // fallback for machines whose BOM hasn't configured its own before_dispatch
    // slot yet. See src/utils/checklistLogic.js:pickTemplate for the cascade.
    const template = pickTemplate(checklistTemplates, machine.bomKey, fromDepartment, "before_dispatch");
    const answers  = template ? startChecklistResponse(template) : [];
    // 2026-11-02 — Transfer does not ask for or log employee names. The
    // transfer is recorded under the logged-in user (sentBy) and their own
    // signature; the department that is handing over is the responsibility
    // record. (Accept keeps its employee logging exactly as before.)
    const freshFinish = { machine, toDepartment, narration: "", template, answers,
                     workedBy: [], mainEmployeeId: currentUser?.id || null,
                     // Phase 1 — jobs this department still owes after handing over.
                     owedItems: [] };
    // 2026-11-06 (worker-ease) — an entry kept while offline comes back
    // (display only; nothing is submitted until the worker presses the button).
    const finishDraft = readDraft(draftStorage(), "finish", machine.id, `${fromDepartment}|${machine.departmentEnteredAt || ""}`);
    const { state: finishState, restored: finishRestored } = applyDraft("finish", freshFinish, finishDraft);
    draftFreshRef.current.finish = freshFinish;
    setFinishModal({ ...finishState, draftRestored: finishRestored });
  };

  // Migration 028 — During-Work runtime. Opens the modal only when a template
  // exists for this machine's current department. Non-blocking: operator can
  // submit anytime between Accept and Finish & Transfer.
  const openDuringWorkModal = (machine) => {
    const dept = machine.currentDepartment || machine.stage;
    const template = pickTemplate(checklistTemplates, machine.bomKey, dept, "during_work");
    if (!template) return;
    setDuringWorkModal({ machine, template, answers: startChecklistResponse(template), busy: false, error: "" });
  };
  // 2026-12-07 (owner, restore 950a982) — During-Work Checks only SAVE the
  // checklist again: an unticked point (with its reason) stays with this
  // machine's checklist and no longer raises a pending job (or a WhatsApp
  // "Issue Raised"), so sending the checks again cannot repeat jobs either.
  // Problems that need a job go through "Report an issue".
  const submitDuringWork = async () => {
    if (!duringWorkModal || duringWorkModal.busy) return;
    const { machine, template, answers } = duringWorkModal;
    const chk = validateChecklistAnswers(answers);
    if (!chk.ok) {
      setDuringWorkModal((prev) => prev ? { ...prev, error: checklistProblemText(chk, { raisesJob: false }) } : prev);
      flagChecklist("[data-during-checklist]");
      return;
    }
    tapHaptic();   // worker-ease: Save tap registered
    setDuringWorkModal((prev) => prev ? { ...prev, busy: true, error: "" } : prev);
    // Review of #407: nothing below may leave the popup stuck on "busy". A
    // throw from the save is caught; busy is always cleared.
    try {
      let r;
      try { r = await onSubmitDuringWorkChecklist?.({ machine, template, answers }); }
      catch (e) { r = { success: false, error: (e && e.message) || "Save failed" }; }
      if (r && r.success === false) {
        setDuringWorkModal((prev) => prev ? { ...prev, error: r.error || "Save failed" } : prev);
        return;
      }
      setDuringWorkModal(null);
      showToast("During-Work checks saved", `${machine.bomKey}${machine.serialNo ? ` · S/N ${machine.serialNo}` : ""} · ${machine.currentDepartment || machine.stage}`);
    } finally {
      setDuringWorkModal((prev) => prev ? { ...prev, busy: false } : prev);
    }
  };

  // 2026-11-03 — Assemble on a rack machine first asks the Assembly
  // "Before Starting Work" checklist (template stage before_receive) for every
  // selected machine whose BOM has one; only then is onStartProduction called,
  // unchanged. No template → starts exactly as before.
  const startChkTemplate = (m) => pickTemplate(checklistTemplates, m.bomKey, "Assembly", "before_receive");
  // 2026-12-06 — a machine that already has this template's Before Starting
  // Work answer (saved before a cancel / failed retry) is not asked again, so
  // the answer is never saved twice and its pending jobs are never doubled.
  const startChkDone = (m) => { const t = startChkTemplate(m); return !!t && hasChecklistResponse(checklistResponses, m.id, t.id, "before_receive"); };
  const startWithChecklist = (ids, after) => {
    const queue = machineLog.filter((m) => ids.includes(m.id) && m.stage === "BOM Issued" && startChkTemplate(m) && !startChkDone(m));
    if (!queue.length || !onSubmitDuringWorkChecklist) { after(onStartProduction ? onStartProduction(ids) : { success: false }); return; }
    const t = startChkTemplate(queue[0]);
    setStartChk({ queue, idx: 0, ids, template: t, answers: startChecklistResponse(t), busy: false, error: "", after });
  };
  const submitStartChk = async () => {
    if (!startChk || startChk.busy) return;
    const { queue, idx, ids, template, answers, after } = startChk;
    const chk = validateChecklistAnswers(answers);
    if (!chk.ok) {
      setStartChk((prev) => prev ? { ...prev, error: checklistProblemText(chk) } : prev);
      flagChecklist("[data-start-checklist]");
      return;
    }
    tapHaptic();   // worker-ease: Save tap registered
    setStartChk((prev) => prev ? { ...prev, busy: true, error: "" } : prev);
    const machine = queue[idx];
    const already = hasChecklistResponse(checklistResponses, machine.id, template?.id, "before_receive");
    const r = already ? { success: true } : await onSubmitDuringWorkChecklist({ machine, template, answers, stage: "before_receive", department: "Assembly" });
    if (r && r.success === false) { setStartChk((prev) => prev ? { ...prev, busy: false, error: failText(r) === NO_NET_TEXT ? "Not saved. Check your internet and try again." : failText(r) } : prev); return; }
    if (idx + 1 < queue.length) {
      const t = startChkTemplate(queue[idx + 1]);
      setStartChk({ ...startChk, idx: idx + 1, template: t, answers: startChecklistResponse(t), busy: false, error: "" });
      return;
    }
    setStartChk(null);
    after(onStartProduction ? onStartProduction(ids) : { success: false });
  };

  // 2026-10-31 — complete / correct an already-saved certificate (no transfer).
  const saveTrialCertificate = async ({ cert }) => {
    if (!trialCertModal || transferBusy) return;
    const { machine } = trialCertModal;
    const tcHeld = holdBlockMsg((machineLog || []).find((x) => sameId(x.id, machine.id)) || machine);   // 2026-12-09 (owner)
    if (tcHeld) { showToast("Certificate not saved", tcHeld, "urgent"); return; }
    setTransferBusy(true);
    try {
      const res = onUpdateTrialCertificate ? await onUpdateTrialCertificate(machine.id, cert) : { success: false, error: "This action is not available. Tell your admin." };
      if (res && res.success === false) { showToast("Could not save", failText(res), "urgent"); return; }
      setTrialCertModal(null);
      showToast(`${machine.bomKey}${machine.serialNo ? ` · S/N ${machine.serialNo}` : ""}`, "Trial Certificate updated.");
    } finally {
      setTransferBusy(false);
    }
  };
  // Migration 032 — Trial Certificate submit handler. Called by TrialCertificateModal.
  const submitTrialCertificate = async ({ cert, narration, actualDurationMinutes, expectedDurationMinutes }) => {
    if (!trialCertModal || transferBusy) return;
    const { machine } = trialCertModal;
    setTransferBusy(true);
    try {
      const res = await finishTrialWithGroup(onFinishTransfer, machineLog, machine, {
        machineId: machine.id,
        fromDepartment: "Trial",
        toDepartment: "Ready",
        expectedDurationMinutes,
        actualDurationMinutes,
        overrunNarration: String(narration || "").trim() || null,
        checklistTemplate: null,
        checklistAnswers: [],
        workedBy: [],
        workedBySnapshot: null,
        mainEmployeeId: null,
        mainEmployeeSignatureSvg: null,
        trialCertificate: cert,
      }, (x) => trialToReadyBlock({ fromDepartment: "Trial", toDepartment: "Ready", pendingItems: pendingHandoverItems, machineId: x.id }),
      (x) => trialTimeOf(x, workflow, nowTick));   // 2026-12-16: each joined machine keeps its own Trial time
      if (res && res.success === false) {
        showToast("Transfer failed", failText(res), "urgent");
        return;
      }
      setTrialCertModal(null);
      afterPaint(() => {   // fast tap: seal + toast right after the sheet-close frame
        appreciate(res, { kind: "transfer", user: currentUser, toDepartment: "Ready", onTime: expectedDurationMinutes > 0 && actualDurationMinutes <= expectedDurationMinutes });   // appreciation moment: only after a successful save (visual only)
        sonnerToast.success(`${res && res.group > 1 ? `${machine.bomKey} + ${res.group - 1} joined machine${res.group > 2 ? "s" : ""}` : machine.bomKey} sent to Ready`, { description: `${machine.serialNo ? `S/N ${machine.serialNo} · ` : ""}Trial Certificate saved. Awaiting Ready acceptance.` });
      });
    } finally {
      setTransferBusy(false);
    }
  };

  const submitFinishTransfer = async () => {
    if (!finishModal || transferBusy) return;
    const painted = paintOnce(`finish:${finishModal.machine?.id}`); if (!painted) return;   // 2026-12-18 (MT phone speed): taps in the same task as this one are ignored (one send)
    const { machine, toDepartment, narration, template, answers,
            owedItems = [] } = finishModal;
    const fromDepartment = machine.currentDepartment || machine.stage;
    // Migration 027 — prefer the per-machine override captured at Outward.
    // Falls back to the live workflow setting for machines created before
    // the duration popup existed (deptDurations=null).
    const expectedCfg = (machine.deptDurations && machine.deptDurations[fromDepartment])
      || workflow.dept_durations[fromDepartment];
    const expectedDurationMinutes = (expectedCfg && expectedCfg.minutes) || 0;
    const { actualMinutes, overrunMinutes, isOverrun } = machineDeptTimer(
      machine, expectedDurationMinutes, nowTick
    );
    if (isOverrun && !narration.trim()) {
      flagField("[data-transfer-delay]");
      return;
    }
    // Phase B — enforce "every unchecked item has a remark" before submit.
    if (template && Array.isArray(answers) && answers.length) {
      const chk = validateChecklistAnswers(answers);
      if (!chk.ok) {
        flagChecklist("[data-transfer-checklist]");
        return;
      }
    }
    { const pp = pendingItemsProblem(owedItems); if (pp) { flagField("[data-transfer-pending]"); return; } }
    // 2026-11-02 — no signature and no worker / main-employee names are
    // collected at Transfer; the signed-in user is recorded as the transferer.
    if (!currentUser?.id) { showToast("Not signed in", "Sign in again to transfer.", "warning"); return; }
    const transferrerName = currentUser.fullName || currentUser.username || null;
    // 2026-12-06 (weak-wifi safety) — one key per send, kept on the open popup
    // and reused by every retry, so a retry never creates a second hand-over.
    const sendKey = finishModal.sendKey || newSendKey();
    if (!finishModal.sendKey) setFinishModal((prev) => prev ? { ...prev, sendKey } : prev);
    tapHaptic();           // worker-ease: very light tap on a registered confirm (phone only)
    releaseSheetFocus();   // fast tap (focus only): see releaseSheetFocus
    const fast = makeFastSheet({ key: `finish:${machine.id}`, label: `Sending ${machine.bomKey}…`, close: () => { draftOutcomeRef.current.finish.failed = true; setFinishModal(null); setTransferBusy(false); afterPaint(() => focusMachineCard(machine.id)); } });   // 2027-01-01 (owner 16:08): closes when the handler passed its checks (draft kept until it answers)
    setTransferBusy(true);
    try {
      await painted;   // 2026-12-18 (MT phone speed item 2): "Please wait…" on screen first; the same values (read above) are saved right after
      const res = await onFinishTransfer({
        machineId: machine.id,
        fromDepartment,
        toDepartment,
        expectedDurationMinutes,
        actualDurationMinutes: actualMinutes,
        overrunNarration: narration.trim() || null,
        checklistTemplate: template || null,
        checklistAnswers:  Array.isArray(answers) ? answers : [],
        workedBy:          [],             // Transfer logs no employee names
        workedBySnapshot:  null,
        // Phase 1 — jobs this department still owes on the machine it is
        // handing over. Recorded against fromDepartment, not the receiver.
        owedItems:         cleanPendingJobs(owedItems),
        // The signer is the logged-in user who is transferring (not a picked employee).
        mainEmployeeId: currentUser.id,
        mainEmployeeRef: currentUser.id,
        mainEmployeeName: transferrerName,
        mainEmployeeSignatureSvg: null,   // Transfer needs no signature (Accept still does)
        actingMainEmployeeId: null,
        sendKey, onStarted: fast.onStarted,
      });
      if (fast.closed) { fast.settle(); loadFast().then((m) => m.fastFinishAnswer(res, { machine, fromDepartment, toDepartment, sendKey, photo: finishModal.photo, expectedDurationMinutes, isOverrun, overrunMinutes }, { currentUser, clearDraft, failText, appreciate, showToast, onUpload: onUploadAttachment, savePhoto: saveFinishPhoto, offerRetry: offerFollowUpRetry, finishVerb, reopen: (m2, key) => { openFinishModal(m2); setFinishModal((prev) => (prev && prev.machine && sameId(prev.machine.id, m2.id) ? { ...prev, sendKey: key } : prev)); } })).catch(() => fastFallback(res)); return; }   // sheet already closed: answer by toast
      if (!res || res.success === false) {
        draftOutcomeRef.current.finish.failed = true;
        showToast("Transfer failed", failText(res), "urgent");
        return;
      }
      if (finishModal.photo) saveFinishPhoto({ onUpload: onUploadAttachment, file: finishModal.photo, machineId: machine.id, fromDepartment, toDepartment, handoverId: res.handover?.id }).then((r) => { if (r && r.success === false) showToast("Photo not saved", `${machine.bomKey} was sent. ${failText(r)}`, "warning"); });   // 2026-12-18 (owner item 4): optional photo, never blocks the transfer
      // 2026-12-06 (weak-wifi safety) — sent, but some owed jobs / the
      // checklist did not save: no plain success; offer a retry instead and
      // keep the draft (it is cleared only after a fully successful save).
      const partial = Array.isArray(res.failedSaves) && res.failedSaves.length > 0;
      if (partial) draftOutcomeRef.current.finish.failed = true;
      else { draftOutcomeRef.current.finish.saved = true; clearDraft(draftStorage(), "finish", machine.id); }
      setFinishModal(null);
      const backToRack = !!machine.rackSlot && fromDepartment === "Assembly" && isRackReleaseHop(fromDepartment, toDepartment);
      // 2026-12-07 — a rack machine goes back on its rack, not "sent to Mechanical".
      if (partial) { offerFollowUpRetry(res, finishVerb({ bomKey: machine.bomKey, toDepartment, backToRack, rackLabel: backToRack ? slotLabel(machine.rackSlot) : "" }), res.handover?.id); return; }
      afterPaint(() => {   // fast tap: seal + toast right after the sheet-close frame
        focusMachineCard(machine.id);   // a11y: keyboard focus returns to the machine card, not <body>
        appreciate(res, { kind: backToRack ? "rack" : "transfer", user: currentUser, toDepartment, onTime: expectedDurationMinutes > 0 && !isOverrun });   // appreciation moment: only after a successful save (visual only)
        sonnerToast.success(backToRack ? `${machine.bomKey}${machine.serialNo ? ` — ${machine.serialNo}` : ""} · Assembled · Ready` : `${machine.bomKey} sent to ${toDepartment}`,
          { description: backToRack ? `Back on ${slotLabel(machine.rackSlot)} — ${toDepartment} takes it from the rack`
            : `${machine.serialNo ? `S/N ${machine.serialNo} · ` : ""}${overrunMinutes > 0 ? `Awaiting accept · Overrun ${formatDuration(overrunMinutes)}` : "Awaiting accept"}` });
      });
    } catch (e) {
      draftOutcomeRef.current.finish.failed = true;
      showToast("Transfer failed", failText(e), "urgent");
    } finally {
      setTransferBusy(false); fast.settle();
    }
  };

  const openAcceptModal = async (handover) => {
    // Migration 028 — Before Receive checklist. Pick a template scoped to
    // this BOM + receiving department; if none, operator sees no checklist.
    const machine = (machineLog || []).find((m) => sameId(m.id, handover.machineId)) || null;
    const bomKey  = handover.bomKey || machine?.bomKey || null;
    const toDept  = handover.toDepartment;
    const checklistTemplate = pickTemplate(checklistTemplates, bomKey, toDept, "before_receive");
    const checklistAnswers  = checklistTemplate ? startChecklistResponse(checklistTemplate) : [];

    // Remembered crew for the receiving department. Accept records plain
    // names (not ids), so the memory is reconciled against the active
    // employee names for this department — anyone deactivated or moved is
    // dropped rather than silently re-ticked.
    const recalled = readTeamMemory("accept", toDept);
    const acceptTeamMembers = reconcileTeam(
      recalled.members,
      (settings?.employeeMembers || [])
        .filter((m) => m && m.active && Array.isArray(m.departments) && m.departments.includes(toDept))
        .map((m) => m.name),
    );
    // 2026-11-02 — the signature pad is ALWAYS shown: every acceptance carries
    // its own drawn signature (data-accept-signature), never a stored one.
    const acceptMe = currentUser?.fullName || currentUser?.username || "";
    const hasDeptEmps = (settings?.employeeMembers || []).some((m) => m && m.active && Array.isArray(m.departments) && m.departments.includes(toDept));
    const acceptMain = hasDeptEmps ? acceptMe : "";
    const acceptTeamFinal = hasDeptEmps && acceptMe ? [acceptMe, ...acceptTeamMembers.filter((n) => n !== acceptMe)] : acceptTeamMembers;
    const freshAccept = { handover, password: "", sigSvg: null, busy: false, error: "", acceptMain,
                     pendingItemsToRaise: [], newPendingText: "", holdReason: "",
                     checklistTemplate, checklistAnswers, acceptTeamMembers: acceptTeamFinal };
    // 2026-11-06 (worker-ease) — restore an entry kept while offline.
    const acceptDraft = readDraft(draftStorage(), "accept", handover.machineId, handover.id);
    // 2026-12-07 — a signature in the draft is restored only for the same signed-in user.
    const { state: acceptState, restored: acceptRestored } = applyDraft("accept", freshAccept, acceptDraft, currentUser?.id);
    draftFreshRef.current.accept = freshAccept;
    setAcceptModal({ ...acceptState, draftRestored: acceptRestored });
  };

  const fastFallback = (res) => (res && res.success !== false ? showToast("Saved", "", "info") : showToast("Not saved", failText(res), "urgent"));   // 2027-01-01: the answer chunk could not load
  const fastAcceptSheet = (handover) => (handover.toDepartment !== "Ready" ? makeFastSheet({ key: `accept:${handover.id}`, label: `Saving ${handover.bomKey}…`, close: () => { draftOutcomeRef.current.accept.failed = true; setAcceptModal(null); afterPaint(() => focusMachineCard(handover.machineId)); } }) : null);   // 2027-01-01 (owner 16:08): not Ready — the Accept sheet closes at the handler's first write (draft kept until it answers)
  const submitAcceptHandover = async () => {
    if (!acceptModal || (acceptModal.busy && !deptTake.resuming())) return;   // 2027-01-01 (owner 09:51): only the Take from rack re-run passes a busy sheet
    const painted = paintOnce(`accept:${acceptModal.handover?.id}`); if (!painted) return;   // 2026-12-18 (MT phone speed): taps in the same task as this one are ignored (one accept)
    // A hand-over accepted meanwhile (other device, double click) is refused
    // before any write.
    const live = (handovers || []).find((x) => sameId(x.id, acceptModal.handover.id));
    // 2026-12-06 — except a half-saved accept by this user (accepted, machine
    // not moved yet): pressing Accept again finishes it.
    const liveMachine = live ? (machineLog || []).find((m) => sameId(m.id, live.machineId)) : null;
    if (!live || (live.status !== "pending" && !canResumeAccept(live, liveMachine, currentUser, canDo))) { setAcceptModal(null); showToast("Already accepted", "This machine was accepted already — the list has been refreshed.", "warning"); return; }
    const { handover, password, sigSvg, checklistTemplate, checklistAnswers,
            acceptTeamMembers = [], holdReason = "" } = acceptModal;
    // 2026-10-30 — a machine accepted after its acceptance window (ON HOLD)
    // needs the reason for the late acceptance; it goes into the machine's
    // permanent history and the audit trail.
    const acceptingLate = acceptLateNow(handover);
    if (acceptingLate && !holdReason.trim()) {
      setAcceptModal((prev) => prev ? { ...prev, error: "This machine is ON HOLD — write why it is being accepted late.", errorField: "This machine is ON HOLD — write why it is being accepted late." } : prev); flagField("[data-late-reasons]");
      return;
    }
    // 2026-10-30 — the receiving employees must be named when the department
    // has employees configured. Acceptance is a record of who took the machine.
    const deptHasEmps = (settings?.employeeMembers || []).some((m) => m && m.active && Array.isArray(m.departments) && m.departments.includes(handover.toDepartment));
    if (deptHasEmps && acceptTeamMembers.filter(Boolean).length === 0) {
      setAcceptModal((prev) => prev ? { ...prev, error: "Select the employees receiving this machine.", errorField: "Select the employees receiving this machine." } : prev); flagField("[data-accept-people]");
      return;
    }
    // 2026-11-02 — the digital signature is mandatory on every acceptance.
    if (!sigSvg) {
      setAcceptModal((prev) => prev ? { ...prev, error: "Draw your signature and press Save Signature before confirming.", errorField: "Draw your signature and press Save Signature before confirming." } : prev); flagField("[data-accept-signature]");
      return;
    }
    // Password is only required when the admin has opted into
    // require_password_at_accept. Default: single-click acceptance.
    if (workflow.require_password_at_accept && !password) {
      setAcceptModal((prev) => prev ? { ...prev, error: "Please enter your password." } : prev);
      return;
    }
    // Migration 028 — Before-Receive checklist gate. Same validation shape
    // as Finish & Transfer: every unchecked item must carry a non-empty
    // remark. Required items that are unchecked without remark block Accept.
    if (checklistTemplate && Array.isArray(checklistAnswers) && checklistAnswers.length) {
      const chk = validateChecklistAnswers(checklistAnswers);
      if (!chk.ok) {
        { const m = `Checklist incomplete — ${checklistProblemText(chk)}`; setAcceptModal((prev) => prev ? { ...prev, error: m, errorField: m } : prev); flagChecklist("[data-accept-checklist]"); }
        return;
      }
    }
    { const pp = acceptMayRaisePending(acceptModal.handover.toDepartment) && pendingItemsProblem(acceptModal.pendingItemsToRaise); if (pp) { setAcceptModal((prev) => prev ? { ...prev, error: pp, errorField: pp } : prev); flagField("[data-accept-pending]"); return; } }
    tapHaptic();           // worker-ease: very light tap on a registered confirm (phone only)
    releaseSheetFocus();   // fast tap (focus only): see releaseSheetFocus
    if (handover.takeFromRack && deptTake.parked(handover)) return deptTake.releaseThenAccept(handover, setAcceptModal);   // owner 09:51: release on confirm
    setAcceptModal((prev) => prev ? { ...prev, busy: true, error: "" } : prev);
    await painted;   // 2026-12-18 (MT phone speed item 2): "Please wait…" on screen first; the same values (read above) are saved right after
    const pendingItemsToRaise = acceptMayRaisePending(handover.toDepartment) ? cleanPendingJobs(acceptModal.pendingItemsToRaise) : [];   // 2026-12-09 14:08 (owner): none at Accept into Ready
    // 2026-12-06 (weak-wifi safety) — busy always resets, even if the call throws.
    if (handover.toDepartment === "Ready") claimReadyCard(handover.machineId);   // the app-shell "🎉 Machine Ready" toast skips this machine; the card shows instead
    let res;
    const fast = fastAcceptSheet(handover);   // 2027-01-01 (owner 16:08): fast Accept (not Ready)
    try {
    res = await onAcceptHandover({ handoverId: handover.id, password, pendingItemsToRaise, holdReason: holdReason.trim(),
                                         // Pass through so the handler can snapshot the Before-Receive response.
                                         checklistTemplate, checklistAnswers,
                                         stage: "before_receive", department: handover.toDepartment,
                                         // Feature 5 — accept-side team snapshot.
                                         acceptTeamMembers: acceptTeamMembers.filter(Boolean),
                                         // This acceptance's own signature (snapshotted on the hand-over row).
                                         signatureSvg: sigSvg, onStarted: fast ? fast.onStarted : null });
    } catch (e) {
      res = { success: false, error: (e && e.message) || "Accept failed." };
    } finally {
      if ((!res || res.success === false) && !isBusyResult(res) && !(fast && fast.closed)) draftOutcomeRef.current.accept.failed = true;
    }
    if (fast && fast.closed) { fast.settle(); loadFast().then((m) => m.fastAcceptAnswer(res, { handover, pendingItemsToRaise, acceptTeamMembers, acceptingLate }, { currentUser, clearDraft, writeTeamMemory, appreciate, reopen: openAcceptModal })).catch(() => fastFallback(res)); return; }   // sheet already closed: answer by toast
    // 2026-12-15 — a second tap while the first Accept is still saving.
    // 2026-12-21 (owner 17:53, sweep fix 2): the running save may belong to a sheet that is gone (page left and
    // opened again), so its answer never reaches this one — busy goes off with "Already saving — please wait a moment."
    if (isBusyResult(res)) { setAcceptModal((prev) => acceptBusyAnswer(prev, res)); return; }
    if ((!res || res.success === false) && handover.toDepartment === "Ready") releaseReadyCard(handover.machineId);   // failed accept: the shell Ready toast works again for this machine
    // Remember the receiving crew for the next machine into this department.
    // Only on a confirmed accept.
    if (res && res.success !== false) {
      writeTeamMemory("accept", handover.toDepartment, acceptTeamMembers.filter(Boolean));
    }
    if (!res || res.success === false) {
      // A half-saved accept keeps the sheet open on the accepted hand-over
      // (the live-update sync would otherwise close it as "changed").
      setAcceptModal((prev) => prev ? { ...prev, busy: false, error: res?.error || "Accept failed.",
        ...(res && res.halfAccepted && res.handover ? { handover: res.handover } : {}) } : prev);
      return;
    }
    draftOutcomeRef.current.accept.saved = true;
    clearDraft(draftStorage(), "accept", handover.machineId);
    setAcceptModal(null);
    // 2026-12-06 (review #5) — the count of pending items actually saved.
    const raisedCount = Number.isFinite(res.raisedJobs) ? res.raisedJobs : pendingItemsToRaise.length;
    afterPaint(() => {   // fast tap: seal + toast right after the sheet-close frame
      focusMachineCard(handover.machineId);   // a11y: keyboard focus returns to the machine card, not <body>
      appreciate(res, { kind: handover.toDepartment === "Ready" ? "ready" : "accept", user: currentUser, toDepartment: handover.toDepartment, onTime: !acceptingLate });   // appreciation moment: only after a successful save (visual only)
      if (handover.toDepartment === "Ready") { const readyAt = Date.now(); whenAppreciationGone(document, () => setReadyCard({ machineId: handover.machineId, readyAt })); return; }   // 2026-12-16 (owner): final stage only — one Ready card, no toast
      sonnerToast.success(`${handover.bomKey} accepted`,
        { description: `Accepted into ${handover.toDepartment}${handover.serialNo ? ` · S/N ${handover.serialNo}` : ""}${raisedCount ? ` · ${raisedCount} pending item${raisedCount === 1 ? "" : "s"} raised` : ""}` });
    });
  };

  // ── Phase 1 — My Work ──────────────────────────────────────────────────
  // A worker in Mechanical does not need 37 machines; they need the handful
  // that is theirs. users.departments (migration 029) already records who
  // belongs where, it just was not being used to scope this page.
  // myDepartments is empty for admins and for anyone not assigned to a
  // department, and those users see everything exactly as before.
  const assignedDepartments = Array.isArray(currentUser?.departments) ? currentUser.departments.filter(Boolean) : [];
  // 2026-11-06 (MT UX pack) — department heads: picked in Settings →
  // Department heads, or a head role with departments. An ADMIN picked as a
  // head (no department assignment of his own) gets that department as "my
  // work" so his default view is his department; the All departments toggle
  // brings back the full tracker. Never widens anyone: non-admins keep their
  // assignment only (the database scopes them anyway).
  const headDepartments = headDepartmentsFor(currentUser, readDepartmentHeads(settings), assignedDepartments);
  const isDeptHead = headDepartments.length > 0;
  const myDepartments = assignedDepartments.length ? assignedDepartments
    : (isAdminUser && isDeptHead ? headDepartments : []);
  const hasDepartments = myDepartments.length > 0;
  // 2026-11-02 — who may press "Part received" on a job. Mirrors
  // receive_pending_part() (migration 055): Admin — any job; others need
  // Finish & Transfer AND the job assigned to one of their departments (or on
  // a machine now in one; a user with no department assignment is unscoped, as
  // everywhere else here); a Stores job also goes to the inward permission.
  // 2026-12-06 — only the department the job is ASSIGNED to (or an admin)
  // sees Part received / Work completed / Close job; the machine's current
  // department alone no longer qualifies (it let one department close work
  // another department owed).
  const jobMachineOf = (p) => (machineLog || []).find((x) => sameId(x.id, p?.machineId)) || null;
  // 2026-12-07 — restored: the department holding the machine may act too;
  // with the database a non-admin without departments sees no "Part received".
  const canReceiveJob = (p) => canActOnPendingJob({ job: p, machine: jobMachineOf(p), isAdmin: isAdminUser, myDepartments: hasDepartments ? myDepartments : [], canFinish: canFinishTransfer(canDo), canInward: !!canDo("inward", "submit"), unscoped: dbUnscopedBy(canDo), action: "receive", dbScoped: isSupabaseEnabled() });
  // 2026-12-07 — Work completed / Close job hidden where the database refuses it (no departments, not unscoped).
  const canCompleteJob = (p) => canActOnPendingJob({ job: p, machine: jobMachineOf(p), isAdmin: isAdminUser, myDepartments: hasDepartments ? myDepartments : [], canFinish: canFinishTransfer(canDo), action: "complete", dbScoped: isSupabaseEnabled(), unscoped: dbUnscopedBy(canDo) });
  // A floor login is one that works machines through the handover chain and is
  // not an admin. It is LOCKED to its own departments: no "All machines"
  // switch, and no machines at all when no department has been assigned.
  // Failing open here was a real bug — a Production login created without a
  // department saw the whole factory, which is the opposite of the intent and
  // is easy to cause by forgetting one click.
  const isFloorLogin = !isAdminUser
    && (canDo("machines", "accept") || canDo("machines", "finishTransfer"));
  // 2026-11-01 — department-wise staff experience. Anyone who is not an admin
  // gets the compact department dashboard below (staffMode) instead of the
  // full tracker: their own departments, the machines waiting on them, their
  // pending jobs, and only the actions their role allows. Machine history,
  // ratings and the full machine report are admin-only. The Production Head
  // has no department: they get the rack view plus the machines awaiting
  // release, nothing else. Every button in that layout opens the SAME modal
  // and calls the SAME handler as the admin tracker — nothing is duplicated.
  const staffMode  = !isAdminUser;
  const isProdHead = staffMode && (currentUser?.role === "Production Head" || (canDo("machines", "release") && !isFloorLogin));
  // 2026-11-04 (owner) — the Assembly head presses "Assemble" himself, so an
  // Assembly floor login also gets the Production Rack View (Fill / Send /
  // Remove stay behind their own permissions there).
  const canStartAsm = canStartAssembly(canDo, myDepartments);
  const isAssemblyFloor = staffMode && !isProdHead && canStartAsm;
  // 2026-12-31 (owner 10:16 + 10:25, rule 44 reworded): a store login (may issue a BOM, no department, no
  // accept / finish = not a floor login) gets the view-only store desk (StoreDeskView: To give + machines by
  // department) instead of "No department assigned", and the Production Rack View with Fill Rack / Direct
  // Production (Send / Remove stay behind their own permissions; machines.release is not needed).
  const isStoreDesk = staffMode && !isProdHead && !isFloorLogin && !hasDepartments && canDo("outward", "bom");
  // 2027-01-01 (owner 11:35 / 12:13): the department that takes machines off the rack (Mechanical) sees the SAME Production Rack View (phone: from its Rack tile) and takes its assembled machine from the crate.
  const rackOnlyView = staffMode && !isProdHead && !isAssemblyFloor && !isStoreDesk && myDepartments.some((d) => isRackReleaseHop("Assembly", d));
  // 2026-11-03 — staff "My Dashboard" panel (read-only; see StaffMyDashboard).
  const [myDashOpen, setMyDashOpen] = useState(false);
  const canReleaseFromRack = canDo("machines", "release") || isAdminUser;
  const [rackTakeBusy, setRackTakeBusy] = useState(null);
  const deptTake = useDeptTake({ onTakeFromRack, onAcceptHandover, canDo, canAcceptHandover, myDepartments, isAdminUser, handovers, showToast, acceptModal, submit: submitAcceptHandover });   // 2027-01-01 (owner 09:43 / 09:51)
  useEffect(() => (rackOnlyView || isAdminUser ? prefetchOnIdle(() => import("./takeFromRack.js")) : undefined), [rackOnlyView, isAdminUser]); useEffect(() => prefetchOnIdle(loadFast), []);   // 2027-01-01 (owner 16:08): the Take from rack code is loaded before the first tap
  // 2026-12-21 (owner 18:21, sweep item 6): phone only — each Active Build card is compact (identity, status,
  // hold / late, remarks and EVERY button stay); the stepper's circles / labels open with the
  // card's own "Details" toggle. Laptop cards are unchanged (toggle not rendered, CSS ≤ 767 px).
  const phoneWidth = usePhoneWidth();
  const [cardDetails, setCardDetails] = useState(() => new Set());
  const toggleCardDetails = (id) => setCardDetails((prev) => { const n = new Set(prev); const k = String(id); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  // 2026-11-03 — ARRIVAL ALERT (client-side only, nothing stored but the
  // on/off choice). When a NEW hand-over for one of my departments appears
  // (To accept, or On the rack for you) the phone vibrates, plays a short
  // two-tone chime, speaks the message, and a big banner shows. Fed by the
  // same `handovers` state the realtime / refresh path already updates.
  const [arrivalOn, setArrivalOn] = useState(() => { try { return localStorage.getItem("erp_arrival_alert") !== "0"; } catch { return true; } });
  const toggleArrival = () => setArrivalOn((v) => { try { localStorage.setItem("erp_arrival_alert", v ? "0" : "1"); } catch {} return !v; });
  // 2026-12-24 (owner 15:40, MT bugs B fix 5): banners wait their turn (bannerQueue.js) — a second arrival or a
  // deadline alert no longer overwrites the banner on screen. setArrival(b) queues b; setArrival(null) shows the next.
  const [bannerQ, setBannerQ] = useState([]);
  const arrival = bannerQ[0] || null; // { id, rack, text } | { machineId, deadline, text }
  const setArrival = (b) => setBannerQ((q) => (b ? pushBanner(q, b) : shiftBanner(q)));
  const arrivalSeenRef = useRef(null);
  const arrivalMountRef = useRef(Date.now());
  const arrivalWatch = (staffMode && !isProdHead && hasDepartments)
    ? (handovers || []).filter((h) => h && h.status === "pending" && myDepartments.includes(h.toDepartment))
    : [];
  const arrivalKey = arrivalWatch.map((h) => String(h.id)).sort().join("|");
  const handoversLoaded = (handovers || []).length > 0 || (Date.now() - arrivalMountRef.current) > 8000;
  // Vibrate + two-tone chime + spoken message (Hindi voice if the phone has
  // one, else Indian English). Used by the arrival and near-deadline alerts.
  const ringAlert = (hiText, enText, noVibrate) => {
    if (!noVibrate) { try { if (navigator.vibrate) navigator.vibrate([200, 100, 200]); } catch { /* not supported */ } }
    // Browsers allow sound only after the user has touched the page once:
    // until then, keep the sound for the first touch.
    let activated = false;
    try { activated = navigator.userActivation ? !!navigator.userActivation.hasBeenActive : true; } catch { activated = false; }
    if (!activated) {
      const once = () => {
        window.removeEventListener("pointerdown", once, true); window.removeEventListener("keydown", once, true);
        ringAlert(hiText, enText, true);
      };
      try { window.addEventListener("pointerdown", once, true); window.addEventListener("keydown", once, true); } catch { /* ignore */ }
      return;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) {
        const ctx = new AC();
        if (ctx.state === "suspended" && ctx.resume) ctx.resume().catch(() => {});
        [[659.25, 0], [880, 0.18]].forEach(([f, at]) => {
          const o = ctx.createOscillator(); const g = ctx.createGain();
          o.type = "sine"; o.frequency.value = f;
          const t0 = ctx.currentTime + at;
          g.gain.setValueAtTime(0.0001, t0);
          g.gain.exponentialRampToValueAtTime(0.25, t0 + 0.02);
          g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.32);
          o.connect(g); g.connect(ctx.destination); o.start(t0); o.stop(t0 + 0.34);
        });
        setTimeout(() => { try { ctx.close && ctx.close(); } catch {} }, 900);
      }
    } catch { /* no audio */ }
    setTimeout(() => {
      try {
        const ss = window.speechSynthesis;
        if (!ss || typeof window.SpeechSynthesisUtterance !== "function") return;
        const voices = (ss.getVoices && ss.getVoices()) || [];
        const hi = voices.find((v) => /^hi[-_]IN/i.test(v.lang || "")) || voices.find((v) => /^hi\b/i.test(v.lang || ""));
        const en = voices.find((v) => /^en[-_]IN/i.test(v.lang || ""));
        const u = new window.SpeechSynthesisUtterance(hi ? hiText : enText);
        u.lang = hi ? "hi-IN" : "en-IN";
        if (hi) u.voice = hi; else if (en) u.voice = en;
        ss.speak(u);
      } catch { /* no speech */ }
    }, 650);
  };
  useEffect(() => {
    const ids = arrivalKey ? arrivalKey.split("|") : [];
    const prev = arrivalSeenRef.current;
    if (prev === null) {
      // The very first load (or a Supabase hydration still on its way) is
      // the baseline — nothing "arrived".
      if (handoversLoaded) arrivalSeenRef.current = new Set(ids);
      return;
    }
    arrivalSeenRef.current = new Set(ids);
    const fresh = ids.filter((id) => !prev.has(id));
    if (!fresh.length) return;
    // MT bugs B fix 5: every machine that arrived in this update gets its own banner (queued, one at a time);
    // the voice speaks once per update — the machine's name for one, a count for several (no sound spam).
    const came = fresh.map((fid) => arrivalWatch.find((x) => String(x.id) === fid)).filter(Boolean);
    if (!came.length) return;
    let name = "Machine", serial = "";
    for (const h of came) {
      const m = (machineLog || []).find((x) => sameId(x.id, h.machineId)) || null;
      name = (m && m.bomKey) || h.bomKey || "Machine";
      serial = (m && m.serialNo) || h.serialNo || "";
      const rack = isAwaitingRelease(h);
      setArrival({ id: h.id, rack, text: `📥 ${name}${serial ? ` · ${serial}` : ""} has come to ${h.toDepartment} — ${rack ? "Take from Rack" : "Accept"}` });
    }
    if (!arrivalOn) return;
    if (came.length > 1) { ringAlert(`${came.length} मशीनें आ गई हैं`, `${came.length} machines have arrived`); return; }
    ringAlert(`आपकी मशीन आ गई है — ${name}${serial ? `, सीरियल ${serial}` : ""}`,
              `Your machine has arrived — ${name}${serial ? `, serial ${serial}` : ""}`);
  }, [arrivalKey, handoversLoaded]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!arrival) return;
    const t = setTimeout(() => setArrival(null), 15000);
    return () => clearTimeout(t);
  }, [arrival]);
  const openArrival = () => {
    const a = arrival; setArrival(null);
    if (!a) return;
    try {
      const el = (a.machineId != null && document.querySelector(`[data-staff-timer="${a.machineId}"]`))
        || document.querySelector(`[data-staff-accept="${a.id}"]`) || document.querySelector(`[data-staff-take="${a.id}"]`)
        || document.querySelector(a.rack ? "[data-staff-section='On the rack for you']" : "[data-staff-section='To accept']");
      if (!el) return;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      const card = el.closest(".mt-card") || el;
      card.classList.add("arrival-flash");
      setTimeout(() => card.classList.remove("arrival-flash"), 2400);
      if (el.tagName === "BUTTON") el.focus({ preventScroll: true });
    } catch { /* ignore */ }
  };
  // The first department that actually does work — machines are started onto
  // it from the rack. Derived, so adding a stage ahead of Assembly keeps this
  // correct.
  const FIRST_WORK_DEPARTMENT = DEPARTMENT_SEQUENCE.find((d) => d !== "BOM Issued");
  const [scope, setScope] = useState(() => mtView0.scope || (((!isAdminUser && hasDepartments) || isDeptHead) ? "mine" : "all"));   // 2026-12-26: a scope picked earlier in this tab is kept (mtViewMemory.js)
  // Settings (department heads) can arrive after the first render: a head's
  // default becomes his department once, unless he already picked a scope.
  const scopeTouchedRef = useRef(!!mtView0.scope);
  const pickScope = (v) => { scopeTouchedRef.current = true; setScope(v); };
  useEffect(() => { saveMtView(currentUser?.username || currentUser?.id, { mtTab, filter, deptPick, searchQ, scope: scopeTouchedRef.current ? scope : "" }); }, [mtTab, filter, deptPick, searchQ, scope, currentUser?.username, currentUser?.id]);   // 2026-12-26 view memory (session only, display / navigation)
  useEffect(() => { if (isDeptHead && hasDepartments && !scopeTouchedRef.current) setScope("mine"); }, [isDeptHead, hasDepartments]);
  const scopeMine = isFloorLogin || (scope === "mine" && hasDepartments);
  // Only office and admin logins get to switch; a floor login has nothing to
  // switch to.
  const showScopeSwitch = !isFloorLogin && hasDepartments;
  const inMyDept = (m) => myDepartments.includes(m.currentDepartment || m.stage);

  // Machine Tracker shows ONLY machines that have STARTED production (left the rack).
  // Rack machines sit at stage "BOM Issued" and appear solely in the Production Rack View.
  const startedAll = machineLog.filter((m) => m.stage !== "BOM Issued" && !isDispatched(m));   // 2026-12-18 (owner 11:18): a dispatched machine leaves the Active / Ready lists (DispatchPanel lists it)
  // What "mine" means, bucket by bucket:
  //   take in  — a handover addressed to one of my departments
  //   working  — the machine is sitting in one of my departments
  //   go fix   — an open fault called to one of my departments, wherever the
  //              machine happens to be
  //   owed     — a job my department still owes, wherever the machine is
  const handoverToMine = (m) => {
    const h = (handovers || []).find((x) => sameId(x.id, m.pendingHandoverId) && x.status === "pending");
    return !!(h && myDepartments.includes(h.toDepartment));
  };
  const openItemsFor = (m, kind) => (pendingHandoverItems || []).filter((p) =>
    sameId(p.machineId, m.id) && pendingItemIsOpen(p)
    && (kind === "owed" ? p.kind === "owed" : p.kind !== "owed")
    && myDepartments.includes(p.assignedDepartment));
  // "Take in" means the machine is actually waiting on this department. One
  // parked on the rack has not been released yet, so it is not theirs to pick
  // up and it stays out of this list until the production head says so.
  const myTakeIn  = startedAll.filter((m) => {
    if (m.status === "completed" || !handoverToMine(m)) return false;
    const h = (handovers || []).find((x) => sameId(x.id, m.pendingHandoverId) && x.status === "pending");
    return !isAwaitingRelease(h);
  });
  const myWorking = startedAll.filter((m) => m.status !== "completed" && !m.pendingHandoverId && inMyDept(m)
    && !isSentAhead(pendingHandoverOf(m, handovers), isAwaitingRelease));   // 2026-12-31 (rule 53): a machine sent ahead (also a legacy row with no pending_handover_id) is no longer the sender's work; rack-parked unchanged
  const myToFix   = startedAll.filter((m) => m.status !== "completed" && openItemsFor(m, "fault").length > 0);
  const myOwed    = startedAll.filter((m) => m.status !== "completed" && openItemsFor(m, "owed").length > 0);
  const myMachineIds = new Set([...myTakeIn, ...myWorking, ...myToFix, ...myOwed].map((m) => m.id));
  const started   = scopeMine ? startedAll.filter((m) => myMachineIds.has(m.id)) : startedAll;
  const active    = started.filter((m) => m.status !== "completed");
  // 2026-12-23 (owner 18:22, MT audit fixes 6 + 8): Ready = utils/readyRule.js isReadyNow (finished, not dispatched),
  // the same rule as the Dashboard, the bell and Reports. Ready is never "in a department", so an admin who is also a
  // department head (scope "mine") still sees the whole factory's Ready list; a floor login keeps its own scope.
  const completed = ((scopeMine && !isAdminUser) ? started : startedAll).filter((m) => m.status === "completed" && isReadyNow(m));
  // Phase A/B status filters. Distinct categories per the 2026-10-19 UX pass:
  //   Pending Acceptance = pending AND still within accept deadline
  //   Overdue            = pending AND past accept deadline (deadline
  //                        exceeded, no explicit hold placed)
  //   On HOLD            = explicit workflow HOLD state (reserved for a
  //                        future handover.status='held' value — not
  //                        silently derived from Overdue)
  // All computed from live state; recompute on every minute tick (nowTick).
  // 2026-10-31 — match by machine id too: machine_log.pending_handover_id can
  // be null while a pending hand-over for the machine exists (legacy rows,
  // a pull-back followed by a resend), which made the On Hold card count a
  // machine the On Hold filter then did not list.
  const machineHandover = (m) => (handovers || []).find((h) => h.status === "pending" && (sameId(h.id, m.pendingHandoverId) || sameId(h.machineId, m.id)));
  // Migration 036 — a handover waiting on the rack has been sent but not yet
  // released by a production head. Nobody has been asked to accept it, so its
  // acceptance clock must not run: for Shantaz a machine can sit on the rack
  // for days and that is normal, not late.
  const pendingAccept   = started.filter((m) => {
    const h = machineHandover(m);
    return !m.holdActive && h && !isAwaitingRelease(h) && !acceptLateNow(h);
  });
  // ON HOLD = a hand-over nobody accepted in time (automatic) OR a machine
  // somebody put on hold by hand from its card (2026-11-02, migration 055).
  // 2026-12-31 (owner 10:13, rule 53): the owner department — a machine sent and waiting to be accepted belongs to the
  // RECEIVING department (utils/ownerDept.js), for the department buttons, headings, Factory line and Needs action.
  const ownerOf = (m) => ownerDeptOf(m, machineHandover(m), isAwaitingRelease);
  // A department login's list may still hold a machine its department SENT (e.g. a job it owes on it): that machine's
  // hold is the receiver's hold, never counted in the sender's On HOLD.
  const sentAwayFromMe = (m) => scopeMine && !isAdminUser && sentAwayFrom(m, machineHandover(m), myDepartments, isAwaitingRelease);
  const onHold          = started.filter((m) => {
    if (m.status === "completed") return false;
    if (sentAwayFromMe(m)) return false;
    if (m.holdActive) return true;
    const h = machineHandover(m);
    return h && !isAwaitingRelease(h) && acceptLateNow(h);
  });
  const onRackMachines  = started.filter((m) => {
    const h = machineHandover(m);
    return h && isAwaitingRelease(h);
  });
  // 2026-11-03 — NEAR-DEADLINE REMINDER (staff). The department timer on the
  // staff card — same target, same computeOverrun (closed days pause it). At
  // 80% of the target the chip turns amber with the time left; over 100% it
  // is red. One alert per machine per threshold, remembered in localStorage
  // so a refresh does not repeat it.
  const deptTimerOf = (m) => {
    const dept   = m.currentDepartment || m.stage;
    const cfg    = (m.deptDurations && m.deptDurations[dept]) || workflow.dept_durations[dept];
    const target = (cfg && cfg.minutes) || 0;
    const t      = m.departmentEnteredAt ? machineDeptTimer(m, target, nowTick) : null;
    const level  = !t || !target ? 0 : t.isOverrun ? 100 : t.actualMinutes >= target * 0.8 ? 80 : 0;
    return { dept, target, t, level, leftMinutes: t ? Math.max(0, target - t.actualMinutes) : 0 };
  };
  const deadlineWatch = (staffMode && !isProdHead && hasDepartments)
    ? myWorking.map((m) => ({ m, ...deptTimerOf(m) })).filter((x) => x.level > 0 && !x.m.holdActive)
    : [];
  const deadlineKey = deadlineWatch.map(deadlineAlertKey).sort().join("~");
  useEffect(() => {
    if (!deadlineKey) return;
    let fired = [];
    try { fired = JSON.parse(localStorage.getItem("erp_deadline_alerts") || "[]"); if (!Array.isArray(fired)) fired = []; } catch { fired = []; }
    // 2026-12-06 — every machine over the line (not only the first), on-hold
    // machines skipped, and none the near-limit strip is already showing.
    const plan = deadlineAlertPlan(deadlineWatch, fired, (nearRows || []).map((r) => r.key));
    if (!plan.markFired.length) return;
    fired.push(...plan.markFired);
    try { localStorage.setItem("erp_deadline_alerts", JSON.stringify(fired.slice(-300))); } catch { /* ignore */ }
    if (!plan.alert) return;
    if (plan.alert.count > 1) {
      const n = plan.alert.count;
      setArrival({ machineId: plan.alert.first.m.id, deadline: true, text: deadlineAlertText(plan.alert) });
      if (!arrivalOn) return;
      ringAlert(`${n} मशीनों का समय खत्म हो गया है या होने वाला है`, `${n} machines are late or near their time limit`);
      return;
    }
    const x = plan.alert.first;
    const name = x.m.bomKey || "Machine"; const serial = x.m.serialNo || "";
    const late = x.level === 100;
    setArrival({ machineId: x.m.id, deadline: true, text: late
      ? `⏰ ${name}${serial ? ` · ${serial}` : ""} is late in ${x.dept} — by ${formatDuration(x.t.overrunMinutes)}`
      : `⏳ ${name}${serial ? ` · ${serial}` : ""} — ${formatDuration(x.leftMinutes)} left in ${x.dept}` });
    if (!arrivalOn) return;
    const hrs = Math.round(x.leftMinutes / 60);
    const hiLeft = hrs >= 1 ? `${hrs} घंटे बाकी` : `${x.leftMinutes} मिनट बाकी`;
    const enLeft = hrs >= 1 ? `${hrs} hour${hrs === 1 ? "" : "s"} left` : `${x.leftMinutes} minutes left`;
    if (late) ringAlert(`${name} ${serial} का समय खत्म हो गया है`, `${name} ${serial} time is over`);
    else ringAlert(`${name} ${serial} का समय खत्म होने वाला है, ${hiLeft}`, `${name} ${serial} time is almost over, ${enLeft}`);
  }, [deadlineKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── 2026-11-06 MT UX pack: next step · near-limit strip · My work today ──
  // Display + navigation only: each next step opens the SAME modal the
  // existing button opens (Accept / During-Work / Finish & Transfer / Release
  // hold), behind the same permission checks as those buttons.
  const canHoldAny = !!onSetMachineHold && (isAdminUser || canFinishTransfer(canDo) || canDo("machines", "updateStage"));
  // 2026-12-06 — Hold / Release only for a machine in one of the user's own
  // departments (admins, and users with no department assignment, as before),
  // so nobody gets a database refusal after typing the reason.
  // 2026-12-07 — the same rule as the database (058 + 063, holdAllowedByDb):
  // unscoped users (admin, updateStage / configDept / release) or the
  // machine's CURRENT department. The receiving department of a waiting
  // hand-over no longer sees Resume: the database refused it after the
  // reason was typed.
  const canHoldMachine = (m) => canHoldAny && holdAllowedByDb({ isAdmin: isAdminUser, canDo, departments: assignedDepartments, machine: m });
  // 2026-12-09 (owner) — Release ON HOLD: every logged-in user who sees the machine, with a written reason.
  const canReleaseMachine = (m) => !!onSetMachineHold && mayReleaseHold(currentUser, m);
  const heldMsgById = (id) => holdBlockMsg((machineLog || []).find((x) => sameId(x.id, id)));
  const duringTemplateOf = (m) => (onSubmitDuringWorkChecklist ? pickTemplate(checklistTemplates, m.bomKey, m.currentDepartment || m.stage, "during_work") : null);
  const checklistLeftOf = (m) => checklistLeftFor(duringTemplateOf(m), checklistResponses, m);
  const stepForWorking = (m) => rackBackStep(m, nextStepFor({
    held: !!m.holdActive, canResume: canReleaseMachine(m),
    checklistLeft: checklistLeftOf(m),
    nextDept: nextDepartment(m.currentDepartment || m.stage), canFinish: canFinishTransfer(canDo) && !!onFinishTransfer,
  }));
  const stepForAccept = (m, h) => nextStepFor({
    held: !!(m && m.holdActive), canResume: canReleaseMachine(m),
    toAccept: true, canAccept: canAcceptHandover(canDo, h.toDepartment) && !!onAcceptHandover, acceptDept: h.toDepartment,
  });
  const runStep = (step, m, h) => {
    if (!step) return;
    if (step.kind === "resume") setHoldModal({ machine: m, release: true, reason: "", chip: "", busy: false, error: "" });
    else if (step.kind === "accept") { if (!acceptModal) openAcceptModal(h); }
    else if (step.kind === "checklist") openDuringWorkModal(m);
    else if (step.kind === "finish") openFinishModal(m);
  };
  // 2026-12-24 (owner 10:07, leftover D): Trial → Ready that only an admin may accept — not counted as "to accept" here.
  const adminOnlyAccept = (h) => isAdminOnlyAccept(h, canAcceptIntoReady(canDo));
  // Own machines: in my department(s), or handed to them and released.
  const ownRows = (() => {
    if (isProdHead || !hasDepartments) return [];
    const rows = [];
    const seen = new Set();
    for (const h of askableHandovers) {
      if (!myDepartments.includes(h.toDepartment)) continue;
      const m = (machineLog || []).find((x) => sameId(x.id, h.machineId));
      if (!m || m.status === "completed" || seen.has(String(m.id))) continue;
      seen.add(String(m.id));
      const late = acceptLateNow(h);
      const adminOnly = adminOnlyAccept(h);
      rows.push({ key: `a${h.id}`, m, h, dept: h.toDepartment, toAccept: true, adminOnly, late, held: !!m.holdActive,
        status: m.holdActive ? "On hold" : adminOnly ? `Waiting for admin to accept · from ${h.fromDepartment}` : late ? `Accept overdue · from ${h.fromDepartment}` : `To accept · from ${h.fromDepartment}`,
        tone: m.holdActive || late ? "bad" : "wait", step: stepForAccept(m, h) });
    }
    for (const m of myWorking) {
      if (seen.has(String(m.id))) continue;
      seen.add(String(m.id));
      const { dept, target, t, level, leftMinutes } = deptTimerOf(m);
      const late = !!(t && t.isOverrun);
      rows.push({ key: `w${m.id}`, m, dept, target, t, late, held: !!m.holdActive,
        status: m.holdActive ? "On hold" : late ? `Late in ${dept} · ${shortLeft(t.overrunMinutes, true)}` : level === 80 ? `In ${dept} · ${shortLeft(leftMinutes)}` : `In ${dept}${t && target ? ` · ${shortLeft(leftMinutes)}` : ""}`,
        tone: m.holdActive || late ? "bad" : level === 80 ? "wait" : "ok", step: stepForWorking(m) });
    }
    return sortByUrgency(rows).map((r) => ({ ...r,
      title: `${r.m.serialNo || r.m.bomKey || "Machine"}`,
      sub: [r.m.serialNo ? r.m.bomKey : "", r.m.bomLabel].filter(Boolean).join(" · "),
      photoUrl: (bomDefs || {})[r.m.bomKey]?.photoUrl,
      run: () => runStep(r.step, r.m, r.h) }));
  })();
  // 2026-12-18 (owner 11:04) — staff top card: the full card's own gates + openers (MtTopActions; mtTopActions.js says which show).
  const topActs = staffMode ? { canFinish: canFinishTransfer(canDo) && !!onFinishTransfer, canReport: !!onRaisePendingItem && canDo("machines", "accept"), canCert: !!onUpdateTrialCertificate, canHold: (m) => canHoldAny && canHoldMachine(m), blockMsg: holdBlockMsg, next: (m) => nextDepartment(m.currentDepartment || m.stage), during: (m) => !!duringTemplateOf(m), checklistLabel: (m) => checklistLabel(checklistLeftOf(m)), jobsOf: (m) => (pendingHandoverItems || []).filter((p) => sameId(p.machineId, m.id) && pendingItemIsOpen(p)),
    run: { finish: openFinishModal, checklist: openDuringWorkModal, hold: (m) => setHoldModal({ machine: m, release: false, reason: "", chip: "", busy: false, error: "" }), issue: (m) => { setRaiseModal({ machine: m }); setRaiseText(""); setRaiseDept(""); setRaiseErr(""); setRaisePart(emptyPendingJob()); }, jobs: (m) => setJobsDrawer(m.id), cert: (m) => setTrialCertModal({ machine: m, editOnly: true }) } } : null;
  const ownSummary = myWorkSummary(ownRows);
  const sentToday = isDeptHead ? sentTodayCount(handovers, myDepartments, new Date(nowTick)) : 0;
  // 2026-11-06 (worker-ease) — "Today · N accepted · N sent forward · N late ·
  // N on hold". Department users: their departments; admins: everything.
  // Late = acceptance window passed, or over the department target.
  const todayScope = isAdminUser ? null : hasDepartments ? myDepartments : isFloorLogin ? [] : null;
  const todayLate = (m) => {
    const h = machineHandover(m);
    if (h) return !isAwaitingRelease(h) && acceptLateNow(h);
    const t = deptTimerOf(m).t;
    return !!(t && t.isOverrun);
  };
  // 2026-12-18 (owner 11:04) — ONE late list (lateMachines.js), replacing the 2026-12-07 rule that also
  // counted machines ON HOLD in "Late right now" ("Why machines got delayed"): the Today chip, the "late" filter (mwtBuild lateList delegates to
  // lateMachines), the Today line, "Late right now" on the delay card, the My work summary and
  // "My work today" all count exactly these machines. A single card's late rule is unchanged (todayLate =
  // the card's own late text: accept overdue, else over the department target); a machine ON HOLD counts
  // as "on hold" (On HOLD box, "held" filter), not late.
  const lateNow = lateMachines({ machines: started, depts: todayScope, isLate: todayLate, handoverOf: machineHandover, isParked: isAwaitingRelease });
  const lateNowCount = lateNow.length;
  const lateIdSet = new Set(lateNow.map((m) => String(m.id)));   // 2026-12-24 (owner 16:30, MT P1): the card band reads the SAME late list
  const onHoldIds = new Set(onHold.map((m) => String(m.id)));   // 2026-12-25 (owner 10:37): header sentence "N late · N on hold" counts each machine once
  const onRackIds = new Set(onRackMachines.map((m) => String(m.id)));
  const deckOn = !staffMode || isDeptHead;   // 2026-12-25 (coordinator fix 2): Factory line + Needs action for department heads too
  const todayStats = { ...todayCounts({ handovers, machines: machineLog, depts: todayScope, now: new Date(nowTick), isLate: todayLate, isParked: isAwaitingRelease }), late: lateNow.length };
  const ownSummaryOne = ownRows.length ? { ...ownSummary, late: lateMachines({ machines: startedAll, depts: myDepartments, isLate: todayLate, handoverOf: machineHandover, isParked: isAwaitingRelease }).length } : ownSummary;
  // 2026-12-24 (owner 10:07, leftovers 2 / MT audit N5): a Ready department login's header counts the machines in Ready
  // with the ONE Ready rule (isReadyNow), like its "Ready machines" list; admin-only Trial → Ready hand-overs = "N coming".
  const readyLoginHead = !isProdHead && myDepartments.includes("Ready");
  const ownSummaryHead = readyLoginHead ? readyLoginSummary(ownSummaryOne, ownRows, machinesInReady(machineLog).length) : ownSummaryOne;
  const [partPick, setPartPick] = useState(null);   // item 7: { code, ids } of the part tapped in "Parts machines are waiting for"
  const showPartsBlocking = canSeePartsBlocking({ isAdmin: isAdminUser, isHead: isDeptHead || isProdHead, canReceiveParts: !!canDo("inward", "submit") });
  // Merged into "My work today" when that panel shows (never two lines):
  // the panel's summary already says "late", a head's footer says "sent forward".
  const todayOmit = isDeptHead ? ["late", "sent"] : ["late"];
  const myWorkShown = isDeptHead || ownRows.length > 0;
  // Near-limit strip (heads only): no sound, no modal; dismissed once per
  // machine per stage, remembered per user in this browser.
  const [nearDismissed, setNearDismissed] = useState(() => { try { return readDismissed(window.localStorage, currentUser?.id); } catch { return new Set(); } });
  const nearRows = isDeptHead && hasDepartments
    ? nearLimitList(myWorking.filter((m) => myDepartments.includes(m.currentDepartment || m.stage)).map((m) => ({ m, ...deptTimerOf(m) })), nearDismissed)
    : [];
  const dismissNear = (keys) => setNearDismissed((prev) => { let st = null; try { st = window.localStorage; } catch { st = null; } return writeDismissed(st, currentUser?.id, prev, keys); });
  const openOwnCard = (m) => {
    try { if (!document.querySelector(`[data-mt-mid="${m.id}"]`)) flushSync(() => cardRows.showAll()); } catch { /* ignore */ }
    try {
      const el = document.querySelector(`[data-mywork-card="${m.id}"]`) || document.querySelector(`[data-staff-timer="${m.id}"]`) || document.querySelector(`[data-mt-mid="${m.id}"]`);
      if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
    } catch { /* ignore */ }
  };
  // Transfer & Accept lists every machine still moving through the line —
  // the ones to finish & transfer, release, or accept — whatever summary
  // tile was last clicked on the Production tab.
  // 2026-10-30 / 2026-10-31 — one machine's jobs with their actions. Used by
  // the Pending Jobs tab and by the "Pending Jobs" drawer opened from a
  // machine card (same rows, same Part received / Work completed actions).
  // 2026-12-15 (owner item 5) — one copy of a job's detail / chips / buttons for the tab and the drawer checklist.
  const jobDetail = (p) => <JobDetailLines p={p} users={allUsers} />;
  const jobOrigin = (p) => p.raisedInDepartment ? (<span data-job-origin className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ background: "rgba(99,102,241,0.1)", color: "#4338ca" }}
          title="Department where this job was raised">from {p.raisedInDepartment}</span>) : null;
  const jobChips = (p, chip) => (<>
      {jobOrigin(p)}
      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ background: "rgba(239,68,68,0.1)", color: "#b91c1c" }}>
        {p.assignedDepartment || "Unassigned"}
      </span>
      {p.critical && (
        <span data-job-critical-chip className="text-[10px] font-black px-2 py-0.5 rounded-full"
              style={{ background: "rgba(220,38,38,0.12)", color: "#b91c1c", border: "1px solid rgba(220,38,38,0.4)" }}
              title="Classified critical when it was raised">CRITICAL</span>
      )}
      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ background: chip.bg, color: chip.fg }}>{chip.label}</span>
  </>);
  const jobActions = (p) => (<>
      {onReceivePendingItem && pendingItemIsPart(p) && canReceiveJob(p) && p.status === "open" && !p.receivedAt && (
        <button data-needs-net type="button" onClick={() => setJobAction({ item: p, action: "receive", notes: "", busy: false, error: "" })}
                className="text-[10.5px] font-bold px-2.5 py-1 rounded-lg border transition-all"
                style={{ background: "rgba(37,99,235,0.08)", border: "1px solid rgba(37,99,235,0.35)", color: "#1d4ed8" }}>
          <LeadLabel text="📦 Part received" />
        </button>
      )}
      {canCompleteJob(p) && onResolvePendingItem && p.status === "open" && !pendingItemIsPart(p) && (
        <button data-needs-net type="button" onClick={() => setJobAction({ item: p, action: "complete", notes: "", busy: false, error: "" })}
                className="text-[10.5px] font-bold px-2.5 py-1 rounded-lg border transition-all"
                style={{ background: "rgba(22,163,74,0.08)", border: "1px solid rgba(22,163,74,0.35)", color: "#15803d" }}>
          Work completed
        </button>
      )}
      {canCompleteJob(p) && onResolvePendingItem && pendingJobNeedsClose(p) && (
        <button data-needs-net data-job-close type="button" onClick={() => setJobAction({ item: { ...p, receivedAt: p.receivedAt || new Date().toISOString() }, action: "complete", notes: "Part fully received", busy: false, error: "" })}
                className="text-[10.5px] font-bold px-2.5 py-1 rounded-lg border transition-all"
                style={{ background: "rgba(22,163,74,0.08)", border: "1px solid rgba(22,163,74,0.35)", color: "#15803d" }}>
          Close job
        </button>
      )}
  </>);
  // 2026-12-24 (owner ~15:40 "fix the mistakes as you go"; MT-25 pending-jobs finding 1): Part received on a part that is
  // already in the store issues it from stock with the existing Issue now handler (stock −qty once, outward row, job
  // completed) instead of booking it into stock a second time; a user who cannot issue stock is told to ask Stores
  // (partFromStore.js). "Came straight from the supplier" keeps the old Part received for a genuine new delivery.
  const recvRouteOf = (p, fromSupplier) => partReceiveRoute({ job: p, stock: stockOfCode(items, p.itemCode), canIssue: !!onIssuePendingPart && canDo("outward", "bom"), fromSupplier: !!fromSupplier });
  const issueFromStore = async (p, m, partName, route) => {
    if (route === "stores") { setJobAction((prev) => prev ? { ...prev, error: partInStoreText(p.qty, stockOfCode(items, p.itemCode), partName) } : prev); return; }
    setJobAction((prev) => prev ? { ...prev, busy: true, error: "" } : prev);
    const ri = await settleSave(() => onIssuePendingPart(p.id), "Could not issue.");
    if (!ri || ri.success === false) { setJobAction((prev) => prev ? { ...prev, busy: false, error: failText(ri) } : prev); return; }
    setJobAction(null);
    showToast(`${partName} × ${p.qty} issued from store`, ri.partial ? ri.error : `${m?.serialNo || m?.bomKey || ""} — stock deducted once, job completed`);
  };
  // 2026-12-15 (owner item 5) — drawer checklist (JobChecklist.jsx); a tick only where the per-row done button shows (same canCompleteJob gate).
  const pickFor = (st) => (sameId(st.mid, jobsDrawer) ? st : { mid: jobsDrawer, ids: [], open: [] });
  const setPick = (fn) => setJobsPick((prev) => ({ ...fn(pickFor(prev)), mid: jobsDrawer }));
  const renderCheckGroup = (m, list, key) => <JobChecklistGroup key={key} machine={m} list={list} pick={pickFor(jobsPick)} setPick={setPick} canTick={(p) => !!onResolvePendingItem && jobCanBulkDone(p, canCompleteJob)} renderActions={jobActions} renderDetail={jobDetail} renderOrigin={jobOrigin} photoFor={partPhotoFor(items)} />;
  const renderJobGroup = (m, list, key) => {
    return (
                  <div key={key} className="rounded-xl overflow-hidden" style={{ border: "1px solid rgba(17,24,39,0.10)" }}>
                    <div className="px-3 py-2 flex items-center gap-2 flex-wrap" style={{ background: "rgba(17,24,39,0.03)" }}>
                      <span className="text-[12px] font-black text-slate-900">{m?.bomKey || "Machine"}</span>
                      {m?.serialNo && <span className="text-[11px] font-mono font-bold text-slate-700">S/N {m.serialNo}</span>}
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ background: "rgba(99,102,241,0.1)", color: "#4338ca" }}>
                        now in {m?.status === "completed" ? "Ready" : (m?.currentDepartment || m?.stage || "—")}
                      </span>
                      {m?.status === "completed" && list.some((p) => p.status === "open") && (
                        <span data-job-after-ready className="text-[10px] font-bold px-2 py-0.5 rounded-full"
                              style={{ background: "rgba(217,119,6,0.12)", color: "#b45309", border: "1px solid rgba(217,119,6,0.35)" }}
                              title="This machine has reached Ready but still has outstanding items">
                          still outstanding after Ready
                        </span>
                      )}
                      <span className="text-[10px] text-slate-500 ml-auto">{list.length} job{list.length === 1 ? "" : "s"}</span>
                    </div>
                    <div className="divide-y" style={{ borderColor: "rgba(17,24,39,0.06)" }}>
                      {list.map((p) => {
                        const stage = pendingItemStage(p);
                        const chip = pendingItemIsDone(p)
                          ? { label: pendingItemIsPart(p) && p.status !== "resolved" ? "✓ Fully received" : "✓ Completed", bg: "rgba(22,163,74,0.1)", fg: "#15803d" }
                          : stage === "received"
                          ? { label: "Part received · finish work", bg: "rgba(37,99,235,0.1)", fg: "#1d4ed8" }
                          : stage === "partial"
                          ? { label: `Partly received · ${pendingItemRemaining(p)} left`, bg: "rgba(37,99,235,0.1)", fg: "#1d4ed8" }
                          : { label: p.itemCode || p.itemName ? "Awaiting part" : "Awaiting work", bg: "rgba(217,119,6,0.12)", fg: "#b45309" };
                        return (
                          <div key={p.id} data-job-row={p.id} data-job-kind={pendingItemIsPart(p) ? "part" : "work"} className="px-3 py-2.5 flex items-start gap-3 flex-wrap">
                            <div className="flex-1 min-w-[200px]">
                              <div className="text-[12px] text-slate-800 font-semibold">{p.description}</div>
                              {jobDetail(p)}
                            </div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {jobChips(p, chip)}
                              {jobActions(p)}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
    );
  };
  // 2026-11-02 — Pending Jobs board: PENDING PARTS, PENDING WORK, then a
  // collapsible COMPLETED section. A job is a part when it names an item; a
  // part is completed when fully received (partial receipts stay pending),
  // work when marked Work completed. Used by the Pending Jobs tab and the
  // machine drawer; rows and actions come from renderJobGroup.
  const renderJobBoard = (items, { detailsKey = "completed" } = {}) => {
    const group = detailsKey === "drawer-completed" ? renderCheckGroup : renderJobGroup;   // 2026-12-15 (owner item 5): the drawer reads as a checklist
    const list = Array.isArray(items) ? items : [];
    const openParts = list.filter((p) => pendingItemIsOpen(p) && pendingItemIsPart(p));
    const openWork  = list.filter((p) => pendingItemIsOpen(p) && !pendingItemIsPart(p));
    const donePartsL = list.filter((p) => pendingItemIsDone(p) && pendingItemIsPart(p));
    const doneWorkL  = list.filter((p) => pendingItemIsDone(p) && !pendingItemIsPart(p));
    const byMach = (arr) => Object.entries(arr.reduce((acc, p) => { (acc[String(p.machineId)] = acc[String(p.machineId)] || []).push(p); return acc; }, {}))
      .map(([id, l]) => ({ id, m: machineLog.find((x) => String(x.id) === id) || null, list: l.slice().sort((a, b) => String(a.raisedAt || "").localeCompare(String(b.raisedAt || ""))) }))
      .sort((a, b) => (a.m?.serialNo || "").localeCompare(b.m?.serialNo || ""));
    const block = (key, title, icon, tone, arr, empty) => (
      <section data-jobs-section={key} className="space-y-2">
        <div className="flex items-center gap-2">
          <span className="text-[12.5px] font-black" style={{ color: tone }}><LeadLabel text={`${icon} ${title}`} /></span>
          <span data-jobs-count={key} className="text-[10.5px] font-black px-2 py-0.5 rounded-full" style={{ background: `${tone}1a`, color: tone }}>{arr.length}</span>
        </div>
        {arr.length === 0
          ? <div className="rounded-lg px-3 py-2.5 text-[11px] font-semibold" style={{ background: "rgba(22,163,74,0.06)", color: "#15803d" }}>{empty}</div>
          : byMach(arr).map(({ id, m, list: l }) => group(m, l, `${key}-${id}`))}
      </section>
    );
    return (
      <div data-jobs-board className="space-y-4">
        {block("parts", "Pending Parts", "📦", "#b45309", openParts, "✓ No part is pending.")}
        {block("work", "Pending Work", "🛠", "#1d4ed8", openWork, "✓ No work is pending.")}
        <details data-jobs-section={detailsKey} className="text-[11px]" style={{ color: "var(--text-muted)" }}>
          <summary className="cursor-pointer font-bold py-1">
            Completed jobs ({donePartsL.length + doneWorkL.length})
            <span data-jobs-count="done-parts" className="ml-2 font-semibold">parts {donePartsL.length}</span>
            <span data-jobs-count="done-work" className="ml-2 font-semibold">work {doneWorkL.length}</span>
          </summary>
          <div className="mt-2 space-y-3">
            {donePartsL.length + doneWorkL.length === 0
              ? <div className="text-[11px] italic px-1">Nothing completed yet.</div>
              : <>
                  {donePartsL.length > 0 && <div data-jobs-done-group="parts"><div className="text-[11px] font-black mb-1" style={{ color: "#15803d" }}>Completed parts</div><div className="space-y-2">{byMach(donePartsL).map(({ id, m, list: l }) => group(m, l, `dp-${id}`))}</div></div>}
                  {doneWorkL.length > 0 && <div data-jobs-done-group="work"><div className="text-[11px] font-black mb-1" style={{ color: "#15803d" }}>Completed work</div><div className="space-y-2">{byMach(doneWorkL).map(({ id, m, list: l }) => group(m, l, `dw-${id}`))}</div></div>}
                </>}
          </div>
        </details>
      </div>
    );
  };
  const searchText = searchQ.trim().toLowerCase();
  const searchHit = (m) => [m.bomKey, m.label, m.bomLabel, m.serialNo, m.currentDepartment, m.stage, m.id]
    .some((v) => String(v ?? "").toLowerCase().includes(searchText));
  const listForTab = () => (searchText ? started.filter(searchHit)
    : mtTab === "pending" ? []
    : mtTab === "transfer" ? (filter === "hold" ? onHold : filter === "pendingAccept" ? pendingAccept : active)
    : filtered);
  // 2026-10-30 — Pending Jobs: every open job in the factory (a floor login
  // sees only what is assigned to its own departments), grouped by machine.
  const openJobsScoped = (pendingHandoverItems || [])
    .filter(pendingItemIsOpen)
    .filter((p) => !scopeMine || myDepartments.includes(p.assignedDepartment));
  // 2026-12-23 (owner 18:22, MT audit fix 13): Active Builds sit under department headings (line order, stable inside a
  // department — not a late-first reorder) with department buttons that filter; default All. activeGroups.js.
  const deptGroupOn = !staffMode && mtTab === "production" && filter === "active" && !searchText;
  const deptChips = deptGroupOn ? deptCounts(active, ownerOf) : [];   // 2026-12-31 (rule 53): owner department
  // 2026-12-31 (rule 53): the machines of a department heading still waiting to be accepted — INSIDE its count (never added to it)
  const comingIn = (d) => active.filter((m) => ownerOf(m) === d && isSentAhead(machineHandover(m), isAwaitingRelease)).length;
  const deptPickOn = deptGroupOn && deptPick !== ALL_DEPTS && deptChips.some((c) => c.dept === deptPick) ? deptPick : ALL_DEPTS;
  // ── Summary boxes = the navigation (2026-11-01) ──
  // Each box both counts a bucket and opens the screen where that bucket is worked:
  //   Pending Acceptance / On HOLD → Transfer & Accept · On Rack / Active Builds / Ready → Production · Pending Jobs → Pending Jobs.
  // Clicking the box you are already on keeps that list (2026-12-23, owner 18:22). Every count comes from the same SCOPED
  // list its click opens. Admin tracker only (staffMode gets the department dashboard), never gated by floor login.
  // 2026-12-25 15:04 (owner "decision aap lo" on "every count shows in ONE place — one clean Factory now band"): the boxes are
  // drawn as ONE tappable summary line inside the Factory line band (MtFlow.jsx NavSummary, data-mt-nav); nothing removed.
  const mtNavCards = staffMode ? [] : [
    { key: "pendingAccept", tab: "transfer",   label: "Pending Acceptance", value: pendingAccept.length,   sub: "waiting for next dept",   color: "#b45309", strip: "status-strip-yellow" },
    { key: "hold",          tab: "transfer",   label: "On HOLD",            value: onHold.length,          sub: "overdue or put on hold",    color: "#dc2626", strip: "status-strip-red" },
    { key: "onRack",        tab: "production", label: "Waiting release",    value: onRackMachines.length,  sub: "assembled on the rack",   color: "#4338ca", strip: "status-strip-purple", stage: "Rack" },
    { key: "active",        tab: "production", label: "Active Builds",      value: active.length,          sub: "in production",           color: "#b45309", strip: "status-strip-blue" },
    { key: "completed",     tab: "production", label: "Ready",              value: completed.length,       sub: "finished — final stage",  color: "#15803d", strip: "status-strip-green", stage: "Ready" },
    { key: "jobs",          tab: "pending",    label: "Pending Jobs",       value: openJobsScoped.length,  sub: "parts & work still open", color: "#b91c1c", strip: "status-strip-red" },
  ].map((c) => ({ ...c, on: mtTab === c.tab && (c.tab === "pending" || filter === c.key) }));
  const mtNavTap = (c) => {
    if (c.on) { jumpToList(); return; }   // 2026-12-23 (owner 18:22, MT audit fix 1): tapping the box you are on keeps its list; "All Machines" is the way back
    setMtTab(c.tab); jumpToList();   // 2026-12-15 (MT-01): the list comes into view
    if (c.tab !== "pending") setFilter(c.key);
  };
  // 2026-12-24 (owner 10:07, leftover E / MT audit N4): what is inside Active Builds, so the boxes add up (same lists).
  const mtNavBreakdown = staffMode ? null : (() => {
    const ids = (l) => new Set(l.map((m) => String(m.id)));
    const hs = ids(onHold), rs = ids(onRackMachines), as = ids(pendingAccept);
    const b = activeBreakdown(active, { held: (m) => hs.has(String(m.id)), release: (m) => rs.has(String(m.id)), accept: (m) => as.has(String(m.id)) });
    return { total: b.total, text: b.text };   // drawn as a VISIBLE line under the band's summary line (MtNavSummary.jsx), every width
  })();
  const filtered  = filter === "active" ? (deptGroupOn ? activeViewList(active, deptPickOn, ownerOf) : active)
                   : filter === "completed" ? completed
                   : filter === "pendingAccept" ? pendingAccept
                   : filter === "hold" ? onHold
                   : filter === "onRack" ? onRackMachines
                   : filter === "held" ? heldList(started) : filter === "late" ? lateNow   // 2026-12-21 (owner 17:53, sweep fix 1): the Late list IS the Late chip's list (lateNow), one source
                   : filter === "partWait" ? started.filter((m) => !!partPick && partPick.ids.includes(String(m.id)))   // 2026-12-18 (owner 11:14, item 7)
                   : started;

  const stageIdx = (s) => MACHINE_STAGES.indexOf(s);

  // ─── Production Rack view (computed from existing data) ────────────────────
  // Rack Ready Qty = count of machines for this bomKey still at "BOM Issued" stage.
  //
  // Inclusion rule (per the manufacturing flow spec):
  //   - A BOM appears in Rack View only when it is rack-tracked
  //     (rackCapacity > 0). Capacity = 0 / blank means "no rack tracking for
  //     this BOM" — those BOMs route directly to Active Builds and must NOT
  //     show a rack card.
  //   - Orphan rack machines (BOM was deleted, but rack-stage entries still
  //     exist for the now-missing key) are kept visible so the operator can
  //     remove them and reclaim stock. They show up as cards with capacity
  //     reported as 0 but ready > 0; the state is still "partial".
  const rackData = (() => {
    const allKeys = new Set([
      ...Object.keys(bomDefs || {}),
      ...machineLog.map((m) => m.bomKey).filter(Boolean),
    ]);
    return [...allKeys].sort()
      .map((key) => {
        const def      = bomDefs[key] || {};
        const ready    = machineLog.filter((m) => m.bomKey === key && m.stage === "BOM Issued").length;
        const capacity = rackCapacityFor(key, def);
        const empty    = Math.max(0, capacity - ready);
        let state;
        if (capacity > 0 && ready >= capacity)        state = "full";
        else if (ready > 0)                           state = "partial";
        else                                          state = "empty";
        return {
          key, label: def.label || key,
          capacity, ready, empty, state,
          configured: capacity > 0,
        };
      })
      // Filter: only rack-tracked BOMs (configured) get a card. Non-rack BOMs
      // are hidden unless they have orphan rack machines waiting for clean-up.
      .filter((r) => r.configured || r.ready > 0);
  })();
  // replenishAlerts was the data source for the now-removed banner — kept the
  // line as a comment so the rationale is recoverable from blame. (Computed
  // on-demand inside the card render if ever needed again.)

  // Rack machines (serial-wise, oldest first) waiting to start for a model.
  const rackMachinesFor = (key) =>
    machineLog.filter((m) => m.bomKey === key && m.stage === "BOM Issued")
              .sort((a, b) => (a.createdDate || "").localeCompare(b.createdDate || ""));

  // Components a rack machine is still waiting for. Pending rows are written by
  // BOM Outward carrying the same issueId as the machine it created, so that is
  // the exact match; serial + bomKey is the fallback for rows written before
  // issueId was threaded through. Rows already fulfilled are dropped by the
  // App's fulfil handlers, so anything still here is genuinely outstanding.
  const pendingForMachine = (m) => {
    if (!m || !Array.isArray(pendingLog) || pendingLog.length === 0) return [];
    const byIssue = m.issueId ? pendingLog.filter((p) => p.issueId && p.issueId === m.issueId) : [];
    if (byIssue.length) return byIssue;
    if (!m.serialNo) return [];
    return pendingLog.filter((p) => p.serialNo && p.serialNo === m.serialNo && p.bomKey === m.bomKey);
  };

  const openStartProd = (rack, preselectId = null) => {
    if (rack.ready === 0) return;
    setStartProd(rack);
    setStartSel(preselectId != null ? new Set([preselectId]) : new Set());
    setStartErr("");
  };
  // 2026-10-31 — Fill / Assign Machine for one empty slot (brief §14).
  const [fillSlot, setFillSlot] = useState(null); // { slotId, family, rack }
  // 2026-10-31 rack units — the unit whose details panel is open, and its tab.
  const [rackPanel, setRackPanel] = useState(null);
  // 2026-11-03 — "Are you sure?" before a rack machine is sent on (owner rule
  // for actions that cannot be undone). { name, to, run, busy } — run is the
  // unchanged send handler, called only after Yes.
  const [rackSendAsk, setRackSendAsk] = useState(null);
  // 2026-11-03 — the admin "Update Stage" correction sits behind a small toggle in History.
  const [stageEditFor, setStageEditFor] = useState(null);
  const [rackPanelTab, setRackPanelTab] = useState("bom");
  // 2026-11-01 — Escape closes the top-most popup, in the same order they
  // stack on screen; a popup that is saving ignores it, like its Cancel.
  // Declared after every popup's state so its dependency list is initialised.
  // 2026-11-04 (MT audit) — the same list closes the top-most popup on the
  // phone's Back button (below), so Back never throws a worker out of the
  // ERP with a half-filled Accept / Finish screen.
  const popupSteps = () => [
        [startChk,           () => !startChk?.busy && setStartChk(null)],
        [jobAction,          () => !jobAction?.busy && setJobAction(null)],
        [reportMachineId,    () => setReportMachineId(null)],
        [reportDoc,          () => setReportDoc(null)],
        [reportsMenu,        () => setReportsMenu(false)],
        [attachAsk,          () => !attachAsk?.busy && setAttachAsk(null)],   // 2026-12-15 (owner 23:37): Esc also closes the file ask, rack send ask, Fill Rack and Start Production
        [trialCertModal,    () => setTrialCertModal(null)],
        [trialCertViewModal, () => setTrialCertViewModal(null)],
        [finishModal,        () => !transferBusy && setFinishModal(null)],
        [acceptModal,        () => !acceptModal?.busy && setAcceptModal(null)],
        [duringWorkModal,    () => !duringWorkModal?.busy && setDuringWorkModal(null)],
        [removeRackConfirm,  () => setRemoveRackConfirm(null)],
        [startProd,          () => setStartProd(null)],
        [fillSlot,           () => setFillSlot(null)],
        [pullBack,           () => !pullBack?.busy && setPullBack(null)],
        [undoAsk,            () => !undoAsk?.busy && setUndoAsk(null)],
        [holdModal,          () => !holdModal?.busy && setHoldModal(null)],
        [deleteModal,        () => !deleteModal?.busy && setDeleteModal(null)],
        [raiseModal,        () => !raiseBusy && setRaiseModal(null)],
        [rackSendAsk,        () => !rackSendAsk?.busy && setRackSendAsk(null)],
        [jobsDrawer,         () => setJobsDrawer(null)],
        [jobsSheet,          () => setJobsSheet(null)],
        [rackPanel,          () => setRackPanel(null)],
        [issuePopup,         () => setIssuePopup(null)],
        [showCalled,         () => setShowCalled(false)],
        [myDashOpen,         () => setMyDashOpen(false)],
      ];
  const closeTopPopupRef = useRef(null);
  closeTopPopupRef.current = () => { const top = popupSteps().find(([open]) => !!open); if (top) top[1](); return !!top; };
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      if (closeTopPopupRef.current()) e.stopPropagation();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // Back button: while a popup is open there is one extra history entry; Back
  // pops it and closes the top popup (a popup that is saving stays, and the
  // entry is pushed again). No URL change, nothing else in history.
  const anyPopupOpen = popupSteps().some(([open]) => !!open);
  const [backArmed, setBackArmed] = useState(false);
  useEffect(() => {
    if (!anyPopupOpen || backArmed) return;
    try { window.history.pushState({ erpPopup: 1 }, ""); } catch { /* ignore */ }
    setBackArmed(true);
  }, [anyPopupOpen, backArmed]);
  useEffect(() => {
    const onPop = () => { setBackArmed(false); closeTopPopupRef.current(); };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  // 2026-11-04 (fix/live-sync) — an open popup holds the machine / hand-over /
  // pending job it was opened for. When someone else changes that record (live
  // update), the popup shows the fresh copy; if the change makes the popup's
  // question moot (moved department, hold flipped, already accepted, deleted)
  // it closes and says so. A popup that is saving its own change is left alone.
  useEffect(() => {
    const MOVE = ["stage", "currentDepartment", "status", "pendingHandoverId"];
    let note = null;
    const sync = (modal, setModal, { key = "machine", list = machineLog, watch = MOVE, busy = false, replace = true } = {}) => {
      if (!modal || busy || modal.busy) return;
      const stale = key ? modal[key] : modal;
      const r = reconcileOpenRecord(stale, list, { watch });
      if (r.state === "gone" || r.state === "changed") { setModal(null); note = r.state; return; }
      if (r.state === "updated" && replace) setModal((prev) => (prev && (key ? prev[key] : prev) === stale ? (key ? { ...prev, [key]: r.fresh } : r.fresh) : prev));
    };
    sync(finishModal, setFinishModal, { busy: transferBusy, watch: [...MOVE, "holdActive"] });
    sync(trialCertModal, setTrialCertModal, { busy: transferBusy, replace: false });
    sync(trialCertViewModal, setTrialCertViewModal, { key: null, watch: [] });
    sync(duringWorkModal, setDuringWorkModal);
    sync(holdModal, setHoldModal, { watch: ["holdActive", "status"] });
    sync(deleteModal, setDeleteModal, { watch: [] });
    sync(raiseModal, setRaiseModal, { busy: raiseBusy, watch: ["status"] });
    sync(attachAsk && attachAsk.machine ? attachAsk : null, setAttachAsk, { watch: [], replace: false });
    sync(acceptModal, setAcceptModal, { key: "handover", list: handovers, watch: ["status"], replace: false });
    sync(pullBack, setPullBack, { key: "handover", list: handovers, watch: ["status"], replace: false });
    sync(undoAsk, setUndoAsk, { key: "handover", list: handovers, watch: ["status"], replace: false });
    sync(jobAction, setJobAction, { key: "item", list: pendingHandoverItems, watch: ["status", "receivedAt"] });
    if (note) showToast("Changed by someone — refreshed", note === "gone" ? "That record was removed on another screen." : "It was updated on another screen. Please check and try again.", "warning");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [machineLog, handovers, pendingHandoverItems]);
  // Pending part awaiting "Confirm issue" in the rack panel, and the one in flight.
  const [pendIssueAsk, setPendIssueAsk] = useState(null);
  const [pendIssueBusy, setPendIssueBusy] = useState(null);
  const [fillErr,  setFillErr]  = useState("");

  // ── Physical rack layout (see PHYSICAL_RACK_LAYOUT) ──
  // Splits each family's waiting sets across its real racks, oldest first,
  // two per rack. Purely a view over rackMachinesFor(): nothing about how a
  // set gets onto or off the rack changes.
  // 2026-10-31 — slot-level view (brief §14). Machines whose Assembly →
  // Mechanical hand-over is parked on the rack are "assembled" in their slot.
  const awaitingReleaseIds = new Set((handovers || [])
    .filter((h) => h && h.status === "pending" && h.releaseRequired && !h.releasedAt)
    .map((h) => String(h.machineId)));
  // A machine whose rack hand-over has been released has left the rack, even
  // if clearing machine_log.rack_slot was refused (RLS: only updateStage may
  // write machine_log; a Production Head releases without it). The released
  // hand-over is the source of truth, so the slot reads Empty either way.
  const rackView = rackViewLog(machineLog, handovers);
  // Rack → model → BOM mapping. More than one BOM can normalise to the same
  // model ("KM10" and "KM-10"). A BOM whose components are all in the Item
  // Master is the usable one; any other is shown with a warning and is never
  // offered as the default. Nothing is renamed or deleted here.
  const itemCodeSet = new Set(Object.values(items || {}).flatMap((l) => Array.isArray(l) ? l.map((i) => i && i.code) : []));
  const rackBomsFor = (f) => Object.keys(bomDefs || {})
    .filter((k) => physicalRackFamily(k)?.id === f.id)
    .map((k) => {
      const lines = (bomDefs[k]?.items || []);
      const missing = lines.filter((l) => !itemCodeSet.has(l && l.code)).length;
      return { key: k, label: bomDefs[k]?.label || k, components: lines.length, missing, valid: lines.length > 0 && missing === 0 };
    })
    .sort((a, b) => (b.valid - a.valid) || a.key.localeCompare(b.key));
  // 2026-10-31 fixed racks — the one BOM a rack takes, and whether the store
  // can build a set of it right now (BOM-wise stock vs required).
  const stockByCode = {};
  Object.values(items || {}).forEach((l) => (Array.isArray(l) ? l : []).forEach((i) => { if (i && i.code) stockByCode[i.code] = Number(i.stock) || 0; }));
  // 2026-10-31 M/R sets — each rack keeps its own BOM. The R crate of a set is
  // a separate R BOM outward under the machine's serial:
  //   none     the R BOM has no components (nothing to fill yet)
  //   pending  the R BOM has components and its crate is not filled yet
  //   filled   an R BOM outward exists for this machine's serial
  const invByCode = {};
  Object.values(items || {}).forEach((l) => (Array.isArray(l) ? l : []).forEach((i) => { if (i && i.code) invByCode[i.code] = i; }));
  // Parts not issued at BOM Outward (Not verified + reason) that are still
  // open on a machine — shown on its rack as "BOM Ready · X Pending".
  // 2026-12-07 — "Missing: <part> × qty" on the rack face, from the same jobs.
  const missingLabel = (p) => `${p.itemName || p.itemCode || "part"}${p.qty ? ` × ${Math.max(0, (Number(p.qty) || 0) - (Number(p.receivedQty) || 0)) || p.qty}` : ""}`;
  const notIssuedOpenFor = (m) => (m ? (pendingHandoverItems || []).filter((p) => p && sameId(p.machineId, m.id) && p.status !== "resolved" && /^Part not issued at BOM Outward/.test(p.description || "")) : []);
  const rCrateStateOf = (familyId, m) => {
    const fam = PHYSICAL_RACK_LAYOUT.families.find((x) => x.id === familyId);
    const rKey = fam ? rackBoms(fam, "R").primary : null;
    if (!m || !rKey) return { state: "none", rKey };
    const def = bomDefs[rKey];
    const has = !!def && !def.retiredAt && (def.items || []).some((l) => l && l.code);
    if (rCrateIssues(outwardLog, rKey, m.serialNo).length) return { state: "filled", rKey };
    return { state: has ? "pending" : "none", rKey };
  };
  const rackBomInfo = (rack) => {
    const key = rack.bom && rack.bom.primary;
    const def = key ? bomDefs[key] : null;
    if (!key || !def || def.retiredAt) return { key, def: null, exists: false };
    const lines = (def.items || []).filter((l) => l && l.code);
    const short = lines.filter((l) => (stockByCode[l.code] ?? 0) < (Number(l.qty) || 0)).map((l) => ({ code: l.code, need: Number(l.qty) || 0, have: stockByCode[l.code] ?? 0, unknown: !itemCodeSet.has(l.code) }));
    const sets = lines.length ? Math.min(...lines.map((l) => Math.floor((stockByCode[l.code] ?? 0) / Math.max(1, Number(l.qty) || 1)))) : 0;
    return { key, def, exists: true, components: lines.length, short, sets };
  };
  const physicalFamilies = PHYSICAL_RACK_LAYOUT.families.map((f) => {
    const built = buildFamilyRacks(f, rackView, awaitingReleaseIds);
    const columns = built.columns.map((pair) => pair.map((rack) => ({
      ...rack,
      machines: rack.slots.filter((sl) => sl.machine).map((sl) => sl.machine),
      // Start Production opens on the model of the sets this rack holds.
      bomRack: rack.ready ? rackData.find((r) => r.key === rack.slots.find((sl) => sl.status === "set").machine.bomKey) : null,
    })));
    return { ...f, columns, overflow: built.overflow.length, overflowMachines: built.overflow };
  });
  // Models with no place in the physical layout keep their old card, but only
  // while a set is actually waiting — so it can still be started.
  const otherRacks = rackData.filter((r) => !physicalRackFamily(r.key) && r.ready > 0);
  const toggleStartSel = (id) => setStartSel((prev) => {
    const next = new Set(prev);
    next.has(id) ? next.delete(id) : next.add(id);
    return next;
  });
  const confirmStartProd = () => {
    if (!startProd || !onStartProduction) return;
    const ids = [...startSel];
    if (ids.length === 0) { setStartErr("Select at least one machine (serial) to start."); return; }
    const heldSel = machineLog.find((m) => ids.includes(m.id) && holdBlockMsg(m));   // 2026-12-09 (owner): only Release while held
    if (heldSel) { setStartErr(`${heldSel.serialNo || heldSel.bomKey}: ${holdBlockMsg(heldSel)}`); return; }
    // 2026-10-31 — no assembly while BOM components are still pending.
    const shortSel = machineLog.filter((m) => ids.includes(m.id) && pendingForMachine(m).length > 0);
    if (shortSel.length) { setStartErr(`Cannot start — still waiting for components: ${shortSel.map((m) => m.serialNo || m.bomKey).join(", ")}. Receive the pending stock first.`); return; }
    const key = startProd.key;
    startWithChecklist(ids, (res) => {
      if (isBusyResult(res)) return;   // 2026-12-15: second Assemble tap while the first is saving — ignored
      if (res?.success === false) { setStartErr(res.error || "Failed to start production"); return; }
      showToast(`${key} — ${res.count} machine(s) into production`, (res.serials || []).join(", ") || "Assembly stage active");
      setStartProd(null); setStartErr("");
    });
  };

  const handleStageUpdate = async (machine) => {
    const newStage = stageMap[machine.id];
    if (!newStage || newStage === machine.stage) return;
    const r = await onUpdateStage(machine.id, newStage);
    if (r && r.success === false) { showToast("Stage not changed", failText(r), "urgent"); return; }
    showToast(`${machine.bomKey || "Machine"}${machine.serialNo ? ` — ${machine.serialNo}` : ""}`, `Stage: ${machine.stage || "—"} → ${newStage}`);
    setStageMap((p) => ({ ...p, [machine.id]: "" }));
  };

  // perf (2026-11-27): the admin card list is computed once per render and
  // drawn in slices (first 24 at once, more as the user scrolls; Print and
  // "Show all" draw every card). Search/filters/counts still use the full list.
  const tabList = staffMode ? [] : listForTab();
  const cardRows = useProgressiveCount(tabList.length, `${mtTab}|${filter}|${searchText}`, { initial: 8, step: 12 });   // 2026-12-18 (MT phone speed item 3): first 8 cards, then 12 more as the list nears the screen (was 24 / 48)
  const idleReady = useIdleReady();
  // Fast tap (see DeferredBoard): the stamp changes only when board data changes (boardStamp.js) — a sheet opening /
  // closing no longer redraws the board; the admin cards tick on their own (MtCardTick), so the page minute does not redraw them.
  const boardStamp = useDeferredValue(useBoardStamp([setRaiseModal, setReportMachineId, setReportsMenu, setReportDoc, setReadyCard, setReportPick, setHoldPeriod, setPendIncludeDone, setPendDept, setAttachAsk, setJobAction, setJobsDrawer, setJobsPick, setJobsSheet, setJobsView, setPullBack, setUndoAsk, setDeleteModal, setHoldModal, setRaiseText, setRaiseDept, setRaiseErr, setRaiseBusy, setRaisePart, setToast, setStartProd, setStartSel, setStartErr, setRemoveRackConfirm, setFinishModal, setTrialCertModal, setTrialCertViewModal, setDuringWorkModal, setStartChk, setAcceptModal, setTransferBusy, setMyDashOpen, setFillSlot, setRackSendAsk, setFillErr, setBackArmed, ...(staffMode ? [] : [setNowTick])],
    [arguments[0], staffMode, online, idleReady, cardRows.shown, cardRows.more, staffMode ? "" : tabList.map((m) => m.id).join("|")]));   // eslint-disable-line prefer-rest-params

  const mwtData = buildMyWorkToday({ lateNow, staffMode, scopeMine, isProdHead, isAssemblyFloor, hasDepartments, isDeptHead, isAdminUser, canDo, onFillRack, onPullBackHandover, onReleaseHandover, canReleaseFromRack, physicalFamilies, bomDefs, itemByCode, pendingAccept, started, todayLate, openJobsScoped, machineLog, handovers, askableHandovers, myDepartments, headDepartments, pendingHandoverItems, calledJobsFor, currentUser, startedAll, machineHandover, isAwaitingRelease, myWorking, deptTimerOf, stepForWorking }), goMyWork = goMyWorkRow({ setSearchQ, setMtTab, setFilter });   // 2026-12-17 (owner 16:34): "My work today" — display + navigation only (mwtBuild.js)
  return (
    /* mt-premium (2026-10-31): cream/ivory surfaces and gold hairlines scoped
       to this page only — the rest of the ERP keeps its standard white. */
    <div className="flex-1 overflow-y-auto mt-premium" ref={mtRootRef}>
      <MtSavingPill />{/* 2027-01-01 (owner 16:08): "Saving…" while a fast Accept / Finish & Transfer saves in the background */}

      {/* 2026-11-05 (fast tap) — every pop-up of this page mounts inside a
          permanent display:contents host (no box, no layout change). Mounting
          it straight into the page root made it the root's new first/last
          child, and the `:first-child` / `:last-child … button` rules in the
          CSS then restyled the WHOLE card list (~700 elements, 25–45 ms at 4x
          CPU) on every sheet open / close and every toast. Report viewers stay
          direct children (the print CSS keys on that). */}
      <div className="mt-sheet-host" style={{ display: "contents" }}>
      {/* Arrival alert banner: drawn just below the page header (MT audit 2026-12-23 M4), see after <Topbar>. */}

      {/* 2026-12-06 (MT phone a11y) — the region stays mounted so screen readers announce each toast. */}
      <div role="status" aria-live="polite" aria-atomic="true" data-mt-toast-live>
      {toast && (() => {
        const prio = toast.priority || "info";
        const icon = prio === "urgent" ? "🔴" : prio === "warning" ? "🟡" : "🟢";
        const borderColor = prio === "urgent" ? "rgba(239,68,68,0.6)" : prio === "warning" ? "rgba(234,179,8,0.5)" : "rgba(34,197,94,0.45)";
        const bg = prio === "urgent" ? "rgba(239,68,68,0.07)" : prio === "warning" ? "rgba(234,179,8,0.06)" : "transparent";
        return (
        <div className="fixed bottom-6 right-6 z-[60] flex items-center gap-3 px-5 py-3.5 rounded-2xl"
             style={{ background: `var(--surface-raised)`, border: `2px solid ${borderColor}`, boxShadow: `0 20px 60px rgba(17,24,39,0.14)`, animation: "slideUp 0.3s ease both" }}>
          <div className="w-8 h-8 rounded-full flex items-center justify-center text-base flex-shrink-0" style={{ background: bg }}>
            <Glyph e={icon} size={16} />
          </div>
          <div>
            <div className="text-xs font-bold text-slate-900">{toast.text}</div>
            <div className="text-[10px] text-slate-500 mt-0.5">{toast.sub}</div>
          </div>
          <button type="button" aria-label="Dismiss notification" onClick={() => setToast(null)} className="ml-1 -mr-3 w-11 h-11 flex-shrink-0 inline-flex items-center justify-center rounded-full text-slate-600 hover:text-slate-500 text-xs">✕</button>
        </div>
        );
      })()}
      </div>
      </div>

      <Topbar title="Machine Tracker" subtitle="Rack → Assembly → Mechanical → Electrical → Trial → Ready">
        {/* 2026-10-31 — the Report Center opens from here (no sidebar entry). */}
        {/* 2026-11-03 — one Reports menu: the four PDF reports, plus the full
            Report Center link inside it. */}
        {canView("reports") && (
          <button type="button" data-reports-menu onClick={() => { setReportsMenu(true); setReportPick((prev) => prev || String(((machineLog || []).slice().reverse()[0] || {}).id || "")); }}
                  className="h-9 px-3 rounded-lg text-[12px] font-black flex items-center gap-1.5"
                  style={{ background: "rgba(46, 80, 214,0.10)", color: "#2640B0", border: "1px solid rgba(46, 80, 214,0.35)" }}
                  title="Customer, company, on hold and pending jobs reports">
            <LeadIcon e="📄" />Reports
          </button>
        )}
        {/* Departments Called, behind a bell. Same count and same scope as the
            panel it opens; hidden for a floor login, as the panel always was. */}
        {!staffMode && (() => {
          // 2026-12-14 (owner 11:57): Admin / Super Admin always see every called department.
          const calledN = calledJobsFor({ items: pendingHandoverItems, user: currentUser, departments: scopeMine ? myDepartments : null }).length;
          return (
            <button type="button" onClick={() => setShowCalled((v) => !v)}
                    aria-label={`Departments called: ${calledN} open`}
                    title={calledN ? `${calledN} open issue${calledN === 1 ? "" : "s"} — departments called` : "No department has been called"}
                    data-mt-called-btn data-has-count={calledN > 0 ? "1" : undefined}
                    className="relative h-9 px-2.5 gap-1.5 rounded-lg inline-flex items-center justify-center text-[12px] font-bold transition-all"
                    style={{ border: "1px solid var(--border-subtle)", background: showCalled ? "rgba(220,38,38,0.08)" : "var(--surface-card)",
                             color: calledN ? "#dc2626" : "var(--text-dim)" }}>
              <PhoneCall size={16} aria-hidden="true" /><span>Called</span>
              {calledN > 0 && (
                <span data-called-badge className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-black text-white flex items-center justify-center"
                      style={{ background: "#dc2626", boxShadow: "0 0 0 2px var(--surface-card)" }}>{calledN}</span>
              )}
            </button>
          );
        })()}
        {/* Admin-only quick jump to the Department Workflow Settings tab:
            deadlines, HOLD rules, checklist templates, signature + password
            policy. Hidden from non-admin operators. */}
        {canConfigureDept(canDo) && (
          <button data-mt-settings onClick={() => onNavigate("machines_settings")}
                  title="Open Machine Tracker settings (deadlines, HOLD rules, checklists, employees)"
                  className="h-9 px-3 rounded-lg text-[12px] font-black inline-flex items-center gap-1.5 transition-all"
                  style={{ background: "rgba(46, 80, 214,0.1)", border: "1px solid rgba(46, 80, 214,0.35)", color: "#2640B0" }}>
            <LeadLabel text="⚙️ Settings" />
          </button>
        )}
      </Topbar>
      {/* Arrival alert banner (staff only) — tap to go to that machine's card. MT audit 2026-12-23 (M4, owner 11:26):
          it sits here, below the page header, so on a phone it is in the page flow and never covers the
          My work today chips (world-ui.css "MT audit batch B"); a laptop keeps it top-right (fixed). */}
      {staffMode && arrival && (
        <div className="arrival-banner" role="alert" data-arrival-banner
             data-arrival-tone={arrival.deadline ? (String(arrival.text).startsWith("⏰") ? "bad" : "wait") : "ok"}>
          <button type="button" className="arrival-banner-main" onClick={openArrival} data-arrival-open>
            <LeadLabel text={arrival.text} />
          </button>
          <button type="button" className="arrival-banner-close" aria-label="Close" onClick={() => setArrival(null)}>✕</button>
        </div>
      )}

      <div className="p-4 sm:p-6 space-y-5">
      <div className={`mtf-flow ${staffMode ? "mtf-staff" : "mtf-admin"}`} data-mtf-flow>{/* 2026-12-24 16:30 (owner, MT A to Z P1): one page order for every role (src/mt-flow.css) */}
        {/* 2026-11-06 MT UX pack — heads: calm near-limit strip, then "My work
            today" (all widths). Everyone with a department: own machines first
            on a phone. Display + the same modals as the existing buttons. */}
        {/* 2026-11-06 (worker-ease) — Today line. When "My work today" shows,
            it sits inside that panel instead (for a non-head the panel is
            phone-only, so the top line stays on wider screens). */}
        {/* 2026-12-05 (B1) — admin view: the Today numbers sit in the one
            "Today:" row below the search (with its chips), not on a second line.
            As in the chip row, a count of 0 is hidden, except the first one. */}
        {mwtData && !isDeptHead && <MyWorkToday data={mwtData} onGo={goMyWork} role={staffMode ? (isProdHead ? "prodHead" : "staff") : "admin"} />}{/* 2026-12-17 (owner 16:34): first on the page; a head gets it inside his "My work today" panel below */}
        {(!myWorkShown || !isDeptHead) && staffMode && (
          <TodayLine counts={todayStats} className={myWorkShown ? "mtx-today-wide" : ""} />
        )}
        <NearLimitStrip rows={nearRows} onDismiss={dismissNear} onOpen={openOwnCard} />
        {(isDeptHead || ownRows.length > 0) && (   /* 2026-12-26 (MT CLS 0.52 → <0.1, owner 2026-12-25 16:49): drawn with the first paint — it sits ABOVE the board, so joining one beat later pushed the whole page down */
          <MyWorkPanel renderJoined={(jm) => <TrialGroupBadge machine={jm} machineLog={machineLog} bomDefs={bomDefs} />} today={<><TodayLine counts={todayStats} omit={todayOmit} merged />{staffMode && <MtJumpChips staff machines={ownRows.length} machineSel=".wu-staff .wu-card" machineFlash={null} rack={idleReady && (isProdHead || isAssemblyFloor)} />}{mwtData && isDeptHead && <MyWorkToday embedded data={mwtData} onGo={goMyWork} role={staffMode ? (isProdHead ? "prodHead" : "staff") : "admin"} />}</>}
                       rows={ownRows} isHead={isDeptHead} depts={myDepartments} summary={ownSummaryHead} sentToday={sentToday} workListed={!!(mwtData && isDeptHead && !mwtData.empty)}
                       phoneOnly={!isDeptHead} topActs={topActs} showToggle={isDeptHead && !staffMode && showScopeSwitch}
                       allDepts={isDeptHead && !staffMode && !scopeMine} onToggle={(all) => pickScope(all ? "all" : "mine")} />
        )}

        {/* Search: type a machine name or serial number, the list shows it. */}
        {!staffMode && (
          <div className="relative" data-mt-search>
            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-[18px] pointer-events-none"><Glyph e="🔍" size={18} /></span>
            <input type="search" value={searchQ} data-mt-search-input
                   onChange={(e) => {
                     const v = e.target.value; setSearchQ(v); if (v.trim()) setMtTab("production");
                     if (v.trim()) setTimeout(() => { try { document.querySelector("[data-view-header]")?.scrollIntoView({ behavior: "smooth", block: "start" }); } catch { /* ignore */ } }, 80);
                   }}
                   placeholder="Search machine or serial no." aria-label="Search machine or serial number"
                   className="w-full rounded-2xl bg-white border-2 border-slate-300 focus:border-blue-600 outline-none pl-12 pr-12 text-[16px] font-semibold text-slate-900"
                   style={{ minHeight: 52 }} />
            {searchQ && (
              <button type="button" aria-label="Clear search" onClick={() => setSearchQ("")}
                      className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-slate-100 text-slate-600 font-black">✕</button>
            )}
          </div>
        )}

        {/* 2026-11-03 — admin "Today" line: the day in one sentence, from the
            same lists the count boxes use. Each chip applies that box's filter. */}
        {!staffMode && (() => {
          const parts = [
            { key: "late",          tab: "production", icon: "🔴", n: lateNow.length,       word: "late",              color: "#b91c1c", bg: "rgba(239,68,68,0.08)",  bd: "rgba(239,68,68,0.40)" },
            { key: "pendingAccept", tab: "transfer",   icon: "🟠", n: pendingAccept.length, word: "waiting to accept", color: "#b45309", bg: "rgba(217,119,6,0.08)",  bd: "rgba(217,119,6,0.40)" },
            { key: "completed",     tab: "production", icon: "🟢", n: completed.length,     word: "ready",             color: "#15803d", bg: "rgba(21,128,61,0.08)",  bd: "rgba(21,128,61,0.35)" },
          ].filter((x) => x.n > 0);
          return (
            <div className="mt-today flex items-center gap-2 flex-wrap" data-mt-today>
              <span className="text-[16px] font-black mr-1" style={{ color: "var(--text-strong)" }}>Today:</span>
              {/* hunt A1 (2026-12-25): "late" is left out of this line while the tappable "● N late" chip below shows it (display only) */}
              {(!myWorkShown || !isDeptHead) && (
                <TodayLine counts={todayStats} omit={["sent", "late", "held"].filter((k) => !(todayStats && todayStats[k]) || (k === "late" && lateNow.length > 0))} className={`mt-today-stats${myWorkShown ? " mtx-today-wide" : ""}`} />
              )}
              {parts.length === 0 && (
                <span className="text-[16px] font-black" style={{ color: "#15803d" }} data-mt-today-ok><LeadIcon e="✅" />All machines on time</span>
              )}
              {isClosedDay(nowTick) && (
                <span data-mt-closed-day className="min-h-[36px] px-3 rounded-full text-[13px] font-bold inline-flex items-center gap-1.5"
                      style={{ background: "rgba(99,102,241,0.08)", color: "#4338ca", border: "1px solid rgba(99,102,241,0.30)" }}>
                  ⏸ Closed day — all timers paused
                </span>
              )}
              {parts.map((x) => {
                const isOn = !searchText && mtTab === x.tab && filter === x.key;
                return (
                  <button key={x.key} type="button" data-mt-today-chip={x.key} aria-pressed={isOn}
                          onClick={() => {
                            setSearchQ(""); setMtTab(x.tab); setFilter(x.key);
                            setTimeout(() => { try { document.querySelector("[data-view-header]")?.scrollIntoView({ behavior: "smooth", block: "start" }); } catch { /* ignore */ } }, 80);
                          }}
                          className="min-h-[44px] px-4 rounded-full text-[15px] font-bold inline-flex items-center gap-1.5 transition-all active:scale-[0.97]"
                          style={{ background: x.bg, color: x.color, border: `${isOn ? 2 : 1}px solid ${isOn ? x.color : x.bd}` }}>
                    <Glyph e={x.icon} />
                    <span className="tabular-nums">{x.n}</span> {x.word}
                  </button>
                );
              })}
              <MtJumpChips machines={mtTab !== "pending" ? tabList.length : null} rack={idleReady && mtTab === "production"} />{/* 2026-12-17 (owner 14:04): jump to the list / rack — the sections keep their order */}
            </div>
          );
        })()}
        {showPartsBlocking && <PartsBlockingPanel jobs={pendingHandoverItems} pendingLog={pendingLog} machines={machineLog} items={items} owedPartLines={owedPartLines} picked={partPick && partPick.code}
          onPick={(g) => { if (!g) { setPartPick(null); if (filter === "partWait") setFilter("all"); return; } setPartPick({ code: g.code, name: g.name, ids: g.machines.map((m) => String(m.id)) });
            if (staffMode) { openOwnCard(g.machines[0]); return; }
            setSearchQ(""); setMtTab("production"); setFilter("partWait");
            setTimeout(() => { try { document.querySelector("[data-view-header]")?.scrollIntoView({ behavior: "smooth", block: "start" }); } catch { /* ignore */ } }, 80); }} />}{/* 2026-12-18 (owner 11:14, item 7): which part matters most */}

        {/* 2026-12-31 15:08 (owner): "What to do now" — Admin / Production Head; the same lists + the same openers / gates as Needs action below (display only, own chunk) */}
        {(!staffMode || isProdHead) && <DeferredBoard stamp={boardStamp} render={() => (<AdminPreview users={allUsers} rowsInput={{ active, completed, lateNow, onHold, pendingAccept, onRackMachines, pendingItems: pendingHandoverItems, machineHandover, isDispatched, deptOf: ownerOf }} noData={!dataReady} acts={{
          release: (m) => setHoldModal({ machine: m, release: true, reason: "", busy: false, error: "" }),
          canRelease: (m) => canReleaseMachine(m),
          accept: (h) => openAcceptModal(h),   // the open Accept sheet's backdrop covers this row, so no double open
          canAccept: (h, m) => !!h && h.status === "pending" && !m.holdActive && canAcceptHandover(canDo, h.toDepartment) && !!onAcceptHandover,
          finish: (m) => openFinishModal(m),
          canFinish: (m) => { const nx = nextDepartment(m.currentDepartment || m.stage); return !!nx && !m.pendingHandoverId && !m.holdActive && canFinishTransfer(canDo) && !!onFinishTransfer && !(m.trialGroupId && nx === "Ready"); },
          jobs: (m) => setJobsSheet(m.id),
          canDispatch: (m) => mayDispatch(m, dispatchApi),
          dispatch: (m) => openDispatchSheet(m),
          openCard: (m) => {
            const go = () => { const el = document.querySelector(`.mt-list-card[data-mt-mid="${m.id}"], [data-mt-group] [data-mt-mid="${m.id}"]`) || document.querySelector(`[data-mt-mid="${m.id}"]`);
              if (!el) return false; el.scrollIntoView({ behavior: window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
              el.classList.add("mt-arrive"); setTimeout(() => el.classList.remove("mt-arrive"), 1400); return true; };
            if (go()) return;
            setSearchQ(""); setMtTab("production");
            if (m.status === "completed") { setDeptPick(ALL_DEPTS); setFilter("completed"); } else { setFilter("active"); setDeptPick(ownerOf(m) || m.currentDepartment || m.stage); }   /* 2026-12-31 (rule 53): the card sits under its owner department */
            setTimeout(go, 160);
          },
        }} />
        )} />}
        {/* ── BOM Outward (2026-10-30) ──
            The Outward page's own BOM section, embedded: issuing here and
            issuing from Outward are the same component and the same code. */}
        {bomSection && (
          // No overflow-hidden: it clipped the BOM ⋮ menu. no-lift: this card
          // holds the BOM popups (serial, drawer, delete) — a hover transform
          // here re-anchors them to the card and they flicker. See index.css.
          <div className="section-card no-lift" id="mt-bom-section">
            <button type="button" onClick={toggleBom} aria-expanded={bomOpen}
                    className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left">
              <span className="text-[13px] font-bold" style={{ color: "var(--text-strong)" }}>Issue a BOM</span>
              <span className="text-[11px] font-semibold" style={{ color: "var(--text-dim)" }}>{bomOpen ? "Hide ▲" : "Show ▼"}</span>
            </button>
            {/* 2026-12-23 (MT audit M10): bomSection is the lazy Outward page. Its first draw suspended to the
                page-level boundary, which hid the WHOLE Machine Tracker (display:none), re-showed it and replayed
                every layout effect (card entrance, header measure): ~300 ms per tap at 4x CPU. A local boundary
                keeps the wait inside this card. Same component, same props. */}
            {bomOpen && <div className="px-4 pb-4"><React.Suspense fallback={<div data-bom-loading role="status" className="text-[13px] py-3" style={{ color: "var(--text-dim)" }}>Loading BOMs…</div>}>{bomSection}</React.Suspense></div>}
          </div>
        )}

        {/* ── Department-wise staff dashboard (2026-11-01) ──
            Everyone who is not an admin works from this compact view instead of
            the factory tracker: their own departments, the machines waiting
            on them, their open jobs, and only the actions their role allows.
            Every button opens the same modal the admin tracker opens
            (openAcceptModal / openFinishModal / openDuringWorkModal /
            setRaiseModal / setJobsDrawer / setJobAction) — the handlers,
            signatures and checklists are untouched. No machine history,
            ratings or reports: those stay admin-only. */}
        {/* 2026-11-05 (fast tap) — the department board renders one beat
            after the tap (DeferredBoard): a sheet opens / closes / a toast
            shows in the tap's own frame, then the cards catch up in a
            background render that never blocks the next frame. Same JSX,
            same handlers, same data. */}
        {staffMode && <DeferredBoard stamp={boardStamp} render={() => {
          // World UI (2026-11-04): one button anatomy, tone by meaning (classes in world-ui.css).
          const btn = "min-h-[48px] w-full sm:w-auto text-[15px] wu-btn";
          const canAccept  = canAcceptHandover(canDo) && !!onAcceptHandover;
          const canFinish  = canFinishTransfer(canDo) && !!onFinishTransfer;
          const canJobs    = canFinishTransfer(canDo);
          const canReport  = !!onRaisePendingItem && canDo("machines", "accept");
          const machineOf  = (h) => (machineLog || []).find((m) => sameId(m.id, h.machineId)) || null;
          const titleOf    = (m, h) => `${(m && m.bomKey) || (h && h.bomKey) || "Machine"}${(m && m.serialNo) || (h && h.serialNo) ? ` · S/N ${(m && m.serialNo) || h.serialNo}` : ""}`;
          const openJobsOf = (m) => (pendingHandoverItems || []).filter((p) => sameId(p.machineId, m.id) && pendingItemIsOpen(p));
          const toAccept   = askableHandovers.filter((h) => myDepartments.includes(h.toDepartment));
          // 2026-11-03 — the receiving department takes the machine off the
          // rack itself: release + Accept (people, signature, checklist) in one go.
          const rackForMe  = (handovers || []).filter((h) => h.status === "pending" && isAwaitingRelease(h) && myDepartments.includes(h.toDepartment));
          const canTakeFromRack = canReleaseFromRack && !!onReleaseHandover;
          const rackReceiver = myDepartments.some((d) => isRackReleaseHop("Assembly", d));   // 2027-01-01 (owner 11:35): Mechanical gets the Rack tile + rack view
          const sentOn     = startedAll.filter((m) => { if (m.status === "completed") return false; const h = machineHandover(m); return h && myDepartments.includes(h.fromDepartment) && !myDepartments.includes(h.toDepartment); });
          // 2026-12-14 (owner 11:57): also the departments this login heads (Settings → Department heads).
          const myJobs     = calledJobsFor({ items: pendingHandoverItems, user: currentUser, departments: [...myDepartments, ...headDepartments] });
          const awaitingRelease = startedAll.filter((m) => { const h = machineHandover(m); return !!(h && isAwaitingRelease(h)); });
          // Section / Empty / Card: module-level (StaffSection, StaffEmpty, StaffCard above).
          const Section = StaffSection;
          const Empty = dataReady ? StaffEmpty : MtLoadingCards;   // MT bugs B fix 1: no "nothing here" before the data has loaded
          const Card  = StaffCard;
          // Where the machine is on the line (display only — read from its stage).
          const LINE = ["Assembly", "Mechanical", "Electrical", "Trial", "Ready"];
          const stageLine = (stage) => {
            const at = LINE.indexOf(stage);
            if (at < 0) return null;
            return (
              <div className="wu-line" data-wu-stages aria-label={`Stage: ${stage}`}>
                {LINE.map((d, i) => <span key={d} className={i < at ? "is-done" : i === at ? "is-now" : ""} title={d} />)}
                <em>Step {at + 1} of {LINE.length}</em>
              </div>
            );
          };
          // 2026-11-03 — "▶ 🎤 2": the machine has voice notes; tap plays the latest.
          const voiceBadge = (m) => {
            const vs = m ? voiceNotesFor(attachments, m.id) : [];
            if (!vs.length) return null;
            return <span data-staff-voice={m.id} className="inline-flex" title="Play the latest voice note"><VoicePlayButton attachment={vs[0]} label={`🎤 ${vs.length}`} /></span>;
          };
          // 2026-11-04 (MT audit) — a manual ON HOLD shows here exactly as on
          // the admin card: red badge with the reason, no Finish / Accept /
          // Take (the handlers refuse them anyway), and the same Hold /
          // Release button for the same permission.
          const canHoldM = canHoldAny;
          const holdBadge = (m) => (m && m.holdActive) ? (<>
            <div data-staff-hold-badge={m.id} className="wu-hold-badge" style={{ flexWrap: "wrap" }}>
              <LeadIcon e="⏸" />ON HOLD{m.holdReason ? ` · ${m.holdReason}` : ""}<HoldMetaLine hold={holdInfo(m, allUsers)} mid={m.id} />{/* 2026-12-14 (owner 11:54): + department, who, since */}
            </div>{canReleaseMachine(m) && <PartArrivedHoldLine machine={m} items={items} jobs={pendingHandoverItems} pendingLog={pendingLog} machines={machineLog} big onRelease={() => setHoldModal({ machine: m, release: true, reason: "", chip: "", busy: false, error: "" })} />}{/* 2026-12-17 (owner 16:26): part here → offer the existing Release sheet */}
          </>) : null;
          const remarksOf = (m) => (m ? machineRemarks({ machine: m, items: pendingHandoverItems, checklistResponses }) : []);
          // 2026-11-06 MT UX pack — a held machine's ONE next step is Resume
          // (same Release ON HOLD modal); putting on hold is a quiet secondary.
          const holdBtn = (m) => (m && m.holdActive ? canReleaseMachine(m) : (canHoldM && canHoldMachine(m))) ? (m.holdActive ? (
            <NextStepButton step={{ kind: "resume", label: "Release hold" }} data-staff-release-hold={m.id} title="Release ON HOLD"
                            onClick={() => setHoldModal({ machine: m, release: true, reason: "", chip: "", busy: false, error: "" })} />
          ) : (
            <button data-needs-net type="button" className="mtx-sec" data-staff-hold={m.id}
                    onClick={() => setHoldModal({ machine: m, release: false, reason: "", chip: "", busy: false, error: "" })}>
              Put on hold
            </button>
          )) : null;
          const heldNote = (m, what) => (
            <div data-staff-held={m.id} className="wu-held">
              <LeadIcon e="⏸" />On hold — release the hold to {what}
            </div>
          );
          // Migration 061 — the BOM's machine photo (64px) at the left of the
          // card's title block, so workers recognise the machine at a glance.
          // World UI: picture first on every card; a machine without a BOM photo
          // gets a quiet machine tile so all cards line up the same way.
          const withPhoto  = (m, h, body, ring) => {
            const url = (bomDefs || {})[(m && m.bomKey) || (h && h.bomKey)]?.photoUrl;
            return (
              <div className="wu-card-top">
                <Machine3DButton machine={m || h} photoUrl={url}>{(badge) => (
                  <TimeRing timer={ring} held={!!(m && m.holdActive)} mid={m && m.id}><BomPhotoThumb url={url} size={64} className="wu-photo"
                               fallback={<span className="wu-photo wu-photo-ph" aria-hidden="true"><Wrench size={24} strokeWidth={1.7} /></span>} />{badge}</TimeRing>
                )}</Machine3DButton>
                <div className="min-w-0 flex-1">{body}</div>
              </div>
            );
          };
          // Route: Rack → Accept → Work → Send, with counts. Tap a step to jump to it.
          const route = [
            { key: "rack",   label: "Rack",   n: rackForMe.length,  sec: "On the rack for you" },
            { key: "accept", label: "Accept", n: toAccept.filter((h) => !adminOnlyAccept(h)).length, sec: "To accept" },   // 2026-12-24 (leftover D): not a hand-over only an admin may accept
            { key: "work",   label: "Work",   n: myWorking.length,  sec: "In your department" },
            { key: "send",   label: "Send",   n: sentOn.filter((m) => !isAwaitingRelease(machineHandover(m))).length, sec: "Sent on" },   // 2027-01-01 (owner 12:08): a machine put back on the rack is not "sent"
          ];
          const canActOn = { rack: (canTakeFromRack && canAccept) || rackForMe.some(deptTake.mayTake), accept: canAccept, work: true };   // 2027-01-01 (owner 09:43): the department takes from the rack itself
          const nowStep = (route.find((r) => r.key !== "send" && r.n > 0 && canActOn[r.key]) || route.find((r) => r.n > 0) || route[3]).key;
          const goStep = (sec) => { try { document.querySelector(`[data-staff-section='${sec}']`)?.scrollIntoView({ behavior: "smooth", block: "start" }); } catch { /* ignore */ } };
          // No department: say so and show nothing else. A Store Manager still
          // keeps the BOM section above when the role may issue a BOM.
          if (isStoreDesk) return <StoreDeskView machineLog={machineLog} handovers={handovers} jobs={pendingHandoverItems} items={items} onIssue={onIssuePendingPart} users={allUsers} onReceive={onReceivePendingItem} canDo={canDo} onToast={showToast} onOpenPending={canView("pending") ? () => onNavigate("pending") : null} currentUser={currentUser} isLate={todayLate} timerOf={deptTimerOf} SerialsButton={MachineSerialsButton} serialData={{ outwardLog, auditLog, items, pendingItems: pendingHandoverItems, allUsers, machineLog }} onCorrectSerial={onCorrectCriticalSerial} onAddSerial={onAddCriticalSerial} canAddPending={dbUnscopedBy(canDo)} onAddPending={onRaisePendingItem ? (m, o = {}) => { setRaiseModal({ machine: m, from: "Stores", viaStore: !!o.viaStore }); setRaiseText(""); setRaiseDept(""); setRaiseErr(""); setRaisePart(emptyPendingJob()); } : null} />;   // 2027-01-01 (owner 09:54): store desk Work to complete + department dashboard (StoreDeskMore.jsx)
          if (!isProdHead && !hasDepartments) {
            return (
              <div className="rounded-2xl p-8 text-center" data-staff-no-dept
                   style={{ background: "rgba(245,158,11,0.06)", border: "1px solid rgba(245,158,11,0.4)" }}>
                <div className="text-[16px] font-black" style={{ color: "#b45309" }}>No department assigned yet — ask your admin</div>
                <div className="text-[13px] text-slate-600 mt-1.5 max-w-md mx-auto">
                  Your machines appear here once an admin sets your department in User Management.
                </div>
              </div>
            );
          }
          return (
            <div className="wu-staff" data-now-step={!isProdHead && hasDepartments ? nowStep : undefined} data-staff-dashboard>{/* 2026-12-25 10:37 (owner, "same as the video"): the first card of the step to do now is the phone's "Next job" hero (src/mt-flow.css) */}
              {/* World UI header: who I am, the route with counts, My Dashboard. */}
              <div className="wu-staff-hero" data-staff-hero>
                <div className="wu-hero-row">
                  {currentUser?.fullName && <span className="mtf-ava" aria-hidden="true">{String(currentUser.fullName).trim().charAt(0).toUpperCase()}</span>}
                  <div className="min-w-0 flex-1">
                    <span className="wu-hero-k">
                      {isProdHead ? "Production Head" : `Your department${myDepartments.length === 1 ? "" : "s"}:`}
                    </span>
                    <span className="wu-hero-dept">
                      {isProdHead ? <><StageIcon stage="Rack" size={16} />Rack release</> : myDepartments.map((d, i) => <React.Fragment key={`${d}-${i}`}>{i ? ", " : ""}<span className="whitespace-nowrap"><StageIcon stage={d} size={16} />{d}</span></React.Fragment>)}
                    </span>
                    {currentUser?.fullName && <span className="wu-hero-name">{currentUser.fullName}</span>}
                  </div>
                  {!isProdHead && (
                    <button type="button" data-arrival-toggle aria-pressed={arrivalOn} onClick={toggleArrival}
                            aria-label={arrivalOn ? "Arrival alert on — tap to turn off" : "Arrival alert off — tap to turn on"}
                            title={arrivalOn ? "Alert sound ON" : "Alert sound OFF"}
                            className={`wu-alert${arrivalOn ? " is-on" : ""}`}>
                      <LeadLabel text={arrivalOn ? "🔔 On" : "🔕 Off"} />
                    </button>
                  )}
                </div>
                {!isProdHead && hasDepartments && <DeptTilesLazy working={myWorking} toAccept={toAccept.filter((h) => !adminOnlyAccept(h))} sentOn={sentOn.filter((m) => !isAwaitingRelease(machineHandover(m)))} rack={rackForMe} machineOf={machineOf} isLate={acceptLateNow} rackTile={rackReceiver} />}{/* 2026-12-31 11:32 (owner): On hold · Working · Sent by me (+ To accept / On rack) — tap shows only those machines; phone only */}
                {!isProdHead && hasDepartments && (
                  <nav className="wu-route" aria-label="Your work, step by step" data-staff-route>
                    {route.map((r, i) => (
                      <React.Fragment key={r.key}>
                        {i > 0 && <span className="wu-route-sep" aria-hidden="true" />}
                        <button type="button" data-staff-route-step={r.key} onClick={() => goStep(r.sec)}
                                className={`wu-step${r.key === nowStep ? " is-now" : ""}${r.n ? " has" : ""}`}
                                aria-current={r.key === nowStep ? "step" : undefined}>
                          <span className="wu-step-n tabular-nums"><Count value={r.n} /></span>
                          <span className="wu-step-l">{r.label}</span>
                        </button>
                      </React.Fragment>
                    ))}
                  </nav>
                )}
                {/* My Dashboard — opens the read-only scorecard for my departments */}
                {!isProdHead && hasDepartments && (
                  <button type="button" data-my-dashboard-open onClick={() => setMyDashOpen(true)} className="wu-mydash">
                    <LeadIcon e="📊" />My Dashboard
                  </button>
                )}
              </div>

              {/* 2026-12-23 (MT audit M7) — a Ready department login landed on an
                  empty page: Ready machines are "completed", so they are never in
                  "In your department". It now lists the machines waiting in Ready
                  (only machines in Ready, only for a login of the Ready department —
                  the rows the database already lets it read), each with the existing
                  Dispatch button (shown only with machines.dispatch). A login that may
                  dispatch already gets "Ready to dispatch" below, so it is not listed twice. */}
              {!isProdHead && myDepartments.includes("Ready") && !(dispatchApi && dispatchApi.onDispatch && canDo("machines", "dispatch")) && (() => {
                const inReady = (machineLog || []).filter((m) => m && m.status === "completed" && !isDispatched(m) && (m.currentDepartment || m.stage) === "Ready");
                return (
                  <div data-staff-ready-list>
                    <Section title="Ready machines" count={inReady.length} hint="finished — waiting to be dispatched">
                      {inReady.length === 0 && <Empty text="No machine is waiting in Ready." />}
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                        {inReady.map((m) => (
                          <Card key={m.id} mid={m.id}>
                            {withPhoto(m, null, <div data-staff-ready-row={m.id}>
                              <div className="wu-title">{titleOf(m, null)}</div>
                              <div className="wu-meta">{m.bomLabel || ""}{m.completedDate ? ` · Ready ${displayDay(m.completedDate)}` : ""}</div>
                              {stageLine("Ready")}
                            </div>)}
                            <DispatchButton machine={m} api={dispatchApi} />
                          </Card>
                        ))}
                      </div>
                    </Section>
                  </div>
                );
              })()}

              {/* Production Head: machines assembled on the rack, waiting to be sent on */}
              {isProdHead && (
                <Section title="Awaiting release from rack" count={awaitingRelease.length} hint="assembled — send to the next department">
                  {awaitingRelease.length === 0 && <Empty text="Nothing is waiting on the rack." />}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    {awaitingRelease.map((m) => <SafeBoundary key={m.id} name="staff-awaiting-card" label="this machine card" render={() => {
                      const h = machineHandover(m);
                      return (
                        <Card key={m.id} mid={m.id}>
                          {withPhoto(m, h, <div>
                            <div className="wu-title">{titleOf(m, h)}</div>
                            <div className="wu-meta">
                              {m.bomLabel || ""}{m.rackSlot ? ` · ${slotLabel(m.rackSlot)}` : " · on the rack"} · to <span className="whitespace-nowrap"><StageIcon stage={h.toDepartment} />{h.toDepartment}</span>
                            </div>
                          </div>)}
                          {/* The release itself happens only in the Rack View
                              (details panel / crate face — same handler, same
                              gate). This opens that machine's rack panel. */}
                          {canReleaseFromRack && onReleaseHandover && (
                            <button type="button" data-staff-release={h.id} className={`${btn} wu-rack`}
                                    onClick={() => {
                                      if (m.rackSlot) { setRackPanel(m.rackSlot); return; }
                                      try { document.querySelector(".rack-shelf")?.scrollIntoView({ behavior: "smooth", block: "start" }); } catch {}
                                    }}>
                              → Send to {h.toDepartment}
                            </button>
                          )}
                        </Card>
                      );
                    }} />)}
                  </div>
                </Section>
              )}

              {/* On the rack for my department: take it myself */}
              {/* 2027-01-01 (owner 11:35 / 12:13): the rack list is gone — Mechanical's rack is the Production Rack View below (Rack tile on a phone) */}

              {isAssemblyFloor && <RackJumpLazy log={machineLog} pend={pendingForMachine} held={holdBlockMsg} ready={dataReady} />}{/* 2027-01-01 (owner 11:05): no Start assembly cards here — one Go to rack line; Start assembly is on the crate */}
              {/* To accept */}
              {!isProdHead && (
                <Section title="To accept" count={toAccept.length} hint="handed to your department">
                  {toAccept.length === 0 && <Empty text="No machine is waiting for you to accept." />}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    {toAccept.map((h) => {
                      const m = machineOf(h);
                      const late = acceptLateNow(h);
                      const waited = handoverClockStart(h) ? formatDuration(acceptTiming(h, nowTick, undefined, machineOfHandover(h)).minutes) : "";   // working minutes (review #4)
                      return (
                        <Card key={h.id} tone={late ? "bad" : "wait"} mid={(m && m.id) || h.machineId}>
                          <DeptCardHeadLazy kind="accept" held={!!(m && m.holdActive)} lateAccept={late} mid={(m && m.id) || h.machineId} />{/* 2026-12-31 (owner 11:32): big icon + one word, phone only */}
                          {withPhoto(m, h, <div>
                            <div className="wu-title">{titleOf(m, h)}</div>
                            <div className="wu-meta">
                              {m?.bomLabel ? `${m.bomLabel} · ` : ""}from <span className="whitespace-nowrap"><StageIcon stage={h.fromDepartment} />{fromDeptWord(h)}</span>{waited ? ` · waiting ${waited}` : ""}
                            </div><RackBadgeLazy m={m} h={h} row />
                            {stageLine(h.toDepartment)}
                            {late && <div className="wu-note wu-note-bad"><LeadIcon e="🚦" />ON HOLD — accept deadline passed</div>}
                            {holdBadge(m)}
                            <RemarksNote remarks={remarksOf(m)} mid={m && m.id} onMore={m ? () => setJobsSheet(m.id) : null} />
                            {voiceBadge(m) && <div className="mt-2">{voiceBadge(m)}</div>}
                            <FinishPhotoThumb attachments={attachments} handover={h} />{/* 2026-12-18 (owner item 4) */}
                          </div>)}
                          {canAccept && m && m.holdActive && heldNote(m, "accept it")}
                          {m && m.holdActive && holdBtn(m)}
                          {canAccept && !canAcceptHandover(canDo, h.toDepartment) && <div className="wu-note" data-ready-accept-admin={h.id}><LeadIcon e="🔒" />Only an admin can accept into Ready</div>}{canAccept && canAcceptHandover(canDo, h.toDepartment) && !(m && m.holdActive) && (
                            <NextStepButton data-needs-net step={{ kind: "accept", label: `Accept into ${h.toDepartment}` }} data-staff-accept={h.id}
                                            disabled={!!acceptModal} onClick={() => { if (!acceptModal) openAcceptModal(h); }} />
                          )}
                          {m && <DeptRemarksLazy mid={m.id} hold={holdInfo(m, allUsers)} jobs={openJobsOf(m)} remarks={remarksOf(m)} users={allUsers} now={nowTick} fmt={formatDuration} onOpen={() => setJobsSheet(m.id)} />}{/* 2026-12-31 (owner 11:32): Remarks / Problems in plain words, phone only */}
                        </Card>
                      );
                    }).reduce(joinedCardReducer(joinedAcceptList(toAccept, machineOf)), []).map(joinedCardElement({ bomDefs }))}{/* 2027-01-01 (owner 13:13): a joined set is ONE card in To accept; each member keeps its own Accept */}
                  </div>
                </Section>
              )}

              {/* In your department */}
              {!isProdHead && (
                <Section title="In your department" count={myWorking.length} hint="machines you are working on">
                  {myWorking.length === 0 && <Empty text="No machine is in your department right now." />}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    {myWorking.map((m) => <SafeBoundary key={m.id} name="staff-working-card" label="this machine card" render={() => {
                      const dept   = m.currentDepartment || m.stage;
                      const next   = nextDepartment(dept);
                      const { target, t, level, leftMinutes } = deptTimerOf(m);
                      const jobs   = openJobsOf(m);
                      const during = !!onSubmitDuringWorkChecklist && !!pickTemplate(checklistTemplates, m.bomKey, dept, "during_work");
                      const step   = stepForWorking(m);
                      const grpHide = memberHidesReadyFinish(mergedGroupOf(myWorking, m), next);   // 2026-12-31 (owner 16:56): a joined set has ONE Finish → Ready (JoinedGroupCard)
                      return (
                        <Card key={m.id} mid={m.id}>
                          <DeptCardHeadLazy kind="work" held={!!m.holdActive} overrun={!!(t && t.isOverrun)} mid={m.id} />{/* 2026-12-31 (owner 11:32): big icon + one word, phone only */}
                          {withPhoto(m, null, <div>
                            <div className="wu-title">{titleOf(m)}</div>
                            <div className="wu-meta">{m.bomLabel || ""}{m.bomLabel ? " · " : ""}in <span className="whitespace-nowrap"><StageIcon stage={dept} />{dept}</span><RackBadgeLazy m={m} inline /></div>{/* 2026-12-31 (owner 16:56): Rack <slot> / Direct — no rack on the meta line (no extra row: the main button stays in the first screen) */}
                            {stageLine(dept)}
                            <div className="flex items-center gap-2 flex-wrap mt-2">
                              {t && (
                                <span className={`wu-timer ${t.isOverrun ? "is-bad" : level === 80 ? "is-wait" : "is-ok"}`} data-staff-timer={m.id} data-timer-level={level}
                                      title={`⏱ ${formatDuration(t.actualMinutes)}${target ? ` / ${formatDuration(target)}` : ""}`}>
                                  <LeadLabel text={t.isOverrun ? `⏰ Late by ${formatDuration(t.overrunMinutes)}`
                                    : level === 80 ? `⏳ ${formatDuration(leftMinutes)} left`
                                    : `⏱ ${formatDuration(t.actualMinutes)}${target ? ` / ${formatDuration(target)}` : ""}`} />
                                </span>
                              )}
                              {/* 2026-12-17 10:56 (owner, review item 4): one Jobs row — Mark jobs done · N (drawer) + View pending (N) (sheet) */}
                              <div className="mt-jobs-row is-staff" data-staff-jobs-row={m.id} data-jobs-open={jobs.length}>
                                <span className="mt-jobs-label">Jobs</span>
                              {jobs.length > 0 && (
                                <button type="button" data-staff-jobs={m.id} onClick={() => setJobsDrawer(m.id)} className="wu-chip wu-chip-bad">
                                  <ClipboardList size={16} aria-hidden="true" />Mark jobs done · {jobs.length}{/* 2026-12-17 14:04 (owner, batch 3 B): no ✅ while jobs are open */}
                                </button>
                              )}
                              <PendingJobsButton machine={m} count={jobs.length} hold={!!m.holdActive} onOpen={() => setJobsSheet(m.id)} />
                              </div>
                              {voiceBadge(m)}
                            </div>
                            {holdBadge(m)}
                            <RemarksNote remarks={remarksOf(m)} mid={m.id} onMore={() => setJobsSheet(m.id)} />
                          </div>, { target, t, level })}
                          {/* 2026-11-06 MT UX pack — ONE next step (Fill checklist →
                              Finish → next dept; Resume when held), every other
                              action a smaller secondary below it. Same modals. */}
                          <div className="mtx-actions" data-staff-actions={m.id}>
                            {next && canFinish && m.holdActive && heldNote(m, "finish it")}
                            {m.holdActive && holdBtn(m)}
                            {!m.holdActive && step && step.kind === "checklist" && (
                              <NextStepButton step={step} data-staff-during={m.id} onClick={() => openDuringWorkModal(m)} />
                            )}
                            {!m.holdActive && step && step.kind === "finish" && !grpHide && (
                              <NextStepButton data-needs-net step={step} data-staff-finish={m.id} onClick={() => openFinishModal(m)} />
                            )}
                            <div className="mtx-sec-row">
                              {next && canFinish && !m.holdActive && !grpHide && (!step || step.kind !== "finish") && (
                                <button data-needs-net type="button" data-staff-finish={m.id} className="mtx-sec" onClick={() => openFinishModal(m)}>
                                  {rackBackLabel(m) || <>Finish → {next}</>}
                                </button>
                              )}
                              {during && (!step || step.kind !== "checklist") && (
                                <button type="button" data-staff-during={m.id} className="mtx-sec mt-checklist-btn disabled:opacity-50 disabled:cursor-not-allowed" onClick={() => openDuringWorkModal(m)} disabled={!!holdBlockMsg(m)} title={holdBlockMsg(m) || undefined} data-hold-blocked={holdBlockMsg(m) ? "checklist" : undefined}>
                                  <ClipboardList size={16} aria-hidden="true" />{checklistLabel(checklistLeftOf(m))}{/* 2026-12-17 14:04 (owner, batch 3 item 4): one name for every role */}<CkProgress p={checklistProgressFor(duringTemplateOf(m), checklistResponses, m)} />
                                </button>
                              )}
                              {canReport && (
                                <button type="button" data-staff-issue={m.id} className="mtx-sec mtx-sec-bad disabled:opacity-50 disabled:cursor-not-allowed" disabled={!!holdBlockMsg(m)} title={holdBlockMsg(m) || undefined} data-hold-blocked={holdBlockMsg(m) ? "issue" : undefined}
                                        onClick={() => { setRaiseModal({ machine: m }); setRaiseText(""); setRaiseDept(""); setRaiseErr(""); setRaisePart(emptyPendingJob()); }}>
                                  Report Issue
                                </button>
                              )}
                              {m.trialCertificate && canFinish && onUpdateTrialCertificate && (
                                <button type="button" className="mtx-sec disabled:opacity-50 disabled:cursor-not-allowed"
                                        disabled={!!holdBlockMsg(m)} title={holdBlockMsg(m) || undefined} data-hold-blocked={holdBlockMsg(m) ? "cert" : undefined}
                                        onClick={() => setTrialCertModal({ machine: m, editOnly: true })}>
                                  Certificate
                                </button>
                              )}
                              {!m.holdActive && holdBtn(m)}<TrialGroupControls machine={m} machineLog={machineLog} api={trialGroupApi} />
                            </div>
                          </div>
                          <DeptRemarksLazy mid={m.id} hold={holdInfo(m, allUsers)} jobs={jobs} remarks={remarksOf(m)} users={allUsers} now={nowTick} fmt={formatDuration} onOpen={() => setJobsSheet(m.id)} />{/* 2026-12-31 (owner 11:32): Remarks / Problems in plain words, phone only */}
                        </Card>
                      );
                    }} />).reduce(joinedCardReducer(myWorking), []).map(joinedCardElement({ bomDefs, canFinish, onFinishReady: openFinishModal }))}{/* 2026-12-31 (owner 16:56): a joined set is ONE card for the Trial login too */}
                  </div>
                </Section>
              )}

              {/* Sent on — read-only, so the department knows its transfer went through */}
              {!isProdHead && sentOn.length > 0 && (
                <Section title="Sent on" count={sentOn.length} hint="waiting for the next department to accept">
                  <div className="flex flex-col gap-2">
                    {sentOn.map((m) => { const h = machineHandover(m);
                      // 2026-11-03 — Sender Undo: the button shows itself only for the
                      // sender, within 5 min, while not yet accepted (senderUndoState).
                      return (
                      <div key={m.id} data-sent-on={m.id} data-mt-mid={m.id} className="wu-sent">
                        <div className="flex-1 min-w-0">
                          <span className="font-black">{titleOf(m, h)}</span> <span style={{ color: "var(--text-dim)" }}>{sentOnText(m, h, isAwaitingRelease(h))}</span>
                        </div>
                        {canFinish && onPullBackHandover && (
                          <SenderUndoButton handover={h} user={currentUser} heldMsg={holdBlockMsg(m)} onUndo={(ho) => setUndoAsk({ handover: ho, busy: false })} />
                        )}
                      </div>
                    ); })}
                  </div>
                </Section>
              )}

              {/* Pending jobs for your department */}
              {(!isProdHead || isDeptHead) && (
                <Section title="Pending jobs for your department" count={myJobs.length} hint="parts and work still open — never blocks a transfer, except Trial → Ready (Ready needs every job closed)">
                  {myJobs.length === 0 && <Empty text="No open job for your department." />}
                  <div className="flex flex-col gap-2">
                    {myJobs.map((p) => {
                      const m = (machineLog || []).find((x) => sameId(x.id, p.machineId)) || null;
                      const stage = pendingItemStage(p);
                      return (
                        <div key={p.id} className="mt-card no-lift wu-card wu-job" data-staff-job={p.id}>
                          <div>
                            <div className="wu-title wu-title-sm">{p.description}</div>
                            <div className="wu-meta">
                              {m ? `${m.bomKey}${m.serialNo ? ` · S/N ${m.serialNo}` : ""}` : "Machine"}
                              {(p.itemCode || p.itemName) ? ` · part ${p.itemCode || p.itemName}${p.qty != null ? ` × ${p.qty}` : ""}` : ""}
                              {p.critical ? " · CRITICAL" : ""}
                              {stage === "received" ? " · part received, finish the work" : ""}
                              {stage === "partial" ? ` · ${p.qty != null ? `${p.receivedQty} of ${p.qty}` : p.receivedQty} received · ${pendingItemRemaining(p) ?? 0} still pending` : ""}
                            </div>
                            <div className="wu-meta" data-job-by>{jobByLine(p, { users: allUsers, withMachine: false })}</div>
                          </div>
                          {canJobs && (
                            <div className="wu-actions">
                              {onReceivePendingItem && pendingItemIsPart(p) && canReceiveJob(p) && !p.receivedAt && (
                                <button data-needs-net type="button" className={`${btn} wu-soft`}
                                        onClick={() => setJobAction({ item: p, action: "receive", notes: "", busy: false, error: "" })}>
                                  <LeadLabel text="📦 Part received" />
                                </button>
                              )}
                              {canCompleteJob(p) && onResolvePendingItem && !pendingItemIsPart(p) && (
                                <button data-needs-net type="button" className={`${btn} wu-ok`}
                                        onClick={() => setJobAction({ item: p, action: "complete", notes: "", busy: false, error: "" })}>
                                  ✓ Work completed
                                </button>
                              )}
                              {onResolvePendingItem && pendingJobNeedsClose(p) && canCompleteJob(p) && (
                                <button data-needs-net data-job-close type="button" className={`${btn} wu-ok`}
                                        onClick={() => setJobAction({ item: { ...p, receivedAt: p.receivedAt || new Date().toISOString() }, action: "complete", notes: "Part fully received", busy: false, error: "" })}>
                                  ✓ Close job
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </Section>
              )}
              {/* 2026-12-31 (owner 17:23): Work to complete (last, so it never pushes the work above when it loads) — for me / I raised / on my machines, who put it and when */}
              <WorkToComplete once items={pendingHandoverItems} user={currentUser} machines={machineLog} departments={[...myDepartments, ...headDepartments]} users={allUsers} onOpen={setJobsSheet} />{/* 2027-01-01 (owner 11:05): each job shown once */}
            </div>
          );
        }} />}
        {staffMode && <DispatchPanel machineLog={machineLog} api={dispatchApi} staff />}{/* 2026-12-18 (owner 11:18): Ready to dispatch + Dispatched, only for a login with machines.dispatch */}

        {/* ── Pending Jobs (2026-10-30) ──
            Every unfinished job and missing part, grouped by machine and serial
            number, with the department that owes it. The responsible department
            records the part as received, then the work as completed, here or on
            the machine card — the same handlers either way. */}
        {!staffMode && mtTab === "pending" && (() => {
          const allJobsScoped = (pendingHandoverItems || [])
            .filter((p) => !scopeMine || myDepartments.includes(p.assignedDepartment));
          const userName = (id) => { if (!id) return ""; const u = (allUsers || []).find((x) => x.id === id); return u ? (u.fullName || u.username || "") : ""; };
          const canAct = canFinishTransfer(canDo);
          const partsOpenN = openJobsScoped.filter(pendingItemIsPart).length;
          const workOpenN  = openJobsScoped.length - partsOpenN;
          const doneN      = allJobsScoped.filter(pendingItemIsDone).length;
          return (
            <div className="section-card p-4 sm:p-5" data-pending-view style={{ scrollMarginTop: "max(140px, calc(var(--mtl-head-h, 124px) + 16px))" }}>{/* MT bugs B fix 3: the Pending Jobs tile scrolls here (mtPolish.js jumpToList) */}
              <div className="flex items-center gap-2.5 flex-wrap mb-4">
                <div className="sec-icon" style={{ background: "rgba(220,38,38,0.08)", color: "#dc2626" }}><AlertOctagon size={16} /></div>
                <span className="text-[13px] font-bold" style={{ color: "var(--text-strong)" }}>Pending Jobs</span>
                <span className="sp-pill sp-pill-red" data-jobs-total-open>{openJobsScoped.length} open</span>
                <span data-jobs-head-parts className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ background: "rgba(217,119,6,0.12)", color: "#b45309" }}>Parts {partsOpenN} pending</span>
                <span data-jobs-head-work className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ background: "rgba(37,99,235,0.1)", color: "#1d4ed8" }}>Work {workOpenN} pending</span>
                <span data-jobs-head-done className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ background: "rgba(22,163,74,0.1)", color: "#15803d" }}>{doneN} completed</span>
              </div>
              {renderJobBoard(allJobsScoped, { detailsKey: "completed" })}
            </div>
          );
        })()}

        {/* Nothing to accept — said, rather than an empty tab top. */}
        {!dataReady && !staffMode && mtTab === "transfer" && askableHandovers.length === 0 && <MtLoadingCards />}{/* MT bugs B fix 1 */}
        {dataReady && !staffMode && mtTab === "transfer" && askableHandovers.length === 0 && (
          <div className="text-[12px] px-4 py-3 rounded-xl" style={{ background: "var(--surface-raised)", color: "var(--text-dim)", border: "1px solid var(--border-subtle)" }}>
            No machine is waiting to be accepted right now. Machines in production are listed below — finish & transfer from each card.
          </div>
        )}

        {/* ── Pending Acceptance section (prominent, top-of-page) ──
            Factory staff see this before any other list. Shows machines
            waiting to be accepted into the receiving department, with a
            large "Accept Machine" button for authorized operators and
            visible countdown to the 2-hour acceptance deadline. */}
        {/* Only handovers someone has actually been asked to accept. One parked
            on the rack (migration 036) is waiting for a production head to
            release it — listing it here put an "Accept Machine" button on it
            and let the receiving department skip the release entirely. Its
            Release button lives on the machine card. */}
        {!staffMode && mtTab === "transfer" && askableHandovers.length > 0 && (
          <div className="rounded-2xl p-5"
               style={{ background: "linear-gradient(135deg,rgba(217, 119, 6,0.08),rgba(234,88,12,0.03))", border: `2px solid ${overdueHandovers.length ? "rgba(239,68,68,0.55)" : "rgba(217, 119, 6,0.45)"}`, boxShadow: overdueHandovers.length ? "0 0 24px rgba(239,68,68,0.15)" : "0 0 16px rgba(217, 119, 6,0.1)" }}>
            <div className="flex items-center gap-4 mb-4 flex-wrap">
              <div className="flex items-baseline gap-3">
                <div className="text-[11px] font-bold uppercase tracking-[0.1em] text-amber-700">Pending Acceptance</div>
                <div className="text-4xl font-black" style={{ color: overdueHandovers.length ? "#dc2626" : "#B45309" }}>{askableHandovers.length}</div>
                <div className="text-[11px] text-slate-400">machine{askableHandovers.length === 1 ? "" : "s"} waiting for the next department</div>
              </div>
              {overdueHandovers.length > 0 && (
                <span className="text-[11px] font-black px-3 py-1 rounded-full"
                      style={{ background: "rgba(239,68,68,0.2)", color: "#dc2626", border: "1px solid rgba(239,68,68,0.5)" }}>
                  <LeadIcon e="🚦" />{overdueHandovers.length} ON HOLD
                </span>
              )}
            </div>
            <div className="space-y-2.5">
              {askableHandovers.map((h) => {
                // Working minutes only (Tuesdays / holidays pause the clock).
                const sentMin   = acceptClockMinutes(h, machineOfHandover(h), nowTick);   // 2026-12-11 (J3): hold time not counted
                const overdue   = acceptLateNow(h);
                const heldMin   = acceptHeldNow(h);
                const minsLeft  = (h.acceptTimeoutMinutes || 0) - sentMin;
                const approaching = !overdue && minsLeft >= 0 && minsLeft <= 15;   // within 15 min of deadline
                const canAccept = canAcceptHandover(canDo, h.toDepartment);
                const statusLabel = overdue    ? { text: "🚦 ON HOLD",        color: "#dc2626", bg: "rgba(239,68,68,0.18)",  bd: "rgba(239,68,68,0.5)"  }
                                   : approaching ? { text: "⚠ Deadline Soon",  color: "#b45309", bg: "rgba(234,179,8,0.18)",  bd: "rgba(234,179,8,0.5)"  }
                                   :              { text: "⏳ Awaiting Accept", color: "#B45309", bg: "rgba(217, 119, 6,0.14)", bd: "rgba(217, 119, 6,0.4)" };
                return (
                  <div key={h.id}
                       className="flex items-center gap-4 flex-wrap rounded-xl px-4 py-3"
                       style={{ background: overdue ? "rgba(239,68,68,0.08)" : "rgba(17,24,39,0.04)", border: `1px solid ${overdue ? "rgba(239,68,68,0.35)" : "rgba(17,24,39,0.10)"}` }}>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[14px] font-black text-slate-900">{h.bomKey}</span>
                        {h.serialNo && <span className="text-[12px] text-blue-300 font-mono">S/N {h.serialNo}</span>}
                        <span className="text-[10px] font-black px-2 py-0.5 rounded-full"
                              style={{ background: statusLabel.bg, color: statusLabel.color, border: `1px solid ${statusLabel.bd}` }}>
                          {statusLabel.text}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-1">
                        <span className="font-semibold text-slate-500">{h.fromDepartment}</span>
                        <span className="mx-1.5 text-slate-500">→</span>
                        <span className="font-bold text-amber-700">{h.toDepartment}</span>
                        <span className="text-slate-500 ml-2">· sent {formatDuration(sentMin)} ago</span>
                        {overdue && <span className="text-red-400 font-bold ml-2">· HOLD for {formatDuration(heldMin)}</span>}
                        {approaching && <span className="text-yellow-300 font-bold ml-2">· {formatDuration(minsLeft)} to deadline</span>}
                        {h.overrunMinutes > 0 && <span className="text-yellow-300 ml-2">· work overrun {formatDuration(h.overrunMinutes)}</span>}
                      </div>
                      {h.overrunNarration && (
                        <div className="text-[11px] text-slate-500 mt-1.5 italic">"{h.overrunNarration}"</div>
                      )}
                    </div>
                    {isAdminUser && onPullBackHandover && (
                      <button type="button" onClick={() => setPullBack({ handover: h, reason: "", busy: false, error: "" })}
                              disabled={!!heldMsgById(h.machineId)} data-hold-blocked={heldMsgById(h.machineId) ? "pullback" : undefined}
                              title={heldMsgById(h.machineId) || "Admin: cancel this hand-over and return the machine to the sending department"}
                              className="text-[11px] font-bold px-3 py-2 rounded-lg border transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                              style={{ background: "rgba(239,68,68,0.06)", border: "1px solid rgba(239,68,68,0.35)", color: "#b91c1c" }}>
                        ↩ Pull back
                      </button>
                    )}
                    {canAccept && onAcceptHandover ? (
                      <button onClick={() => openAcceptModal(h)} data-needs-net
                              className="text-[12px] font-black text-slate-900 px-5 py-2.5 rounded-xl transition-all hover:scale-105"
                              style={{ background: "#15803d", boxShadow: "0 1px 2px rgba(17,24,39,0.14)", minWidth: 160, color: "#ffffff" }}>
                        ✓ Accept Machine
                      </button>
                    ) : (
                      <span className="text-[10px] text-slate-500 italic px-2 py-1">
                        {!canAccept ? `Only ${h.toDepartment} role can accept` : "Accept action unavailable"}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ── Clickable summary cards (click any card to filter the list) ──
            Five distinct categories matching the owner's spec:
              Pending Acceptance = pending AND within accept deadline
              Overdue            = pending AND past accept deadline
              On HOLD            = explicit workflow HOLD state (reserved,
                                   currently 0 — no silent conversion from
                                   Overdue, future state would need its own
                                   workflow)
              Active Builds      = still in production
              Ready              = reached the final stage
            Clicking a card sets the main-list filter; current filter card
            is outlined. */}
        {/* ── Phase 1 — My Work scope switch ──
            Only shown to people who actually belong to a department. Admins and
            unassigned users never see it and keep the full list. */}
        {/* A floor login with no department assigned must see nothing, not
            everything. Say so plainly rather than silently showing an empty
            page the operator cannot explain. */}
        {!staffMode && isFloorLogin && !hasDepartments && (
          <div className="rounded-2xl p-8 text-center"
               style={{ background: "rgba(245,158,11,0.06)", border: "1px solid rgba(245,158,11,0.4)" }}>
            <div className="text-sm font-black" style={{ color: "#b45309" }}>No department assigned to this login</div>
            <div className="text-[12px] text-slate-600 mt-1.5 max-w-md mx-auto">
              Until an admin sets a department on this user in User Management, there is no work to show here.
            </div>
          </div>
        )}

        {!staffMode && isFloorLogin && hasDepartments && (
          <div className="flex items-baseline gap-3 flex-wrap">
            <span className="text-[13px] font-black text-slate-800">{myDepartments.join(", ")}</span>
            {(() => {
              const n = myTakeIn.length + myWorking.length + myToFix.length + myOwed.length;
              return (
                <span className="text-[12px] text-slate-600">
                  {n === 0 ? "nothing needs you right now" : `${n} machine${n === 1 ? "" : "s"} need${n === 1 ? "s" : ""} you`}
                </span>
              );
            })()}
          </div>
        )}

        {!staffMode && showScopeSwitch && !isDeptHead && (
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex rounded-xl p-1" style={{ background: "rgba(17,24,39,0.05)" }}>
              <button type="button" onClick={() => pickScope("mine")}
                      aria-pressed={scopeMine}
                      className="text-[12px] font-bold px-4 h-9 rounded-lg transition-all"
                      style={scopeMine
                        ? { background: "var(--surface-raised)", color: "#1C1B19", boxShadow: "0 1px 3px rgba(17,24,39,0.1)" }
                        : { background: "transparent", color: "#6b7280" }}>
                My work
              </button>
              <button type="button" onClick={() => pickScope("all")}
                      aria-pressed={!scopeMine}
                      className="text-[12px] font-bold px-4 h-9 rounded-lg transition-all"
                      style={!scopeMine
                        ? { background: "var(--surface-raised)", color: "#1C1B19", boxShadow: "0 1px 3px rgba(17,24,39,0.1)" }
                        : { background: "transparent", color: "#6b7280" }}>
                All machines
              </button>
            </div>
            {scopeMine && (() => {
              const n = myTakeIn.length + myWorking.length + myToFix.length + myOwed.length;
              return (
                <div className="text-[12px] text-slate-600">
                  <span className="font-bold text-slate-800">{myDepartments.join(", ")}</span>
                  {" · "}
                  {n === 0 ? "nothing needs you right now" : `${n} machine${n === 1 ? "" : "s"} need${n === 1 ? "s" : ""} you`}
                </div>
              );
            })()}
          </div>
        )}

        {/* ── Migration 036 — released off the rack, waiting to be picked up ──
            The production head has named this machine. It is the clearest
            instruction on the floor, so it sits above everything else. */}
        {!staffMode && mtTab === "transfer" && scopeMine && (() => {
          const justReleased = startedAll.filter((m) => {
            if (m.status === "completed") return false;
            const h = (handovers || []).find((x) => sameId(x.id, m.pendingHandoverId) && x.status === "pending");
            return h && h.releaseRequired && h.releasedAt && myDepartments.includes(h.toDepartment);
          });
          if (!justReleased.length) return null;
          return (
            <div className="rounded-2xl p-5"
                 style={{ background: "rgba(99,102,241,0.07)", border: "2px solid rgba(99,102,241,0.45)" }}>
              <div className="text-[11px] font-bold uppercase tracking-[0.1em] mb-2" style={{ color: "#4f46e5" }}>
                Pick up from the rack
              </div>
              <div className="space-y-2">
                {justReleased.map((m) => (
                  <button key={m.id} type="button" onClick={() => setExpanded(expanded === m.id ? null : m.id)}
                          className="w-full text-left rounded-xl px-4 py-3 transition-all hover:brightness-95"
                          style={{ background: "var(--surface-raised)", border: "1px solid rgba(99,102,241,0.3)" }}>
                    <div className="text-[15px] font-black text-slate-800">
                      {m.bomKey}{m.serialNo ? ` · ${m.serialNo}` : ""}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Assembled and on the rack — the production head has released it to you
                    </div>
                  </button>
                ))}
              </div>
            </div>
          );
        })()}

        {/* My Work buckets (Go and fix / Take in / Working on / Still owed)
            removed per request. The department view now relies on the prominent
            Pending Acceptance section above and the machine list below; the
            summary grid was redundant. Block kept but never rendered so the
            myToFix/myWorking/… derivations (used by myMachineIds) stay intact. */}
        {false && scopeMine && (() => {
          const buckets = [
            { key: "fix",     label: "Go and fix",  list: myToFix,   color: "#dc2626", bg: "rgba(239,68,68,0.08)",  border: "rgba(239,68,68,0.4)",  hint: "someone is waiting on you" },
            { key: "takein",  label: "Take in",     list: myTakeIn,  color: "#b45309", bg: "rgba(245,158,11,0.08)", border: "rgba(245,158,11,0.4)", hint: "handed to you" },
            { key: "working", label: "Working on",  list: myWorking, color: "#1C1B19", bg: "rgba(17,24,39,0.04)",   border: "rgba(17,24,39,0.12)",  hint: "in your department" },
            { key: "owed",    label: "Still owed",  list: myOwed,    color: "#b45309", bg: "rgba(245,158,11,0.06)", border: "rgba(245,158,11,0.3)", hint: "you handed these on" },
          ];
          if (buckets.every((b) => b.list.length === 0)) {
            return (
              <div className="rounded-2xl p-8 text-center"
                   style={{ background: "var(--surface-raised)", border: "1px dashed rgba(17,24,39,0.15)" }}>
                <div className="text-sm font-bold text-slate-700">All clear</div>
                <div className="text-[12px] text-slate-500 mt-1">
                  Nothing is waiting for {myDepartments.join(" or ")} right now.
                </div>
              </div>
            );
          }
          return (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
              {buckets.map((b) => (
                <div key={b.key} className="rounded-2xl p-4"
                     style={{ background: b.bg, border: `1px solid ${b.border}` }}>
                  <div className="flex items-baseline gap-2 mb-0.5">
                    <span className="text-[12px] font-black" style={{ color: b.color }}>{b.label}</span>
                    <span className="text-2xl font-black" style={{ color: b.color }}>{b.list.length}</span>
                  </div>
                  <div className="text-[10px] text-slate-500 mb-2.5">{b.hint}</div>
                  <div className="space-y-1.5">
                    {b.list.slice(0, 3).map((m) => (
                      <button key={m.id} type="button" onClick={() => setExpanded(expanded === m.id ? null : m.id)}
                              className="w-full text-left rounded-lg px-2.5 py-2 transition-all hover:brightness-95"
                              style={{ background: "var(--surface-raised)" }}>
                        <div className="text-[12px] font-bold text-slate-800">
                          {m.bomKey}{m.serialNo ? ` · ${m.serialNo}` : ""}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {b.key === "working" ? `here since ${m.departmentEnteredAt ? formatDuration(computeElapsedMinutes(m.departmentEnteredAt, nowTick)) : "—"}`
                            : `in ${m.currentDepartment || m.stage}`}
                        </div>
                      </button>
                    ))}
                    {b.list.length > 3 && (
                      <div className="text-[10px] text-slate-500 px-2">+{b.list.length - 3} more below</div>
                    )}
                    {b.list.length === 0 && (
                      <div className="text-[10px] text-slate-400 px-1">Nothing</div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          );
        })()}

        {/* ── Phase 1 — Departments that have been called ──
            Open faults grouped by the department that must come and fix them.
            Without this the responsible department never learns it is needed:
            the item sat inside one machine's History panel where only someone
            already looking at that machine would see it.
            Hidden for a floor login: its own "Go and fix" bucket above already
            lists exactly the faults called to its department, so this factory
            overview would just be a second copy of the same machines. */}
        {!staffMode && showCalled && (
          // Opened from the header bell. The panel inside is the same one that
          // used to sit on the page, unchanged; it just no longer takes the
          // first screen.
          <div className="fixed inset-0 z-40 flex items-start justify-end p-3 sm:p-6 sm:pt-20"
               style={{ background: "rgba(17,24,39,0.30)" }}
               onClick={(e) => e.target === e.currentTarget && setShowCalled(false)}>
            <FocusDialog aria-label="Departments called" className="w-full max-w-4xl max-h-[82vh] overflow-y-auto rounded-2xl relative"
                 style={{ background: "var(--surface-card)", boxShadow: "0 30px 80px rgba(17,24,39,0.25)" }}>
              <button type="button" onClick={() => setShowCalled(false)} aria-label="Close" data-called-close
                      className="absolute top-3 right-3 z-10 w-7 h-7 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 text-xs font-bold">✕</button>
        {(() => {
          // A floor login is only shown what has been called to its own
          // departments; Admin / Super Admin always see every department
          // (2026-12-14, owner 11:57 — the "My departments" view no longer hides calls).
          const openAssigned = calledJobsFor({ items: pendingHandoverItems, user: currentUser, departments: scopeMine ? myDepartments : null });
          if (openAssigned.length === 0) return null;
          const byDept = openAssigned.reduce((acc, p) => {
            const d = p.assignedDepartment || "Unassigned";
            (acc[d] = acc[d] || []).push(p);
            return acc;
          }, {});
          const machineOf = (id) => machineLog.find((m) => sameId(m.id, id)) || null;
          // This panel sits above the machines, and with a handful of open
          // issues it filled the entire first screen — you opened Machine
          // Tracker and could not see a single machine. It is a heads-up, not
          // the page.
          //
          // Same information, about half the height: the count is a chip rather
          // than a 3xl numeral wedged between two words (which read as a broken
          // sentence — "DEPARTMENTS CALLED 7 open issues"), tighter padding, a
          // denser grid, and two issues per department before "+n more" instead
          // of four. Nothing is lost; the full list is one click away on the
          // machine itself, which is where it gets dealt with anyway.
          return (
            <div className="section-card status-strip status-strip-red p-4">
              <div className="flex items-center gap-2.5 flex-wrap mb-3">
                <div className="sec-icon" style={{ background: "rgba(220,38,38,0.08)", color: "#dc2626" }}>
                  <AlertOctagon size={16} />
                </div>
                <span className="text-[12px] font-bold" style={{ color: "var(--text-strong)" }}>
                  Departments Called
                </span>
                <span className="sp-pill sp-pill-red">{openAssigned.length} open</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-2">
                {Object.entries(byDept).map(([dept, list]) => (
                  <div key={dept} className="rounded-lg p-2.5"
                       style={{ background: "var(--surface-raised)", border: "1px solid rgba(239,68,68,0.25)" }}>
                    <div className="flex items-center gap-2 mb-1.5">
                      <span className="text-[11px] font-black text-slate-800">{dept}</span>
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full"
                            style={{ background: "rgba(239,68,68,0.12)", color: "#b91c1c" }}>{list.length}</span>
                    </div>
                    <div className="space-y-1">
                      {list.slice(0, 2).map((p) => {
                        const mm = machineOf(p.machineId);
                        return (
                          <button key={p.id} type="button"
                                  onClick={() => setIssuePopup({ ...p, _machine: mm })}
                                  className="w-full text-left rounded-lg px-2 py-1.5 transition-all hover:brightness-95 flex items-center gap-1"
                                  style={{ background: "rgba(239,68,68,0.05)" }}>
                            <div className="flex-1 min-w-0">
                              <div className="text-[11px] text-slate-700 leading-snug">{p.description}</div>
                              <div className="text-[9px] text-slate-500 mt-0.5">
                                {mm ? `${mm.bomKey}${mm.serialNo ? ` · ${mm.serialNo}` : ""}` : `Machine #${p.machineId}`}
                              </div>
                            </div>
                            <span className="text-slate-400 text-[11px] flex-shrink-0">→</span>
                          </button>
                        );
                      })}
                      {list.length > 2 && (
                        <button type="button" onClick={() => setIssuePopup({ ...list[2], _machine: machineOf(list[2].machineId), _showAll: list.map((p) => ({ ...p, _machine: machineOf(p.machineId) })) })}
                                className="text-[10px] font-semibold px-2 py-0.5 rounded transition-all hover:underline"
                                style={{ color: "#b91c1c" }}>
                          +{list.length - 2} more →
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })() || (
          <div className="p-8 text-center text-[12px]" style={{ color: "var(--text-dim)" }}>
            No department has been called — nothing is open.
          </div>
        )}
            </FocusDialog>
          </div>
        )}

        {/* ── Issue detail popup ── */}
        {issuePopup && (() => {
          const items = issuePopup._showAll || [issuePopup];
          const fmtTime = (t) => { if (!t) return "—"; try { const d = new Date(t); return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }) + " " + d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }); } catch { return "—"; } };
          return (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={() => setIssuePopup(null)}>
              <div className="absolute inset-0" style={{ background: "rgba(0,0,0,0.4)" }} />
              <FocusDialog aria-label="Issue detail" className="relative w-full max-w-md max-h-[80vh] overflow-y-auto rounded-2xl p-5"
                   style={{ background: "var(--surface-card)", border: "1px solid var(--border-subtle)", boxShadow: "0 20px 60px rgba(0,0,0,0.25)" }}
                   onClick={(e) => e.stopPropagation()}>
                <div className="flex items-center justify-between mb-4">
                  <span className="text-[13px] font-bold" style={{ color: "var(--text-strong)" }}>
                    {items.length === 1 ? "Issue Detail" : `${items.length} Open Issues`}
                  </span>
                  <button onClick={() => setIssuePopup(null)} className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-700 transition-all"
                          style={{ background: "rgba(0,0,0,0.05)" }}>✕</button>
                </div>
                <div className="space-y-3">
                  {items.map((p, idx) => {
                    const mm = p._machine;
                    return (
                      <div key={p.id || idx} className="rounded-xl p-3.5"
                           style={{ background: "rgba(239,68,68,0.04)", border: "1px solid rgba(239,68,68,0.2)" }}>
                        <div className="text-[12px] font-bold text-slate-800 mb-2">{p.description || "No description"}</div>
                        <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px]">
                          <div><span className="text-slate-500">Machine:</span> <span className="font-semibold text-slate-800">{mm ? mm.bomKey : `#${p.machineId}`}</span></div>
                          {mm?.serialNo && <div><span className="text-slate-500">S/N:</span> <span className="font-mono text-slate-700">{mm.serialNo}</span></div>}
                          <div><span className="text-slate-500">To solve:</span> <span className="font-bold" style={{ color: "#b91c1c" }}>{p.assignedDepartment || "—"}</span></div>
                          <div><span className="text-slate-500">Reported by:</span> <span className="text-slate-700">{p.raisedInDepartment || "—"}</span></div>
                          <div><span className="text-slate-500">When:</span> <span className="text-slate-700">{fmtTime(p.raisedAt)}</span></div>
                          {mm?.currentDepartment && <div><span className="text-slate-500">Now at:</span> <span className="text-slate-700">{mm.currentDepartment}</span></div>}
                          {p.priority && <div><span className="text-slate-500">Priority:</span> <span className="font-bold text-slate-800">{p.priority}</span></div>}
                        </div>
                        <button type="button"
                                onClick={() => { if (mm) { setFilter("active"); setExpanded(mm.id); setIssuePopup(null); } }}
                                className="mt-3 w-full text-center text-[11px] font-bold py-2 rounded-lg transition-all"
                                style={{ background: "rgba(46, 80, 214,0.1)", color: "#2640B0", border: "1px solid rgba(46, 80, 214,0.3)" }}>
                          View machine →
                        </button>
                      </div>
                    );
                  })}
                </div>
              </FocusDialog>
            </div>
          );
        })()}

        {/* 2026-12-25 15:04 (owner "decision aap lo" on "every count shows in ONE place"): the six summary boxes are the
            tappable summary line of the Factory line band (mtNavCards below → FactoryLine nav); same lists, same taps. */}
        {/* 2026-11-03 — admin-only, read-only: why machines got delayed. */}{isAdminUser && !staffMode && !idleReady && <div className="mt-idle-slot mt-idle-delay wu-sk" aria-hidden="true" />}{/* 2026-12-15 motion pack item 8: space kept until it joins */}
        {isAdminUser && !staffMode && idleReady && (
          <DelayReasonsCard machines={machineLog} handovers={handovers} pendingItems={pendingHandoverItems} lateNow={lateNowCount} />
        )}

        {/* ── Production Rack View ──
            Machines waiting on the rack to be started. Starting a build is the
            first working department's job, so a floor login elsewhere in the
            line has no use for this and it is hidden from them. Staff see it
            as Production Head or as the Assembly floor login (2026-11-04). */}
        {!idleReady && (staffMode ? (isProdHead || isAssemblyFloor || isStoreDesk || rackOnlyView) : mtTab === "production") && <div className="mt-idle-slot mt-idle-rack wu-sk" aria-hidden="true" />}{/* 2026-12-15 motion pack item 8 */}
        {idleReady && (staffMode ? (isProdHead || isAssemblyFloor || isStoreDesk || rackOnlyView) : mtTab === "production") && (
        <div data-mt-rack-section data-staff-section={rackOnlyView ? "On the rack for you" : undefined}>{/* 2027-01-01 (owner 12:13): Mechanical's rack = this view; the section name keeps My work today / bell jumps */}
          {rackOnlyView && (handovers || []).filter((h) => isAwaitingRelease(h) && myDepartments.includes(h.toDepartment)).map((h) => ({ h, m: (machineLog || []).find((x) => sameId(x.id, h.machineId)) || null })).filter(({ m }) => !m || !m.rackSlot).map(({ h, m }) => (   /* a parked machine with no rack unit recorded (old data) still shows, so it can be taken */
            <div key={h.id} className="mt-card no-lift wu-card mb-2 p-3" data-rack-loose={h.id} data-mt-mid={(m && m.id) || h.machineId}>
              <div className="text-[14px] font-black">{(m && m.bomKey) || h.bomKey}{(m && m.serialNo) || h.serialNo ? ` · S/N ${(m && m.serialNo) || h.serialNo}` : ""}</div>
              <div className="text-[12px] font-bold" style={{ color: "#15803d" }}>On the rack · Assembled</div>
              {m && m.holdActive ? <div className="text-[12px] font-semibold mt-1" style={{ color: "#b91c1c" }}>{holdBlockMsg(m)}</div> : deptTake.mayTake(h) ? <CrateTakeButton slotId={`loose-${h.id}`} h={h} machine={m} held={holdBlockMsg(m)} disabled={!!acceptModal} onOpen={(x) => openAcceptModal({ ...x, takeFromRack: true })} /> : <div data-rack-head-note={`loose-${h.id}`} className="text-[12px] font-semibold mt-1.5" style={{ color: "#334155" }}>Your head sends it from the rack</div>}
            </div>
          ))}
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2.5">
              <div className="sec-icon" style={{ background: "rgba(37,99,235,0.08)", color: "#2563eb" }}>
                <Boxes size={16} />
              </div>
              <div>
                <div className="text-[13px] font-bold" style={{ color: "var(--text-strong)" }}>Production Rack View</div>
              </div>
            </div>
            <div className="mt-rack-legend flex items-center gap-2.5 flex-wrap text-[10px] font-semibold" style={{ color: "var(--text-dim)" }}>
              {RACK_UNIT_STATUS_ORDER.map((k) => (
                <span key={k} className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full" style={{ background: RACK_UNIT_STATUS[k].dot }} />{RACK_UNIT_STATUS[k].short}</span>
              ))}
            </div>
          </div>

          {/* Replenishment alerts removed — the rack cards below now carry
              FULL/PARTIAL/EMPTY status badges and per-card shortage info, so
              the separate banner was duplicate noise that pushed the cards
              below the fold. Feature 2 of 2026-06-01h. */}

          {/* 2026-10-31 — twelve rack units, laid out as on the floor: each
              column is ONE machine set — its M unit (M BOM crate) above its R
              unit (R BOM crate), one machine, one serial number. Sets (1) and
              (2) of a model stand side by side. */}
          {(() => {
            const unitCols = physicalFamilies.flatMap((f) => [0, 1].map((i) => ({ f, units: f.columns[0].map((rack) => ({ rack, sl: rack.slots[i] })) })));
            const whySeen = new Set();   // 2026-12-17 (owner 14:04): the same "Create the X BOM first" shows ONCE per rack model; its other slots stay, quiet
            return (
              <div className="rack-shelf grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-x-2.5 gap-y-3 p-2.5 sm:p-3 rounded-2xl">
                {unitCols.map(({ f, units }, ci) => {
                  const setM = units[0] && units[0].sl.machine;
                  const setSt = RACK_UNIT_STATUS[(units[0] && units[0].sl.status) || "empty"] || RACK_UNIT_STATUS.empty;
                  return (
                  <div key={`${f.id}-${ci}`} data-set={units[0] && units[0].sl.setId} className="rack-set flex flex-col gap-2 rounded-2xl p-1.5"
                       aria-label={`${units[0] ? slotLabel(units[0].sl.id) : ""} and ${units[1] ? slotLabel(units[1].sl.id) : ""}`}>
                    <div className="px-1 text-[9.5px] font-bold" style={{ color: "var(--text-muted)" }}>
                      M-{f.label} / R-{f.label} ({units[0] ? units[0].sl.position : ci + 1})
                    </div>
                    {units.map(({ rack, sl }) => {
                      const m = sl.machine;
                      const color = RACK_UNIT_COLORS[`${rack.tier}-${f.label}`] || f.color;
                      const st = RACK_UNIT_STATUS[sl.status] || RACK_UNIT_STATUS.empty;
                      const short = m ? pendingForMachine(m).length : 0;
                      // 2026-11-01 — the two actions a rack ever needs are on
                      // its face: Fill Rack while it is empty, Send to
                      // Mechanical once the machine on it is assembled. Both
                      // call the same handlers as the details panel, with the
                      // same permission checks; the panel keeps every action.
                      const faceFillChk  = sl.status === "empty" ? bomFillCheck(rack.bom.primary, bomDefs, (c) => itemByCode[c]) : null;
                      // 2026-12-07 (owner) — Fill Rack is never hidden because of stock:
                      // short parts are issued as far as stock goes, the rest become
                      // pending jobs on the new machine (fillable, not ok).
                      const faceCanFill  = !!faceFillChk && faceFillChk.fillable && canDo("outward", "bom") && !!onFillRack;
                      const faceFillWhy  = !faceFillChk ? "" : !faceFillChk.fillable ? faceFillChk.why : !canDo("outward", "bom") ? "You do not have permission to issue a BOM" : "";
                      const faceFillShortN = faceCanFill && !faceFillChk.ok ? (faceFillChk.short || []).length : 0;
                      // 2026-11-03 — the same reason, short enough to print
                      // under the disabled button (no hover on a tablet).
                      const faceFillShort = !faceFillChk || faceCanFill ? "" : rackFillShortWhy(faceFillChk, canDo("outward", "bom"));
                      const faceHo       = sl.status === "assembled" && m ? (handovers || []).find((h) => h && h.status === "pending" && sameId(h.machineId, m.id)) : null;
                      const faceCanSend  = !!faceHo && (canDo("machines", "release") || isAdminUser) && !!onReleaseHandover;
                      // How long this machine has been in assembly, from the
                      // department clock the tracker already keeps.
                      const inAssemblyFor = m && m.departmentEnteredAt
                        ? formatDuration(computeOverrun(m.departmentEnteredAt, 0, nowTick).actualMinutes) : "";
                      const faceFill = (e) => {
                        e.stopPropagation();
                        const r = onFillRack(sl.id, rack.bom.primary);
                        if (!r || r.success === false) { showToast("Cannot fill this rack", failText(r), "urgent"); return; }
                        if (!bomOpen) toggleBom();
                        setTimeout(() => { try { document.getElementById("mt-bom-section")?.scrollIntoView({ behavior: "smooth", block: "start" }); } catch {} }, 60);
                      };
                      const faceSend = (e) => {
                        e.stopPropagation();
                        setRackSendAsk({ name: `${m.bomKey}${m.serialNo ? ` · ${m.serialNo}` : ""}`, to: faceHo.toDepartment, run: async () => {
                        const r = await onReleaseHandover(faceHo.id);
                        if (r && r.success === false) { showToast("Could not send", failText(r), "urgent"); return; }
                        showToast(`${m.bomKey}${m.serialNo ? ` — ${m.serialNo}` : ""}`, `Transferred to ${faceHo.toDepartment}. ${slotLabel(sl.id)} is empty again.`);
                        } });
                      };
                      const crateSt = null; // M and R units are independent (2026-10-31)
                      const niList = notIssuedOpenFor(m);
                      const niN = niList.length;
                      return (
                        <button key={sl.id} type="button" data-mt-mid={m ? m.id : undefined} data-slot={sl.id} data-serial={m ? (m.serialNo || "") : ""} data-slot-state={sl.status}
                                aria-label={`${slotLabel(sl.id)}: ${st.label}${m ? ` · BOM Ready · ${niN} Pending · ${m.serialNo || m.bomKey}` : ""}`}
                                onClick={() => setRackPanel(sl.id)}
                                className="rack-crate text-left rounded-xl p-2 pt-3.5 relative focus-visible:ring-2"
                                style={{ "--crate": color, outline: rackPanel === sl.id ? `3px solid ${color}` : "none", outlineOffset: 2 }}>
                          <span className="rack-crate-handle" aria-hidden="true" />
                          {/* ── Crate face (2026-11-01) ───────────────────────
                              Read in this order, and only what the rack's own
                              condition calls for:
                                1. which rack it is      (model, always)
                                2. what state it is in   (pill + 4-step bar)
                                3. which machine         (serial, once filled)
                                4. what is missing       (parts chip)
                                5. what happens next     (one short line)
                              An empty rack shows 1, 2 and a single invitation —
                              no dash where a serial would be, no parts line for
                              a machine that is not there. Nothing here changes
                              rack logic: every value is already computed above
                              and the whole face is still one button that opens
                              the existing details panel. */}
                          <div className="rounded-lg bg-white px-2 py-2 text-center shadow-sm">
                            <div className="text-[17px] sm:text-[19px] font-black leading-none" style={{ color }}>{rack.tier}-{f.label}</div>
                            {rack.bom.primary && rack.bom.primary !== `${rack.tier}-${f.label}` && (
                              <div className="text-[9.5px] font-semibold mt-1" style={{ color: "var(--text-muted)" }}>BOM: {rack.bom.primary}</div>
                            )}
                            <div className="mt-1.5 inline-flex items-center gap-1 text-[9.5px] font-bold px-1.5 py-0.5 rounded-full whitespace-nowrap"
                                 style={{ background: st.bg, color: st.fg }}
                                 title={short > 0 && sl.status === "set" ? `Waiting for material — ${short} line${short === 1 ? "" : "s"} short in store` : st.label}>
                              <span className="w-1.5 h-1.5 rounded-full" style={{ background: st.dot }} />
                              {sl.status === "empty"      ? "Empty"
                               : sl.status === "set"      ? (short > 0 ? "Waiting for material" : "Filled")
                               : sl.status === "assembling" ? "In assembly"
                               : "Assembled"}
                            </div>
                            {m ? (
                              <>
                                <div className="text-[11px] font-mono font-black mt-1.5 truncate" style={{ color: "var(--text-strong)" }}
                                     title={m.serialNo || "(no serial)"}>{m.serialNo || "(no serial)"}</div>
                                {sl.status === "set" && <div data-rack-todo={sl.id} className="text-[12px] font-black mt-1" style={{ color: "#b45309" }}>To assemble</div>}{/* 2027-01-01 (owner 11:05): the rack says it */}
                                {sl.status === "set" && isAssemblyFloor && <CrateStartLazy m={m} pend={pendingForMachine} held={holdBlockMsg} start={startWithChecklist} notify={showToast} fail={failText} />}
                                {/* Assembly progress — the rack's own work, not
                                    the production stages, which belong to the
                                    machine card. */}
                                {sl.status === "assembling" && (
                                  <div className="mt-1.5" data-rack-progress="assembling">
                                    {/* 2026-11-01 (C3) — the old bar had a fixed
                                        width, not measured progress. What is
                                        measured is the time on the bench. */}
                                    <div className="text-[9.5px] font-bold" style={{ color: st.fg }}>
                                      <LeadIcon e="⏱" />{inAssemblyFor || "just started"} on the bench
                                    </div>
                                  </div>
                                )}
                                {(sl.status === "set" || sl.status === "assembling") && (
                                  <div data-bom-ready={niN} className="text-[9px] font-bold mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full"
                                       style={niN ? { background: "rgba(217,119,6,0.12)", color: "#b45309" } : { background: "rgba(21,128,61,0.10)", color: "#15803d" }}
                                       title={niN ? `BOM Ready · ${niN} Pending — parts still owed on this machine` : "Every BOM part was issued"}>
                                    {niN ? `⏳ ${niN} part${niN === 1 ? "" : "s"} missing` : "✓ All parts issued"}
                                  </div>
                                )}
                                {niN > 0 && (
                                  <div data-rack-missing={sl.id} className="text-[9.5px] font-semibold mt-1 leading-tight" style={{ color: "#b45309" }}
                                       title={niList.map(missingLabel).join(", ")}>
                                    Missing: {niList.slice(0, 2).map(missingLabel).join(", ")}{niN > 2 ? ` +${niN - 2} more` : ""}
                                  </div>
                                )}
                                <RackSerialsChip slotId={sl.id} machine={m} data={{ outwardLog, auditLog, items, pendingItems: pendingHandoverItems, allUsers }} onOpen={() => { setRackPanelTab("serials"); setRackPanel(sl.id); }} />{sl.status === "assembled" && (
                                  <>
                                    {/* 2027-01-01 (owner 14:42 / 11:07): the second "✓ Assembled" pill is gone — the status pill above already says Assembled and the "Missing: …" line lists the owed parts */}
                                    {rackOnlyView && faceHo && faceCanSend && canAcceptHandover(canDo, faceHo.toDepartment) && !!onAcceptHandover && ((h) => (   /* 2027-01-01 (owner 11:35 / 12:13): the department head's Take from Rack (release + Accept), moved from the old card list onto the crate */
                                      <button data-needs-net type="button" data-staff-take={h.id} className="mt-1.5 w-full min-h-[44px] rounded-lg px-2 py-1.5 text-[12px] font-black text-white" style={{ background: "#7c3aed" }}
                                              disabled={!!acceptModal || rackTakeBusy === h.id || !!holdBlockMsg(m)}
                                              onClick={async (e) => {
                                                e.stopPropagation();
                                                if (acceptModal || rackTakeBusy) return;
                                                const r = await withBusy(setRackTakeBusy, h.id, () => onReleaseHandover(h.id), "Could not take.");   // 2026-12-21 (owner 17:53, sweep fix 2): busy always resets, even on a throw
                                                if (!r || r.success === false) { showToast("Could not take", failText(r), "urgent"); return; }
                                                openAcceptModal({ ...h, ...(r.handover || {}), releasedAt: (r.handover && r.handover.releasedAt) || new Date().toISOString() });
                                              }}>
                                        <LeadLabel text={rackTakeBusy === h.id ? "⏳ Please wait…" : "📥 Take from Rack"} />
                                      </button>))(faceHo)}
                                    {faceCanSend && !(rackOnlyView && canAcceptHandover(canDo, faceHo.toDepartment) && !!onAcceptHandover) && (
                                      <button data-needs-net type="button" data-rack-send={sl.id} onClick={faceSend}
                                              disabled={!!holdBlockMsg(m)} data-hold-blocked={holdBlockMsg(m) ? "send" : undefined}
                                              className="mt-1.5 w-full rounded-lg px-2 py-1.5 text-[10px] font-black text-white disabled:opacity-50 disabled:cursor-not-allowed"
                                              style={{ background: "#15803d" }}
                                              title={holdBlockMsg(m) || `Send ${m.serialNo || m.bomKey} to ${faceHo.toDepartment} — this rack becomes empty`}>
                                        → Send to {faceHo.toDepartment}
                                      </button>
                                    )}
                                    {!faceCanSend && faceHo && (deptTake.mayTake(faceHo) ? <CrateTakeButton slotId={sl.id} h={faceHo} machine={m} held={holdBlockMsg(m)} disabled={!!acceptModal} onOpen={(x) => openAcceptModal({ ...x, takeFromRack: true })} /> : myDepartments.includes(faceHo.toDepartment) ? <div data-rack-head-note={sl.id} className="text-[12px] font-semibold mt-1.5" style={{ color: "#334155" }}>Your head sends it from the rack</div> : null)}
                                  </>
                                )}
                              </>
                            ) : (
                              <>
                              <button type="button" data-rack-fill={sl.id} onClick={faceFill} disabled={!faceCanFill}
                                      className="rack-btn mt-2 w-full rounded-lg px-2 py-1.5 text-[10.5px] font-black text-white disabled:cursor-not-allowed"
                                      style={{ background: "#1d4ed8" }}
                                      title={faceCanFill ? `Issue ${rack.bom.primary} into this rack` : faceFillWhy}>
                                ＋ Fill Rack
                              </button>
                              {faceFillShortN > 0 && <div data-rack-fill-short={sl.id} className="rack-why mt-1 text-[10px] font-semibold leading-tight text-center" style={{ color: "#b45309" }}>{faceFillShortN} part{faceFillShortN === 1 ? "" : "s"} short · will go to Pending</div>}
                              {faceFillShort && (rackWhyFirst(whySeen, rack.bom.primary || `${rack.tier}-${f.label}`, faceFillShort)
                                ? <div data-rack-fill-why={sl.id} className="rack-why mt-1 text-[10px] font-semibold leading-tight text-center" style={{ color: "#64748b" }}>{faceFillShort}</div>
                                : <div data-rack-fill-why-same={sl.id} aria-hidden="true" className="rack-why mt-1 text-[10px] font-semibold leading-tight text-center" style={{ color: "#64748b", visibility: "hidden" }}>{faceFillShort}</div>)}
                              <RackEmptyAge slotId={sl.id} machineLog={machineLog} handovers={handovers} nowMs={nowTick} /></>
                            )}
                          </div>
                          <div className="mt-1.5 mx-auto w-fit text-[10px] font-black px-2 py-0.5 rounded bg-white/90" style={{ color: "#111827" }}>{rack.tier}-{f.label} ({sl.position})</div>
                        </button>
                      );
                    })}
                  </div>
                  );
                })}
              </div>
            );
          })()}

          {/* Rack details panel — the selected unit's own BOM, stock, machine,
              history and its three actions. Right-hand drawer on desktop,
              bottom sheet on a phone. */}
          {rackPanel && (() => {
            const f = physicalFamilies.find((x) => x.columns[0].some((r) => r.slots.some((s2) => s2.id === rackPanel)));
            if (!f) return null;
            const rack = f.columns[0].find((r) => r.slots.some((s2) => s2.id === rackPanel));
            const sl = rack.slots.find((s2) => s2.id === rackPanel);
            const m = sl.machine;
            const color = RACK_UNIT_COLORS[`${rack.tier}-${f.label}`] || f.color;
            const st = RACK_UNIT_STATUS[sl.status] || RACK_UNIT_STATUS.empty;
            const bi = rackBomInfo(rack);
            const lines = bi.exists ? (bi.def.items || []).filter((l) => l && l.code).map((l, i) => {
              const inv = itemByCode[l.code]; const need = Number(l.qty) || 0; const have = inv ? (Number(inv.stock) || 0) : 0;
              return { n: i + 1, code: l.code, name: inv ? inv.name : l.code, unit: inv ? (inv.unit || "") : "", need, have, ok: !!inv && have >= need, unknown: !inv };
            }) : [];
            const pend = m ? pendingForMachine(m) : [];
            const notIssued = notIssuedOpenFor(m);
            const ho = sl.status === "assembled" ? (handovers || []).find((h) => h && h.status === "pending" && sameId(h.machineId, m.id)) : null;
            // 2026-10-31 — every unit (M or R) is independent: Fill Rack on an
            // empty unit opens that rack's own BOM and fills that unit.
            const famDef = PHYSICAL_RACK_LAYOUT.families.find((x) => x.id === f.id);
            const isM = rack.tier === "M";
            const mKey = rackBoms(famDef, "M").primary; const rKey = rackBoms(famDef, "R").primary;
            const ownChk = bomFillCheck(rack.bom.primary, bomDefs, (c) => itemByCode[c]);
            const crate = { state: "none", rKey }; // R units are no longer crates of the M machine
            const perm = canDo("outward", "bom") && !!onFillRack;
            const canFill = sl.status === "empty" && ownChk.fillable && perm;
            const fillWhy = sl.status !== "empty" ? `This rack already holds ${m ? (m.serialNo || m.bomKey) : "a machine"}` : !ownChk.fillable ? ownChk.why : !perm ? "You do not have permission to issue a BOM" : !ownChk.ok ? `${(ownChk.short || []).length} part(s) short — they will go to Pending` : "";
            const canRemove = sl.status === "set" && !!m && canDo("outward", "delete") && !!onRemoveRackMachine;
            const rackHeld = holdBlockMsg(m);   // 2026-12-09 (owner): only Release while held
            const history = (auditLog || []).filter((a) => a && ((a.details && a.details.slotId === sl.id) || (m && m.serialNo && a.serialNo === m.serialNo) || (/rack_slot/.test(a.type || "") && String(a.action || "").includes(slotLabel(sl.id)))))
              .sort((x, y) => String(y.ts || y.timestamp || "").localeCompare(String(x.ts || x.timestamp || ""))).slice(0, 40);
            const doFill = () => {
              const r = onFillRack(sl.id, rack.bom.primary);
              if (!r || r.success === false) { showToast("Cannot fill this rack", failText(r), "urgent"); return; }
              setRackPanel(null);
              if (!bomOpen) toggleBom();
              setTimeout(() => { try { document.getElementById("mt-bom-section")?.scrollIntoView({ behavior: "smooth", block: "start" }); } catch {} }, 60);
            };
            const doAssemble = () => {
              if (sl.status === "set") {
                if (pend.length) { showToast("Waiting for material", `${pend.length} component(s) still to collect`, "urgent"); return; }
                if (crate.state === "pending") { showToast("Fill the R crate first", `${slotLabel(pairSlotOf(sl.setId))} — ${rKey} for ${m.serialNo || m.bomKey || "this machine"}`, "urgent"); return; }
                startWithChecklist([m.id], (res) => {
                  if (isBusyResult(res)) return;   // 2026-12-15: second Assemble tap while the first is saving — ignored
                  if (res && res.success === false) { showToast("Could not start assembly", failText(res), "urgent"); return; }
                  showToast(`${slotLabel(sl.id)} — ${m.serialNo || m.bomKey}`, "Assembly started. The machine keeps this rack until it is sent to Mechanical.");
                });
              } else if (sl.status === "assembling") {
                setRackPanel(null);
                openFinishModal(m);
              }
            };
            const doSend = () => {
              if (!ho) return;
              setRackSendAsk({ name: `${m.bomKey}${m.serialNo ? ` · ${m.serialNo}` : ""}`, to: ho.toDepartment, run: async () => {
              const r = await onReleaseHandover(ho.id);
              if (r && r.success === false) { showToast("Could not send", failText(r), "urgent"); return; }
              showToast(`${m.bomKey}${m.serialNo ? ` — ${m.serialNo}` : ""}`, `Transferred to ${ho.toDepartment}. ${slotLabel(sl.id)} is empty again.`);
              setRackPanel(null);
              } });
            };
            const assembleLabel = sl.status === "assembling" ? "Mark Assembled" : "Assemble";
            const assembleOk = (sl.status === "set" && pend.length === 0 && crate.state !== "pending" && canStartAsm) || (sl.status === "assembling" && !!m && !m.pendingHandoverId && canFinishTransfer(canDo));
            const assembleWhy = rackHeld ? rackHeld : sl.status === "set" ? (pend.length ? "Waiting for material" : crate.state === "pending" ? `Fill the ${rKey} crate first` : !canStartAsm ? "Only the Assembly department can start assembly" : "") : sl.status === "assembling" ? (!canFinishTransfer(canDo) ? "Needs Machines → Finish & Transfer permission" : "A transfer is already in progress") : sl.status === "assembled" ? "Already assembled" : "Fill the rack first";
            // 2026-10-31 — no separate Production Manager login yet: an Admin
            // sends the assembled machine to Mechanical from the rack.
            const canSendFromRack = canDo("machines", "release") || isAdminUser;
            const sendOk = sl.status === "assembled" && !!ho && canSendFromRack && !!onReleaseHandover;
            const Row = ({ k, v }) => (<div className="flex gap-2 text-[12px] py-0.5"><span className="w-32 flex-shrink-0" style={{ color: "var(--text-muted)" }}>{k}</span><span className="font-bold min-w-0 break-words" style={{ color: "var(--text-strong)" }}>{v}</span></div>);
            return (
              <div className="rack-panel-backdrop fixed inset-0 z-[65] flex justify-end" style={{ background: "rgba(17,24,39,0.35)" }}
                   onClick={(e) => e.target === e.currentTarget && setRackPanel(null)}>
                <FocusDialog role="dialog" aria-label={`${slotLabel(sl.id)} rack details`} className="rack-panel h-full w-full max-w-[560px] flex flex-col" style={{ background: "var(--surface-card)", boxShadow: "-20px 0 60px rgba(17,24,39,0.25)" }}>
                  <div className="flex items-center justify-between px-5 py-3.5 text-white" style={{ background: color }}>
                    <div className="text-[18px] font-black">{slotLabel(sl.id)} Rack Details</div>
                    <button type="button" aria-label="Close" onClick={() => setRackPanel(null)} className="w-9 h-9 rounded-lg flex items-center justify-center text-[18px] font-bold" style={{ background: "rgba(255,255,255,0.15)" }}>✕</button>
                  </div>
                  <div className="flex-1 overflow-y-auto">
                    <div className="flex gap-4 p-4 sm:p-5" style={{ borderBottom: "1px solid var(--border-subtle)" }}>
                      <div className="rack-crate rounded-xl p-2 pt-3.5 relative w-28 flex-shrink-0 hidden sm:block" style={{ "--crate": color }}>
                        <span className="rack-crate-handle" aria-hidden="true" />
                        <div className="rounded-lg bg-white px-2 py-2.5 text-center"><div className="text-[18px] font-black" style={{ color }}>{rack.tier}-{f.label}</div><div className="text-[9.5px] font-semibold mt-1" style={{ color: "var(--text-muted)" }}>BOM: {rack.bom.primary}</div></div>
                      </div>
                      <div className="min-w-0 flex-1">
                        <Row k="Machine model" v={bi.exists ? `${bi.key}${bi.def.label && bi.def.label !== bi.key ? ` — ${bi.def.label}` : ""}` : `${rack.bom.primary} (BOM not created)`} />
                        <Row k="Rack position" v={`${rack.tier === "M" ? "Top" : "Bottom"} (${slotLabel(sl.id)})`} />
                        <Row k="BOM (this rack)" v={rack.bom.primary} />
                        <Row k="Paired rack" v={`${slotLabel(sl.pairId)} · ${isM ? rKey : mKey} BOM · own serial`} />
                        <div className="flex gap-2 text-[12px] py-0.5 items-center"><span className="w-32 flex-shrink-0" style={{ color: "var(--text-muted)" }}>Status</span>
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full" style={{ background: st.bg, color: st.fg }}><span className="w-1.5 h-1.5 rounded-full" style={{ background: st.dot }} />{pend.length && sl.status === "set" ? "Filled · waiting for material" : st.label}</span></div>
                        <Row k="Current machine" v={m ? `${m.bomLabel || m.bomKey}${m.bomKey !== rack.bom.primary ? ` (${m.bomKey})` : ""}` : "—"} />
                        <Row k="Serial no." v={m ? (m.serialNo || "—") : "—"} />
                        {m && <Row k="Stage" v={`${m.stage}${m.createdDate ? ` · since ${m.createdDate}` : ""}`} />}
                        {notIssued.length > 0 && <Row k="BOM" v={`BOM Ready · ${notIssued.length} Pending`} />}
                      </div>
                    </div>
                    {notIssued.length > 0 && (
                      <div data-not-issued-list className="mx-4 sm:mx-5 mt-3 rounded-lg px-3 py-2.5" style={{ background: "rgba(217,119,6,0.07)", border: "1px solid rgba(217,119,6,0.3)" }}>
                        <div className="text-[12px] font-black mb-1.5" style={{ color: "#b45309" }}><LeadIcon e="⏳" />{notIssued.length} part{notIssued.length === 1 ? "" : "s"} not issued — pending for {m.serialNo || m.bomKey}</div>
                        <ul className="space-y-1">
                          {notIssued.map((p2) => (
                            <li key={p2.id} data-pending-item={p2.itemCode || p2.id} className="text-[11.5px] leading-snug flex items-start justify-between gap-2 flex-wrap">
                              <div className="min-w-0">
                                <span className="font-bold" style={{ color: "var(--text-strong)" }}>{p2.itemName || p2.itemCode || "Part"}</span>
                                {p2.qty != null && <span className="tabular-nums"> × {p2.qty} pending</span>}
                                {p2.itemCode && p2.itemName && <span className="font-mono text-[10px]" style={{ color: "var(--text-dim)" }}> {p2.itemCode}</span>}
                                <span style={{ color: "var(--text-muted)" }}> — {p2.reason || "no reason recorded"}</span>
                                {p2.receivedAt && <span className="ml-1 text-[10px] font-bold" style={{ color: "#15803d" }}>· received</span>}
                                {!p2.receivedAt && p2.itemCode && <span className="ml-1 text-[10px]" style={{ color: "var(--text-dim)" }}>· in stock {stockByCode[p2.itemCode] ?? 0}</span>}
                              </div>
                              {(() => {
                                const busy = pendIssueBusy === p2.id;
                                if (p2.receivedAt) {
                                  return canCompleteJob(p2) && onResolvePendingItem ? (
                                    <button data-needs-net type="button" data-pending-action="complete" disabled={busy}
                                            onClick={async () => { setPendIssueBusy(p2.id); const r = await onResolvePendingItem(p2.id, { notes: "Part fitted — completed from Rack View" }); setPendIssueBusy(null); if (!r || r.success === false) showToast("Could not complete", failText(r), "urgent"); else showToast("Pending part completed", p2.itemName || p2.itemCode || ""); }}
                                            className="text-[10.5px] font-bold px-2 py-1 rounded-md text-white disabled:opacity-50" style={{ background: "#15803d" }}>✓ Mark completed</button>
                                  ) : null;
                                }
                                const canIssue = !!onIssuePendingPart && canDo("outward", "bom") && !!p2.itemCode && Number(p2.qty) > 0;
                                const enough = (stockByCode[p2.itemCode] ?? 0) >= (Number(p2.qty) || 0);
                                if (!canIssue) return null;
                                if (pendIssueAsk === p2.id) {
                                  return (
                                    <span className="inline-flex items-center gap-1">
                                      <button data-needs-net type="button" data-pending-action="confirm" disabled={busy}
                                              onClick={async () => { setPendIssueBusy(p2.id); const r = await settleSave(() => onIssuePendingPart(p2.id), "Could not issue."); setPendIssueBusy(null); setPendIssueAsk(null);
                                                if (!r || r.success === false) showToast("Could not issue", failText(r), "urgent");
                                                else showToast(`${p2.itemName || p2.itemCode} × ${p2.qty} issued`, r.partial ? r.error : `${m.serialNo || m.bomKey} — stock deducted once, job completed`); }}
                                              className="text-[10.5px] font-bold px-2 py-1 rounded-md text-white disabled:opacity-50" style={{ background: "#b45309" }}>{busy ? "Issuing…" : `Confirm issue × ${p2.qty}`}</button>
                                      <button type="button" disabled={busy} onClick={() => setPendIssueAsk(null)} className="text-[10.5px] font-bold px-2 py-1 rounded-md border border-slate-300">Cancel</button>
                                    </span>
                                  );
                                }
                                return (
                                  <button data-needs-net type="button" data-pending-action="issue" disabled={!enough}
                                          title={enough ? "Part is physically available — issue it from stock to this machine" : "Not enough stock yet"}
                                          onClick={() => setPendIssueAsk(p2.id)}
                                          className="text-[10.5px] font-bold px-2 py-1 rounded-md border disabled:opacity-40 disabled:cursor-not-allowed"
                                          style={{ color: "#b45309", borderColor: "rgba(180,83,9,0.45)", background: "#fff" }}>Issue now (received)</button>
                                );
                              })()}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <div className="px-4 sm:px-5 pt-3">
                      <div role="tablist" className="flex gap-1 border-b" style={{ borderColor: "var(--border-subtle)" }}>
                        {[["bom", `BOM Items (${lines.length})`], ["stock", "Stock Status"], ["history", `History (${history.length})`], ["serials", <RackSerialsTabLabel machine={m} data={{ outwardLog, auditLog, items, pendingItems: pendingHandoverItems, allUsers }} />]].map(([k, l]) => (
                          <button key={k} role="tab" aria-selected={rackPanelTab === k} type="button" onClick={() => setRackPanelTab(k)}
                                  className="px-3 py-2 text-[12.5px] font-bold -mb-px"
                                  style={{ color: rackPanelTab === k ? color : "var(--text-muted)", borderBottom: `2px solid ${rackPanelTab === k ? color : "transparent"}` }}>{l}</button>
                        ))}
                      </div>
                      {rackPanelTab === "bom" && (
                        !bi.exists ? <div className="py-6 text-center text-[12px]" style={{ color: "#b45309" }}>The {rack.bom.primary} BOM has not been created.</div>
                        : !lines.length ? <div className="py-6 text-center text-[12px]" style={{ color: "#b45309" }}>The {bi.key} BOM has no components yet. Add them in Edit BOM — nothing can be issued to this rack until then.</div>
                        : (
                          <div className="overflow-x-auto mt-2">
                            <table className="w-full text-[12px]" style={{ minWidth: 440 }}>
                              <thead><tr style={{ color: "var(--text-muted)" }}>{["#", "Item", "Required", "Available", "Status"].map((h) => <th key={h} className={`px-2 py-2 font-semibold ${h === "Item" || h === "#" ? "text-left" : "text-right"}`}>{h}</th>)}</tr></thead>
                              <tbody>
                                {lines.map((l) => (
                                  <tr key={l.code} style={{ borderTop: "1px solid var(--border-subtle)" }}>
                                    <td className="px-2 py-1.5" style={{ color: "var(--text-muted)" }}>{l.n}</td>
                                    <td className="px-2 py-1.5"><div className="font-semibold" style={{ color: "var(--text-strong)" }}>{l.name}</div><div className="font-mono text-[10px]" style={{ color: "var(--text-dim)" }}>{l.code}</div></td>
                                    <td className="px-2 py-1.5 text-right tabular-nums">{l.need} {l.unit}</td>
                                    <td className="px-2 py-1.5 text-right tabular-nums">{l.unknown ? "—" : `${l.have} ${l.unit}`}</td>
                                    <td className="px-2 py-1.5 text-right"><span className="text-[10.5px] font-bold px-2 py-0.5 rounded-full" style={l.ok ? { background: "rgba(21,128,61,0.10)", color: "#15803d" } : { background: "rgba(185,28,28,0.10)", color: "#b91c1c" }}>{l.unknown ? "Not in Item Master" : l.ok ? "Full" : `Short ${l.need - l.have}`}</span></td>
                                  </tr>
                                ))}
                              </tbody>
                              <tfoot><tr style={{ borderTop: "1px solid var(--border-subtle)" }}><td colSpan={5} className="px-2 py-2 text-[11.5px] font-bold" style={{ color: "var(--text-muted)" }}>Total ({lines.length} items)</td></tr></tfoot>
                            </table>
                          </div>
                        )
                      )}
                      {rackPanelTab === "stock" && (
                        <div className="py-3 space-y-2 text-[12px]">
                          {false ? (
                            crate.state === "filled"
                              ? <div className="rounded-lg px-3 py-2 font-semibold" style={{ background: "rgba(21,128,61,0.08)", color: "#15803d" }}>{rKey} crate is on this rack for {m.serialNo}.</div>
                              : <div className="rounded-lg px-3 py-2 font-semibold" style={{ background: "rgba(185,28,28,0.07)", color: "#b91c1c" }}>{crate.state === "pending" ? `${rKey} crate not filled yet for ${m.serialNo || m.bomKey || "this machine"}.` : `${rKey} BOM has no components yet — nothing to fill on this rack.`}</div>
                          ) : m ? (
                            pend.length ? (
                              <div className="rounded-lg px-3 py-2" style={{ background: "rgba(185,28,28,0.07)", color: "#b91c1c" }}>
                                <div className="font-bold mb-1">Still to collect for {m.serialNo || m.bomKey}</div>
                                {pend.map((p2, i) => <div key={i}>{p2.item || p2.name || p2.code}: {p2.pendingQty} {p2.unit || ""}</div>)}
                              </div>
                            ) : <div className="rounded-lg px-3 py-2 font-semibold" style={{ background: "rgba(21,128,61,0.08)", color: "#15803d" }}>Complete BOM stock is on this rack for {m.serialNo || m.bomKey}.</div>
                          ) : <div style={{ color: "var(--text-muted)" }}>This rack is empty. Store stock for the next {rack.bom.primary} set:</div>}
                          {lines.length > 0 && (
                            <div className="rounded-lg px-3 py-2" style={{ background: "rgba(17,24,39,0.03)" }}>
                              <div className="font-bold" style={{ color: "var(--text-strong)" }}>Store can make {bi.sets} more {rack.bom.primary} set{bi.sets === 1 ? "" : "s"}</div>
                              {bi.short.length > 0 && <div className="mt-1" style={{ color: "#b91c1c" }}>Short: {bi.short.map((x) => `${x.code} (need ${x.need}, have ${x.have})`).join(", ")}</div>}
                            </div>
                          )}
                        </div>
                      )}
                      {rackPanelTab === "serials" && <RackSerialsPanel machine={m} data={{ outwardLog, auditLog, items, pendingItems: pendingHandoverItems, allUsers, machineLog }} onCorrect={(isAdminUser || canStorePartSerials) ? onCorrectCriticalSerial : null} onAdd={(isAdminUser || canStorePartSerials) ? onAddCriticalSerial : null} onChangeMain={isAdminUser ? onChangeMachineSerial : null} />}{rackPanelTab === "history" && (
                        <div className="py-2">
                          {history.length === 0 ? <div className="py-6 text-center text-[12px]" style={{ color: "var(--text-muted)" }}>No history for this rack yet.</div> : (
                            <ol className="space-y-1.5">
                              {history.map((a, i) => (
                                <li key={i} className="text-[11.5px] rounded-lg px-3 py-2" style={{ background: "rgba(17,24,39,0.03)" }}>
                                  <div className="font-semibold" style={{ color: "var(--text-strong)" }}>{a.action}</div>
                                  <div className="text-[10.5px]" style={{ color: "var(--text-dim)" }}>{a.ts || a.timestamp ? new Date(a.ts || a.timestamp).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : ""}{a.user ? ` · ${a.user}` : ""}</div>
                                </li>
                              ))}
                            </ol>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="p-4 sm:p-5 space-y-3" style={{ borderTop: "1px solid var(--border-subtle)" }}>
                    {sl.status === "empty" && (
                      <div className="rounded-lg px-3 py-2 text-[12px] font-semibold" style={canFill ? { background: "rgba(21,128,61,0.08)", color: "#15803d" } : { background: "rgba(185,28,28,0.07)", color: "#b91c1c" }}>
                        {canFill ? `✓ All ${rack.bom.primary} items are available. Fill this rack.` : `⚠ ${fillWhy}.`}
                      </div>
                    )}
                    <div className="grid grid-cols-3 gap-2">
                      {[
                        { key: "fill", label: "＋ Fill Rack", sub: `Issues ${rack.bom.primary} · own serial`, ok: canFill, bg: "#1d4ed8", fn: doFill, why: sl.status === "empty" && !canFill ? rackFillShortWhy(ownChk, perm) : fillWhy },
                        { key: "assemble", label: `🔧 ${assembleLabel}`, sub: sl.status === "assembling" ? "Back on this rack" : "Start assembly work", ok: assembleOk && !rackHeld, bg: "#b45309", fn: doAssemble, why: assembleWhy },
                        { key: "send", label: "→ Transfer to Mechanical", sub: "Rack becomes empty", ok: sendOk && !rackHeld, bg: "#15803d", fn: doSend, why: rackHeld ? rackHeld : sl.status !== "assembled" ? "Assemble first" : !canSendFromRack ? "Admin / production head only" : "" },
                      ].map((b) => (
                        <div key={b.key} className="flex flex-col items-center gap-1">
                          <button type="button" data-action={b.key} disabled={!b.ok} onClick={b.fn} title={b.ok ? "" : b.why}
                                  className="rack-btn w-full rounded-xl px-2 py-3 text-[12.5px] font-black text-white disabled:cursor-not-allowed"
                                  style={{ background: b.bg, minHeight: 48 }}>{b.label}</button>
                          {/* 2026-11-02 — the reason a floor button is off is
                              readable on a tablet (no hover), not only in title. */}
                          <span data-rack-action-why={b.key} className="text-[10.5px] font-semibold text-center leading-tight break-words max-w-full" style={{ color: !b.ok && b.why ? "#64748b" : "var(--text-dim)" }}>{!b.ok && b.why ? b.why : b.sub}</span>
                        </div>
                      ))}
                    </div>
                    {/* 2026-11-01 — Pull Back from the rack. The same action,
                        permission (admin) and modal as the Production card:
                        it cancels the pending hand-over, keeps the machine on
                        this rack in Assembly and writes the history + audit.
                        It locks nothing — the machine can be finished and
                        sent again straight away, and no department's work,
                        transfer, acceptance or stage update is held up. */}
                    {ho && isAdminUser && onPullBackHandover && (
                      <button type="button" data-action="pullback"
                              onClick={() => { setRackPanel(null); setPullBack({ handover: ho, reason: "", busy: false, error: "" }); }} disabled={!!holdBlockMsg(m)} data-hold-blocked={holdBlockMsg(m) ? "pullback" : undefined}
                              title={holdBlockMsg(m) || "Admin: cancel this hand-over and return the machine to Assembly on this rack"}
                              className="w-full rounded-lg px-3 py-2 text-[11.5px] font-bold disabled:opacity-50 disabled:cursor-not-allowed"
                              style={{ color: "#b91c1c", border: "1px solid rgba(185,28,28,0.3)", background: "rgba(185,28,28,0.04)" }}>
                        ↩ Pull Back — return {m && (m.serialNo || m.bomKey)} to Assembly
                      </button>
                    )}
                    {canRemove && (
                      <button type="button" data-action="remove"
                              onClick={() => { setRackPanel(null); setRemoveRackConfirm({ machineId: m.id, serialNo: m.serialNo, bomKey: m.bomKey }); }} disabled={!!rackHeld} data-hold-blocked={rackHeld ? "remove" : undefined} title={rackHeld || undefined}
                              className="w-full rounded-lg px-3 py-2 text-[11.5px] font-bold disabled:opacity-50 disabled:cursor-not-allowed"
                              style={{ color: "#b91c1c", border: "1px solid rgba(185,28,28,0.3)", background: "rgba(185,28,28,0.04)" }}>
                        <LeadIcon e="🗑" />Remove From Rack — return both crates' stock
                      </button>
                    )}
                  </div>
                </FocusDialog>
              </div>
            );
          })()}

          {/* More sets on the rack than the layout has slots for — said out
              loud rather than silently dropped from view. */}
          {physicalFamilies.filter((f) => f.overflow > 0).map((f) => (
            <div key={f.id} className="mt-2 text-[10.5px] font-semibold" style={{ color: "#b45309" }}>
              <LeadIcon e="⚠" />{f.overflow} more {f.label} machine{f.overflow === 1 ? "" : "s"} than the M-{f.label} / R-{f.label} racks hold: {f.overflowMachines.map((m) => m.serialNo || m.bomKey).join(", ")} — use Fill on an empty slot to place one.
            </div>
          ))}

          {otherRacks.length > 0 && (
            <div className="mt-4">
              <div className="text-[10px] font-bold uppercase tracking-wide mb-2" style={{ color: "var(--text-dim)" }}>Other racks</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
              {otherRacks.map((r) => {
                const STATE = {
                  full:    { color: "#15803d", bg: "rgba(34,197,94,0.08)",  border: "rgba(34,197,94,0.3)",  label: "Full",    icon: "✓" },
                  partial: { color: "#b45309", bg: "rgba(245,158,11,0.08)", border: "rgba(245,158,11,0.3)", label: "Partial", icon: "◐" },
                  empty:   { color: "#b91c1c", bg: "rgba(239,68,68,0.06)",  border: "rgba(239,68,68,0.22)", label: "Empty",   icon: "○" },
                }[r.state];
                const pct = r.capacity > 0 ? Math.min(100, Math.round((r.ready / r.capacity) * 100)) : 0;
                // How many machines sitting on this rack are still short of
                // components. Surfaced on the card so the store sees it without
                // opening Start Production.
                const rackShortCount = rackMachinesFor(r.key).filter((m) => pendingForMachine(m).length > 0).length;
                const activateRack = () => { if (r.ready > 0) openStartProd(r); };
                return (
                  // role="button" wrapper so we can nest the actions ⋮ button
                  // inside without invalid <button>-inside-<button> HTML. The
                  // outer click + Enter/Space activate Start Production, same
                  // UX as before.
                  <div
                    key={r.key}
                    role="button"
                    tabIndex={r.ready > 0 ? 0 : -1}
                    onClick={activateRack}
                    onKeyDown={(e) => { if (r.ready > 0 && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); activateRack(); } }}
                    className="text-left rounded-xl p-4 transition-all relative outline-none"
                    style={{
                      background: STATE.bg,
                      border: `1px solid ${STATE.border}`,
                      cursor: r.ready > 0 ? "pointer" : "default",
                      opacity: r.ready > 0 ? 1 : 0.78,
                    }}
                    onMouseEnter={(e) => { if (r.ready > 0) e.currentTarget.style.transform = "translateY(-1px)"; }}
                    onMouseLeave={(e) => { e.currentTarget.style.transform = ""; }}
                  >
                    <div className="flex items-start justify-between mb-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-black text-slate-900">{r.key}</div>
                        <div className="text-[10px] text-slate-500 truncate mt-0.5">{r.label}</div>
                      </div>
                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        {rackShortCount > 0 && (
                          <span className="text-[9px] font-black px-1.5 py-0.5 rounded-full"
                                title={`${rackShortCount} machine(s) on this rack are still waiting for components`}
                                style={{ background: "rgba(217,119,6,0.16)", color: "#b45309", border: "1px solid rgba(217,119,6,0.35)" }}>
                            <LeadIcon e="⚠" />{rackShortCount} incomplete
                          </span>
                        )}
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full"
                              style={{ background: STATE.color + "22", color: STATE.color, border: `1px solid ${STATE.color}40` }}>
                          {STATE.icon} {STATE.label}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 mb-2.5">
                      <div>
                        <div className="text-[9px] text-slate-600 uppercase tracking-wide">Ready</div>
                        <div className="text-lg font-black" style={{ color: STATE.color }}>{r.ready}</div>
                      </div>
                      <div>
                        <div className="text-[9px] text-slate-600 uppercase tracking-wide">Capacity</div>
                        <div className="text-lg font-black text-slate-500">{r.configured ? r.capacity : "—"}</div>
                      </div>
                      <div>
                        <div className="text-[9px] text-slate-600 uppercase tracking-wide">Empty</div>
                        <div className="text-lg font-black text-slate-400">{r.configured ? r.empty : "—"}</div>
                      </div>
                    </div>

                    {r.configured && (
                      <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "rgba(17,24,39,0.06)" }}>
                        <div className="h-full transition-all" style={{ width: `${pct}%`, background: STATE.color }} />
                      </div>
                    )}
                    {!r.configured && (
                      <div className="text-[9px] text-slate-600 italic">Capacity not set — edit BOM to assign</div>
                    )}
                    {r.ready > 0 && (
                      <div className="mt-2 text-[10px] font-bold text-blue-400">▶ Click to start production</div>
                    )}
                  </div>
                );
              })}
            </div>
            </div>
          )}
        </div>
        )}

        {/* 2026-12-25 10:37 (owner: "I build the BOM from the top, I see the Rack right below it, keep it the same"): the page keeps its
            ORIGINAL order (Issue a BOM on top, Production Rack View below it, then the rest); the Factory line + Needs action
            are ONE compact block directly above the machine list. Department heads see it too (their own scoped lists). */}
        {deckOn && <div className="mtf-deck" data-mtf-deck>
        {deckOn && <DeferredBoard stamp={boardStamp} urgent={[filter, mtTab, deptPick, searchText]} render={() => (<FactoryLine staff={staffMode} nav={staffMode ? null : { cards: mtNavCards, tap: mtNavTap, breakdown: mtNavBreakdown }} summary={{ inProd: active.length, late: lateNow.filter((m) => !onHoldIds.has(String(m.id))).length, hold: onHold.length, ready: completed.length }} active={active} completed={completed} onRackMachines={onRackMachines} lateNow={lateNow} handovers={handovers} machineHandover={machineHandover} isAwaitingRelease={isAwaitingRelease} deptOf={ownerOf}
                                    filter={filter} mtTab={mtTab} deptPick={deptPick} allDepts={ALL_DEPTS} setFilter={setFilter} setMtTab={setMtTab} setDeptPick={setDeptPick} setSearchQ={setSearchQ} searching={!!searchText} noData={!dataReady} />
        )} />}
        {deckOn && <DeferredBoard stamp={boardStamp} render={() => (<NeedsAction rowsInput={{ active, completed, lateNow, onHold, pendingAccept, onRackMachines, pendingItems: pendingHandoverItems, machineHandover, isDispatched, deptOf: ownerOf }} noData={!dataReady} acts={{
          release: (m) => setHoldModal({ machine: m, release: true, reason: "", busy: false, error: "" }),
          canRelease: (m) => canReleaseMachine(m),
          accept: (h) => openAcceptModal(h),   // the open Accept sheet's backdrop covers this row, so no double open
          canAccept: (h, m) => !!h && h.status === "pending" && !m.holdActive && canAcceptHandover(canDo, h.toDepartment) && !!onAcceptHandover,
          finish: (m) => openFinishModal(m),
          canFinish: (m) => { const nx = nextDepartment(m.currentDepartment || m.stage); return !!nx && !m.pendingHandoverId && !m.holdActive && canFinishTransfer(canDo) && !!onFinishTransfer && !(m.trialGroupId && nx === "Ready"); },
          jobs: (m) => setJobsSheet(m.id),
          canDispatch: (m) => mayDispatch(m, dispatchApi),
          dispatch: (m) => openDispatchSheet(m),
          openCard: (m) => {
            const go = () => { const el = document.querySelector(`.mt-list-card[data-mt-mid="${m.id}"], [data-mt-group] [data-mt-mid="${m.id}"]`) || document.querySelector(`[data-mt-mid="${m.id}"]`);
              if (!el) return false; el.scrollIntoView({ behavior: window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
              el.classList.add("mt-arrive"); setTimeout(() => el.classList.remove("mt-arrive"), 1400); return true; };
            if (go()) return;
            setSearchQ(""); setMtTab("production");
            if (m.status === "completed") { setDeptPick(ALL_DEPTS); setFilter("completed"); } else { setFilter("active"); setDeptPick(ownerOf(m) || m.currentDepartment || m.stage); }   /* 2026-12-31 (rule 53): the card sits under its owner department */
            setTimeout(go, 160);
          },
        }} />
        )} />}
        </div>}

        {/* ── Which screen am I on ──
            The boxes above are the navigation, so the list says plainly what
            it is showing and how to get back to everything. */}
        {!staffMode && (() => {
          const view = mtTab === "transfer"
            ? { title: "Transfer & Accept", sub: filter === "hold" ? "past the accept deadline" : filter === "pendingAccept" ? "waiting for the next department" : "every machine still moving through the line" }
            : mtTab === "pending"
            ? { title: "Pending Jobs", sub: "parts and work still open, by machine" }
            : { title: MT_FILTER_LABELS[filter] || "All Machines",
                sub: filter === "active"    ? "in production right now"
                   : filter === "completed" ? "finished — Ready is the final stage"
                   : filter === "onRack"    ? "assembled, waiting for a production head to transfer them"
                   : filter === "held" ? "put on hold — release the hold to continue" : filter === "late" ? "accept overdue, or over the department time"
                   : filter === "partWait"  ? `waiting for ${partPick ? partPick.name : "a part"}`
                   : "every machine that has started production" };
          if (searchText) { view.title = `Search: "${searchQ.trim()}"`; view.sub = `${started.filter(searchHit).length} found`; }
          return (
            <div className="flex items-baseline gap-2 flex-wrap" data-view-header>
              <h2 className="text-[14px] font-black" style={{ color: "var(--text-strong)" }}>{view.title}</h2>
              <span className="text-[11px]" style={{ color: "var(--text-dim)" }}>{view.sub}</span>
              {(mtTab !== "production" || filter !== "all") && (
                <button type="button" data-view-clear onClick={() => { setMtTab("production"); setFilter("all"); }}
                        className="mt-chip ml-auto">All Machines ({started.length})</button>
              )}
            </div>
          );
        })()}

        {/* ── Empty state ── */}
        {/* 2026-12-24 (owner 15:40, MT bugs B fixes 1 + 4): loading cards until the first load has finished; then a
            search with no match says so (Clear the search), and an empty Active Builds while Ready / other machines exist
            says "No machines in production right now" instead of "No machines yet". Display only. */}
        {!staffMode && mtTab !== "pending" && tabList.length === 0 && !dataReady && <MtLoadingCards n={3} />}
        {dataReady && !staffMode && mtTab !== "pending" && tabList.length === 0 && searchText && (
          <div className="bg-white border border-slate-200 rounded-xl py-12 text-center" data-mt-empty="search">
            <div className="text-sm font-bold text-slate-900 mb-2">No machine matches &lsquo;{searchQ.trim()}&rsquo;</div>
            <button type="button" onClick={() => setSearchQ("")} className="mt-chip text-[13px]" data-mt-empty-clear>Clear the search</button>
          </div>
        )}
        {dataReady && !staffMode && mtTab !== "pending" && tabList.length === 0 && !searchText && filter === "active" && started.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-xl py-12 text-center" data-mt-empty="no-active">
            <div className="text-sm font-bold text-slate-900 mb-2">No machines in production right now{completed.length > 0 ? ` · ${completed.length} Ready` : ""}</div>
            <div className="flex items-center justify-center gap-2 flex-wrap">
              {completed.length > 0 && <button type="button" onClick={() => setFilter("completed")} className="mt-chip text-[13px]" data-mt-empty-ready>Show Ready ({completed.length})</button>}
            </div>
          </div>
        )}
        {dataReady && !staffMode && mtTab !== "pending" && tabList.length === 0 && !searchText && !(filter === "active" && started.length > 0) && (
          <div className="bg-white border border-slate-200 rounded-xl py-20 text-center">
            <div className="text-5xl mb-4">🔧</div>
            <div className="text-sm font-bold text-slate-900 mb-2">{filter !== "all" && filter !== "active" ? "No machines here" : "No machines yet"}</div>
            {filter !== "all" && filter !== "active" ? (
              <div className="text-[11px] text-slate-500">
                No machines under <strong>{MT_FILTER_LABELS[filter] || filter}</strong> right now.{" "}
                <button onClick={() => setFilter("all")} className="underline font-bold">Show all machines</button>
              </div>
            ) : (
              <div className="text-[11px] text-slate-500">
                Issue a BOM in Outward to add a machine.{" "}
                <button onClick={() => onNavigate("outward")}
                        className="text-blue-400 underline hover:text-blue-300 transition-colors">
                  Go to Outward →
                </button>
              </div>
            )}
          </div>
        )}

        {/* 2026-12-23 (owner 18:22, MT audit fix 13): department buttons over Active Builds — All (default) or one
            department. Display only (activeGroups.js); every card stays reachable through All. */}
        {/* 2026-12-25 15:04 (owner "decision aap lo"): the Factory line stations ARE these buttons (same setDeptPick, data-dept-chip,
            aria-pressed); the row is drawn only when a department has no station, so every filter stays reachable. */}
        {deptGroupOn && deptChips.length > 0 && deptChips.some((c) => !FLOW_DEPTS.includes(c.dept)) && (
          <div className="mt-dept-filter" role="group" aria-label="Show Active Builds of one department" data-dept-filter>
            {[{ dept: ALL_DEPTS, n: active.length }, ...deptChips].map((c) => (
              <button key={c.dept} type="button" className="mt-dept-chip" data-dept-chip={c.dept} aria-pressed={deptPickOn === c.dept}
                      onClick={() => setDeptPick(c.dept)}>
                {c.dept !== ALL_DEPTS && <StageIcon stage={c.dept} size={16} />}{c.dept === ALL_DEPTS ? "All" : c.dept}<span className="mt-dept-chip-n tabular-nums">{c.n}</span>
              </button>
            ))}
          </div>
        )}
        {!staffMode && mtTab === "production" && !searchText && <MtFilterBar filter={filter} dept={deptPickOn} allDepts={ALL_DEPTS} labels={MT_FILTER_LABELS} n={tabList.length}
                                                                         onClear={() => { setSearchQ(""); setMtTab("production"); setDeptPick(ALL_DEPTS); setFilter("active"); }} />}{/* 2026-12-25 11:52 (owner): "Showing Mechanical · 3 machines · Show all ×" right above the cards — display only; Show all = tap the selected station again */}
        {/* ── Machine cards ── */}
        {/* fast tap: the admin card list renders one beat after a tap, like the
            department board (see DeferredBoard). Card-local controls — the
            stage <select>, expand / stage-edit toggles — are passed as
            `urgent`, so changing them re-renders the list at once and the
            select never shows a stale value. */}
        {!staffMode && <DeferredBoard stamp={boardStamp} urgent={[stageMap, expanded, stageEditFor, cardRows.shown, cardDetails, phoneWidth]} render={() => (
        <div className="space-y-4">
          {tabList.slice(0, cardRows.shown).map((machine) => <MtCardTick key={machine.id} machineLog={machineLog} pageNow={nowTick} render={(nowTick, acceptLateNow) => {   /* 2026-12-18 (MT phone speed item 4): this card's own minute — same SafeBoundary inside */
            const curIdx   = stageIdx(machine.stage);
            const isComplete = machine.status === "completed";
            const isExpanded = expanded === machine.id;
            const selStage   = stageMap[machine.id] || "";
            // 2026-10-30 — READY is reached only through the Trial Certificate
            // (Trial → Ready) and its acceptance, never by a stage jump.
            const futureStages = MACHINE_STAGES.filter((s, i) => i > curIdx && s !== "Ready");
            const dispStage  = displayStageOf(machine);
            const stageColor = STAGE_COLORS[dispStage] || "#2E50D6";
            const pct = isComplete ? 100 : Math.round((curIdx / (MACHINE_STAGES.length - 1)) * 100);
            // Display-only stage index for the card stepper (see DISPLAY_STAGES).
            const dispIdx = DISPLAY_STAGES.indexOf(dispStage);
            // Phase 1 — open pending items, split by what they block.
            //   fault: someone found something wrong and called the department
            //          responsible. The machine stays put until it is fixed.
            //   owed:  a department handed the machine on but still owes work
            //          on it (a part on order). The machine moves; it just
            //          cannot reach Ready. Blocking transfer here would stall
            //          the line for a part nobody is waiting on yet.
            const machineOpenAll = (pendingHandoverItems || [])
              .filter((p) => sameId(p.machineId, machine.id) && pendingItemIsOpen(p));
            const machineOpenItems = machineOpenAll.filter((p) => p.kind !== "owed");
            // Parts that were short at BOM issue and have since been given out
            // of Pending Stock. Matched on serial number, the same way the
            // machine report already matches them.
            const arrivedItems = (auditLog || []).filter(
              (a) => a && a.type === "pending_fulfilled"
                  && machine.serialNo && String(a.serialNo || "") === String(machine.serialNo)
            );
            const cardHold = holdInfo(machine, allUsers); const tl = timelineFlags({ machine, hold: cardHold, handover: machineHandover(machine), nowMs: nowTick });   // 2026-12-14 13:37 (owner): stuck-stage pills, display only
            const cardRemarks = isComplete ? [] : machineRemarks({ machine, items: pendingHandoverItems, checklistResponses });
            const member = mergedGroupOf(tabList.slice(0, cardRows.shown), machine);   // 2026-12-21 13:42 (owner): drawn inside ONE joined card (JoinedGroupCard)

            return (
              <div key={machine.id} data-mt-mid={machine.id} className={`mt-card mt-list-card overflow-hidden${isComplete ? " mt-card-ready" : ""}`} data-pc-open={cardDetails.has(String(machine.id)) ? "" : undefined}>
                {(() => { const bh = machineHandover(machine); return <CardBand machine={machine} handover={bh} late={lateIdSet.has(String(machine.id))} onRack={onRackIds.has(String(machine.id)) || isAwaitingRelease(bh)} dispatched={isComplete && isDispatched(machine)} timer={isComplete || bh ? null : deptTimerOf(machine)} />; })()}{/* 2026-12-24 16:30 (owner, MT P1): one status band — green moving · amber waiting · red late / ON HOLD */}

                {/* ── Card header ── */}
                <div className="px-5 py-4">
                  <div className="mt-card-head flex items-start gap-4 flex-wrap">

                    {/* Machine identity — may shrink and wrap so a 360px phone
                        never pushes the stage pills past the screen edge. */}
                    <div className="mt-card-id flex items-center gap-3 min-w-0 max-w-full">
                      {/* Migration 061 — the BOM's machine photo replaces the
                          key tile when one is set; the tile is the fallback. */}
                      <BomPhotoThumb url={(bomDefs || {})[machine.bomKey]?.photoUrl} size={56}
                                     fallback={(
                        <div className={`mt-card-key w-11 h-11 rounded-xl flex items-center justify-center ${String(machine.bomKey || "").length > 5 ? "text-[8.5px]" : "text-[11px]"} font-black text-slate-900 flex-shrink-0 overflow-hidden whitespace-nowrap px-0.5`}
                             title={machine.bomKey}
                             style={{ background: stageColor + "1a", border: `1px solid ${stageColor}45`, textOverflow: "ellipsis" }}>
                          {machine.bomKey}
                        </div>
                      )} />
                      <div className="min-w-0">
                        <div className="mt-card-name text-sm font-bold text-slate-900">{machine.bomLabel}</div>
                        <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                          <span className="mt-card-sn text-[11px] font-mono font-black" style={{ color: "var(--text-strong)" }}
                                title={`Started ${machine.createdDate}${machine.completedDate ? ` · Ready ${formatReadyDate(machine.completedDate)}` : ""}`}>S/N: {machine.serialNo || "—"}</span>
                          {!(isComplete && machine.completedDate) && (   /* 2026-12-24 (owner 10:07, leftover F / N11): a Ready card says Ready once — the green "Ready · 20 Dec 2026" line below */
                          <span className="text-[12px] font-bold px-2 py-0.5 rounded-full"
                                style={{ background: stageColor + "18", color: stageColor, border: `1px solid ${stageColor}35` }}>
                            {dispStage}
                          </span>)}
                          {/* 2026-11-01 — the "Stage X of 4" chip and the % bar
                              both repeated the stepper beside them; the stepper
                              alone says where the machine is. */}
                          {arrivedItems.length > 0 && (
                            <span className="text-[9px] font-bold px-2 py-0.5 rounded-full"
                                  title={arrivedItems.map((a) => `${a.itemName || a.itemCode}${a.qty ? ` ×${a.qty}` : ""}`).join(", ")}
                                  style={{ background: "rgba(21,128,61,0.10)", color: "#15803d", border: "1px solid rgba(21,128,61,0.35)" }}>
                              <LeadIcon e="📦" />Material arrived ({arrivedItems.length})
                            </span>
                          )}
                        </div>
                        {isComplete && machine.completedDate && (
                          <div className="text-[12px] font-bold mt-0.5" style={{ color: "#15803d" }} data-ready-date>Ready · {formatReadyDate(machine.completedDate)}</div>
                        )}
                        {/* 2026-10-30 — live department timer: working time only
                            (Tuesdays and holidays pause it), the BOM target, the
                            deadline, and a delay alert once the target is passed. */}
                        {!isComplete && machine.stage !== "BOM Issued" && machine.departmentEnteredAt && (() => {
                          const dept = machine.currentDepartment || machine.stage;
                          const cfg = (machine.deptDurations && machine.deptDurations[dept]) || workflow.dept_durations[dept];
                          const target = (cfg && cfg.minutes) || 0;
                          const cardH = machineHandover(machine);   // 2026-12-24 (owner ~15:40): sent / on the rack → the sending department's time is frozen at the send
                          const tDept = machineDeptTimer(machine, target, cardTimerAt(cardH, nowTick));
                          const cardLate = cardTimerLate({ handover: cardH, awaitingRelease: isAwaitingRelease(cardH), acceptLate: !!cardH && acceptLateNow(cardH), isOverrun: tDept.isOverrun });   // = todayLate, the Late list's rule
                          const t = { ...tDept, isOverrun: cardLate && tDept.isOverrun };   // red "late" only when the Late list counts it
                          const closedToday = isClosedDay(nowTick);
                          const due = t.deadlineMs ? new Date(t.deadlineMs) : null;
                          const dueTxt = due ? `${fmtDate(due)} ${due.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "";
                          return (
                            <div className="flex items-center gap-1.5 flex-wrap mt-1 text-[10px]">
                              <span className={`mt-card-timer font-bold px-2 py-0.5 rounded-full${closedToday && !t.isOverrun ? " mt-timer-paused" : ""}`} data-card-timer-paused={closedToday ? "" : undefined} data-card-timer-late={cardLate ? "" : undefined} data-card-timer-sent={cardH ? "" : undefined} title={`${closedToday ? "Paused — closed day (timers count working days only) · " : ""}${cardH ? (isAwaitingRelease(cardH) ? "Finished · waiting release from the rack · " : `Sent to ${cardH.toDepartment || "the next department"} · `) : ""}Working time in ${dept} · target ${formatDuration(target)}${due && !t.isOverrun && !cardH ? ` · due ${dueTxt}` : ""}`}
                                    style={cardLate ? { background: "rgba(239,68,68,0.1)", color: "#b91c1c", border: "1px solid rgba(239,68,68,0.35)" } : { background: "rgba(21,128,61,0.08)", color: "#15803d", border: "1px solid rgba(21,128,61,0.3)" }}>
                                <LeadIcon e={closedToday ? "⏸" : "⏱"} />{cardTimerText({ actual: formatDuration(t.actualMinutes), target: formatDuration(target), over: formatDuration(t.overrunMinutes), late: !!t.isOverrun, paused: !!closedToday })}{cardLate && !t.isOverrun ? " · accept late" : ""}{/* 2026-12-17 11:15 (owner): plain-English late chip, same numbers */}
                              </span>
                              {/* 2026-11-03 — said once, next to the Today line; kept here (hidden) as the per-card hook. */}
                              {closedToday && <span data-card-closed-day className="mt-closed-chip font-bold px-2 py-0.5 rounded-full" style={{ background: "rgba(99,102,241,0.1)", color: "#4338ca" }}>⏸ paused — closed day</span>}
                            </div>
                          );
                        })()}
                      </div>
                    </div>

                    {phoneWidth && <button type="button" className="mt-pc-toggle" data-card-details={machine.id} aria-expanded={cardDetails.has(String(machine.id))}
                            aria-label={cardDetails.has(String(machine.id)) ? "Hide details" : "Show details: stages"} onClick={() => toggleCardDetails(machine.id)}>
                      <span>{cardDetails.has(String(machine.id)) ? "Less" : "Details"}</span><ChevronDown size={16} strokeWidth={2.4} aria-hidden="true" />
                    </button>}{/* 2026-12-21 (owner 18:21, sweep item 6): phone-only Details toggle (usePhoneWidth; world-ui.css) */}
                    {/* Progress timeline — display only. Production stages are
                        Mechanical → Electrical → Trial → Ready (final); the
                        BOM Issued / Assembly phase is shown as the status pill
                        above, not as a stage. MACHINE_STAGES and every handler
                        are unchanged. Hidden for a floor login, who only acts on
                        their own stage. 2026-12-24 (leftover F): finished = a Ready card, its done steps are one green. */}
                    {!isFloorLogin && (
                    <CardStepper dispIdx={dispIdx} held={!!cardHold} flags={tl} mid={machine.id} jobs={machineOpenAll.length} onJobs={() => setJobsSheet(machine.id)} machineStage={machine.stage} finished={!!isComplete} />
                    )}
                    <JourneyRow noPdf={!!isComplete} machine={machine} handovers={handovers} nowMs={nowTick} canPdf={isAdminUser || isDeptHead || !!canDo("machines", "release")} pdfData={{ pendingHandoverItems, checklistResponses, attachments, auditLog, allUsers, settings, generatedBy: currentUser?.fullName || currentUser?.name || currentUser?.username || "" }} />{/* 2026-12-18 (owner 11:13 / 11:22): time in each department + History PDF (admin / heads) */}{/* 2026-12-24 (owner 10:07, leftovers 1): on a Ready card the History PDF button moves to the grey "Documents" row below */}

                    {/* 2026-12-14 (owner 11:54 / 11:57) — a full-width red ON HOLD banner (department, reason, who, since) and the checklist remarks travelling with the machine. */}
                    {!isComplete && cardHold && <HoldBanner hold={cardHold} mid={machine.id} />}
                    {!isComplete && machine.holdActive && canReleaseMachine(machine) && <PartArrivedHoldLine machine={machine} items={items} jobs={pendingHandoverItems} pendingLog={pendingLog} machines={machineLog} onRelease={() => setHoldModal({ machine, release: true, reason: "", busy: false, error: "" })} />}{/* 2026-12-17 (owner 16:26): "Part has arrived — you can release the hold" (same gate + sheet as Release hold) */}
                    {cardRemarks.length > 0 && <RemarksNote remarks={cardRemarks} mid={machine.id} onMore={() => setJobsSheet(machine.id)} />}
                    {/* Actions — max-w-full so the row wraps on a phone instead
                        of being clipped by the card's overflow-hidden. */}
                    <div className="mt-card-actions flex items-center gap-2 flex-wrap max-w-full">
                      {/* 2026-12-17 11:15 (owner: "TO JITNI GALTI DIKH RAHI HE VO SAB THIK KAR DO ...") — the DOM order matches the visual
                          order (main · Report · Hold · Jobs · records · Delete), so Tab and screen readers follow what is seen. */}
                      {/* 2026-11-02 — manual ON HOLD / Release, straight on the
                          card. Same permission the database enforces: Admin,
                          or Finish & Transfer / Update Stage. The automatic
                          "hand-over not accepted in time" hold is separate. */}
                      {machine.holdActive && (
                        <span data-card-hold-badge={machine.id} data-act="main" className="text-[10px] font-black px-2 py-1 rounded-lg"
                              style={{ background: "rgba(239,68,68,0.15)", color: "#dc2626", border: "1px solid rgba(239,68,68,0.45)" }}
                              title={`Put on hold${machine.holdAt ? ` ${new Date(machine.holdAt).toLocaleString()}` : ""}: ${machine.holdReason || "no reason recorded"}`}>
                          <LeadIcon e="⏸" />ON HOLD{machine.holdReason ? ` · ${machine.holdReason.length > 40 ? `${machine.holdReason.slice(0, 40)}…` : machine.holdReason}` : ""}
                        </span>
                      )}
                      {/* 2026-12-17 11:15 (owner) — DOM order = what you see: Release hold (main) here, Put on hold after Report Issue; same gate as before: (machine.holdActive ? canReleaseMachine : canHoldMachine) */}
                      {!isComplete && machine.holdActive && canReleaseMachine(machine) && (
                        <button data-needs-net type="button" data-card-release-hold={machine.id} data-act="main"
                                  onClick={() => setHoldModal({ machine, release: true, reason: "", busy: false, error: "" })}
                                  className="wu-cardbtn wu-cardbtn-ok"
                                  title="Release this machine from ON HOLD">
                            <LeadIcon e="▶" />Release hold{/* 2026-12-17 10:56 (owner: one name per action, review item 1) */}
                          </button>
                      )}
                      {!isComplete && nextDepartment(machine.currentDepartment || machine.stage) && !machine.pendingHandoverId && !machine.holdActive && canFinishTransfer(canDo) && onFinishTransfer && !memberHidesReadyFinish(member, nextDepartment(machine.currentDepartment || machine.stage)) && (
                        <button data-needs-net onClick={() => openFinishModal(machine)} data-act="main"
                                className={`font-black text-white rounded-lg transition-all ${isFloorLogin ? "text-[14px] px-5 py-2.5" : "text-[11px] px-3 py-1.5"}`}
                                style={{ background: "#15803d", boxShadow: "0 1px 2px rgba(17,24,39,0.14)", color: "#ffffff" }}
                                title={`Finish ${machine.currentDepartment || machine.stage} → ${nextDepartment(machine.currentDepartment || machine.stage)}`}>
                          {nextDepartment(machine.currentDepartment || machine.stage) ? `Finish → ${nextDepartment(machine.currentDepartment || machine.stage)}` : "Finish & Transfer →"}{/* 2026-12-17 10:56 (owner, item 1): one name for every role */}
                        </button>
                      )}
                      {machine.pendingHandoverId && (() => {
                        const h = (handovers || []).find((x) => sameId(x.id, machine.pendingHandoverId) && x.status === "pending");
                        // Migration 036 — parked on the rack. Nobody has been
                        // asked to accept it yet, so no clock and no alarm;
                        // the production head decides when it moves.
                        if (h && isAwaitingRelease(h)) {
                          return (
                            <div className="flex items-center gap-2 flex-wrap" data-act="main">
                              <span className="text-[10px] font-black px-2 py-1 rounded-lg"
                                    style={{ background: "rgba(99,102,241,0.12)", color: "#4f46e5", border: "1px solid rgba(99,102,241,0.4)" }}>
                                On rack · assembled
                              </span>
                              <span className="text-[10px] text-slate-500">Assembled · Ready on {machine.rackSlot ? slotLabel(machine.rackSlot) : "the rack"} — {canDo("machines", "release") || isAdminUser ? "transfer it from the Rack View" : "an admin transfers it from the Rack View"}</span>
                              {isAdminUser && onPullBackHandover && (
                                <button type="button" onClick={() => setPullBack({ handover: h, reason: "", busy: false, error: "" })}
                                        disabled={!!holdBlockMsg(machine)} data-hold-blocked={holdBlockMsg(machine) ? "pullback" : undefined}
                                        title={holdBlockMsg(machine) || "Admin: cancel this hand-over and return the machine to Assembly"}
                                        className="text-[11px] font-bold px-3 py-1.5 rounded-lg border transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                                        style={{ background: "rgba(239,68,68,0.06)", border: "1px solid rgba(239,68,68,0.35)", color: "#b91c1c" }}>
                                  ↩ Pull back
                                </button>
                              )}
                            </div>
                          );
                        }
                        const machineOverdue = h && acceptLateNow(h);
                        // 2026-10-31 — direct acceptance: the receiving
                        // department accepts from the machine card itself.
                        // Same modal, same checks (checklist, team, password,
                        // hold reason) as Transfer & Accept; the modal and
                        // the accept handler refuse a second acceptance.
                        // 2026-11-02 — Accept is on EVERY machine card that is
                        // waiting for the receiving department, on whichever
                        // tab it is shown (Production, Transfer & Accept,
                        // ...): no need to go to another screen. Same role /
                        // department check as before (canAcceptHandover).
                        const cardCanAccept = !!h && h.status === "pending" && !machine.holdActive && canAcceptHandover(canDo, h.toDepartment) && !!onAcceptHandover;
                        return (
                          <div className="flex items-center gap-2 flex-wrap" data-act="main">
                            {machineOverdue ? (
                              <span className="text-[10px] font-black px-2 py-1 rounded-lg"
                                    style={{ background: "rgba(239,68,68,0.15)", color: "#dc2626", border: "1px solid rgba(239,68,68,0.45)" }}>
                                <LeadIcon e="🚦" />ON HOLD{h ? ` · waiting for ${h.toDepartment} to accept` : ""}
                              </span>
                            ) : (
                              <span className="mt-await-pill text-[10px] font-black px-2 py-1 rounded-lg"
                                    style={{ background: "rgba(217, 119, 6,0.12)", color: "#92400e", border: "1px solid rgba(217, 119, 6,0.35)" }}>
                                <LeadIcon e="⏳" />Awaiting accept{h ? ` · ${h.toDepartment}` : ""}
                              </span>
                            )}
                            {/* 2026-12-17 14:04 (owner approved batch 3, item 2) — admin / super admin pull back straight from the card:
                                the SAME dialog and handler as the Pending Acceptance list (setPullBack → onPullBackHandover), same hold gate. */}
                            {h && isAdminUser && onPullBackHandover && (
                              <button type="button" data-card-pullback={h.id} onClick={() => setPullBack({ handover: h, reason: "", busy: false, error: "" })}
                                      disabled={!!holdBlockMsg(machine)} data-hold-blocked={holdBlockMsg(machine) ? "pullback" : undefined}
                                      title={holdBlockMsg(machine) || "Admin: cancel this hand-over and return the machine to the sending department"}
                                      className="mt-card-pullback text-[11px] font-bold px-3 py-1.5 rounded-lg border transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                                      style={{ background: "rgba(239,68,68,0.06)", border: "1px solid rgba(239,68,68,0.35)", color: "#b91c1c" }}>
                                ↩ Pull back
                              </button>
                            )}
                            {cardCanAccept && (
                              <button data-needs-net type="button" data-card-accept={h.id}
                                      onClick={() => { if (!acceptModal) openAcceptModal(h); }}
                                      disabled={!!acceptModal}
                                      className="text-[11px] font-black text-white px-3 py-1.5 rounded-lg transition-all disabled:opacity-50"
                                      style={{ background: "#15803d", boxShadow: "0 1px 2px rgba(17,24,39,0.14)", color: "#ffffff" }}
                                      title={machineOverdue ? `ON HOLD — accept this machine into ${h.toDepartment} to release it (a reason is required)` : `Accept this machine into ${h.toDepartment}`}>
                                {h.toDepartment ? `Accept into ${h.toDepartment}` : "Accept"}{/* 2026-12-17 10:56 (owner, item 1): one name for every role; overdue still says ON HOLD on the pill beside it */}
                                {machineOverdue && <span className="mt-accept-sub" data-accept-releases-hold={h.id}>· releases hold · reason needed</span>}{/* 2026-12-17 14:04 (owner, batch 3 A): visible on phones too, not only in the tooltip */}
                              </button>
                            )}
                          </div>
                        );
                      })()}
                      {/* Phase 1 — admin-only, and only while the card is open
                          (History). Update Stage bypasses the entire handover
                          chain; operators must use Finish & Transfer so the
                          signature, checklist and rating are always captured.
                          Keeping it behind History takes the select + button
                          off every card without removing the escape hatch. */}
                      {isExpanded && !isComplete && futureStages.length > 0 && isAdminUser && canDo("machines","updateStage") && !machine.pendingHandoverId
                        && !(handovers || []).some((h) => h && h.status === "pending" && sameId(h.machineId, machine.id)) && (
                        !sameId(stageEditFor, machine.id) ? (
                          <button type="button" data-stage-edit-toggle={machine.id} onClick={() => setStageEditFor(machine.id)}
                                  disabled={!!holdBlockMsg(machine)} data-hold-blocked={holdBlockMsg(machine) ? "stage" : undefined}
                                  className="text-[11px] font-bold px-3 py-1.5 rounded-lg border transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                                  style={{ borderColor: "rgba(17,24,39,0.12)", color: "#475569", background: "var(--surface-card)" }}
                                  title={holdBlockMsg(machine) || "Admin correction — moves the stage without the hand-over"}>
                            Change stage (admin)
                          </button>
                        ) : (
                        <>
                          <select value={selStage} data-stage-edit-select={machine.id}
                                  onChange={(e) => setStageMap((p) => ({ ...p, [machine.id]: e.target.value }))}
                                  className="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1.5 text-[11px] text-slate-500 outline-none"
                                  style={{ background: "var(--surface-elevated)" }}>
                            <option value="">Update Stage</option>
                            {futureStages.map((s) => <option key={s} value={s}>{s}</option>)}
                          </select>
                          <button onClick={() => handleStageUpdate(machine)}
                                  disabled={!selStage || !!holdBlockMsg(machine)} title={holdBlockMsg(machine) || undefined}
                                  className="text-[11px] font-bold px-3 py-1.5 rounded-lg border transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                                  style={{ background: selStage ? "#2640B0" : "transparent", borderColor: selStage ? "rgba(46, 80, 214,0.4)" : "rgba(17,24,39,0.10)", color: selStage ? "white" : "#6b7280" }}>
                            Update
                          </button>
                          <button type="button" onClick={() => setStageEditFor(null)} aria-label="Close stage change"
                                  className="text-[11px] font-bold px-2 py-1.5 rounded-lg border transition-all"
                                  style={{ borderColor: "rgba(17,24,39,0.10)", color: "#6b7280" }}>✕</button>
                        </>
                        )
                      )}
                      {/* Phase A — Finish & Transfer (handover flow). Shown only when:
                          (a) the machine isn't complete, (b) a next department exists,
                          (c) there's no handover already pending for this machine,
                          (d) the user has the permission, and (e) the parent passed
                          the handler. Lives next to Update Stage so operators can
                          pick either flow during the Phase A rollout. */}
                      {/* Migration 028 — During-Work checks button. Visible
                          only when THIS machine's current department has a
                          configured during_work template. Non-blocking —
                          operator can submit anytime between Accept and
                          Finish & Transfer. */}
                      {!isComplete && !machine.pendingHandoverId && onSubmitDuringWorkChecklist
                        && pickTemplate(checklistTemplates, machine.bomKey, machine.currentDepartment || machine.stage, "during_work") && (
                        <button onClick={() => openDuringWorkModal(machine)} data-card-checklist={machine.id}
                                className="mt-checklist-btn text-[11px] font-black text-white px-3 py-1.5 rounded-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                                style={{ background: "var(--mtx-go, #12804A)", boxShadow: "0 1px 2px rgba(17,24,39,0.14)", color: "#ffffff" }}
                                disabled={!!holdBlockMsg(machine)} data-hold-blocked={holdBlockMsg(machine) ? "checklist" : undefined} title={holdBlockMsg(machine) || "During-Work Checks"}>
                          <ClipboardList size={16} aria-hidden="true" />{checklistLabel(checklistLeftOf(machine))}{/* 2026-12-17 14:04 (owner, batch 3 item 4): one name + one green style for every role */}<CkProgress p={checklistProgressFor(duringTemplateOf(machine), checklistResponses, machine)} />
                        </button>
                      )}
                      {/* Phase 1 — report a fault to the department responsible (Trial calls
                          Mechanical back without the machine moving backwards, which is how Shantaz works). */}
                      {!isComplete && machine.stage !== "BOM Issued" && !machine.pendingHandoverId && onRaisePendingItem && canDo("machines","accept") && (
                        <button onClick={() => { setRaiseModal({ machine }); setRaiseText(""); setRaiseDept(""); setRaiseErr(""); setRaisePart(emptyPendingJob()); }}
                                className="text-[11px] font-bold px-3 py-1.5 rounded-lg border transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                                style={{ background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.35)", color: "#dc2626" }}
                                disabled={!!holdBlockMsg(machine)} data-hold-blocked={holdBlockMsg(machine) ? "issue" : undefined} title={holdBlockMsg(machine) || "Report a fault and call the department responsible"}>
                          <AlertOctagon size={16} aria-hidden="true" />Report Issue
                        </button>
                      )}
                      {!isComplete && !machine.holdActive && canHoldMachine(machine) && (
                        <button data-needs-net type="button" data-card-hold={machine.id}
                                  onClick={() => setHoldModal({ machine, release: false, reason: "", busy: false, error: "" })}
                                  className="wu-cardbtn wu-cardbtn-bad"
                                  title="Put this machine ON HOLD (a reason is required)">
                            <LeadIcon e="⏸" />Put on hold
                          </button>
                      )}
                      {/* 2026-11-01 — issues and pending jobs are TRACKING, not gates: no "Blocked · N open issues" /
                          "Cannot be Ready" buttons; an open item never freezes Finish & Transfer, accept or a stage update.
                          What is outstanding shows as the clickable chip below (the drawer, where it is marked resolved). */}
                      <TrialGroupControls machine={machine} machineLog={machineLog} api={trialGroupApi} />{/* Migration 032 — Certificate view button for Trial-completed machines */}
                      {!isComplete && machine.trialCertificate && canFinishTransfer(canDo) && onUpdateTrialCertificate && (
                        <button type="button" data-cert-edit onClick={() => setTrialCertModal({ machine, editOnly: true })}
                                disabled={!!holdBlockMsg(machine)} data-hold-blocked={holdBlockMsg(machine) ? "cert" : undefined}
                                className="text-[10px] font-bold px-2 py-1.5 rounded-lg border transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                                style={{ background: "rgba(217,119,6,0.10)", border: "1px solid rgba(217,119,6,0.35)", color: "#b45309" }}
                                title={holdBlockMsg(machine) || "Complete or correct the Trial Certificate"}>
                          <LeadIcon e="✎" />Certificate
                        </button>
                      )}
                      {/* 2026-12-17 10:56 (owner: "LIVE K LIA HA HE", review item 4) — ONE amber Jobs row per card:
                          the open-issue summary, Mark jobs done · N (the checklist drawer), Missing parts, the
                          completed-jobs record and View pending (N) (the sheet) sit together. Same buttons, same
                          gates, same handlers; only grouped and named apart. A zero count stays visible, muted. */}
                      <div className="mt-jobs-row" data-card-jobs-row={machine.id} data-jobs-open={machineOpenAll.length}>
                        <span className="mt-jobs-label">Jobs{machineOpenItems.length > 0 && (
                          <span className="mt-jobs-sum is-bad" data-card-jobs-sum={machine.id}>{`${machineOpenItems.length} open issue${machineOpenItems.length === 1 ? "" : "s"}${machineOpenAll.length > machineOpenItems.length ? ` · ${machineOpenAll.length - machineOpenItems.length} owed` : ""}`}</span>
                        )}</span>
                      {/* 2026-10-31 / 2026-11-01 — the one chip for everything
                          still open on this machine. It opens the drawer with
                          the full detail and the Part received / Work completed
                          actions, so an open issue can be read and resolved
                          from the card without ever gating the workflow. */}
                      {machineOpenAll.length > 0 && (
                        <button type="button" data-card-jobs={machine.id} data-card-issues={machineOpenItems.length || undefined}
                                onClick={() => setJobsDrawer(machine.id)}
                                className="text-[10px] font-black px-2.5 py-1.5 rounded-lg border transition-all"
                                style={{ background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.35)", color: "#b91c1c" }}
                                title={`${machineOpenItems.length ? `${machineOpenItems.length} open issue${machineOpenItems.length === 1 ? "" : "s"} · ` : ""}${machineOpenAll.length} item${machineOpenAll.length === 1 ? "" : "s"} open on ${machine.serialNo || machine.bomKey} — tap to see the detail and mark them resolved. Tracking only: nothing is blocked.`}>
                          {machineOpenItems.length > 0 ? <LeadIcon e="⚠" /> : <ClipboardList size={16} aria-hidden="true" />}{`Mark jobs done · ${machineOpenAll.length}`}{/* 2026-12-17 14:04 (owner, batch 3 B): no ✅ while jobs are open */}
                        </button>
                      )}
                      {/* 2026-12-07 (owner) — parts short at BOM issue (rack or
                          direct) follow the machine: named on its card, tap opens
                          the same drawer with Part received. Display only. */}
                      {notIssuedOpenFor(machine).length > 0 && (
                        <button type="button" data-card-missing={machine.id} onClick={() => setJobsDrawer(machine.id)}
                                className="mt-missing-chip text-[10px] font-bold px-2.5 py-1.5 rounded-lg border text-left"
                                style={{ background: "rgba(217,119,6,0.08)", border: "1px solid rgba(217,119,6,0.35)", color: "#b45309" }}
                                title={notIssuedOpenFor(machine).map(missingLabel).join(", ")}>
                          <MissingPhotos jobs={notIssuedOpenFor(machine)} photoFor={partPhotoFor(items)} /><span className="mt-missing-text">Missing: {notIssuedOpenFor(machine).slice(0, 2).map(missingLabel).join(", ")}{notIssuedOpenFor(machine).length > 2 ? ` +${notIssuedOpenFor(machine).length - 2} more` : ""}</span>
                        </button>
                      )}
                      {/* 2026-11-02 — completed jobs stay visible: the same drawer shows who completed what, and when. */}
                      {machineOpenAll.length === 0 && (pendingHandoverItems || []).some((p) => sameId(p.machineId, machine.id)) && (
                        <button type="button" data-card-jobs-done={machine.id} data-act="records" onClick={() => setJobsDrawer(machine.id)}
                                className="text-[10px] font-bold px-2.5 py-1.5 rounded-lg border transition-all"
                                style={{ background: "rgba(22,163,74,0.06)", border: "1px solid rgba(22,163,74,0.3)", color: "#15803d" }}
                                title="All pending jobs on this machine are completed — tap to see the completion details">
                          <LeadIcon e="✅" />All jobs done · {(pendingHandoverItems || []).filter((p) => sameId(p.machineId, machine.id)).length}
                        </button>
                      )}
                      {/* 2026-12-14 (owner 11:57: put the pending jobs option there) — View pending (N), the sheet; 3D stays on the staff photo badge. */}
                        <PendingJobsButton machine={machine} count={machineOpenAll.length} hold={!!cardHold} onOpen={() => setJobsSheet(machine.id)} />
                      </div>
                      {isComplete && machine.trialCertificate && (
                        <button onClick={() => setTrialCertViewModal(machine)} data-act="records"
                                className="text-[10px] font-bold text-slate-900 px-2 py-1.5 rounded-lg border transition-all"
                                style={{ background: "rgba(6,182,212,0.12)", border: "1px solid rgba(6,182,212,0.35)", color: "#0e7490" }}
                                title="View Trial Certificate">
                          <LeadIcon e="📋" />Certificate
                        </button>
                      )}
                      {isComplete && <DispatchButton machine={machine} api={dispatchApi} />}{/* 2026-12-18 (owner 11:18): Dispatch on a Ready card */}
                      {isComplete && canOpenRep("company") && (
                        <button type="button" data-card-report={machine.id} onClick={() => setReportMachineId(machine.id)} data-act="records"
                                className="text-[11px] font-black px-3 py-1.5 rounded-lg border transition-all"
                                style={{ background: "rgba(21,128,61,0.08)", border: "1px solid rgba(21,128,61,0.35)", color: "#15803d" }}
                                title="Company full report — BOM to Ready, internal">
                          Company report
                        </button>
                      )}
                      {canOpenRep("customer") && (
                        <button type="button" data-card-customer-report={machine.id} data-act="records" onClick={() => openReport("customer", machine.id)}
                                className="text-[11px] font-black px-3 py-1.5 rounded-lg border transition-all"
                                style={{ background: "var(--surface-card)", border: "1px solid var(--border-rim)", color: "var(--text-strong)" }}
                                title="Customer report — clean PDF to send to the customer">
                          <LeadIcon e="📄" />Customer report
                        </button>
                      )}
                      {isComplete && <JourneyRow placement="docs" machine={machine} handovers={handovers} nowMs={nowTick} canPdf={isAdminUser || isDeptHead || !!canDo("machines", "release")} pdfData={{ pendingHandoverItems, checklistResponses, attachments, auditLog, allUsers, settings, generatedBy: currentUser?.fullName || currentUser?.name || currentUser?.username || "" }} />}{/* 2026-12-24 (owner 10:07, leftovers 1): Ready card — History PDF in the grey "Documents" row (same button, same gate) */}
                      <MachineSerialsButton machine={machine} data={{ outwardLog, auditLog, items, pendingItems: pendingHandoverItems, allUsers, machineLog }} onCorrect={(isAdminUser || canStorePartSerials) ? onCorrectCriticalSerial : null} onAdd={(isAdminUser || canStorePartSerials) ? onAddCriticalSerial : null} onChangeMain={isAdminUser ? onChangeMachineSerial : null} />
                      <button onClick={() => setExpanded(isExpanded ? null : machine.id)} data-card-history={machine.id} data-act="records"
                              className="text-[10px] font-bold text-slate-500 hover:text-slate-700 px-2 py-1.5 rounded-lg border border-slate-200 hover:border-white/20 transition-all">
                        <History size={16} aria-hidden="true" />{isExpanded ? "Hide" : "History"}
                      </button>
                      {/* 2026-11-03 — Super Admin only: delete an Active Build or a Ready machine. The database function refuses anyone else. */}
                      {currentUser?.role === "super_admin" && onDeleteMachine && machine.stage !== "BOM Issued" && (
        <button type="button" data-card-delete={machine.id} data-act="danger"
                onClick={() => setDeleteModal({ machine, reason: "", busy: false, error: "" })}
                className="wu-cardbtn wu-cardbtn-bad"
                title="Delete this machine (Super Admin only)">
          <Trash2 size={13} className="inline -mt-0.5 mr-1" aria-hidden="true" />Delete
        </button>
      )}
                      {/* 2026-12-16 00:12 (owner: every button visible, tidy groups main · work · records · danger, mtPolish.css) */}<i className="mt-act-sep" data-sep="1" aria-hidden="true" /><i className="mt-act-sep" data-sep="2" aria-hidden="true" /><i className="mt-act-sep" data-sep="3" aria-hidden="true" />
                      {/* 2026-12-23 (owner 18:22, MT audit fix 12): the three rows are named — main action, work, then a grey "Records" row (History, PDFs, reports, serials, Delete). Every button stays on the card (mtRows1223.css). */}<span className="mt-records-label" data-records-label aria-hidden="true">{isComplete ? "Documents" : "Records"}</span>{/* 2026-12-24 (leftover F / N11): on a Ready card the grey row holds its documents together (Certificate, reports, serials, History) */}
                    </div>
                  </div>
                </div>

                {/* ── Stage History + Phase B pending items + attachments ── */}
                {isExpanded && (() => {
                  const machineAttachments = (attachments || []).filter((a) => sameId(a.machineId, machine.id));
                  const machinePendingItems = (pendingHandoverItems || []).filter((p) => sameId(p.machineId, machine.id));
                  const openItems = machinePendingItems.filter(pendingItemIsOpen);
                  const machineRatings = (deptRatings || []).filter((r) => sameId(r.machineId, machine.id));
                  const ratingSummary = summarizeMachineRatings(machineRatings);
                  return (
                  <div className="px-5 pb-5 pt-1" style={{ borderTop: "1px solid rgba(17,24,39,0.04)" }}>
                    {/* 2026-12-14 (owner 11:57) — the machine detail shows the same overview as the Pending jobs sheet. */}
                    <JourneyRow placement="history" machine={machine} handovers={handovers} nowMs={nowTick} canPdf={isAdminUser || isDeptHead || !!canDo("machines", "release")} pdfData={{ pendingHandoverItems, checklistResponses, attachments, auditLog, allUsers, settings, generatedBy: currentUser?.fullName || currentUser?.name || currentUser?.username || "" }} />{/* 2026-12-18 option B: phones show the journey line + History PDF here, not on the card */}
                    <div className="mjs-inline" data-detail-jobs-overview={machine.id}><div className="mjs-inline-t">Pending jobs · parts and departments</div>
                      <MachineJobsBody view={machineJobsView({ machine, items: pendingHandoverItems, checklistResponses, users: allUsers })} users={allUsers} photoFor={partPhotoFor(items)} canReceive={canReceiveJob} onReceive={onReceivePendingItem ? (p) => setJobAction({ item: p, action: "receive", notes: "", busy: false, error: "" }) : null} /></div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                      {/* ── Phase 1 — Production report ──
                          Where this machine stalled and why, pulled from data
                          already recorded: each department's handover timings,
                          its acceptance delay, and the rating that fell out of
                          them. The point is not to score people — it is to
                          find the step that keeps costing time, so the cause
                          can be fixed. */}
                      <div className="md:col-span-2">
                        <div className="flex items-baseline gap-3 flex-wrap mb-3">
                          <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wide">Production report</div>
                          {canOpenRep("company") && <button type="button" data-history-report={machine.id} onClick={() => setReportMachineId(machine.id)}
                                  className="text-[11px] font-bold px-2.5 py-1 rounded-lg border ml-auto"
                                  style={{ borderColor: "var(--border-rim)", color: "var(--text-strong)", background: "var(--surface-card)" }}>
                            Company full report
                          </button>}
                          {/* Customer report: one button, on the card row above (2026-11-03). */}
                          {ratingSummary.average != null && (
                            <span className="text-[12px] font-black" style={{ color: ratingSummary.average >= 4.5 ? "#15803d" : ratingSummary.average >= 3.5 ? "#b45309" : "#dc2626" }}>
                              {formatRatingBadge(Math.round(ratingSummary.average))} {ratingSummary.average} / 5
                            </span>
                          )}
                        </div>
                        {(() => {
                          const hs = (handovers || [])
                            .filter((h) => sameId(h.machineId, machine.id))
                            .slice().sort((a, b) => String(a.sentAt || "").localeCompare(String(b.sentAt || "")));
                          // 2026-12-14 (owner, bug) — the job history was inside the hand-over branch, so a machine fresh from BOM (no hand-over yet) never showed its jobs. It now shows in both branches.
                          const jobsHistory = <JobsHistoryList machineId={machine.id} items={pendingHandoverItems} users={allUsers} />;
                          if (!hs.length) {
                            return <><div className="text-[10px] text-slate-500 mb-4">No department has handed this machine on yet.</div>{jobsHistory}</>;
                          }
                          const stalls = [];
                          const rows = hs.map((h) => {
                            const expected = Number(h.expectedDurationMinutes) || 0;
                            const actual   = Number(h.actualDurationMinutes)   || 0;
                            const overrun  = Math.max(0, actual - expected);
                            // How long the receiving department left it sitting
                            // before accepting. Measured to the accept, not to
                            // now, so a finished machine reports what happened.
                            // 2026-12-07 (Rule 1) — working minutes from the release, as the reports.
                            const waited   = (h.sentAt && h.acceptedAt) ? acceptTiming(h).minutes : null;
                            const held     = (waited != null)
                              ? Math.max(0, waited - (Number(h.acceptTimeoutMinutes) || 0))
                              : 0;
                            const rating   = (deptRatings || []).find((r) => sameId(r.handoverId, h.id));
                            if (overrun > 0) stalls.push(`${h.fromDepartment} took ${formatDuration(overrun)} longer than its ${formatDuration(expected)} allowance`);
                            if (held > 0)    stalls.push(`${h.toDepartment} accepted ${formatDuration(held)} after its deadline`);
                            return { h, expected, actual, overrun, held, rating };
                          });
                          return (
                            <>
                              {stalls.length > 0 && (
                                <div className="rounded-lg px-3 py-2.5 mb-3"
                                     style={{ background: "rgba(239,68,68,0.06)", border: "1px solid rgba(239,68,68,0.3)" }}>
                                  <div className="text-[10px] font-black mb-1" style={{ color: "#dc2626" }}>Where it lost time</div>
                                  <ul className="list-disc pl-4 space-y-0.5">
                                    {stalls.map((t, i) => <li key={i} className="text-[11px] text-slate-700">{t}</li>)}
                                  </ul>
                                </div>
                              )}
                              {stalls.length === 0 && (
                                <div className="rounded-lg px-3 py-2 mb-3 text-[11px]"
                                     style={{ background: "rgba(34,197,94,0.06)", border: "1px solid rgba(34,197,94,0.3)", color: "#15803d" }}>
                                  Ran clean — every department finished inside its allowance and accepted on time.
                                </div>
                              )}
                              <div className="overflow-x-auto">
                                <table className="w-full text-[11px]" style={{ minWidth: 680 }}>
                                  <thead>
                                    <tr className="text-left text-slate-500">
                                      <th scope="col" className="font-bold pb-1.5 pr-3">Department</th>
                                      <th scope="col" className="font-bold pb-1.5 pr-3">Target</th>
                                      <th scope="col" className="font-bold pb-1.5 pr-3">Actual</th>
                                      <th scope="col" className="font-bold pb-1.5 pr-3">Delay · reason</th>
                                      <th scope="col" className="font-bold pb-1.5 pr-3">Pending jobs</th>
                                      <th scope="col" className="font-bold pb-1.5 pr-3">Next dept waited</th>
                                      <th scope="col" className="font-bold pb-1.5">Stars</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {rows.map(({ h, expected, actual, overrun, held, rating }) => (
                                      <tr key={h.id} style={{ borderTop: "1px solid rgba(17,24,39,0.06)" }}>
                                        <td className="py-1.5 pr-3 font-bold text-slate-700">{h.fromDepartment}</td>
                                        <td className="py-1.5 pr-3 text-slate-500">{formatDuration(expected)}</td>
                                        <td className="py-1.5 pr-3" style={{ color: overrun > 0 ? "#dc2626" : "#15803d" }}>
                                          {formatDuration(actual)}
                                        </td>
                                        <td className="py-1.5 pr-3" style={{ color: overrun > 0 ? "#dc2626" : "#6b7280", maxWidth: 220 }}>
                                          {overrun > 0 ? `${formatDuration(overrun)}${h.overrunNarration ? ` — ${h.overrunNarration}` : ""}` : "—"}
                                        </td>
                                        <td className="py-1.5 pr-3 text-slate-600">
                                          {(() => {
                                            // Jobs raised at this hand-over — tracked apart from the delay.
                                            const js = (pendingHandoverItems || []).filter((p) => sameId(p.raisedInHandoverId, h.id));
                                            if (!js.length) return "—";
                                            const open = js.filter(pendingItemIsOpen).length;
                                            return `${js.length}${open ? ` (${open} open)` : " (done)"}`;
                                          })()}
                                        </td>
                                        <td className="py-1.5 pr-3" style={{ color: held > 0 ? "#dc2626" : "#6b7280" }}>
                                          {held > 0 ? `${formatDuration(held)} late` : "on time"}
                                        </td>
                                        <td className="py-1.5 font-bold" style={{ color: rating ? (rating.rating >= 4 ? "#15803d" : "#dc2626") : "var(--text-dim)" }}>
                                          {rating ? `${rating.rating}/5` : "—"}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                              {jobsHistory}
                            </>
                          );
                        })()}
                      </div>

                      {/* Stage history */}
                      <div>
                        <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wide mb-3">Stage History</div>
                        <FinishPhotoHistory attachments={attachments} machineId={machine.id} />{/* 2026-12-18 (owner item 4) */}
                        <div className="relative pl-5">
                          <div className="absolute left-2 top-0 bottom-0 w-px" style={{ background: "rgba(17,24,39,0.06)" }} />
                          {!(machine.history || []).length && (
                            <div data-stage-history-empty className="text-[11px] text-slate-500">No stage moves yet</div>
                          )}
                          {[...(machine.history || [])].reverse().map((h, i) => {
                            const sc = STAGE_COLORS[h.stage] || "#2E50D6";
                            return (
                              <div key={i} className="relative mb-3 last:mb-0">
                                <div className="absolute -left-[13px] top-1 w-2.5 h-2.5 rounded-full flex-shrink-0"
                                     style={{ background: sc + "22", border: `1.5px solid ${sc}`, boxShadow: i === 0 ? `0 0 8px ${sc}55` : "none" }} />
                                <div className="flex items-center gap-3 flex-wrap">
                                  <span className="text-[10px] font-bold text-slate-900">{h.stage}</span>
                                  {i === 0 && <span className="text-[9px] px-1.5 py-0.5 rounded-full font-bold" style={{ background: sc+"18", color: sc, border: `1px solid ${sc}30` }}>Current</span>}
                                  <span className="text-[9px] text-slate-600 font-mono ml-auto">{h.date}</span>
                                </div>
                                {h.note && <div className="text-[10px] text-slate-500 mt-0.5">{h.note}</div>}
                                {h.handoverId && (() => {
                                  // 2026-11-02 — acceptance record: who, where, when and the signature.
                                  const ho = (handovers || []).find((x) => sameId(x.id, h.handoverId));
                                  if (!ho || !ho.acceptedSignatureSvg) return null;
                                  return (
                                    <div data-history-accept-signature className="mt-1 flex items-center gap-2">
                                      <img alt="Acceptance signature" src={svgDataUri(ho.acceptedSignatureSvg)} style={{ height: 28, maxWidth: 110, background: "#fff", border: "1px solid rgba(17,24,39,0.12)", borderRadius: 4 }} />
                                      <span className="text-[9px] text-slate-500">{ho.acceptedByName || h.by} · {ho.acceptedInDepartment || h.department} · {ho.acceptedAt ? new Date(ho.acceptedAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }) : ""}</span>
                                    </div>
                                  );
                                })()}
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Phase B — Ratings + Pending items + Attachments */}
                      <div className="space-y-4">
                        {/* Migration 029 — Workers + Main Employee per dept.
                            Reads from accepted handovers so you see the full
                            attribution chain once a department has signed off.
                            Historical snapshot is in `workedBySnapshot` so
                            renames / deactivations don't break the display. */}
                        {(() => {
                          // Same snapshot-over-column rule as the A-to-Z report:
                          // worked_by is a uuid[] and drops factory workers, so a
                          // handover done entirely by non-login workers would have
                          // looked like no handover at all here.
                          const machineHandovers = (handovers || []).filter((h) =>
                            sameId(h.machineId, machine.id)
                            && workerIdsOf(h).length > 0);
                          if (!machineHandovers.length) return null;
                          // Same two snapshot shapes as the A-to-Z report: an
                          // ERP login has fullName/username, a factory worker
                          // has { type: "emp", name }. Reading only the first
                          // printed raw "emp:<uuid>" ids here too.
                          const nameOf = (uid, snapshot) => {
                            if (Array.isArray(snapshot)) {
                              const s = snapshot.find((x) => x && x.id === uid);
                              if (s && s.fullName) return s.fullName;
                              if (s && s.username) return s.username;
                              if (s && s.name)     return s.name;
                            }
                            const u = (allUsers || []).find((x) => x.id === uid);
                            if (u) return u.fullName || u.username || uid;
                            return String(uid).startsWith("emp:") ? String(uid).slice(4) : uid;
                          };
                          // 2026-10-31 — the Main Employee may be a Settings
                          // employee (main_employee_ref "emp:…", snapshot main:true).
                          const mainOf = (h) => h.mainEmployeeRef || h.mainEmployeeId || (Array.isArray(h.workedBySnapshot) ? (h.workedBySnapshot.find((x) => x && x.main) || {}).id : null) || null;
                          return (
                            <div>
                              <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wide mb-2">Team per department</div>
                              <div className="space-y-1">
                                {machineHandovers.map((h) => { const mid = mainOf(h); const others = workerIdsOf(h).filter((uid) => uid !== mid); return (
                                  <div key={h.id} className="rounded px-2 py-1.5 text-[10.5px] flex items-center gap-x-2 gap-y-0.5 flex-wrap"
                                       style={{ background: "rgba(16,185,129,0.05)", border: "1px solid rgba(16,185,129,0.25)" }}>
                                    <span className="font-black text-emerald-200">{h.fromDepartment}</span>
                                    <span className="text-[9px] text-slate-500">{h.sentAt ? new Date(h.sentAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short" }) : ""}</span>
                                    {mid && <span className="text-slate-300"><span className="text-yellow-300">⭐</span> {h.mainEmployeeName || nameOf(mid, h.workedBySnapshot)}{h.mainEmployeeSignatureSvg ? <span title="Main Employee signed" className="text-yellow-300"> ✍</span> : ""}</span>}
                                    {others.length > 0 && <span className="text-slate-500" title={others.map((uid) => nameOf(uid, h.workedBySnapshot)).join(", ")}>+ {others.map((uid) => nameOf(uid, h.workedBySnapshot)).join(", ")}</span>}
                                    {h.checklistTemplateName || h.checklistSnapshot ? <span className="text-[9px] font-bold text-sky-300">☑ checklist</span> : null}
                                  </div>
                                ); })}
                              </div>
                            </div>
                          );
                        })()}

                        {/* Rating summary */}
                        {ratingSummary.count > 0 && (
                          <div>
                            <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wide mb-2">Department Ratings</div>
                            <div className="space-y-1">
                              {Object.entries(ratingSummary.perDept).map(([dept, info]) => (
                                <div key={dept} className="flex items-center gap-2 text-[11px]">
                                  <span className="w-24 text-slate-500">{dept}</span>
                                  <span className="font-black text-yellow-300" style={{ letterSpacing: "0.1em" }}>{formatRatingBadge(info.rating)}</span>
                                  {info.overridden && <span className="text-[9px] font-bold text-blue-300">(overridden)</span>}
                                </div>
                              ))}
                              <div className="text-[10px] text-slate-500 mt-1">Average {ratingSummary.average}★</div>
                            </div>
                          </div>
                        )}

                        {/* Pending items */}
                        <div>
                          <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wide mb-2">Pending Handover Items</div>
                          {machinePendingItems.length === 0 && (
                            <div className="text-[10px] text-slate-500">None.</div>
                          )}
                          {machinePendingItems.length > 0 && (
                            <div className="space-y-1.5">
                              {machinePendingItems.map((p) => (
                                <div key={p.id} className="rounded px-2 py-1.5" style={{ background: p.status === "resolved" ? "rgba(34,197,94,0.06)" : p.receivedAt ? "rgba(37,99,235,0.06)" : "rgba(217, 119, 6,0.08)", border: `1px solid ${p.status === "resolved" ? "rgba(34,197,94,0.25)" : p.receivedAt ? "rgba(37,99,235,0.3)" : "rgba(217, 119, 6,0.3)"}` }}>
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-[11px] text-slate-700 flex-1">{p.description}</span>
                                    {p.status === "resolved" ? (
                                      <span className="text-[9px] font-bold text-emerald-700">✓ Completed</span>
                                    ) : (
                                      <>
                                        <span className="text-[9px] font-bold" style={{ color: p.receivedAt ? "#1d4ed8" : "#b45309" }}>
                                          {p.receivedAt ? "Part received · finish work" : (Number(p.receivedQty) || 0) > 0 ? `Partly received · ${pendingItemRemaining(p)} left` : p.itemCode ? "Awaiting part" : "Awaiting work"}
                                        </span>
                                        {canCompleteJob(p) && onResolvePendingItem && pendingJobNeedsClose(p) && (
                                          <button data-needs-net data-job-close onClick={() => setJobAction({ item: { ...p, receivedAt: p.receivedAt || new Date().toISOString() }, action: "complete", notes: "Part fully received", busy: false, error: "" })}
                                                  className="text-[10px] font-bold px-2 py-0.5 rounded border"
                                                  style={{ color: "#15803d", borderColor: "rgba(22,163,74,0.4)", background: "rgba(22,163,74,0.08)" }}>
                                            Close job
                                          </button>
                                        )}
                                        {onReceivePendingItem && pendingItemIsPart(p) && canReceiveJob(p) && !p.receivedAt && (
                                          <button data-needs-net onClick={() => setJobAction({ item: p, action: "receive", notes: "", busy: false, error: "" })}
                                                  className="text-[10px] font-bold px-2 py-0.5 rounded border"
                                                  style={{ color: "#1d4ed8", borderColor: "rgba(37,99,235,0.4)", background: "rgba(37,99,235,0.08)" }}>
                                            <LeadLabel text="📦 Part received" />
                                          </button>
                                        )}
                                        {canCompleteJob(p) && onResolvePendingItem && !pendingItemIsPart(p) && (
                                          <button data-needs-net onClick={() => setJobAction({ item: p, action: "complete", notes: "", busy: false, error: "" })}
                                                  className="text-[10px] font-bold px-2 py-0.5 rounded border"
                                                  style={{ color: "#15803d", borderColor: "rgba(22,163,74,0.4)", background: "rgba(22,163,74,0.08)" }}>
                                            Work completed
                                          </button>
                                        )}
                                      </>
                                    )}
                                  </div>
                                  {p.itemCode && (
                                    <div className="text-[10px] text-slate-500 mt-0.5">
                                      Part <span className="font-mono font-bold text-slate-700">{p.itemCode}</span>{p.itemName ? ` · ${p.itemName}` : ""}{p.qty != null ? ` · qty ${p.qty}` : ""}
                                    </div>
                                  )}
                                  <JobHistory item={p} users={allUsers} compact />
                                  {/* Phase 1 — who has been called to fix this. */}
                                  {p.assignedDepartment && p.status !== "resolved" && (
                                    <div className="text-[10px] font-bold mt-1" style={{ color: "#dc2626" }}>
                                      {p.assignedDepartment} called
                                    </div>
                                  )}

                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Attachments */}
                        <div>
                          <div className="flex items-center justify-between mb-2">
                            <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wide">Attachments ({machineAttachments.length})</div>
                            {onUploadAttachment && canFinishTransfer(canDo) && (
                              <div className="flex gap-2">
                                {[{ k: "photo", icon: "📷", text: "Take photo", cap: "environment", acc: "image/*" },
                                  { k: "file", icon: "📎", text: "Add file", cap: undefined, acc: "image/*,video/*,application/pdf" }].map((b) => (
                                  <label data-needs-net key={b.k} data-attach-btn={b.k} className={`text-[13px] font-black rounded-xl flex items-center gap-1.5 px-4 ${holdBlockMsg(machine) ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}
                                         style={{ minHeight: 46, background: "#1d4ed8", color: "#fff" }} aria-disabled={holdBlockMsg(machine) ? "true" : undefined} title={holdBlockMsg(machine) || undefined} data-hold-blocked={holdBlockMsg(machine) ? "file" : undefined}>
                                    <span style={{ fontSize: 18 }}>{b.icon}</span>{b.text}
                                    <input type="file" className="hidden" accept={b.acc} capture={b.cap} disabled={!!holdBlockMsg(machine)}
                                           onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) setAttachAsk({ kind: "upload", machine, file, busy: false }); }} />
                                  </label>
                                ))}
                              </div>
                            )}
                          </div>
                          {machineAttachments.length === 0 && (
                            <div className="text-[10px] text-slate-500">No files yet.</div>
                          )}
                          {machineAttachments.length > 0 && (
                            <ul className="space-y-1 text-[11px]">
                              {machineAttachments.map((a) => isVoiceAttachment(a) ? (
                                <li key={a.id} className="flex items-center gap-2" data-card-voice-note>
                                  <div className="flex-1 min-w-0"><VoiceNoteLine attachment={a} userName={voiceUserName} /></div>
                                  {canConfigureDept(canDo) && onDeleteAttachment && (
                                    <button onClick={() => setAttachAsk({ kind: "delete", a, busy: false })} disabled={!!holdBlockMsg(machine)} title={holdBlockMsg(machine) || undefined} data-hold-blocked={holdBlockMsg(machine) ? "file" : undefined}
                                            className="text-[16px] font-black text-slate-500 hover:text-red-500 px-2 disabled:opacity-50 disabled:cursor-not-allowed" aria-label="Delete voice note">×</button>
                                  )}
                                </li>
                              ) : (
                                <li key={a.id} className="flex items-center gap-2 flex-wrap">
                                  <span className="text-slate-400">
                                    {a.kind === "photo" ? "🖼" : a.kind === "video" ? "🎞" : a.kind === "trial_report" ? "📄" : "📎"}
                                  </span>
                                  <AttachmentLink attachment={a} />
                                  <span className="text-slate-600 text-[10px]">{a.department}</span>
                                  {a.isCustomerVisible && (
                                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full text-emerald-300 bg-emerald-500/10 border border-emerald-500/30">customer-visible</span>
                                  )}
                                  {canConfigureDept(canDo) && onDeleteAttachment && (
                                    <button onClick={() => setAttachAsk({ kind: "delete", a, busy: false })} disabled={!!holdBlockMsg(machine)} title={holdBlockMsg(machine) || undefined} data-hold-blocked={holdBlockMsg(machine) ? "file" : undefined}
                                            className="text-[16px] font-black text-slate-500 hover:text-red-500 px-2 disabled:opacity-50 disabled:cursor-not-allowed" aria-label="Delete file">×</button>
                                  )}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                  );
                })()}
              </div>
            );
          }} />).reduce(joinedCardReducer(tabList.slice(0, cardRows.shown)), []).map(joinedCardElement({ bomDefs, canFinish: canFinishTransfer(canDo) && !!onFinishTransfer, onFinishReady: openFinishModal })).reduce((acc, el, _i, all) => (_i === all.length - 1 ? (deptGroupOn ? withDeptHeadings(all, tabList.slice(0, cardRows.shown), (d) => <h3 key={`dh-${d}`} className="mt-dept-head" data-dept-head={d}><StageIcon stage={d} size={16} />{d}{(readDepartmentHeads(settings)[d] || {}).name ? <span className="mtf-dept-head-who" data-dept-head-who>Head: {readDepartmentHeads(settings)[d].name}</span> : null}<span className="mt-dept-head-n tabular-nums">{(deptChips.find((c) => c.dept === d) || {}).n || 0}</span>{comingIn(d) > 0 && <span className="mtf-coming" data-dept-coming={d}>{comingIn(d)} to accept</span>}</h3>, ownerOf) : all) : acc), [])}{/* 2026-12-23 (owner 18:22, fix 13): department headings */}{/* 2026-12-21 13:42 (owner): one card per join group */}
          {cardRows.more > 0 && (
            <div ref={cardRows.sentinelRef} data-more-rows={cardRows.more} className="text-center text-[12px] py-3" style={{ color: "var(--text-dim)" }}>
              <MoreRowsNote rows={cardRows} />
            </div>
          )}
        </div>
        )} />}
        {!staffMode && mtTab === "production" && <DispatchPanel machineLog={machineLog} api={dispatchApi} />}{/* 2026-12-18 (owner 11:18): Dispatched section, collapsed */}

      </div>{/* data-mtf-flow */}
      </div>

      <div className="mt-sheet-host" style={{ display: "contents" }}>
      {readyCard && <ReadyCard machine={(machineLog || []).find((x) => sameId(x.id, readyCard.machineId))} handovers={handovers} readyAt={readyCard.readyAt} photoUrl={(bomDefs || {})[((machineLog || []).find((x) => sameId(x.id, readyCard.machineId)) || {}).bomKey]?.photoUrl} onClose={() => setReadyCard(null)} onCustomerReport={canOpenRep("customer") ? () => openReport("customer", readyCard.machineId) : null} />}
      {attachAsk && (() => {
        const close = () => !attachAsk.busy && setAttachAsk(null);
        const doUpload = async (customer) => {
          const { machine, file } = attachAsk;
          setAttachAsk((prev) => prev ? { ...prev, busy: true } : prev);
          const dept = machine.currentDepartment || machine.stage;
          const r = await onUploadAttachment({ machineId: machine.id, department: dept, stage: dept, file, caption: "", isCustomerVisible: customer });
          setAttachAsk(null);
          if (r && r.success === false) showToast("Could not upload the file", failText(r), "urgent");
          else showToast("Attachment uploaded", file.name);
        };
        const doDelete = async () => {
          const { a } = attachAsk;
          setAttachAsk((prev) => prev ? { ...prev, busy: true } : prev);
          const r = await onDeleteAttachment(a.id);
          setAttachAsk(null);
          if (r && r.success === false) showToast("Could not delete the file", failText(r), "urgent");
          else showToast("Attachment deleted", "");
        };
        const big = { minHeight: 52, fontSize: 15 };
        return (
          <div data-attach-ask className="modal-backdrop fixed inset-0 z-[90] flex items-center justify-center p-4"
               style={{ background: "rgba(17,24,39,0.45)", backdropFilter: "blur(10px)" }}
               onClick={(e) => e.target === e.currentTarget && close()}>
            <FocusDialog aria-label={attachAsk.kind === "upload" ? "Show on customer report" : "Delete file"} className="w-full max-w-sm rounded-2xl p-5 space-y-3" style={{ background: "var(--surface-elevated)", border: "1px solid rgba(17,24,39,0.15)" }}>
              {attachAsk.kind === "upload" ? (
                <>
                  <div className="text-[16px] font-black text-slate-900">Show this on the Customer Progress Report?</div>
                  <div className="text-[12px] text-slate-500 break-all">{attachAsk.file?.name}</div>
                  <button disabled={attachAsk.busy} onClick={() => doUpload(true)} className="w-full rounded-xl font-black text-white disabled:opacity-60" style={{ ...big, background: "#15803d" }}>{attachAsk.busy ? "⏳ Please wait…" : "Yes, show customer"}</button>
                  <button disabled={attachAsk.busy} onClick={() => doUpload(false)} className="w-full rounded-xl font-black text-slate-800 bg-white border-2 border-slate-300 disabled:opacity-60" style={big}>No, internal only</button>
                  <button disabled={attachAsk.busy} onClick={close} className="w-full text-[13px] font-bold text-slate-500 py-2">Cancel</button>
                </>
              ) : (
                <>
                  <div className="text-[16px] font-black text-slate-900">Delete this file?</div>
                  <div className="text-[13px] font-bold text-slate-700 break-all">{attachAsk.a?.fileName || attachAsk.a?.name || attachAsk.a?.caption || "This attachment"}</div>
                  <button disabled={attachAsk.busy} onClick={doDelete} className="w-full rounded-xl font-black text-white disabled:opacity-60" style={{ ...big, background: "#dc2626" }}>{attachAsk.busy ? "⏳ Please wait…" : "Delete file"}</button>
                  <button disabled={attachAsk.busy} onClick={close} className="w-full rounded-xl font-black text-slate-800 bg-white border-2 border-slate-300" style={big}>Keep file</button>
                </>
              )}
            </FocusDialog>
          </div>
        );
      })()}

      {/* ── Staff My Dashboard (2026-11-03) — own departments only ── */}
      {staffMode && !isProdHead && hasDepartments && myDashOpen && (
        <StaffMyDashboard departments={myDepartments} handovers={handovers} deptRatings={deptRatings}
                          machineLog={machineLog} onClose={() => setMyDashOpen(false)} />
      )}

      </div>
      {/* ── Admin Pull Back (2026-10-30) ── */}
      {/* ── Full machine report (2026-11-01) ──
          Full screen on every device: a fixed bar with Back, the title, Print
          and Close; the report sheet scrolls under it. Print shows only the
          report (see .print-machine-report in index.css). */}
      {reportMachineId && (
        <FocusDialog className="mt-report-modal fixed inset-0 z-[95] flex flex-col" role="dialog" aria-label="Machine report"
             style={{ background: "rgba(17,24,39,0.55)", backdropFilter: "blur(6px)" }}>
          <div className="mt-report-bar flex items-center gap-2 px-3 sm:px-5 py-2.5 flex-shrink-0"
               style={{ background: "var(--surface-card)", borderBottom: "1px solid var(--border-subtle)" }}>
            <button type="button" data-report-back onClick={() => setReportMachineId(null)}
                    className="h-9 px-3 rounded-lg text-[12px] font-black flex items-center gap-1.5"
                    style={{ border: "1px solid var(--border-rim)", color: "var(--text-strong)" }}>← Back</button>
            <div className="text-[13px] font-black truncate flex-1 min-w-0" style={{ color: "var(--text-strong)" }}>
              Machine report{(() => { const m = machineLog.find((x) => sameId(x.id, reportMachineId)); return m ? ` · ${m.bomKey}${m.serialNo ? ` · ${m.serialNo}` : ""}` : ""; })()}
            </div>
            <button type="button" data-report-print onClick={printMachineReport}
                    className="h-9 px-3 rounded-lg text-[12px] font-black text-white flex items-center gap-1.5"
                    style={{ background: "#2640B0" }}>🖨 <span className="hidden sm:inline">Print / PDF</span></button>
            <button type="button" aria-label="Close report" onClick={() => setReportMachineId(null)}
                    className="w-9 h-9 rounded-full flex items-center justify-center text-[15px] font-black"
                    style={{ background: "rgba(17,24,39,0.07)", color: "var(--text-dim)" }}>✕</button>
          </div>
          <div className="flex-1 overflow-y-auto p-2 sm:p-6" onClick={(e) => e.target === e.currentTarget && setReportMachineId(null)}>
            <div className="mt-report-sheet mx-auto w-full max-w-4xl rounded-xl p-4 sm:p-8" style={{ background: "#fff", boxShadow: "0 24px 60px rgba(17,24,39,0.25)" }}>
              <AtoZMachineReport machineId={reportMachineId} machineLog={machineLog} bomDefs={bomDefs} handovers={handovers}
                                 pendingHandoverItems={pendingHandoverItems} deptRatings={deptRatings} checklistResponses={checklistResponses}
                                 outwardLog={outwardLog} items={items} attachments={attachments} settings={settings}
                                 auditLog={auditLog} allUsers={allUsers} generatedBy={currentUser?.fullName || currentUser?.name || currentUser?.username || ""} />
            </div>
          </div>
        </FocusDialog>
      )}

      <div className="mt-sheet-host" style={{ display: "contents" }}>
      {/* ── Reports chooser (2026-11-03) — the four PDF reports ── */}
      {reportsMenu && (() => {
        const sorted = (machineLog || []).slice().sort((a, b) => String(a.bomKey || "").localeCompare(String(b.bomKey || "")) || String(a.serialNo || "").localeCompare(String(b.serialNo || "")));
        const pickOk = sorted.some((m) => sameId(m.id, reportPick));
        const machineSelect = (
          <select data-report-machine-pick value={pickOk ? reportPick : ""} onChange={(e) => setReportPick(e.target.value)} onClick={(e) => e.stopPropagation()}
                  className="rpt-menu-select" aria-label="Machine">
            {!pickOk && <option value="">Choose a machine…</option>}
            {sorted.map((m) => <option key={m.id} value={m.id}>{m.bomKey}{m.serialNo ? ` · ${m.serialNo}` : ""} — {m.status === "completed" ? "Ready" : (m.currentDepartment || m.stage)}</option>)}
          </select>
        );
        const items = [
          { kind: "customer", title: "Customer report", sub: "Clean report for the customer: photo, build dates, quality checks, trial certificate, sign-off.", machine: true },
          { kind: "company",  title: "Company full report", sub: "Internal: route with times vs target, who transferred and accepted, every checklist, holds, pending jobs, signatures.", machine: true, admin: true },
          { kind: "hold",     title: "On hold report", sub: "Machines that went on hold in a period, how long, why and who — totals by department and reason." },
          { kind: "pending",  title: "Pending jobs report", sub: "Open parts and work per machine and department: quantity, critical flag, status and age." },
        ].filter((x) => canOpenRep(x.kind));
        return (
          <div data-reports-chooser className="modal-backdrop fixed inset-0 z-[90] flex items-center justify-center p-4"
               style={{ background: "rgba(17,24,39,0.45)", backdropFilter: "blur(6px)" }}
               onClick={(e) => e.target === e.currentTarget && setReportsMenu(false)}>
            <FocusDialog aria-label="Reports" className="w-full max-w-xl rounded-2xl p-5 rpt-menu" style={{ background: "var(--surface-elevated)", border: "1px solid var(--border-subtle)", boxShadow: "0 24px 60px rgba(17,24,39,0.22)" }}>
              <div className="flex items-start gap-3 mb-4">
                <div className="flex-1 min-w-0">
                  <h3 className="text-[17px] font-black" style={{ color: "var(--text-strong)" }}>Reports</h3>
                  <p className="text-[12px]" style={{ color: "var(--text-dim)" }}>A4 reports — open one, then Print or save as PDF.</p>
                </div>
                <ModalX onClose={() => setReportsMenu(false)} />
              </div>
              <div className="space-y-2.5">
                {items.map((x) => (
                  <div key={x.kind} className="rpt-menu-item" data-report-option={x.kind}>
                    <div className="min-w-0 flex-1">
                      <div className="text-[14px] font-black" style={{ color: "var(--text-strong)" }}>{x.title}</div>
                      <div className="text-[12px] leading-snug" style={{ color: "var(--text-dim)" }}>{x.sub}</div>
                      {x.machine && <div className="mt-2">{machineSelect}</div>}
                    </div>
                    <button type="button" data-report-open={x.kind} disabled={x.machine && !pickOk}
                            onClick={() => openReport(x.kind, x.machine ? reportPick : null)}
                            className="rpt-menu-open">Open</button>
                  </div>
                ))}
              </div>
              <div className="mt-4 pt-3 flex items-center justify-between gap-3" style={{ borderTop: "1px solid var(--border-subtle)" }}>
                <span className="text-[12px]" style={{ color: "var(--text-dim)" }}>Production, department-wise and monthly tables</span>
                <button type="button" data-open-reports onClick={() => onNavigate("reports")}
                        className="h-9 px-3 rounded-lg text-[12px] font-bold"
                        style={{ border: "1px solid var(--border-rim)", color: "var(--text-strong)", background: "var(--surface-card)" }}>
                  Report Center →
                </button>
              </div>
            </FocusDialog>
          </div>
        );
      })()}
      </div>

      {/* ── Report viewer for the four reports (2026-11-03) — same full-screen
          sheet and print rules as the machine report above. ── */}
      {reportDoc && (() => {
        const m = machineLog.find((x) => sameId(x.id, reportDoc.machineId));
        const by = currentUser?.fullName || currentUser?.name || currentUser?.username || "";
        const heading = { customer: "Customer report", company: "Company full report", hold: "On hold report", pending: "Pending jobs report" }[reportDoc.kind];
        const deptOptions = [...new Set((pendingHandoverItems || []).map((p) => p.assignedDepartment || "Unassigned"))].sort();
        return (
          <FocusDialog className="mt-report-modal fixed inset-0 z-[95] flex flex-col" role="dialog" aria-label={heading} data-report-viewer={reportDoc.kind}
               style={{ background: "rgba(17,24,39,0.55)", backdropFilter: "blur(6px)" }}>
            <div className="mt-report-bar flex items-center gap-2 px-3 sm:px-5 py-2.5 flex-shrink-0 flex-wrap"
                 style={{ background: "var(--surface-card)", borderBottom: "1px solid var(--border-subtle)" }}>
              <button type="button" data-report-doc-back onClick={() => { setReportDoc(null); setReportsMenu(true); }}
                      className="h-9 px-3 rounded-lg text-[12px] font-black flex items-center gap-1.5"
                      style={{ border: "1px solid var(--border-rim)", color: "var(--text-strong)" }}>← Reports</button>
              <div className={`text-[13px] font-black truncate flex-1 min-w-0 ${reportDoc.kind === "hold" || reportDoc.kind === "pending" ? "max-sm:invisible" : ""}`} style={{ color: "var(--text-strong)" }}>
                {heading}{m && (reportDoc.kind === "customer" || reportDoc.kind === "company") ? ` · ${m.bomKey}${m.serialNo ? ` · ${m.serialNo}` : ""}` : ""}
              </div>
              {reportDoc.kind === "hold" && (
                <select data-report-period value={holdPeriod} onChange={(e) => setHoldPeriod(e.target.value)} className="rpt-bar-select" aria-label="Period">
                  {RPT_PERIODS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              )}
              {reportDoc.kind === "pending" && (
                <>
                  <select data-report-dept value={pendDept} onChange={(e) => setPendDept(e.target.value)} className="rpt-bar-select" aria-label="Department">
                    <option value="">All departments</option>
                    {deptOptions.map((d) => <option key={d} value={d}>{d}</option>)}
                  </select>
                  <label className="text-[12px] font-bold flex items-center gap-1.5 px-1" style={{ color: "var(--text-strong)" }}>
                    <input type="checkbox" data-report-include-done checked={pendIncludeDone} onChange={(e) => setPendIncludeDone(e.target.checked)} /> Include completed
                  </label>
                </>
              )}
              <button type="button" data-report-doc-print onClick={printReportDoc}
                      className="h-9 px-3 rounded-lg text-[12px] font-black text-white flex items-center gap-1.5"
                      style={{ background: "#2640B0" }}>Print / PDF</button>
              <button type="button" aria-label="Close report" onClick={closeReports}
                      className="w-9 h-9 rounded-full flex items-center justify-center text-[15px] font-black"
                      style={{ background: "rgba(17,24,39,0.07)", color: "var(--text-dim)" }}>✕</button>
            </div>
            <div className="flex-1 overflow-y-auto p-2 sm:p-6" onClick={(e) => e.target === e.currentTarget && closeReports()}>
              <div className="mt-report-sheet mx-auto w-full max-w-4xl rounded-xl p-4 sm:p-8" style={{ background: "#fff", boxShadow: "0 24px 60px rgba(17,24,39,0.25)" }}>
                {reportDoc.kind === "customer" && <CustomerMachineReport machineId={reportDoc.machineId} machineLog={machineLog} bomDefs={bomDefs} handovers={handovers}
                                                     checklistResponses={checklistResponses} attachments={attachments} settings={settings} generatedBy={by}
                                                     pendingHandoverItems={pendingHandoverItems} outwardLog={outwardLog} auditLog={auditLog} items={items} allUsers={allUsers} />}
                {reportDoc.kind === "company" && <AtoZMachineReport machineId={reportDoc.machineId} machineLog={machineLog} bomDefs={bomDefs} handovers={handovers}
                                                     pendingHandoverItems={pendingHandoverItems} deptRatings={deptRatings} checklistResponses={checklistResponses}
                                                     outwardLog={outwardLog} items={items} attachments={attachments} settings={settings}
                                                     auditLog={auditLog} allUsers={allUsers} generatedBy={by} />}
                {reportDoc.kind === "hold" && <OnHoldReport period={holdPeriod} machineLog={machineLog} handovers={handovers} auditLog={auditLog} allUsers={allUsers} settings={settings} generatedBy={by} />}
                {reportDoc.kind === "pending" && <PendingJobsReport includeDone={pendIncludeDone} dept={pendDept} machineLog={machineLog} pendingHandoverItems={pendingHandoverItems} allUsers={allUsers} settings={settings} generatedBy={by} />}
              </div>
            </div>
          </FocusDialog>
        );
      })()}

      <div className="mt-sheet-host" style={{ display: "contents" }}>
      {deleteModal && (() => {
        const m = deleteModal.machine;
        const submit = async () => {
          if (deleteModal.busy) return;
          setDeleteModal((prev) => prev ? { ...prev, busy: true, error: "" } : prev);
          const r = await settleSave(() => onDeleteMachine({ machineId: m.id, reason: deleteModal.reason.trim() }), "Could not delete.");
          if (r && r.success === false) { setDeleteModal((prev) => prev ? { ...prev, busy: false, error: r.error || "Could not delete." } : prev); return; }
          setDeleteModal(null);
          showToast(`${m.bomKey}${m.serialNo ? ` · S/N ${m.serialNo}` : ""} deleted`);
        };
        return (
          <div data-delete-modal className="modal-backdrop fixed inset-0 z-[72] flex items-center justify-center p-4"
               style={{ background: "rgba(17,24,39,0.45)", backdropFilter: "blur(12px)" }}
               onClick={(e) => e.target === e.currentTarget && !deleteModal.busy && setDeleteModal(null)}>
            <FocusDialog aria-label="Delete this machine" className="w-full max-w-md rounded-2xl p-5" style={{ background: "var(--surface-raised)", border: "1px solid rgba(239,68,68,0.35)", boxShadow: "0 24px 70px rgba(17,24,39,0.2)" }}>
              <h3 className="text-base font-black text-red-700 mb-1">Delete this machine?</h3>
              <div data-delete-target className="rounded-lg px-3 py-2.5 mb-3" style={{ background: "rgba(239,68,68,0.06)", border: "1px solid rgba(239,68,68,0.3)" }}>
                <div className="text-[14px] font-black text-slate-900">{m.bomKey}</div>
                <div className="text-[12px] text-slate-700">Serial number: <span className="font-bold">{m.serialNo || "—"}</span> · {m.status === "completed" ? "Ready" : `now in ${m.currentDepartment || m.stage}`}</div>
              </div>
              <p className="text-[11px] text-slate-600 mb-3">The machine and its hand-over, checklist, rating and pending-job records are removed. Stock, the BOM, the rack set-up and every other machine are not touched. Who deleted it, when and what it was is kept in the Audit Trail. This cannot be undone.</p>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Reason (optional)</label>
              <textarea data-delete-reason rows={2} value={deleteModal.reason} disabled={deleteModal.busy}
                        onChange={(e) => setDeleteModal((prev) => prev ? { ...prev, reason: e.target.value, error: "" } : prev)}
                        placeholder="e.g. test machine"
                        className="w-full rounded-lg px-3 py-2.5 text-[13px] text-slate-800 outline-none"
                        style={{ background: "var(--surface-elevated)", border: "1px solid rgba(17,24,39,0.12)" }} />
              {deleteModal.error && <div className="mt-3 text-[11px] font-bold px-3 py-2 rounded-lg" style={{ background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.4)", color: "#dc2626" }}>{deleteModal.error}</div>}
              <div className="flex gap-2 mt-4">
                <button type="button" onClick={() => setDeleteModal(null)} disabled={deleteModal.busy} className="flex-1 h-11 rounded-lg text-[13px] font-bold text-slate-600 border transition-all disabled:opacity-40" style={{ borderColor: "rgba(17,24,39,0.15)" }}>Cancel</button>
                <button type="button" data-delete-confirm onClick={submit} disabled={deleteModal.busy} className="flex-[2] min-h-[48px] rounded-xl text-[14px] font-black text-white transition-all disabled:opacity-50" style={{ background: "#dc2626" }}>
                  {deleteModal.busy ? "Deleting…" : "Delete machine"}
                </button>
              </div>
            </FocusDialog>
          </div>
        );
      })()}

      {holdModal && (() => {
        const m = holdModal.machine;
        const submit = async () => {
          if (holdModal.busy) return;
          const painted = paintOnce(`hold:${m.id}`); if (!painted) return;   // 2026-12-18 (MT phone speed): taps in the same task as this one are ignored (one hold, one audit)
          // 2026-11-06 — quick-pick reason chips: the chip and the note are
          // saved together as text in the same hold reason field.
          const why = holdModal.release ? holdModal.reason.trim() : composeHoldReason(holdModal.chip, holdModal.reason);
          const whyErr = holdModal.release ? releaseReasonError(holdModal.reason) : holdReasonError(holdModal.chip, holdModal.reason);
          if (whyErr) { setHoldModal((prev) => prev ? { ...prev, error: holdModal.release ? whyErr : whyErr === "Write the reason." ? whyErr : "Write why the machine is being put on hold — or pick a reason." } : prev); try { document.querySelector("[data-hold-reason]")?.focus(); } catch { /* ignore */ } return; }
          setHoldModal((prev) => prev ? { ...prev, busy: true, error: "" } : prev);
          await painted;   // 2026-12-18 (MT phone speed item 2): "Saving…" on screen first; the same reason (read above) is saved right after
          const r = await settleSave(() => onSetMachineHold({ machineId: m.id, hold: !holdModal.release, reason: why }));
          if (r && r.success === false) { setHoldModal((prev) => prev ? { ...prev, busy: false, error: r.error || "Could not save." } : prev); return; }
          setHoldModal(null);
          showToast(`${m.bomKey}${m.serialNo ? ` · S/N ${m.serialNo}` : ""} ${holdModal.release ? "released from hold" : "put ON HOLD"}`);
        };
        return (
          <div data-hold-modal className="modal-backdrop fixed inset-0 z-[72] flex items-center justify-center p-4"
               style={{ background: "rgba(17,24,39,0.45)", backdropFilter: "blur(12px)" }}
               onClick={(e) => e.target === e.currentTarget && !holdModal.busy && setHoldModal(null)}>
            <FocusDialog aria-labelledby="mt-hold-title" className="relative w-full max-w-md rounded-2xl p-5" style={{ background: "var(--surface-raised)", border: "1px solid rgba(239,68,68,0.35)", boxShadow: "0 24px 70px rgba(17,24,39,0.2)" }}>
              <ModalX disabled={!!holdModal.busy} onClose={() => setHoldModal(null)} /><h3 id="mt-hold-title" className="text-base font-black text-slate-800 mb-1 pr-12">{holdModal.release ? "Release ON HOLD" : "Put machine ON HOLD"}</h3>
              <p className="text-[11px] text-slate-500 mb-3">{m.bomKey}{m.serialNo ? ` · S/N ${m.serialNo}` : ""} · now in {m.currentDepartment || m.stage}</p>
              {holdModal.release ? (
                <p className="text-[11px] text-slate-600 mb-3">On hold since {m.holdAt ? new Date(m.holdAt).toLocaleString() : "—"}: {m.holdReason || "no reason recorded"}. Releasing lets the machine be finished, transferred and accepted again.</p>
              ) : (
                <p className="text-[13px] text-slate-600 mb-3">Machine stops here until released.</p>
              )}
              {!holdModal.release && (
                <div className="mtx-chips" role="group" aria-label="Reason" data-hold-chips>
                  {HOLD_REASON_CHIPS.map((c) => (
                    <button key={c} type="button" data-hold-chip={c} aria-pressed={holdModal.chip === c} disabled={holdModal.busy}
                            className="mtx-chip"
                            onClick={() => setHoldModal((prev) => prev ? { ...prev, chip: prev.chip === c ? "" : c, error: "" } : prev)}>
                      {c}
                    </button>
                  ))}
                </div>
              )}
              <label className="block text-[11px] font-bold text-slate-600 mb-1">{holdModal.release ? <>Reason for release <span className="text-red-500">*</span></> : holdModal.chip && holdModal.chip !== HOLD_OTHER ? "Note (optional)" : <>Reason <span className="text-red-500">*</span></>}</label>
              {holdModal.release && <ReasonChips kind="release" tone="ok" label="Reason for release" value={holdModal.reason} disabled={!!holdModal.busy} setText={(fn) => setHoldModal((prev) => prev ? { ...prev, reason: fn(prev.reason || ""), error: "" } : prev)} />}
              {(() => { const holdBox = (
              <textarea data-hold-reason rows={2} value={holdModal.reason} disabled={holdModal.busy} autoFocus={!!holdModal.release}
                        onChange={(e) => setHoldModal((prev) => prev ? { ...prev, reason: e.target.value, error: "" } : prev)}
                        placeholder={holdModal.release ? "e.g. motor arrived" : holdModal.chip && holdModal.chip !== HOLD_OTHER ? "Add detail, e.g. motor from vendor" : "e.g. waiting for motor; quality check"}
                        className="w-full rounded-lg px-3 py-2.5 text-[13px] text-slate-800 outline-none"
                        style={{ background: "var(--surface-elevated)", border: "1px solid rgba(17,24,39,0.12)" }} />
              ); return holdModal.release && canVoice ? <VoiceNoteRecorder place="Release reason" disabled={!!holdModal.busy} setText={(fn) => setHoldModal((prev) => prev ? { ...prev, reason: fn(prev.reason || ""), error: "" } : prev)}>{holdBox}</VoiceNoteRecorder> : holdBox; })()}
              {holdModal.error && <div className="mt-3 text-[11px] font-bold px-3 py-2 rounded-lg" style={{ background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.4)", color: "#dc2626" }}>{holdModal.error}</div>}
              <div className="flex gap-2 mt-4">
                <button type="button" onClick={() => setHoldModal(null)} disabled={holdModal.busy} className="flex-1 h-11 rounded-lg text-[13px] font-bold text-slate-600 border transition-all disabled:opacity-40" style={{ borderColor: "rgba(17,24,39,0.12)" }}>Cancel</button>
                <button data-needs-net type="button" data-hold-confirm onClick={submit} disabled={holdModal.busy} className="flex-[2] min-h-[48px] rounded-xl text-[14px] font-black text-white transition-all disabled:opacity-50" style={{ background: holdModal.release ? "#15803d" : "#dc2626", color: "#ffffff" }}>
                  <LeadLabel text={holdModal.busy ? "Saving…" : holdModal.release ? "▶ Release ON HOLD" : "⏸ Put ON HOLD"} />
                </button>
              </div>
            </FocusDialog>
          </div>
        );
      })()}

      {pullBack && (() => {
        const h = pullBack.handover;
        const submit = async () => {
          if (pullBack.busy) return;
          if (!pullBack.reason.trim()) { setPullBack((prev) => prev ? { ...prev, error: "Write the reason for pulling this machine back." } : prev); return; }
          setPullBack((prev) => prev ? { ...prev, busy: true, error: "" } : prev);
          const r = await settleSave(() => onPullBackHandover({ handoverId: h.id, reason: pullBack.reason.trim() }), "Could not pull back.");
          if (r && r.success === false) { setPullBack((prev) => prev ? { ...prev, busy: false, error: r.error || "Could not pull back." } : prev); return; }
          setPullBack(null);
          showToast(`${h.bomKey}${h.serialNo ? ` · S/N ${h.serialNo}` : ""} pulled back`, `Stays in ${h.fromDepartment} · hand-over to ${h.toDepartment} cancelled`);
        };
        return (
          <div className="modal-backdrop fixed inset-0 z-[72] flex items-center justify-center p-4"
               style={{ background: "rgba(17,24,39,0.45)", backdropFilter: "blur(12px)" }}
               onClick={(e) => e.target === e.currentTarget && !pullBack.busy && setPullBack(null)}>
            <FocusDialog aria-label="Pull back" className="w-full max-w-md rounded-2xl p-5" style={{ background: "var(--surface-raised)", border: "1px solid rgba(239,68,68,0.35)", boxShadow: "0 24px 70px rgba(17,24,39,0.2)" }}>
              <h3 className="text-base font-black text-slate-800 mb-1">Pull back from {h.toDepartment}</h3>
              <p className="text-[11px] text-slate-500 mb-3">{h.bomKey}{h.serialNo ? ` · S/N ${h.serialNo}` : ""} · sent by {h.fromDepartment}</p>
              <p className="text-[11px] text-slate-600 mb-3">The hand-over to {h.toDepartment} is cancelled and the machine stays with {h.fromDepartment}, which can finish and transfer it again. The cancelled hand-over and your reason stay in the history.</p>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Reason <span className="text-red-500">*</span></label>
              <textarea rows={2} value={pullBack.reason} disabled={pullBack.busy} autoFocus
                        onChange={(e) => setPullBack((prev) => prev ? { ...prev, reason: e.target.value, error: "" } : prev)}
                        placeholder="e.g. sent to the wrong department; work not finished"
                        className="w-full rounded-lg px-3 py-2.5 text-[13px] text-slate-800 outline-none"
                        style={{ background: "var(--surface-elevated)", border: "1px solid rgba(17,24,39,0.12)" }} />
              {pullBack.error && <div className="mt-3 text-[11px] font-bold px-3 py-2 rounded-lg" style={{ background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.4)", color: "#dc2626" }}>{pullBack.error}</div>}
              <div className="flex gap-2 mt-4">
                <button type="button" onClick={() => setPullBack(null)} disabled={pullBack.busy} className="flex-1 h-11 rounded-lg text-[13px] font-bold text-slate-600 border transition-all disabled:opacity-40" style={{ borderColor: "rgba(17,24,39,0.12)" }}>Cancel</button>
                <button type="button" onClick={submit} disabled={pullBack.busy} className="flex-[2] min-h-[48px] rounded-xl text-[14px] font-black text-white transition-all disabled:opacity-50" style={{ background: "#dc2626", color: "#ffffff" }}>
                  {pullBack.busy ? "Pulling back…" : "↩ Pull back machine"}
                </button>
              </div>
            </FocusDialog>
          </div>
        );
      })()}

      {/* ── Sender Undo (2026-11-03, owner-approved) ── the worker who sent the
          machine takes it back within 5 minutes, before it is accepted. Same
          path as the admin Pull back (onPullBackHandover), re-checked on a
          fresh read inside the handler. */}
      {rackSendAsk && (() => {
        const yes = async () => {
          if (rackSendAsk.busy) return;
          setRackSendAsk((prev) => prev ? { ...prev, busy: true } : prev);
          try { await rackSendAsk.run(); } finally { setRackSendAsk(null); }
        };
        // zIndex inline: .modal-backdrop is z 50 in index.css, and this must
        // sit above the rack panel (z 65) it can be opened from.
        return (
          <div className="modal-backdrop fixed inset-0 z-[75] flex items-end sm:items-center justify-center p-3 sm:p-4" data-rack-send-ask
               style={{ background: "rgba(17,24,39,0.45)", backdropFilter: "blur(12px)", zIndex: 75 }}
               onClick={(e) => e.target === e.currentTarget && !rackSendAsk.busy && setRackSendAsk(null)}>
            <FocusDialog role="dialog" aria-modal="true" aria-label="Confirm send" className="w-full max-w-md rounded-2xl p-5" style={{ background: "var(--surface-raised)", border: "1px solid rgba(21,128,61,0.45)", boxShadow: "0 24px 70px rgba(17,24,39,0.2)", paddingBottom: "max(20px, env(safe-area-inset-bottom))" }}>
              <h3 className="text-[17px] font-black" style={{ color: "var(--text-strong)" }}>Send {rackSendAsk.name} to {rackSendAsk.to}?</h3>
              <p className="text-[15px] font-semibold mt-1" style={{ color: "var(--text-strong)" }}>Are you sure?</p>
              <p className="text-[12.5px] mt-1" style={{ color: "var(--text-dim)" }}>The rack becomes empty.</p>
              <div className="flex gap-2 mt-4">
                <button type="button" data-rack-send-no onClick={() => setRackSendAsk(null)} disabled={rackSendAsk.busy}
                        className="flex-1 min-h-[48px] rounded-xl text-[15px] font-bold border transition-all active:scale-[0.97] disabled:opacity-40"
                        style={{ borderColor: "rgba(17,24,39,0.15)", color: "#334155" }}>Keep here</button>
                <button data-needs-net type="button" data-rack-send-yes onClick={yes} disabled={rackSendAsk.busy}
                        className="flex-[2] min-h-[48px] rounded-xl text-[15px] font-black text-white transition-all active:scale-[0.97] disabled:opacity-80"
                        style={{ background: "#15803d" }}>
                  {rackSendAsk.busy ? "⏳ Please wait…" : `Send to ${rackSendAsk.to}`}
                </button>
              </div>
            </FocusDialog>
          </div>
        );
      })()}

      {undoAsk && (() => {
        const h = undoAsk.handover;
        const name = `${h.bomKey || "Machine"}${h.serialNo ? ` · ${h.serialNo}` : ""}`;
        const yes = async () => {
          if (undoAsk.busy) return;
          setUndoAsk((prev) => prev ? { ...prev, busy: true } : prev);
          const r = await settleSave(() => onPullBackHandover({ handoverId: h.id, bySender: true }), "Could not take it back.");
          setUndoAsk(null);
          if (r && r.success === false) { showToast("Cannot undo", r.error || "Could not take it back.", "urgent"); return; }
          showToast("Taken back", `${name} is back in ${h.fromDepartment}`);
        };
        return (
          <div className="modal-backdrop fixed inset-0 z-[72] flex items-end sm:items-center justify-center p-3 sm:p-4" data-sender-undo-ask
               style={{ background: "rgba(17,24,39,0.45)", backdropFilter: "blur(12px)" }}
               onClick={(e) => e.target === e.currentTarget && !undoAsk.busy && setUndoAsk(null)}>
            <FocusDialog aria-label="Confirm take back" className="w-full max-w-md rounded-2xl p-5" style={{ background: "var(--surface-raised)", border: "1px solid rgba(245,158,11,0.5)", boxShadow: "0 24px 70px rgba(17,24,39,0.2)", paddingBottom: "max(20px, env(safe-area-inset-bottom))" }}>
              <h3 className="text-[17px] font-black" style={{ color: "var(--text-strong)" }}>Take {name} back from {h.toDepartment}?</h3>
              <p className="text-[15px] font-semibold mt-1" style={{ color: "var(--text-strong)" }}>Are you sure?</p>
              <div className="flex gap-2 mt-4">
                <button type="button" onClick={() => setUndoAsk(null)} disabled={undoAsk.busy}
                        className="flex-1 min-h-[48px] rounded-xl text-[15px] font-bold border transition-all active:scale-[0.97] disabled:opacity-40"
                        style={{ borderColor: "rgba(17,24,39,0.15)", color: "#334155" }}>Cancel</button>
                <button data-needs-net type="button" data-sender-undo-yes onClick={yes} disabled={undoAsk.busy}
                        className="flex-[2] min-h-[48px] rounded-xl text-[15px] font-black transition-all active:scale-[0.97] disabled:opacity-80"
                        style={{ background: "#f59e0b", color: "#1f1300" }}>
                  {undoAsk.busy ? "⏳ Please wait…" : "Take back"}
                </button>
              </div>
            </FocusDialog>
          </div>
        );
      })()}

      {/* ── Pending job action (2026-10-30): part received / work completed ── */}
      {/* 2026-10-31 — Pending Jobs drawer for one machine (opened from its
          card). Same rows and actions as the Pending Jobs tab; closes itself
          when the machine has no job left. */}
      {/* 2026-12-14 (owner 11:57) — one machine's Pending jobs sheet: parts | departments; Part received opens the same dialog as everywhere (on top). */}
      {jobsSheet != null && (() => { const m = (machineLog || []).find((x) => sameId(x.id, jobsSheet)) || null; return m ? (
        <MachineJobsSheet machine={m} users={allUsers} photoFor={partPhotoFor(items)} view={machineJobsView({ machine: m, items: pendingHandoverItems, checklistResponses, users: allUsers })} canReceive={canReceiveJob}
                          called={calledJobsForMachine({ items: pendingHandoverItems, user: currentUser, departments: calledScopeDepartments({ staffMode, scopeMine, myDepartments, headDepartments }), machineId: m.id })} onOpenCalled={!staffMode ? () => { setJobsSheet(null); setShowCalled(true); } : null}
                          onReceive={onReceivePendingItem ? (p) => setJobAction({ item: p, action: "receive", notes: "", busy: false, error: "" }) : null} onOpenAll={() => { setJobsSheet(null); setJobsDrawer(m.id); }} onClose={() => setJobsSheet(null)} />) : null; })()}{/* 2026-12-18 10:59 (owner): the Called button's items for this machine (same selector + scope) */}
      {jobsDrawer != null && (() => {
        const m = machineLog.find((x) => sameId(x.id, jobsDrawer)) || null;
        const all = (pendingHandoverItems || []).filter((p) => sameId(p.machineId, jobsDrawer));
        const open = all.filter(pendingItemIsOpen);
        const done = all.filter(pendingItemIsDone);
        const openPartsN = open.filter(pendingItemIsPart).length;
        return (
          <div className="rack-panel-backdrop fixed inset-0 z-[66] flex justify-end" style={{ background: "rgba(17,24,39,0.35)", pointerEvents: jobAction ? "none" : "auto" }}
               onClick={(e) => e.target === e.currentTarget && !jobAction && setJobsDrawer(null)}>
            <FocusDialog role="dialog" aria-label={`Pending jobs for ${m?.serialNo || m?.bomKey || "machine"}`} data-jobs-drawer className="rack-panel h-full w-full max-w-[640px] flex flex-col" style={{ background: "var(--surface-card)", boxShadow: "-20px 0 60px rgba(17,24,39,0.25)" }}>
              <JobsDrawerHead machine={m} parts={openPartsN} work={open.length - openPartsN} done={done.length} onClose={() => setJobsDrawer(null)} />{/* 2026-12-15 (owner item 5): machine + serial once */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3">
                {renderJobBoard(all, { detailsKey: "drawer-completed" })}
              </div>
              <JobsDrawerDoneBar jobs={all} machine={m} pick={pickFor(jobsPick)} setPick={setPick} canComplete={canCompleteJob} resolve={onResolvePendingItem} toast={showToast} />
            </FocusDialog>
          </div>
        );
      })()}

      {jobAction && (() => {
        const p = jobAction.item;
        const m = machineLog.find((x) => sameId(x.id, p.machineId)) || null;
        const isReceive = jobAction.action === "receive";
        // 2026-10-31 — Part received asks for what the Item Master configures
        // for THIS item: a critical "serial" item needs one unique serial per
        // unit, a critical "checkbox" item its physical verification tick (plus
        // its check points for reference), a normal item the department's
        // physically-received tick. Nothing is recorded until that is given.
        const inv = p.itemCode ? Object.values(items || {}).flatMap((l) => Array.isArray(l) ? l : []).find((i) => i && i.code === p.itemCode) || null : null;
        // 2026-11-02 — a receipt is for the quantity that ACTUALLY arrived (it
        // can be less than what is pending; the rest stays pending). Only that
        // quantity goes into stock, and every receipt is kept as its own record.
        const remaining = pendingItemRemaining(p);
        const recvRoute = isReceive && !p.receivedAt ? recvRouteOf(p, jobAction.fromSupplier) : "receive";   // 2026-12-24 (owner ~15:40): part already in the store → Issue now
        const qtyText = jobAction.qtyText ?? (remaining != null ? String(remaining) : "");
        const recvQty = Number(qtyText);
        const qtyProblem = !isReceive ? "" : (qtyText === "" || !Number.isFinite(recvQty) || recvQty <= 0) ? "Enter the quantity that was actually received."
          : (remaining != null && recvQty > remaining) ? `Only ${remaining} is still pending — you entered ${recvQty}.` : "";
        // Critical = the Item Master says so, or the operator classified the
        // pending item as Critical when raising it (a manual item).
        // 2026-12-14 (owner 11:57) — CRITICAL = serial number per unit (whatever the Item Master input type); normal = a simple OK; every receipt names who received it and is signed.
        const req = receiveRequirement({ inv, job: p }); const critical = req.critical;
        const inputType = critical ? "serial" : "checkbox";
        const partName = [inv && inv.name, p.itemName, p.itemCode, p.description].find(Boolean) || "this part"; const receiverName = jobAction.receiver ?? (currentUser?.fullName || currentUser?.username || ""); const sigSvg = jobAction.sigSvg || "";
        const checkPoints = inv && Array.isArray(inv.checkPoints) ? inv.checkPoints : [];
        const serialCount = qtyProblem || !Number.isInteger(recvQty) ? 0 : Math.min(500, recvQty);
        const serials = (jobAction.serials || []).map((x) => String(x || "").trim());
        // Serials already recorded on ANY receipt or issued on any machine.
        const priorSerials = new Set([
          ...(pendingHandoverItems || []).flatMap((x) => (x.receipts || []).flatMap((r) => (r.verification && r.verification.serials) || [])),
          ...(outwardLog || []).flatMap((e) => (e.items || []).flatMap((it) => (it.criticalInput?.serials) || [])),
        ].map((x) => String(x || "").trim().toLowerCase()).filter(Boolean));
        const serialProblem = (() => {
          if (recvRoute !== "receive") return "";   // 2026-12-24: issued from store — no receipt form
          const filled = serials.slice(0, serialCount).filter(Boolean);
          const lower = filled.map((x) => x.toLowerCase());
          if (new Set(lower).size !== lower.length) return "Each unit needs a different serial number.";
          const used = lower.find((x) => priorSerials.has(x));
          if (used) return `Serial "${used}" has already been recorded.`;
          if (critical && inputType === "serial") {
            if (qtyProblem) return "";
            if (!Number.isInteger(recvQty)) return "A serial-numbered item is received in whole units.";
            if (filled.length < serialCount) return `Enter all ${serialCount} serial number${serialCount === 1 ? "" : "s"} for ${partName}.`;
          }
          return "";
        })();
        const recvMissing = !isReceive || p.receivedAt || recvRoute !== "receive" ? "" : receiveMissing({ req, qtyOk: !qtyProblem, serialsFilled: serialProblem ? 0 : serialCount, serialsNeeded: serialCount, okTicked: !!jobAction.verified, receiverName, signatureSvg: sigSvg });
        const receiveReady = !isReceive || p.receivedAt || (!qtyProblem && !serialProblem && !recvMissing);
        const receiveWhy = !isReceive || receiveReady ? "" : (qtyProblem || serialProblem || RECEIVE_MISSING_TEXT[recvMissing] || "");
        // 2026-11-03 — Work completed (work / comment jobs) needs a remark; a
        // part job is never completed here — receiving the part completes it.
        const remarkMissing = !isReceive && !String(jobAction.notes || "").trim();
        const partNotReceived = !isReceive && pendingItemIsPart(p) && !p.receivedAt;
        const blocked = !jobAction.busy && ((isReceive && !receiveReady) || remarkMissing || partNotReceived);
        // Owner's rule: no long message — the box that still needs filling turns red.
        const flagMissing = () => {
          setJobAction((prev) => prev && !prev.tried ? { ...prev, tried: true } : prev);
          if (isReceive) flagField(qtyProblem ? "[data-receive-qty-box]" : (recvMissing === "receiver" || recvMissing === "signature") ? "[data-receive-sign]" : "[data-receive-verify]");
          else if (remarkMissing) flagField("[data-job-remark]");
        };
        const submit = async () => {
          if (jobAction.busy) return;
          if (recvRoute !== "receive") { await issueFromStore(p, m, partName, recvRoute); return; }
          if (isReceive && !receiveReady) { setJobAction((prev) => prev ? { ...prev, error: receiveWhy } : prev); flagMissing(); return; }
          if (partNotReceived) { setJobAction((prev) => prev ? { ...prev, error: "A part job is completed by receiving the part — use Part received." } : prev); return; }
          if (remarkMissing) { flagMissing(); return; }
          const recvKey = jobAction.recvKey || newReceiptKey(); setJobAction((prev) => prev ? { ...prev, busy: true, error: "", recvKey } : prev);   // 2026-12-11 (owner, E3): one key per dialog — a retry after a lost answer is not recorded twice
          const filledSerials = serials.slice(0, serialCount).filter(Boolean);
          const signed = { receivedByPerson: String(receiverName || "").trim(), signatureSvg: sigSvg, signedAt: new Date().toISOString() };   // 2026-12-14 (owner): who received it + signature
          const verification = isReceive && !p.receivedAt
            ? (critical && inputType === "serial"
                ? { kind: "serial", critical: true, serials: filledSerials, ...(checkPoints.length ? { checkPoints } : {}), ...signed }
                : { kind: "checkbox", critical, verified: true, checkPoints, ...(filledSerials.length ? { serials: filledSerials } : {}), ...signed })
            : null;
          const r = await settleSave(async () => (isReceive   // 2026-12-15: a thrown save never leaves this dialog stuck on "Please wait"
            ? await onReceivePendingItem(p.id, { qty: recvQty, notes: jobAction.notes.trim(), verification, clientRef: recvKey })
            : await onResolvePendingItem(p.id, { notes: jobAction.notes.trim() })));
          if (r && r.success === false) { setJobAction((prev) => prev ? { ...prev, busy: false, error: r.error || "Could not save." } : prev); return; }
          setJobAction(null);
          // 2026-12-06 — a received part is fitted to the machine: the receipt
          // is issued straight out to it (stock is not left inflated).
          showToast(isReceive ? (r && r.fitted ? `${fitToastTitle(m)}${r.fullyReceived === false ? ` · ${r.remainingQty} still pending` : ""}` : r && r.fullyReceived === false ? `Received ${recvQty} · ${r.remainingQty} still pending` : r && r.completed ? "Part received · job completed" : "Part received") : "Work completed",
                    `${m?.bomKey || ""}${m?.serialNo ? ` · S/N ${m.serialNo}` : ""}${p.itemCode ? ` · ${p.itemCode}` : p.itemName ? ` · ${p.itemName}` : ""}${isReceive && r && r.fitted ? ` · ${recvQty} issued to the machine` : isReceive && r && r.stockInwarded ? ` · ${recvQty} added to stock` : ""}`);
          if (isReceive && r && r.fitError) showToast("Part not issued to the machine", r.fitError, "urgent");
        };
        return (
          <div className="modal-backdrop fixed inset-0 z-[96] flex items-center justify-center p-4"
               /* .modal-backdrop in index.css sets z-index: 50 and wins over
                  the z-[96] utility by source order, so the popup could sit
                  under the Pending Jobs drawer (66) / rack panel (65). The
                  inline value beats both stylesheets. */
               style={{ background: "rgba(17,24,39,0.45)", backdropFilter: "blur(12px)", zIndex: 96 }}
               onClick={(e) => e.target === e.currentTarget && !jobAction.busy && setJobAction(null)}>
            <FocusDialog aria-label={isReceive ? "Part received" : "Work completed"} className="relative w-full max-w-md rounded-2xl p-5 overflow-y-auto" data-job-action-sheet
                 style={{ maxHeight: "calc(100dvh - 32px)", background: "var(--surface-raised)", border: `1px solid ${isReceive ? "rgba(37,99,235,0.35)" : "rgba(22,163,74,0.35)"}`, boxShadow: "0 24px 70px rgba(17,24,39,0.2)" }}>
              <ModalX onClose={() => setJobAction(null)} disabled={!!jobAction.busy} />
              <h3 className="text-base font-black text-slate-800 mb-1">{isReceive ? "Part received" : "Work completed"}</h3>
              <p className="text-[11px] text-slate-500 mb-3">
                {m?.bomKey || "Machine"}{m?.serialNo ? ` · S/N ${m.serialNo}` : ""}{p.assignedDepartment ? ` · ${p.assignedDepartment}` : ""}
              </p>
              <div className="flow-root rounded-lg px-3 py-2 mb-3 text-[11.5px] text-slate-700" style={{ background: "rgba(17,24,39,0.03)", border: "1px solid rgba(17,24,39,0.08)" }}>{isReceive && <PartThumb src={partPhotoFor(items)(p)} size={40} className="mt-recv-photo" />}
                <div className="font-semibold">{p.description}</div>
                {p.itemCode && <div className="text-[10.5px] text-slate-500 mt-0.5">Part <span className="font-mono font-bold text-slate-700">{p.itemCode}</span>{p.itemName ? ` · ${p.itemName}` : ""}{p.qty != null ? ` · qty ${p.qty}` : ""}</div>}
                <JobHistory item={p} users={allUsers} compact />
              </div>
              {isReceive && !p.receivedAt && recvRoute === "receive" && (
                <p className="text-[11px] text-slate-600 mb-2">Records the part arriving for this machine. When the full quantity has arrived, the job is completed.</p>
              )}
              {isReceive && !p.receivedAt && recvRouteOf(p, false) !== "receive" && (() => { const storeStock = stockOfCode(items, p.itemCode); return (   /* 2026-12-24 (owner ~15:40): already in the store — issued from stock, not received again */
                <div data-receive-in-store={recvRoute} className="rounded-lg px-3 py-2.5 mb-3" style={{ background: "rgba(180,83,9,0.06)", border: "1px solid rgba(180,83,9,0.35)" }}>
                  <div className="text-[12px] font-bold" style={{ color: "#92400e" }}>
                    {jobAction.fromSupplier ? "Recorded as a new delivery from the supplier with Part received below (the received quantity is added to stock)."
                      : recvRoute === "issue" ? `Already in the store (${storeStock} in stock) — stock goes down once, it is not added again.`
                      : `Already in the store (${storeStock} in stock): ask Stores to press "Issue now" for this machine.`}
                  </div>
                  {recvRoute === "issue" && <div data-receive-issue-line className="mt-1.5 text-[14px] font-black text-slate-900">Issues {p.qty} from stock</div>}
                  <label className="mt-2 flex items-center gap-2 text-[12px] font-semibold text-slate-700" style={{ minHeight: 44 }}>
                    <input type="checkbox" data-receive-from-supplier checked={!!jobAction.fromSupplier} disabled={jobAction.busy}
                           onChange={(e) => setJobAction((prev) => prev ? { ...prev, fromSupplier: e.target.checked, error: "" } : prev)} style={{ width: 20, height: 20 }} />
                    Came straight from the supplier (a new delivery, not from the store)
                  </label>
                </div>
              ); })()}
              {isReceive && !p.receivedAt && recvRoute === "receive" && (
                <div data-receive-qty-box className="rounded-lg px-3 py-2.5 mb-3" style={{ background: "rgba(37,99,235,0.05)", border: "1px solid rgba(37,99,235,0.3)" }}>
                  <div className="text-[11px] text-slate-600 mb-1.5">
                    {p.qty != null
                      ? <>Ordered / pending <b>{p.qty}</b> · received so far <b>{Number(p.receivedQty) || 0}</b> · still pending <b>{remaining}</b></>
                      : <>No quantity was recorded on this job — enter what arrived.</>}
                  </div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Quantity received now <span className="text-red-500">*</span></label>
                  <input type="number" min="0" step="any" inputMode="decimal" data-receive-qty value={qtyText} disabled={jobAction.busy}
                         onChange={(e) => setJobAction((prev) => prev ? { ...prev, qtyText: e.target.value, error: "" } : prev)}
                         className="w-32 rounded-lg px-3 py-2 text-[14px] font-bold text-slate-900 outline-none"
                         style={{ background: "var(--surface-elevated)", border: "1px solid rgba(37,99,235,0.4)" }} />
                  {!qtyProblem && remaining != null && recvQty < remaining && (
                    <span data-receive-left className="ml-2 text-[11px] font-semibold text-slate-600">{remaining - recvQty} will stay pending</span>
                  )}
                  <div className="text-[10.5px] text-slate-500 mt-1.5">
                    {p.itemCode && inv
                      ? <>Only this quantity is added to stock ({inv.name}). The rest stays pending and can be received later.</>
                      : <>Not in the Item Master — the receipt is recorded on the job, no stock is changed.</>}
                  </div>
                  {qtyProblem && jobAction.tried && <div data-receive-qty-error className="text-[10.5px] font-semibold mt-1" style={{ color: "#dc2626" }}>{qtyProblem}</div>}
                </div>
              )}
              {isReceive && !p.receivedAt && recvRoute === "receive" && (
                <div data-receive-verify={critical ? inputType : "normal"} className="rounded-lg px-3 py-2.5 mb-3 space-y-2" style={{ background: critical ? "rgba(239,68,68,0.05)" : "rgba(21,128,61,0.05)", border: `1px solid ${critical ? "rgba(239,68,68,0.3)" : "rgba(21,128,61,0.3)"}` }}>
                  <div className="text-[11px] font-black" style={{ color: critical ? "#b91c1c" : "#15803d" }}>
                    {critical ? `CRITICAL ITEM · ${inputType === "serial" ? "serial number per unit" : "physical verification"}` : "Physical receipt check"}
                    {p.itemCode && !inv && <span className="ml-1 font-semibold text-slate-500">(not in Item Master)</span>}
                  </div>
                  {checkPoints.length > 0 && (
                    <ul className="text-[11px] text-slate-700 space-y-0.5">
                      {checkPoints.map((cp, i) => <li key={i} className="flex gap-1.5"><span className="text-slate-400">•</span>{cp}</li>)}
                    </ul>
                  )}
                  {checkPoints.length === 0 && p.criticalChecks && Array.isArray(p.criticalChecks.points) && p.criticalChecks.points.length > 0 && (
                    <ul data-receive-saved-checks className="text-[11px] text-slate-700 space-y-0.5">
                      {p.criticalChecks.points.map((cp, i) => <li key={i} className="flex gap-1.5"><span className="text-slate-400">{cp.ok ? "✓" : "☐"}</span>{cp.text}</li>)}
                    </ul>
                  )}
                  {critical && inputType === "serial" ? (
                    <div className="grid grid-cols-2 gap-1.5">
                      {Array.from({ length: serialCount }).map((_, idx) => (
                        <input key={idx} value={serials[idx] || ""} disabled={jobAction.busy} data-receive-serial={idx}
                               onChange={(e) => setJobAction((prev) => { if (!prev) return prev; const next = (prev.serials || []).slice(); next[idx] = e.target.value; return { ...prev, serials: next, error: "" }; })}
                               placeholder={`${partName} serial #${idx + 1}`}
                               className="rounded-md px-2 py-1.5 text-[12px] text-slate-900 outline-none"
                               style={{ background: "var(--surface-elevated)", border: "1px solid rgba(17,24,39,0.15)" }} />
                      ))}
                    </div>
                  ) : (
                    <>
                      <label className="flex items-start gap-2 cursor-pointer text-[11.5px] text-slate-800">
                        <input type="checkbox" data-receive-check checked={!!jobAction.verified} disabled={jobAction.busy}
                               onChange={(e) => setJobAction((prev) => prev ? { ...prev, verified: e.target.checked, error: "" } : prev)}
                               className="w-4 h-4 mt-0.5 accent-emerald-600" />
                        <span>{critical
                          ? `I have physically verified ${recvQty > 1 ? `all ${recvQty} units of ` : ""}${(inv && inv.name) || p.itemName || p.itemCode || p.description || "this part"} for this machine.`
                          : <><b>OK</b> — {`${p.assignedDepartment || "The department"} has physically received and checked ${(inv && inv.name) || p.itemName || p.itemCode || p.description || "this part"}${recvQty > 1 ? ` (${recvQty})` : ""}.`}</>}</span>
                      </label>
                      {/* A critical item with no serial rule in the Item Master
                          (a manually named part): serials can still be typed
                          in, one per unit — optional, not required. */}
                      {critical && serialCount > 0 && serialCount <= 50 && (
                        <div data-receive-serials-manual>
                          <div className="text-[10.5px] text-slate-500 mb-1">Serial numbers (optional — one per unit, if the part has them)</div>
                          <div className="grid grid-cols-2 gap-1.5">
                            {Array.from({ length: serialCount }).map((_, idx) => (
                              <input key={idx} value={serials[idx] || ""} disabled={jobAction.busy} data-receive-serial={idx}
                                     onChange={(e) => setJobAction((prev) => { if (!prev) return prev; const next = (prev.serials || []).slice(); next[idx] = e.target.value; return { ...prev, serials: next, error: "" }; })}
                                     placeholder={`serial #${idx + 1}`}
                                     className="rounded-md px-2 py-1.5 text-[12px] text-slate-900 outline-none"
                                     style={{ background: "var(--surface-elevated)", border: "1px solid rgba(17,24,39,0.15)" }} />
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                  {receiveWhy && !qtyProblem && <div className="text-[10.5px] font-semibold" style={{ color: "#b45309" }}>{receiveWhy}</div>}
                </div>
              )}
              {/* 2026-12-14 (owner 11:57) — who received the part, and their signature. */}
              {isReceive && !p.receivedAt && recvRoute === "receive" && <ReceiveSignBlock receiverName={receiverName} sigSvg={sigSvg} busy={!!jobAction.busy} onName={(v) => setJobAction((prev) => prev ? { ...prev, receiver: v, error: "" } : prev)} onSig={(v) => setJobAction((prev) => prev ? { ...prev, sigSvg: v, error: "" } : prev)} />}
              {!isReceive && (p.itemCode || p.itemName) && !p.receivedAt && (
                <p className="text-[11px] font-bold mb-2" style={{ color: "#b45309" }}>This part has not been recorded as received. Mark it completed only if the work is actually done.</p>
              )}
              <label className="block text-[11px] font-bold text-slate-600 mb-1">{isReceive ? "Receive remark / reason (optional)" : <>Completion remark <span className="text-red-500">*</span></>}</label>
              {!isReceive && <ReasonChips kind="workDone" tone="ok" label="Completion remark" value={jobAction.notes} disabled={!!jobAction.busy} setText={(fn) => setJobAction((prev) => prev ? { ...prev, notes: fn(prev.notes || ""), error: "" } : prev)} />}
              {(() => {
                const remarkBox = (
                  <input value={jobAction.notes} disabled={jobAction.busy} autoFocus data-job-remark={isReceive ? undefined : ""}
                         onChange={(e) => setJobAction((prev) => prev ? { ...prev, notes: e.target.value, error: "" } : prev)}
                         onKeyDown={(e) => e.key === "Enter" && submit()}
                         placeholder={isReceive ? "e.g. received from Stores, 2 pcs — replacement for the damaged cover" : "e.g. fitted and tested"}
                         className="w-full rounded-lg px-3 py-2.5 text-[13px] text-slate-800 outline-none"
                         style={{ background: "var(--surface-elevated)", border: "1px solid rgba(17,24,39,0.12)" }} />
                );
                // 2026-11-03 — the 🎤 is a small icon inside the remark box.
                return !isReceive && canVoice ? (
                  <div data-job-remark-voice>
                    <VoiceNoteRecorder place="Work completed" item={p.description || ""}
                                       disabled={!!jobAction.busy} setText={(fn) => setJobAction((prev) => prev ? { ...prev, notes: fn(prev.notes || ""), error: "" } : prev)}>{remarkBox}</VoiceNoteRecorder>
                  </div>
                ) : remarkBox;
              })()}
              {jobAction.error && (
                <div className="mt-3 text-[11px] font-bold px-3 py-2 rounded-lg" style={{ background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.4)", color: "#dc2626" }}>{jobAction.error}</div>
              )}
              <div className="flex gap-2 mt-4">
                <button type="button" onClick={() => setJobAction(null)} disabled={jobAction.busy}
                        className="mt-cancel flex-1 h-11 rounded-lg text-[13px] font-bold text-slate-600 border transition-all disabled:opacity-40" style={{ borderColor: "rgba(17,24,39,0.12)" }}>
                  Cancel
                </button>
                <span className="flex-[2] flex" onClick={() => { if (blocked) flagMissing(); }}>
                <button data-needs-net type="button" data-job-submit onClick={submit} disabled={jobAction.busy || (isReceive && !receiveReady) || remarkMissing || partNotReceived}
                        title={isReceive && !receiveReady ? receiveWhy : remarkMissing ? "Write what was done" : ""}
                        className="flex-1 min-h-[48px] rounded-xl text-[14px] font-black text-white transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                        style={{ background: isReceive ? "#1d4ed8" : "linear-gradient(135deg,#16a34a,#15803d)", color: "#ffffff", pointerEvents: blocked ? "none" : undefined }}>
                  {jobAction.busy ? "⏳ Please wait…" : isReceive ? (remaining != null && recvQty > 0 && recvQty < remaining ? `✓ Receive ${recvQty} · ${remaining - recvQty} stays pending` : "✓ Part received") : "✓ Work completed"}
                </button>
                </span>
              </div>
            </FocusDialog>
          </div>
        );
      })()}

      {/* ── Phase 1 — Report Issue Modal ──
          Raises a pending item against the department that must come and fix
          it. The machine does not move; the responsible department is called
          to it. Tracking only — it never blocks Finish & Transfer. */}
      {raiseModal && <RaiseIssueModal kit={{ ModalX, ReasonChips, VoiceNoteRecorder, FocusDialog }} raiseModal={raiseModal} setRaiseModal={setRaiseModal} raiseText={raiseText} setRaiseText={setRaiseText} raiseDept={raiseDept} setRaiseDept={setRaiseDept} raiseBusy={raiseBusy} setRaiseBusy={setRaiseBusy} raiseErr={raiseErr} setRaiseErr={setRaiseErr} raisePart={raisePart} setRaisePart={setRaisePart} inventoryFlat={inventoryFlat} onRaisePendingItem={onRaisePendingItem} showToast={showToast} />}

      {/* ── Start Production Modal ── */}
      {fillSlot && <FillSlotModal fillSlot={fillSlot} setFillSlot={setFillSlot} fillErr={fillErr} setFillErr={setFillErr} rackBomsFor={rackBomsFor} rackView={rackView} canDo={canDo} onAssignRackSlot={onAssignRackSlot} onReserveRackSlot={onReserveRackSlot} bomSection={bomSection} bomOpen={bomOpen} toggleBom={toggleBom} showToast={showToast} />}

      {startProd && <StartProdModal startProd={startProd} setStartProd={setStartProd} startSel={startSel} toggleStartSel={toggleStartSel} startErr={startErr} setStartErr={setStartErr} rackMachinesFor={rackMachinesFor} pendingForMachine={pendingForMachine} confirmStartProd={confirmStartProd} onRemoveRackMachine={onRemoveRackMachine} setRemoveRackConfirm={setRemoveRackConfirm} canDo={canDo} />}

      {/* 2026-06-02 — Confirm-then-remove rack build modal. Mirrors the
          OutwardPage version. Without this modal AND its state, the parent
          Start Production modal threw a ReferenceError on render because
          setRemoveRackConfirm was undefined in scope. */}
      {removeRackConfirm && (
        <div className="modal-backdrop fixed inset-0 z-[80] flex items-center justify-center p-4"
             style={{ background: "rgba(17,24,39,0.45)", backdropFilter: "blur(12px)" }}
             onClick={(e) => e.target === e.currentTarget && setRemoveRackConfirm(null)}>
          <FocusDialog aria-label="Remove machine from rack" className="relative w-full max-w-sm rounded-2xl overflow-hidden"
               style={{ background: "var(--surface-elevated)", border: "1px solid rgba(239,68,68,0.4)", boxShadow: "0 40px 80px rgba(17,24,39,0.22)" }}>
            <ModalX onClose={() => setRemoveRackConfirm(null)} />
            <div className="px-5 py-4 border-b border-slate-200" style={{ background: "rgba(239,68,68,0.06)" }}>
              <div className="text-sm font-black text-red-400"><LeadIcon e="🗑" />Remove Machine From Rack?</div>
              <div className="text-[10px] text-slate-500 mt-0.5">
                {removeRackConfirm.bomKey}{removeRackConfirm.serialNo ? ` · S/N ${removeRackConfirm.serialNo}` : ""}
              </div>
            </div>
            <div className="px-5 py-4 space-y-2.5 text-[11px]">
              <div className="text-slate-500">This will:</div>
              <ul className="space-y-1 ml-1">
                <li className="flex gap-2"><span className="text-emerald-400">✓</span><span className="text-slate-400">Restore the issued components to inventory</span></li>
                <li className="flex gap-2"><span className="text-emerald-400">✓</span><span className="text-slate-400">Cancel any pending material requests for this build</span></li>
                <li className="flex gap-2"><span className="text-emerald-400">✓</span><span className="text-slate-400">Remove the outward entry from reports</span></li>
                <li className="flex gap-2"><span className="text-emerald-400">✓</span><span className="text-slate-400">Write an audit log entry</span></li>
              </ul>
              <div className="text-[10px] text-slate-500 pt-1">This action cannot be undone.</div>
            </div>
            <div className="px-5 py-4 border-t border-slate-200 flex gap-2" style={{ background: "#f8f9fb" }}>
              <button autoFocus
                      onClick={() => setRemoveRackConfirm(null)}
                      className="mt-cancel text-[11px] font-bold px-3 py-1.5 rounded-lg text-slate-400 border border-slate-200 bg-slate-50 hover:bg-slate-100 hover:text-slate-900 transition-all">
                Cancel
              </button>
              <div className="flex-1" />
              <button onClick={async () => {
                          const cfm = removeRackConfirm;
                          setRemoveRackConfirm(null);
                          if (!onRemoveRackMachine) { showToast("You can't remove this machine", "Ask your admin for permission.", "warning"); return; }
                          const res = await onRemoveRackMachine(cfm.machineId);
                          if (res?.success) {
                            showToast(`Removed ${cfm.bomKey}${cfm.serialNo ? ` · ${cfm.serialNo}` : ""}`, `${res.restored || 0} component(s) returned to stock`);
                            const remaining = rackMachinesFor(startProd?.key || "").filter((m) => !sameId(m.id, cfm.machineId));
                            if (startProd && remaining.length === 0) setStartProd(null);
                          } else {
                            showToast("Could not remove the machine", failText(res), "urgent");
                          }
                        }}
                      className="inline-flex items-center gap-1.5 text-[11px] font-bold rounded-lg px-4 py-1.5 text-white border transition-all"
                      style={{ background: "#b91c1c", borderColor: "rgba(239,68,68,0.5)", color: "#ffffff" }}>
                <LeadIcon e="🗑" />Remove
              </button>
            </div>
          </FocusDialog>
        </div>
      )}

      {/* ── Phase A — Finish & Transfer modal ── */}
      {finishModal && (() => {
        const { machine, toDepartment, narration } = finishModal;
        const fromDepartment = machine.currentDepartment || machine.stage;
        // 2026-10-31 — a rack machine finishing Assembly goes BACK TO ITS RACK
        // as "Assembled · Ready"; an admin then sends it to Mechanical from
        // the Rack View. The popup keeps workers, signature, checklist and
        // pending work, but offers no direct transfer.
        const rackReturn = !!machine.rackSlot && fromDepartment === "Assembly" && isRackReleaseHop(fromDepartment, toDepartment);
        // Migration 027 — per-machine override wins over global workflow setting.
        const expectedCfg = (machine.deptDurations && machine.deptDurations[fromDepartment])
          || workflow.dept_durations[fromDepartment];
        const expectedMin = (expectedCfg && expectedCfg.minutes) || 0;
        const { actualMinutes, overrunMinutes, isOverrun } = machineDeptTimer(machine, expectedMin, nowTick);
        return (
          <div className="modal-backdrop fixed inset-0 z-[90] flex items-center justify-center p-4"
               style={{ background: "rgba(17,24,39,0.45)", backdropFilter: "blur(10px)" }}
               onClick={(e) => e.target === e.currentTarget && !transferBusy && setFinishModal(null)}>
            <FocusDialog aria-labelledby="mt-finish-title" className="bp-dialog relative w-full max-w-md rounded-2xl overflow-hidden flex flex-col bg-white"
                 style={{ border: "1px solid #e2e8f0", boxShadow: "0 25px 60px rgba(0,0,0,0.18)", maxHeight: "90vh" }}>
              <ModalX onClose={() => setFinishModal(null)} disabled={transferBusy} />
              <div className="px-6 py-5 border-b border-slate-100 flex-shrink-0 bg-white">
                <div id="mt-finish-title" className="text-sm font-black text-slate-900">{rackReturn ? "Finish Assembly · Return to Rack" : "Finish & Transfer"}</div>
                {(() => {
                  // World UI: required steps done so far (display only).
                  const steps = [
                    ...(isOverrun ? [!!narration.trim()] : []),
                    ...(finishModal.template && Array.isArray(finishModal.answers) && finishModal.answers.length ? [validateChecklistAnswers(finishModal.answers).ok] : []),
                    !pendingItemsProblem(finishModal.owedItems),
                  ];
                  const done = steps.filter(Boolean).length;
                  return (
                    <div className="wu-progress" data-wu-progress aria-label={`${done} of ${steps.length} steps done`}>
                      <div className="wu-progress-track"><i style={{ transform: `scaleX(${done / steps.length})` }} /></div>
                      <span>{done} of {steps.length} done</span>
                    </div>
                  );
                })()}
              </div>
              <div className="p-5 space-y-4 flex-1 overflow-y-auto">
                {finishModal.draftRestored && (
                  <div className="mtx-restored" data-draft-restored role="status">
                    <History size={15} strokeWidth={2.2} aria-hidden="true" /><span>{DRAFT_RESTORED_TEXT}</span>
                  </div>
                )}
                {/* 2026-12-15 23:20 (owner item 6) — boarding pass (display only): the values the old From / To / Time boxes showed —
                    Target is the BOM duration copied at Outward; Actual runs from when this department accepted (or started) it. */}
                <FinishPass machine={machine} name={machine.bomLabel || (bomDefs || {})[machine.bomKey]?.label || ""} fromDepartment={fromDepartment}
                  toLabel={rackReturn ? "Returns to" : "To"} to={rackReturn ? `Rack ${slotLabel(machine.rackSlot)}` : toDepartment}
                  expectedMin={expectedMin} actualMinutes={actualMinutes} overrunMinutes={overrunMinutes} isOverrun={isOverrun}
                  ckTotal={finishModal.template && Array.isArray(finishModal.answers) ? finishModal.answers.length : 0}
                  ckLeft={finishModal.template && Array.isArray(finishModal.answers) && finishModal.answers.length ? validateChecklistAnswers(finishModal.answers).missing.length : 0}
                  owedN={cleanPendingJobs(finishModal.owedItems || []).length} openN={(pendingHandoverItems || []).filter((p) => sameId(p.machineId, machine.id) && pendingItemIsOpen(p)).length} />
                {isOverrun && (
                  <div data-transfer-delay className="rounded-xl">
                    <label className="text-[13px] font-bold text-slate-700 block mb-1.5">
                      Delay reason (required)
                      <span className="text-slate-500 ml-0.5">*</span>
                    </label>
                    <ReasonChips kind="finishLate" label="Delay reason" value={narration} disabled={transferBusy} setText={(fn) => setFinishModal((prev) => prev ? { ...prev, narration: fn(prev.narration || "") } : prev)} />
                    {(() => {
                      const delayBox = (
                        <textarea
                          value={narration}
                          onChange={(e) => setFinishModal((prev) => prev ? { ...prev, narration: e.target.value } : prev)}
                          placeholder="Reason"
                          rows={3}
                          autoFocus={!fingerFirst()}   // MT audit 2026-12-23 (M11): no phone keyboard over the reason chips on open
                          className="w-full bg-white border border-red-300 rounded-lg px-3 py-2 text-[12px] text-slate-900 placeholder-slate-400 outline-none focus:border-red-400 focus:ring-2 focus:ring-red-100 transition-colors"
                        />
                      );
                      return canVoice ? (
                        <VoiceNoteRecorder place="Delay reason" disabled={transferBusy}
                                           setText={(fn) => setFinishModal((prev) => prev ? { ...prev, narration: fn(prev.narration || "") } : prev)}>{delayBox}</VoiceNoteRecorder>
                      ) : delayBox;
                    })()}
                  </div>
                )}

                {/* 2026-11-02 — no signature and no employee names at Transfer: the
                    logged-in user and department are recorded automatically.
                    2026-11-03 — the "Transferred by …" note box was removed
                    (owner: fewer words); the recording itself is unchanged. */}

                {/* Phase B — Department checklist (if a template exists for this dept) */}
                {finishModal.template && Array.isArray(finishModal.answers) && finishModal.answers.length > 0 && (
                  <div data-transfer-checklist className="rounded-xl border border-slate-200 bg-white px-3 py-3">
                    <div className="text-[11px] font-black text-slate-800 mb-2">
                      Checklist · {finishModal.template.name}
                    </div>
                    <ChecklistBulkBar
                      answers={finishModal.answers}
                      onSetAll={(v) => setFinishModal((prev) => prev ? { ...prev, answers: setAllAnswers(prev.answers, v) } : prev)}
                    />
                    <ChecklistRows answers={finishModal.answers}
                      onToggle={(i, v) => setFinishModal((prev) => prev ? { ...prev, answers: toggleAnswer(prev.answers, i, v) } : prev)}
                      onRemark={(i, t) => setFinishModal((prev) => prev ? { ...prev, answers: setAnswerRemark(prev.answers, i, t) } : prev)}
                      voice={canVoice ? (i, a, field) => (
                        <VoiceNoteRecorder place="Transfer checklist" item={a.label} disabled={transferBusy}
                                           setText={(fn) => setFinishModal((prev) => prev ? { ...prev, answers: setAnswerRemark(prev.answers, i, fn((prev.answers[i] || {}).remark || "")) } : prev)}>{field}</VoiceNoteRecorder>
                      ) : null} />
                  </div>
                )}

                {/* ── Phase 1 — work this department still owes ──
                    A part on order must not hold the whole line, so the machine
                    goes on and the obligation follows it. It stays on this
                    department's list and stops the machine reaching Ready. */}
                <div data-transfer-pending className="pt-4 mt-4 border-t border-slate-100 rounded-xl">
                  <div className="text-[13px] font-bold text-slate-800 mb-2">
                    Anything still pending from {fromDepartment}?
                  </div>
                  <PendingJobRows rows={finishModal.owedItems || []} inventory={inventoryFlat} photoFor={partPhotoFor(items)} disabled={transferBusy} renderWho={(i, r, set, ui) => <PendingWho r={r} i={i} set={set} here={fromDepartment} disabled={transferBusy} part={r.pendingType !== "comment"} {...ui} />}
                                  addLabel="+ Add Pending Item" mode="item" allowComment
                                  renderVoice={canVoice ? (i, r, setText, field) => <VoiceNoteRecorder place="Pending item" item={r.description} disabled={transferBusy} setText={setText || null}>{field}</VoiceNoteRecorder> : null}
                                  onChange={(rows) => setFinishModal((prev) => prev ? { ...prev, owedItems: rows } : prev)} />
                  {pendingItemsProblem(finishModal.owedItems) && <div data-pending-item-problem className="mt-1.5 text-[11px] font-semibold" style={{ color: "#b45309" }}>{pendingItemsProblem(finishModal.owedItems)}</div>}
                </div>
                {onUploadAttachment && <FinishPhotoPicker file={finishModal.photo || null} disabled={transferBusy} onChange={(f) => setFinishModal((prev) => prev ? { ...prev, photo: f } : prev)} />}{/* 2026-12-18 (owner item 4): optional, never required */}
              </div>
              <LeftToDo data-finish-left style={{ background: "#fff", borderTop: "1px solid #f1f5f9" }} text={transferBusy ? "" : leftToDoText({
                needLateReason: isOverrun && !narration.trim(),
                checksLeft: finishModal.template && Array.isArray(finishModal.answers) && finishModal.answers.length ? validateChecklistAnswers(finishModal.answers).missing.length : 0,
              })} />
              <div className="bp-foot px-5 py-3 border-t border-slate-100 flex items-center justify-between flex-shrink-0 bg-white">
                <button onClick={() => !transferBusy && setFinishModal(null)} disabled={transferBusy}
                        className="mt-cancel text-[12px] font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 px-4 py-2 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed">
                  Cancel
                </button>
                <span onClick={() => { if ((!transferBusy && isOverrun && !narration.trim())) flagField("[data-transfer-delay]"); }}>
                <button data-needs-net onClick={submitFinishTransfer} data-finish-confirm disabled={transferBusy || (isOverrun && !narration.trim())}
                        className="text-[12px] font-bold text-slate-900 bg-amber-600 hover:bg-amber-700 px-5 py-2 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed" style={{ color: "#fff", pointerEvents: (!transferBusy && isOverrun && !narration.trim()) ? "none" : undefined }}>
                  {transferBusy ? "⏳ Please wait…" : rackReturn ? `✓ Assembled · Return to ${slotLabel(machine.rackSlot)}` : `Finish & Transfer → ${toDepartment}`}
                </button>
                </span>
              </div>
            </FocusDialog>
          </div>
        );
      })()}

      {/* ── Migration 032 — Trial Certificate input + view modals ── */}
      {trialCertModal && (
        <TrialCertificateModal
          machine={trialCertModal.machine} trialGroup={trialGroupMembers(machineLog, trialCertModal.machine)}
          nowTick={nowTick}
          workflow={workflow}
          busy={transferBusy}
          initialCert={certModalSeed(trialCertModal, trialGroupMembers(machineLog, trialCertModal.machine))}   /* 2026-12-24 (owner ~15:40): Finish → Ready opens the saved certificate (mtBugsA1224.js) */
          editOnly={!!trialCertModal.editOnly}
          company={rptCompany(settings)} bomDef={(bomDefs || {})[trialCertModal.machine.bomKey] || null} machineLog={machineLog}
          onClose={() => !transferBusy && setTrialCertModal(null)}
          onSubmit={trialCertModal.editOnly ? saveTrialCertificate : submitTrialCertificate} currentUser={currentUser} onSaveTrialVideo={onSaveTrialVideo} onSkipTrialVideo={onSkipTrialVideo}
          canUploadVideo={canFinishTransfer(canDo)}
        />
      )}
      {trialCertViewModal && (
        <TrialCertificatePrintModal
          machine={trialCertViewModal}
          company={rptCompany(settings)}
          onClose={() => setTrialCertViewModal(null)} currentUser={currentUser} onSaveTrialVideo={onSaveTrialVideo} members={trialGroupMembers(machineLog, trialCertViewModal)}
          canUploadVideo={canFinishTransfer(canDo)}
        />
      )}

      {/* ── Phase A — Accept modal (password re-auth + signature) ── */}
      {acceptModal && (() => {
        const { handover, password, sigSvg, busy, error } = acceptModal;
        const setField = (patch) => setAcceptModal((prev) => prev ? { ...prev, ...patch } : prev);
        // Feature 5 — team members from Settings → Employees active in toDepartment.
        const acceptDeptEmps = (settings?.employeeMembers || []).filter((m) => m && m.active
          && Array.isArray(m.departments) && m.departments.includes(handover.toDepartment));
        const selectedTeam = Array.isArray(acceptModal.acceptTeamMembers) ? acceptModal.acceptTeamMembers : [];
        const toggleTeamMember = (name) => {
          const next = selectedTeam.includes(name)
            ? selectedTeam.filter((n) => n !== name)
            : [...selectedTeam, name];
          setField({ acceptTeamMembers: next });
        };
        // Main person (the logged-in head, or whoever really accepts) + others.
        const meName = currentUser?.fullName || currentUser?.username || "";
        const deptNames = acceptDeptEmps.map((m) => m.name);
        const mainName = acceptModal.acceptMain || selectedTeam[0] || "";
        const mainOptions = Array.from(new Set([...(meName ? [meName] : []), ...deptNames, ...(mainName ? [mainName] : [])]));
        const others = selectedTeam.filter((n) => n !== mainName);
        const addableOthers = deptNames.filter((n) => n !== mainName && !selectedTeam.includes(n));
        const setMain = (name) => setField({ acceptMain: name, acceptTeamMembers: [name, ...selectedTeam.filter((n) => n !== name && n !== mainName)], error: "" });
        const hasChecklist = !!(acceptModal.checklistTemplate && (acceptModal.checklistAnswers || []).length > 0);
        const stepBase = acceptDeptEmps.length > 0 ? 2 : 1;
        const stepHead = (n, title, done) => (
          <div className="flex items-center gap-2 mb-2">
            <span className={done ? "accept-pop" : ""} style={{ width: 26, height: 26, borderRadius: 999, display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 900, color: "#fff", background: done ? "#15803d" : "#1f2937" }}>{done ? "✓" : n}</span>
            <span className="text-[15px] font-black text-slate-900">{title}</span>
          </div>
        );
        const whyNot = busy ? "" : (acceptDeptEmps.length > 0 && selectedTeam.filter(Boolean).length === 0) ? "Pick who is accepting."
          : !sigSvg ? "Please sign in the box above."
          : (workflow.require_password_at_accept && !password) ? "Enter your password." : "";
        return (
          <div className="modal-backdrop fixed inset-0 z-[90] flex items-center justify-center p-4"
               style={{ background: "rgba(17,24,39,0.45)", backdropFilter: "blur(10px)" }}
               onClick={(e) => e.target === e.currentTarget && !busy && setAcceptModal(null)}>
            <FocusDialog aria-labelledby="mt-accept-title" className="bp-dialog relative w-full max-w-md rounded-2xl overflow-hidden flex flex-col"
                 style={{ background: "var(--surface-elevated)", border: "1px solid rgba(14,23,38,0.10)", boxShadow: "0 40px 80px rgba(17,24,39,0.22)", maxHeight: "90vh" }}>
              <ModalX onClose={() => setAcceptModal(null)} disabled={!!busy} />
              <div className="px-6 py-5 border-b border-slate-200 flex-shrink-0 bg-white" data-sheet-head>
                <div id="mt-accept-title" className="text-sm font-black text-slate-900">{handover.takeFromRack ? takeAcceptTitle(handover, (machineLog || []).find((x) => sameId(x.id, handover.machineId))) : <>Accept into {handover.toDepartment}</>}</div>
                {(() => {
                  // World UI: how far along the required steps are (display only).
                  const steps = [...(acceptLateNow(handover) ? [!!String(acceptModal.holdReason || "").trim()] : []),   // 2026-12-11 (owner-approved item 10): a late accept counts its reason as a step
                    ...(acceptDeptEmps.length > 0 ? [selectedTeam.filter(Boolean).length > 0] : []),
                    !!sigSvg,
                    ...(hasChecklist ? [validateChecklistAnswers(acceptModal.checklistAnswers || []).ok] : []),
                  ];
                  const done = steps.filter(Boolean).length;
                  return (
                    <div className="wu-progress" data-wu-progress aria-label={`${done} of ${steps.length} steps done`}>
                      <div className="wu-progress-track"><i style={{ transform: `scaleX(${steps.length ? done / steps.length : 1})` }} /></div>
                      <span>{done} of {steps.length} done</span>
                    </div>
                  );
                })()}
              </div>
              <div className="p-5 space-y-4 flex-1 overflow-y-auto">
                {acceptModal.draftRestored && (
                  <div className="mtx-restored" data-draft-restored role="status">
                    <History size={15} strokeWidth={2.2} aria-hidden="true" /><span>{DRAFT_RESTORED_TEXT}</span>
                  </div>
                )}
                {/* 2026-12-15 23:20 (owner item 6) — boarding pass (display only): the board's own accept clock (acceptTiming) + status chips */}
                <AcceptPass handover={handover} machine={machineOfHandover(handover)} bomDefs={bomDefs} timing={acceptTiming(handover, nowTick, undefined, machineOfHandover(handover))}
                  late={acceptLateNow(handover)} signed={!!sigSvg} openN={(pendingHandoverItems || []).filter((p) => sameId(p.machineId, handover.machineId) && pendingItemIsOpen(p)).length}
                  ckTotal={hasChecklist ? (acceptModal.checklistAnswers || []).length : 0}
                  ckLeft={hasChecklist ? validateChecklistAnswers(acceptModal.checklistAnswers || []).missing.length : 0} />
                <FinishPhotoThumb attachments={attachments} handover={handover} />{/* 2026-12-18 (owner item 4): "Photo from <Dept>" */}
                {handover.overrunNarration && (
                  <div className="rounded-lg px-3 py-2" style={{ background: "rgba(234,179,8,0.08)", border: "1px solid rgba(234,179,8,0.3)" }}>
                    <div className="text-[11px] font-bold text-amber-700 mb-0.5">Sender's delay note</div>
                    <div className="text-[12px] text-amber-900 italic">"{handover.overrunNarration}"</div>
                  </div>
                )}
                {acceptLateNow(handover) && (
                  <div className="rounded-lg px-3 py-2.5" style={{ background: "rgba(239,68,68,0.06)", border: "1px solid rgba(239,68,68,0.35)" }}>
                    <div className="text-[10px] font-bold uppercase tracking-wide mb-1" style={{ color: "#b91c1c" }}>
                      <LeadIcon e="🚦" />On hold · {formatDuration(acceptHeldNow(handover))} past the acceptance window
                    </div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">Reason for late acceptance <span className="text-red-500">*</span></label>
                    <div className="grid grid-cols-2 gap-2 mb-2" data-late-reasons>
                      {[["👷", "Worker on leave"], ["📦", "Parts missing"], ["🔧", "Other machine first"], ["✏️", "Other"]].map(([icon, label]) => {
                        const on = (acceptModal.holdPick || "") === label;
                        return (
                          <button key={label} type="button" data-late-reason={label} disabled={acceptModal.busy}
                                  onClick={() => setField({ holdPick: label, holdReason: label === "Other" ? "" : label, error: "" })}
                                  className={`rounded-xl text-[13px] font-bold flex items-center justify-center gap-1.5 px-2 transition-all ${on ? "accept-pop" : ""}`}
                                  style={{ minHeight: 48, background: on ? "#dc2626" : "#fff", color: on ? "#fff" : "#7f1d1d", border: `2px solid ${on ? "#dc2626" : "rgba(239,68,68,0.35)"}` }}>
                            <span style={{ fontSize: 17 }}><Glyph e={icon} size={17} /></span>{label}
                          </button>
                        );
                      })}
                    </div>
                    {(acceptModal.holdPick === "Other" || (!acceptModal.holdPick && (acceptModal.holdReason || ""))) && (() => {
                      const lateBox = (
                        <textarea rows={2} value={acceptModal.holdReason || ""} disabled={acceptModal.busy} autoFocus
                                  onChange={(e) => setField({ holdReason: e.target.value, error: "" })}
                                  placeholder="Write the reason"
                                  className="w-full bg-white border-2 border-red-200 rounded-lg px-3 py-2 text-[14px] text-slate-900 outline-none focus:border-red-400" />
                      );
                      return acceptModal.holdPick === "Other" && canVoice ? (
                        <VoiceNoteRecorder place="Late reason" disabled={!!acceptModal.busy}
                                           setText={(fn) => setAcceptModal((prev) => prev ? { ...prev, holdReason: fn(prev.holdReason || ""), error: "" } : prev)}>{lateBox}</VoiceNoteRecorder>
                      ) : lateBox;
                    })()}
                  </div>
                )}
                {(
                  <>
                    {workflow.require_password_at_accept ? (
                      <div>
                        <label className="text-[12px] font-bold text-slate-600 block mb-1.5">Password</label>
                        <input type="password" value={password} autoFocus
                               onChange={(e) => setField({ password: e.target.value, error: "" })}
                               onKeyDown={(e) => { if (e.key === "Enter") submitAcceptHandover(); }}
                               placeholder="Password"
                               className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-[12px] text-slate-900 placeholder-slate-500 outline-none focus:border-green-500/60" />
                      </div>
                    ) : (
                      <div className="wu-as" data-accept-as>
                        <User size={16} aria-hidden="true" />
                        <span>Accepting as <b>{currentUser?.fullName || currentUser?.username || "you"}</b></span>
                      </div>
                    )}
                    {acceptDeptEmps.length > 0 && (
                      <div data-accept-people className="accept-step rounded-xl px-3 py-3" style={{ background: "#fff", border: "1px solid rgba(14,23,38,0.12)" }}>
                        {stepHead(1, "Receiving employees", selectedTeam.length > 0)}
                        <label htmlFor="mt-accept-main" className="text-[12px] font-bold text-slate-700 block mb-1">Main person</label>
                        <select id="mt-accept-main" data-accept-main value={mainName} disabled={busy}
                                onChange={(e) => setMain(e.target.value)}
                                className="w-full bg-white border-2 border-slate-300 rounded-xl px-3 text-[15px] font-bold text-slate-900 outline-none focus:border-indigo-500"
                                style={{ minHeight: 50 }}>
                          {mainOptions.map((n) => <option key={n} value={n}>{n}</option>)}
                        </select>
                        <label htmlFor="mt-accept-add" className="text-[12px] font-bold text-slate-700 block mt-3 mb-1">Other people</label>
                        {others.length > 0 && (
                          <div className="flex flex-wrap gap-2 mb-2">
                            {others.map((n) => (
                              <button key={n} type="button" data-accept-other={n} disabled={busy} onClick={() => toggleTeamMember(n)}
                                      aria-label={`Remove ${n}`}
                                      className="accept-pop text-[13px] font-bold px-3 rounded-full"
                                      style={{ minHeight: 44, background: "rgba(34,197,94,0.14)", border: "2px solid rgba(34,197,94,0.5)", color: "#15803d" }}>
                                ✓ {n}  ✕
                              </button>
                            ))}
                          </div>
                        )}
                        {addableOthers.length > 0 && (
                          <select id="mt-accept-add" data-accept-add value="" disabled={busy}
                                  onChange={(e) => { if (e.target.value) toggleTeamMember(e.target.value); }}
                                  className="w-full bg-white border-2 border-slate-300 rounded-xl px-3 text-[14px] font-semibold text-slate-700 outline-none focus:border-indigo-500"
                                  style={{ minHeight: 48 }}>
                            <option value="">+ Add another person…</option>
                            {addableOthers.map((n) => <option key={n} value={n}>{n}</option>)}
                          </select>
                        )}
                      </div>
                    )}
                    {/* 2026-11-02 — mandatory Digital Signature for every acceptance */}
                    <div data-accept-signature className="accept-step rounded-xl px-3 py-3" style={{ background: "#fff", border: "1px solid rgba(14,23,38,0.12)" }}>
                      {stepHead(acceptDeptEmps.length > 0 ? 2 : 1, "Sign here (Digital signature)", !!sigSvg)}
                      {sigSvg && !acceptModal.sigLive ? (
                        <div>
                          <div className="rounded bg-white border border-emerald-200 p-1 flex items-center justify-center" style={{ height: 72 }}>
                            <img alt="Saved signature" src={svgDataUri(sigSvg)} style={{ maxHeight: 64, maxWidth: "100%" }} />
                          </div>
                          <div className="flex items-center justify-between mt-1.5">
                            <div className="accept-pop text-[13px] font-bold text-emerald-700">✓ Signature saved</div>
                            <button type="button" disabled={busy} onClick={() => setField({ sigSvg: null })}
                                    className="min-h-[44px] px-3 -mr-3 text-[12px] font-bold text-slate-600 hover:text-slate-900 underline">Re-sign</button>
                          </div>
                        </div>
                      ) : (
                        <><SignaturePad onSave={(svg) => setField({ sigSvg: svg, sigLive: false, error: "" })} onInk={(svg) => setField({ sigSvg: svg, sigLive: !!svg, error: "" })} offerSaved />{/* 2026-12-15 (MT-11): signed when the pen lifts; Save Signature still locks it */}
                        {sigSvg && <div data-accept-signed className="accept-pop mt-2 rounded-lg px-3 py-2 text-[13px] font-bold text-emerald-800" style={{ background: "rgba(21,128,61,0.08)", border: "1px solid rgba(21,128,61,0.35)" }}>Signed ✓ — you can confirm now</div>}</>
                      )}
                    </div>
                    {/* Phase B — carry-forward: previously unresolved items for this machine, with the remark written at Finish & Transfer, and the sender's Before Transfer remarks for THIS hand-over from its saved checklist (2026-12-14, owner 11:57). */}
                    <AcceptStillPending machine={(machineLog || []).find((x) => sameId(x.id, handover.machineId)) || null} handover={handover} items={pendingHandoverItems} checklistResponses={checklistResponses} />
                    {/* Migration 028 — Before-Receive checklist. Appears only
                        when this BOM has a configured template for the dept
                        the machine is being accepted into. Required items
                        follow the same "unchecked needs remark" rule as
                        Finish & Transfer. */}
                    {acceptModal.checklistTemplate && (acceptModal.checklistAnswers || []).length > 0 && (
                      <div data-accept-checklist className="accept-step rounded-xl px-3 py-3" style={{ background: "#fff", border: "1px solid rgba(14,23,38,0.12)" }}>
                        {stepHead(stepBase + 1, "Check before accepting", false)}
                        <div className="text-[12px] font-semibold text-slate-600 mb-1">
                          <LeadIcon e="📋" />{acceptModal.checklistTemplate.name || "After Acceptance Checklist"}
                        </div>
                        <ChecklistBulkBar
                          answers={acceptModal.checklistAnswers}
                          onSetAll={(v) => setField({ checklistAnswers: setAllAnswers(acceptModal.checklistAnswers, v), error: "" })}
                        />
                        <ChecklistRows answers={acceptModal.checklistAnswers}
                          onToggle={(i, v) => setAcceptModal((prev) => prev ? { ...prev, error: "", checklistAnswers: toggleAnswer(prev.checklistAnswers, i, v) } : prev)}
                          onRemark={(i, t) => setAcceptModal((prev) => prev ? { ...prev, error: "", checklistAnswers: setAnswerRemark(prev.checklistAnswers, i, t) } : prev)}
                          voice={canVoice ? (i, a, field) => (
                            <VoiceNoteRecorder place="Accept checklist" item={a.label} disabled={!!busy}
                                               setText={(fn) => setAcceptModal((prev) => prev ? { ...prev, error: "", checklistAnswers: setAnswerRemark(prev.checklistAnswers, i, fn(((prev.checklistAnswers || [])[i] || {}).remark || "")) } : prev)}>{field}</VoiceNoteRecorder>
                          ) : null} />
                      </div>
                    )}

                    {/* Phase B — raise new pending items at this transfer; never at Accept into Ready (owner 2026-12-09 14:08) */ acceptMayRaisePending(handover.toDepartment) && (
                    <div data-accept-pending className="accept-step rounded-xl px-3 py-3" style={{ background: "#fff", border: "1px solid rgba(14,23,38,0.12)" }}>
                      {stepHead(stepBase + 1 + (hasChecklist ? 1 : 0), `Anything still pending from ${handover.fromDepartment}?`, false)}
                      <PendingJobRows rows={acceptModal.pendingItemsToRaise || []} inventory={inventoryFlat} photoFor={partPhotoFor(items)} disabled={acceptModal.busy}
                                      accent="#dc2626" addLabel="+ Add Pending Item" mode="item" allowComment
                                      renderVoice={canVoice ? (i, r, setText, field) => <VoiceNoteRecorder place="Pending item" item={r.description} disabled={!!acceptModal.busy} setText={setText || null}>{field}</VoiceNoteRecorder> : null}
                                      onChange={(rows) => setField({ pendingItemsToRaise: rows })} />
                      {pendingItemsProblem(acceptModal.pendingItemsToRaise) && <div data-pending-item-problem className="mt-1.5 text-[11px] font-semibold" style={{ color: "#b45309" }}>{pendingItemsProblem(acceptModal.pendingItemsToRaise)}</div>}
                    </div>)}
                  </>
                )}
                {error && error !== acceptModal.errorField && (
                  <div className="rounded-lg px-3 py-2 text-[11px] font-semibold"
                       style={{ background: "rgba(239,68,68,0.08)", color: "#dc2626", border: "1px solid rgba(239,68,68,0.3)" }}>
                    <LeadIcon e="⚠" />{error}
                  </div>
                )}
              </div>
              <LeftToDo data-accept-left style={{ background: "#f8f9fb", borderTop: "1px solid #e2e8f0" }} text={busy || !online ? "" : leftToDoText({
                needPeople: acceptDeptEmps.length > 0 && selectedTeam.filter(Boolean).length === 0, needLateReason: acceptLateNow(handover) && !String(acceptModal.holdReason || "").trim(),
                checksLeft: hasChecklist ? validateChecklistAnswers(acceptModal.checklistAnswers || []).missing.length : 0,
                signLeft: !sigSvg,
              })} />
              <div className="bp-foot px-5 py-3 border-t border-slate-200 flex items-center justify-between flex-shrink-0"
                   style={{ background: "#f8f9fb" }}>
                <button onClick={() => !busy && setAcceptModal(null)} disabled={busy}
                        className="mt-cancel text-[11px] font-bold px-3 py-1.5 rounded-lg text-slate-400 border border-slate-200 bg-slate-50 hover:bg-slate-100 hover:text-slate-900 transition-all disabled:opacity-50">
                  Cancel
                </button>
                <span onClick={() => {
                        if (!busy && !online) { pulseOffline(); return; }
                        if (busy || !whyNot) return;
                        flagField(acceptDeptEmps.length > 0 && selectedTeam.filter(Boolean).length === 0 ? "[data-accept-people]"
                          : !sigSvg ? "[data-accept-signature]" : "[data-accept-confirm]");
                      }}>
                {(
                  <button data-accept-confirm data-needs-net onClick={submitAcceptHandover}
                          disabled={busy || !online || !sigSvg || (acceptDeptEmps.length > 0 && selectedTeam.filter(Boolean).length === 0) || (workflow.require_password_at_accept && !password)}
                          className={`text-[15px] font-black px-7 rounded-xl transition-all disabled:opacity-50 disabled:cursor-not-allowed ${whyNot || busy || !online ? "" : "accept-ready"}`}
                          style={{ pointerEvents: busy || (online && !whyNot) ? undefined : "none", minHeight: 50, background: "#15803d", boxShadow: "0 1px 2px rgba(17,24,39,0.14)", color: "#ffffff" }}>
                    {busy ? "⏳ Please wait…" : (workflow.require_password_at_accept ? "Verify & Accept" : "Confirm Acceptance")}
                  </button>
                )}
                </span>
              </div>
            </FocusDialog>
          </div>
        );
      })()}

      {/* ── Migration 028 — During-Work checklist modal ─────────────────── */}
      {duringWorkModal && (() => {
        const { machine, template, answers, busy, error } = duringWorkModal;
        const setField = (patch) => setDuringWorkModal((prev) => prev ? { ...prev, ...patch } : prev);
        return (
          <div className="modal-backdrop fixed inset-0 z-[90] flex items-center justify-center p-4"
               style={{ background: "rgba(17,24,39,0.45)", backdropFilter: "blur(10px)" }}
               onClick={(e) => e.target === e.currentTarget && !busy && setDuringWorkModal(null)}>
            <FocusDialog aria-label="During-work checks" className="relative w-full max-w-md rounded-2xl overflow-hidden flex flex-col"
                 style={{ background: "var(--surface-elevated)", border: "1px solid rgba(46, 80, 214,0.4)", boxShadow: "0 40px 80px rgba(17,24,39,0.22)", maxHeight: "90vh" }}>
              <ModalX onClose={() => setDuringWorkModal(null)} disabled={!!busy} />
              <div className="px-6 py-4 border-b border-slate-200 flex-shrink-0"
                   style={{ background: "linear-gradient(90deg,rgba(46, 80, 214,0.12),rgba(38, 64, 176,0.05))" }}>
                <div className="text-sm font-black text-slate-900"><LeadIcon e="📋" />During-Work Checks</div>
                <div className="text-[11px] text-slate-400 mt-0.5">{machine.bomKey}{machine.serialNo ? ` · S/N ${machine.serialNo}` : ""} · {machine.currentDepartment || machine.stage}</div>
                <div className="text-[10px] text-slate-500 mt-0.5">{template?.name || "Checks"}</div>
              </div>
              <div className="flex-1 overflow-y-auto p-5 space-y-2">
                <ChecklistBulkBar
                  answers={answers}
                  onSetAll={(v) => setField({ answers: setAllAnswers(answers, v), error: "" })}
                />
                <div data-during-checklist>
                <ChecklistRows answers={answers}
                  onToggle={(i, v) => setDuringWorkModal((prev) => prev ? { ...prev, error: "", answers: toggleAnswer(prev.answers, i, v) } : prev)}
                  onRemark={(i, t) => setDuringWorkModal((prev) => prev ? { ...prev, error: "", answers: setAnswerRemark(prev.answers, i, t) } : prev)}
                  voice={canVoice ? (i, a, field) => (
                    <VoiceNoteRecorder place="During-Work checklist" item={a.label} disabled={!!busy}
                                       setText={(fn) => setDuringWorkModal((prev) => prev ? { ...prev, error: "", answers: setAnswerRemark(prev.answers, i, fn(((prev.answers || [])[i] || {}).remark || "")) } : prev)}>{field}</VoiceNoteRecorder>
                  ) : null} />
                </div>
                {error && (
                  <div className="rounded-lg px-3 py-2 text-[11px] font-semibold"
                       style={{ background: "rgba(239,68,68,0.08)", color: "#dc2626", border: "1px solid rgba(239,68,68,0.3)" }}>
                    <LeadIcon e="⚠" />{error}
                  </div>
                )}
              </div>
              <div className="px-5 py-3 border-t border-slate-200 flex items-center justify-between flex-shrink-0"
                   style={{ background: "#f8f9fb" }}>
                <button onClick={() => !busy && setDuringWorkModal(null)} disabled={busy}
                        className="mt-cancel text-[11px] font-bold px-3 py-1.5 rounded-lg text-slate-400 border border-slate-200 bg-slate-50 hover:bg-slate-100 hover:text-slate-900 transition-all disabled:opacity-50">
                  Cancel
                </button>
                <button onClick={submitDuringWork} disabled={busy}
                        className="text-xs font-black text-white px-4 py-1.5 rounded-lg transition-all disabled:opacity-50"
                        style={{ background: "#2640B0", boxShadow: "0 1px 2px rgba(17,24,39,0.14)", color: "#ffffff" }}>
                  {busy ? "Saving…" : "✓ Save Checks"}
                </button>
              </div>
            </FocusDialog>
          </div>
        );
      })()}

      {/* ── 2026-11-03 — Assembly "Before Starting Work" checklist ──────────
          Opened by Assemble on a rack machine when its BOM has an Assembly
          before_receive template. Each point: ✓, or ✗ with a reason (the
          reason becomes a pending job; it does not block). */}
      {startChk && (() => {
        const { queue, idx, template, answers, busy, error } = startChk;
        const machine = queue[idx];
        const setRemark = (i, fn) => setStartChk((prev) => prev ? { ...prev, error: "", answers: setAnswerRemark(prev.answers, i, typeof fn === "function" ? fn((prev.answers[i] || {}).remark || "") : fn) } : prev);
        const ready = validateChecklistAnswers(answers).ok;
        const doneCount = answers.filter((a) => a.checked || String(a.remark || "").trim()).length;
        return (
          <div data-start-checklist className="modal-backdrop fixed inset-0 z-[97] flex items-center justify-center p-3"
               style={{ background: "rgba(17,24,39,0.45)", backdropFilter: "blur(10px)", zIndex: 97 }}
               onClick={(e) => e.target === e.currentTarget && !busy && setStartChk(null)}>
            <FocusDialog aria-label="Before starting work" className="relative w-full max-w-md rounded-2xl overflow-hidden flex flex-col"
                 style={{ background: "var(--surface-elevated)", border: "1px solid rgba(217,119,6,0.4)", boxShadow: "0 40px 80px rgba(17,24,39,0.22)", maxHeight: "90dvh" }}>
              <ModalX onClose={() => setStartChk(null)} disabled={!!busy} />
              <div className="px-5 py-3 border-b border-slate-200 flex-shrink-0 pr-14"
                   style={{ background: "linear-gradient(90deg,rgba(217,119,6,0.12),rgba(217,119,6,0.03))" }}>
                <div className="text-[15px] font-black text-slate-900"><LeadIcon e="🔧" />Before Starting Work</div>
                <div className="text-[12px] text-slate-500 mt-0.5">{machine.bomKey}{machine.serialNo ? ` · S/N ${machine.serialNo}` : ""}{queue.length > 1 ? ` · ${idx + 1} of ${queue.length}` : ""}</div>
                <div className="mt-2 h-1.5 rounded-full bg-slate-200 overflow-hidden">
                  <div className="h-full rounded-full transition-all" style={{ width: `${answers.length ? (doneCount / answers.length) * 100 : 0}%`, background: ready ? "#16a34a" : "#d97706" }} />
                </div>
              </div>
              <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2">
                <ChecklistRows answers={answers} placeholder="Reason"
                  onToggle={(i, v) => setStartChk((prev) => prev ? { ...prev, error: "", answers: toggleAnswer(prev.answers, i, v) } : prev)}
                  onRemark={(i, t) => setRemark(i, t)}
                  voice={canVoice ? (i, a, field) => (
                    <VoiceNoteRecorder place="Assembly start checklist" item={a.label} disabled={!!busy}
                                       setText={(fn) => setRemark(i, fn)}>{field}</VoiceNoteRecorder>
                  ) : null} />
                {error && (
                  <div data-start-chk-error className="rounded-lg px-3 py-2 text-[12px] font-semibold"
                       style={{ background: "rgba(239,68,68,0.08)", color: "#dc2626", border: "1px solid rgba(239,68,68,0.3)" }}>
                    <LeadIcon e="⚠" />{error}
                  </div>
                )}
              </div>
              <div className="px-4 py-3 border-t border-slate-200 flex items-center gap-2 flex-shrink-0"
                   style={{ background: "#f8f9fb", paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}>
                <button onClick={() => !busy && setStartChk(null)} disabled={busy}
                        className="mt-cancel text-[13px] font-bold px-4 h-11 rounded-lg text-slate-500 border border-slate-200 bg-white hover:bg-slate-100 transition-all disabled:opacity-50">
                  Cancel
                </button>
                <button data-start-chk-submit data-ready={ready ? "1" : "0"} onClick={submitStartChk} disabled={busy}
                        className="flex-1 text-[14px] font-black h-12 rounded-lg transition-all active:scale-[.98] disabled:opacity-60"
                        style={ready ? { background: "#b45309", color: "#ffffff", boxShadow: "0 1px 2px rgba(17,24,39,0.14)" } : { background: "#e2e8f0", color: "#64748b" }}>
                  {busy ? "Please wait…" : idx + 1 < queue.length ? "Save · Next machine" : "🔧 Start Assembly"}
                </button>
              </div>
            </FocusDialog>
          </div>
        );
      })()}
      </div>
    </div>
  );
}
