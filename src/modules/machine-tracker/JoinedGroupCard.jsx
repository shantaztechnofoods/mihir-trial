// src/modules/machine-tracker/JoinedGroupCard.jsx — 2026-12-21 (owner 13:36 + 13:42 IST: "aapke hisab se jo best of the
// best he vo karo easy to oprate or easy view hona chahie or professinol hona chahie"). Joined machines show as ONE
// card in Active Builds, not two cards that each have a Finish → Ready.
//   * Header: 🔗 "<Model A> + <Model B>", every member's model name and serial under it.
//   * Departments: all in one department → the normal step bar; different → one line per member "<Model>: <Dept>".
//   * ONE "Finish → Ready" for the group (the existing openFinishModal → shared Trial Certificate → every member to
//     Ready, finishTrialWithGroup). It is enabled once every member is accepted in Trial; until then it says who it waits for.
//   * Below, each member keeps its own card body as a member row (the SAME card element MachinePage drew, so every button
//     stays: its own Finish / Accept for its own department, Hold, Report Issue, Serials, History, PDF, Customer
//     report, pending, Unjoin…). Only the member's own Finish → Ready is left out (the group has one), "Join machine"
//     shows once (on the first member), and the per-member "Joined with:" line is left to the header.
// RENDERING ONLY: no rule, handler, count or data changes. The list (tabList) is unchanged, so counts, filters, search,
// print and jump-to-machine still see each machine; a member filtered out of the list is simply not shown.
import React from "react";
import { CardStepper } from "./CardStepper.jsx";
import { DISPLAY_STAGES, displayStageOf } from "../../shared/machineStages.js";
import { inTrialAccepted, trialGroupSentToReady } from "./trialGroupRules.js";
import { joinedWhere, joinedCardRows } from "./machineJoinView.js";
import { BomPhotoThumb } from "../bom/index.js";
import { Machine3DButton } from "./Machine3DButton.jsx";
import { TimeRing } from "./TimeRing.jsx";
import { joinedPhotoCols } from "./machineJoinView.js";

const deptOf = (m) => (m && (m.currentDepartment || m.stage)) || "";
const name = (m, bomDefs) => String((m && (m.bomLabel || (bomDefs && bomDefs[m.bomKey] && bomDefs[m.bomKey].label))) || "").trim();

/**
 * The Active Builds card elements with join groups merged. MachinePage draws one card element per machine of `list`
 * (unchanged map), then: .reduce(joinedCardReducer(list), []).map(joinedCardElement(opts)).
 * The reducer keeps every single card where it was and collects the cards of one group at the place of its first
 * member (joinedCardRows); joinedCardElement turns a collected group into ONE JoinedGroupCard.
 */
export function joinedCardReducer(list) {
  const rows = joinedCardRows(list);
  const groupOf = new Map();
  const order = new Map();
  for (const r of rows) if (r.groupId) r.members.forEach((m, k) => { groupOf.set(String(m.id), r); order.set(String(m.id), k); });
  const placed = new Map();
  return (acc, el, i) => {
    const m = (list || [])[i];
    const r = m && groupOf.get(String(m.id));
    if (!r) { acc.push(el); return acc; }
    let g = placed.get(r.groupId);
    if (!g) { g = { joinedGroup: r, els: new Array(r.members.length) }; placed.set(r.groupId, g); acc.push(g); }
    g.els[order.get(String(m.id))] = el;
    return acc;
  };
}

export const joinedCardElement = (opts) => (x) => (x && x.joinedGroup
  ? <JoinedGroupCard key={`g-${x.joinedGroup.groupId}`} groupId={x.joinedGroup.groupId} members={x.joinedGroup.members} {...opts} memberEls={x.els} />
  : x);

