// 2027-01-01 (owner 09:43 + 09:51 IST, migration 119) — the receiving department takes its machine off the rack.
//   09:43 "मैकेनिकल का जो भी स्टाफ है ना, बराबर, वो रैक से मशीन ले सकना चाहिए, वो सिस्टम बोला रहा वो क्यों है नहीं, वो कर दो"
//   09:51 "टेक फ्रॉम रैक रहेगा तब उसका एक पॉपअप दे देना तभी फिर से कंफर्म है ना ... एक्सेप्ट वाला ही ..."
// "Take from rack" opens the SAME Accept popup (people, signature, checklist, late reason, pending jobs) with the
// title "Take from rack <slot> and accept into <dept>". Nothing is written until that Accept is confirmed; then the
// machine is released from the rack (onTakeFromRack → mt_take_from_rack) and accepted (the normal onAcceptHandover),
// in that order. Cancel = nothing changes. The Production Head / Admin "Send off rack" path is not touched.
// When migration 119 is missing the button hides for this tab and the old "Waiting for your head" note returns.
import { useRef, useState } from "react";
import { mayTakeFromRack, takeRpcOff, markTakeRpcOff } from "../../utils/rackTake.js";
import { slotLabel } from "../../utils/rackSlots.js";
import { RACK_UNIT_COLORS, RACK_UNIT_STATUS } from "./constants.js";
import { failText } from "./failText.js";

const sameId = (a, b) => a != null && b != null && String(a) === String(b);
const tick = () => new Promise((r) => setTimeout(r, 30));

// Popup title for the take path.
export function takeAcceptTitle(h, machine) {
  const slot = machine && machine.rackSlot ? ` ${slotLabel(machine.rackSlot)}` : "";
  return `Take from rack${slot} and accept into ${(h && h.toDepartment) || "your department"}`;
}

export function useDeptTake({ onTakeFromRack, onAcceptHandover, canDo, canAcceptHandover, myDepartments, isAdminUser, handovers, showToast, acceptModal, submit }) {
  const [off, setOff] = useState(() => takeRpcOff());
  // Latest render: the release changes `handovers`, and only the Accept submit of a LATER render sees it.
  const latest = useRef({}); latest.current = { handovers, acceptModal, submit };
  // true from the release until the re-run confirm starts its accept: the sheet stays busy (Cancel disabled), and only
  // that re-run may pass the confirm's busy check — so Cancel can never leave a machine released but not accepted.
  const resumingRef = useRef(false);
  const resuming = () => resumingRef.current;
  const liveOf = (h) => (latest.current.handovers || []).find((x) => sameId(x.id, h && h.id)) || null;
  const mayTake = (h) => !off && !!onTakeFromRack && !!onAcceptHandover && canAcceptHandover(canDo, h && h.toDepartment)
    && mayTakeFromRack({ canDo, departments: myDepartments, isAdmin: isAdminUser, handover: h });
  // Still parked (not released yet)? A retry after a failed accept skips the release.
  const parked = (h) => { const l = liveOf(h) || h; return !!l.releaseRequired && !l.releasedAt; };
  // Called by the Accept popup's confirm after all its own checks: release, then run the SAME confirm again on the
  // render that has the released hand-over (so the normal accept sees it). Errors are shown in the sheet.
  const releaseThenAccept = async (h, setAcceptModal) => {
    const t = await releaseOnly(h, setAcceptModal);
    if (!t.ok) { if (t.close) setAcceptModal(null); else setAcceptModal((prev) => (prev ? { ...prev, busy: false, error: t.error } : prev)); }
    return t;
  };
  const releaseOnly = async (h, setAcceptModal) => {
    setAcceptModal((prev) => (prev ? { ...prev, busy: true, error: "" } : prev));
    const t0 = Date.now();   // the confirm's one-tap paint lock (mtPaint.js, max 120 ms) must be free before it runs again
    let r;
    try { r = await onTakeFromRack(h.id); } catch (e) { r = { success: false, error: (e && e.message) || "Could not take." }; }
    if (r && r.missing) { markTakeRpcOff(); setOff(true); showToast("Your head sends it from the rack", failText(r), "warning"); return { ok: false, error: failText(r), close: true }; }
    if (!r || r.success === false) return { ok: false, error: failText(r) || "Could not take it from the rack." };
    // The sheet stays busy (Cancel / close disabled) until the accept below finishes or fails.
    for (let i = 0; i < 100; i++) {   // max ~3 s: the released hand-over has reached the page
      const l = liveOf(h);
      if (l && l.releasedAt && Date.now() - t0 >= 160) break;
      await tick();
    }
    const am = latest.current.acceptModal;
    if (!am || !sameId(am.handover && am.handover.id, h.id)) return { ok: true };   // sheet gone (page left): released, now in To accept
    resumingRef.current = true;
    try { await latest.current.submit(); } finally { resumingRef.current = false; }
    setAcceptModal((prev) => (prev && prev.busy ? { ...prev, busy: false } : prev));   // never leave the sheet stuck busy
    return { ok: true };
  };
  return { mayTake, parked, releaseThenAccept, resuming };
}

