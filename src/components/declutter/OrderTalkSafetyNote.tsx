/**
 * VD2 item 4 (owner 12-12 "Build all 17"): the Declutter order chat had no safety line above its box; the Messages
 * thread has one you can close (ChatView, data-off-platform-note). This is the same reminder: same look, same
 * per-user dismissal helpers (chatRulesBanner.ts) and the same "Dismiss safety reminder" button, with Declutter words
 * (the seller is paid 24 hours after the handover; a problem is reported from the order). Its own key, so closing the
 * job chat's reminder does not hide this one. Guard: src/test/vd2Items1to5.test.tsx.
 */
import { useEffect, useState } from "react";
import { AlertTriangle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CHAT_RULES_DISMISSED_KEY, readBannerDismissed } from "@/components/messages/chatView/chatRulesBanner";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enMessages";
import "@/lib/i18n/enDeclVd2";

export function orderTalkSafetyKey(userId: string | null | undefined): string | null {
  return userId ? `${CHAT_RULES_DISMISSED_KEY}:declutter-order:${userId}` : null;
}

export function OrderTalkSafetyNote({ userId }: { userId: string | null | undefined }) {
  const { t } = useLanguage();
  const key = orderTalkSafetyKey(userId);
  const [dismissed, setDismissed] = useState(() => readBannerDismissed(key));
  useEffect(() => setDismissed(readBannerDismissed(key)), [key]);
  if (dismissed) return null;
  const dismiss = () => {
    setDismissed(true);
    if (!key) return;
    try {
      window.localStorage.setItem(key, "1");
    } catch {
      // Storage blocked (private window, quota): closed for this visit only, as the Messages reminder does.
    }
  };
  return (
    <div data-order-talk-safety="" className="relative flex w-full items-start gap-1.5 rounded-md border border-border bg-muted px-2.5 py-1.5 pr-11">
      <AlertTriangle className="mt-[3px] h-3 w-3 shrink-0 text-foreground" aria-hidden />
      <p className="text-ds-11 leading-snug text-foreground">{t("vd2.ot.safety")}</p>
      <Button type="button" variant="ghost" size="iconCompact" onClick={dismiss}
        className="ctl-exit absolute right-0 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
        aria-label={t("msg.dismissSafety")}
      >
        <X className="h-3 w-3" />
      </Button>
    </div>
  );
}
