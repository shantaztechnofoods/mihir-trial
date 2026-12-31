// tests/mtPhoneSpeed.test.mjs — Machine Tracker phone speed (owner 2026-12-18 11:04 IST:
// "ये 4 काम आपको शुरू तो करना है"). Speed and plumbing only: no rule, button or data changes.
// Pure helpers + source pins. Browser guard: tests/e2e/mt-phone-speed.mjs (render counts at 390).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { boardInputs } from "../src/modules/machine-tracker/boardStamp.js";
import { tickGroups, subscribeCardMinute, cardClockSize, CARDS_PER_TASK } from "../src/modules/machine-tracker/cardClock.js";
import { waitForPaint, paintOnce } from "../src/modules/machine-tracker/mtPaint.js";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const MP = read("src/modules/machine-tracker/MachinePage.jsx");

test("item 1: board inputs skip only the listed sheet setters, keep every other state and the extras", () => {
  const sheet = () => {}; const board = () => {}; const other = () => {};
  const pairs = [["open sheet", sheet], ["filter", board], [42, other]];
  assert.deepEqual(boardInputs(pairs, [sheet], ["props"]), ["props", "filter", 42]);
  assert.deepEqual(boardInputs(pairs, [], []), ["open sheet", "filter", 42], "nothing listed = every state is a board input (safe direction)");
  assert.deepEqual(boardInputs([], [sheet], ["p"]), ["p"]);
});

test("item 1: MachinePage no longer makes a new board stamp on every render", () => {
  assert.doesNotMatch(MP, /useDeferredValue\(\{\}\)/, "the old per-render stamp is gone");
  assert.match(MP, /const boardStamp = useDeferredValue\(useBoardStamp\(\[/);
  assert.match(MP, /import \{ useState, beginBoardTrack, useBoardStamp \} from "\.\/boardStamp\.js"/, "every useState of the page is tracked");
  assert.doesNotMatch(MP.split("\n")[2], /\buseState\b/, "React's own useState is not imported next to the tracked one");
  const begin = MP.indexOf("beginBoardTrack();"); const firstState = MP.indexOf("useState(", MP.indexOf("export function MachinePage"));
  assert.ok(begin > 0 && begin < firstState, "tracking starts before the first useState");
  const stamp = MP.indexOf("useBoardStamp(["); const lastState = MP.lastIndexOf("useState(");
  assert.ok(stamp > lastState, "the stamp is taken after the LAST useState, so every state is compared");
});

// Never-again: a sheet-only state the board reads would leave the board stale while that sheet is open.
test("item 1: the boards never read a sheet-only state (except the Accept double-open guard under its backdrop)", () => {
  const call = MP.slice(MP.indexOf("useBoardStamp(["), MP.indexOf("]", MP.indexOf("useBoardStamp([")));
  const names = [...call.matchAll(/\bset([A-Z]\w*)/g)].map((m) => m[1][0].toLowerCase() + m[1].slice(1)).filter((n) => n !== "nowTick");
  assert.ok(names.length >= 30, `sheet list found (${names.length})`);
  const lines = MP.split("\n");
  const regions = [];
  lines.forEach((l, i) => { if (/<DeferredBoard stamp=\{boardStamp\}/.test(l)) { let j = i + 1; while (j < lines.length && !/^ {8}(\}\}|\)\}) \/>\}$/.test(lines[j])) j++; regions.push([i, j]); } });
  assert.equal(regions.length, 5, "staff board + admin board + (2026-12-24 owner 16:30, MT P1) Factory line + Needs action + (2026-12-31 owner 15:08) What to do now, each a DeferredBoard so a sheet tap never re-renders them");
  for (const [a, z] of regions) {
    for (let i = a; i <= z; i++) {
      for (const n of names) {
        if (!new RegExp(`(^|[^\\w.])${n}\\b`).test(lines[i])) continue;
        const allowed = n === "acceptModal" && /(!!acceptModal|if \(!acceptModal\)|if \(acceptModal \|\|)/.test(lines[i]);
        assert.ok(allowed, `line ${i + 1}: the board reads sheet state "${n}" — keep it out of the useBoardStamp list or out of the board`);
      }
    }
  }
});

