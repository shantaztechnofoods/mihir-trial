// src/modules/machine-tracker/mtPremium.jsx — Machine Tracker premium items 1 + 2 (owner 2026-12-17 16:26),
// kept out of MachinePage.jsx (line cap). Display only: no store, no write, no rule.
//  * StageIcon  — the department icon beside its name (src/shared/ui/StageIcon.jsx)
//  * PartThumb  — a part's photo thumbnail (src/shared/ui/PartThumb.jsx)
//  * partPhotoFor(items) — (job) => the part's Item Master photo URL, one cached index per Item Master object
//  * MissingPhotos — the photos on the card "Missing: …" chip (first two parts; a phone shows the first, mtPremium.css)
import React from "react";
import "./mtPremium.css";
import { StageIcon } from "../../shared/ui/StageIcon.jsx";
import { PartThumb } from "../../shared/ui/PartThumb.jsx";
import { buildPartPhotoIndex, partPhotoSrc } from "../../shared/ui/partPhoto.js";

export { StageIcon, PartThumb };

const cache = new WeakMap();
const NONE = () => "";
export function partPhotoFor(items) {
  if (!items || typeof items !== "object") return NONE;
  let fn = cache.get(items);
  if (!fn) {
    const idx = buildPartPhotoIndex(items);
    fn = (p) => (p ? partPhotoSrc(idx, p.itemCode, p.itemName) : "");
    cache.set(items, fn);
  }
  return fn;
}

export function MissingPhotos({ jobs = [], photoFor = NONE }) {
  return (
    <span className="mt-missing-photos" aria-hidden="true">
      {(jobs || []).slice(0, 2).map((p) => <PartThumb key={p.id} src={photoFor(p)} size={36} />)}
    </span>
  );
}
