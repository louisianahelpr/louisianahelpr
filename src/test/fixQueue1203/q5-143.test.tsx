// Fix queue 1203, packet Q5-143 (Declutter: enDeclSell, DeclutterSettingsPage, declutter-card).
// One test per finding, each named with its id; the copy-only findings share one.
import { describe, it, expect, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { HaulAwayItemLine } from "@/components/declutter/DeclutterHaulAway";
import type { HaulAwayRow } from "@/lib/declutter/haulAway";
import fs from "node:fs";
import path from "node:path";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { esDeclutter } from "@/lib/i18n/esDeclutter";
import { enDeclTop5 } from "@/lib/i18n/enDeclTop5";
import { esDeclTop5 } from "@/lib/i18n/esDeclTop5";
import { enItemPage } from "@/lib/i18n/enItemPage";
import { esItemPage } from "@/lib/i18n/esItemPage";
import { enQuestions } from "@/lib/i18n/enQuestions";
import { esQuestions } from "@/lib/i18n/esQuestions";
import { REPLY_SYSTEM_PROMPT, ownerVoiceReply, replyUserText, sanitizeReply } from "../../../supabase/functions/declutter-ai-reply/reply";
import { MeetSpotsHiddenNote } from "@/pages/declutter/DeclutterSettingsPage";
import { DeclutterSuggestedReply } from "@/components/declutter/DeclutterSuggestedReply";
import { SELLER_DEFAULTS, type SellerDefaults } from "@/lib/declutter/sellerDefaults";
import type { SuggestedReply } from "@/lib/declutter/aiReply";

vi.mock("@/components/declutter/DeclutterDonate", () => ({ DonatePicker: () => null, DonationReceipts: () => null }));
const mocks = vi.hoisted(() => ({
  defaults: vi.fn<(userId: string) => Promise<SellerDefaults | null>>(),
  reply: vi.fn<(questionId: string, sellerSays?: "yes" | "no") => Promise<SuggestedReply>>(),
}));
vi.mock("@/lib/declutter/sellerDefaults", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/declutter/sellerDefaults")>()),
  fetchSellerDefaults: (userId: string) => mocks.defaults(userId),
}));
vi.mock("@/lib/declutter/aiReply", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/declutter/aiReply")>()),
  requestSuggestedReply: (questionId: string, sellerSays?: "yes" | "no") => mocks.reply(questionId, sellerSays),
}));
const withQuery = (ui: ReactNode) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

const ROOT = path.resolve(__dirname, "../../..");
const code = (rel: string) => blankComments(fs.readFileSync(path.join(ROOT, rel), "utf8"));

