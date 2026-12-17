import React from "react";

// PageToastLive (fix/ui-a11y-hunt-17dec, owner 2026-12-17 16:40, hunt item 10). UI only.
//
// The page toasts of Inward, Outward, Pending Stock, Vendors, Item Master and Order Pipeline were
// plain fixed <div>s: a screen reader never announced "Saved" / "Issued", and on a phone they sat
// over the bottom bar. This wrapper is an always-present polite live region (a live region that is
// added together with its text is often not announced, so it is rendered even when empty); the toast
// inside keeps its own look and gets the class "page-toast", which src/shared/ui/a11y-floor.css lifts
// above the phone bottom bar. Guarded by tests/e2e/a11y-floor.mjs and tests/pageToastLive.test.mjs.
export function PageToastLive({ children }) {
  return (
    <div role="status" aria-live="polite" aria-atomic="true" data-page-toast-live="">
      {children}
    </div>
  );
}

export default PageToastLive;
