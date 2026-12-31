// src/app/layout/mobileTabs.js — 2026-12-31 (owner 09:46: operators run the ERP from phones, "easy to operate").
// The phone bottom bar lists Home / Machines / Outward / Pipeline / WhatsApp, each only when the login may open
// it. A store login had just Home + Outward, so Item Master, Inward and Pending Stock — its daily pages — always
// cost two taps through More. When the bar shows fewer than 4 page tabs, the spare places (up to 4) are filled
// with these pages, when this login may open them. ADD only: every tab shown before stays, in the same order;
// a bar with 4+ tabs is unchanged; nothing is hidden. UI only — the same setActivePage as the sidebar.
import { Package, ArrowDownToLine, Hourglass } from "lucide-react";

const SPARE = [{ id: "inventory", label: "Items", Icon: Package }, { id: "inward", label: "Inward", Icon: ArrowDownToLine }, { id: "pending", label: "Pending", Icon: Hourglass }];

export const withSpareTabs = (tabs, canOpen) => (tabs.length < 4 ? tabs.concat(SPARE.filter((t) => canOpen(t.id)).slice(0, 4 - tabs.length)) : tabs);
