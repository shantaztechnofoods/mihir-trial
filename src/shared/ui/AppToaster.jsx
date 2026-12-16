// UI P0 (2026-11-05) — the ONE sonner <Toaster/> for the signed-in app.
// Mounted once in src/app/App.jsx through LazyAppToaster (./lazyUi.js), so sonner
// is never part of the login/entry download. Show toasts with ./toast.js.
// Toasts sit at the top, clear of the phone bottom tab bar and sheet actions.
// 2026-12-16 (Machine Tracker polish 2, review item 5): ONE toast lane — top-right on a laptop,
// full width on a phone, always just below the page header (--toast-lane-top, kept by
// ./toastLane.js), so a toast never covers the page title; the App and tracker toasts join the
// same lane (./toastLane.css). Still at the top, so still clear of the tab bar and sheet actions.
import { useEffect } from "react";
import { Toaster } from "sonner";
import { installToastLane } from "./toastLane.js";
import "./toastLane.css";

export default function AppToaster() {
  useEffect(() => installToastLane(), []);
  return (
    <Toaster
      position="top-right"
      closeButton
      duration={4000}
      visibleToasts={3}
      gap={8}
      offset={{ top: "var(--toast-lane-top, 16px)", right: 24 }}
      mobileOffset={{ top: "var(--toast-lane-top, 12px)", left: 12, right: 12 }}
      containerAriaLabel="Notifications"
      toastOptions={{ className: "wu-toast", style: { fontFamily: "var(--font-ui)", borderRadius: "var(--r-ctl)" } }}
    />
  );
}