test("item 2: Finish, Accept and Hold paint their busy state before the save, with the values read before the wait", () => {
  const before = (save) => { const i = MP.indexOf(save); const w = MP.lastIndexOf("await painted;", i); return w > 0 && i - w < 900; };
  assert.ok(before("const res = await onFinishTransfer({"), "Finish & Transfer");
  assert.ok(before("res = await onAcceptHandover({"), "Accept");
  assert.ok(before("const r = await settleSave(() => onSetMachineHold("), "Put / Release ON HOLD");
  assert.match(MP, /setTransferBusy\(true\);\n\s+try \{\n\s+await painted;/);
  assert.match(MP, /setAcceptModal\(\(prev\) => prev \? \{ \.\.\.prev, busy: true, error: "" \} : prev\);\n\s+await painted;/);
  assert.match(MP, /setHoldModal\(\(prev\) => prev \? \{ \.\.\.prev, busy: true, error: "" \} : prev\);\n\s+await painted;/);
});

// Never-again (harden-stress "10 rapid taps → one audit event", CI shard 1 on PR #713): taps in one task save once.
test("item 2: ten taps in the same task get ONE paint wait — the other nine are ignored", async () => {
  const first = paintOnce("hold:1", 30);
  const rest = Array.from({ length: 9 }, () => paintOnce("hold:1", 30));
  assert.ok(first && typeof first.then === "function");
  assert.ok(rest.every((x) => x === null), "taps 2-10 get null");
  assert.ok(paintOnce("hold:2", 30), "another machine is not blocked");
  await first;
  assert.ok(paintOnce("hold:1", 30), "after the wait the key is free again (the sheet is busy / closed by then)");
  for (const [save, key] of [["onFinishTransfer({", "finish:"], ["onAcceptHandover({", "accept:"], ["onSetMachineHold(", "hold:"]]) {
    const i = MP.indexOf(save); const lock = MP.lastIndexOf(`paintOnce(\`${key}`, i);
    assert.ok(lock > 0 && i - lock < 5000, `${save} is behind paintOnce(${key}…)`);
  }
});

test("item 2: waitForPaint always ends, even with no animation frames (hidden tab / node)", async () => {
  const t0 = Date.now(); await waitForPaint(30); assert.ok(Date.now() - t0 < 1000);
});

test("item 3: the admin list mounts 8 cards first, then 12 more at a time", () => {
  assert.match(MP, /useProgressiveCount\(tabList\.length, `\$\{mtTab\}\|\$\{filter\}\|\$\{searchText\}`, \{ initial: 8, step: 12 \}\)/);
  assert.match(MP, /if \(!document\.querySelector\(`\[data-mt-mid="\$\{m\.id\}"\]`\)\) flushSync\(\(\) => cardRows\.showAll\(\)\)/, "jump to a machine still draws every card first");
});

test("item 4: each admin card has its own minute tick; the page minute no longer redraws the admin board", () => {
  assert.match(MP, /<MtCardTick key=\{machine\.id\} machineLog=\{machineLog\} pageNow=\{nowTick\} render=\{\(nowTick, acceptLateNow\) => \{/);
  assert.match(MP, /\.\.\.\(staffMode \? \[\] : \[setNowTick\]\)/, "the staff board still redraws on the page minute (it has no card tick)");
  assert.match(MP, /staffMode \? "" : tabList\.map\(\(m\) => m\.id\)\.join\("\|"\)/, "a minute that moves a machine in / out of the list still redraws the board");
  const tick = read("src/modules/machine-tracker/MtCardTick.jsx");
  assert.match(tick, /<SafeBoundary name="machine-card" label="this machine card"/, "same error boundary per card");
  assert.match(tick, /Math\.max\(own, Number\(pageNow\) \|\| 0\)/, "a card is never behind the page clock");
});

test("item 4: the shared card clock tells the cards in small groups and stops with the last card", () => {
  assert.deepEqual(tickGroups([1, 2, 3, 4, 5, 6, 7, 8, 9], 4), [[1, 2, 3, 4], [5, 6, 7, 8], [9]]);
  assert.deepEqual(tickGroups([], 4), []);
  assert.equal(CARDS_PER_TASK, 4);
  const offA = subscribeCardMinute(() => {}); const offB = subscribeCardMinute(() => {});
  assert.equal(cardClockSize(), 2);
  offA(); offB();
  assert.equal(cardClockSize(), 0);
});

test("MachinePage stays under its 5800-line cap", () => {
  assert.ok(MP.split("\n").length < 5800, `${MP.split("\n").length} lines`);
});
