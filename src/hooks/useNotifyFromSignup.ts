import { useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { useAuthReady } from "@/hooks/useAuthReady";

/**
 * FTU-0149 (audit 12-03): "Notify me when work lands" sends a visitor to sign up and back to /jobs?notify=1
 * (NOTIFY_SIGNUP_URL). Here that promise is kept: once the member is signed in, the same handler the button runs
 * (useNotifyWhenWorkLands) runs once. It saves push_enabled + job_matches, shows the permission rationale (whose tap
 * is the gesture web push needs) and says how it went. Then `notify` leaves the URL, so a refresh doesn't ask again.
 * Keyed on useAuthReady's user, the same one the handler reads, so it can never bounce a member back to sign-up.
 */
export function useNotifyFromSignup(notify: () => Promise<void>): void {
  const [params, setParams] = useSearchParams();
  const { user } = useAuthReady();
  const asked = params.get("notify") === "1";
  const ran = useRef(false);
  useEffect(() => {
    if (!asked || !user || ran.current) return;
    ran.current = true;
    const next = new URLSearchParams(params);
    next.delete("notify");
    setParams(next, { replace: true });
    void notify();
  }, [asked, user, notify, params, setParams]);
}
