// Presentational pieces for User Management (feat/user-mgmt-world-class, 2026-12-07).
// No data, no permissions, no writes: the page passes values and callbacks in.
import React, { useEffect, useRef, useState } from "react";
import { Eye, EyeOff, Check, Circle, Copy, Wand2, X, ShieldCheck, Wrench, HardHat, Package, ShoppingCart, Factory, ShieldAlert, ListChecks, UserCog } from "lucide-react";
import { usernameChecklist, passwordStrength, copyText, passwordChecklist } from "../../auth/passwordKit.js";

// Plain one-line help per built-in role. A custom role (made in Role
// Management) falls back to its own description, else a pointer there.
const ROLE_HELP = {
  super_admin: "Full control, including logins. Give it to very few people.",
  Admin: "Uses every page. Cannot add or change logins.",
  "Purchase Manager": "Makes purchase orders and receives goods.",
  "Store Manager": "Keeps the store: items, stock in and stock out.",
  Production: "Moves machines through the departments.",
  "Production Head": "Leads production and sees every department.",
  dept_staff: "Floor worker. Sees only the machines of one department.",
};
export function roleHelp(key, roles) {
  return ROLE_HELP[key] || roles?.[key]?.description || "Custom role. Role Management shows what it can open.";
}

export const DEPT_HELP = {
  Assembly: "Builds the machine frame and parts.",
  Mechanical: "Fits and checks the moving parts.",
  Electrical: "Wires the panel, motors and sensors.",
  Trial: "Runs the machine and signs it off.",
};

// ── Dialog shell: header (title + one line) · scrolling body · sticky footer.
// Phone (< 768 px): a bottom sheet with a 44 px close and safe-area padding.
export function UmDialog({ label, title, subtitle, onClose, busy = false, tone = "", alert = false, footer, children, dataAttr, bare = false, icon = null, backdropClose = true }) {
  const panelRef = useRef(null);
  useEffect(() => {
    // Focus the first field / button once (keyboard users land inside).
    const el = panelRef.current?.querySelector("[autofocus], input:not([disabled]), button:not([disabled])");
    try { el?.focus({ preventScroll: true }); } catch { /* ignore */ }
  }, []);
  return (
    <div role={alert ? "alertdialog" : "dialog"} aria-modal="true" aria-label={label}
         className="um-backdrop fixed inset-0 z-50 flex items-center justify-center" {...(dataAttr ? { [dataAttr]: "" } : {})}
         onClick={(e) => { if (backdropClose && !busy && e.target === e.currentTarget) onClose?.(); }}>
      <div ref={panelRef} className={`um-dlg${tone ? " is-" + tone : ""}`}>
        <div className="um-dlg-head">
          {icon && <span className="um-dlg-icon" aria-hidden="true">{icon}</span>}
          <div className="um-dlg-titles">
            <h3 className="um-dlg-title">{title}</h3>
            {subtitle && <p className="um-dlg-sub">{subtitle}</p>}
          </div>
          <button type="button" onClick={() => !busy && onClose?.()} aria-label="Close" className="um-x leading-none" disabled={busy}><X size={18} aria-hidden="true" /></button>
        </div>
        {bare ? children : <div className="um-dlg-body">{children}</div>}
        {footer && <div className="um-dlg-foot">{footer}</div>}
      </div>
    </div>
  );
}

// ── Username rules: one ✓ per rule, ticking as the admin types.
export function UsernameRules({ value, taken }) {
  const list = usernameChecklist(value, taken);
  const typed = !!String(value || "").trim();
  return (
    <ul className="um-rules" aria-label="Username rules">
      {list.map((r) => (
        <li key={r.id} className={r.ok ? "is-ok" : typed ? "is-no" : ""} data-rule={r.id} data-ok={r.ok ? "1" : "0"}>
          {r.ok ? <Check size={13} strokeWidth={3} aria-hidden="true" /> : <Circle size={11} aria-hidden="true" />}
          <span>{r.label}</span>
          <span className="sr-only">{r.ok ? " — done" : " — not yet"}</span>
        </li>
      ))}
    </ul>
  );
}