describe("Q5-143 Declutter seller copy", () => {
  // @mutate src/lib/i18n/enDeclSell.ts | "dsl.w.post": "Post my Wanted" | "dsl.w.post": "Post wanted"
  it("FTU-0729 FTU-0873 FTU-0878 FTU-0993 FTU-1010 FTU-1206 FTU-1219 FTU-1318 FTU-1319 FTU-1785: the new words, in English and Spanish", () => {
    const en: Record<string, string> = { ...enDeclSell, ...enDeclutter, ...enDeclTop5, ...enItemPage };
    const es: Record<string, string> = { ...esDeclSell, ...esDeclutter, ...esDeclTop5, ...esItemPage };
    const want: Record<string, string> = {
      "dsl.w.post": "Post my Wanted", // FTU-0729, FTU-1318
      "dsl.nothingSoldBody": "When a buyer pays, their pickup time and your payout show here.", // FTU-0873
      "dsl.end.missedFree": "The person who claimed it didn't pick a pickup in 48 hours. It's back up.", // FTU-0878
      "dsl.don.title": "Or pick the charity yourself (with a receipt)", // FTU-0993
      "dsl.haul.paying": "You started paying for this haul-away. Finish on that payment page, or try again in an hour once it expires.", // FTU-1010
      "dsl.sw.toBePaid": "Buyer paying", // FTU-1206
      "dsl.w.within": "How far you'd go", // FTU-1318
      "dsl.w.posted": "Posted. We'll tell you when a seller sends an offer or a match is listed.", // FTU-1319
      "dt5.sale.title": "Sale on all my listings", // FTU-1785
      "dt5.away.confirm": "Pause my listings", // FTU-1785
      "dt5.away.paused": "Your listings are paused.", // FTU-1785
      "ip.sale": "Sale: {pct}% off until {when}", // FTU-1785: the buyer's line on the item
    };
    for (const [k, v] of Object.entries(want)) expect(en[k], k).toBe(v);
    expect(en["dsl.haul.whereOne"]).toMatch(/^The Helpr's pick of a donation center/); // FTU-0993
    expect(en["dsl.haul.whereMany"]).toMatch(/^The Helpr's pick of a donation center/);
    expect(en["dsl.noOffersBody"]).toMatch(/^Buyers can offer less than your price, but never under half\./); // FTU-1219
    expect(en["dsl.noOffersBody"]).toContain("Turn off Accept offers");
    expect(en["dsl.w.most"]).toContain("(whole dollars, up to $1,000)"); // FTU-1318
    expect(en["dsl.photos.labelWanted"]).toBe("Photos of what you want (optional, up to {n})");
    expect(en["dsl.w.posted"].split(/\s+/).length).toBeLessThan(16); // FTU-1319: readable before the toast goes
    // FTU-1785: no "shop" for Declutter listings in the seller tools.
    for (const k of ["dt5.sale.title", "dt5.sale.none", "dt5.away.off", "dt5.away.sheetTitle", "dt5.away.confirm", "dt5.away.paused", "ip.sale"]) {
      expect(en[k], k).not.toMatch(/\bshop\b/i);
      expect(es[k], k).not.toMatch(/tienda/i);
    }
    // Every changed key reads in Spanish too, and none of the new words carry an em dash.
    const changed = [...Object.keys(want), "dsl.haul.whereOne", "dsl.haul.whereMany", "dsl.noOffersBody", "dsl.w.most",
      "dsl.photos.labelWanted", "dsl.sw.toBePaid", "dt5.sale.none", "dt5.away.off", "dt5.away.sheetTitle", "dset.meetHidden", "dset.meetHiddenGo"];
    for (const k of changed) {
      expect(es[k], k).toBeTruthy();
      expect(es[k], k).not.toBe(en[k]);
      expect(en[k], k).not.toContain("—");
      expect(es[k], k).not.toContain("—");
    }
    expect(es["dsl.sw.toBePaid"]).toBe("El comprador paga");
    expect(es["dt5.away.confirm"]).toBe("Pausar mis anuncios");
    expect(es["dt5.away.paused"]).toBe("Sus anuncios están en pausa.");
    expect(es["ip.sale"]).toBe("Oferta: {pct}% menos hasta {when}");
    expect(changed.length).toBeGreaterThan(15);
  });

  // @mutate src/components/declutter/DeclutterProblemPhotos.tsx | {t(fieldLabel ? "dsl.photos.labelWanted" : "dsl.photos.label" | {t("dsl.photos.label"
  it("FTU-1318: the Wanted form's photo picker says the photos are of what you want", () => {
    const src = code("src/components/declutter/DeclutterProblemPhotos.tsx");
    expect(src).toContain('t(fieldLabel ? "dsl.photos.labelWanted" : "dsl.photos.label"');
    expect(code("src/components/declutter/DeclutterWantedViews.tsx")).toMatch(/<ProblemPhotoPicker[^>]*fieldLabel/);
  });

  // @mutate src/components/declutter/DeclutterHaulAway.tsx | {row.job_id ? ( | {false ? (
  it("FTU-1010: the open haul-away payment line links to the job when there is one", () => {
    const src = code("src/components/declutter/DeclutterHaulAway.tsx");
    const start = src.indexOf('data-haul-state="paying"');
    expect(start).toBeGreaterThan(0);
    const block = src.slice(start, src.indexOf("</p>", start));
    expect(block).toContain('t("dsl.haul.paying")');
    expect(block).toMatch(/row\.job_id \? \(\s*<Link to=\{`\/jobs\/\$\{row\.job_id\}`\}/);
    expect(block).toContain('t("dsl.haul.seeJob")');
    const row: HaulAwayRow = { item_id: "i1", title: "Oak rocking chair", description: "", delivery_size: "large", item_status: "live",
      state: "paying", eligible_at: null, job_id: "j9", pickup_group: "g", photo_paths: [], job_hold: null };
    render(<MemoryRouter><HaulAwayItemLine row={row} /></MemoryRouter>);
    expect(screen.getByText(/You started paying for this haul-away/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "See the job" }).getAttribute("href")).toBe("/jobs/j9");
    cleanup();
    render(<MemoryRouter><HaulAwayItemLine row={{ ...row, job_id: null }} /></MemoryRouter>);
    expect(screen.queryByRole("link")).toBeNull();
    cleanup();
  });

  // @mutate src/pages/declutter/DeclutterSettingsPage.tsx | <MeetSpotsHiddenNote userId={user.id} /> | {null}
  it("FTU-0868: How buyers can get it leads Listing defaults, and Meet spots says when buyers can't see them", () => {
    const defaults = code("src/components/declutter/DeclutterListingDefaults.tsx");
    const ways = defaults.indexOf("data-defaults-ways");
    const choices = defaults.indexOf("<ListingChoiceFields");
    expect(ways).toBeGreaterThan(0);
    expect(choices).toBeGreaterThan(ways);
    expect(defaults.indexOf("<BundleDiscountCard")).toBeGreaterThan(ways);

    const page = code("src/pages/declutter/DeclutterSettingsPage.tsx");
    const spots = page.indexOf("<SellMeetupSpots />");
    const note = page.indexOf("<MeetSpotsHiddenNote userId={user.id} />");
    expect(spots).toBeGreaterThan(0);
    expect(note).toBeGreaterThan(spots);
    expect(page).toMatch(/handovers\.includes\("meetup"\)\) return null/);
    expect(page).toContain('t("dset.meetHidden")');
    expect(page).toContain('document.querySelector("[data-defaults-ways]")');
    expect(enDeclSell["dset.meetHidden"]).toBe("Buyers only see these if you tick Safe meeting spot under Listing defaults.");
  });

  // @mutate src/pages/declutter/DeclutterSettingsPage.tsx | if ((defaults.data ?? SELLER_DEFAULTS).handovers.includes("meetup")) return null; | if (!defaults.data \|\| defaults.data.handovers.includes("meetup")) return null;
  it("FTU-0868: a first-time seller with no saved Listing defaults sees the Meet spots note; a seller who ticked meetup does not", async () => {
    expect(SELLER_DEFAULTS.handovers).not.toContain("meetup");
    mocks.defaults.mockResolvedValue(null);
    withQuery(<MeetSpotsHiddenNote userId="u-new" />);
    expect(await screen.findByText(/Buyers only see these if you tick Safe meeting spot/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Go to Listing defaults" })).toBeTruthy();
    cleanup();
    mocks.defaults.mockResolvedValue({ ...SELLER_DEFAULTS, handovers: ["porch", "meetup"] });
    withQuery(<MeetSpotsHiddenNote userId="u-meet" />);
    await waitFor(() => expect(mocks.defaults).toHaveBeenCalledWith("u-meet"));
    await new Promise((r) => setTimeout(r, 20));
    expect(document.querySelector("[data-meet-hidden-note]")).toBeNull();
    cleanup();
  });

  // @mutate supabase/functions/declutter-card/index.ts | custom_text: { submit: | custom_text_off: { submit:
  it("FTU-0794 FTU-1066: Stripe's save-card page says why the card is saved and that nothing is charged now", () => {
    const src = code("supabase/functions/declutter-card/index.ts");
    const create = src.slice(src.indexOf("stripe.checkout.sessions.create("));
    expect(create).toMatch(/mode: "setup"/);
    const m = create.match(/custom_text: \{ submit: \{ message: "([^"]+)" \} \}/);
    expect(m).not.toBeNull();
    expect(m![1]).toContain("Nothing is charged now.");
    expect(m![1]).toContain("send offers");
    expect(m![1].length).toBeLessThan(1200); // Stripe's limit
  });

  // @mutate supabase/functions/declutter-ai-reply/reply.ts | never write "I'll confirm" | say "I'll confirm"
  it("FTU-1781: a reply the listing can't answer is drafted as the owner, with a blank, never 'I can't say'", () => {
    expect(REPLY_SYSTEM_PROMPT).toContain("still write it as the owner, who knows the item");
    expect(REPLY_SYSTEM_PROMPT).toContain(`"It's ___ tall."`);
    expect(REPLY_SYSTEM_PROMPT).not.toContain("It comes with ___");
    expect(REPLY_SYSTEM_PROMPT).toContain("Never guess a yes or a no the seller hasn't given.");
    expect(REPLY_SYSTEM_PROMPT).toContain("Never say you can't tell or aren't sure");
    expect(REPLY_SYSTEM_PROMPT).toContain("never mention the listing, its photos or what they show");
    expect(REPLY_SYSTEM_PROMPT).toContain(`never write "I'll confirm"`);
    expect(REPLY_SYSTEM_PROMPT).not.toContain("say plainly what you can tell");
  });

  // @mutate supabase/functions/declutter-ai-reply/reply.ts | return ownerVoiceReply({ reply, needsSeller }, sellerSays); | return { reply, needsSeller };
  it("FTU-1781: whatever the model returns, a hedging draft is swapped for a plain line in the owner's voice", () => {
    const hedges = [
      "I can't tell from the photos whether it comes with filters.",
      "I'm not sure, I'll confirm and get back to you.",
      "The listing doesn't say, sorry.",
      "I can\u2019t say for certain.",
    ];
    for (const h of hedges) {
      expect(sanitizeReply({ reply: h, needs_seller: true }), h).toEqual({ reply: "Thanks for asking. ___", needsSeller: true });
      expect(sanitizeReply({ reply: h, needs_seller: false }, "yes"), h).toEqual({ reply: "Yes.", needsSeller: false });
      expect(sanitizeReply({ reply: h, needs_seller: true }, "no"), h).toEqual({ reply: "No.", needsSeller: false });
    }
    // A plain owner answer is kept as written, and a listing-backed answer (seller not needed) is never touched.
    expect(sanitizeReply({ reply: "It's ___ tall.", needs_seller: true })).toEqual({ reply: "It's ___ tall.", needsSeller: true });
    expect(sanitizeReply({ reply: "Yes, it comes with two filters.", needs_seller: false }, "yes")).toEqual({ reply: "Yes, it comes with two filters.", needsSeller: false });
    expect(ownerVoiceReply({ reply: "As the listing says, it's 30 inches.", needsSeller: false })).toEqual({ reply: "As the listing says, it's 30 inches.", needsSeller: false });
    expect(hedges.length).toBeGreaterThan(3);
    // The seller's Yes or No rides in the user turn; without one the turn is unchanged.
    const listing = { title: "Coffee maker", description: "Works.", category: null, conditionStars: 4, priceCents: 1500 };
    expect(replyUserText("Filters?", listing, "yes")).toContain("The seller says the answer is YES.");
    expect(replyUserText("Filters?", listing, "no")).toContain("The seller says the answer is NO.");
    expect(replyUserText("Filters?", listing)).not.toContain("The seller says");
    expect(code("supabase/functions/declutter-ai-reply/index.ts")).toMatch(/sanitizeReply\(claudeJson\(await response\.json\(\)\), sellerSays\)/);
  });

  // @mutate src/components/declutter/DeclutterSuggestedReply.tsx | if (needsSeller && !sellerSays) { | if (false) {
  it("FTU-1781: when the listing doesn't say, the seller taps Yes, No or Write my own, and the reply is written from the choice", async () => {
    for (const k of ["dq.ai.ask", "dq.ai.yes", "dq.ai.own", "dq.ai.fromChoice"] as const) {
      expect(esQuestions[k], k).toBeTruthy();
      expect(esQuestions[k], k).not.toBe(enQuestions[k]);
      expect(enQuestions[k], k).not.toContain("—");
    }
    mocks.reply.mockReset();
    mocks.reply.mockImplementation(async (_id, says) =>
      says === "yes" ? { reply: "Yes, it comes with a pack of filters.", needsSeller: false } : { reply: "It comes with ___.", needsSeller: true });
    const onSend = vi.fn();
    const onEdit = vi.fn();
    withQuery(<DeclutterSuggestedReply questionId="q1" sending={false} onSend={onSend} onEdit={onEdit} />);
    expect(await screen.findByText("Your listing doesn't say. What's the answer?")).toBeTruthy();
    // No draft is shown and nothing can be posted until the seller answers.
    expect(screen.queryByText("It comes with ___.")).toBeNull();
    expect(screen.queryByRole("button", { name: "Post this answer" })).toBeNull();
    expect(screen.getByRole("button", { name: "No" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Yes" }));
    expect(await screen.findByText("Yes, it comes with a pack of filters.")).toBeTruthy();
    expect(mocks.reply).toHaveBeenLastCalledWith("q1", "yes");
    expect(screen.getByText("Written from your answer. Check it before you send.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Post this answer" }));
    expect(onSend).toHaveBeenCalledWith("Yes, it comes with a pack of filters.");
    cleanup();

    withQuery(<DeclutterSuggestedReply questionId="q2" sending={false} onSend={onSend} onEdit={onEdit} />);
    fireEvent.click(await screen.findByRole("button", { name: "Write my own" }));
    expect(onEdit).toHaveBeenCalledWith("");
    expect(document.querySelector("[data-suggested-reply]")).toBeNull();
    cleanup();
  });

  // Behaviour runs verbatim in src/test/pglite/fixQueueQ5143.pglite.mjs (ALL PASS; 3 FAILED with NEW_MIGRATION=skip).
  // @mutate supabase/migrations/20261204001900_declutter_free_pick_fallback_notices.sql | IF auth.uid() IS NOT NULL AND auth.uid() = v_seller THEN | IF false THEN
  it("FTU-1335: the giver's own fallback pick sends the giver nothing and tells the asker why they choose again", () => {
    const dir = path.join(ROOT, "supabase/migrations");
    const newest = fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()
      .filter((f) => /CREATE OR REPLACE FUNCTION public\.declutter_take_item\(/i.test(fs.readFileSync(path.join(dir, f), "utf8"))).pop()!;
    expect(newest).toMatch(/_declutter_free_pick_fallback_notices\.sql$/);
    const sql = blankSqlComments(fs.readFileSync(path.join(dir, newest), "utf8"));
    const free = sql.slice(sql.indexOf("IF p_price = 0 THEN"), sql.indexOf("ELSIF p_source = 'buy' THEN"));
    expect(free.length).toBeGreaterThan(200);
    const pick = free.slice(free.indexOf("IF auth.uid() IS NOT NULL AND auth.uid() = v_seller THEN"), free.indexOf("ELSE"));
    expect(pick).toContain("we couldn''t book a pickup from your request");
    expect(pick).not.toContain("Someone claimed your free item");
    const claim = free.slice(free.indexOf("ELSE"));
    expect(claim).toContain("'Someone claimed your free item'");
    expect(claim).toContain("is free and held for you");
  });
});
