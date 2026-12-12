import { useEffect, useState } from "react";
import type { MsgKey } from "@/lib/i18n/en";
import { supabase } from "@/integrations/supabase/client";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { functionErrorBody } from "@/lib/supabaseResult";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enMoneyPages";
import { toast } from "sonner";
import { formatCents } from "./earningsTabHelpers";

/** send-to-bank's quote, in cents. */
interface Quote {
  gross_cents: number;
  fee_cents: number;
  net_cents: number;
  sendable: boolean;
  reason: "ok" | "nothing_to_send" | "too_small";
}

/** The member's words for each refusal code (the server's English is the fallback). */
const REFUSAL_KEYS: Record<string, MsgKey> = {
  balance_changed: "mny.bt.changed",
  already_sending: "mny.bt.already",
  fee_unresolved: "mny.bt.feeBack",
  too_small: "mny.bt.tooSmall",
  nothing_to_send: "mny.bt.nothing",
};

/**
 * OWN-8 (owner 2026-12-11): send the balance to the bank now. Shows, before the
 * member confirms, what is in the balance, the fee ($2.25 under $100, none at
 * $100 or more) and exactly what reaches the bank. The server works the fee out
 * again from the live balance and refuses if it changed since this quote.
 */
function SendToBankDialog({ open, onOpenChange, onSent }: { open: boolean; onOpenChange: (o: boolean) => void; onSent: (sentCents?: number) => void }) {
  const { t } = useLanguage();
  const [quote, setQuote] = useState<Quote | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setQuote(null);
    setLoadFailed(false);
    void supabase.functions.invoke("send-to-bank", { body: { action: "quote" } }).then(({ data, error }) => {
      if (!live) return;
      if (error || !data || typeof (data as Quote).gross_cents !== "number") setLoadFailed(true);
      else setQuote(data as Quote);
    });
    return () => { live = false; };
  }, [open]);

  const send = async () => {
    if (!quote?.sendable || sending) return;
    setSending(true);
    const { data, error } = await supabase.functions.invoke("send-to-bank", { body: { action: "send", gross_cents: quote.gross_cents } });
    setSending(false);
    if (error || !(data as { sent?: boolean } | null)?.sent) {
      const body = await functionErrorBody(error);
      const key = typeof body?.code === "string" ? REFUSAL_KEYS[body.code] : undefined;
      toast.error(key ? t(key) : (typeof body?.error === "string" ? body.error : t("mny.bt.failed")));
      onOpenChange(false);
      onSent();
      return;
    }
    // Said on the wallet card itself (WalletCard's data-wallet-bank-sent line): a success toast is a no-op app-wide
    // (src/lib/toastPolicy.ts), so the member would see nothing.
    onOpenChange(false);
    onSent(quote.net_cents);
  };

  const free = quote ? quote.fee_cents === 0 : false;
  const sendLabel = sending ? t("mny.bt.sending") : quote?.sendable ? t("mny.bt.confirm", { amount: formatCents(quote.net_cents) }) : t("mny.bt.send");
  return (
    <BrandConfirmDialog
      open={open}
      onOpenChange={(next) => { if (!sending) onOpenChange(next); }}
      title={t("mny.bt.title")}
      description={t("mny.bt.rule")}
      primaryLabel={sendLabel}
      primaryDisabled={!quote?.sendable || sending}
      primaryHaptic="success"
      onPrimary={(e) => { e.preventDefault(); void send(); }}
      secondaryLabel={t("mny.bt.notNow")}
    >
      {loadFailed ? (
        <p className="text-ds-13" data-send-to-bank="load-failed">{t("mny.bt.loadFail")}</p>
      ) : !quote ? (
        <p className="text-ds-13" data-send-to-bank="loading" aria-live="polite">{t("mny.bt.loading")}</p>
      ) : !quote.sendable ? (
        <p className="text-ds-13" data-send-to-bank="not-sendable">{t(quote.reason === "too_small" ? "mny.bt.tooSmall" : "mny.bt.nothing")}</p>
      ) : (
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-ds-14 tabular-nums" data-send-to-bank="quote">
          <dt>{t("mny.bt.balance")}</dt>
          <dd className="text-right">{formatCents(quote.gross_cents)}</dd>
          <dt>{t("mny.bt.feeLabel")}</dt>
          <dd className="text-right" data-send-to-bank-fee="">{free ? t("mny.bt.free") : `−${formatCents(quote.fee_cents)}`}</dd>
          <dt className="font-semibold">{t("mny.bt.youGet")}</dt>
          <dd className="text-right font-semibold" data-send-to-bank-net="">{formatCents(quote.net_cents)}</dd>
          <dd className="col-span-2 mt-1 text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>{t("mny.bt.arrives")}</dd>
        </dl>
      )}
    </BrandConfirmDialog>
  );
}
export default SendToBankDialog;
