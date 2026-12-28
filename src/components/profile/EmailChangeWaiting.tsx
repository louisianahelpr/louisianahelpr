/**
 * AUD31-70 (Account leftovers): an address change waits for the member to confirm it from both inboxes. Supabase
 * keeps that address on the auth user as `new_email` until then; the Security tab's email row says so (the tab's own
 * auth read, same query key as the two-step card: no extra round trip). `sentTo` covers the moment between a send and
 * that read coming back. Moved out of SecurityTab.tsx to keep it under the 600-line component limit.
 * Guard: src/components/profile/securityTabEmailChange.test.tsx.
 */
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { getPublicSiteUrl } from "@/lib/authRedirects";
import { confirmConsequential } from "@/lib/toastPolicy";
import { userFacingError } from "@/lib/userFacingError";
import "@/lib/i18n/enAccount";
import { t } from "@/lib/i18n/language";
import type { User } from "@supabase/supabase-js";
import { SECURITY_AUTH_USER_KEY, readSecurityAuthUser } from "@/components/profile/securityAuthUser";

/** The address a change is waiting on: the one just sent to, else Supabase's new_email, else null. */
export function usePendingEmail(sentTo: string | null): string | null {
  const pendingEmail = useQuery<User, Error, string | null>({
    queryKey: SECURITY_AUTH_USER_KEY,
    queryFn: readSecurityAuthUser,
    select: (u) => u.new_email ?? null,
    staleTime: 30_000,
    meta: { persist: false },
  }).data;
  return sentTo ?? pendingEmail ?? null;
}

/** How long "Send again" stays off after a send, so a worried tap can't flood the new inbox. */
export const EMAIL_RESEND_COOLDOWN_MS = 60_000;

/**
 * "To switch to <new>, tap the link we sent to both emails" under the current address, while a different address waits.
 * FTU-0623 / FTU-1425: a "Send again" link under it repeats the change request for the same address (the card's
 * Change link already covers a different one), then rests for EMAIL_RESEND_COOLDOWN_MS.
 */
export function EmailWaitingLine({ waitingFor, email }: { waitingFor: string | null; email: string | null | undefined }) {
  const [sending, setSending] = useState(false);
  const [resting, setResting] = useState(false);
  useEffect(() => {
    if (!resting) return;
    const id = setTimeout(() => setResting(false), EMAIL_RESEND_COOLDOWN_MS);
    return () => clearTimeout(id);
  }, [resting]);
  if (!waitingFor || waitingFor.toLowerCase() === (email ?? "").toLowerCase()) return null;
  const sendAgain = async () => {
    if (sending || resting) return;
    setSending(true);
    const { error } = await supabase.auth.updateUser({ email: waitingFor }, { emailRedirectTo: getPublicSiteUrl() });
    setSending(false);
    if (error) {
      toast.error(userFacingError(error, t("sec.saveFailed")));
      return;
    }
    setResting(true);
    confirmConsequential(t(email ? "sec.checkInbox" : "sec.checkInboxFirst", { email: waitingFor }));
  };
  return (
    <>
      <p data-email-waiting="" className="text-ds-11 font-sans mt-0.5 [overflow-wrap:anywhere]" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
        {t(email ? "sec.waiting" : "sec.waitingFirst", { email: waitingFor })}
      </p>
      <Button
        size="sm"
        variant="link"
        data-email-send-again=""
        className="h-auto px-0 text-ds-12 font-semibold text-[hsl(var(--bark))]"
        disabled={sending || resting}
        onClick={() => void sendAgain()}
      >
        {t("sec.sendAgain")}
      </Button>
    </>
  );
}
