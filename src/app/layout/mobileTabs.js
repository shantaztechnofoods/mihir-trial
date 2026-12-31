// src/app/layout/mobileTabs.js — 2026-12-31 (owner 09:46: operators run the ERP from phones, "easy to operate").
// The phone bottom bar lists Home / Machines / Outward / Pipeline / WhatsApp, each only when the login may open
// it. A store login had just Home + Outward, so Item Master, Inward and Pending Stock — its daily pages — always
// cost two taps through More. When the bar shows fewer than 4 page tabs, the spare places (up to 4) are filled
// with these pages, when this login may open them. ADD only: every tab shown before stays, in the same order;
// a bar with 4+ tabs is unchanged; nothing is hidden. UI only — the same setActivePage as the sidebar.
import { navItems } from "./navItems.js";

const SPARE = [["inventory", "Items"], ["inward", "Inward"], ["pending", "Pending"]];
const ICON = Object.fromEntries(navItems.map((n) => [n.id, n.Icon]));

export const withSpareTabs = (tabs, canOpen) =>
  tabs.concat(SPARE.filter(([id]) => canOpen(id)).map(([id, label]) => ({ id, label, Icon: ICON[id] })).slice(0, Math.max(0, 4 - tabs.length)));
