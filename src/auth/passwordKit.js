// Password + username helpers for User Management (feat/user-mgmt-world-class, 2026-12-07).
// Pure: no React, no Supabase. Unit-tested in tests/passwordKit.test.mjs.
//
// Nothing here changes WHO may do WHAT or which passwords / usernames are
// accepted: the accept / refuse rules stay passwordError (userEditLogic.js)
// and usernameRuleError (userRules.js), the same rules the server runs. This
// file only explains them (live checklist, strength bar) and helps the Super
// Admin make and share a good password.

import { USERNAME_MIN_LENGTH, USERNAME_MAX_LENGTH, normalizeUsername } from "./userRules.js";
import { formatDuration } from "../utils/handoverLogic.js";

// ── Username checklist (one ✓ per rule, live while typing) ──────────────────
/**
 * @param {string} raw    what is in the Username box
 * @param {string[]} taken usernames already used (any case)
 * @returns {{ id: string, label: string, ok: boolean }[]}
 * All rules ok ⇔ usernameRuleError(raw) === null AND the name is not taken.
 */
export function usernameChecklist(raw, taken = []) {
  const u = normalizeUsername(raw);
  const takenSet = new Set((taken || []).map((x) => normalizeUsername(x)));
  return [
    { id: "length", label: `${USERNAME_MIN_LENGTH} to ${USERNAME_MAX_LENGTH} characters`, ok: u.length >= USERNAME_MIN_LENGTH && u.length <= USERNAME_MAX_LENGTH },
    { id: "chars", label: "Only small letters, numbers, dot, dash or underscore", ok: !!u && !/[^a-z0-9_.-]/.test(u) },
    { id: "start", label: "Starts with a letter or number", ok: /^[a-z0-9]/.test(u) },
    { id: "dots", label: "No dot at the end, no two dots together", ok: !!u && !u.endsWith(".") && !u.includes("..") },
    { id: "free", label: "Not used by another login", ok: !!u && !takenSet.has(u) },
  ];
}

// ── Password checklist (feat/roles-organize, 2026-12-15) ───────────────────
// The password RULES, shown as a live list next to the box so the Super Admin
// sees them before Save (they were only in the placeholder / an error before).
// Same limits as passwordError (userEditLogic.js) and the server's
// passwordRuleError (userAdmin.js): all ok ⇔ passwordError(pw, { required: true,
// confirm, needConfirm }) === null. tests/passwordKit.test.mjs proves it.
export const PASSWORD_MIN = 6;   // = MIN_PASSWORD_LENGTH (userEditLogic.js / userAdmin.js)
export const PASSWORD_MAX = 72;  // Supabase Auth (bcrypt) maximum
/**
 * @param {string} pw
 * @param {{ confirm?: string, needConfirm?: boolean }} [opts]
 * @returns {{ id: string, label: string, ok: boolean }[]}
 */
export function passwordChecklist(pw, { confirm = "", needConfirm = true } = {}) {
  const p = String(pw || "");
  const list = [
    { id: "length", label: `${PASSWORD_MIN} to ${PASSWORD_MAX} characters`, ok: p.length >= PASSWORD_MIN && p.length <= PASSWORD_MAX },
    { id: "spaces", label: "No space at the start or end", ok: !!p && p === p.trim() },
  ];
  if (needConfirm) list.push({ id: "match", label: "Both boxes match", ok: !!p && p === String(confirm || "") });
  return list;
}

// ── Strength bar (advice only; never blocks a password the rules accept) ────
const COMMON = new Set([
  "123456", "1234567", "12345678", "123456789", "1234567890", "111111", "000000", "123123", "654321",
  "password", "password1", "password123", "passw0rd", "admin", "admin123", "admin@123", "qwerty", "qwerty123",
  "abc123", "abcdef", "iloveyou", "welcome", "welcome1", "letmein", "india123", "shantaz", "shantaz123",
  "user123", "test123", "pass123", "pass@123", "12341234", "112233", "121212", "999999", "987654321",
]);

