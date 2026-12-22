/**
 * Fix queue 1203, packet Q3-37: the two notice findings.
 *
 * FTU-0243: an offer that ran out too late to rehire told the poster only "it's now too late to hire someone else",
 * and auto-expire-jobs' "Job re-opened" named nobody and gave no next step. Now the too-late notice says "Pick a new
 * date to keep it. Otherwise it closes once the start time passes" plus, by payment state, "your card isn't charged"
 * (held) or "you'll get a notice with what comes back to you" (paid); the re-open notice names the Helpr ("First L.")
 * and says "Pick another applicant or share it." Backend proof: src/test/pglite/q337ExpiredOfferNextStep.pglite.mjs
 * (migration 20261209120006; NEW_MIGRATION=skip red).
 * FTU-1310: a seller's answer to a Wanted post was titled "A seller has a match", like the FYI alert "A match for what
 * you want", so its 48-hour answer was lost. Now "Offer on your Wanted post", naming the seller and the buyer's price
 * with the fee, opening that offer. Backend proof: src/test/pglite/q337WantedReplySaysOffer.pglite.mjs (migration
 * 20261209120008; NEW_MIGRATION=skip red).
 *
 * @mutate supabase/migrations/20261222070202_ftu1456_add_your_bank_notice_words.sql | Pick a new date to keep it. Otherwise it closes once the start time passes' | '
 * @mutate supabase/migrations/20261222070202_ftu1456_add_your_bank_notice_words.sql | THEN ', and your card isn''t charged.' | THEN '.'
 * @mutate supabase/functions/auto-expire-jobs/index.ts | message: `${helprName} didn't finish accepting "${job.title}" by the deadline, so it's open again. Pick another applicant or share it.`, | message: `"${job.title}" was automatically re-opened because the Helpr didn't confirm they were still on by the deadline.`,
 * @mutate supabase/migrations/20261215194728_dec435_wanted_answer_again.sql | PERFORM public.declutter_notify(w.user_id, 'declutter_offers', 'Offer on your Wanted post', | PERFORM public.declutter_notify(w.user_id, 'declutter_offers', 'A seller has a match',
 * @mutate supabase/migrations/20261215194728_dec435_wanted_answer_again.sql |     PERFORM public.declutter_notice_ref(v_id);\n | \n
 * @mutate supabase/migrations/20261212065642_declutter_notice_type_late_pay_and_answer_reminder_titles.sql | WHEN p_title IN ('A seller has a match', 'Offer on your Wanted post') | WHEN p_title IN ('A seller has a match')
 */
import { beforeEach, describe, expect, it } from "vitest";
import { resolve } from "node:path";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankSqlComments } from "../helpers/blankNonCode";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";
import { loadEdgeFunction, type EdgeHarness } from "../edge/harness";
import { setEnv, resetEnv } from "../edge/mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "../edge/mocks/supabase";
import { resetSharedMocks } from "../edge/mocks/shared";

const defs = effectiveDefs(resolve(__dirname, "../../../supabase/migrations"));
const body = (fn: string) => blankSqlComments(defs.get(fn)?.stmt ?? "").replace(/\s+/g, " ");

describe("Q3-37 FTU-0243: an expired offer says what to do next", () => {
  it("reads a real inventory", () => {
    expect(defs.size).toBeGreaterThan(500);
  });

  it("FTU-0243: the too-late notice gives the next step and the money words by payment state", () => {
    const sweep = body("expire_unanswered_offers");
    const tooLate = sweep.slice(sweep.indexOf("WHEN v_too_late THEN 'Your Helpr didn''t answer in time"));
    expect(tooLate.length).toBeGreaterThan(100);
    const branch = tooLate.slice(0, tooLate.indexOf("ELSE 'Your Helpr didn''t answer in time"));
    expect(branch).toContain("Pick a new date to keep it. Otherwise it closes once the start time passes'");
    expect(branch).toContain("WHEN v_locked.payment_status = 'held' THEN ', and your card isn''t charged.'");
    expect(branch).toContain("WHEN v_locked.payment_status IN ('escrow', 'payout_pending', 'released') THEN ', and you''ll get a notice with what comes back to you.'");
  });

  it("FTU-0243: the new notices read in Spanish", () => {
    const lead = `Your Helpr didn't answer in time for "Mow the lawn", and it's too late to hire someone else for that time. Pick a new date to keep it. Otherwise it closes once the start time passes`;
    expect(noticeInSpanish(`${lead}, and your card isn't charged.`)).toContain("no se le cobra a su tarjeta");
    expect(noticeInSpanish(`${lead}, and you'll get a notice with what comes back to you.`)).toContain("recibirá un aviso");
    expect(noticeInSpanish(`${lead}.`)).toMatch(/^Su Helpr no respondió a tiempo para "Mow the lawn", y ya es tarde/);
    expect(noticeInSpanish(`Bea T. didn't confirm "Mow the lawn" in time, so it's open again. Pick another applicant or share it.`))
      .toBe(`Bea T. no confirmó "Mow the lawn" a tiempo, así que está abierto otra vez. Elija a otro solicitante o compártalo.`);
    expect(noticeInSpanish(`Bea T. didn't finish accepting "Mow the lawn" by the deadline, so it's open again. Pick another applicant or share it.`))
      .toBe(`Bea T. no terminó de aceptar "Mow the lawn" antes del plazo, así que está abierto otra vez. Elija a otro solicitante o compártalo.`);
  });
});

