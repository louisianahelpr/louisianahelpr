/**
 * Fix queue 12-03, Q4-30 + Q4-126 (Declutter Wanted / public profile / Shops account and Home).
 *
 * Each test is named with its finding id. The two SQL fixes also have executable PGlite proofs:
 *   DEC-161: src/test/pglite/declutterMeetupSpotChips.pglite.mjs
 *   DEC-429: src/test/pglite/declutterWantedKeepUp.pglite.mjs
 * The DEC-428 seller tag and the DEC-429 keep-up button are rendered in q4-30-offers.test.tsx and
 * q4-30-wanted.test.tsx.
 *
 * @mutate src/components/profile/DeleteAccountDialog.tsx |     t("deleteAccount.erasedShop"),\n |
 * @mutate src/pages/home/homeDashboard/comingUp.ts |     if (o.is_digital) return null;\n |
 * @mutate src/pages/home/homeDashboard/comingUp.ts |     if (side === "ordered") return o.fulfillment === "shop_delivers" \|\| helprDelivers ? "home.cu.delivery" : "home.cu.pickUp"; |     if (side === "ordered") return "home.cu.pickUp";
 * @mutate src/lib/declutter/errors.ts |   return typeof e.designedCode === "string" && e.designedCode ? inLang(e.designedCode, e.userMessage) : e.userMessage; |   return e.userMessage;
 * @mutate src/pages/u/PublicProfilePage.tsx |   const desktopHidesTitle = !!q.data; |   const desktopHidesTitle = false;
 * @mutate src/components/profile/publicProfile/PublicProfileReviews.tsx | {wordInLang("pub.pp.reviewFrom", `Review from ${r.reviewer_name}`, { name: r.reviewer_name })} | {r.reviewer_name}
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { blankComments, blankSqlComments } from "../helpers/blankNonCode";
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
const { deriveComingUp } = await import("@/pages/home/homeDashboard/comingUp");
const { rpcData } = await import("@/lib/declutter/api");
const { declutterErrorMessage, DECLUTTER_ERROR_COPY } = await import("@/lib/declutter/errors");
const { bundleErrorMessage } = await import("@/lib/declutter/bundleErrors");

const ROOT = resolve(__dirname, "../../..");
const read = (rel: string) => readFileSync(resolve(ROOT, rel), "utf8");

afterEach(() => {
  cleanup();
  __resetLangForTests();
});

describe("Q4-126 SHO-486: the delete dialog says what happens to the member's shop", () => {
  it("SHO-486 the erased list names the shop, and the kept lines name Shops orders and shop reviews, in both languages", () => {
    expect(en["deleteAccount.erasedShop"]).toBe("Your shop: its page, items, photos and followers");
    expect(es["deleteAccount.erasedShop"]).toBe("Su tienda: su página, artículos, fotos y seguidores");
    expect(en["deleteAccount.keptPaidJobs"]).toMatch(/paid Shops orders/);
    expect(es["deleteAccount.keptPaidJobs"]).toMatch(/pedidos pagados de Tiendas/);
    expect(en["deleteAccount.keptReviewsWritten"]).toMatch(/that shop's page/);
    expect(es["deleteAccount.keptReviewsWritten"]).toMatch(/página de esa tienda/);
    expect(blankComments(read("src/components/profile/DeleteAccountDialog.tsx"))).toContain('t("deleteAccount.erasedShop")');
    // The copy says only what the server does: the shop and its followers cascade with the account, and the shop's
    // photo folders are in the purge list.
    expect(read("supabase/migrations/20261017061155_shops_profiles.sql")).toMatch(/owner_id uuid NOT NULL UNIQUE REFERENCES auth\.users\(id\) ON DELETE CASCADE/);
    expect(read("supabase/migrations/20261017061155_shops_profiles.sql")).toMatch(/shop_id uuid NOT NULL REFERENCES public\.shops\(id\) ON DELETE CASCADE/);
    const buckets = blankComments(read("supabase/functions/_shared/purgeBuckets.ts"));
    expect(buckets).toContain('{ bucket: "job-photos", folder: "shops" }');
    expect(buckets).toContain('{ bucket: "job-photos", folder: "shop-items" }');
    // No em dash in the changed English lines (owner 12-3: nothing reads like AI).
    for (const k of ["deleteAccount.erasedShop", "deleteAccount.keptPaidJobs", "deleteAccount.keptReviewsWritten"] as const) expect(en[k]).not.toContain("—");
  });
});

describe("Q4-126 SHO-483: Coming up says Pick up only for a pickup", () => {
  const TODAY = new Date("2026-12-10T08:00:00").getTime();
  const order = (over: Record<string, unknown>) => ({
    id: String(over.id), buyer_id: "b", seller_id: "s", shop_id: "sh", status: "accepted", ready_date: "2026-12-10",
    fulfillment: "pickup", helpr_unfilled_at: null, is_digital: false,
    shop_order_lines: [{ id: "l", item_id: "i", title: "Pecan pie", kind: "good", unit_cents: 1000, quantity: 1, line_cents: 1000, at_buyer: false }],
    ...over,
  });
  const titles = (side: "myOrders" | "shopOrders", orders: Record<string, unknown>[]) =>
    deriveComingUp({ postedJobs: [], appliedApps: [], cart: [], bookings: [], myOrders: [], shopOrders: [], [side]: orders } as unknown as Parameters<typeof deriveComingUp>[0], TODAY)
      .map((r) => `${r.id}:${r.title}`);

  it("SHO-483 the buyer's row follows the order's fulfillment; a download has no row", () => {
    expect(titles("myOrders", [
      order({ id: "pick" }),
      order({ id: "shopdel", fulfillment: "shop_delivers" }),
      order({ id: "helprdel", fulfillment: "helpr_delivers" }),
      order({ id: "helprgone", fulfillment: "helpr_delivers", helpr_unfilled_at: "2026-12-09T00:00:00Z" }),
      order({ id: "svc", shop_order_lines: [{ id: "l", item_id: "i", title: "Lawn care", kind: "service", unit_cents: 1, quantity: 1, line_cents: 1 }] }),
      order({ id: "athome", shop_order_lines: [{ id: "l", item_id: "i", title: "Carpet cleaning", kind: "good", unit_cents: 1, quantity: 1, line_cents: 1, at_buyer: true }] }),
      order({ id: "dl", is_digital: true }),
    ]).sort()).toEqual([
      "o-athome:Appointment: Carpet cleaning",
      "o-helprdel:Delivery: Pecan pie",
      "o-helprgone:Pick up Pecan pie",
      "o-pick:Pick up Pecan pie",
      "o-shopdel:Delivery: Pecan pie",
      "o-svc:Appointment: Lawn care",
    ]);
  });

  it("SHO-483 the shop's row says deliver, appointment or ready for the Helpr; a download has no row", () => {
    expect(titles("shopOrders", [
      order({ id: "pick" }),
      order({ id: "shopdel", fulfillment: "shop_delivers" }),
      order({ id: "helprdel", fulfillment: "helpr_delivers" }),
      order({ id: "svc", shop_order_lines: [{ id: "l", item_id: "i", title: "Lawn care", kind: "service", unit_cents: 1, quantity: 1, line_cents: 1 }] }),
      order({ id: "dl", is_digital: true }),
    ]).sort()).toEqual([
      "s-helprdel:Have Pecan pie ready for the Helpr",
      "s-pick:Get Pecan pie ready",
      "s-shopdel:Deliver Pecan pie",
      "s-svc:Appointment: Lawn care",
    ]);
  });

  it("SHO-483 the new words are in Spanish too", async () => {
    setLang("es");
    await ensureLangLoaded();
    expect(titles("myOrders", [order({ id: "shopdel", fulfillment: "shop_delivers" })])).toEqual(["o-shopdel:Entrega: Pecan pie"]);
    for (const k of ["home.cu.delivery", "home.cu.appointment", "home.cu.deliver", "home.cu.readyForHelpr"] as const) {
      expect(es[k], k).toBeTruthy();
      expect(es[k]).not.toBe(en[k]);
    }
  });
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
    expect(stars?.className).toContain("text-[hsl(var(--gold-warm))]");
    expect(stars?.textContent).toBe("★★★★★");
  });

  it("V-179 V-182 the new words are in Spanish", async () => {
    const { esPublic } = await import("@/lib/i18n/esPublic");
    expect(esPublic["pub.pp.reviewFrom"]).toBe("Reseña de {name}");
    expect(esPublic["pub.pp.pickup"]).toBe("Se recoge en {area}");
  });
});
