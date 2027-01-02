// src/modules/machine-tracker/jobWho.js — WHO raised (called) a pending job and WHO completed it, in plain words, for
// every job row (owner 2027-01-01 18:39: "मशीन ट्रैकर के अंदर 100 जॉब्स क्लिक कर रहा है तो 100 जॉब ... वो किसने बाय डिफॉल्ट
// कॉल वे असेंबली और वो कोड बराबर किसने करेक्ट किया वो भी आना चाहिए").
//
//   raised: "Called by Ravi · Assembly · 31 Dec 16:40"   (person first; the department alone when no name is known)
//   done:   "Completed by Suresh · Mechanical · 1 Jan 10:20" · "Part received by …" · "" while the job is open
//
// Names come from the saved user id (users roster) or a saved name on the row; a part unknown is left out, never
// invented. Times are IST (owner rule 30, istStamp). Pure — no React, no DOM, no database. Display only.
// The same IST stamp and name look-up as pending-jobs/jobByLine.js (istStamp / userNameOf), kept here so this pure file loads
// without the pending-jobs index (which pulls in screens) and so no extra shared chunk is made.
const sid = (a, b) => a != null && b != null && String(a) === String(b);
function istStamp(at) {
  const t = at ? new Date(at) : null;
  if (!t || !Number.isFinite(t.getTime())) return "";
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false })
    .formatToParts(t).map((x) => [x.type, x.value]));
  return `${p.day} ${p.month} ${p.hour}:${p.minute}`;
}
function userNameOf(users, id) {
  if (id == null) return "";
  const u = (Array.isArray(users) ? users : []).find((x) => x && sid(x.id, id));
  return String((u && (u.fullName || u.full_name || u.username)) || "").trim();
}

const s = (v) => String(v == null ? "" : v).trim();
const line = (verb, name, dept, at) => {
  const bits = [name, dept, istStamp(at)].filter(Boolean);
  return bits.length ? `${verb} ${bits.join(" · ")}` : "";
};

/** Who raised it. `verb` defaults to "Called by" for a Report Issue / fault and "Raised by" for owed work / parts. */
export function jobRaisedLine(job, users = []) {
  if (!job) return "";
  const name = s(job.raisedByName) || userNameOf(users, job.raisedBy);
  return line(job.kind === "fault" ? "Called by" : "Raised by", name, s(job.raisedInDepartment), job.raisedAt);
}

/** Who finished it: Work completed (status resolved) wins; a fully received part names its last receiver. "" = open. */
export function jobDoneLine(job, users = []) {
  if (!job) return "";
  if (job.status === "resolved") {
    const name = s(job.resolvedByName) || userNameOf(users, job.resolvedBy);
    return line("Completed by", name, s(job.resolvedInDepartment), job.resolvedAt) || "Completed";
  }
  if (job.receivedAt) {
    const rc = Array.isArray(job.receipts) && job.receipts.length ? job.receipts[job.receipts.length - 1] : null;
    const v = (rc && rc.verification) || {};
    const name = s(v.receivedByPerson) || s(rc && rc.receivedByName) || userNameOf(users, (rc && rc.receivedBy) || job.receivedBy);
    return line("Part received by", name, s((rc && rc.receivedInDepartment) || job.receivedInDepartment), (rc && rc.receivedAt) || job.receivedAt) || "Part received";
  }
  return "";
}

/** Both lines plus whether the job is still open (for the "Not done yet" wording). */
export function jobWhoLines(job, users = []) {
  const done = jobDoneLine(job, users);
  return { raised: jobRaisedLine(job, users), done, open: !done };
}

/** Search text of a job for the jobs list: text, part, departments and both names. */
export function jobWhoSearchText(job, users = []) {
  if (!job) return "";
  const w = jobWhoLines(job, users);
  return [job.description, job.itemCode, job.itemName, job.assignedDepartment, job.raisedInDepartment, w.raised, w.done]
    .map(s).filter(Boolean).join(" ").toLowerCase();
}
