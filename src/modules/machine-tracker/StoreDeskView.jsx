// src/modules/machine-tracker/StoreDeskView.jsx — Machine Tracker for a store login (owner 2026-12-31 10:16:
// "मशीन ट्रैकर के एक्सेस में ... डिपार्टमेंट पे क्लिक करके देख सकते हैं कितने कितने मशीन है ... कर कुछ नहीं सकता ...
// इफ कोई मशीन में उसको बात देना बाकी है तो उसको शो होना चाहिए"; 10:25 the Rack View with Fill Rack is the store's).
// Shown instead of "No department assigned" to a login that may issue a BOM and has no department and no
// production actions (isStoreDesk in MachinePage). VIEW ONLY: the "To give" list (with the existing Issue now)
// on top, then Work to complete and every department as a tile (StoreDeskMore.jsx); tap one to see its machines. No accept,
// finish, send, hold or stage button here. The Production Rack View (Fill Rack / Direct Production) shows below
// it, behind its own permissions. Counts use the same owner rule as the Factory line (ownerDeptResolver, rule 53).
import React from "react";
import { StoreToGive } from "../pending-stock/index.js";
// 2027-01-01 (owner 09:54): Work to complete + the department dashboard (tiles, machines, open jobs, Serials read-only,
// Add pending where allowed) live in StoreDeskMore.jsx, loaded together with this file (storeDeskLazy.jsx passes it
// as More); the machine grouping moved there (storeDeptBoard.js) with a Rack tile of its own.

export function StoreDeskView({ machineLog = [], handovers = [], jobs = [], items = {}, onIssue = null, canDo = () => false, onToast = () => {}, onOpenPending = null, users = [], onReceive = null, More = null, ...more }) {
  return (
    <div className="space-y-4" data-store-desk>
      <StoreToGive jobs={jobs} machines={machineLog} items={items} onIssue={onIssue} canDo={canDo} onToast={onToast} onOpenPending={onOpenPending} users={users} onReceive={onReceive} />
      {More && <More machineLog={machineLog} handovers={handovers} jobs={jobs} items={items} canDo={canDo} users={users} onIssue={onIssue} onReceive={onReceive} {...more} />}
    </div>
  );
}
