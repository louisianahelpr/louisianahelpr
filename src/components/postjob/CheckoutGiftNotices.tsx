/**
 * The checkout's gift card notices above the charges: the gift could not be applied (full price below), or it is still
 * being checked. Split out of CheckoutStep.tsx (a god component) on 2026-12-03.
 */
import { Loader2 } from "lucide-react";

export function CheckoutGiftNotices({ unavailable, loading }: { unavailable: boolean; loading: boolean }) {
  return (
    <>
      {/* A gift id came through the URL and we could not confirm it —
          missing, not this account's, unfunded, expired, or already
          spent. The numbers below are therefore FULL PRICE, and the
          poster has to be told that before they read them. Silently
          quoting full price is how "I clicked to use my gift card and
          the money doesn't transfer" happens; silently quoting $0 would
          be worse, because the charge would not match. */}
      {unavailable && (
        <div
          className="rounded-ds-md px-3 py-2 text-ds-12 leading-snug"
          style={{
            background: "hsl(var(--destructive) / 0.08)",
            color: "hsl(var(--destructive-ink))",
          }}
        >
          We couldn't apply your gift card to this job — it may already be
          used, expired, or sent to a different account. The total below is
          the full price. Check it on your{" "}
          <a href="/profile?tab=gift_card" className="underline font-semibold">
            gift cards
          </a>{" "}
          before you pay.
        </div>
      )}
      {loading && (
        <div className="flex items-center gap-2 text-ds-12 text-muted-foreground">
          <Loader2 className="w-3 h-3 animate-spin" aria-hidden />
          Checking your gift card…
        </div>
      )}
    </>
  );
}
