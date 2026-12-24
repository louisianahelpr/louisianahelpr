/**
 * JOB-400: a tapped tag is a pill, never typed into the "A few words" box, and a tag tapped BEFORE typing is still
 * saved as a tag (the card hands its caller "words, Tag", tags trailing, which reviewSubmitFields splits).
 *
 * @mutate src/components/reviewPanel/ReviewQuestionCard.tsx | onFeedback(composeReviewFeedback(e.target.value, picked)); | onFeedback(e.target.value);
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ReviewQuestionCard } from "./ReviewQuestionCard";
import { reviewSubmitFields } from "@/lib/reviewTags";

describe("review tags stay pills (JOB-400)", () => {
  it("tap a tag, then type: the box holds only the words, the saved row splits them", () => {
    const onFeedback = vi.fn();
    render(<ReviewQuestionCard question="How was it?" rating={5} onRating={() => {}} tags={["On time", "Friendly"]} feedback="" onFeedback={onFeedback} />);
    fireEvent.click(screen.getByRole("button", { name: "On time" }));
    const box = screen.getByRole("textbox", { name: "A few words (optional)" }) as HTMLTextAreaElement;
    expect(box.value).toBe("");
    expect(screen.getByRole("button", { name: "On time" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.change(box, { target: { value: "Mowed it well" } });
    const last = onFeedback.mock.calls.slice(-1)[0]![0] as string;
    expect(last).toBe("Mowed it well, On time");
    expect(reviewSubmitFields(last)).toEqual({ feedback: "Mowed it well", tags: ["On time"] });
  });
});
