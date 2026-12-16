/**
 * Fix queue 1203, packet Q5-154 (Low first-time clarity / works).
 *
 * SQL (20261203210000_q5_154_notice_wording.sql) reads the EFFECTIVE definition of each function (newest CREATE,
 * comments blanked). Behaviour in real Postgres: src/test/pglite/q5154NoticeWording.pglite.mjs (red with
 * NEW_MIGRATION=skip, green with the migration applied 3x).
 * Edge (stripe-idv-start): runs the REAL function through the edge harness; Stripe is a double (nothing reaches it).
 *
 * @mutate supabase/migrations/20261215232828_confirm_repost_spares_late_hires.sql | 'Open "' \|\| COALESCE(r.title, 'the job') \|\| '" and tap Confirm by ' | 'Tap "Confirm You''ll Be at the Job" for "' \|\| COALESCE(r.title, 'the job') \|\| '" by '
 * @mutate supabase/migrations/20261215233146_confirm_repost_late_hire_grace.sql | 'Open "' \|\| COALESCE(r.title, 'the job') \|\| '" and tap Confirm by ' | 'Tap "Confirm You''ll Be at the Job" for "' \|\| COALESCE(r.title, 'the job') \|\| '" by '
 * @mutate supabase/functions/stripe-idv-start/index.ts | [A-Za-z0-9/_\-?=&.%+,:~]*$/.test(rawReturn) && rawReturn.length <= 500 | [A-Za-z0-9/_\-?=&.]*$/.test(rawReturn) && rawReturn.length <= 200
 */
import { beforeEach, describe, expect, it } from "vitest";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankSqlComments } from "../helpers/blankNonCode";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";
import { loadEdgeFunction } from "../edge/harness";
import { resetEnv, setEnv } from "../edge/mocks/deno-runtime";
import { resetStripeMock, stripeMock } from "../edge/mocks/stripe";
import { resetSupabaseMock, scenario } from "../edge/mocks/supabase";
import { resetSharedMocks } from "../edge/mocks/shared";

const defs = effectiveDefs("supabase/migrations");
const body = (fn: string) => blankSqlComments(defs.get(fn)?.stmt ?? "").replace(/\s+/g, " ");
const es = (title: string, message: string) => ({ title: noticeInSpanish(title), message: noticeInSpanish(message) });

describe("Q5-154 notice wording", () => {
  it("FTU-0553 FTU-1747: the confirm reminder names the real button; the repost notice says it isn't a strike", () => {
    const b = body("sweep_confirm_reminders_and_repost");
    expect(b.length).toBeGreaterThan(1500);
    expect(b).not.toContain("Confirm You''ll Be at the Job");
    // Q4-08 (20261205180016, the newest body) keeps "tap Confirm" and adds the deadline as a clock time (JOB-612).
    expect(b).toContain(`'Open "' || COALESCE(r.title, 'the job') || '" and tap Confirm by ' || v_by || ', or the job is reposted to other Helprs.'`);
    expect(b).toContain("so it was reposted to other Helprs. Don''t go. This isn''t a strike.'");
  });

  it("FTU-1747: the on-the-way HINT names the real button", () => {
    const b = body("helper_mark_on_the_way");
    expect(b.length).toBeGreaterThan(1500);
    expect(b).not.toContain("Confirm You''ll Be at the Job");
    expect(b).toContain("HINT = 'Open the job and tap Confirm before heading out.'");
  });

  it("FTU-1008: the delivery offer says the miles are the trip", () => {
    const b = body("helpr_task_offer_online");
    expect(b).not.toContain("'$%s · %s mi · pickup in %s'");
    expect(b).toContain("format('$%s for a %s-mile trip · pickup in %s', (v_pay / 100)::text, NEW.trip_miles, NEW.pickup_area)");
  });

  it("FTU-0586 FTU-0546: payout says the bank and the schedule; job funded is plain good news", () => {
    const b = body("notify_on_payment_escrowed");
    expect(b).not.toContain("has been released to your account");
    expect(b.match(/'pay for "' \|\| NEW\.title \|\| '" is on its way to your bank\. It lands on your usual payout schedule\.'/g)?.length).toBe(2);
    // The amount lookup and its no-amount fallback keep (F479).
    expect(b.match(/'\$' \|\| to_char\(t\.amount_cents \/ 100\.0, 'FM999990\.00'\)/g)?.length).toBe(2);
    expect(b).not.toContain(`'Payment for "' || NEW.title || '" is held.'`);
    // FTU-0567 (Q3-16, 20261207154035): the newest words are "You're booked ... holds the pay safely", still plain good news.
    expect(b).toContain(`'You''re booked for "' || NEW.title || '". Louisiana Helpr holds the pay safely and releases it to you after the job is done.'`);
  });

  it("FTU-0553 FTU-1008 FTU-0586 FTU-0546: every new notice reads in Spanish", () => {
    expect(es("Confirm you'll be there", 'Open "Mow" and tap Confirm. If you haven\'t confirmed 2 hours before it starts, it\'s reposted to other Helprs.').message)
      .toBe('Abra "Mow" y toque Confirmar. Si no confirma 2 horas antes de que empiece, se vuelve a ofrecer a otros Helprs.');
    expect(es("Job reposted", 'You didn\'t confirm "Mow" 2 hours before it started, so it was reposted to other Helprs. Don\'t go. This isn\'t a strike.').message)
      .toContain("Esto no cuenta como una falta.");
    const d = es("New delivery near you", "$23 for a 7-mile trip · pickup in Mid City");
    expect(d.title).toBe("Nueva entrega cerca de usted");
    expect(d.message).toBe("$23 por un viaje de 7 millas · recogida en Mid City");
    expect(es("Payout released", 'Your $42.00 pay for "Mow" is on its way to your bank. It lands on your usual payout schedule.').message)
      .toBe('Su pago de $42.00 por "Mow" va en camino a su banco. Llega según su calendario de pagos de siempre.');
    expect(es("Payout released", 'Your pay for "Mow" is on its way to your bank. It lands on your usual payout schedule.').message)
      .toBe('Su pago por "Mow" va en camino a su banco. Llega según su calendario de pagos de siempre.');
    expect(es("Job funded", 'The person who posted this job paid for "Mow". We hold the money safely and pay you after the job is approved. Next: confirm you\'ll be there by Sat, Nov 16 at 7:00 AM.').message)
      .toBe('La persona que publicó este trabajo pagó por "Mow". Guardamos el dinero de forma segura y le pagamos cuando se apruebe el trabajo. Siguiente: confirme que va a ir antes del sáb 16 nov a las 7:00 AM.');
  });
});

