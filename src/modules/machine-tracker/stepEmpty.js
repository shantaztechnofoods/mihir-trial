// 2027-01-02 (owner 13:32, "koi button nahi chal raha ... kisi ko dikkat nahi honi chahiye"): the staff route
// steps (Rack · Accept · Work · Send) scroll to their list. A list with no machines is not drawn, so a tap on
// "0 Rack" / "0 Send" did nothing at all. The tap now says why, in plain words (keyed by the section name).
export const STEP_EMPTY = Object.freeze({
  "On the rack for you": "No machine is on the rack for you right now.",
  "To accept": "No machine is waiting for you to accept.",
  "In your department": "No machine is in your department right now.",
  "Sent on": "You have not sent any machine on yet.",
});
