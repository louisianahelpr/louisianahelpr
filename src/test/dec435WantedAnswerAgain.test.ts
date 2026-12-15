/**
 * GUARD (Declutter deep audit 12-03, DEC-435; owner pick Q25a, 12-15): a seller's answer to a Wanted post says how it
 * went, and after a no, a withdrawal, a timeout or a void the seller may answer the same post again with another
 * listing. One OPEN or ACCEPTED answer per seller per post stays the rule (the partial unique index and the reply's
 * already_replied check agree). Behaviour on a real database: src/test/pglite/dec435WantedAnswerAgain.pglite.mjs
 * (NEW_MIGRATION=skip turned 8 checks red on 2026-12-15). The card: src/components/declutter/declutterWantedReplies.test.tsx.
 *
 * @mutate supabase/migrations/20261215194728_dec435_wanted_answer_again.sql | WHERE o.wanted_id = w.id AND o.seller_id = v_uid AND o.status IN ('open', 'accepted')) THEN | WHERE o.wanted_id = w.id AND o.seller_id = v_uid) THEN
 * @mutate supabase/migrations/20261215194728_dec435_wanted_answer_again.sql |   WHERE wanted_id IS NOT NULL AND status IN ('open', 'accepted'); |   WHERE wanted_id IS NOT NULL;
 * @mutate supabase/migrations/20261215194728_dec435_wanted_answer_again.sql | DROP INDEX IF EXISTS public.declutter_offers_one_reply_per_wanted; | SELECT 1;
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs, migrationFiles } from "@/test/helpers/effectiveFunctionDefs";
import { wantedAnswerState } from "@/lib/declutter/wanted";

const DIR = resolve(__dirname, "../../supabase/migrations");
const defs = effectiveDefs(DIR);
const body = (name: string) => blankSqlComments(defs.get(name)?.stmt ?? "");
const LIVE = "o.status IN ('open', 'accepted')";

describe("DEC-435: answer a Wanted again after a no or a timeout", () => {
  it("the reply refuses only while an answer is open or accepted", () => {
    const reply = body("declutter_wanted_reply");
    expect(reply).toMatch(/already_replied/);
    const check = reply.slice(0, reply.indexOf("'already_replied'"));
    expect(check.slice(check.lastIndexOf("IF EXISTS"))).toContain(LIVE);
  });

  it("browse and for_answer: replied means a live answer, and reply_status is the caller's latest answer", () => {
    for (const fn of ["declutter_wanted_browse", "declutter_wanted_for_answer"]) {
      const b = body(fn);
      expect(b, fn).toContain("reply_status text");
      expect(b, fn).toContain(`o.seller_id = v_uid AND ${LIVE}`);
      expect(b, fn).toMatch(/SELECT o\.status FROM public\.declutter_offers o WHERE o\.wanted_id = w\.id AND o\.seller_id = v_uid\s+ORDER BY o\.created_at DESC/);
    }
  });

  it("the newest unique index allows one LIVE answer per seller per post, and the one-answer-ever index is dropped last", () => {
    const files = migrationFiles(DIR);
    expect(files.length).toBeGreaterThan(1000);
    let lastCreate = "", lastDrop = "";
    for (const f of files) {
      const sql = blankSqlComments(readFileSync(resolve(DIR, f), "utf8"));
      if (/CREATE UNIQUE INDEX IF NOT EXISTS declutter_offers_one_live_reply_per_wanted[\s\S]*?;/.test(sql)) {
        lastCreate = sql.match(/CREATE UNIQUE INDEX IF NOT EXISTS declutter_offers_one_live_reply_per_wanted[\s\S]*?;/)![0];
      }
      if (/DROP INDEX IF EXISTS public\.declutter_offers_one_reply_per_wanted;/.test(sql)) lastDrop = f;
      if (/CREATE UNIQUE INDEX IF NOT EXISTS declutter_offers_one_reply_per_wanted /.test(sql)) expect(lastDrop === "" || f < lastDrop, f).toBe(true);
    }
    expect(lastCreate).toMatch(/WHERE wanted_id IS NOT NULL AND status IN \('open', 'accepted'\)/);
    expect(lastDrop).not.toBe("");
  });

  it("the card's state: no button while waiting or accepted; the outcome and Answer again after it closed", () => {
    expect(wantedAnswerState({ replied: true, reply_status: "open" })).toEqual({ outcome: "open", canAnswer: false });
    expect(wantedAnswerState({ replied: true, reply_status: "accepted" })).toEqual({ outcome: "accepted", canAnswer: false });
    // Before the migration is on prod there is no reply_status: the old "Answered".
    expect(wantedAnswerState({ replied: true })).toEqual({ outcome: "answered", canAnswer: false });
    for (const s of ["declined", "expired", "withdrawn", "voided"] as const) {
      expect(wantedAnswerState({ replied: false, reply_status: s })).toEqual({ outcome: s, canAnswer: true });
    }
    expect(wantedAnswerState({ replied: false, reply_status: null })).toEqual({ outcome: null, canAnswer: true });
  });
});
