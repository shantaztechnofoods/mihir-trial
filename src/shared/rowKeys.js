// SHANTAZ ERP — stable React keys for editable lists whose rows carry no id
// (2026-12-09, hardening H2).
//
// key={i} on a list where a row can be removed makes React reuse the DOM of
// the NEXT row: after deleting row 2, row 3's half-typed input, focus and
// IME state jump onto what used to be row 2. These keys follow the row, not
// its position: removeAt(i) drops exactly that row's key, so every later row
// keeps its own key. The saved data is unchanged (no id field is added).
import { useRef } from "react";

// Pure core (unit-tested in node).
export function createRowKeys(prefix = "row") {
  const keys = [];
  let next = 0;
  return {
    // Key for row i; new rows (appended) get a fresh key on first use.
    keyAt(i) {
      while (keys.length <= i) keys.push(`${prefix}-${next++}`);
      return keys[i];
    },
    // Call together with the list update that removes row i.
    removeAt(i) {
      if (i >= 0 && i < keys.length) keys.splice(i, 1);
    },
  };
}

// One key list per component instance, kept across renders.
export function useRowKeys(prefix) {
  const ref = useRef(null);
  if (!ref.current) ref.current = createRowKeys(prefix);
  return ref.current;
}
