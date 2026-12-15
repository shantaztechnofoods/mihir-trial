// src/modules/ai-assistant/aiText.js — how an AI Assistant chat message is drawn.
// Pure (no React) so tests/aiAssistantGreeting.test.mjs can run it in node.
//
// 2026-12-15 (bug hunt) — the greeting is written with **bold** markers and the chat
// bubble printed them as-is ("🔴 **3 critical items** need …"). An AI message is now
// split into plain and bold runs; the markers are not shown. Text without a pair of
// markers comes back unchanged, as one plain run.

/** "a **b** c" → [{ text: "a ", bold: false }, { text: "b", bold: true }, { text: " c", bold: false }] */
export function aiBoldParts(text) {
  const s = text == null ? "" : String(text);
  const out = [];
  const re = /\*\*([^*\n]+?)\*\*/g;
  let last = 0, m;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push({ text: s.slice(last, m.index), bold: false });
    out.push({ text: m[1], bold: true });
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ text: s.slice(last), bold: false });
  return out;
}
