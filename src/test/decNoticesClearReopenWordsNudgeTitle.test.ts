/**
 * Declutter deep audit 12-03, notices: DEC-108, DEC-460, DEC-479, DEC-482 (migration 20261213071506).
 *
 * Reads the EFFECTIVE definitions (helpers/effectiveFunctionDefs). Behaviour on a real database, red then green:
 * src/test/pglite/decNoticesClearReopenWords.pglite.mjs (ALL PASS; each of its 6 mutants FAILs).
 */
// @mutate supabase/migrations/20261213071506_dec_notices_clear_reopen_words_nudge_title.sql | CASE WHEN r.awaiting = 'buyer'\n        THEN format('"%s" is back on sale, so the seller''s price | CASE WHEN false\n        THEN format('"%s" is back on sale, so the seller''s price
// @mutate supabase/migrations/20261213071506_dec_notices_clear_reopen_words_nudge_title.sql |        AND public.declutter_member_out(o.buyer_id)\n |        AND false\n
// @mutate supabase/migrations/20261213071506_dec_notices_clear_reopen_words_nudge_title.sql |   PERFORM public.declutter_notice_ref(v_id);\n  PERFORM public.declutter_notify(v_ok.o_seller_id |   PERFORM public.declutter_notify(v_ok.o_seller_id
// @mutate supabase/migrations/20261213071506_dec_notices_clear_reopen_words_nudge_title.sql |   AFTER UPDATE OF answered_at, removed_at ON public.declutter_questions |   AFTER UPDATE OF answer ON public.declutter_questions
// @mutate supabase/migrations/20261215194349_dec081_one_strike_per_missed_checkout.sql |     PERFORM public.declutter_notice_about(NULL);\n    PERFORM 1 FROM public.declutter_items i WHERE i.id = r.item_id FOR UPDATE; |     PERFORM 1 FROM public.declutter_items i WHERE i.id = r.item_id FOR UPDATE;
// @mutate e2e/journeys/notifications/producers.ts | Declutter is on for everyone since 2026-10-30, but no journey leg watches an item and lowers its price yet | Declutter is behind the hidden 'declutter' switch and no journey leg watches an item and lowers its price yet
// @mutate supabase/migrations/20261213071506_dec_notices_clear_reopen_words_nudge_title.sql |         'Drop the price?',\n |         format('%s hasn''t sold yet. Drop the price?', r.title),\n
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankSqlComments } from "./helpers/blankNonCode";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";
import { NOTIFICATION_PRODUCERS } from "../../e2e/journeys/notifications/producers";

const DIR = resolve(__dirname, "../../supabase/migrations");
const MIG = "20261213071506_dec_notices_clear_reopen_words_nudge_title.sql";
const defs = effectiveDefs(DIR);
const body = (name: string) => {
  const d = defs.get(name);
  expect(d, name).toBeTruthy();
  return blankSqlComments(d?.stmt ?? "");
};
const flat = (s: string) => s.replace(/\s+/g, " ");
/** The text just before each declutter_notify / declutter_notify_rollup call that writes `title`. */
const before = (sql: string, title: string) => {
  const at = sql.indexOf(`'${title}'`);
  expect(at, title).toBeGreaterThan(-1);
  return flat(sql.slice(Math.max(0, at - 260), at));
};

describe("DEC-108: a reopened offer says whose turn it is; an out buyer is closed, not reopened", () => {
  const sql = body("declutter_reopen_voided_offers");
  it("reads the newest definition (floor)", () => {
    expect(defs.get("declutter_reopen_voided_offers")?.file).toMatch(new RegExp(MIG.replace(".", "\\.") + "$"));
    expect(sql.length).toBeGreaterThan(1500);
  });
  it("words both notices by o.awaiting", () => {
    expect(sql).toContain("RETURNING o.id, o.buyer_id, o.seller_id, o.item_id, o.awaiting,");
    expect(sql.match(/CASE WHEN r\.awaiting = 'buyer'/g)?.length).toBe(2);
    expect(sql).toContain("the seller''s price is open again. You have 48 hours to answer it.");
    expect(sql).toContain("The buyer has 48 hours to answer your price.");
  });
  it("closes an out buyer's offer as expired with a buyer notice, before the reopen; never on accepts_offers", () => {
    const f = flat(sql);
    const close = f.indexOf("SET status = 'expired'");
    const reopen = f.indexOf("SET status = 'open'");
    expect(close).toBeGreaterThan(-1);
    expect(close).toBeLessThan(reopen);
    expect(f.slice(close, reopen)).toContain("AND public.declutter_member_out(o.buyer_id)");
    expect(f.slice(close, reopen)).toContain("'Your offer closed'");
    expect(f).not.toContain("accepts_offers");
  });
  it("each notice carries the offer and never the caller's order; the caller's order is put back", () => {
    expect(sql.match(/PERFORM public\.declutter_notice_ref\(r\.id\);/g)?.length).toBe(3);
    expect(sql).toContain("v_order text := current_setting('declutter.notice_order', true);");
    expect(sql).toContain("PERFORM public.declutter_notice_about(NULLIF(v_order, '')::uuid);");
  });
});