// ── Password rules, live (2026-12-15): the rules the server checks, ticked as typed.
// "Both match" already shows under Confirm password, so the list is length + spaces.
export function PasswordRules({ value, confirm, needConfirm = true }) {
  const list = passwordChecklist(value, { confirm, needConfirm });
  const typed = !!String(value || "");
  return (
    <ul className="um-rules" aria-label="Password rules" data-password-rules>
      {list.map((r) => (
        <li key={r.id} className={r.ok ? "is-ok" : typed ? "is-no" : ""} data-pw-rule={r.id} data-ok={r.ok ? "1" : "0"}>
          {r.ok ? <Check size={13} strokeWidth={3} aria-hidden="true" /> : <Circle size={11} aria-hidden="true" />}
          <span>{r.label}</span>
          <span className="sr-only">{r.ok ? " — done" : " — not yet"}</span>
        </li>
      ))}
    </ul>
  );
}

// ── Strength bar: four segments + a word. Advice only.
export function StrengthBar({ pw, username }) {
  const s = passwordStrength(pw, { username });
  const tone = s.score >= 4 ? "strong" : s.score === 3 ? "good" : s.score >= 1 ? "weak" : "";
  return (
    <div className={`um-strength${tone ? " is-" + tone : ""}`} data-strength={s.score} aria-live="polite">
      <div className="um-strength-bar" aria-hidden="true">
        {[1, 2, 3, 4].map((i) => <span key={i} className={i <= s.score ? "on" : ""} />)}
      </div>
      <div className="um-strength-text">
        {s.label ? <><b>{s.label}</b><span>{s.tip}</span></> : <span>Use 6 or more characters. Or press Generate.</span>}
      </div>
    </div>
  );
}

