/**
 * Fix queue 1203, packets Q4-27 + Q4-111 (second pass): the findings the first pass left open.
 *
 * FTU-0679 / FTU-1370: the gift card name search showed only "Ashley B." and an avatar, so two people with the same
 * first name and initial looked the same and real money could go to the wrong one. search_profiles_by_name now
 * returns the town and join date (migration 20261204070904, PGlite proof giftRecipientSearchShowsTown.pglite.mjs),
 * each result and the picked chip show "Lafayette · joined Oct 2026", and the chip asks the sender to check.
 * FTU-0119: come-back notes in Spanish for a member who chose Spanish (words here; sender in q4-27-emails.edge).
 * FTU-1022 / FTU-1503: the price-alert email's button no longer promises a list that lives on another device.
 *
 * @mutate src/pages/profile/giftCards/RecipientPicker.tsx |   if (r.town) parts.push(r.town); |   if (false) parts.push(r.town);
 * @mutate src/pages/profile/giftCards/RecipientPicker.tsx |                           {recipientMeta(r) && ( |                           {false && (
 * @mutate src/pages/profile/giftCards/RecipientPicker.tsx |       {selected && (\n        <p className="font-sans text-ds-11 mt-1.5" | {false && (\n        <p className="font-sans text-ds-11 mt-1.5"
 * @mutate supabase/functions/_shared/comeBackEmail.ts |   return lang === "es" ? COME_BACK_COPY_ES[step] : COME_BACK_COPY[step]; |   return COME_BACK_COPY[step];
 * @mutate supabase/functions/_shared/email-templates/giftPriceAlert.tsx |     <BrandButton href={`${appUrl}/gift-guides`} label={C.button} widthPx={220} />\n    <Text className="e-text" style={textStyle}>{C.plannerNote}</Text>\n  </BaseLayout>\n)\n\nexport const GiftReminderEmail | <BrandButton href={`${appUrl}/gift-guides/planner`} label={C.button} widthPx={220} />\n  </BaseLayout>\n)\n\nexport const GiftReminderEmail
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { RecipientPicker, type RecipientMatch } from "@/pages/profile/giftCards/RecipientPicker";
import { enAccount } from "@/lib/i18n/enAccount";
import { esAccount } from "@/lib/i18n/esAccount";
import { blankComments } from "@/test/helpers/blankNonCode";
import {
  COME_BACK_COPY,
  COME_BACK_COPY_ES,
  comeBackCopy,
  comeBackGreeting,
  comeBackLang,
} from "../../../supabase/functions/_shared/comeBackEmail";
import { PRICE_ALERT_COPY } from "../../../supabase/functions/_shared/giftPriceAlerts";

const rpcResult = { data: [] as RecipientMatch[], error: null as { message: string } | null };
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: vi.fn(() => Promise.resolve(rpcResult)) },
}));

const ROOT = resolve(__dirname, "../../..");
const read = (f: string) => readFileSync(join(ROOT, f), "utf8");

function Picker(props: Partial<React.ComponentProps<typeof RecipientPicker>> = {}) {
  return (
    <RecipientPicker
      selected={null}
      onSelect={vi.fn()}
      onClearSelected={vi.fn()}
      mode="search"
      onModeChange={vi.fn()}
      emailValue=""
      onEmailChange={vi.fn()}
      emailValid={false}
      isSelfGiftEmail={false}
      {...props}
    />
  );
}

const ASHLEY_1: RecipientMatch = { user_id: "u1", full_name: "Ashley B.", avatar_url: null, town: "Lafayette", member_since: "2026-10-05T15:00:00Z" };
const ASHLEY_2: RecipientMatch = { user_id: "u2", full_name: "Ashley B.", avatar_url: null, town: "New Orleans", member_since: "2026-03-10T15:00:00Z" };

describe("FTU-0679 / FTU-1370: the gift name search tells two Ashley B.s apart", () => {
  beforeEach(() => {
    rpcResult.data = [];
    rpcResult.error = null;
  });

  it("FTU-0679: each result shows the town and when they joined", async () => {
    rpcResult.data = [ASHLEY_1, ASHLEY_2];
    render(<Picker />);
    fireEvent.change(screen.getByLabelText("Recipient — name or email"), { target: { value: "Ashley" } });
    await waitFor(() => expect(screen.getByText("Lafayette · joined Oct 2026")).toBeInTheDocument(), { timeout: 2000 });
    expect(screen.getByText("New Orleans · joined Mar 2026")).toBeInTheDocument();
  });

  it("FTU-0679: a result with no town or date shows just the name (no empty line)", async () => {
    rpcResult.data = [{ user_id: "u3", full_name: "Jo K.", avatar_url: null, town: null, member_since: null }];
    const { container } = render(<Picker />);
    fireEvent.change(screen.getByLabelText("Recipient — name or email"), { target: { value: "Jo K" } });
    await waitFor(() => expect(screen.getByText("Jo K.")).toBeInTheDocument(), { timeout: 2000 });
    expect(container.querySelector("[data-gift-recipient-meta]")).toBeNull();
  });

  it("FTU-1370: the picked person's chip shows the town and asks the sender to check", () => {
    const { container } = render(<Picker selected={ASHLEY_1} />);
    expect(container.querySelector("[data-gift-recipient-meta]")?.textContent).toBe("Lafayette · joined Oct 2026");
    expect(container.querySelector("[data-gift-check-person]")?.textContent).toBe("Check it's the right person before you pay.");
  });

  it("FTU-0679: the new words are in English and Spanish", () => {
    const en = enAccount as Record<string, string>;
    const es = esAccount as Record<string, string>;
    for (const k of ["gc.rp.joined", "gc.rp.checkPerson"]) {
      expect(en[k], k).toBeTruthy();
      expect(es[k], k).toBeTruthy();
      expect(es[k], k).not.toBe(en[k]);
    }
  });

  it("FTU-0679: the search reads the town and join date from the newest migration", () => {
    const sql = read("supabase/migrations/20261204070904_gift_recipient_search_shows_town.sql");
    expect(sql).toMatch(/RETURNS TABLE\(user_id uuid, full_name text, avatar_url text, town text, member_since timestamptz\)/);
    expect(sql).toMatch(/display_name_for_viewer\(p\.full_name, p\.user_id\)/);
  });
});

describe("FTU-0119: come-back notes in Spanish", () => {
  it("FTU-0119: a Spanish member gets Spanish words for both notes; anyone else English", () => {
    expect(comeBackLang("es")).toBe("es");
    expect(comeBackLang(null)).toBe("en");
    expect(comeBackLang("en")).toBe("en");
    expect(comeBackCopy(1, "es").subject).toBe("¿Te ayudo a empezar?");
    expect(comeBackCopy(2, "es")).toBe(COME_BACK_COPY_ES[2]);
    expect(comeBackCopy(1, "en")).toBe(COME_BACK_COPY[1]);
    expect(comeBackGreeting("Ana Pérez", "es")).toBe("Hola Ana,");
    expect(comeBackGreeting(null, "es")).toBe("Hola,");
    expect(comeBackGreeting("Pat Smith")).toBe("Hi Pat,");
  });

  it("FTU-0119: the Spanish copy follows the copy rules (no em dash, no exclamation mark, same shape as English)", () => {
    for (const step of [1, 2] as const) {
      const es = COME_BACK_COPY_ES[step];
      const en = COME_BACK_COPY[step];
      const words = [es.subject, es.preheader, ...es.intro, ...es.bullets.flat(), es.button, es.closing].join("\n");
      expect(words).not.toMatch(/—|!/);
      expect(es.bullets.length).toBe(en.bullets.length);
      expect(es.intro.length).toBe(en.intro.length);
    }
  });

  it("FTU-0119: the template passes the language to the layout and footer", () => {
    const tpl = blankComments(read("supabase/functions/_shared/email-templates/comeBack.tsx"));
    expect(tpl).toMatch(/const copy = comeBackCopy\(step, lang\)/);
    expect(tpl).toMatch(/<BaseLayout\s+lang=\{lang\}/);
    expect(tpl).toMatch(/comeBackGreeting\(fullName, lang\)/);
  });
});

describe("FTU-1022 / FTU-1503: the price-alert email button", () => {
  it("FTU-1022: both emails open the gift guides, not a planner that may be empty on this device", () => {
    const tpl = blankComments(read("supabase/functions/_shared/email-templates/giftPriceAlert.tsx"));
    expect(tpl).not.toMatch(/gift-guides\/planner/);
    expect(tpl.match(/<BrandButton href=\{`\$\{appUrl\}\/gift-guides`\} label=\{C\.button\}/g)?.length).toBe(2);
    expect(tpl.match(/\{C\.plannerNote\}/g)?.length).toBe(2);
    expect(PRICE_ALERT_COPY.button).toBe("Open the gift guides");
    expect(PRICE_ALERT_COPY.plannerNote).toBe("Your gift list is saved on the phone or computer where you made it.");
  });
});
