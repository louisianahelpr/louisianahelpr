/**
 * Fix queue 1203, packets Q4-27 + Q4-111 (app half): gift cards, the gift email, the sign-up subject.
 *
 * FTU-0680: the sender's list said "Ready to use" whether or not the recipient ever claimed the gift.
 * FTU-1350: the occasion and card design the sender picks never reached the recipient (email or received list).
 * FTU-0569 / FTU-1348: the gift email read like phishing ("Helpr credit", no word on what Louisiana Helpr is) and the
 *   gift was called "credit" in the email and notice but "Gift card" in the app.
 * FTU-0155: the sign-up confirmation subject (and reminder 1) did not name Louisiana Helpr.
 * V-348: the $25 / $50 / $75 amount buttons looked disabled (pale grey on grey).
 *
 * @mutate src/pages/profile/giftCards/CreditCard.tsx |           ? credit.recipient_id ? "sentClaimed" : "sentUnclaimed" |           ? credit.status
 * @mutate src/pages/profile/giftCards/CreditCard.tsx |   const picked = perspective === "received" ? storedGiftDesign(credit.occasion, credit.design_id) : null; |   const picked = null;
 * @mutate supabase/functions/_shared/giftCardEmail.ts | subject: `${donorSafe} sent you a ${amount} Louisiana Helpr gift card` | subject: `${donorSafe} sent you a ${amount} Helpr credit`
 * @mutate supabase/functions/_shared/email-templates/authEmailWords.ts |     signup: 'Confirm your email for Louisiana Helpr', // FTU-0155 |     signup: 'Confirm your email',
 * @mutate src/pages/profile/GiftCard.tsx |                                 border: "1.5px solid hsl(var(--bark))", |                                 border: "1px solid hsl(var(--bark) / 0.18)",
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { CreditCard } from "@/pages/profile/giftCards/CreditCard";
import type { GiftCardRow } from "@/pages/profile/giftCards/types";
import { GIFT_OCCASIONS, storedGiftDesign } from "@/pages/profile/giftCards/giftCardDesigns";
import { enAccount } from "@/lib/i18n/enAccount";
import { esAccount } from "@/lib/i18n/esAccount";
import { blankComments } from "@/test/helpers/blankNonCode";
import { noticeInSpanish } from "../../../supabase/functions/_shared/noticeEs";
import { AUTH_EMAIL_SUBJECTS } from "../../../supabase/functions/_shared/email-templates/authEmailWords";
import { giftEmailBand } from "../../../supabase/functions/_shared/giftEmailBand";

const ROOT = resolve(__dirname, "../../..");
const code = (rel: string) => blankComments(readFileSync(resolve(ROOT, rel), "utf8"));
const AI_TELLS = /—|seamless|effortless|elevate|unlock|empower|journey/i;

const gift = (over: Partial<GiftCardRow> = {}): GiftCardRow => ({
  id: "gc-1", donor_id: "donor-1", recipient_id: null, recipient_email: "friend@example.com",
  amount: 25, status: "sent", payment_status: "paid", message: null, category: null, parish: null,
  claim_token: "tok", job_id: null, expires_at: null, created_at: new Date().toISOString(), redeemed_at: null,
  donor: { full_name: "Paul Broussard" }, ...over,
});

describe("FTU-0680: the sender can tell whether a gift was claimed", () => {
  it("FTU-0680: an unclaimed gift reads 'Not claimed yet' on the sender's list", () => {
    render(<CreditCard credit={gift()} perspective="sent" currentUserId="donor-1" />);
    expect(screen.getByText("Not claimed yet")).toBeTruthy();
    expect(screen.queryByText("Ready to use")).toBeNull();
  });
  it("FTU-0680: a claimed, unspent gift reads 'Claimed'; a spent one 'Used'", () => {
    const { unmount } = render(<CreditCard credit={gift({ recipient_id: "friend-1" })} perspective="sent" />);
    expect(screen.getByText("Claimed")).toBeTruthy();
    unmount();
    render(<CreditCard credit={gift({ recipient_id: "friend-1", status: "redeemed" })} perspective="sent" />);
    expect(screen.getByText("Used")).toBeTruthy();
  });
  it("FTU-0680: the recipient's own view is unchanged", () => {
    render(<CreditCard credit={gift({ recipient_id: "me" })} perspective="received" currentUserId="me" onRedeem={vi.fn()} />);
    expect(screen.getByText("Ready to use")).toBeTruthy();
  });
  it("FTU-0680: only an unclaimed gift on the sender's list offers 'Send the email again'", () => {
    const onResend = vi.fn();
    const { unmount } = render(<CreditCard credit={gift()} perspective="sent" onResend={onResend} />);
    fireEvent.click(screen.getByRole("button", { name: "Send the email again" }));
    expect(onResend).toHaveBeenCalledWith("gc-1");
    unmount();
    render(<CreditCard credit={gift({ recipient_id: "friend-1" })} perspective="sent" onResend={onResend} />);
    expect(screen.queryByRole("button", { name: "Send the email again" })).toBeNull();
    expect(code("src/pages/profile/GiftCard.tsx")).toMatch(/perspective="sent"\s*onResend=\{resendGiftEmail\}/);
    expect(esAccount["gc.resend"]).toBeTruthy();
  });
  it("FTU-0680: both new pills have English and Spanish words", () => {
    expect(enAccount["gc.pill.sentUnclaimed"]).toBe("Not claimed yet");
    expect(enAccount["gc.pill.sentClaimed"]).toBe("Claimed");
    expect(esAccount["gc.pill.sentUnclaimed"]).toBeTruthy();
    expect(esAccount["gc.pill.sentClaimed"]).toBeTruthy();
  });
});

describe("FTU-1350: the card the sender picks reaches the recipient", () => {
  it("FTU-1350: a received gift with a stored design shows that card; one with none shows no made-up card", () => {
    const { unmount } = render(
      <CreditCard credit={gift({ recipient_id: "me", occasion: "birthday", design_id: "bday_confetti" })} perspective="received" currentUserId="me" />,
    );
    const card = screen.getByTestId("gift-card-preview");
    expect(card.textContent).toContain("🎉");
    expect(card.textContent).toContain("Birthday");
    unmount();
    render(<CreditCard credit={gift({ recipient_id: "me" })} perspective="received" currentUserId="me" />);
    expect(screen.queryByTestId("gift-card-preview")).toBeNull();
  });
  it("FTU-1350: the sender's own list does not repeat the card", () => {
    render(<CreditCard credit={gift({ occasion: "birthday", design_id: "bday_confetti" })} perspective="sent" />);
    expect(screen.queryByTestId("gift-card-preview")).toBeNull();
  });
  it("FTU-1350: every occasion and design has an email band, and the email draws it from the stored row", () => {
    expect(GIFT_OCCASIONS.length, "inventory floor").toBeGreaterThan(3);
    for (const o of GIFT_OCCASIONS) {
      for (const d of o.designs) {
        const band = giftEmailBand(o.id, d.id);
        expect(band?.label, `${o.id}/${d.id}`).toBe(o.label);
        expect(band?.motif, `${o.id}/${d.id}`).toBe(d.motif);
        expect(storedGiftDesign(o.id, d.id)?.design.id).toBe(d.id);
      }
    }
    expect(giftEmailBand(null, null)).toBeNull();
    expect(code("supabase/functions/_shared/email-templates/gift-card.tsx")).toMatch(/const band = giftEmailBand\(occasion, designId\)/);
    expect(code("supabase/functions/_shared/giftCardEmail.ts")).toMatch(/occasion: opts\.occasion \?\? null,\s*designId: opts\.designId \?\? null/);
    expect(code("supabase/functions/stripe-webhook/handlers/checkoutSessionCompleted.ts")).toMatch(
      /claimToken,\s*expiresAt,\s*occasion: giftOccasion,\s*designId: giftDesignId,/,
    );
  });
});

describe("FTU-0569 FTU-1348: one noun, the full name, and what Louisiana Helpr is", () => {
  it("FTU-0569 FTU-1348: subject, heading, body, button and footer say 'Louisiana Helpr gift card'", () => {
    const send = code("supabase/functions/_shared/giftCardEmail.ts");
    expect(send).toContain("subject: `${donorSafe} sent you a ${amount} Louisiana Helpr gift card`");
    const tpl = code("supabase/functions/_shared/email-templates/gift-card.tsx");
    expect(tpl).toContain("sent you a {amount} Louisiana Helpr gift card");
    expect(tpl).toContain("the Louisiana app for hiring local help");
    expect(tpl).toContain("New to Louisiana Helpr?");
    expect(tpl).toContain("label={`Claim your ${amount} gift card`}");
    expect(tpl).not.toMatch(/\bcredit\b/);
    expect(tpl).not.toMatch(AI_TELLS);
  });
  it("FTU-0569 FTU-1348: the in-app notice says gift card, with no '!', in English and Spanish", () => {
    const wh = code("supabase/functions/stripe-webhook/handlers/checkoutSessionCompleted.ts");
    expect(wh).toContain('title: "You received a Louisiana Helpr gift card",');
    expect(wh).not.toContain("You received a Helpr credit!");
    expect(noticeInSpanish("You received a Louisiana Helpr gift card")).toBe("Recibió una tarjeta de regalo de Louisiana Helpr");
    expect(noticeInSpanish("Paul B. sent you a $25.00 gift card to use on any job. Tap to claim it.")).toMatch(
      /^Paul B\. le envió una tarjeta de regalo de \$25\.00/,
    );
  });
  it("FTU-1348: the page intro calls it a gift card too", () => {
    expect(enAccount["gc.intro"]).toMatch(/^Send someone a gift card /);
    expect(esAccount["gc.intro"]).toMatch(/^Envíe una tarjeta de regalo /);
  });
});

describe("FTU-0155: the sign-up email names Louisiana Helpr", () => {
  it("FTU-0155: the confirm subject and reminder 1 say Louisiana Helpr, English and Spanish", () => {
    expect(AUTH_EMAIL_SUBJECTS.en.signup).toBe("Confirm your email for Louisiana Helpr");
    expect(AUTH_EMAIL_SUBJECTS.es.signup).toBe("Confirme su correo para Louisiana Helpr");
    expect(code("supabase/functions/_shared/confirmReminder.ts")).toContain(
      'subject: "Confirm your email to finish signing up for Louisiana Helpr",',
    );
  });
});

describe("V-348: the amount buttons look tappable", () => {
  it("V-348: an unpicked amount is a white card with a firm olive outline, not a grey field", () => {
    const src = code("src/pages/profile/GiftCard.tsx");
    const presets = src.slice(src.indexOf("AMOUNT_PRESETS.map"), src.indexOf("gift-custom-amount"));
    expect(presets.length, "inventory floor: found the preset buttons").toBeGreaterThan(200);
    expect(presets).toContain('background: "hsl(var(--card))"');
    expect(presets).toContain('border: "1.5px solid hsl(var(--bark))"');
    expect(presets).not.toContain("var(--surface-premium)");
  });
});
