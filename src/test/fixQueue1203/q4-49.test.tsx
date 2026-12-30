/**
 * Fix queue 12-03, Q4-49 (Declutter: Helpr add-ons, manager mode and moving sale).
 *
 * DEC-533 (server): migration 20261209235900_declutter_manager_told_of_offers_questions.sql, proof
 * src/test/pglite/declutterManagerToldQ449.pglite.mjs (ALL PASS applied 3x; 6 FAIL with NEW_MIGRATION=skip).
 * DEC-535, DEC-527, DEC-539 (server): migration 20261209180500_declutter_addons_q4_49.sql. Behaviour proof is
 * src/test/pglite/declutterAddonsQ449.pglite.mjs (ALL PASS applied 3x; 5 FAIL with NEW_MIGRATION=skip). This file pins
 * the newest definitions so a later restatement cannot quietly drop them.
 * DEC-539 (client): PaymentSuccess's link retry no longer leads with "isn't showing" as if the post failed.
 * V-140: the finished job's Tip says it is optional, and the card (and the job page, which draws the card's own
 * words above its row) says who gets the tip.
 *
 * @mutate supabase/migrations/20261209180500_declutter_addons_q4_49.sql |   WHEN (NEW.payment_status::text IN ('refunded', 'cancelled') AND |   WHEN (NEW.payment_status::text IN ('refunded') AND
 * @mutate supabase/migrations/20261211230000_q5_31_free_ask_times_and_haul_away_words.sql |  AND COALESCE(NEW.cancellation_fee_status::text, '') <> 'charged'; | ;
 * @mutate src/pages/post-job/useTellPendingSetupLink.ts |       toast.warning( |       toast.error(
 * @mutate supabase/migrations/20261209180500_declutter_addons_q4_49.sql |   WHEN (NEW.fee_policy <> 'full_seller_pays_fee') |   WHEN (false)
 * @mutate supabase/migrations/20261215092000_dec520_move_job_tells_seller.sql |      AND NOT (v_payment = 'escrow' AND v_created > now() - interval '2 hours') THEN |      THEN
 * @mutate src/pages/post-job/useTellPendingSetupLink.ts | "Your Helpr job is posted" | "Your job posted, but it isn’t showing on your Declutter purchase"
 * @mutate src/pages/posts/postedJobCard/steps/CompletedStep.tsx | label={wordInLang("jw.page.tipOptional", "Tip (optional)")} | label="Tip"
 * @mutate src/components/job-card/jobStepMenu.tsx |     const full = p.aloneLabel ?? p.label; |     const full = p.label;
 * V-139: on the job page the card's lone Tip fills the bar from md (no 240px pill on the right) and wears its full
 * words, "Add a tip for Hallie (optional)"; beside another button it reads "Tip".
 * @mutate src/pages/jobs/jobPage/JobPageActionRow.tsx | const LONE_CARD_LEAD_ROW = "flex w-full items-center gap-2 [&>[data-row-cell]]:min-w-0 [&>[data-row-cell]]:flex-1"; | const LONE_CARD_LEAD_ROW = "flex w-full items-center gap-2 [&>[data-row-cell]]:min-w-0 [&>[data-row-cell]]:flex-1 md:justify-end md:[&>[data-row-cell]]:max-w-[240px]";
 * @mutate src/pages/jobs/jobPage/JobPageActionRow.tsx |   const cardLeadAlone = cardLead && !rowHasSecond(extras, cardCount, cardInMenu); |   const cardLeadAlone = false;
 * @mutate src/components/job-card/JobStepCard.tsx | <MenuAction chip={menuLead} lead pair={!menu.leadAlone} className="w-full" /> | <MenuAction chip={menuLead} lead pair className="w-full" />
 * @mutate src/components/ui/pairLabel.ts |   [/^Tip \(optional\)$/, "Tip"],\n |
 * @mutate src/pages/posts/postedJobCard/steps/CompletedStep.tsx |       ) : offerTip ? ( |       ) : false ? (
 * @mutate supabase/migrations/20261209235900_declutter_manager_told_of_offers_questions.sql |     IF NOT FOUND OR o.status <> 'open' OR o.awaiting <> 'seller' OR o.is_seed THEN |     IF NOT FOUND THEN
 * @mutate supabase/migrations/20261209235900_declutter_manager_told_of_offers_questions.sql |   IF v_manager IS NULL OR v_manager = p_other THEN |   IF v_manager IS NULL THEN
 * @mutate supabase/migrations/20261211060000_q4_49_declutter_manager_told_only_when_new.sql |   AFTER UPDATE ON public.declutter_offers\n  DEFERRABLE INITIALLY DEFERRED |   AFTER UPDATE ON public.declutter_offers\n  DEFERRABLE INITIALLY IMMEDIATE
 * @mutate supabase/migrations/20261211060000_q4_49_declutter_manager_told_only_when_new.sql |     AND (OLD.status IS DISTINCT FROM NEW.status OR |     AND (true OR
 * @mutate supabase/migrations/20261211060000_q4_49_declutter_manager_told_only_when_new.sql |   WHEN (NEW.status = 'paid' AND NOT NEW.is_seed)\n  EXECUTE | 
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { render, renderHook, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { blankSqlComments } from "../helpers/blankNonCode";
import type { Job } from "@/components/job-card/activityConstants";
import type { PosterStepCtx } from "@/pages/posts/postedJobCard/steps/posterStepContract";
import { enJobWorking } from "@/lib/i18n/enJobWorking";
import { esJobWorking } from "@/lib/i18n/esJobWorking";

const linkSetupJob = vi.fn<(orderId: string, jobId: string) => Promise<boolean>>();
const toastWarn = vi.fn();
vi.mock("@/lib/declutter/setupHelpr", () => ({ linkSetupJob: (o: string, j: string) => linkSetupJob(o, j) }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { warning: (...a: unknown[]) => toastWarn(...a) }) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/chunkReload", () => ({ backgroundImport: <T,>(load: () => Promise<T>) => load() }));
vi.mock("@/hooks/useHelprTakesTips", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useHelprTakesTips")>()),
  useHelprTakesTips: () => null,
}));

import { rememberPendingSetupLink } from "@/lib/declutter/setupLinkPending";
import { useTellPendingSetupLink } from "@/pages/post-job/useTellPendingSetupLink";
import { CompletedStep } from "@/pages/posts/postedJobCard/steps/CompletedStep";
import { JobPageActionRow } from "@/pages/jobs/jobPage/JobPageActionRow";
import { JobStepMenuContext } from "@/components/job-card/jobStepMenu";
import { pairLabel } from "@/components/ui/pairLabel";

const ROOT = join(__dirname, "../../..");
const MIG = join(ROOT, "supabase/migrations");

/** The newest CREATE matching `re` (a function: to its dollar-quote close; a trigger: to its `;`) across every migration, comments blanked. */
const MIGRATIONS = readdirSync(MIG)
  .filter((x) => x.endsWith(".sql"))
  .sort()
  .map((file) => ({ file, sql: blankSqlComments(readFileSync(join(MIG, file), "utf8")) }));

