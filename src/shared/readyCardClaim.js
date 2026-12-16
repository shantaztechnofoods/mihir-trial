// 2026-12-16 (owner, ideas 1/2/4/5 from the power-5 video) — the "Machine Ready"
// card. When THIS user accepts a machine into the final stage Ready, Machine
// Tracker shows one Ready card instead of two overlapping toasts. Machine
// Tracker claims the machine id here before the accept is saved, and the app
// shell's "🎉 Machine Ready" toast skips a claimed id. Read-only, in memory only.
const claimed = new Set();

export function claimReadyCard(machineId) {
  if (machineId != null && machineId !== "") claimed.add(String(machineId));
}

export function isReadyCardClaimed(machineId) {
  return machineId != null && claimed.has(String(machineId));
}

// The accept failed: forget the claim so a later Ready of this machine (by
// anyone) still gets the shell toast.
export function releaseReadyCard(machineId) {
  if (machineId != null) claimed.delete(String(machineId));
}
