# Trial Certificate — `src/modules/trial-certificate/`

> **FROZEN (owner lock).** Part of the production flow BOM out → Machine Tracker → Ready. Do not change anything here without the owner's clear "yes" (skill `shantaz-erp-frozen-modules`).

## What it does
The Trial department's certificate: the fill-in modal (steps, speeds, timings, checkpoints, signatures), the printable A4 sheet, and the print helpers. A machine reaches Ready only through this certificate. Split out of Machine Tracker so the reports module can print the sheet without depending on Machine Tracker (keeps the module graph free of cycles); it is still part of the frozen production flow.

**Two forms, chosen per BOM (2026-12-07, owner request).** BOM edit → Details → "Trial certificate form": **Standard** (default; M-10, R-10 and every other BOM — unchanged) or **SRM** (semi robotic khakhra machine, e.g. SRM-20). The modal reads the machine's BOM (`tcFormOf`); a missing or unknown value is Standard, and a saved SRM certificate always reopens as SRM. Both forms share the same modal, stepper, sign-off, preview, print, "I have checked this certificate", Confirm & Transfer to Ready / Save certificate, the save path and audit; only the fields differ. SRM fill step (`SrmCertFields.jsx`): Machine & trial details (Equipment, Model No., trial date, customer / project, trial location), Khakhra mode (frequency / thickness × Speed 1-3 + cylinder ON time / ON delay), Bhakhri mode, Trial check points and Machine setting & inspection (15 each, OK / NG + value, "Mark all OK", NG needs a reason with a jump link), electrical load, sign-off. Helpers: "Copy from last SRM machine" (parameters, cylinders, electrical only — never names, signatures or dates; disabled with a tooltip when there is none), amber "Usually ~N" hint when a number is more than 50% away from the median of at least two earlier SRM certificates of the same BOM (never blocking), draft autosave per machine in this browser (Draft restored · Discard; cleared after a successful confirm). Print / preview: 3 A4 pages (`SrmCertificateSheet.jsx`), same letterhead and seal. A machine whose saved certificate is Standard but whose BOM is now SRM opens the SRM form empty in editOnly mode; the old certificate is kept untouched under `trialCertificate.legacyStandard`.

## Screens
- Trial Certificate modal and print modal (opened from a Trial-stage machine in Machine Tracker)
- The certificate sheet inside the Company / Customer machine reports

