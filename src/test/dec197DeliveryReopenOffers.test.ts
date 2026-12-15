/**
 * DEC-197 (Declutter deep audit 12-03): a delivery put back up after a back-out, a no-show or a re-post is offered to
 * online Helprs again, and staff are told once about a real delivery open 12 hours with no Helpr.
 * Behaviour in real Postgres: src/test/pglite/deliveryReopenOffersAndUnfilledAlert.pglite.mjs (3x replay;
 * NEW_MIGRATION=skip red; MUTANT=released|notrigger|tgop|seed|claim|clock each red). This pins the newest definitions.
 *
 * @mutate supabase/migrations/20261215090000_dec197_delivery_reopen_offers_and_unfilled_alert.sql | AND NOT (v_reopen AND h.user_id IS NOT DISTINCT FROM NEW.released_helpr_id) | AND true
 */
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";

const MIG = join(resolve(__dirname, "..", ".."), "supabase", "migrations");
const DEFS = effectiveDefs(MIG);
const body = (name: string) => blankSqlComments(DEFS.get(name)?.stmt ?? "").replace(/\s+/g, " ");
const all = readdirSync(MIG).filter((f) => f.endsWith(".sql")).sort()
  .map((f) => blankSqlComments(readFileSync(join(MIG, f), "utf8"))).join("\n").replace(/\s+/g, " ");

describe("DEC-197: a re-opened delivery is offered again; an unfilled one reaches staff", () => {
  it("the inventory read something", () => {
    for (const fn of ["helpr_task_offer_online", "helpr_task_unfilled_alert_sweep", "helpr_task_unfilled_alert_reset"]) {
      expect(body(fn).length, fn).toBeGreaterThan(200);
    }
  });

  it("a task going back to open runs the offer, never to the Helpr who just left it", () => {
    const t = body("helpr_task_offer_online");
    expect(t).toContain("v_raise boolean := TG_OP = 'UPDATE' AND TG_NAME = 'trg_helpr_tasks_offer_raise';");
    expect(t).toContain("v_reopen boolean := TG_OP = 'UPDATE' AND TG_NAME = 'trg_helpr_tasks_offer_reopen';");
    expect(t).toContain("AND NOT (v_reopen AND h.user_id IS NOT DISTINCT FROM NEW.released_helpr_id)");
    expect(t).toContain("WHEN v_reopen THEN 'Delivery near you is open again'");
    expect(all).toContain("CREATE TRIGGER trg_helpr_tasks_offer_reopen AFTER UPDATE OF status ON public.helpr_tasks FOR EACH ROW WHEN (NEW.status = 'open' AND OLD.status IS DISTINCT FROM 'open') EXECUTE FUNCTION public.helpr_task_offer_online();");
  });

  it("the staff alert is once per open spell, never for test data, and never callable by members", () => {
    const s = body("helpr_task_unfilled_alert_sweep");
    expect(s).toContain("k.open_since <= now() - interval '12 hours'");
    expect(s).toContain("AND k.is_seed IS NOT TRUE AND NOT public.is_test_subject(k.customer_id) AND NOT public.is_test_subject(k.pickup_contact_id)");
    expect(s.indexOf("SET unfilled_alerted_at = now()")).toBeGreaterThan(0);
    expect(s.indexOf("SET unfilled_alerted_at = now()")).toBeLessThan(s.indexOf("'Delivery with no Helpr yet'"));
    expect(s).not.toMatch(/pickup_address|dropoff_address/);
    expect(body("helpr_task_unfilled_alert_reset")).toContain("NEW.unfilled_alerted_at := NULL; NEW.open_since := now();");
    expect(all).toContain("REVOKE ALL ON FUNCTION public.helpr_task_unfilled_alert_sweep() FROM PUBLIC, anon, authenticated;");
    expect(all).toMatch(/cron\.schedule\('helpr-unfilled-alert', '50 \* \* \* \*'/);
  });

  it("the new notices read in Spanish", () => {
    expect(noticeInSpanish("Delivery near you is open again")).toBe("Una entrega cerca de usted está disponible otra vez");
    expect(noticeInSpanish("Delivery with no Helpr yet")).toBe("Entrega todavía sin Helpr");
    expect(noticeInSpanish('The delivery of "Oak dresser" (order bbbbbbbb, pickup in Mid City) has been open 12 hours and no Helpr has taken it. See Waiting orders in Admin, Declutter.'))
      .toBe('La entrega de "Oak dresser" (pedido bbbbbbbb, recogida en Mid City) lleva 12 horas abierta y ningún Helpr la ha tomado. Vea Pedidos en espera en Admin, Declutter.');
  });
});
