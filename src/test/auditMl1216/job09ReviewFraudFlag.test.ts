// @mutate supabase/migrations/20261217110630_review_fraud_flag_real_signals.sql | IF v_pair_fives >= 3 AND NOT EXISTS ( | IF v_pair_fives >= 30 AND budget < 20 AND NOT EXISTS (
/** JOB-395: flag_suspicious_review flags signals a completed job can actually show. */
import { describe, it, expect } from "vitest";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankSqlComments } from "../helpers/blankNonCode";

const def = effectiveDefs("supabase/migrations").get("flag_suspicious_review");
const body = blankSqlComments(def?.stmt ?? "");

describe("JOB-395: the review fraud flag can fire", () => {
  it("is the 20261217110630 definition, without the dead budget-and-duration arm", () => {
    expect(def?.file).toMatch(/^20261217110630_/);
    expect(body).not.toMatch(/interval '30 minutes'/);
    expect(body).not.toMatch(/budget < 20/);
  });
  it("flags the same person and a same-pair run of five-star reviews, never on a seed job", () => {
    expect(body).toContain("public.profile_review_same_person(NEW.reviewer_id, NEW.reviewee_id)");
    expect(body).toMatch(/v_pair_fives >= 3/);
    expect(body).toMatch(/COALESCE\(v_seed, false\)/);
    expect(body).not.toMatch(/RAISE EXCEPTION/);
  });
});