function hasRun(p) {
  // "aaaa", "1234", "abcd", "4321" anywhere — four in a row.
  for (let i = 0; i + 3 < p.length; i++) {
    const c = [0, 1, 2, 3].map((k) => p.charCodeAt(i + k));
    const d1 = c[1] - c[0], d2 = c[2] - c[1], d3 = c[3] - c[2];
    if (d1 === d2 && d2 === d3 && Math.abs(d1) <= 1) return true;
  }
  return false;
}

/**
 * @param {string} pw
 * @param {{ username?: string }} [ctx]
 * @returns {{ score: 0|1|2|3|4, label: string, tip: string }}
 *   0 empty · 1 Too short / Easy to guess · 2 Weak · 3 Good · 4 Strong
 */
export function passwordStrength(pw, { username = "" } = {}) {
  const p = String(pw || "");
  if (!p) return { score: 0, label: "", tip: "" };
  if (p.length < 6) return { score: 1, label: "Too short", tip: "Use at least 6 characters." };
  const lower = p.toLowerCase();
  const u = normalizeUsername(username);
  if (COMMON.has(lower) || (u && u.length >= 3 && lower.includes(u)) || /^(.)\1+$/.test(p)) {
    return { score: 1, label: "Easy to guess", tip: "Do not use the username or a common password." };
  }
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((r) => r.test(p)).length;
  let score = 1;
  if (p.length >= 8) score++;
  if (p.length >= 12) score++;
  if (classes >= 3) score++;
  if (classes <= 1 && p.length < 14) score--;
  if (hasRun(p)) score--;
  score = Math.max(1, Math.min(4, score));
  const label = ["", "Weak", "Weak", "Good", "Strong"][score];
  const tip = score >= 4 ? "Hard to guess." : score === 3 ? "Fine. Longer is even safer." : "Make it longer, mix letters and numbers.";
  return { score, label, tip };
}

// ── Generator: easy to read aloud and type on a phone, hard to guess ────────
// Two short common words + four digits, e.g. "River-Lamp-4827". No look-alike
// letters (no l/I/O/0 confusion inside words), 14-16 characters, letters of
// both cases, digits and a dash. 256 × 256 × 10 000 ≈ 6.5 × 10^8 choices,
// and Supabase Auth limits sign-in attempts, so it cannot be guessed online.
export const WORDS = (
  "Apple Arrow Badge Basil Beach Bell Berry Bird Blade Bloom Board Boat Bolt Brick Brush Cabin Cake Camel Candy Cargo Cedar Chain Chalk Cherry " +
  "Chess Cider Cloud Clove Coast Cobra Coral Corn Crane Crown Cube Daisy Delta Desk Dove Dragon Drum Duck Eagle Earth Echo Ember Engine Fable " +
  "Falcon Fern Field Fig Flame Flute Forest Fox Frost Garden Gate Gem Ginger Glove Goat Grape Grass Guava Harbor Hawk Hazel Hill Honey Horse " +
  "Hunter Iris Ivory Jade Jasmine Jet Jungle Kayak Kettle Kite Koala Lake Lamp Lemon Lily Lion Lotus Mango Maple Marble Meadow Melon Metro " +
  "Mint Moon Mosaic Motor Mountain Nectar Nest Noble North Nut Ocean Olive Orbit Otter Owl Palm Panda Paper Parrot Peach Pearl Pepper Pilot " +
  "Pine Planet Plum Pond Poppy Prism Pulse Quartz Quest Rabbit Radar Rain River Robin Rocket Rose Ruby Saffron Sail Sand Satin Seed Shell " +
  "Silver Sky Snow Spark Spice Spring Star Stone Storm Sugar Summit Sun Swan Tea Temple Tiger Timber Topaz Tower Train Tulip Turbo Valley " +
  "Velvet Violet Wave Whale Wheat Willow Wind Winter Wolf Yak Zebra Zen Acorn Amber Anchor Aster Atlas Bamboo Banyan Bison Brook Bronze " +
  "Canyon Carrot Cosmos Cotton Cricket Dune Elk Emerald Feather Ferry Garnet Glacier Gold Hammer Heron Jaguar Lantern Lava Leaf Lychee " +
  "Magnet Mirror Monsoon Nova Onyx Orchid Papaya Pebble Pigeon Puma Raven Reef Saturn Sparrow Squash Tamarind Thunder Tomato Torch Turtle Velvet"
).split(/\s+/).filter((w, i, a) => w && a.indexOf(w) === i);