// 2027-01-02 (owner 10:57 "एक मर्ज होके एक मशीन बन गई है ... उसके फोटो होंगे, उसके बाजू बाजू में ऐसे रख देना ... डिटेल एक ही कार्ड से
// मिल जानी चाहिए"): the members' BOM photos stand SIDE BY SIDE at the top (each with its model, name and S/N), so the joined
// machine reads as one machine; each member's own photo below rests (the same photo is at the top). photo3d (staff screen):
// the top photo is the member's 3D photo button (same Machine3DButton as its card), with its time ring when ringOf gives one.
// On a wide card (laptop) the members stand side by side too (container query), so nothing needs scrolling. Display only.
export function JoinedGroupCard({ groupId, members, bomDefs = null, canFinish = false, onFinishReady = null, memberEls = [], photo3d = false, ringOf = null }) {
  const depts = [...new Set(members.map(displayStageOf))];
  const sameDept = depts.length === 1;
  const anyInTrial = members.some((m) => deptOf(m) === "Trial" && !trialGroupSentToReady(m));
  const allReady = members.every((m) => inTrialAccepted(m) && !m.holdActive);
  const waitFor = members.filter((m) => !inTrialAccepted(m) || m.holdActive);
  const lead = members.find(inTrialAccepted) || members[0];
  const title = members.map((m) => m.bomKey || "Machine").join(" + ");
  return (
    <section data-mt-group={groupId} data-mt-group-size={members.length} className="mt-card mt-join-group overflow-hidden"
             data-mt-group-same={sameDept ? "" : undefined} data-mt-group-photos=""
             aria-label={`Joined machines ${title}`}>
      <style>{CSS}</style>
      <header className="mjg-head">
        <div className="flex items-start gap-3 min-w-0">
          <span className="mjg-link" aria-hidden="true">🔗</span>
          <div className="min-w-0 flex-1">
            <h3 className="mjg-title" data-mt-group-title>{title}</h3>
          </div>
        </div>
        <ul className="mjg-photos" style={{ gridTemplateColumns: `repeat(${joinedPhotoCols(members.length)}, minmax(0, 1fr))` }} data-mt-group-photo-row>
          {members.map((m) => {
            const url = (bomDefs || {})[m.bomKey]?.photoUrl;
            const thumb = <BomPhotoThumb url={url} size={72} className="mjg-photo" fallback={<span className="mjg-photo mjg-photo-ph" aria-hidden="true">{m.bomKey || "—"}</span>} />;
            const ring = ringOf ? ringOf(m) : null;
            return (
              <li key={m.id} className="mjg-tile" data-mt-group-photo={m.id}>
                {photo3d
                  ? <Machine3DButton machine={m} photoUrl={url}>{(badge) => (ring ? <TimeRing timer={ring} held={!!m.holdActive} mid={`g-${m.id}`}>{thumb}{badge}</TimeRing> : <>{thumb}{badge}</>)}</Machine3DButton>
                  : thumb}
                <div className="mjg-tile-txt" data-mt-group-serial={m.id}>
                  <span className="mjg-key">{m.bomKey}</span>
                  {name(m, bomDefs) && <span className="mjg-name"><span className="mjg-dot"> · </span>{name(m, bomDefs)}</span>}
                  <span className="mjg-sn"><span className="mjg-dot"> · </span>S/N {m.serialNo || `#${m.id}`}</span>
                </div>
              </li>
            );
          })}
        </ul>
        {sameDept ? (
          <div className="mt-2" data-mt-group-stepper>
            <CardStepper dispIdx={DISPLAY_STAGES.indexOf(depts[0])} held={members.some((m) => m.holdActive)} mid={`g-${groupId}`} machineStage={members[0].stage} />
          </div>
        ) : (
          <ul className="mjg-depts" data-mt-group-depts>
            {members.map((m) => (
              <li key={m.id} data-mt-group-dept={m.id}><span className="font-black">{m.bomKey}:</span> {joinedWhere(m).replace(/^in /, "")}</li>
            ))}
          </ul>
        )}
        {anyInTrial && canFinish && onFinishReady && (
          <div className="mt-3">
            <button type="button" data-needs-net data-mt-group-finish={groupId} disabled={!allReady} onClick={() => onFinishReady(lead)}
                    className="mjg-finish">Finish → Ready</button>
            {!allReady && (
              <p className="mjg-wait" data-mt-group-wait>
                One Trial Certificate for all. Waits for {waitFor.map((m) => `${m.bomKey} (${m.holdActive ? "on hold" : joinedWhere(m).replace(/^in /, "")})`).join(", ")} to be accepted in Trial.
              </p>
            )}
          </div>
        )}
      </header>
      <div className="mjg-members">
        <div className="mjg-cols">
          {members.map((m, k) => <div key={m.id} className="mjg-member min-w-0" data-mt-group-member={m.id}>{memberEls[k]}</div>)}
        </div>
      </div>
    </section>
  );
}