// ── Copy button with a short "Copied" confirmation.
export function CopyButton({ text, label = "Copy username + password", className = "um-btn", disabled = false, onCopied }) {
  const [state, setState] = useState("");   // "" | "ok" | "fail"
  const t = useRef(null);
  useEffect(() => () => clearTimeout(t.current), []);
  const go = async () => {
    const ok = await copyText(typeof text === "function" ? text() : text);
    setState(ok ? "ok" : "fail");
    if (ok) onCopied?.();
    clearTimeout(t.current); t.current = setTimeout(() => setState(""), 2200);
  };
  return (
    <button type="button" onClick={go} disabled={disabled} className={`${className}${state === "ok" ? " is-copied" : ""}`} data-copy-login>
      {state === "ok" ? <Check size={16} strokeWidth={2.6} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
      <span>{state === "ok" ? "Copied" : state === "fail" ? "Copy did not work — write it down" : label}</span>
      <span className="sr-only" role="status">{state === "ok" ? "Copied to clipboard" : ""}</span>
    </button>
  );
}

// ── Password + confirm with show / hide, Generate and the strength bar.
export function PasswordFields({ label = "Password", confirmLabel = "Confirm password", value, confirm, onChange, username = "", show, onToggleShow, onGenerate,
  disabled = false, required = true, placeholder, showConfirm = true, error, autoFocus = false, idBase = "um-pw" }) {
  return (
    <div className="um-field">
      <div className="um-label-row">
        <label htmlFor={`${idBase}-1`} className="um-label">{label}{required ? " *" : ""}</label>
        <button type="button" className="um-link" onClick={onGenerate} disabled={disabled}>
          <Wand2 size={14} aria-hidden="true" /> Generate strong password
        </button>
      </div>
      <div className="um-pw">
        <input id={`${idBase}-1`} type={show ? "text" : "password"} value={value} autoFocus={autoFocus}
          onChange={(e) => onChange(e.target.value, confirm)} disabled={disabled}
          placeholder={placeholder} className="um-input um-mono" aria-invalid={!!error}
          autoComplete="new-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
        <button type="button" className="um-eye" onClick={onToggleShow} aria-label={show ? "Hide password" : "Show password"} aria-pressed={!!show}>
          {show ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
        </button>
      </div>
      {(value || required) && <StrengthBar pw={value} username={username} />}
      {/* 2027-01-01 (owner 09:59): the rules show only once typing starts, not "not yet" x2 on an empty box. */}
      {!!value && <PasswordRules value={value} confirm={confirm} needConfirm={false} />}
      {showConfirm && (
        <div className="um-field um-field-tight">
          <label htmlFor={`${idBase}-2`} className="um-label">{confirmLabel}{required ? " *" : ""}</label>
          <input id={`${idBase}-2`} type={show ? "text" : "password"} value={confirm}
            onChange={(e) => onChange(value, e.target.value)} disabled={disabled}
            placeholder="Same password again" className="um-input um-mono"
            autoComplete="new-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
          {value && confirm && value === confirm && <div className="um-match"><Check size={13} strokeWidth={3} aria-hidden="true" /> Both match</div>}
        </div>
      )}
      {error && <div role="alert" className="um-err">{error}</div>}
    </div>
  );
}

// ── The login details, big and clear, shown ONCE after create / reset.
export function LoginDetails({ username, password, note }) {
  return (
    <div className="um-cred" data-login-details>
      <div className="um-cred-row"><span>Username</span><b className="um-mono" data-cred="username">{username}</b></div>
      <div className="um-cred-row"><span>Password</span><b className="um-mono" data-cred="password">{password}</b></div>
      {note && <p className="um-cred-note"><ShieldCheck size={14} aria-hidden="true" /> {note}</p>}
    </div>
  );
}

export function StatusChip({ active }) {
  return (
    <span className={`um-status ${active ? "is-on" : "is-off"}`}>
      <span className="um-dot" aria-hidden="true" />{active ? "Active" : "Disabled"}
    </span>
  );
}

// ── Guided Add user (owner 2027-01-01 09:59): "What is this person's job?" ──────
// Big cards; the page fills role + departments from the existing role (jobPresets.js).
const JOB_ICONS = { worker: Wrench, head: HardHat, store: Package, purchase: ShoppingCart, prodhead: Factory, admin: ShieldAlert };
export function JobPicker({ jobs, value, onPick, invalid = false }) {
  return (
    <div className={`um-field${invalid ? " is-bad" : ""}`} data-job-picker>
      <span className="um-label" id="um-job-label">What is this person's job? *</span>
      <div className="um-jobs" role="radiogroup" aria-labelledby="um-job-label" aria-invalid={invalid || undefined}>
        {jobs.map((j) => {
          const Icon = JOB_ICONS[j.id] || (j.fullAccess ? ShieldAlert : UserCog);
          const on = value === j.id;
          return (
            <button key={j.id} type="button" role="radio" aria-checked={on} data-job={j.id} data-job-role={j.role}
              className={`um-job${j.fullAccess ? " is-danger" : ""}`} onClick={() => onPick(j.id)}>
              <Icon size={20} aria-hidden="true" />
              <span className="um-job-text"><b>{j.label}</b><span>{j.help}</span></span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ── "This login will be able to:" — read-only, from the role's saved switches.
export function AbilitiesSummary({ abilities, roleLabel, fullAccess = false }) {
  if (!abilities || (!abilities.lines.length && !fullAccess)) return null;
  return (
    <section className={`um-can${fullAccess ? " is-danger" : ""}`} data-login-can aria-label="This login will be able to">
      {fullAccess && (
        <p className="um-can-warn" role="note" data-full-access><ShieldAlert size={16} aria-hidden="true" /> <b>Full access.</b> This person can open every page and change anything. Give it to very few people.</p>
      )}
      <div className="um-can-head">
        <ListChecks size={16} aria-hidden="true" />
        <b>This login will be able to:</b>
        {roleLabel && <span className="um-can-role">{roleLabel} · {abilities.pagesText}</span>}
      </div>
      <p className="um-can-list">{abilities.lines.join(" · ")}</p>
      <p className="um-help">Change what a role can do in Role Management.</p>
    </section>
  );
}
