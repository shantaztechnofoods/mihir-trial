// src/modules/machine-tracker/MtLoadingCards.jsx — 2026-12-24 (owner 15:40, MT bugs B fix 1).
// Shown in place of an empty state ("All clear", "No machines yet", "No machine is in your
// department right now") until the first data load has finished, so a cold load never says
// "nothing waiting" before the data has arrived. Display only.
export function MtLoadingCards({ n = 2 }) {
  return (
    <div data-mt-loading role="status" aria-busy="true" className="space-y-3">
      <span className="sr-only">Loading machines…</span>
      {Array.from({ length: n }).map((_, i) => (
        <div key={i} className="mt-loading-card wu-sk" aria-hidden="true" style={{ height: 112, borderRadius: 18 }} />
      ))}
    </div>
  );
}