describe("DEC-460: Declutter notices clear once the member acts", () => {
  it.each([
    ["declutter_ask_refund", "Refund request", "v_id"],
    ["declutter_offer_swap", "New trade offer", "v_id"],
    ["declutter_request_free", "New request for your free item", "v_id"],
    ["declutter_question_notice", "New question", "NEW.id"],
    ["declutter_request_bundle", "Bundle request", "v_id"],
  ])("%s stamps its subject before '%s'", (fn, title, ref) => {
    expect(before(body(fn), title)).toMatch(new RegExp(`PERFORM public\\.declutter_notice_ref\\(${ref.replace(".", "\\.")}\\); PERFORM public\\.declutter_notify\\([^;]*$`));
  });
  it("every subject table has a retire trigger", () => {
    const files = [MIG, "20261209171447_q4_46_needs_you_return_and_no_show_reminders.sql"];
    const all = flat(files.map((f) => blankSqlComments(readFileSync(resolve(DIR, f), "utf8"))).join("\n"));
    const tables: [string, string][] = [
      ["declutter_swap_offers", "status"], ["declutter_bundle_requests", "status"], ["declutter_free_requests", "status"],
      ["declutter_questions", "answered_at, removed_at"], ["declutter_refund_requests", "status"],
    ];
    expect(tables.length).toBeGreaterThan(4);
    for (const [t, cols] of tables) {
      expect(all, t).toMatch(new RegExp(`CREATE TRIGGER trg_${t}_retire_notices AFTER UPDATE OF ${cols}[^;]* ON public\\.${t} FOR EACH ROW WHEN \\([^;]*EXECUTE FUNCTION public\\.declutter_retire_ref_notices\\(\\);`));
    }
  });
  it("reading a chat marks the reader's own chat notices read", () => {
    const f = flat(body("declutter_mark_talk_read"));
    expect(f).toContain("UPDATE public.notifications n SET read = true WHERE n.user_id = v_uid AND n.read = false AND n.link ~ ('[?&]' || CASE WHEN p_kind = 'order' THEN 'order_talk' ELSE 'talk' END || '=' || p_ref::text || '($|[&#])');");
  });
});

describe("DEC-482: an order sweep's row never borrows an earlier row's order", () => {
  it.each([["declutter_deadline_sweep", 4], ["declutter_handover_sweep", 8]])("%s clears the order at the top of each of its %i row loops", (fn, n) => {
    const sql = body(fn as string);
    const loops = sql.match(/\n {2}LOOP\n/g)?.length ?? 0;
    expect(loops).toBe(n);
    expect(sql.match(/\n {2}LOOP\n\s*PERFORM public\.declutter_notice_about\(NULL\);/g)?.length).toBe(n);
  });
  it("declutter_notify still leaves the order alone (two notices about one paid order both link it)", () => {
    expect(flat(body("declutter_notify"))).not.toContain("notice_order");
  });
});

describe("DEC-479: the price nudge has a short title and names the item in its message", () => {
  const f = flat(body("declutter_price_nudge_sweep"));
  it("title 'Drop the price?', message starts with the quoted item", () => {
    expect(defs.get("declutter_price_nudge_sweep")?.file).toBe(MIG);
    expect(f).toContain("'Drop the price?', format('\"%s\" hasn''t sold yet. Try $%s, about 15%% less. Nothing changes until you save it.', r.title, v_cents / 100),");
    expect(f).not.toContain("format('%s hasn''t sold yet. Drop the price?'");
  });
  it("reads in Spanish", () => {
    expect(noticeInSpanish("Drop the price?")).toBe("¿Bajar el precio?");
    expect(noticeInSpanish('"Oak chair" hasn\'t sold yet. Try $34, about 15% less. Nothing changes until you save it.'))
      .toBe('"Oak chair" todavía no se ha vendido. Pruebe $34, alrededor de un 15% menos. Nada cambia hasta que lo guarde.');
    expect(noticeInSpanish('"Oak chair" is back on sale, so the seller\'s price is open again. You have 48 hours to answer it. Nothing was charged.'))
      .toBe('"Oak chair" vuelve a estar a la venta, así que el precio del vendedor está abierto de nuevo. Tiene 48 horas para responder. No se cobró nada.');
  });
});

describe("DEC-481 (notes part): the Declutter coverage notes say what is true on prod", () => {
  it("no notice producer is excused as behind a hidden Declutter switch (audience 'everyone' since 2026-10-30)", () => {
    const declutter = Object.entries(NOTIFICATION_PRODUCERS as Record<string, { uncovered?: string }>).filter(([k]) => k.includes("declutter"));
    expect(declutter.length).toBeGreaterThan(5);
    for (const [k, v] of declutter) expect(v.uncovered ?? "", k).not.toMatch(/hidden '?declutter/i);
  });
  it("the email-twin note no longer says only pickup reminders and price drops email", () => {
    const types = readFileSync(resolve(__dirname, "../../supabase/functions/_shared/notificationTypes.ts"), "utf8");
    expect(types).not.toContain("Only pickup");
    expect(types).toContain("trg_email_declutter_notice (newest 20261212175247)");
  });
});