const CSS = `
.mt-join-group{border:1.5px solid rgba(79,70,229,.45)!important;box-shadow:0 1px 2px rgba(17,24,39,.06),0 8px 24px rgba(79,70,229,.08)}
.mjg-head{padding:16px 20px 14px;background:linear-gradient(180deg,rgba(79,70,229,.07),rgba(79,70,229,0));border-bottom:1px solid rgba(79,70,229,.18)}
.mjg-link{display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;border-radius:12px;background:rgba(79,70,229,.1);font-size:20px;flex-shrink:0}
.mjg-title{font-size:16px;font-weight:900;color:#1e1b4b;line-height:1.25;overflow-wrap:anywhere}
.mjg-serials{margin-top:4px;display:flex;flex-direction:column;gap:2px;font-size:13px;line-height:1.35;overflow-wrap:anywhere}
.mjg-sn{color:#475569;font-variant-numeric:tabular-nums}
/* 2027-01-02 (owner 10:57): the members' photos side by side, model / name / S/N under each (the old serial list, re-laid out) */
.mjg-photos{margin-top:12px;display:grid;gap:10px}
.mjg-tile{min-width:0;display:flex;flex-direction:column;align-items:center;gap:6px;text-align:center;padding:10px 6px;border-radius:14px;background:#fff;border:1px solid rgba(79,70,229,.2)}
.mjg-tile .mjg-photo{width:72px!important;height:72px!important}
.mjg-photo-ph{display:inline-flex;align-items:center;justify-content:center;border-radius:12px;background:rgba(79,70,229,.08);border:1px solid rgba(79,70,229,.25);color:#312e81;font-weight:900;font-size:14px;overflow:hidden;overflow-wrap:anywhere;padding:4px}
.mjg-tile .m3d-photo-btn{min-width:44px;min-height:44px}
.mjg-tile .mt-tring{margin:0}
.mjg-tile .mt-tring .mjg-photo{width:64px!important;height:64px!important;border-radius:50%!important}
.mjg-tile-txt{min-width:0;max-width:100%;display:flex;flex-direction:column;align-items:center;gap:1px;font-size:13px;line-height:1.3;overflow-wrap:anywhere}
.mjg-key{font-weight:900;color:#1e1b4b;font-size:14px}
.mjg-name{color:#475569;font-size:12px;font-weight:600}
.mjg-dot{display:none}
/* phone: a smaller link mark and photo, so the photos row adds as little height as it can */
@media (max-width:600px){
  .mjg-head{padding:12px 14px 12px}
  .mjg-link{width:32px;height:32px;border-radius:10px;font-size:16px}
  .mjg-photos{margin-top:8px;gap:8px}
  .mjg-tile{padding:8px 4px;gap:4px}
  .mjg-tile .mjg-photo{width:60px!important;height:60px!important}
}
/* the member's own photo rests inside the joined card — the same photo is at the top (display only; every button stays) */
.mt-join-group[data-mt-group-photos] .mjg-member .wu-card-top > .m3d-photo-btn,
.mt-join-group[data-mt-group-photos] .mjg-member .mt-card-id > [data-bom-photo],
.mt-join-group[data-mt-group-photos] .mjg-member .mt-card-id > .mt-card-key{display:none!important}
/* all members in one department: the staff row's mini "Step n of 5" line repeats the header step bar, so it rests */
.mt-join-group[data-mt-group-same] .mjg-member .wu-line{display:none!important}
/* laptop: a wide joined card puts its members side by side too (each column is as wide as a phone card) */
.mjg-members{container-type:inline-size}
@media (min-width:1024px){.grid > .mt-join-group{grid-column:1 / -1}}
@container (min-width:660px){
  .mjg-members > .mjg-cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr))}
  .mjg-members > .mjg-cols > .mjg-member + .mjg-member{border-top:0;border-left:1px dashed rgba(79,70,229,.3)}
}
.mjg-depts{margin-top:10px;display:flex;flex-wrap:wrap;gap:6px}
.mjg-depts li{font-size:13px;color:#312e81;background:#fff;border:1px solid rgba(79,70,229,.3);border-radius:999px;padding:6px 12px;min-height:32px;display:inline-flex;align-items:center;gap:4px}
.mjg-finish{width:100%;min-height:48px;border-radius:12px;background:#15803d;color:#fff;font-size:15px;font-weight:900;box-shadow:0 1px 2px rgba(17,24,39,.14)}
.mjg-finish:disabled{background:#cbd5e1;color:#334155;box-shadow:none;cursor:not-allowed}
.mjg-wait{margin-top:6px;font-size:12px;color:#475569;line-height:1.4}
.mjg-members{display:flex;flex-direction:column}
.mjg-cols{display:flex;flex-direction:column;min-width:0}
.mjg-member + .mjg-member{border-top:1px dashed rgba(79,70,229,.3)}
.mjg-member{min-width:0}
.mt-join-group [data-trial-joined]{display:none!important}
.mjg-member + .mjg-member [data-trial-join]{display:none!important}
/* 2027-01-01 (owner 13:13, "card kam jagah rukega"): all machines of a joined card in ONE department (e.g. all in Ready) -> the
   header's step bar is the card's step bar; a member's own step bar repeats it, so it rests. Only a bar with no button
   in it and no own hold / stuck pill (those keep showing), so nothing a user can press or must see disappears. */
.mt-join-group[data-mt-group-same] .mjg-member .mt-card-stages:not(:has(button)):not(:has(.mt-tl-pills)):not(:has([data-stage-held])){display:none!important}
.mt-join-group .mjg-member .mt-list-card,.mt-join-group .mjg-member .wu-card{border:0!important;border-radius:0!important;box-shadow:none!important;margin:0!important;background:transparent!important}
@media (prefers-reduced-motion:no-preference){.mjg-finish{transition:transform .1s ease}.mjg-finish:not(:disabled):active{transform:scale(.97)}}
`;
