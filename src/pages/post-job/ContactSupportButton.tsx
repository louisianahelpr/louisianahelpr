import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { hapticLight } from "@/lib/haptics";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enChatParts";
import { wordInLang } from "@/lib/i18n/inLang";

/**
 * /payment-success's "Contact support" (moved out of PaymentSuccess.tsx unchanged to keep that file under the
 * component size ratchet, jobs audit 11-21; the same move as GoToDashboardButton).
 * V-294 (visual audit 12-3): when money might be stuck a green text link reassured no one. It is an outlined button
 * now, with the same reply promise the safety sheet and Help make (cp.sosReplyPromise / SUPPORT_REPLY_PROMISE).
 */
export function ContactSupportButton() {
  const navigate = useNavigate();
  const { t } = useLanguage();
  return (
    <div className="space-y-1.5" data-contact-support="">
      <Button
        variant="outline"
        onClick={() => {
          void hapticLight();
          navigate("/support");
        }}
        className="w-full rounded-full"
      >
        {wordInLang("pd.b.support", "Contact support")}
      </Button>
      <p className="text-center font-sans text-ds-13" style={{ color: "hsl(var(--olivewood))" }} data-support-reply-promise="">
        {t("cp.sosReplyPromise")}
      </p>
    </div>
  );
}
