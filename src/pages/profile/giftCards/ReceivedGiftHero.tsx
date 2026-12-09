import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useAgeGate } from "@/hooks/useAgeGate";
import { formatPriceExact } from "@/lib/format";
import { wordInLang } from "@/lib/i18n/inLang";
import type { GiftCardRow } from "./types";

/**
 * The gift cards the viewer can spend right now, by the same four checks CreditCard's "Use this gift" button makes
 * (and redeem_gift_card enforces): bound to this account, paid for, still live (sent / available), not past a date.
 */
export function spendableGifts(rows: GiftCardRow[], userId: string | null): GiftCardRow[] {
  if (!userId) return [];
  const now = Date.now();
  return rows.filter((c) => {
    const exp = c.expires_at ? new Date(c.expires_at).getTime() : null;
    const expired = exp !== null && !isNaN(exp) && exp < now;
    return c.recipient_id === userId && c.payment_status === "paid" && (c.status === "sent" || c.status === "available") && !expired && Number(c.amount) > 0;
  });
}

/**
 * FTU-1342 (fix queue 12-03 Q3-20): a gift recipient, often brand new, landed on the "send a gift card" form with
 * their own gift below it and nothing saying what the money is for. This is the first thing they see now: how much
 * they have, what it pays for, and the two ways to use it.
 */
export function ReceivedGiftHero({ cards }: { cards: GiftCardRow[] }) {
  const navigate = useNavigate();
  // Q1586(c): "Hire help with it" opens the /post-job form, so it greys out under 18 like every Post a job entry.
  const { gate: ageGate, gatedProps: ageGatedProps } = useAgeGate();
  if (cards.length === 0) return null;
  const total = cards.reduce((n, c) => n + Number(c.amount), 0);
  const amount = `$${formatPriceExact(total)}`;
  return (
    <div className="rounded-[20px] border border-border bg-card p-5 mb-4 space-y-3" data-gift-hero="">
      <p className="font-sans font-bold text-ds-20 leading-snug text-foreground">
        {wordInLang("gc.heroHave", `You have ${amount} to spend on Louisiana Helpr`, { amount })}
      </p>
      <p className="font-sans text-ds-14 leading-relaxed text-muted-foreground">
        {wordInLang("gc.heroUse", "Use it to hire a local person for a task, or to buy something on Declutter, our local garage sale.")}
      </p>
      <div className="flex flex-wrap gap-2.5">
        <Button variant="outline" className="rounded-full font-sans font-bold" onClick={() => navigate("/declutter")} data-gift-hero-shop="">
          {wordInLang("gc.heroShop", "Shop Declutter")}
        </Button>
        <Button
          className="rounded-full font-sans font-bold"
          onClick={ageGate("post", () => navigate(`/post-job?gift_card=${cards[0].id}`))}
          {...ageGatedProps("post")}
          data-gift-hero-hire=""
        >
          {wordInLang("gc.heroHire", "Hire help with it")}
        </Button>
      </div>
    </div>
  );
}
