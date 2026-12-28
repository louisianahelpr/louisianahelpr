import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Banknote } from "lucide-react";
import { usePayoutSetupPaused } from "@/hooks/usePayoutSetupPaused";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enMoneyPages";

function connectParam(searchParams: URLSearchParams): "success" | "refresh" | null {
  const v = searchParams.get("connect");
  return v === "success" || v === "refresh" ? v : null;
}

/**
 * The one-shot "back from Stripe" line at the top of You › Money (FTU-0670 / DEC-291).
 *
 * stripe-connect now tags every Account Link: Stripe sends the member back with ?connect=success when they finish and
 * ?connect=refresh when the link expired or Stripe needs more. This reads it once, says what happened, and strips the
 * param so a reload does not repeat it. It sits above the tiles: it lived inside PaymentTab, which is at the bottom of
 * the Earned half once a bank is on file, so the line was out of sight.
 */
export function ConnectReturnBanner() {
  const { t } = useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();
  // Read whenever it arrives (IPH-02): in the app Money is still open under Stripe's page, so the param comes to a
  // page that is already mounted. Kept after it leaves the address, until the next return says something else.
  const arrived = connectParam(searchParams);
  const [connectReturn, setConnectReturn] = useState(arrived);
  if (arrived && arrived !== connectReturn) setConnectReturn(arrived);
  // After the first paint: react-router ignores a navigate during render, so the param used to stay on the URL.
  const hasParam = searchParams.has("connect");
  useEffect(() => {
    if (!connectReturn || !hasParam) return;
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete("connect");
      return next;
    }, { replace: true });
  }, [connectReturn, hasParam, setSearchParams]);
  // While payout setup is paused (owner 2026-10-23) the "tap to finish" line is not shown: the form shows the paused notice.
  const setupPaused = usePayoutSetupPaused();
  if (!(connectReturn === "success" || (!!connectReturn && !setupPaused))) return null;
  return (
    <div
      className="flex items-start gap-3 px-4 py-3 rounded-2xl"
      style={{ background: "hsl(var(--bark) / 0.06)", border: "1px solid hsl(var(--bark) / 0.16)" }}
      role="status"
      data-connect-return={connectReturn}
    >
      <Banknote className="w-5 h-5 shrink-0 mt-0.5" style={{ color: "hsl(var(--bark))" }} aria-hidden />
      <p className="text-ds-13 leading-snug" style={{ color: "hsl(var(--ink-deep))" }}>
        {connectReturn === "success" ? t("mny.back.success") : t("mny.back.refresh")}
      </p>
    </div>
  );
}