// Big button on the staff "On the rack for you" card.
export function DeptTakeButton({ h, onOpen, disabled, cls }) {
  return (
    <button data-needs-net type="button" data-staff-take={h.id} data-dept-take={h.id} className={`${cls} wu-rack`}
            disabled={!!disabled} onClick={() => onOpen(h)}>
      Take from rack
    </button>
  );
}

// Button on the rack crate face (a login of the receiving department that also sees the Rack View).
export function CrateTakeButton({ slotId, h, machine, held, onOpen, disabled }) {
  return (
    <button data-needs-net type="button" data-rack-take={slotId} onClick={(e) => { e.stopPropagation(); onOpen(h); }}
            disabled={!!held || !!disabled} data-hold-blocked={held ? "take" : undefined}
            className="mt-1.5 w-full min-h-[44px] rounded-lg px-2 py-1.5 text-[12px] font-black text-white disabled:opacity-50 disabled:cursor-not-allowed"
            style={{ background: "#15803d" }}
            title={held || `Take ${(machine && (machine.serialNo || machine.bomKey)) || "this machine"} into ${h.toDepartment} — this rack becomes empty`}>
      Take from rack
    </button>
  );
}

// 2027-01-01 (owner 11:35 IST): "उसके बाजू में ऐसे एक चौथा बटन दे दो रैक नाम का, उसको भी रैक व्यू ही दिखना चाहिए। वो खाली रैक,
// उसको वो रैक खाली असेंबल हो गया है, उसको वो ले सकते ... वो रैक में क्लिक करके वहां से खाली उठा सकता है".
// RackMini — the receiving department's read-only rack view (the same crates as the Production Rack View): every unit
// says Empty / Filled / In assembly / Assembled; only an assembled crate whose machine waits for THIS department gets
// its action (action(h, m): Take from rack → the same Accept popup, or the head's / hold note). View only otherwise.
const mSid = (x) => (x == null ? "" : String(x));
export function RackMini({ families = [], forMe = [], action }) {
  const units = families.flatMap((f) => [0, 1].flatMap((i) => (f.columns[0] || []).map((rack) => ({ f, rack, sl: rack.slots[i] }))).filter((u) => u.sl));
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2" data-rack-mini>
      {units.map(({ f, rack, sl }) => {
        const m = sl.machine || null;
        const st = RACK_UNIT_STATUS[sl.status] || RACK_UNIT_STATUS.empty;
        const h = m ? forMe.find((x) => mSid(x.machineId) === mSid(m.id)) : null;
        const color = RACK_UNIT_COLORS[`${rack.tier}-${f.label}`] || f.color || "#475569";
        return (
          <div key={sl.id} className="dtk-crate rounded-xl bg-white p-2 text-center" data-mini-slot={sl.id} data-mini-state={sl.status} data-mt-mid={m ? m.id : undefined}
               style={{ border: "1px solid var(--border-subtle, #e2e8f0)", borderTop: `4px solid ${color}` }}>
            <div className="text-[16px] font-black leading-tight" style={{ color }}>{slotLabel(sl.id)}</div>
            <div className="mt-1 inline-flex items-center gap-1 text-[12px] font-bold px-2 py-0.5 rounded-full" style={{ background: st.bg, color: st.fg }}>
              <span className="w-1.5 h-1.5 rounded-full" style={{ background: st.dot }} aria-hidden="true" />{st.label}
            </div>
            {m && <div className="text-[12px] font-mono font-black mt-1 truncate" style={{ color: "var(--text-strong, #0f172a)" }}>{m.serialNo || m.bomKey}</div>}
            {h && action ? <div className="mt-1.5 text-left">{action(h, m)}</div> : null}
          </div>
        );
      })}
    </div>
  );
}
