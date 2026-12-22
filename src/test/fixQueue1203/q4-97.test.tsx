/**
 * Fix queue 12-03, packet Q4-97 (Declutter: Wanted posts).
 *
 * DEC-419 / FTU-1308: I have this with a failed listings read says so with Retry (never "Nothing listed yet?"), says it
 * is loading while it loads, closes with "This post closed." when the post is gone, and says "None of your listings
 * fit this one" when you have listings that just can't.
 * DEC-427 / FTU-1308: with nothing that can answer, the footer's main button is "List it now" (no dead "Send"); with
 * listings, the price block sits right under the pick and "List something new for this" is a text link last.
 * FTU-1311: the Wanted cards, the I have this sheet and Selling's free asks read Spanish for a Spanish member.
 * DEC-417 / DEC-418: the newest declutter_wanted_record_match skips the seller alert for a free listing or a seller who
 * already answered, skips the poster alert for the listing that answered, and says "free", never "$0". Behaviour on a
 * database: src/test/pglite/q497WantedAlerts.pglite.mjs (ALL PASS applied 3x; 6 FAIL with NEW_MIGRATION=skip).
 *
 * @mutate src/components/declutter/DeclutterWantedReplies.tsx |             {mine.isError ? ( |             {false ? (
 * @mutate src/components/declutter/DeclutterWantedReplies.tsx |   const listFirst = !!post && mine.isSuccess && listings.length === 0; |   const listFirst = false;
 * @mutate src/components/declutter/DeclutterWantedReplies.tsx |   const gone = mine.isError && postGone(mine.error); |   const gone = false;
 * @mutate src/components/declutter/DeclutterWantedReplies.tsx | {t((mine.data ?? []).length > 0 ? "dsl.wr.noneFit" : "dsl.wr.noneListed", { who: whoWords(who) })} | {t("dsl.wr.noneListed", { who: whoWords(who) })}
 * @mutate src/lib/i18n/esDeclSell.ts |   "dsl.wr.which": "¿Cuál de sus anuncios?", |   "dsl.wr.which": "Which of your listings?",
 * @mutate src/lib/i18n/esDeclSell.ts |   "dsl.free.toGive": "Cosas gratis para regalar", |   "dsl.free.toGive": "Free items to give",
 * @mutate supabase/migrations/20261212193712_dec437_wanted_rematch_on_price_drop.sql |      AND i.current_price_cents >= 100\n |
 * @mutate supabase/migrations/20261212193712_dec437_wanted_rematch_on_price_drop.sql |      AND NOT EXISTS (SELECT 1 FROM public.declutter_offers o WHERE o.wanted_id = w.id AND o.item_id = i.id)\n |
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";

type Listing = { id: string; title: string; current_price_cents: number; refuses?: string | null };
const state = {
  listings: [] as Listing[],
  fail: null as Error | null,
  hang: false,
};
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));
vi.mock("@/lib/declutter/api", async (orig) => ({ ...(await orig<object>()), fetchPhotos: async () => [] })); // FreeAsksToPick now reads each item's cover photo
vi.mock("@/lib/declutter/wanted", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/wanted")>()),
  fetchWantedNear: async () => [POST],
  fetchMyReplyListings: async () => {
    if (state.hang) return new Promise(() => {});
    if (state.fail) throw state.fail;
    return state.listings;
  },
  fetchWantedFromAlert: async () => null,
  replyToWanted: async () => "o1",
}));

import { toast } from "sonner";
import { WantedNearSection } from "@/components/declutter/DeclutterWantedReplies";
import { FreeAsksToPick } from "@/components/declutter/FreeAsksToPick";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";

const root = process.cwd();
const POST = { id: "w1", what: "Kids bike, 16 inch", category: "baby_kids", max_price_cents: 3000, poster_name: "Lexi L.", miles: 4, expires_at: "2026-12-30", replied: false };

function Where() {
  const l = useLocation();
  return <p data-testid="where">{l.pathname}{l.search}</p>;
}
function renderIt() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={["/declutter?tab=wanted"]}><Where /><Routes><Route path="/declutter/sell" element={null} /><Route path="*" element={<WantedNearSection at={{ lat: 30, lng: -92 }} userId="s1" />} /></Routes></MemoryRouter></QueryClientProvider>);
}
async function openSheet() {
  renderIt();
  fireEvent.click(await screen.findByRole("button", { name: /^(I have this|Lo tengo)$/ }));
  return screen.findByRole("dialog");
}
async function inSpanish(run: () => Promise<void>) {
  const { setLang, ensureLangLoaded, __resetLangForTests } = await import("@/lib/i18n/language");
  setLang("es");
  await ensureLangLoaded();
  try {
    await run();
  } finally {
    __resetLangForTests();
  }
}

beforeEach(() => {
  state.listings = [{ id: "i1", title: "Blue kids bike", current_price_cents: 4000 }];
  state.fail = null;
  state.hang = false;
  vi.mocked(toast).mockClear();
});
afterEach(cleanup);

describe("Q4-97 I have this sheet", () => {
  it("DEC-419 FTU-1308: a failed listings read is an error with Retry, never 'Nothing listed yet?' or List it now", async () => {
    state.fail = new Error("Failed to fetch");
    const sheet = await openSheet();
    expect(await within(sheet).findByText("We couldn't load your listings.")).toBeInTheDocument();
    expect(within(sheet).getByRole("button", { name: /try again|retry/i })).toBeInTheDocument();
    expect(sheet.textContent).not.toMatch(/Nothing listed yet/);
    expect(within(sheet).queryByRole("button", { name: "List it now" })).toBeNull();
    expect(within(sheet).queryByRole("link", { name: /List/ })).toBeNull();
    // Retry reads again; a read that works shows the listings.
    state.fail = null;
    fireEvent.click(within(sheet).getByRole("button", { name: /try again|retry/i }));
    expect(await within(sheet).findByRole("radio", { name: /Blue kids bike/ })).toBeInTheDocument();
  });

  it("DEC-419 FTU-1308: while it loads the sheet says so (not blank, not 'Nothing listed yet?')", async () => {
    state.hang = true;
    const sheet = await openSheet();
    expect(within(sheet).getByRole("status").textContent).toBe("Loading your listings…");
    expect(sheet.textContent).not.toMatch(/Nothing listed yet/);
    expect(within(sheet).queryByRole("button", { name: "List it now" })).toBeNull();
  });

  it("DEC-419: the post closed (wanted_not_found): 'This post closed.' and the sheet closes", async () => {
    state.fail = new Error("wanted_not_found");
    const sheet = await openSheet();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("This post closed."));
    await waitFor(() => expect(sheet.isConnected).toBe(false));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("DEC-419 (folded): listings that can't answer this one are not 'Nothing listed yet?'", async () => {
    state.listings = [{ id: "i2", title: "Far bike", current_price_cents: 3000, refuses: "too_far" }];
    const sheet = await openSheet();
    expect(await within(sheet).findByText(/^None of your listings fit this one\. List it now: .* your offer goes to Lexi as soon as it's live\.$/)).toBeInTheDocument();
    expect(sheet.textContent).not.toMatch(/Nothing listed yet/);
  });

  it("DEC-427 FTU-1308: nothing to answer with: the footer's main button is List it now, and there is no dead Send", async () => {
    state.listings = [];
    const sheet = await openSheet();
    const list = await within(sheet).findByRole("button", { name: "List it now" });
    expect(within(sheet).queryByRole("button", { name: /^Send/ })).toBeNull();
    expect(within(sheet).getByText(/^Nothing listed yet\? List it now: .* your offer goes to Lexi as soon as it's live\.$/)).toBeInTheDocument();
    // The only List it now, and it is not an outline button in the body.
    expect(within(sheet).getAllByText("List it now", { selector: "button" })).toHaveLength(1);
    fireEvent.click(list);
    expect(screen.getByTestId("where").textContent).toBe("/declutter/sell?answer=w1&max=3000&what=Kids+bike%2C+16+inch&who=Lexi+L.");
  });

  it("DEC-427: with listings, the price sits right under the pick and 'List something new for this' is a text link last", async () => {
    const sheet = await openSheet();
    fireEvent.click(await within(sheet).findByRole("radio", { name: /Blue kids bike/ }));
    const price = within(sheet).getByLabelText("Your price");
    const link = within(sheet).getByRole("link", { name: "List something new for this" });
    expect(link.className).toMatch(/\blink-standard\b/);
    expect(link.className).toMatch(/\btext-ds-14\b/);
    expect(link.className).toMatch(/\bmin-h-11\b/);
    // Pick, then price, then the link (document order).
    const radio = within(sheet).getByRole("radio", { name: /Blue kids bike/ });
    expect(radio.compareDocumentPosition(price) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(price.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(sheet).getByRole("button", { name: "Send to Lexi · $30" })).toBeEnabled();
  });
});

describe("Q4-97 FTU-1311 Wanted and free asks in Spanish", () => {
  const NEW = /^dsl\.(wr|wv)\.|^dsl\.free\.(toGive|toPick|asked|pick)$/;
  it("FTU-1311: every new key has a Spanish twin that is not the English", () => {
    const keys = Object.keys(enDeclSell).filter((k) => NEW.test(k));
    expect(keys.length).toBeGreaterThan(80);
    for (const k of keys) {
      const es = (esDeclSell as Record<string, string>)[k];
      expect(es, k).toBeTruthy();
      if (!/^\{miles\} mi$/.test(es)) expect(es, k).not.toBe((enDeclSell as Record<string, string>)[k]);
    }
  });

  it("FTU-1311: the Wanted card and I have this sheet read Spanish", async () => {
    await inSpanish(async () => {
      const sheet = await openSheet();
      expect(within(sheet).getByRole("heading", { name: "Ofrézcales su artículo" })).toBeInTheDocument();
      expect(await within(sheet).findByText("¿Cuál de sus anuncios?")).toBeInTheDocument();
      expect(within(sheet).getByRole("button", { name: "Reportar" })).toBeInTheDocument();
      expect(within(sheet).getByRole("button", { name: "Bloquear" })).toBeInTheDocument();
      expect(within(sheet).getByRole("button", { name: "Enviar" })).toBeInTheDocument();
      expect(sheet.textContent).not.toMatch(/Which of your listings|I have this|\bReport\b|List something new|up to/);
    });
  });

  it("FTU-1311: Selling's free asks read Spanish", async () => {
    await inSpanish(async () => {
      render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><FreeAsksToPick rows={[{ item_id: "f1", title: "Caja", asked: 2, first_pickup_at: null } as never]} /></MemoryRouter></QueryClientProvider>);
      expect(screen.getByText("Cosas gratis para regalar")).toBeInTheDocument();
      expect(screen.getByText("Gratis · 2 pidieron")).toBeInTheDocument();
      expect(screen.getByText("Elegir")).toBeInTheDocument();
      expect(document.body.textContent).not.toMatch(/Free items to give|asked|\bPick\b/);
    });
  });

  it("FTU-1311: the Wanted files hold no English JSX text or English toasts/labels outside t()", () => {
    const files = ["DeclutterWantedReplies.tsx", "DeclutterWantedViews.tsx", "FreeAsksToPick.tsx"];
    for (const f of files) {
      const src = blankComments(readFileSync(join(root, "src/components/declutter", f), "utf8"));
      // JSX text that starts with a capitalised English word, e.g. >Report< or >Stop looking<.
      const jsxText = src.match(/>\s*[A-Z][a-z]+(?:\s+[a-z']+)*[.?:]?\s*</g) ?? [];
      expect(jsxText, f).toEqual([]);
      // A toast, title, label or aria words written as an English string literal.
      const literals = src.match(/(?:toast(?:\.error)?\(|title=|confirmLabel=|aria-label=|alt=|text: )\s*["`][A-Z][a-z]/g) ?? [];
      expect(literals, f).toEqual([]);
    }
  });
});

describe("Q4-97 DEC-417 DEC-418 Wanted alerts", () => {
  const defs = effectiveDefs(join(root, "supabase/migrations"));
  const def = defs.get("declutter_wanted_record_match");
  const body = blankSqlComments(def?.stmt ?? "");

  it("DEC-417: a free listing never alerts its seller, and the poster reads 'free', never '$0'", () => {
    expect(def?.file).toBe("20261212193712_dec437_wanted_rematch_on_price_drop.sql"); // Q5-35 restated it (DEC-447), DEC-437 restated it again; the DEC-417/418 lines below still hold
    expect(body).toMatch(/v_floor <= w\.max_price_cents\s+AND i\.current_price_cents >= 100/);
    expect(body).toContain(`CASE WHEN i.current_price_cents = 0 THEN '"' || i.title || '" is free near you.'`);
  });

  it("DEC-417: the poster's card names a free match in the reader's language", () => {
    const views = blankComments(readFileSync(join(root, "src/components/declutter/DeclutterWantedViews.tsx"), "utf8"));
    expect(views).toContain('{m.title} · {buyerPriceLabel(m.price_cents, t("dsl.wv.free"))}');
    expect(esDeclSell["dsl.wv.free"]).toBe("Gratis");
  });

  it("DEC-418: a seller who answered is not alerted; the poster isn't told twice about the listing that answered", () => {
    expect(body).toContain("AND NOT EXISTS (SELECT 1 FROM public.declutter_offers o WHERE o.wanted_id = w.id AND o.seller_id = i.seller_id)");
    expect(body).toContain("AND NOT EXISTS (SELECT 1 FROM public.declutter_offers o WHERE o.wanted_id = w.id AND o.item_id = i.id)");
    // The pair is still recorded first, so it stays silent from then on (W6).
    expect(body.indexOf("INSERT INTO public.declutter_wanted_matches")).toBeLessThan(body.indexOf("public.declutter_offers o"));
  });
});

// @mutate supabase/migrations/20261211181500_q4_97_wanted_pairs_text_index.sql |      AND i.search_tsv @@ q.tsq |      AND to_tsvector('english', i.title \|\| ' ' \|\| i.description) @@ public.declutter_wanted_tsquery(w.what)
describe("Q4-97 DEC-432 Wanted matches use the listing text index", () => {
  const defs = effectiveDefs(join(root, "supabase/migrations"));
  const def = defs.get("declutter_wanted_pairs");
  const body = blankSqlComments(def?.stmt ?? "");
  const mig = blankSqlComments(readFileSync(join(root, "supabase/migrations/20261211181500_q4_97_wanted_pairs_text_index.sql"), "utf8"));

  it("DEC-432: the newest pairs reads the stored search_tsv, builds the post's tsquery once and narrows by latitude first", () => {
    expect(def?.file).toBe("20261211181500_q4_97_wanted_pairs_text_index.sql");
    expect(body).toContain("i.search_tsv @@ q.tsq");
    expect(body).toContain("OFFSET 0) q");
    expect(body).not.toContain("to_tsvector(");
    expect(body).toMatch(/i\.area_lat BETWEEN w\.area_lat - \(w\.radius_miles \/ 68\.0\)/);
    expect(body).toContain("public.declutter_miles(w.area_lat, w.area_lng, i.area_lat, i.area_lng) <= w.radius_miles");
  });

  it("DEC-432: the listings get a generated search_tsv with a GIN index", () => {
    expect(mig).toMatch(/ADD COLUMN IF NOT EXISTS search_tsv tsvector\s+GENERATED ALWAYS AS \(to_tsvector\('english'::regconfig/);
    expect(mig).toMatch(/CREATE INDEX IF NOT EXISTS declutter_items_search_tsv_idx ON public\.declutter_items USING gin \(search_tsv\)/);
  });
});
