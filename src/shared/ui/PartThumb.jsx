// src/shared/ui/PartThumb.jsx — a part's photo thumbnail where a part is owed / missing
// (premium item 2, owner 2026-12-17 16:26). Fixed square box (no layout shift), rounded,
// lazy-loaded; no photo or a broken image → a neutral box icon, never a broken picture.
// Display only; no tap (the ERP has no image viewer).
import React, { useState } from "react";
import { Package } from "lucide-react";
import "./partThumb.css";

export function PartThumb({ src = "", size = 36, className = "" }) {
  const [broken, setBroken] = useState("");
  const ok = !!src && broken !== src;
  return (
    <span className={`part-thumb${className ? ` ${className}` : ""}`} data-part-thumb={ok ? "photo" : "none"} aria-hidden="true"
          style={{ width: size, height: size }}>
      {ok
        ? <img src={src} alt="" width={size} height={size} loading="lazy" decoding="async" draggable={false} onError={() => setBroken(src)} />
        : <Package size={Math.round(size * 0.5)} strokeWidth={1.75} />}
    </span>
  );
}

export default PartThumb;
