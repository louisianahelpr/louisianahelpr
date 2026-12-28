import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";

/** When to ask, after the page opens. The one real bounce on record came back 6 seconds after its sign-up. */
const ASK_AT_MS = [6_000, 15_000, 40_000, 120_000];

/**
 * HSU-11 (audit 12-27): did the confirmation email to this new account bounce? Answers only for an account made in the
 * last day, still unconfirmed, by the id sign-up just handed this browser (public.signup_email_bounced). A question that
 * fails leaves the page as it was.
 */
export function useSignupBounced(userId: string | undefined, email: string): boolean {
  const [bouncedEmail, setBouncedEmail] = useState<string | null>(null);
  useEffect(() => {
    if (!userId || !email) return;
    let done = false;
    const ask = async () => {
      if (done) return;
      const { data, error } = await supabase.rpc("signup_email_bounced", { p_user_id: userId });
      if (error) {
        done = true;
        // PGRST202: the page is live a few minutes before the function is.
        if (error.code !== "PGRST202") report(error, { severity: "warning", tags: { source: "useSignupBounced" } });
      } else if (data === true && !done) {
        done = true;
        setBouncedEmail(email);
      }
    };
    const timers = ASK_AT_MS.map((ms) => window.setTimeout(() => void ask(), ms));
    return () => {
      done = true;
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, [userId, email]);
  return bouncedEmail !== null && bouncedEmail === email;
}