## Files
| file | lines |
|---|---|
| `TrialCertificateModal.jsx` | 515 |
| `TrialCertificateSheet.jsx` | 498 |
| `trialGroupCert.js` (2026-12-14 owner 13:54 / 13:57: joined trial — pure helpers `tcJoinedMachines` / `tcJoinedSerialsText` / `tcWithGroup`, every serial of the group) | 25 |
| `trialVideoRules.js` (2026-12-14 owner 17:56 / 17:58: trial video — pure rules: Drive file name `<BOM> <serial> <YYYY-MM-DD>.<ext>`, file check, 8 MB pieces, upload state machine, saved record, QR payload, who may replace; 2026-12-21 owner 15:09: `tvReplaceGate` / `tvSupersede` / `tvMachineReady` — replace a wrong video, old one kept as superseded) | 270 |
| `trialVideoUpload.js` (browser uploader: Drive resumable session from Edge Function `trial-video`, bytes PUT straight to Drive with progress, weak-Wi-Fi retry / resume; e2e seam `window.__erpTrialVideo`) | 170 |
| `trialVideoQr.js` (QR modules / SVG path of the video link, pinned `qrcode-generator@1.4.4`, no network) | 30 |
| `TcVideoGate.jsx` (`TcVideoGate`: step 1 of Trial → Ready, "Upload trial video" → "Fill trial report"; `TcVideoPanel`: saved video line + "Replace video"; `ReplaceVideo` (2026-12-21): in-page confirm, reason after Ready) | 300 |
| `TcVideoQr.jsx` (QR code "Scan to watch the trial video"; since 2026-12-21 (owner 18:18) `TcHeadQr` puts it at the top-right of the details block, beside Sr. No / Trial Date; nothing for a certificate without a video) | 45 |
| `TcPhoneEasy.jsx` (2026-12-21, owner 18:15: easy Trial Report on a phone, loaded on demand — progress bar, keyboard Next walks boxes and steps, login name offered as main signer, phone draft, review list, inline errors; also carries the video shrink) | 165 |
| `tcPhoneEasy.js` — pure rules of the above (draft, name, typing steps, next box, progress, review rows) | 50 |
| `trialVideoShrink.jsx` (2026-12-21, owner 18:18: a clip of 20 MB+ is made smaller on the phone — 720p, ~2.5 Mbit/s, sound kept — before the Drive upload; any problem → the original) | 150 |
| `trialVideoShrinkPlan.js` — pure shrink rules (when it pays off, target size, recorder type) | 40 |
| `TcTemplateFields.jsx` (2026-12-14 owner 14:07: the Standard form drawn from the BOM's trial report template — only enabled fields, custom labels and custom fields; desktop tables + phone steps) | 175 |
| `TcTemplateSheet.jsx` (2026-12-14 owner 14:07: the A4 sheet of a templated certificate, rendered from its own `templateSnapshot`) | 160 |
| `TcPaperFields.jsx` (2027-01-02 owner 11:32: the form of a BOM paper format — laptop = the paper's tables, phone = one page of per-row cards; loaded on demand) | 150 |
| `TcPaperSheet.jsx` (2027-01-02 owner 11:32: the A4 sheet of a paper-format certificate, rendered from its own `paperFormat` like the paper) | 110 |
| `TcPaperAssist.jsx` (2027-01-02 owner 13:46: filling help for the paper format — sticky "N of M filled", Show empty + tap-to-jump, "N boxes are empty" before Confirm; warn only; on demand) | 70 |
| `TcJoinedMachines.jsx` (2026-12-14: `TcJoinedMachines` line on the sheet / print / reports, `TcJoinedBanner` on the form) | 30 |
| `TcJoinedDetails.jsx` (2026-12-31 owner 16:56: on a joined set the form's banner + one Details block per machine — BOM, serial, where it is, Trial time target; loaded on demand by TrialCertificateModal; `SrmCertFields.jsx` is loaded on demand the same way since 2026-12-31) | 70 |
| `SrmCertFields.jsx` — SRM fill step (fields only) | 195 |
| `SrmCertificateSheet.jsx` — SRM 3-page A4 print / preview / report sheet | 206 |
| `srmCertRules.js` — SRM rules (pure): form choice, lists, completeness, NG reasons, copy-from-last, medians, draft | 259 |
| `TcPhoneForm.jsx` — phone step-by-step fill (step bar, speed / Bhakhri boxes, check points; layout only, 2026-12-14) | 175 |
| `tcPhoneSteps.js` — phone steps (pure): step lists, fill counts, dot colour | 70 |
| `tcGridNav.js` — Parameter Set Value grid: Enter / Shift+Enter move down / up the Speed columns (2026-12-16 owner 10:26) | 48 |
| `handlers.js` | 42 |
| `index.js` | 4 |
| `certRules.js` | 39 |

`index.js` is the public surface — the app shell and other modules import only from it:
`TrialCertificateModal`, `TrialCertificatePrintModal`, `TC_SHEET_CSS`, `tcSigSrc`, `TrialCertificateSheet`

## How it plugs into the app
The screens here are presentational: state and every write (handler) still live in the app shell
`src/app/App.jsx` and come in as props. Handlers wired into this module's components:

_No App.jsx handlers are passed in (read-only screens, or the module calls its stores / Edge Function directly)._

**Phase C (docs/SHELL-CONTEXT.md):** the certificate write `handleUpdateTrialCertificate`
(complete / correct a saved Trial Certificate from Machine Tracker) lives in this folder's
`handlers.js` (moved verbatim, `createTrialCertificateHandlers(shell)`, `requiresShell` 6;
owner/handler yes for Trial, 27 Nov 2026). App.jsx passes it to the Machine Tracker page as
`onUpdateTrialCertificate`, exactly as before.

Depends on other modules (imported through their `index.js`): _none_
Shared code used: `src/shared/components/LeadIcon.jsx`, `src/shared/printFormat.js`, `src/shared/ui/SignaturePad.jsx`
Lower layers used: `src/utils/`
Used by: `modules/machine-tracker`, `modules/reports`

## Data: stores, tables, functions
Store functions called (by this module directly, or by the handlers above):
_none_

Database tables touched through those stores: _none_ (the SRM certificate is the same `machine_log.trial_certificate` jsonb with `form: "srm"`; the BOM setting `trialCertForm` is stored by `stores/bomsStore.js` inside `bom_definitions.dept_durations` under the reserved key `_trialCertForm` — no migration)
Database functions (RPC): _none_
Migrations this module relies on (by file name in `supabase/migrations/`): `032_trial_certificate`, `057_accept_signature`, `107_trial_video` (machine_log.trial_video)
Edge Functions / serverless: `trial-video` (2026-12-14: opens the Drive resumable upload, reports how much Drive holds, shares the finished video "anyone with the link can view"; deploy with the Supabase CLI / MCP, not Vercel)

## Permissions (`canDo(module, action)` keys checked here or in its handlers)
_none checked inside the module — page access is gated by `canView(<nav id>)` in the app shell_
The database (RLS policies) is the real enforcer; the UI gates only hide buttons.

## Audit event types (written by this module or its handlers)
`trial_video_uploaded`, `trial_video_replaced` (handleSaveTrialVideo, 2026-12-14; since 2026-12-21 with old + new file names and the reason); `trial_video_skipped` (handleSkipTrialVideo: Drive not connected / server unreachable — never blocks Trial → Ready); `trial_certificate_updated`
Every audit type is also listed in `AUDIT_EVENT_TYPES` in `tests/regression.test.mjs` when it must never disappear.

## Tests
Unit / static tests that read this module: `tests/rackSlots.test.mjs`, `tests/trialCertRules.test.mjs`, `tests/srmCertRules.test.mjs`; plus `tests/regression.test.mjs` (inventory + size floor for this folder).
Browser suites (`tests/e2e/`): `trial-signature-report`, `go-live-workflows`, `reports-pdf`, `srm-trial-cert`

## How to verify it
Take a machine at Trial, fill the certificate, sign, preview, print; then open its machine report and check the certificate page. For the SRM form: set an SRM BOM's "Trial certificate form" to SRM, then do the same on one of its machines (3 printed pages), and check an M-10 machine still opens the Standard form.

Automated: `npm test && npm run build`, then `E2E_ONLY=<suite> scripts/ship.sh check` for the suites above (full `scripts/ship.sh check` before any PR).

## Deploy / replace this module in the Live ERP
See `docs/MODULE-PROMOTION.md`. In short:
1. Copy this whole folder from the Trial ERP over `src/modules/trial-certificate/` in Live (replace, do not merge by hand).
2. Diff `index.js`: every name other modules import must still be exported (`npm run build` fails if not).
3. The handler in `handlers.js` travels with the folder. Run `node scripts/module-check.mjs trial-certificate --against <live>`: section 5b lists shell keys and the `createTrialCertificateHandlers(shell)` line Live's App.jsx still needs (one-time App.jsx step). It serves Machine Tracker, which is LOCKED in ERP LIVE: promotion needs the owner's "haan".
4. Apply any NEW migration the change needs (additive, in number order, BEFORE merging) and redeploy any Edge Function listed above that changed.
5. `npm test`, `npm run build`, the browser suites listed above, then merge; Vercel deploys `main`.