describe("Q5-154 stripe-idv-start return path", () => {
  beforeEach(() => {
    resetEnv();
    resetStripeMock();
    resetSupabaseMock();
    resetSharedMocks();
  });

  const returnUrlFor = async (return_path: unknown): Promise<string> => {
    setEnv({
      SUPABASE_URL: "https://x.supabase.co",
      SUPABASE_ANON_KEY: "anon-key",
      SUPABASE_SERVICE_ROLE_KEY: "service-key",
      STRIPE_SECRET_KEY: "sk_test_abc123",
    });
    scenario.authUser = { id: "helper-1", email: "helper@test.com" };
    scenario.reads.profiles = { rows: [{ idv_status: null, idv_session_id: null, full_name: "Dana R" }] };
    scenario.rpc.claim_idv_attempt = { claimed: true, reason: null, attempt: 1, max_attempts: 1 };
    stripeMock.identity.verificationSessions.create.mockResolvedValue({ id: "vs_1", url: "https://verify.stripe.com/vs_1" });
    const fn = await loadEdgeFunction("stripe-idv-start");
    const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer test-jwt" }, body: { return_path } }));
    expect(res.status).toBe(200);
    const calls = stripeMock.identity.verificationSessions.create.mock.calls;
    return String(calls[calls.length - 1][0].return_url);
  };

  it("FTU-0765 FTU-1457: a page with %, +, comma or : in its query comes back to that page", async () => {
    expect(await returnUrlFor("/post-job?haulAway=a,b")).toMatch(/\/post-job\?haulAway=a,b&idv=complete$/);
    expect(await returnUrlFor("/jobs?q=yard+work&near=Mid%20City&t=10:00")).toMatch(/\/jobs\?q=yard\+work&near=Mid%20City&t=10:00&idv=complete$/);
    const long = `/jobs?job=${"a".repeat(300)}`;
    expect(await returnUrlFor(long)).toMatch(new RegExp(`${long.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}&idv=complete$`));
  });

  it("FTU-0765 FTU-1457: another origin, a scheme or a too-long path still goes Home", async () => {
    for (const bad of ["//evil.example/x", "/\\evil.example", "https://evil.example", "javascript:alert(1)", `/jobs?x=${"a".repeat(600)}`, "/a b"]) {
      resetStripeMock();
      expect(await returnUrlFor(bad)).toMatch(/\/home\?idv=complete$/);
    }
  });
});
