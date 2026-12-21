// src/modules/machine-tracker/usePhoneWidth.js — 2026-12-21 (owner 18:21, sweep item 6). True while the window is a
// phone width (<= 767 px, the same line as the phone CSS). The Active Build card's "Details" toggle is rendered only
// then, so a laptop card has no extra (hidden) button. Display only.
import { useEffect, useState } from "react";

export const PHONE_QUERY = "(max-width: 767px)";
const matches = () => { try { return typeof window !== "undefined" && !!window.matchMedia && window.matchMedia(PHONE_QUERY).matches; } catch { return false; } };

export function usePhoneWidth() {
  const [phone, setPhone] = useState(matches);
  useEffect(() => {
    let mq = null;
    try { mq = window.matchMedia(PHONE_QUERY); } catch { return undefined; }
    const on = () => setPhone(mq.matches);
    on();
    if (mq.addEventListener) mq.addEventListener("change", on); else if (mq.addListener) mq.addListener(on);
    return () => { if (mq.removeEventListener) mq.removeEventListener("change", on); else if (mq.removeListener) mq.removeListener(on); };
  }, []);
  return phone;
}
