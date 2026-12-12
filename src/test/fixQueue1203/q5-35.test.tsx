/**
 * Fix queue 1203 Q5-35 (Declutter: Wanted posts, part 2). One test per finding, named by its id.
 * DEC-440 (the answer to a held quick-list needs server-side storage) is skipped: too big for this packet.
 * FTU-1321 was already fixed on the train (Q4-97: "List something new for this" is a quiet link last); confirmed below.
 * DEC-447 on a database: src/test/pglite/q535WantedSellerAlert.pglite.mjs (ALL PASS; 2 FAIL with NEW_MIGRATION=skip).
 *
 * @mutate src/components/declutter/DeclutterWantedReplies.tsx |             <WantedPostSafety post={w} menu /> |             <div className="w-full"><WantedPostSafety post={w} /></div>
 * @mutate src/lib/declutter/wanted.ts | const WANTED_STOP_WORDS = new Set([ | const WANTED_STOP_WORDS = new Set<string>(); void new Set([
 * @mutate src/components/declutter/DeclutterWantedReplies.tsx |         <SheetHero title={t("dsl.wr.sheetTitle")} /> |         <SheetHero title={t("dsl.wr.title")} />
 * @mutate supabase/migrations/20261212193712_dec437_wanted_rematch_on_price_drop.sql |  or less. Tap to offer it to them.', |  or less.',
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { wantedFormProblems, type WantedNear } from "@/lib/declutter/wanted";
import { t } from "@/lib/i18n/language";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");
const post: WantedNear = { id: "w1", what: "Girls 20 inch bike with training wheels", max_price_cents: 3000, poster_name: "Ann S.", miles: 3, photo_path: null, photo_paths: [], replied: false } as unknown as WantedNear;
const desktop = { on: false };
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => desktop.on }));
vi.mock("@/lib/declutter/wanted", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/wanted")>()),
  fetchWantedNear: async () => [post],
  fetchMyReplyListings: async () => [],
  fetchWantedFromAlert: async () => null,
}));

const { WantedNearSection } = await import("@/components/declutter/DeclutterWantedReplies");
const renderNear = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><WantedNearSection at={{ lat: 30, lng: -92 }} userId="u1" /></MemoryRouter>
    </QueryClientProvider>,
  );

describe("Q5-35 Wanted posts", () => {
  beforeEach(() => { desktop.on = false; });

  it("DEC-442: the form button no longer reads Post wanted (Q5-143 made it Post my Wanted), the reply sheet says what it does", async () => {
    expect(t("dsl.w.post")).toBe("Post my Wanted");
    renderNear();
    fireEvent.click(await screen.findByRole("button", { name: "I have this" }));
    expect(await screen.findByText("Offer them your item")).toBeTruthy();
  });

  it("DEC-446 FTU-0725 FTU-1323: a card has one 44px more button, not two links; Report and Block are in its menu", async () => {
    const { container } = renderNear();
    const more = await screen.findByRole("button", { name: "More for this post" });
    expect(more.className).toContain("h-11");
    expect(container.querySelectorAll("[data-wanted-safety] button").length).toBe(1);
    fireEvent.keyDown(more, { key: "Enter" });
    expect(await screen.findByText("Report this post")).toBeTruthy();
    fireEvent.click(await screen.findByText("Block this person"));
    expect(await screen.findByText(/block them from that job's page instead/)).toBeTruthy();
  });

  it("DEC-445 FTU-0726 FTU-1322: the Block text says plainly what happens with a shared job", () => {
    const body = t("dsl.wr.blockBody");
    expect(body).toContain("If you two share a job, block them from that job's page instead.");
    expect(body).not.toContain("this stops and nothing changes");
  });

  it("FTU-0724: the I have this sheet is a centred 520px dialog on desktop like its siblings", async () => {
    desktop.on = true;
    renderNear();
    fireEvent.click(await screen.findByRole("button", { name: "I have this" }));
    await waitFor(() => expect(document.querySelector("[data-i-have-this]")).toBeTruthy());
    const c = document.querySelector("[data-i-have-this]")!;
    expect(c.className).toContain("bg-premium-page");
    expect(c.className).toContain("sm:max-w-[520px]");
  });

  it("FTU-1320: a long ask wraps to two lines on both cards instead of one truncated line", async () => {
    renderNear();
    const title = await screen.findByText(post.what);
    expect(title.className).toContain("line-clamp-2");
    expect(title.className).not.toContain("truncate");
    expect(read("src/components/declutter/DeclutterWantedViews.tsx")).toContain('className="font-semibold line-clamp-2 break-words" title={post.what}');
  });

  it("FTU-1321: with listings, List something new is a quiet link after the price block (confirmed already fixed)", () => {
    const src = read("src/components/declutter/DeclutterWantedReplies.tsx");
    expect(src.indexOf('t("dsl.wr.yourPrice")')).toBeLessThan(src.indexOf('t("dsl.wr.listNew")'));
    expect(src).toContain('className="link-standard inline-flex min-h-11');
  });

  it("FTU-1327: at lg both Wanted lists are card grids", async () => {
    const { container } = renderNear();
    await screen.findByText(post.what);
    expect(container.querySelector("[data-wanted-near-list]")!.className).toContain("lg:grid-cols-2");
    expect(read("src/components/declutter/DeclutterWantedViews.tsx")).toContain('data-wanted-mine-list=""');
    expect(read("src/components/declutter/DeclutterWantedViews.tsx")).toContain("lg:grid-cols-2 xl:grid-cols-3");
  });

  it("DEC-436: a post of only words the search ignores is refused under the field with the right reason", () => {
    const base = { category: "furniture", maxPrice: "40", radius: 10 } as never;
    for (const what of ["and the", "A my some"]) {
      expect(wantedFormProblems({ ...(base as object), what } as never).what, what).toBe("Name the item, like \"crib\" or \"oak dresser\".");
    }
    // Words Postgres english also drops (measured in PGlite) are refused too; "one" is searchable, so it passes.
    for (const what of ["this and that", "it is", "for you", "my own"]) {
      expect(wantedFormProblems({ ...(base as object), what } as never).what, what).toBe("Name the item, like \"crib\" or \"oak dresser\".");
    }
    expect(wantedFormProblems({ ...(base as object), what: "the one" } as never).what).toBeUndefined();
    expect(read("src/lib/i18n/esDeclSell.ts")).toContain('"dsl.w.nameTheItem"');
    expect(wantedFormProblems({ ...(base as object), what: "the crib" } as never).what).toBeUndefined();
    expect(wantedFormProblems({ ...(base as object), what: "oak dresser" } as never).what).toBeUndefined();
  });

  it("DEC-447: the seller's alert names the kind of thing and says what tapping does (new migration)", () => {
    const sql = effectiveDefs(resolve(process.cwd(), "supabase/migrations")).get("declutter_wanted_record_match")?.stmt ?? "";
    expect(sql).toContain("'Someone near you wants an item like yours'");
    expect(sql).toContain("or less. Tap to offer it to them.'");
    expect(sql).not.toContain("'Someone near you wants one'");
  });

  it("DEC-442 FTU-0726: every new string has a Spanish twin", () => {
    const es = read("src/lib/i18n/esDeclSell.ts");
    for (const k of ["dsl.wr.sheetTitle", "dsl.wr.moreAria", "dsl.wr.reportPost", "dsl.wr.blockPerson"]) expect(es).toContain(`"${k}"`);
  });
});
