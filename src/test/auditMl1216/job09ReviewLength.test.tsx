// @mutate src/components/reviewPanel/ReviewQuestionCard.tsx | const REVIEW_TEXT_MAX = 1000; | const REVIEW_TEXT_MAX = 5000;
/** JOB-396: review text has a length cap, on the box and on the server. */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { ReviewQuestionCard } from "@/components/reviewPanel/ReviewQuestionCard";

describe("JOB-396: review length caps", () => {
  it("the review box stops at 1,000 characters", () => {
    render(<ReviewQuestionCard question="How was it?" rating={5} onRating={vi.fn()} tags={[]} feedback="" onFeedback={vi.fn()} />);
    expect(screen.getByLabelText("A few words (optional)")).toHaveAttribute("maxLength", "1000");
  });
  it("the server holds 1,000 for feedback and 500 for a reply", () => {
    const sql = readFileSync("supabase/migrations/20261217110530_review_text_length_caps.sql", "utf8");
    expect(sql).toContain("CHECK (feedback IS NULL OR char_length(feedback) <= 1000) NOT VALID");
    expect(sql).toContain("CHECK (response_text IS NULL OR char_length(response_text) <= 500) NOT VALID");
    expect(sql).toMatch(/VALIDATE CONSTRAINT reviews_feedback_length;\s+EXCEPTION WHEN check_violation/);
  });
});
