// 2026-12-23 (MT audit M1) — phone Back on the BOM "Enter serial" sheet (Outward / Machine Tracker).
// Before: Back left the ERP (about:blank). Now the sheet answers Back with the shared BackGuard, the
// same one the BOM issue step (BOMDrawer) and New PO use: nothing typed → the sheet closes; a typed
// serial → "Discard this entry?". Rendered by OutwardPage through lazyBom.jsx (the BOM editor chunk,
// which already carries BackGuard), so the Outward page chunk and the App chunk's preload list do not grow.
import React from "react";
import { useBackGuard, DiscardEntryConfirm } from "../../shared/components/BackGuard.jsx";

export function SerialBackGuard({ dirty = false, onLeave }) {
  const guard = useBackGuard({ active: true, dirty, onLeave });
  return <DiscardEntryConfirm guard={guard} what="serial number" />;
}
