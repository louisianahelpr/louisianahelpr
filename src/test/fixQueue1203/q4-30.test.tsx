/**
 * Fix queue 12-03, Q4-30 (Declutter Wanted / public profile). The Q4-126 Shops tests moved to q4-126.test.tsx.
 *
 * Each test is named with its finding id. The two SQL fixes also have executable PGlite proofs:
 *   DEC-161: src/test/pglite/declutterMeetupSpotChips.pglite.mjs
 *   DEC-429: src/test/pglite/declutterWantedKeepUp.pglite.mjs
 * The DEC-428 seller tag and the DEC-429 keep-up button are rendered in q4-30-offers.test.tsx and
 * q4-30-wanted.test.tsx.
 *
 * @mutate src/lib/declutter/errors.ts |   return typeof e.designedCode === "string" && e.designedCode ? inLang(e.designedCode, e.userMessage) : e.userMessage; |   return e.userMessage;
 * @mutate src/lib/declutter/errors.ts |   const own = getLang() === "es" ? DESIGNED_KEYS.get(e.userMessage) : undefined; |   const own = undefined as string \| undefined;
 * @mutate src/lib/declutter/bundleErrors.ts | return wordInLang(`dbe.${message}`, BUNDLE_ERROR_COPY[message]); | return BUNDLE_ERROR_COPY[message];
 * @mutate src/pages/u/PublicProfilePage.tsx |   const desktopHidesTitle = !!q.data; |   const desktopHidesTitle = false;
 * @mutate src/components/profile/publicProfile/PublicProfileReviews.tsx | {wordInLang("pub.pp.reviewFrom", `Review from ${r.reviewer_name}`, { name: r.reviewer_name })} | {r.reviewer_name}
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolve } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { blankSqlComments } from "../helpers/blankNonCode";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";

const rpc = vi.fn();
const shell: { hidesTitle?: boolean; phoneHidesTitle?: boolean } = {};
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
vi.mock("@/components/AppPage", () => ({
  default: ({ title, children, hidesTitle, phoneHidesTitle }: { title?: ReactNode; children: ReactNode; hidesTitle?: boolean; phoneHidesTitle?: boolean }) => {
    shell.hidesTitle = hidesTitle;
    shell.phoneHidesTitle = phoneHidesTitle;
    return <main><h1>{title}</h1>{children}</main>;
  },
}));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => undefined }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "viewer" }, isReady: false }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ profile: null, isLoading: false }) }));
vi.mock("@/lib/nativeShare", () => ({ shareNative: vi.fn(async () => "shared") }));

const { default: PublicProfilePage } = await import("@/pages/u/PublicProfilePage");
const { setLang, ensureLangLoaded, __resetLangForTests } = await import("@/lib/i18n/language");
const { en } = await import("@/lib/i18n/en");
const { es } = await import("@/lib/i18n/es");
const { rpcData } = await import("@/lib/declutter/api");
const { declutterErrorMessage, DECLUTTER_ERROR_COPY } = await import("@/lib/declutter/errors");
const { bundleErrorMessage } = await import("@/lib/declutter/bundleErrors");

const ROOT = resolve(__dirname, "../../..");

afterEach(() => {
  cleanup();
  __resetLangForTests();
});

describe("Q4-30 DEC-090: a Declutter server refusal reaches a Spanish reader in Spanish", () => {
  const refused = (code: string, words: string) => {
    try {
      rpcData({ data: null, error: { message: code } }, () => words);
    } catch (e) {
      return e;
    }
    throw new Error("rpcData did not throw");
  };

  it("DEC-090 rpcData keeps the code, and declutterErrorMessage and bundleErrorMessage read it in Spanish", async () => {
    const e = refused("offers_off", DECLUTTER_ERROR_COPY.offers_off ?? "This seller isn't taking offers.");
    expect((e as { designedCode?: string }).designedCode).toBe("offers_off");
    // English readers keep the call site's words.
    expect(declutterErrorMessage(e)).toBe((e as { userMessage: string }).userMessage);
    setLang("es");
    await ensureLangLoaded();
    expect(declutterErrorMessage(e)).toBe(es["de.offers_off" as keyof typeof es]);
    expect(declutterErrorMessage(refused("offer_too_low", "Offers must be at least half the price now."))).toBe(es["de.offer_too_low" as keyof typeof es]);
    expect(bundleErrorMessage(refused("card_required", "Save a card first."))).toBe(es["de.card_required" as keyof typeof es]);
    // A refusal with no Spanish yet keeps its English words, never a raw key.
    expect(declutterErrorMessage(refused("no_such_code_here", "Plain words."))).toBe("Plain words.");
  });

  it("DEC-090 every bundle and trade refusal, built through rpcData at its real call site, reads in Spanish", async () => {
    const { BUNDLE_ERROR_COPY, BUNDLE_RPC_ERROR_COPY, rpcErrorMessage: bundleWords } = await import("@/lib/declutter/bundleErrors");
    const { TRADE_RPC_ERROR_COPY, rpcErrorMessage: tradeWords } = await import("@/lib/declutter/tradeErrors");
    const bundleCase = (rpc: keyof typeof BUNDLE_RPC_ERROR_COPY, code: string) => {
      try {
        rpcData({ data: null, error: { message: code } }, (err) => bundleWords(rpc, err));
      } catch (e) {
        return e;
      }
      throw new Error("rpcData did not throw");
    };
    const tradeCase = (rpc: keyof typeof TRADE_RPC_ERROR_COPY, code: string) => {
      try {
        rpcData({ data: null, error: { message: code } }, (err) => tradeWords(rpc, err));
      } catch (e) {
        return e;
      }
      throw new Error("rpcData did not throw");
    };
    const cases: Array<{ e: unknown; english: string }> = [];
    for (const [rpc, table] of Object.entries(BUNDLE_RPC_ERROR_COPY) as Array<[keyof typeof BUNDLE_RPC_ERROR_COPY, Record<string, string>]>) {
      for (const [code, english] of Object.entries(table)) cases.push({ e: bundleCase(rpc, code), english });
    }
    for (const [rpc, table] of Object.entries(TRADE_RPC_ERROR_COPY) as Array<[keyof typeof TRADE_RPC_ERROR_COPY, Record<string, string>]>) {
      for (const [code, english] of Object.entries(table)) cases.push({ e: tradeCase(rpc, code), english });
    }
    expect(cases.length).toBeGreaterThan(60);
    // English readers read each table's words, unchanged.
    for (const { e, english } of cases) {
      expect(declutterErrorMessage(e)).toBe(english);
      expect(bundleErrorMessage(e)).toBe(english);
    }
    setLang("es");
    await ensureLangLoaded();
    const spanishValues = new Set(Object.values(es));
    for (const { e, english } of cases) {
      const words = declutterErrorMessage(e);
      expect(words, english).not.toBe(english);
      expect(spanishValues.has(words), `${english} -> ${words}`).toBe(true);
      expect(bundleErrorMessage(e)).toBe(words);
    }
    // A refusal one RPC rewords keeps its own meaning: the seller reads about the BUYER's card, not "Save a card".
    const sellerCard = declutterErrorMessage(bundleCase("declutter_answer_bundle", "card_required"));
    expect(sellerCard).toBe(es["dbe.card_required_seller" as keyof typeof es]);
    expect(sellerCard).not.toBe(es["de.card_required" as keyof typeof es]);
    expect(declutterErrorMessage(tradeCase("declutter_offer_swap", "trades_off"))).toBe(es["dte.trades_off" as keyof typeof es]);
    // bundleErrorMessage's own table branch (a bare code, not from rpcData) reads in Spanish too.
    for (const code of Object.keys(BUNDLE_ERROR_COPY)) {
      expect(bundleErrorMessage({ message: code })).toBe(es[`dbe.${code}` as keyof typeof es]);
    }
  });

  it("DEC-090 every dbe./dte. key's English is its table's words, and its Spanish is written", async () => {
    const { BUNDLE_ERROR_COPY } = await import("@/lib/declutter/bundleErrors");
    const keys = Object.keys(en).filter((k) => k.startsWith("dbe.") || k.startsWith("dte."));
    expect(keys.length).toBeGreaterThan(24);
    for (const code of Object.keys(BUNDLE_ERROR_COPY)) expect(en[`dbe.${code}` as keyof typeof en]).toBe(BUNDLE_ERROR_COPY[code]);
    for (const k of keys) {
      const sp = es[k as keyof typeof es];
      expect(sp, k).toBeTruthy();
      expect(sp, k).not.toBe(en[k as keyof typeof en]);
    }
  });
});

describe("Q4-30 DEC-161 / DEC-429: the newest SQL definitions", () => {
  const DEFS = effectiveDefs(resolve(ROOT, "supabase/migrations"));
  const flat = (fn: string) => blankSqlComments(DEFS.get(fn)?.stmt ?? "").replace(/\s+/g, " ");

  it("DEC-161 the order's pickup chips read the seller-spot meetup hours, as the booking check does", () => {
    const read = flat("declutter_order_pickup_windows");
    expect(read.length).toBeGreaterThan(600);
    expect(read).toContain("FROM public.declutter_order_meetups m JOIN public.declutter_meetup_spots s ON s.id = m.spot_id WHERE m.order_id = o.id AND o.handover = 'meetup' AND s.seller_id IS NOT NULL;");
    // The porch place is read first and the seller's usual windows last, the same order as the booking check.
    expect(read.indexOf("declutter_order_porch_places")).toBeLessThan(read.indexOf("declutter_meetup_spots"));
    expect(read.indexOf("declutter_meetup_spots")).toBeLessThan(read.indexOf("FROM public.declutter_pickup_windows w"));
    expect(flat("declutter_order_slot_in_windows")).toContain("o.handover = 'meetup' AND s.seller_id IS NOT NULL");
  });

  it("DEC-429 an open Wanted in its last 3 days can be kept up, and the notice says so", () => {
    const reopen = flat("declutter_reopen_wanted");
    expect(reopen).toContain("IF v_w.expires_at <= now() + interval '3 days' THEN UPDATE public.declutter_wanted SET expires_at = v_until, expiry_told_at = NULL WHERE id = p_wanted_id; RETURN v_until;");
    const sweep = flat("declutter_wanted_sweep");
    expect(sweep).toContain("to_char(e.expires_at AT TIME ZONE 'America/Chicago', 'Dy, Mon FMDD') || '. Tap to keep it up 30 more days.'");
    expect(sweep).not.toContain("You can post it again from the Wanted tab once it ends.");
    expect(en["dsl.wanted.keepUp"]).toBe("Keep it up 30 more days");
    expect(es["dsl.wanted.keepUp"]).toBeTruthy();
  });
});

describe("Q4-30 V-177 V-179 V-182: the public profile", () => {
  const PAGE = {
    handle: "lexi-l", name: "Lexi L.", photo_url: null, member_since: "2025-03-01T12:00:00Z", town: "Delcambre",
    stats: { review_count: 1, avg_rating: 5, is_id_verified: false },
    listings: [{ id: "i1", title: "Oak dresser", price_cents: 12000, current_price_cents: 12000, area_label: "New Iberia", photo_id: null, live_at: "2026-10-30T00:00:00Z" }],
    jobs: [],
    helpr: { jobs_done: 1, categories: ["yard_work"], reviews: [{ rating: 5, feedback: "Approved quickly", created_at: "2026-11-10T00:00:00Z", reviewer_name: "Yusef H.", job_category: "yard_work", response_text: null, response_at: null }] },
    wanted: [],
  };
  beforeEach(() => {
    rpc.mockReset();
    rpc.mockResolvedValue({ data: PAGE, error: null });
  });
  const show = () => render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/u/lexi-l"]}><Routes><Route path="/u/:handle" element={<PublicProfilePage />} /></Routes></MemoryRouter>
    </QueryClientProvider>,
  );

  it("V-177 the name is painted inside the card under the photo at every width, and the title row keeps it for screen readers only", async () => {
    show();
    const name = await screen.findByTestId("pp-name-phone");
    expect(name.textContent).toBe("Lexi L.");
    const cls = name.className.split(/\s+/);
    expect(cls).not.toContain("hidden");
    expect(cls).toEqual(expect.arrayContaining(["block", "lg:mt-3", "lg:font-bold", "lg:text-ds-22"]));
    expect(document.querySelector("[data-pp-card]")?.contains(name)).toBe(true);
    expect(shell.hidesTitle).toBe(true);
    expect(screen.getByRole("heading", { name: "Lexi L." })).toBeTruthy();
  });

  it("V-179 an item's place says it is where it is picked up, so it doesn't read as a second home town", async () => {
    show();
    await screen.findByText("Oak dresser");
    expect(document.querySelector("[data-pp-list-area]")?.textContent).toBe(" · Pickup: New Iberia");
    expect(screen.getByTestId("pp-town").textContent).toBe("Delcambre");
  });

  it("V-182 a review says who wrote it, shows the words in quotes and the stars in gold", async () => {
    show();
    const review = await screen.findByTestId("pp-review");
    expect(screen.getByTestId("pp-review-by").textContent).toBe("Review from Yusef H.");
    expect(screen.getByTestId("pp-review-text").textContent).toBe("“Approved quickly”");
    expect(screen.getByText("Approved quickly")).toBeTruthy();
    const stars = review.querySelector("[data-testid='pp-review-stars'] > span");
    expect(stars?.className).toContain("text-[hsl(var(--gold-ink))]");
    expect(stars?.textContent).toBe("★★★★★");
  });

  it("V-179 V-182 the new words are in Spanish", async () => {
    const { esPublic } = await import("@/lib/i18n/esPublic");
    expect(esPublic["pub.pp.reviewFrom"]).toBe("Reseña de {name}");
    expect(esPublic["pub.pp.pickup"]).toBe("Se recoge en {area}");
  });
});
