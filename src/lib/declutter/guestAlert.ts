/** DBR-10: a guest's "Get an alert when one is listed": sign-up, which says why, then back to the same
 * search with ?alert=1, where Browse opens the Save sheet filled in (one tap saves it; nothing is saved without it). The way
 * back is kept in this browser (rememberSignupRedirect), so the sign-up words say to confirm the email in it. */
export const ALERT_REASON = "alert";
export const ALERT_PARAM = "alert";

/** `search`: Browse's own params for what is on screen. `near`: where the miles were counted from, when a distance is on. */
export function guestAlertHref(search: URLSearchParams, near: { lat: number; lng: number } | null): string {
  const back = new URLSearchParams(search);
  back.set(ALERT_PARAM, "1");
  if (near && back.has("mi")) back.set("near", `${near.lat.toFixed(2)},${near.lng.toFixed(2)}`);
  return `/signup?reason=${ALERT_REASON}&redirect=${encodeURIComponent(`/declutter?${back.toString()}`)}`;
}