function randInt(n, rng) {
  if (rng) return Math.floor(rng() * n);
  const c = (typeof globalThis !== "undefined" && globalThis.crypto) || null;
  if (c && typeof c.getRandomValues === "function") {
    // Rejection sampling: no bias toward the first words.
    const max = Math.floor(0x100000000 / n) * n;
    const buf = new Uint32Array(1);
    do { c.getRandomValues(buf); } while (buf[0] >= max);
    return buf[0] % n;
  }
  return Math.floor(Math.random() * n);
}

/** @param {{ rng?: () => number }} [opts] rng only for tests */
export function generatePassword({ rng } = {}) {
  const a = WORDS[randInt(WORDS.length, rng)];
  let b = WORDS[randInt(WORDS.length, rng)];
  let guard = 0;
  while (b === a && guard++ < 8) b = WORDS[randInt(WORDS.length, rng)];
  // 1000-9999 (never a leading 0), and never an easy run like 1234 / 4321 / 7777.
  let digits = String(randInt(9000, rng) + 1000);
  guard = 0;
  while ((hasRun(digits) || /^(\d)\1+$/.test(digits)) && guard++ < 20) digits = String(randInt(9000, rng) + 1000);
  return `${a}-${b}-${digits}`;
}

// ── Share text: what "Copy username + password" puts on the clipboard ───────
export function loginShareText({ username, password, url = "", company = "" }) {
  const lines = [`${company ? company + " " : ""}ERP login`.trim()];
  if (url) lines.push(`Website: ${url}`);
  lines.push(`Username: ${normalizeUsername(username)}`);
  if (password) lines.push(`Password: ${password}`);
  lines.push("Keep this private. Do not share it with anyone else.");
  return lines.join("\n");
}

/** Copy text; navigator.clipboard first, then the old textarea way. → Promise<boolean> */
export async function copyText(text) {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function" && (typeof window === "undefined" || window.isSecureContext !== false)) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fall through */ }
  try {
    if (typeof document === "undefined") return false;
    const ta = document.createElement("textarea");
    ta.value = text; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.top = "-1000px"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand && document.execCommand("copy");
    document.body.removeChild(ta);
    return !!ok;
  } catch { return false; }
}

// ── "Last login" in plain words (durations through the one helper, formatDuration) ──
export function lastLoginText(iso, now = Date.now()) {
  if (!iso) return "Never";
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return "Never";
  const ms = Math.max(0, now - t);
  if (ms < 60e3) return "Just now";
  if (ms < 86400e3) return `${formatDuration(ms / 60e3)} ago`;
  if (ms < 2 * 86400e3) return "Yesterday";
  try { return new Date(t).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }); } catch { return "Long ago"; }
}

// ── List filter: search + role + status ──────────────────────────────────────
/**
 * @param {object[]} users
 * @param {{ q?: string, role?: string, status?: "all"|"active"|"disabled", roleLabel?: (u:object)=>string }} f
 */
export function filterUsers(users, { q = "", role = "all", status = "all", roleLabel = (u) => u.role || "" } = {}) {
  const needle = String(q || "").trim().toLowerCase();
  return (users || []).filter((u) => {
    if (role !== "all" && u.role !== role) return false;
    const active = u.status === "active";
    if (status === "active" && !active) return false;
    if (status === "disabled" && active) return false;
    if (!needle) return true;
    return [u.username, u.fullName, u.mobile, roleLabel(u), ...(Array.isArray(u.departments) ? u.departments : [])]
      .some((v) => String(v || "").toLowerCase().includes(needle));
  });
}
