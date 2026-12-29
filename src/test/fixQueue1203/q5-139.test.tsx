/**
 * Fix queue 12-03, Q5-139 (Declutter) + Q5-136 (Jobs): Low polish findings. One test per finding, named by its id;
 * copy-only ones share a test.
 *
 * @mutate src/pages/jobs/appliedJobCard/crewLeaveCopy.ts | return turningDown ? `${base} ${wordInLang("jw.crewDeclineNoStrike", "Turning it down isn't a strike.")}` : base; | return base;
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { __resetLangForTests } from "@/lib/i18n/language";
import { es } from "@/lib/i18n/es";
import { en } from "@/lib/i18n/en";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { STATUSES } from "@/components/job-card/trackerSteps";
import { closedCardLabel } from "@/pages/jobs/appliedJobCard/appliedJobCardHelpers";
import { crewLeaveDescription } from "@/pages/jobs/appliedJobCard/crewLeaveCopy";
import { HELPER_WAIT } from "@/components/job-card/jobStatusLine";
import { cartLinePriceLabel } from "@/components/declutter/DeclutterCartWords";
import { CartThumb } from "@/components/declutter/CartThumb";
import { CheckoutPickupTime } from "@/components/declutter/CheckoutPickupTime";
import { BunchIntake } from "@/components/declutter/DeclutterBunchIntake";
import { EndedLine } from "@/components/declutter/BuyingOrders";
import { fetchMyMissedCheckoutStrikeItems } from "@/lib/declutter/strikes";
import type { CartLine } from "@/lib/declutter/api";
import type { PickupDay } from "@/lib/declutter/pickupSlots";

/** FTU-1175: the strikes rows the mocked table holds, and the filters the last read used. */
const strikeDb = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  calls: [] as { op: string; col?: string; val?: unknown }[],
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => {
  let out = [...strikeDb.rows];
  const chain = {
    select: (cols: string) => { strikeDb.calls.push({ op: "select", val: cols }); return chain; },
    eq: (col: string, val: unknown) => { strikeDb.calls.push({ op: "eq", col, val }); out = out.filter((r) => r[col] === val); return chain; },
    is: (col: string, val: unknown) => { strikeDb.calls.push({ op: "is", col, val }); out = out.filter((r) => (r[col] ?? null) === val); return chain; },
    in: (col: string, vals: unknown[]) => { strikeDb.calls.push({ op: "in", col, val: vals }); out = out.filter((r) => vals.includes(r[col])); return chain; },
    then: (res: (v: { data: unknown; error: null }) => unknown) => res({ data: out, error: null }),
  };
  return chain;
}, rpc: async () => ({ data: null, error: null }), storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: "" } }) }) } } }));

const code = (f: string) => blankComments(readFileSync(resolve(process.cwd(), f), "utf8"));
const key = (k: string) => (en as Record<string, string>)[k];
const esKey = (k: string) => (es as Record<string, string>)[k];
/** A key in both languages, with real Spanish (not the English copied over). */
const bothLanguages = (k: string) => {
  expect(key(k), `${k} en`).toBeTruthy();
  expect(esKey(k), `${k} es`).toBeTruthy();
  expect(esKey(k), `${k} still English`).not.toBe(key(k));
};

afterEach(() => {
  cleanup();
  __resetLangForTests();
});

