/**
 * FTU-1561: "How does Louisiana Helpr hold my payment?" is the poster's question, but it ended "you're paid 3 days
 * after...", which is the Helpr. It now says the Helpr is paid, so "you" stays the poster (Spanish too).
 *
 * @mutate src/pages/info/helpCenter/helpCenterContent.ts | until you approve the work. The Helpr is paid ${STANDARD_PAYOUT_PHRASE}. | until you approve the work, and you're paid ${STANDARD_PAYOUT_PHRASE}.
 */
import { describe, expect, it } from "vitest";
import { FAQ_SECTIONS } from "@/pages/info/helpCenter/helpCenterContent";
import { FAQ_SECTIONS_ES } from "@/pages/info/helpCenter/helpCenterContentEs";
import { STANDARD_PAYOUT_PHRASE } from "../../supabase/functions/_shared/escrowTiming";

describe("FTU-1561: the hold answer names who is paid", () => {
  it("English", () => {
    const a = FAQ_SECTIONS.flatMap((s) => s.items).find((i) => i.q === "How does Louisiana Helpr hold my payment?")!.a;
    expect(a).toContain(`The Helpr is paid ${STANDARD_PAYOUT_PHRASE}`);
    expect(a).not.toMatch(/you're paid/);
  });
  it("Spanish", () => {
    const a = FAQ_SECTIONS_ES.flatMap((s) => s.items).find((i) => i.q === "¿Cómo retiene Louisiana Helpr mi pago?")!.a;
    expect(a).toContain("Al Helpr se le paga");
    expect(a).not.toContain("a usted se le paga");
  });
});
