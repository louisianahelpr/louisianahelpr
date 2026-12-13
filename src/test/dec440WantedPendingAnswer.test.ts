/**
 * DEC-440 (Declutter deep audit 12-03): a quick-listed answer to a Wanted post was lost when the new listing went to
 * review. The seller was told to come back and answer once it was live, and nothing followed up.
 * Now the confirm asks for a listing in review too; its Send is held on the server (declutter_wanted_queue_answer) and
 * the declutter_wanted_send_pending_answers cron sends it once the listing is live, as the seller, and tells them.
 * The database proof is src/test/pglite/dec440WantedPendingAnswer.pglite.mjs (17 PASS; 13 FAIL with
 * NEW_MIGRATION=skip). This guard reads the NEWEST definitions the database runs, and the client path.
 *
 * @mutate supabase/migrations/20261213071330_dec440_wanted_pending_answer.sql |         PERFORM public.declutter_wanted_reply(r.wanted_id, r.item_id, r.amount_cents); |         NULL;
 * @mutate supabase/migrations/20261213071330_dec440_wanted_pending_answer.sql |   IF i.status <> 'pending_review' THEN |   IF false THEN
 * @mutate supabase/migrations/20261213071330_dec440_wanted_pending_answer.sql |       PERFORM public.declutter_notify(r.seller_id, 'declutter_offers', 'Your Wanted answer was not sent', |       PERFORM public.log_cron_defect('x', 'y',
 * @mutate src/lib/declutter/wanted.ts |   if (status !== "live") return { kind: "askLater", cents }; |   if (status !== "live") return { kind: "free" };
 * @mutate src/components/declutter/useSellFlowState.ts |       if (answerOffer.status === "pending_review") { |       if (false) {
 * @mutate supabase/functions/_shared/noticeEs.ts |   ["Your Wanted answer was sent", "Se envió su respuesta al Se busca"], |
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { answerAfterListing } from "@/lib/declutter/wanted";
import { noticeInSpanish } from "../../supabase/functions/_shared/noticeEs";

const DIR = join(process.cwd(), "supabase/migrations");
const defs = effectiveDefs(DIR);
const queue = blankSqlComments(defs.get("declutter_wanted_queue_answer")?.stmt ?? "");
const send = blankSqlComments(defs.get("declutter_wanted_send_pending_answers")?.stmt ?? "");
const flow = blankComments(readFileSync(join(process.cwd(), "src/components/declutter/useSellFlowState.ts"), "utf8"));
const A = { wantedId: "11111111-1111-4111-8111-111111111111", maxCents: 6000, what: "crib" };

describe("DEC-440: a quick-listed answer waits for review and is sent once the listing is live", () => {
  it("reads real bodies", () => {
    expect(defs.size).toBeGreaterThan(100);
    expect(queue.length).toBeGreaterThan(800);
    expect(send.length).toBeGreaterThan(2000);
  });

  it("only the seller's own listing in review holds an answer, at most its price", () => {
    expect(queue).toMatch(/it\.id = p_item_id AND it\.seller_id = v_uid FOR UPDATE/);
    expect(queue).toMatch(/IF i\.status <> 'pending_review' THEN/);
    expect(queue).toMatch(/p_amount_cents > i\.current_price_cents/);
  });

  it("the cron sends through declutter_wanted_reply as the seller, and tells the seller either way", () => {
    expect(send).toMatch(/set_config\('request\.jwt\.claim\.sub', r\.seller_id::text, true\)/);
    expect(send).toMatch(/PERFORM public\.declutter_wanted_reply\(r\.wanted_id, r\.item_id, r\.amount_cents\);/);
    expect(send).toMatch(/set_config\('request\.jwt\.claim\.sub', COALESCE\(v_prev_sub, ''\), true\)/);
    expect(send).toMatch(/'Your Wanted answer was sent'/);
    expect(send).toMatch(/'Your Wanted answer was not sent'/);
    expect(send).toMatch(/DELETE FROM public\.declutter_wanted_pending_answers WHERE item_id = r\.item_id/);
    expect(send).toMatch(/FOR UPDATE OF pa SKIP LOCKED/);
  });

  it("the cron is scheduled", () => {
    const mig = blankSqlComments(readFileSync(join(DIR, "20261213071330_dec440_wanted_pending_answer.sql"), "utf8"));
    expect(mig).toMatch(/cron\.schedule\('declutter-wanted-pending-answers', '8 \* \* \* \*'/);
  });

  it("a priced listing in review asks (askLater), and its Send is queued, not dropped", () => {
    expect(answerAfterListing(A, "pending_review", 10000)).toEqual({ kind: "askLater", cents: 6000 });
    expect(answerAfterListing(A, "live", 10000)).toEqual({ kind: "ask", cents: 6000 });
    expect(answerAfterListing(A, "pending_review", null)).toEqual({ kind: "free" });
    const send = flow.slice(flow.indexOf("async function sendAnswer"), flow.indexOf("function skipAnswer"));
    expect(send).toMatch(/if \(answerOffer\.status === "pending_review"\) \{\s*await queueWantedAnswer\(answer\.wantedId, answerOffer\.itemId, cents\);/);
    expect(flow).not.toMatch(/sf\.t\.checking/);
  });

  it("the seller's notices read in Spanish", () => {
    expect(noticeInSpanish("Your Wanted answer was sent")).toBe("Se envió su respuesta al Se busca");
    expect(noticeInSpanish('We did not send your offer on "Crib" because the Wanted post is closed now. You can answer other posts from Wanted near you.'))
      .toBe('No enviamos su oferta por "Crib" porque la publicación de Se busca ya está cerrada. Puede responder a otras publicaciones desde Se busca cerca de usted.');
    expect(noticeInSpanish('Your listing "Crib" is live, so we sent your offer of $40 to the Wanted post. They have 48 hours to accept.'))
      .toBe('Su anuncio "Crib" está publicado, así que enviamos su oferta de $40 a la publicación de Se busca. Tienen 48 horas para aceptar.');
  });
});
