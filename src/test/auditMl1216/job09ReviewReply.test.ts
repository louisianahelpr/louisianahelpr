// @mutate supabase/migrations/20261217110500_review_reply_rules_and_notice.sql | IF char_length(v_text) > 500 THEN | IF char_length(v_text) > 50000 THEN
/** JOB-378: a refused review reply says why; the server caps replies, needs the review shown, and tells the reviewer once. */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankSqlComments } from "../helpers/blankNonCode";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
const toastError = vi.fn();
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: (m: string) => toastError(m), success: vi.fn() }) }));

import { useReviewResponse } from "@/pages/user/useReviewResponse";

describe("JOB-378: the reply's refusal is shown as written", () => {
  beforeEach(() => { rpc.mockReset(); toastError.mockReset(); });
  it("a contact-leak refusal (23514) is not 'try again'", async () => {
    const leak = "Phone numbers can't go in your reply. Replies are public, so keep contact details and payment out of them.";
    rpc.mockResolvedValue({ data: null, error: { code: "23514", message: leak } });
    const { result } = renderHook(() => useReviewResponse(vi.fn(), []));
    act(() => result.current.setResponseText("call me 337 555 0100"));
    await act(async () => { await result.current.handleSaveResponse("r1"); });
    expect(toastError).toHaveBeenCalledWith(leak);
  });
});

describe("JOB-378: respond_to_review on the server", () => {
  const def = effectiveDefs("supabase/migrations").get("respond_to_review");
  const body = blankSqlComments(def?.stmt ?? "");
  it("is the 20261217110500 definition", () => {
    expect(def?.file).toMatch(/^20261217110500_/);
  });
  it("refuses an empty or over-500 reply and an unrevealed review, as check_violation", () => {
    expect(body).toMatch(/char_length\(v_text\) > 500 THEN/);
    expect(body).toContain("'Replies can be up to 500 characters.' USING ERRCODE = 'check_violation'");
    expect(body).toMatch(/feedback_visible_at IS NULL OR v_review\.feedback_visible_at > now\(\)/);
  });
  it("tells the reviewer once, on the first reply only", () => {
    expect(body).toMatch(/IF v_review\.response_text IS NULL AND v_review\.reviewer_id IS NOT NULL THEN[\s\S]*INSERT INTO public\.notifications/);
    expect(body).toContain("' replied to your review'");
  });
  it("the notice has Spanish", () => {
    expect(readFileSync("supabase/functions/_shared/noticeEs.ts", "utf8")).toContain('["{name} replied to your review", "{name} respondió a su reseña"]');
  });
});

import { noticeInSpanish } from "@/lib/i18n/noticeEs";
describe("JOB-378: the reply notice reads in Spanish", () => {
  it("title and message", () => {
    expect(noticeInSpanish("Ana P. replied to your review")).toBe("Ana P. respondió a su reseña");
    expect(noticeInSpanish('Ana P. replied to your review for "Mow the lawn". Replies show on their profile.'))
      .toBe('Ana P. respondió a su reseña por "Mow the lawn". Las respuestas se ven en su perfil.');
  });
});
