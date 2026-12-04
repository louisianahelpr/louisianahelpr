/**
 * FTU-0680: the sender re-sends the claim email of a gift nobody has claimed yet (claim-gift-card,
 * action "resend": donor only, once an hour, same token and address).
 */
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { functionErrorMessage } from "@/lib/supabaseResult";
import { errorToast } from "@/lib/toast";
import { report } from "@/lib/errorLogger";
import { userFacingError } from "@/lib/userFacingError";
import { wordInLang } from "@/lib/i18n/inLang";

export function useResendGiftEmail() {
  const [resendingId, setResendingId] = useState<string | null>(null);

  const resend = useCallback(async (giftId: string) => {
    setResendingId(giftId);
    try {
      const { data, error } = await supabase.functions.invoke("claim-gift-card", {
        body: { action: "resend", gift_id: giftId },
      });
      if (error) {
        throw new Error(await functionErrorMessage(error, wordInLang("gc.resendFailedBody", "Couldn't send it right now. Please try again.")));
      }
      if (data?.error) throw new Error(data.error);
      if (!data?.ok) throw new Error(wordInLang("gc.resendFailedBody", "Couldn't send it right now. Please try again."));
      toast(wordInLang("gc.resent", "Email sent again"), {
        description: wordInLang("gc.resentBody", "We sent the claim link to the same address."),
      });
    } catch (e) {
      report(e, { tags: { source: "GiftCard.resend" } });
      errorToast(wordInLang("gc.resendFailed", "Couldn't send the email"), {
        description: userFacingError(e, wordInLang("gc.resendFailedBody", "Couldn't send it right now. Please try again.")),
      });
    } finally {
      setResendingId(null);
    }
  }, []);

  return { resend, resendingId };
}
