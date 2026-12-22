/**
 * FTU-1353: the gift card form links the Gift cards row of the Terms and says what an unclaimed gift does.
 * FTU-1387: a "Happy holidays" occasion, whose look reaches the recipient's email too.
 *
 * @mutate src/pages/info/legal/TermsSection.tsx | title="Gift cards" anchorId={GIFT_CARDS_ROW_ANCHOR} | title="Gift cards"
 * @mutate supabase/functions/_shared/giftEmailBand.ts |   holidays_evergreen: '🎄',\n |
 */
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TermsContent } from "@/pages/info/legal/TermsSection";
import { GIFT_CARDS_ROW_ANCHOR } from "@/pages/profile/giftCards/constants";
import { GIFT_OCCASIONS } from "@/pages/profile/giftCards/giftCardDesigns";
import { giftEmailBand } from "../../../supabase/functions/_shared/giftEmailBand";

afterEach(() => {
  cleanup();
  window.location.hash = "";
});

describe("gift card terms and the holiday occasion", () => {
  it("the form's link opens the Gift cards row of the Terms", () => {
    const form = readFileSync(resolve(__dirname, "../../pages/profile/GiftCard.tsx"), "utf8");
    expect(form).toContain("to={`/legal?tab=terms#${GIFT_CARDS_ROW_ANCHOR}`}");
    expect(form).toContain('wordInLang("gc.unclaimed"');
    window.location.hash = `#${GIFT_CARDS_ROW_ANCHOR}`;
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}><MemoryRouter><TermsContent /></MemoryRouter></QueryClientProvider>,
    );
    const row = container.querySelector(`#${GIFT_CARDS_ROW_ANCHOR}`);
    expect(row?.textContent).toContain("Gift cards never expire.");
  });

  it("Happy holidays is offered, and every occasion's label and motif match in the email", () => {
    expect(GIFT_OCCASIONS.find((o) => o.id === "holidays")?.label).toBe("Happy holidays");
    expect(GIFT_OCCASIONS.length).toBeGreaterThan(6);
    for (const o of GIFT_OCCASIONS) {
      for (const d of o.designs) {
        expect(giftEmailBand(o.id, d.id), d.id).toMatchObject({ label: o.label, motif: d.motif });
      }
    }
  });
});