function newest(re: RegExp, dollarBody: boolean): { file: string; text: string } {
  let hit: { file: string; text: string } | null = null;
  for (const { file, sql } of MIGRATIONS) {
    const m = [...sql.matchAll(re)].slice(-1)[0];
    if (!m) continue;
    const rest = sql.slice(m.index);
    const tag = dollarBody ? /\bAS\s+(\$\w*\$)/i.exec(rest) : null;
    const end = tag ? rest.indexOf(tag[1], tag.index + tag[0].length) : 0;
    hit = { file, text: rest.slice(0, rest.indexOf(";", end) + 1) };
  }
  if (!hit) throw new Error(`no migration matches ${re}`);
  return hit;
}
const fn = (name: string) => newest(new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi"), true);
const trigger = (name: string) => newest(new RegExp(`CREATE\\s+TRIGGER\\s+${name}\\b`, "gi"), false);

describe("Q4-49 server fixes (newest definitions)", () => {
  it("DEC-535 a voided hold on a cancelled haul-away job fires the put-back trigger, and the notice says nothing was charged", () => {
    const t = trigger("trg_declutter_haul_away_job_refunded").text;
    expect(t).toMatch(/WHEN\s*\(NEW\.payment_status::text IN \('refunded', 'cancelled'\)/);
    expect(t).toMatch(/NEW\.status::text IN \('completed', 'disputed', 'cancelled'\)/);
    const body = fn("declutter_haul_away_job_refunded").text;
    expect(body).toContain("NEW.payment_status::text = 'cancelled'");
    expect(body).toContain("cancelled and nothing was charged");
    // Review: a 'cancelled' job whose cancellation fee was kept is not "nothing was charged".
    expect(body).toContain("v_voided boolean := NEW.payment_status::text = 'cancelled' AND COALESCE(NEW.cancellation_fee_status::text, '') <> 'charged'");
    expect(body).toMatch(/WHEN v_fee_kept\s+THEN format\('Your haul-away job was cancelled, so "%s" is back on sale\./);
    expect(body).toMatch(/BETWEEN 1 AND 12/); // DEC-518's photo rule kept
  });

  it("DEC-527 a refund that ends the order, not the seller's fault, tells the buyer a paid setup job is still booked", () => {
    const t = trigger("trg_declutter_refund_tells_setup_booked").text;
    expect(t).toMatch(/AFTER INSERT ON public\.declutter_refunds/);
    expect(t).toMatch(/WHEN \(NEW\.fee_policy <> 'full_seller_pays_fee'\)/);
    const body = fn("declutter_refund_tells_setup_booked").text;
    for (const keep of ["superseded", "duplicate_payment", "amount_mismatch", "buyer_restarted_checkout", "refund_request_part"]) {
      expect(body).toContain(`'${keep}'`);
    }
    expect(body).toContain("'Your Helpr job is still booked'");
    expect(body).toContain("log_cron_defect"); // never blocks the refund
    expect(body).toMatch(/payment_status::text, 'unpaid'\) = 'escrow'/);
  });

  it("DEC-533 the seller's active manager is told of new offers, buyer counters, questions and paid orders", () => {
    const helper = fn("declutter_notify_manager").text;
    expect(helper).toMatch(/g\.seller_id = p_seller AND g\.status = 'active'/);
    expect(helper).toMatch(/WHEN 'offers' THEN g\.can_offers/);
    expect(helper).toMatch(/WHEN 'messages' THEN g\.can_messages/);
    expect(helper).toMatch(/WHEN 'pickups' THEN g\.can_pickups/);
    expect(helper).toContain("v_manager = p_other"); // the manager's own offer or question tells nobody
    // Offers are read at commit, so an offer the seller's rules answered in the same transaction tells nobody.
    // Follow-up (20261211060000): two deferred triggers, so a respond_by/updated_at-only update tells nobody.
    const offerIns = newest(/CREATE\s+CONSTRAINT\s+TRIGGER\s+trg_declutter_offer_tells_manager_insert\b/gi, false).text;
    expect(offerIns).toMatch(/AFTER INSERT ON public\.declutter_offers\s+DEFERRABLE INITIALLY DEFERRED/);
    const offerUpd = newest(/CREATE\s+CONSTRAINT\s+TRIGGER\s+trg_declutter_offer_tells_manager_update\b/gi, false).text;
    expect(offerUpd).toMatch(/AFTER UPDATE ON public\.declutter_offers\s+DEFERRABLE INITIALLY DEFERRED/);
    for (const col of ["status", "awaiting", "amount_cents", "counter_count"]) {
      expect(offerUpd).toContain(`OLD.${col} IS DISTINCT FROM NEW.${col}`);
    }
    // The free-pick path inserts the order as 'paid': the notice fires on insert too.
    expect(trigger("trg_declutter_orders_paid_tells_manager_insert").text).toMatch(/AFTER INSERT ON public\.declutter_orders\s+FOR EACH ROW\s+WHEN \(NEW\.status = 'paid' AND NOT NEW\.is_seed\)/);
    expect(fn("declutter_order_paid_tells_manager").text).toContain("g.manager_id = auth.uid()");
    // A free item or $0 trade is not a sale: its own words, no "sale" or "paid".
    const paidFn = fn("declutter_order_paid_tells_manager").text;
    expect(paidFn).toContain("NEW.paid_with IS NOT DISTINCT FROM 'free'");
    expect(paidFn).toContain("'Free item pickup for ' || v_seller");
    expect(paidFn).toContain("'Trade pickup for ' || v_seller");
    const freeBranch = paidFn.slice(paidFn.indexOf("'Trade pickup for '"), paidFn.indexOf("ELSE\n      PERFORM"));
    expect(freeBranch).not.toMatch(/sale|paid order/i);
    const offer = fn("declutter_offer_tells_manager").text;
    expect(offer).toContain("o.status <> 'open' OR o.awaiting <> 'seller' OR o.is_seed");
    expect(offer).toContain("declutter_notify_manager(o.seller_id, 'offers'");
    expect(trigger("trg_declutter_question_tells_manager").text).toMatch(/AFTER INSERT ON public\.declutter_questions/);
    expect(fn("declutter_question_tells_manager").text).toContain("declutter_notify_manager(v_item.seller_id, 'messages'");
    expect(trigger("trg_declutter_orders_paid_tells_manager").text).toMatch(/WHEN \(NEW\.status = 'paid' AND OLD\.status IS DISTINCT FROM 'paid' AND NOT NEW\.is_seed\)/);
    expect(fn("declutter_order_paid_tells_manager").text).toContain("declutter_notify_manager(NEW.seller_id, 'pickups'");
  });

  it("DEC-539 the PaymentSuccess retry can link a job the caller just paid for; older or released jobs stay refused", () => {
    const body = fn("declutter_link_setup_job").text;
    expect(body).toMatch(/NOT \(v_payment = 'escrow' AND v_created > now\(\) - interval '2 hours'\)/);
    expect(body).toContain("RAISE EXCEPTION 'job_already_funded'");
    expect(body).toContain("ON CONFLICT (job_id) DO NOTHING");
  });
});

describe("DEC-539 PaymentSuccess tells the buyer their job is posted, not that it failed", () => {
  beforeEach(() => {
    linkSetupJob.mockReset();
    toastWarn.mockReset();
    localStorage.clear();
  });

  it("DEC-539 a link still missing leads with the job being posted and where to find it", async () => {
    rememberPendingSetupLink({ orderId: "40000000-0000-4000-8000-000000000004", jobId: "10000000-0000-4000-8000-000000000001" });
    linkSetupJob.mockResolvedValue(false);
    renderHook(() => useTellPendingSetupLink("10000000-0000-4000-8000-000000000001"));
    await waitFor(() => expect(toastWarn).toHaveBeenCalledTimes(1));
    expect(toastWarn.mock.calls[0][0]).toBe("Your Helpr job is posted");
    expect(toastWarn.mock.calls[0][1]).toMatchObject({ description: "It isn’t showing on your Declutter order yet. Find it in Posts." });
    expect(String(toastWarn.mock.calls[0][0])).not.toMatch(/isn't showing/);
  });

  it("DEC-539 V-140 the new words are in English and Spanish", () => {
    for (const k of ["jw.page.setupLinkBooked", "jw.page.setupLinkLater", "jw.page.tipOptional", "jw.page.tipGoesTo", "jw.page.tipFor"] as const) {
      expect(enJobWorking[k]).toBeTruthy();
      expect((esJobWorking as Record<string, string>)[k]).toBeTruthy();
    }
  });
});

describe("V-140 the finished job's Tip says it is optional and who gets it", () => {
  const POSTER = "00000000-0000-4000-8000-000000000002";
  const HELPR = "00000000-0000-4000-8000-000000000003";
  const wrap = (ui: ReactElement) =>
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
  const job = {
    id: "job-1", title: "Move a couch", customer_id: POSTER, helper_id: HELPR, is_group_job: false, helpers_needed: 1,
    status: "completed", payment_status: "released", proof_before_urls: [], proof_after_urls: [], date_needed: "2024-10-01",
  } as unknown as Job;
  const ctx: PosterStepCtx = {
    job, userId: POSTER, helperNames: { [HELPR]: "Hallie" }, completedJobMeta: { "job-1": { tipped: false, reviewed: true } },
    completingJobId: null, confirmingArrivalJobId: null, confirmingWorkingJobId: null, instantReleaseOn: false, navigate: vi.fn(),
    onBoost: vi.fn(), onEdit: vi.fn(), crewBooked: false, onCancel: vi.fn(), onComplete: vi.fn(), onNoShow: vi.fn(),
    onTip: vi.fn(), onReview: vi.fn(), onDispute: vi.fn(), onReport: vi.fn(), onViewDispute: vi.fn(), onConfirmArrival: vi.fn(),
    onConfirmWorking: vi.fn(), onActionComplete: vi.fn(), completionSheetOpen: false, setCompletionSheetOpen: vi.fn(),
    disputeActing: false, resolveConfirmOpen: false, setResolveConfirmOpen: vi.fn(), escalateConfirmOpen: false,
    setEscalateConfirmOpen: vi.fn(), escalateDispute: vi.fn(), resolveDisputeAndRelease: vi.fn(),
  };

  it("V-140 V-139 the card's button reads 'Tip (optional)' and a line says the whole tip goes to the Helpr", () => {
    const { container } = wrap(<CompletedStep {...ctx} />);
    expect(screen.getAllByText("Tip (optional)").length).toBeGreaterThan(0);
    expect(screen.queryByText(/^Tip$/)).toBeNull();
    const line = container.querySelector("[data-tip-goes-to]");
    expect(line?.textContent).toBe("Tips are up to you. The whole tip goes to Hallie.");
  });
});

// JWO-21 (jobs audit 12-27): with the review still to do, the Tip sat only in the page's "..." menu, under a line about tips.
// @mutate src/pages/posts/postedJobCard/steps/CompletedStep.tsx |             {offerTip && !tipUnderLine ? ( |             {offerTip ? (
// @mutate src/pages/posts/postedJobCard/steps/CompletedStep.tsx |           {tipUnderLine && < |           {false && <
describe("JWO-21 on the job page the Tip button sits under the line about tips", () => {
  const ME = "00000000-0000-4000-8000-000000000002";
  const HELPR = "00000000-0000-4000-8000-000000000003";
  const drawn = (reviewed: boolean) => {
    document.body.innerHTML = "";
    const host = (id: string) => document.body.appendChild(Object.assign(document.createElement("div"), { id }));
    const [ask, lead, list] = [host("ask"), host("lead"), host("list")];
    const onTip = vi.fn();
    const job = { id: "job-1", title: "Move a couch", customer_id: ME, helper_id: HELPR, is_group_job: false, status: "completed", payment_status: "released", poster_completed_at: new Date().toISOString(), proof_before_urls: [], proof_after_urls: [] } as unknown as Job;
    const ctx = { job, userId: ME, helperNames: { [HELPR]: "Hallie" }, completedJobMeta: { "job-1": { tipped: false, reviewed } }, navigate: vi.fn(), onTip, onReview: vi.fn() } as unknown as PosterStepCtx;
    const menu = { secondHost: null, listHost: list, leadHost: lead, askHost: ask, leadAlone: true, setCount: () => {}, setLeadCount: () => {} };
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><JobStepMenuContext.Provider value={menu}><CompletedStep {...ctx} /></JobStepMenuContext.Provider></MemoryRouter></QueryClientProvider>);
    return { ask, lead, list, onTip };
  };

  it("review still to do: the review leads, the Tip is under the line, never in the menu", () => {
    const { ask, lead, list, onTip } = drawn(false);
    expect(lead.textContent).toContain("Leave a review");
    expect(list.textContent).toContain("See your receipt");
    expect(list.textContent).not.toMatch(/\btip\b/i);
    const tip = ask.querySelector<HTMLButtonElement>("[data-tip-goes-to] + button")!;
    expect(tip.textContent).toBe("Add a tip for Hallie (optional)");
    tip.click();
    expect(onTip).toHaveBeenCalledWith("job-1", "Hallie");
  });

  it("review done: the Tip is the bar's own button, drawn once", () => {
    const { ask, lead } = drawn(true);
    expect(lead.textContent).toContain("Add a tip for Hallie (optional)");
    expect(ask.querySelector("button")).toBeNull();
  });
});

describe("V-139 the job page's lone Tip fills the bar and names the Helpr", () => {
  const go = vi.fn();
  const CAP = ["md:justify-end", "md:[&>[data-row-cell]]:max-w-[240px]"];
  const rowCls = () => document.querySelector<HTMLElement>("[data-job-row]")!.className.split(/\s+/);

  it("V-139 the card's lead alone: full width at every size, and the row says it stands alone", () => {
    const alone = vi.fn();
    render(<JobPageActionRow tag="poster" lead={null} leadIsStep={false} cardLead cardCount={0} extras={[]} setCardLeadHost={() => {}} setCardLeadAlone={alone} />);
    for (const c of CAP) expect(rowCls()).not.toContain(c);
    expect(rowCls()).toEqual(expect.arrayContaining(["flex", "w-full", "[&>[data-row-cell]]:flex-1"]));
    expect(document.querySelectorAll("[data-job-row] > [data-row-cell]")).toHaveLength(1);
    expect(alone).toHaveBeenLastCalledWith(true);
  });

  it("V-139 the card's lead beside Message, or two actions in the menu: the pair keeps its 240px cap only when paired", () => {
    const alone = vi.fn();
    render(<JobPageActionRow tag="poster" lead={null} leadIsStep={false} cardLead cardCount={0} extras={[{ key: "message", label: "Message", go }]} setCardLeadHost={() => {}} setCardLeadAlone={alone} />);
    expect(rowCls()).toEqual(expect.arrayContaining(CAP));
    expect(alone).toHaveBeenLastCalledWith(false);
    document.body.innerHTML = "";
    // Message and Edit share More options: the Tip is alone in the bar again.
    render(<JobPageActionRow tag="poster" lead={null} leadIsStep={false} cardLead cardCount={0} extras={[{ key: "message", label: "Message", go }, { key: "edit", label: "Edit", go }]} setCardLeadHost={() => {}} setCardLeadAlone={alone} />);
    for (const c of CAP) expect(rowCls()).not.toContain(c);
    expect(alone).toHaveBeenLastCalledWith(true);
  });

  it("V-139 a page step alone keeps A3-13's 240px cap (only the card's lone lead fills the row)", () => {
    render(<JobPageActionRow tag="poster" lead={{ key: "step", label: "Approve", go }} leadIsStep extras={[]} />);
    expect(rowCls()).toEqual(expect.arrayContaining(CAP));
  });

  it("V-139 in a pair the Tip reads 'Tip' / 'Propina'; alone it keeps every word", () => {
    expect(pairLabel("Tip (optional)")).toBe("Tip");
    expect(pairLabel("Propina (opcional)")).toBe("Propina");
    expect(esJobWorking["jw.page.tipFor"]).toBe("Dar propina a {name} (opcional)");
    expect(enJobWorking["jw.page.tipFor"]).toBe("Add a tip for {name} (optional)");
  });

  const POSTER = "00000000-0000-4000-8000-000000000002";
  const HELPR = "00000000-0000-4000-8000-000000000003";
  const job = {
    id: "job-1", title: "Move a couch", customer_id: POSTER, helper_id: HELPR, is_group_job: false, helpers_needed: 1,
    status: "completed", payment_status: "released", proof_before_urls: [], proof_after_urls: [], date_needed: "2024-10-01",
  } as unknown as Job;
  const ctx = {
    job, userId: POSTER, helperNames: { [HELPR]: "Hallie" }, completedJobMeta: { "job-1": { tipped: false, reviewed: true } },
    completingJobId: null, confirmingArrivalJobId: null, confirmingWorkingJobId: null, instantReleaseOn: false, navigate: vi.fn(),
    onBoost: vi.fn(), onEdit: vi.fn(), crewBooked: false, onCancel: vi.fn(), onComplete: vi.fn(), onNoShow: vi.fn(),
    onTip: vi.fn(), onReview: vi.fn(), onDispute: vi.fn(), onReport: vi.fn(), onViewDispute: vi.fn(), onConfirmArrival: vi.fn(),
    onConfirmWorking: vi.fn(), onActionComplete: vi.fn(), completionSheetOpen: false, setCompletionSheetOpen: vi.fn(),
    disputeActing: false, resolveConfirmOpen: false, setResolveConfirmOpen: vi.fn(), escalateConfirmOpen: false,
    setEscalateConfirmOpen: vi.fn(), escalateDispute: vi.fn(), resolveDisputeAndRelease: vi.fn(),
  } as PosterStepCtx;
  const onPage = (leadAlone: boolean) => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const menu = { secondHost: null, listHost: null, leadHost: host, leadAlone, setCount: () => {}, setLeadCount: () => {}, setLoneSos: () => {} };
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>
      <JobStepMenuContext.Provider value={menu}><CompletedStep {...ctx} /></JobStepMenuContext.Provider>
    </MemoryRouter></QueryClientProvider>);
    return host;
  };

  it("V-139 on the page the card's lone Tip says 'Add a tip for Hallie (optional)'; beside another button, 'Tip'", () => {
    expect(onPage(true).querySelector("button")?.textContent).toBe("Add a tip for Hallie (optional)");
    document.body.innerHTML = "";
    const host = onPage(false);
    expect(host.querySelector("button")?.textContent).toBe("Tip");
    expect(host.querySelector("button")?.getAttribute("aria-label")).toMatch(/^Add a tip for Hallie \(optional\)/);
  });
});

describe("DEC-533 manager notices speak Spanish (all 10 texts)", () => {
  const cases: [string, string][] = [
    ["New offer for Kaci", "Nueva oferta para Kaci"],
    ["New question for Kaci", "Nueva pregunta para Kaci"],
    ["New sale for Kaci", "Nueva venta de Kaci"],
    ["Free item pickup for Kaci", "Recogida de un artículo gratis de Kaci"],
    ["Trade pickup for Kaci", "Recogida de un intercambio de Kaci"],
    [`$25 offer on Kaci's "Oak table". You're handling Kaci's offers, so this one is yours to answer within 48 hours.`,
      `Oferta de $25 por "Oak table" de Kaci. Usted maneja las ofertas de Kaci, así que le toca contestar esta en menos de 48 horas.`],
    [`Someone asked about Kaci's "Oak table": "Is it still here?"`, `Alguien preguntó por "Oak table" de Kaci: "Is it still here?"`],
    [`Kaci has a new paid order. You're handling Kaci's pickups, so check the pickup time and get it handed over.`,
      `Kaci tiene un pedido nuevo pagado. Usted maneja las recogidas de Kaci, así que revise la hora de recogida y haga la entrega.`],
    [`Kaci is giving away a free item. You're handling Kaci's pickups, so check the pickup time and get it handed over.`,
      `Kaci está regalando un artículo gratis. Usted maneja las recogidas de Kaci, así que revise la hora de recogida y haga la entrega.`],
    [`Kaci agreed to a trade. You're handling Kaci's pickups, so check the pickup time and get it handed over.`,
      `Kaci aceptó un intercambio. Usted maneja las recogidas de Kaci, así que revise la hora de recogida y haga la entrega.`],
  ];
  it.each(cases)("DEC-533 %s", async (en, es) => {
    const { noticeInSpanish } = await import("@/lib/i18n/noticeEs");
    expect(noticeInSpanish(en)).toBe(es);
  });
});