describe("Q5-136 Jobs", () => {
  it("FTU-0344 FTU-0538: turning down a crew spot says it isn't a strike; leaving keeps 'Stay on crew' beside 'Leave crew'", () => {
    expect(code("src/pages/jobs/appliedJobCard/CrewMemberSection.tsx")).toContain('turningDown={step === "confirm"}');
    const src = code("src/pages/jobs/appliedJobCard/CrewLeaveDialog.tsx");
    // Q1-29 review (JOB-498) moved the dialog sentence into crewLeaveCopy.ts (no hiring promise on an in_progress
    // crew); the turn-down still adds the no-strike line, and leaving does not.
    expect(src).toContain('description={crewLeaveDescription(job, turningDown)}');
    expect(code("src/pages/jobs/appliedJobCard/crewLeaveCopy.ts")).toContain('turningDown ? `${base} ${wordInLang("jw.crewDeclineNoStrike", "Turning it down isn\'t a strike.")}` : base');
    for (const status of ["open", "accepted", "in_progress"]) {
      expect(crewLeaveDescription({ status, title: "Move" }, true)).toMatch(/ Turning it down isn't a strike\.$/);
      expect(crewLeaveDescription({ status, title: "Move" }, false)).not.toContain("strike");
    }
    expect(src).toContain('secondaryLabel={turningDown ? "Cancel" : wordInLang("jw.crewStay", "Stay on crew")}');
    expect(src).not.toContain('secondaryLabel="Cancel"');
    expect(key("jw.crewDeclineNoStrike")).toBe("Turning it down isn't a strike.");
    expect(key("jw.crewStay")).toBe("Stay on crew");
    bothLanguages("jw.crewDeclineNoStrike");
    bothLanguages("jw.crewStay");
  });

  it("FTU-0336: the empty read-back says where to add a message; 'cert' is spelled out; 5 files says the limit", () => {
    const src = code("src/pages/jobs/appliedJobCard/PendingApplicationSection.tsx");
    expect(src).not.toContain("No message yet — add one");
    expect(src).not.toContain('"Add cert or work sample"');
    expect(src).toContain('wordInLang("jw.noMessageYet", "No message yet. Tap Edit application to add one.")');
    expect(src).toContain('wordInLang("jw.addCertOrSample", "Add a certificate or work sample")');
    expect(src).toMatch(/\(app\.attachment_urls \|\| \[\]\)\.length >= 5 && \(\s*<p[^>]*>\{wordInLang\("jw\.upToFiveFiles", "Up to 5 files\."\)\}/);
    for (const k of ["jw.noMessageYet", "jw.addCertOrSample", "jw.upToFiveFiles"]) bothLanguages(k);
  });

  it("FTU-0338: one name for not being picked, on the card, the strip and the job page", () => {
    expect(closedCardLabel({ status: "rejected", closed_reason: null })).toBe("Not picked this time");
    expect(HELPER_WAIT.not_selected.detail).toBe("Not picked this time");
    expect(key("cl.h.not_selected")).toBe("Not picked this time");
    expect(esKey("cl.h.not_selected")).toBe(esKey("jl.notPicked"));
    // JOB-148 (Q4-38): the page reads the card's own words (closedCardLabel), whose fallback is this name.
    expect(code("src/pages/jobs/jobPage/viewerState.ts")).toContain("status: closedCardLabel(app) }");
    expect(code("src/pages/jobs/AppliedJobCard.tsx")).toContain('wordInLang("jl.notPicked", "Not picked this time")');
  });

  it("FTU-0526: the revision step's after-photo chip asks for a photo of the fix, never a tick and 'After (1)'", () => {
    const ask = code("src/pages/jobs/appliedJobCard/steps/HelperPhotoAsk.tsx");
    const rev = ask.slice(ask.indexOf('if (step === "revision")'), ask.indexOf("const afterThenDone"));
    expect(rev).toContain('label={wordInLang("jw.photoOfFix", "Add photo of the fix")}');
    expect(rev).toContain("askAgain");
    const proof = code("src/components/PhotoProof.tsx");
    expect(proof).toContain("triggerLabel && (!hasPhotos || askAgain)");
    expect(proof).toContain('jobActionChipStyle(hasPhotos && !askAgain ? "done" : "edit")');
    bothLanguages("jw.photoOfFix");
  });

  it("V-134: the empty Posted tab's quotes block starts at the page's 16px edge, not 32px", () => {
    const page = code("src/components/job-card/JobListPage.tsx");
    expect(page).not.toContain('className="mx-4 mt-3"');
    expect(page).toContain('<JobListQuotesSlot tab={tab} className="mt-3" postedEmpty=');
  });
});

describe("Q5-139 Declutter", () => {
  it("FTU-1077: a cart line with no photo shows the category icon, never a blank grey box", () => {
    const { container } = render(<CartThumb />);
    expect(container.querySelector("[data-cart-thumb] [data-photo-placeholder]")).not.toBeNull();
  });

  it("FTU-0791: checkout's pickup day and time are radio pills, like seller delivery's", () => {
    const days: PickupDay[] = [{ ymd: "2026-12-04", label: "Fri Dec 4", slots: [{ iso: "2026-12-04T15:00:00.000Z", label: "9:00 AM" }] }] as PickupDay[];
    render(<CheckoutPickupTime days={days} porch={false} value={null} onPick={() => {}} />);
    expect(screen.getAllByRole("radiogroup")).toHaveLength(2);
    expect(screen.getByRole("radio", { name: "Fri Dec 4" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "9:00 AM" })).toHaveAttribute("aria-checked", "false");
  });

  it("FTU-1243: Sell a bunch uses the one-item words and condition chips, in the narrow column", () => {
    expect(key("lp.bc.description")).toBe("Details");
    expect(key("lp.bc.writeForMe")).toBe("Write my listing");
    expect(esKey("lp.bc.description")).toBe(esKey("lp.ed.description"));
    expect(esKey("lp.bc.writeForMe")).toBe(esKey("aid.write"));
    expect([code("src/components/declutter/DeclutterBunchView.tsx"), code("src/components/declutter/DeclutterBunchPhotosStep.tsx")].join("\n")).toContain('<AppPage title={pageTitle} backTo="/declutter?view=selling" narrow>');
    const card = code("src/components/declutter/DeclutterBunchCard.tsx");
    expect(card).toContain('<ChipGroup label={t("lp.bc.condition")}');
    expect(card).not.toContain("id={`cond-${id}`}");
  });

  it("FTU-0879 FTU-1245: bunch sorting says its progress once (ReadingPhotos), not three times", () => {
    render(<BunchIntake keys={["a", "b"]} urls={new Map()} ready={1} total={2} />);
    expect(screen.queryByRole("status")).toBeNull();
    expect(document.querySelectorAll("[data-bunch-intake-photo]")).toHaveLength(2);
    const bar = code("src/components/declutter/DeclutterBunchBar.tsx");
    expect(bar).not.toContain("sortProgressLine(");
  });

  it("FTU-1246: Add photos leads the page, the list step never says 'List 0 items', and a good result isn't 'What happened'", async () => {
    const view = [code("src/components/declutter/DeclutterBunchView.tsx"), code("src/components/declutter/DeclutterBunchPhotosStep.tsx")].join("\n");
    expect(view).toContain('variant={photos.length > 0 ? "outline" : "default"}');
    expect(code("src/components/declutter/DeclutterBunchListStep.tsx")).toContain('readyCount === 0 ? "lp.b.titleNone"');
    // FTUD-232: the heading leads with the live count; nothing live is "Almost there: being checked" or "These didn't list".
    const { resultsHeading } = await import("@/components/declutter/DeclutterBunchResults");
    expect(resultsHeading(2, 0)).toBe("2 listings are up");
    expect(resultsHeading(1, 3)).toBe("1 listing is up");
    expect(resultsHeading(0, 2)).toBe("Almost there: being checked");
    expect(resultsHeading(0, 0)).toBe("These didn't list");
    expect(key("lp.b.titleNone")).toBe("{step}. List your items");
    expect(key("lp.rs.headUp")).toBe("{n} listings are up");
    bothLanguages("lp.b.titleNone");
    for (const k of ["lp.rs.headUp", "lp.rs.headUp1", "lp.rs.headChecking", "lp.rs.head"]) bothLanguages(k);
  });

  it("FTU-0880: saved drafts sit after the photo and check steps, with an outline button", () => {
    // 12-12: the photo step (id="bunch-photos") is DeclutterBunchPhotosStep, mounted in the view as <BunchPhotosStep.
    expect(code("src/components/declutter/DeclutterBunchPhotosStep.tsx")).toContain('<BunchSection id="bunch-photos"');
    const view = code("src/components/declutter/DeclutterBunchView.tsx");
    const drafts = view.indexOf("<BunchDraftsSection");
    expect(view.indexOf("<BunchPhotosStep ")).toBeGreaterThan(-1);
    expect(drafts).toBeGreaterThan(view.indexOf("<BunchPhotosStep "));
    expect(drafts).toBeGreaterThan(view.indexOf('id="bunch-check"'));
    // FTUD-231: and under the final List step, headed "Also list your saved drafts" once that step shows.
    expect(drafts).toBeGreaterThan(view.indexOf("<BunchListStep"));
    expect(code("src/components/declutter/BunchDraftsSection.tsx")).toContain('t(listStepShown ? "lp.dr.headAlso" : "lp.dr.head")');
    expect(key("lp.dr.headAlso")).toBe("Also list your saved drafts");
    bothLanguages("lp.dr.headAlso");
    expect(code("src/components/declutter/BunchDraftsSection.tsx")).toContain('<Button type="button" variant="outline" className="rounded-full" disabled={busy || going.length === 0}');
  });

  it("FTU-0795: 'See Marie's items' has a target before the seller's rows load", () => {
    // DEC-042 (Q1-16) moved the target up to the item page's rows wrapper, drawn from the first paint for every
    // non-seller (before afterPaint too), with the waiting skeleton inside it; one id on the page.
    const view = [code("src/components/declutter/DeclutterItemView.tsx"), code("src/components/declutter/declutterItemLazy.tsx"), code("src/components/declutter/useItemSellerReads.ts")].join("\n");
    const wrap = view.indexOf('<div id="declutter-more-from-seller"');
    expect(wrap).toBeGreaterThan(-1);
    expect(view.indexOf("<DeclutterItemRows", wrap)).toBeGreaterThan(wrap);
    const rows = code("src/components/declutter/DeclutterItemRows.tsx");
    expect(rows).toContain("<div ref={spot} className");
    expect(rows).not.toContain('id="declutter-more-from-seller"');
  });

  it("FTU-0869: switches that act at once live outside the Save card, and say they act now", () => {
    const defaults = code("src/components/declutter/DeclutterListingDefaults.tsx");
    const card = defaults.slice(defaults.indexOf('data-listing-defaults=""'), defaults.indexOf("useLeaveWarning(unsaved: boolean)"));
    const cardClose = card.indexOf("    </div>\n    ");
    expect(cardClose).toBeGreaterThan(-1);
    expect(card.indexOf("<OffersForAllListings")).toBeGreaterThan(cardClose);
    expect(card.indexOf("<SellerDeliveryDetails")).toBeGreaterThan(cardClose);
    expect(key("decl.ofa.allOnN")).toBe("Turn offers on for all {n} now");
    expect(key("decl.ofa.allOffN")).toBe("Turn offers off for all {n} now");
    bothLanguages("decl.ofa.allOnN");
    bothLanguages("decl.ofa.allOffN");
  });

  it("FTU-1784 FTU-0732: meetup spot kinds, miles, the map, Show list and Free read in Spanish too", () => {
    expect(code("src/components/declutter/DeclutterMeetup.tsx")).toContain("{kindWords(s.kind)} · {s.address}");
    for (const k of ["police", "store", "other", "seller"]) bothLanguages(`decl.mk.${k}`);
    const KEYS = ["decl.mf.device", "decl.mf.zip", "decl.mf.zipArea", "decl.mf.profile", "decl.mf.parish", "decl.mf.noZip", "decl.mf.useLoc", "decl.mf.finding", "decl.mf.tryAgain", "decl.mf.useMine",
      "decl.map.failed", "decl.map.retry", "decl.map.loading", "decl.map.off", "decl.map.stillList", "decl.map.none", "decl.map.rough", "decl.map.closePreview", "decl.showList", "decl.fv.failed", "decl.fv.offline"];
    for (const k of KEYS) bothLanguages(k);
    const HARD: Record<string, string[]> = {
      "src/components/declutter/DeclutterMilesFrom.tsx": ['"Miles from where you are"', '"Use my location"', "Finding you…</p>", '"Use your location to see how far items are"'],
      "src/components/declutter/DeclutterMap.tsx": ["Loading map…</p>", '"Close preview"', "Every item is still in the list.</p>", "Try again</Button>"],
      "src/components/declutter/DeclutterBrowseView.tsx": ["            Show list\n"],
      "src/components/declutter/DeclutterFreeView.tsx": ['"We couldn\'t load free items."', '"Nothing free right now."'],
    };
    for (const [f, words] of Object.entries(HARD)) {
      const src = code(f);
      for (const w of words) expect(src, `${f}: ${w}`).not.toContain(w);
    }
  });

  it("FTU-1175: an ended checkout that gave a strike says so", () => {
    const line = {
      line_id: "l1", item_id: "i1", item_title: "Oak chair", my_side: "buyer", seller_id: "s1", price_cents: 2500, status: "missed",
      checkout_by: "2026-12-01T00:00:00Z", order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null, porch_ok: false,
      closed_at: "2026-12-01T00:00:00Z",
    } as unknown as CartLine;
    const struck = render(<ul><EndedLine line={line} struck /></ul>);
    expect(struck.container.textContent).toContain("Nothing was charged. This counted as a strike.");
    cleanup();
    const plain = render(<ul><EndedLine line={line} /></ul>);
    expect(plain.container.textContent).toContain("Nothing was charged.");
    expect(plain.container.textContent).not.toContain("strike");
    bothLanguages("dbuy.end.struck");
    expect(code("src/components/declutter/DeclutterBuyingViews.tsx")).toContain("struck={struck.data?.has(l.line_id) ?? false}");
  });

  it("FTU-1175: two missed lines on one item, only the struck line says it counted", async () => {
    // An accepted offer on the chair ran out (strike, line l1); later a Buy now on the same chair was backed out of
    // (no strike, line l2). Only l1's row may say it counted.
    strikeDb.rows = [{ user_id: "u1", reason: "missed_checkout", removed_at: null, item_id: "i1", cart_line_id: "l1" }];
    strikeDb.calls = [];
    const set = await fetchMyMissedCheckoutStrikeItems("u1", ["l1", "l2"]);
    expect(strikeDb.calls).toContainEqual({ op: "in", col: "cart_line_id", val: ["l1", "l2"] });
    const base = {
      item_id: "i1", item_title: "Oak chair", my_side: "buyer", seller_id: "s1", price_cents: 2500, status: "missed",
      checkout_by: "2026-12-01T00:00:00Z", order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null, porch_ok: false,
      closed_at: "2026-12-01T00:00:00Z",
    };
    const lines = [{ ...base, line_id: "l1" }, { ...base, line_id: "l2" }] as unknown as CartLine[];
    const { container } = render(<ul>{lines.map((l) => <EndedLine key={l.line_id} line={l} struck={set.has(l.line_id)} />)}</ul>);
    const rows = [...container.querySelectorAll("ul > li")];
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain("This counted as a strike.");
    expect(rows[1].textContent).not.toContain("strike");
    strikeDb.rows = [];
  });
});

describe("Q5-139 + Q5-136, second pass", () => {
  it("FTU-1070: a one-item line reads the fee-included total and the summary's first row is the seller's price, not 'Item'", () => {
    const line = { price_cents: 2500, source: "listing" } as unknown as CartLine;
    expect(cartLinePriceLabel(line, 1, "Trade", "Free")).toBe("$26.95");
    expect(en["dbuy.sum.item"]).toBe("Seller's price");
    expect(es["dbuy.sum.item"]).toBe("Precio del vendedor");
  });


  it("FTU-0835: the porch notice names the item and says I got it, in the newest declutter_porch_photo", () => {
    const def = effectiveDefs(resolve(process.cwd(), "supabase/migrations")).get("declutter_porch_photo");
    const body = blankSqlComments(def?.stmt ?? "").replace(/\s+/g, " ");
    expect(body.length).toBeGreaterThan(800);
    expect(body).toContain("format('The seller put %s out. Pick it up, then tap I got it in Buying.', public.declutter_order_items_named(o.id))");
    expect(body).not.toContain("Take a photo when you pick it up");
    expect(body).toContain("'It''s on the porch: pick it up today'");
  });

  it("FTU-1171: the paid order's meetup panel makes no safety claim and wears no shield", () => {
    const src = code("src/components/declutter/DeclutterMeetup.tsx");
    const panel = src.slice(src.indexOf("export function MeetupPanel"));
    expect(panel).not.toContain("Meet at a safe spot");
    expect(panel).not.toContain("ShieldCheck");
    expect(panel).toContain('wordInLang("decl.meetWhere", "Where you\'ll meet")');
    expect(key("decl.meetWhere")).toBe("Where you'll meet");
    bothLanguages("decl.meetWhere");
  });

  it("FTU-0343: the tracker's step after Offered is Hired, the job page's word, so it never reads Accepted then Confirmed", () => {
    expect(STATUSES.map((s) => s.label).slice(0, 3)).toEqual(["Offered", "Hired", "Confirmed"]);
  });
});
