// src/modules/pending-stock/storeFreePartsLazy.jsx — 2026-12-31 (owner 17:21 / 17:23). "Part missing — no item code"
// (StoreFreeParts.jsx) loads on demand (React.lazy) so the To give chunk and the app shell stay inside their size
// budgets (speed guard, owner 2026-12-17 16:32). SafeBoundary keeps a broken chunk from taking the list down.
import React, { lazy, Suspense } from "react";
import { importWithReload } from "../../utils/lazyImport.js";
import SafeBoundary from "../../shared/components/SafeBoundary.jsx";

const LazyFree = /* @__PURE__ */ lazy(() => importWithReload(() => import("./StoreFreeParts.jsx")).then((m) => ({ default: m.StoreFreeParts })));

export const StoreFreeParts = (props) => <SafeBoundary name="store-free-parts" label="Part missing — no item code" render={() => <Suspense fallback={null}><LazyFree {...props} /></Suspense>} />;
