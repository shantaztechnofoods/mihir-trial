// src/modules/bom/bomWhyLazy.jsx — 2026-12-31 (owner 17:04). "Why is this part not issued?" (BomWhyAsk.jsx) loads on
// demand (React.lazy) so the BOM chunk stays inside its size budget (speed guard, owner 2026-12-17 16:32).
// SafeBoundary keeps a broken chunk from taking the BOM drawer down.
import React, { lazy, Suspense } from "react";
import { importWithReload } from "../../utils/lazyImport.js";
import SafeBoundary from "../../shared/components/SafeBoundary.jsx";

const LazyWhy = /* @__PURE__ */ lazy(() => importWithReload(() => import("./BomWhyAsk.jsx")).then((m) => ({ default: m.BomWhyAsk })));

export const BomWhyAsk = (props) => <SafeBoundary name="bom-why" label="Why not issued" render={() => <Suspense fallback={null}><LazyWhy {...props} /></Suspense>} />;
