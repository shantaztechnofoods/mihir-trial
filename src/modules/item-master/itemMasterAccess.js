// 2027-01-01 (owner 09:57: "स्टोर वाले से ऑथोरिटी ले लो कि वो इंपोर्ट एक्सपोर्ट नहीं कर सकता है"):
// a store login — can issue BOMs, cannot approve purchases, cannot add items — does not get the
// Item Master Export / Import buttons. Every other login keeps them exactly as before.
export function isStoreLoginFor(canDo = () => false) {
  return !!canDo("outward", "bom") && !canDo("pipeline", "approve") && !canDo("inventory", "add");
}
export function itemMasterTransferAllowed(canDo = () => false) {
  return !isStoreLoginFor(canDo);
}
