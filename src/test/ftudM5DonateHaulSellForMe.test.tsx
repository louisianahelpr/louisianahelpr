/**
 * Declutter first-time-user audit 12-11, lane M5 (donate, haul-away and sell-it-for-me job text):
 * FTUD-99, 101, 102, 103, 104, 105, 106, 107, 108, 109, 153. Each case fails on the code before this lane.
 * FTUD-102's data rewrite is proven in src/test/pglite/ftud102DonationTakesClean.pglite.mjs (3x replay, MUTANT=nomigration red).
 * FTUD-108's fold is in src/components/declutter/sellItForMe.test.tsx.
 *
 * @mutate src/lib/declutter/sellForMe.ts | export function buildSellForMePrefill(lang: JobLang = "en"): SellForMePrefill { | export function buildSellForMePrefill(_lang: JobLang = "en", lang: JobLang = "en"): SellForMePrefill {
 * @mutate src/lib/declutter/jobBlanks.ts |   return v === b.placeholder \|\| v === b.es.placeholder ? "" : v; |   return v === b.placeholder ? "" : v;
 * @mutate src/lib/declutter/movingDayJob.ts |   return { category: "moving", title: MOVING_DAY_TITLE[lang], | return { category: "moving", title: MOVING_DAY_TITLE.en,
 * @mutate src/pages/post-job/FormStep.tsx |           {form.category === "moving" && <MovingDayBlanks | {false && <MovingDayBlanks
 * @mutate src/lib/declutter/haulAwayLink.ts |   return haulAwayItemsSum(sizes) < HAUL_AWAY_MIN_SUGGEST; |   return false;
 * @mutate src/components/declutter/DeclutterDonate.tsx |   const shownId = choose.isPending ? choose.variables ?? null : chosenId; |   const shownId = chosenId;
 * @mutate src/lib/declutter/haulAway.ts |       w.refused, |
 * @mutate src/components/declutter/DeclutterMyListingsView.tsx |       {haulOn && searching && <DonationReceipts />} |
 * @mutate src/pages/posts/postedJobCard/steps/InProgressStep.tsx |           {isSellForMeJob(job.category) && <Suspense fallback={null}><SellForMeListingsWaiting job={job} /></Suspense>} |
 * @mutate src/components/declutter/DeclutterDonate.tsx | block whitespace-pre-line [overflow-wrap:anywhere] | block [overflow-wrap:anywhere]
 * @mutate src/lib/declutter/sellForMe.ts |     photo: "Agregue las fotos a cada anuncio en la app.", |     photo: "Envíe las fotos por el chat.",
 * @mutate src/pages/post-job/useHaulAwayPrefill.ts |       let p = d.buildHaulAwayPrefill(rows, lang); |       let p = d.buildHaulAwayPrefill(rows);
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";

const don = vi.hoisted(() => ({
  partners: [] as unknown[],
  resolveChoose: null as null | (() => void),
  listed: [] as unknown[],
}));
vi.mock("@/lib/declutter/donate", async (orig) => ({
  ...(await orig<object>()),
  fetchDonationPartnersNear: async () => don.partners,
  chooseDonation: () => new Promise<number>((res) => { don.resolveChoose = () => res(1); }),
  fetchMyDonations: async () => [],
}));
vi.mock("@/lib/declutter/listForSeller", async (orig) => ({
  ...(await orig<object>()),
  fetchListedForMe: async () => don.listed,
}));

import { detailsBlocker } from "@/pages/post-job/detailsBlocker";
import { buildSellForMePrefill, fillSellForMeBlank, sellForMeBlankValue, sellForMeDoneNote, SELL_FOR_ME_BLANKS } from "@/lib/declutter/sellForMe";
import { buildMovingDayPrefill, MOVING_DAY_BLANKS } from "@/lib/declutter/movingDayJob";
import { jobBlankValue } from "@/lib/declutter/jobBlanks";
import { buildDonationPrefill, buildHaulAwayPrefill } from "@/lib/declutter/haulAway";
import { haulAwayAtMinimum, haulAwaySuggestedPay } from "@/lib/declutter/haulAwayLink";
import { MovingDayBlanks } from "@/components/postjob/SellForMeBlanks";
import { DonatePicker } from "@/components/declutter/DeclutterDonate";
import { SellForMeListingsWaiting, listingsWaitingForJob } from "@/components/declutter/SellForMeListingsWaiting";
import { enPostJob } from "@/lib/i18n/enPostJob";
import { es } from "@/lib/i18n/es";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { enListForSeller } from "@/lib/i18n/enListForSeller";
import { esListForSeller } from "@/lib/i18n/esListForSeller";
import { enSellForm } from "@/lib/i18n/enSellForm";
import { esSellForm } from "@/lib/i18n/esSellForm";
import type { HaulAwayRow } from "@/lib/declutter/haulAwayParam";

const src = (p: string) => blankComments(readFileSync(join(process.cwd(), p), "utf8"));

function row(over: Partial<HaulAwayRow> = {}): HaulAwayRow {
  return {
    item_id: "11111111-1111-4111-8111-111111111111", title: "Lamp", status: "ended", delivery_size: "small",
    state: "eligible", photo_paths: [], ...over,
  } as unknown as HaulAwayRow;
}

afterEach(() => cleanup());

describe("FTUD-153: pre-filled job text in the poster's language, placeholders matched in both", () => {
  it("Sell it for me writes Spanish for a Spanish poster, and its blanks are read and filled in Spanish", () => {
    const p = buildSellForMePrefill("es");
    expect(p.title).toBe("Ayuda para vender mis cosas");
    expect(p.title.length).toBeLessThanOrEqual(32);
    expect(p.description).toContain("Cuántas cosas: [más o menos cuántas]");
    expect(p.description).not.toMatch(/How many items|Rough size|in the app/);
    expect(detailsBlocker({ title: p.title, description: p.description, category: p.category })).toBe("Replace the [placeholders] to continue");
    const count = SELL_FOR_ME_BLANKS[0];
    expect(sellForMeBlankValue(p.description, count)).toBe("");
    const filled = fillSellForMeBlank(p.description, count, "12");
    expect(filled).toContain("Cuántas cosas: 12");
    expect(sellForMeBlankValue(filled, count)).toBe("12");
    // Emptied again: the Spanish placeholder comes back, not the English one.
    expect(fillSellForMeBlank(filled, count, "")).toContain("Cuántas cosas: [más o menos cuántas]");
    // English is unchanged.
    expect(buildSellForMePrefill().description).toContain("How many items: [about how many]");
  });

  it("the Helpr's done rule has a Spanish line", () => {
    expect(sellForMeDoneNote("en")).toBe("Mark it done once you've sent the listings to the seller for approval.");
    expect(sellForMeDoneNote("es")).not.toBe(sellForMeDoneNote("en"));
    expect(src("src/pages/jobs/jobPage/JobPage.tsx")).toContain("sellForMeDoneNote(lang)");
    expect(src("src/pages/jobs/appliedJobCard/steps/PayoutPrimary.tsx")).toContain("sellForMeDoneNote(lang)");
  });

  it("moving day writes Spanish, title within the cap", () => {
    const p = buildMovingDayPrefill("1", "2026-12-11", "es");
    expect(p.title).toBe("Ayuda el día de la mudanza");
    expect(p.title.length).toBeLessThanOrEqual(32);
    expect(p.description).toContain("Qué hay que mover: [cuartos o muebles grandes]");
    for (const b of MOVING_DAY_BLANKS) expect(jobBlankValue(p.description, b)).toBe("");
  });

  it("haul-away and donation jobs are written in Spanish for a Spanish poster", () => {
    const h = buildHaulAwayPrefill([row()], "es")!;
    expect(h.title).toBe("Llevar: Lamp");
    expect(h.description).toContain("chico, lo carga una persona");
    expect(h.description).not.toMatch(/Pick up|donation center/);
    const d = buildDonationPrefill([row()], { name: "St. Vincent", address: "1 Main St" }, "es")!;
    expect(d.title).toBe("Donar: Lamp");
    expect(d.description.startsWith("Dejar en St. Vincent, 1 Main St.")).toBe(true);
    expect(src("src/pages/post-job/useHaulAwayPrefill.ts")).toContain("d.buildHaulAwayPrefill(rows, lang)");
  });

  it("haul-away's toasts and Post a job banner come from the dictionary, with Spanish for each", () => {
    const hook = src("src/pages/post-job/useHaulAwayPrefill.ts");
    for (const english of ["Couldn't load your items", "Couldn't find the charity", "already booked", "can't be hauled away", "couldn't be included", "Couldn't load the pickup address"]) {
      expect(hook, english).not.toContain(english);
    }
    expect(src("src/pages/post-job/FormStep.tsx")).not.toContain("Haul-away for {form");
    const keys = Object.keys(enPostJob).filter((k) => k.startsWith("postJob.haul."));
    expect(keys.length).toBeGreaterThan(8);
    for (const k of keys) {
      const esWord = (es as Record<string, string>)[k];
      expect(esWord, k).toBeTruthy();
      expect(esWord, k).not.toBe((enPostJob as Record<string, string>)[k]);
    }
  });
});

describe("FTUD-99: the moving-day job's blanks are their own fields", () => {
  it("a box and two chip rows write into the description's lines", () => {
    let desc = buildMovingDayPrefill("1", "2026-12-11").description;
    const set = (v: string) => { desc = v; };
    const { rerender } = render(<MovingDayBlanks description={desc} setDescription={set} />);
    const box = document.querySelector<HTMLInputElement>("#moving-day-what")!;
    expect(box).not.toBeNull();
    fireEvent.change(box, { target: { value: "Bedroom set" } });
    rerender(<MovingDayBlanks description={desc} setDescription={set} />);
    fireEvent.click(screen.getByRole("button", { name: "Stairs" }));
    rerender(<MovingDayBlanks description={desc} setDescription={set} />);
    fireEvent.click(screen.getByRole("button", { name: "Yes" }));
    expect(desc).toContain("What needs moving: Bedroom set");
    expect(desc).toContain("Stairs or an elevator: Stairs");
    expect(desc).toContain("Truck needed: Yes");
    expect(detailsBlocker({ title: "Help on moving day", description: desc, category: "moving" })).toBeNull();
  });

  it("draws nothing on a moving job without the lines (a haul-away job), and is wired into Details", () => {
    const { container } = render(<MovingDayBlanks description="Pick up this item" setDescription={() => {}} />);
    expect(container.innerHTML).toBe("");
    expect(src("src/pages/post-job/FormStep.tsx")).toContain('form.category === "moving" && <MovingDayBlanks');
  });
});

describe("FTUD-101: the haul-away minimum is explained", () => {
  it("one small item sits at the one-trip minimum and the card says why, in both languages", () => {
    expect(haulAwaySuggestedPay(["small"])).toBe(40);
    expect(haulAwayAtMinimum(["small"])).toBe(true);
    expect(haulAwayAtMinimum(["xl"])).toBe(false);
    expect(enDeclSell["dsl.haul.minNote" as keyof typeof enDeclSell]).toMatch(/one trip at any distance/);
    expect(esDeclSell["dsl.haul.minNote" as keyof typeof esDeclSell]).toBeTruthy();
    expect(src("src/components/declutter/DeclutterHaulAway.tsx")).toContain('t("dsl.haul.minNote"');
  });
});

describe("FTUD-103: a charity pick shows at once and holds the post button while it saves", () => {
  beforeEach(() => {
    don.partners = [{ id: "p1", name: "St. Vincent", address: "1 Main St", parish: "EBR", takes: "Furniture", miles: 2, chosen: false }];
    don.resolveChoose = null;
  });

  it("the donation path is handed up before the save answers, and saving is reported", async () => {
    const paths: (string | null)[] = [];
    const saving: boolean[] = [];
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <MemoryRouter><QueryClientProvider client={qc}>
        <DonatePicker itemIds={["11111111-1111-4111-8111-111111111111"]} onPostPath={(p) => paths.push(p)} onSaving={(s) => saving.push(s)} />
      </QueryClientProvider></MemoryRouter>,
    );
    fireEvent.click(await screen.findByText("St. Vincent"));
    await waitFor(() => expect(paths[paths.length - 1]).toMatch(/donate=1/));
    expect(don.resolveChoose).not.toBeNull(); // still saving
    expect(saving[saving.length - 1]).toBe(true);
    await act(async () => { don.resolveChoose!(); });
    await waitFor(() => expect(saving[saving.length - 1]).toBe(false));
    expect(src("src/components/declutter/DeclutterHaulAway.tsx")).toContain('data-haul-away-post="saving"');
  });
});

describe("FTUD-104: the donation job carries what the charity takes and a refused-item step", () => {
  it("names what they take and what to do with a refused item, and promises nothing about the receipt", () => {
    const d = buildDonationPrefill([row()], { name: "St. Vincent", address: "1 Main St", takes: "Furniture, clothes" })!;
    expect(d.description).toContain("What they take: Furniture, clothes");
    expect(d.description).toContain("If they won't take something, don't leave it there.");
    expect(d.description).not.toMatch(/receipt/i);
    expect(d.description.length).toBeLessThanOrEqual(1000);
  });
});

describe("FTUD-105: donation receipts are easy to find", () => {
  it("the picker names the Selling tab, and a search keeps the receipts on screen", () => {
    expect(enDeclSell["dsl.don.receipt"]).toBe("You get a receipt on your Selling tab");
    expect(esDeclSell["dsl.don.receipt"]).toContain("Vendiendo");
    const home = [src("src/components/declutter/DeclutterHomeView.tsx"), src("src/components/declutter/DeclutterMyListingsView.tsx")].join("\n");
    expect(home).toContain("{haulOn && searching && <DonationReceipts />}");
  });
});

describe("FTUD-106: a Sell it for me job points the poster at its listings before Approve and release", () => {
  it("counts this job's listings waiting, links to them and says when the time is paid", async () => {
    expect(listingsWaitingForJob([{ job_id: "j1" }, { job_id: "j2" }, { job_id: "j1" }], "j1")).toBe(2);
    don.listed = [{ job_id: "j1" }, { job_id: "j1" }, { job_id: "other" }];
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<MemoryRouter><QueryClientProvider client={qc}>
      <SellForMeListingsWaiting job={{ id: "j1", category: "declutter_help", poster_completed_at: null }} />
    </QueryClientProvider></MemoryRouter>);
    expect(await screen.findByText(/2 listings are waiting for your OK\./)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Review them" }).getAttribute("href")).toBe("/declutter?tab=selling");
    expect(screen.getByText(enListForSeller["lfs.wait.pay"])).toBeTruthy();
    expect(esListForSeller["lfs.wait.pay" as keyof typeof esListForSeller]).toBeTruthy();
    expect(src("src/pages/posts/postedJobCard/steps/InProgressStep.tsx")).toContain("<SellForMeListingsWaiting job={job} />");
  });
});

describe("FTUD-109: the local-business choice says their terms differ", () => {
  it("in both languages", () => {
    expect(enSellForm["gh.businessMoney"]).toMatch(/own terms \(often a share of the sale\)/);
    expect(esSellForm["gh.businessMoney" as keyof typeof esSellForm]).toMatch(/una parte de la venta/);
  });
});

describe("FTUD-102: the charity's Takes text keeps only what they accept, hours on their own line", () => {
  it("the cleanup migration drops phone numbers and pickup offers, and the picker shows the hours line as a line", () => {
    const mig = readFileSync(join(process.cwd(), "supabase/migrations/20261211235130_ftud_102_donation_partner_takes_clean.sql"), "utf8");
    const news = [...mig.matchAll(/'::uuid,\s*'(?:[^']|'')*',\s*E?'((?:[^']|'')*)'\)/g)].map((m) => m[1]);
    expect(news.length).toBeGreaterThan(10);
    for (const t of news) {
      expect(t).not.toMatch(/\(\d{3}\)|\bcall\b|pickup|pick up|trailer/i);
      expect(t.length).toBeLessThanOrEqual(300);
    }
    expect(news.filter((t) => t.includes("\\nHours: ")).length).toBe(6);
    expect(src("src/components/declutter/DeclutterDonate.tsx")).toContain("block whitespace-pre-line [overflow-wrap:anywhere]");
  });
});

describe("FTUD-107: the Sell it for me job says photos go into the listings in the app, not the chat", () => {
  it("in both languages", () => {
    for (const lang of ["en", "es"] as const) {
      const d = buildSellForMePrefill(lang).description;
      expect(d).not.toMatch(/chat/i);
    }
    expect(buildSellForMePrefill("en").description).toContain("Add the photos to each listing in the app.");
    expect(buildSellForMePrefill("es").description).toContain("Agregue las fotos a cada anuncio en la app.");
  });
});