const CRON_SECRET = "cron-secret-q337";
const HOUR = 3_600_000;
function centralSlot(ms: number) {
  const date_needed = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
  const start_time = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Chicago", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(ms));
  return { date_needed, start_time };
}

describe("Q3-37 FTU-0243: auto-expire-jobs' re-open notice names the Helpr and the next step", () => {
  beforeEach(() => {
    resetSupabaseMock();
    resetSharedMocks();
    resetEnv();
  });

  async function run(profiles: Array<Record<string, unknown>>): Promise<string | undefined> {
    setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-key", CRON_SECRET });
    const fn: EdgeHarness = await loadEdgeFunction("auto-expire-jobs");
    // Starts in 1 hour: past the 2-hours-before confirm deadline, so step 1 re-opens it.
    const row = {
      id: "job-1", title: "Paint the fence", customer_id: "poster-1", helper_id: "helper-1",
      accepted_at: new Date(Date.now() - 5 * 24 * HOUR).toISOString(), response_deadline: null,
      ...centralSlot(Math.floor((Date.now() + HOUR) / 60_000) * 60_000),
    };
    scenario.reads.jobs = {
      rows: [],
      selectOverrides: [
        { includes: "accepted_at", result: { rows: [row] } },
        { includes: "helper_id", result: { rows: [row] } },
        { includes: "id, title, customer_id", result: { rows: [] } },
      ],
    };
    scenario.reads.applications = { rows: [{ id: "app-1" }] };
    scenario.reads.notifications = { rows: [] };
    scenario.reads.user_blocks = { rows: [] };
    scenario.reads.profiles = { rows: profiles };
    scenario.rpc.expire_unanswered_offers = 0;
    scenario.rpc.expire_pending_direct_offers = 0;
    const res = await fn.fetch(fn.request({ method: "POST", headers: { Authorization: `Bearer ${CRON_SECRET}` }, url: "https://edge.test/auto-expire-jobs" }));
    expect(res.status).toBe(200);
    const w = scenario.writes.find((x) => x.table === "notifications" && (x.payload as Record<string, unknown>)?.user_id === "poster-1");
    return (w?.payload as Record<string, unknown> | undefined)?.message as string | undefined;
  }

  it("FTU-0243: the poster reads the Helpr's name and what to do", async () => {
    const msg = await run([{ user_id: "helper-1", full_name: "Bea Thibodeaux" }]);
    // JOB-436: the Helpr never finished accepting; the words say that.
    expect(msg).toBe(`Bea T. didn't finish accepting "Paint the fence" by the deadline, so it's open again. Pick another applicant or share it.`);
  });

  it("JOB-436: the Helpr's application closes with a reason (offer_expired), never a bare 'rejected'", async () => {
    await run([{ user_id: "helper-1", full_name: "Bea Thibodeaux" }]);
    const w = scenario.writes.find((x) => x.table === "applications" && (x.payload as Record<string, unknown>)?.status === "rejected");
    expect((w?.payload as Record<string, unknown> | undefined)?.closed_reason).toBe("offer_expired");
  });
});

describe("Q3-37 FTU-1310: a Wanted reply reads as an offer with a deadline", () => {
  it("FTU-1310: titled as an offer, names the seller, shows the buyer's price, opens the offer, emails the same", () => {
    const r = body("declutter_wanted_reply");
    // DEC-421 (Q4-96): filed under the Offers switch; trg_email_declutter_notice sends the same words by email.
    expect(r).toContain("PERFORM public.declutter_notice_ref(v_id); PERFORM public.declutter_notify(w.user_id, 'declutter_offers', 'Offer on your Wanted post', v_message, '/declutter?tab=buying', v_uid);");
    expect(r).not.toContain("declutter_wanted_email(");
    expect(r).toContain("'%s offers \"%s\" for $%s with the fee. Open Buying to accept, decline or send a different price within 48 hours.'");
    expect(r).toContain("p_amount_cents + public.declutter_buyer_fee_cents(p_amount_cents)");
    expect(r).not.toContain("A seller has a match");
  });

  it("FTU-1310: the new title keeps the Wanted kind", () => {
    expect(body("declutter_notice_type")).toContain("WHEN p_title IN ('A seller has a match', 'Offer on your Wanted post') THEN 'declutter_wanted'");
  });

  it("FTU-1310: the new title and body read in Spanish", () => {
    expect(noticeInSpanish("Offer on your Wanted post")).toBe("Oferta para su Se busca");
    expect(noticeInSpanish(`Sam G. offers "Kids bike" for $26.95 with the fee. Open Buying to accept, decline or send a different price within 48 hours.`))
      .toBe(`Sam G. ofrece "Kids bike" por $26.95 con la tarifa. Abra Comprando para aceptar, rechazar o enviar otro precio en menos de 48 horas.`);
  });
});
