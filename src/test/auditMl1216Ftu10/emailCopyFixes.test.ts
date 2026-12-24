/**
 * FTU-1480 / FTU-1481 (first-time user audit 12-3): the brand's sign-up confirmation email.
 *  - 1480: the picked day is a REQUEST ("Requested day(s)"), the reply is "Lexi will email you to confirm", and the
 *    post is "that day's post" (days are shared), keeping the guarded "run the entries and pick the winners.".
 *  - 1481: warm and thankful first, two short sentences instead of a numbered receipt, and a 25 Days header band
 *    (hunter green, antique gold rule, serif).
 * The template imports npm: specifiers (Deno), so it is read as text here, like sponsor25days.test.tsx.
 *
 * @mutate supabase/functions/_shared/email-templates/sponsor-25days.tsx | <Detail label="Day(s) you asked for"> | <Detail label="Your day(s)">
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const src = readFileSync("supabase/functions/_shared/email-templates/sponsor-25days.tsx", "utf8");
const conf = src.slice(src.indexOf("export const SponsorConfirmationEmail"), src.indexOf("export const SponsorAdminEmail"));

describe("FTU-1480: the confirmation never reads as a confirmed day", () => {
  it("labels the day as requested and says Lexi will confirm it", () => {
    expect(conf).toContain('<Detail label="Day(s) you asked for">');
    expect(conf).not.toContain('label="Your day(s)"');
    expect(conf).toContain("Lexi will email you to confirm your day and the prize details.");
    expect(conf).not.toMatch(/within 48 hours/);
  });

  it("calls the shared post 'that day's post' and keeps the guarded phrase", () => {
    expect(conf).toContain("write and publish that day's post");
    expect(conf).not.toMatch(/your post\b/);
    expect(conf).toContain("run the entries and pick the winners.");
  });
});

describe("FTU-1481: warm, and in the 25 Days look", () => {
  it("opens with a warm thank-you", () => {
    expect(conf.replace(/\s+/g, " ")).toContain("thank you so much for giving to Louisiana families this Christmas! It truly means a lot to us");
  });

  it("has no numbered receipt list", () => {
    expect(conf).not.toMatch(/['"\s]1\. /);
    expect(conf).not.toMatch(/\s2\. We design/);
  });

  it("wears the green and gold header band with a serif title", () => {
    expect(src).toMatch(/green: '#1f3a2b'/);
    expect(conf).toContain("<XmasBand />");
    expect(src).toMatch(/const XmasBand = \(\) => \([\s\S]*?Georgia[\s\S]*?25 Days of Louisiana Giveaways/);
  });
});

/**
 * FTU-1503 (audit 12-3): the price-alert emails' button opened /gift-guides/planner, which is empty on any device but
 * the one where a guest made it. The button now opens the guides, and a line says where the planner lives.
 */
describe("FTU-1503: the price-alert button never opens an empty planner", () => {
  const tpl = readFileSync("supabase/functions/_shared/email-templates/giftPriceAlert.tsx", "utf8");
  it("both emails link the guides, not the planner, and say where the planner is saved", async () => {
    const { PRICE_ALERT_COPY } = await import("../../../supabase/functions/_shared/giftPriceAlerts");
    expect(PRICE_ALERT_COPY.buttonPath).toBe("/gift-guides");
    expect(PRICE_ALERT_COPY.button).toBe("Open the gift guides");
    expect(PRICE_ALERT_COPY.plannerNote).toMatch(/saved on the phone or computer where you made it/);
    expect(tpl).not.toContain("/gift-guides/planner");
    expect(tpl.match(/href=\{`\$\{appUrl\}\$\{C\.buttonPath\}`\}/g)).toHaveLength(2);
    expect(tpl.match(/\{C\.plannerNote\}/g)).toHaveLength(2);
  });
});
