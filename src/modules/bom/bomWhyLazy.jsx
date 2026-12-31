// src/modules/bom/bomWhyLazy.jsx — 2026-12-31 (owner 17:04). "Why is this part not issued?" (BomWhyAsk.jsx) loads on
// demand so the BOM chunk stays inside its size budget (speed guard, owner 2026-12-17 16:32). A small loader instead
// of React.lazy (fewer bytes in the BOM chunk): a failed load keeps the popup closed and the issue waiting (nothing
// moves); importWithReload reloads once on a stale chunk. The BOM drawer already sits inside the page error boundary.
import { createElement, useEffect, useState } from "react";
import { importWithReload } from "../../utils/lazyImport.js";

let Why = null;
export function BomWhyAsk(props) {
  const [, setReady] = useState();
  useEffect(() => { if (!Why) importWithReload(() => import("./BomWhyAsk.jsx")).then((m) => { Why = m.BomWhyAsk; setReady(1); }, () => {}); }, []);
  return Why ? createElement(Why, props) : null;
}
