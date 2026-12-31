// src/modules/outward/outwardPhone.js — 2026-12-31 (owner 09:46: operators run the ERP from phones, "easy to operate").
// Loads the phone-only styles of the Outward page on demand (imported with import() by OutwardPage.jsx), so they
// ship as their own small CSS file instead of growing the page or app-shell CSS (speed budget). UI only.
// bomIssuePhone.css: the BOM issue drawer, which opens only from the Outward page (lazyBom.jsx).
import "./outwardPhone.css";
import "./bomIssuePhone.css";

export const outwardPhoneStyles = true;
