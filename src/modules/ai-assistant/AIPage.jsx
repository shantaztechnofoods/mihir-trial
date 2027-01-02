// src/modules/ai-assistant/AIPage.jsx — moved verbatim from the former single-file src/App.jsx
// (module-folder split, 2026-11-04). Behaviour is unchanged; see this folder's README.md.
import React, { useState, useRef } from "react";
import { LeadIcon } from "../../shared/components/LeadIcon.jsx";
import { isSupabaseEnabled } from "../../config/env.js";
import { getSupabase } from "../../supabase/client.js";
import { Btn, SectionHeader } from "../../shared/ui/primitives.jsx";
import { Topbar } from "../../shared/ui/Topbar.jsx";
import { AI_NOT_SET_UP, aiErrorMessage } from "./aiErrors.js";
import { aiBoldParts } from "./aiText.js";

// ─── AI ASSISTANT PAGE ────────────────────────────────────────────────────────


export function AIPage({ items, pos, vendorList = [], bomDefs = {}, machineLog = [], pendingLog = [], settings = {} }) {
  // 2026-12-15 (bug hunt) — a null items / pos prop, a null category list or a null row
  // no longer throws (the page went blank), as on the Analytics page. Valid data: same counts.
  const allItems   = Object.values(items && typeof items === "object" ? items : {}).flat().filter(Boolean);
  const critItems  = allItems.filter((i) => i.status === "critical");
  const warnItems  = allItems.filter((i) => i.status === "warning");
  const pendingPOs = (Array.isArray(pos) ? pos : []).filter((p) => p && ["pending", "review"].includes(p.status));

  const initialGreeting = (() => {
    const lines = ["👋 Hello! I've analyzed your live inventory.\n"];
    if (critItems.length > 0) lines.push(`🔴 **${critItems.length} critical item${critItems.length !== 1 ? "s" : ""}** need immediate reorder`);
    if (warnItems.length > 0) lines.push(`🟠 **${warnItems.length} warning item${warnItems.length !== 1 ? "s" : ""}** approaching minimum`);
    if (pendingPOs.length > 0) lines.push(`⏳ **${pendingPOs.length} PO${pendingPOs.length !== 1 ? "s" : ""}** awaiting approval`);
    lines.push("\nHow can I help you today?");
    return lines.join("\n");
  })();

  const [messages, setMessages] = useState([{ role: "ai", text: initialGreeting }]);
  const [input,    setInput]    = useState("");
  const [sending,  setSending]  = useState(false);
  const chatRef = useRef(null);
  const busyRef = useRef(false);

  // 2026-07-19 — Backend swap: keyword stub → Gemini-backed Edge Function
  // (supabase/functions/ai-assistant). The key stays server-side; this page
  // only ships a snapshot + the question. c072ab1 added error.context parsing
  // so a real error surfaces instead of the generic SDK placeholder.
  const send = async (text) => {
    if (!text.trim() || busyRef.current) return;

    if (!isSupabaseEnabled()) {
      setMessages((prev) => [...prev, { role: "user", text }, {
        role: "ai",
        text: "⚠️ The AI Assistant requires Supabase to be connected (it authenticates and audits every query through it). This session is running in local/offline mode, so I can't answer right now.",
      }]);
      setInput("");
      return;
    }
    // getSupabase() is null when the online keys are missing on this build.
    const client = typeof getSupabase === "function" ? getSupabase() : null;
    if (!client) {
      setMessages((prev) => [...prev, { role: "user", text }, { role: "ai", text: `⚠️ ${AI_NOT_SET_UP}` }]);
      setInput("");
      return;
    }

    const history = messages.slice(-10).map((m) => ({ role: m.role, text: m.text }));
    busyRef.current = true;
    setSending(true);
    setMessages((prev) => [...prev, { role: "user", text }]);
    setInput("");
    setTimeout(() => chatRef.current?.scrollTo({ top: 9999, behavior: "smooth" }), 50);

    try {
      const { data, error } = await client.functions.invoke("ai-assistant", {
        body: { question: text, history, snapshot: { items, pos, vendorList, bomDefs, machineLog, pendingLog, settings } },
      });
      if (error) {
        // supabase-js's FunctionsHttpError.message is always the generic
        // "Edge Function returned a non-2xx status code" — the actual reason the
        // function gave lives on error.context (the raw Response). Read it so the
        // real error surfaces instead of that placeholder text. A 404 means the
        // function is not deployed; a fetch/relay error means the network failed.
        const status = error.context?.status;
        if (status === 404 || error.name === "FunctionsFetchError" || error.name === "FunctionsRelayError") {
          const e = new Error(error.message); e.name = error.name; e.status = status;
          throw e;
        }
        let detail = error.message;
        try {
          const body = await error.context?.json();
          if (body?.error) detail = body.error;
        } catch { /* context wasn't JSON — fall back to error.message */ }
        const e = new Error(detail); e.status = status;
        throw e;
      }
      setMessages((prev) => [...prev, { role: "ai", text: data?.answer || "No data found in ERP." }]);
    } catch (err) {
      setMessages((prev) => [...prev, { role: "ai", text: `⚠️ ${aiErrorMessage(err, err?.status)}` }]);
    } finally {
      busyRef.current = false;
      setSending(false);
      setTimeout(() => chatRef.current?.scrollTo({ top: 9999, behavior: "smooth" }), 100);
    }
  };

  const quickActions = [
    { label: "🔴 Show critical stock",  query: "show critical stock"                  },
    { label: "📦 Generate POs",          query: "generate PO for all critical items"   },
    { label: "📈 Predict consumption",   query: "predict consumption for next month"   },
    { label: "🏭 Vendor performance",    query: "vendor performance summary"           },
  ];


  return (
    <div className="flex-1 overflow-y-auto">
      {/* 2026-12-06 — the header "Reset" / "Generate Report" buttons had no click action: hidden. */}
      <Topbar title="🤖 AI Inventory Assistant" subtitle={`Analyzing ${allItems.length} SKUs in real-time`} />

      <div className="p-6 grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Chat */}
        <div className="lg:col-span-2 section-card overflow-hidden flex flex-col" style={{ height: "600px" }}>
          <div className="flex items-center gap-3 px-5 py-4" style={{ borderBottom: "1px solid var(--border-subtle)" }}>
            <div className="relative">
              <div className="sec-icon" style={{ background: "rgba(124,58,237,0.1)", color: "#6d28d9" }}>🤖</div>
              <div className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 bg-emerald-400 rounded-full border-2 animate-pulse" style={{ borderColor: "var(--surface-card)" }} />
            </div>
            <div>
              <div className="text-[14px] font-bold" style={{ color: "var(--text-strong)" }}>Inventory AI</div>
              <div className="text-[11px]" style={{ color: "var(--text-dim)" }}>Analyzing {allItems.length} SKUs in real-time</div>
            </div>
          </div>

          <div ref={chatRef} className="flex-1 overflow-y-auto p-4 space-y-3" style={{ background: "var(--surface-base)" }}>
            {messages.map((msg, i) => (
              <div key={i} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
                <div className="max-w-[85%] text-[13px] leading-relaxed rounded-2xl px-4 py-2.5 whitespace-pre-wrap shadow-sm"
                  style={msg.role === "user"
                    ? { background: "linear-gradient(135deg,#6d28d9,#5b21b6)", color: "#fff", borderBottomRightRadius: 6 }
                    : { background: "var(--surface-card)", color: "var(--text)", border: "1px solid var(--border-subtle)", borderBottomLeftRadius: 6 }}>
                  {/* 2026-12-15 — AI text: **bold** runs drawn bold, markers hidden (aiText.js). The user's own text is shown as typed. */}
                  {msg.role === "user" ? msg.text : aiBoldParts(msg.text).map((part, j) => (part.bold ? <strong key={j}>{part.text}</strong> : <React.Fragment key={j}>{part.text}</React.Fragment>))}
                </div>
              </div>
            ))}
            {sending && (
              <div className="flex justify-start">
                <div className="max-w-[85%] text-[13px] leading-relaxed rounded-2xl px-4 py-2.5" style={{ background: "var(--surface-card)", color: "var(--text-dim)", border: "1px solid var(--border-subtle)" }}>
                  <span className="animate-pulse"><LeadIcon e="🤖" />Thinking…</span>
                </div>
              </div>
            )}
          </div>

          <div className="p-3" style={{ borderTop: "1px solid var(--border-subtle)" }}>
            <div className="flex flex-wrap gap-1.5 mb-3">
              {quickActions.map((a) => (
                <button key={a.label} onClick={() => send(a.query)}
                  className="text-[11px] font-semibold px-3 py-1.5 rounded-lg transition-colors"
                  style={{ background: "rgba(124,58,237,0.08)", color: "#6d28d9", border: "1px solid rgba(124,58,237,0.2)" }}>{a.label}</button>
              ))}
            </div>
            <div className="flex gap-2">
              <input value={input} onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && send(input)}
                aria-label="Ask the AI assistant" placeholder="Ask about inventory, POs, vendors..."
                className="flex-1 min-w-0 rounded-lg px-3 py-2.5 text-[13px] outline-none"
                style={{ background: "var(--surface-base)", border: "1px solid var(--border-rim)", color: "var(--text)" }} />
              <Btn variant="primary" size="sm" className="flex-shrink-0" onClick={(e) => { if (!input.trim()) { e.currentTarget.parentElement?.querySelector("input")?.focus(); return; } send(input); }}>Send ↗</Btn>{/* 2027-01-02 (owner 13:32): an empty Send did nothing — it now puts the cursor in the question box */}
            </div>
          </div>
        </div>

        {/* Sidebar */}
        <div className="space-y-4">
          {/* 2026-12-06 — the "AI Confidence Scores" card showed hard-coded numbers
              (not measured from anything): hidden. */}
          <div className="section-card p-5">
            <SectionHeader><LeadIcon e="📊" />Live Inventory Stats</SectionHeader>
            <div className="space-y-3">
              {[
                { label: "Total SKUs",    value: allItems.length,    color: "#2E50D6" },
                { label: "Critical",      value: critItems.length,   color: "#b91c1c" },
                { label: "Warning",       value: warnItems.length,   color: "#b45309" },
                { label: "Pending POs",   value: pendingPOs.length,  color: "#6d28d9" },
              ].map((item) => (
                <div key={item.label} className="flex items-center gap-3">
                  <div className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: item.color }} />
                  <span className="text-[11px] text-slate-400 flex-1">{item.label}</span>
                  <span className="text-sm font-bold font-mono text-slate-900">{item.value}</span>
                </div>
              ))}
            </div>
          </div>

          {/* 2026-12-06 — the Quick Actions card ("WA alert to vendors", "Email daily report",
              "Generate analytics PDF") had no click actions: hidden, like "Auto-create all POs". */}
        </div>
      </div>
    </div>
  );
}
