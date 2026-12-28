/**
 * MON-02 (audit 2026-12-25): the paid Declutter bump is named wherever we say what we charge.
 *
 * THE BUG: a seller could pay $1 or $5 to bump a listing, while the Terms, Fees and Help never mentioned it and said
 * sellers pay nothing, and the bump screen did not say what happens to the time left when the item sells.
 *
 * The amounts come from one file (bumpPrices.ts), held here to what the database charges (declutter_bump_price_cents).
 * "Not refunded, not moved" is what the code does: declutter_bump_paid is the only writer of bumped_until, and nothing
 * pauses, moves or refunds it. If that ever changes, the last test fails and these words must change with it.
 *
 * @mutate src/lib/declutter/bumpPrices.ts |   { days: 7, cents: 500 }, |   { days: 7, cents: 600 },
 * @mutate src/pages/info/Fees.tsx |         <li className={INFO_CARD_ROW} data-fees-declutter-bump="">{t("fees.bump", BUMP_PRICES)}</li>\n |
 * @mutate src/components/declutter/BumpRow.tsx |         <p className="text-ds-13 text-muted-foreground" data-bump-terms="">{t("lp.bump.terms")}</p>\n |
 * @mutate src/pages/info/legal/TermsSection.tsx | a Declutter bump if the seller buys one,  |
 * @mutate supabase/migrations/20261228045504_paid_bump_starts_on_hold.sql | status IN ('live', 'reserved') | status = 'live'
 */
import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readdirSync } from "./helpers/trackedFiles";
import { blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { BUMP_CHOICES, BUMP_PRICE_WORDS, BUMP_PRICE_WORDS_ES } from "@/lib/declutter/bumpPrices";
import { FAQ_SECTIONS } from "@/pages/info/helpCenter/helpCenterContent";
import { FAQ_SECTIONS_ES } from "@/pages/info/helpCenter/helpCenterContentEs";
import { enListingParts } from "@/lib/i18n/enListingParts";
import { esListingParts } from "@/lib/i18n/esListingParts";

vi.mock("@/components/marketing/PublicHeaderPage", () => ({ PublicHeaderPage: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));

import Fees from "@/pages/info/Fees";

const ROOT = join(__dirname, "..", "..");
const MIG = join(ROOT, "supabase", "migrations");
const read = (f: string) => readFileSync(join(ROOT, f), "utf8");

describe("the Declutter bump is said where we say what we charge (MON-02)", () => {
  it("the prices we show are the prices the database charges", () => {
    const sql = effectiveDefs(MIG).get("declutter_bump_price_cents")!.stmt;
    const charged = Object.fromEntries([...sql.matchAll(/WHEN (\d+) THEN (\d+)/g)].map((m) => [m[1], Number(m[2])]));
    expect(charged).toEqual(Object.fromEntries(BUMP_CHOICES.map((c) => [String(c.days), c.cents])));
    expect(BUMP_PRICE_WORDS).toBe("$1 for 1 day or $5 for 7 days");
    expect(BUMP_PRICE_WORDS_ES).toBe("$1 por 1 día o $5 por 7 días");
  });

  it("Fees shows it, with the prices and that it is not refunded", () => {
    const { container } = render(<MemoryRouter initialEntries={["/fees"]}><Fees /></MemoryRouter>);
    const line = container.querySelector("[data-fees-declutter-bump]")?.textContent ?? "";
    expect(line).toContain(BUMP_PRICE_WORDS);
    expect(line).toMatch(/Listing and selling are free.*optional.*isn't refunded/);
  });

  it("Help answers it in both languages", () => {
    for (const [sections, words] of [[FAQ_SECTIONS, BUMP_PRICE_WORDS], [FAQ_SECTIONS_ES, BUMP_PRICE_WORDS_ES]] as const) {
      const answers = sections.flatMap((s) => s.items.map((i) => i.a)).filter((a) => a.includes(words));
      expect(answers).toHaveLength(2); // its own question, and "What does Louisiana Helpr charge?"
    }
  });

  it("the Terms list it with the other things we charge for, and say what happens to the time left", () => {
    const terms = read("src/pages/info/legal/TermsSection.tsx");
    expect(terms).toMatch(/Other things we charge for:<\/strong>[^<]*a Declutter bump if the seller buys one/);
    expect(terms).toContain("We don’t refund the time that is left, and it can’t be moved to another listing.");
    expect(terms).toContain("Bumping a listing to the top is optional: ${BUMP_PRICE_WORDS}.");
    expect(read("src/pages/info/legal/TermsSummaryEs.tsx")).toContain("${BUMP_PRICE_WORDS_ES}");
  });

  it("the bump screen says it before the seller pays", () => {
    expect(read("src/components/declutter/BumpRow.tsx")).toContain('data-bump-terms="">{t("lp.bump.terms")}');
    expect(enListingParts["lp.bump.terms"]).toMatch(/isn't refunded or moved/);
    expect(esListingParts["lp.bump.terms"]).toMatch(/no se reembolsa/);
  });

  it("a bump starts unless the item sold or came down before the payment: a listing on hold counts as up", () => {
    const paid = blankSqlComments(effectiveDefs(MIG).get("declutter_bump_paid")!.stmt);
    expect(paid).toContain("WHERE id = v_row.item_id AND status IN ('live', 'reserved')");
  });

  it("and it is still true: one function writes bumped_until, and it only ever adds time", () => {
    const writers = [...effectiveDefs(MIG)].filter(([, d]) => /\bSET\s[^;]*\bbumped_until\s*=/.test(blankSqlComments(d.stmt))).map(([n]) => n);
    expect(writers).toEqual(["declutter_bump_paid"]);
    const files = readdirSync(MIG).filter((f) => f.endsWith(".sql"));
    expect(files.length).toBeGreaterThan(400);
    expect(files.filter((f) => /UPDATE public\.declutter_bumps\b/.test(blankSqlComments(readFileSync(join(MIG, f), "utf8"))))).toEqual(["20261212044505_declutter_listing_bump.sql", "20261228045504_paid_bump_starts_on_hold.sql"]);
  });
});
