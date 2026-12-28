import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { ToggleChip } from "@/components/ui/ToggleChip";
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

const dollars = (c: GiftCardRow) => `$${formatPriceExact(Number(c.amount))}`;

/**
 * FTU-1342 (fix queue 12-03 Q3-20): a gift recipient, often brand new, landed on the "send a gift card" form with
 * their own gift below it and nothing saying what the money is for. This is the first thing they see now: how much
 * they have, what it pays for, and the two ways to use it.
 *
 * PRO-09 (audit 12-27): one card pays for one job or order, so several cards are never added up into one figure. The
 * member picks which one goes to the job; the biggest is picked to start with.
 */
export function ReceivedGiftHero({ cards }: { cards: GiftCardRow[] }) {
  const navigate = useNavigate();
  // Q1586(c): "Hire help with it" opens the /post-job form, so it greys out under 18 like every Post a job entry.
  const { gate: ageGate, gatedProps: ageGatedProps } = useAgeGate();
  const [pickedId, setPickedId] = useState<string | null>(null);
  if (cards.length === 0) return null;
  const biggestFirst = [...cards].sort((a, b) => Number(b.amount) - Number(a.amount));
  const picked = biggestFirst.find((c) => c.id === pickedId) ?? biggestFirst[0];
  const amount = dollars(picked);
  return (
    <div className="rounded-[20px] border border-border bg-card p-5 mb-4 space-y-3" data-gift-hero="">
      <p className="font-sans font-bold text-ds-20 leading-snug text-foreground">
        {cards.length === 1
          ? wordInLang("gc.heroHave", `You have ${amount} to spend on Louisiana Helpr`, { amount })
          : wordInLang("gc.heroHaveMany", `You have ${cards.length} gift cards to spend on Louisiana Helpr`, { n: cards.length })}
      </p>
      <p className="font-sans text-ds-14 leading-relaxed text-muted-foreground">
        {wordInLang("gc.heroUse", "Use it to hire a local person for a task, or to buy something on Declutter, our local garage sale.")}
      </p>
      {cards.length > 1 && (
        <div className="space-y-2">
          <p className="font-sans text-ds-14 leading-relaxed text-foreground" data-gift-hero-one="">
            {wordInLang("gc.heroOnePer", "You can use one card per job or order. Pick the one to use now:")}
          </p>
          <div role="group" aria-label={wordInLang("gc.heroPick", "Pick a gift card")} className="flex flex-wrap gap-2">
            {biggestFirst.map((c) => (
              <ToggleChip key={c.id} pressed={c.id === picked.id} onClick={() => setPickedId(c.id)}>{dollars(c)}</ToggleChip>
            ))}
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-2.5">
        <Button variant="outline" className="rounded-full font-sans font-bold" onClick={() => navigate("/declutter")} data-gift-hero-shop="">
          {wordInLang("gc.heroShop", "Shop Declutter")}
        </Button>
        <Button
          className="rounded-full font-sans font-bold"
          onClick={ageGate("post", () => navigate(`/post-job?gift_card=${picked.id}`))}
          {...ageGatedProps("post")}
          data-gift-hero-hire=""
        >
          {wordInLang("gc.heroHire", "Hire help with it")}
        </Button>
      </div>
    </div>
  );
}
