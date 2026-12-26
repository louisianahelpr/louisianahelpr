/**
 * FTU-1663: a dispute outcome notice says there is a decision to read, and its link opens the case.
 *
 * @mutate src/pages/jobs/jobPage/useCaseOpen.ts | params.get("case") === "1" | false
 * @mutate supabase/functions/_shared/disputeDecisionNotice.ts | ${jobId}?case=1 | ${jobId}?open=1
 * @mutate supabase/functions/create-payment/index.ts | resolved. Payment was released to the Helpr.${READ_OUR_DECISION} | resolved. Payment was released to the Helpr.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { act, renderHook } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { useCaseOpen } from "@/pages/jobs/jobPage/useCaseOpen";
import { decisionTextFrom, disputeDecisionLink, READ_OUR_DECISION } from "../../supabase/functions/_shared/disputeDecisionNotice";
import { noticeInSpanish } from "../../supabase/functions/_shared/noticeEs";

const read = (p: string) => readFileSync(p, "utf8");

describe("dispute outcome notices", () => {
  it("the notice's own link opens the case, and closing it cleans the address", () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <MemoryRouter initialEntries={[disputeDecisionLink("job-1", "re_1")]}>{children}</MemoryRouter>
    );
    const { result } = renderHook(() => ({ c: useCaseOpen("job-1"), at: useLocation() }), { wrapper });
    expect(result.current.at.pathname).toBe("/jobs/job-1");
    expect(result.current.c[0]).toBe(true);
    act(() => result.current.c[1](false));
    expect(result.current.c[0]).toBe(false);
    expect(result.current.at.search).toBe("?refund=re_1");
  });

  it("every outcome notice in the two dispute paths ends with the sentence", () => {
    const quick = read("supabase/functions/create-payment/index.ts");
    for (const said of [
      "resolved in your favor. ${ledgerTransferredCents",
      "Payment was released to the Helpr.",
      "was resolved in your favor.${disputeHelprFault",
      "resolved in your favor.${disputeGift",
      "The person who posted it has been refunded.",
    ]) {
      const line = quick.split("\n").find((l) => l.includes(said) && l.includes("The dispute on"));
      expect(line, said).toContain("${READ_OUR_DECISION}`");
    }
    const split = read("supabase/functions/execute-dispute-split/index.ts");
    // The Helpr's share, the Helpr with a $0 share, and (MSG-05, 12-26) the poster who gets nothing back.
    expect(split.split("${READ_OUR_DECISION}`").length - 1).toBe(3);
    expect(split.split('agreement ? "" : READ_OUR_DECISION').length - 1).toBe(2);
  });

  it("reads in Spanish", () => {
    const en = `The dispute on "Mow the lawn" has been resolved in your favor. $90 has been transferred.${READ_OUR_DECISION}`;
    expect(noticeInSpanish(en)).toBe('La disputa sobre "Mow the lawn" se resolvió a su favor. Le transferimos $90. Toque para leer nuestra decisión.');
  });

  it("saves the reason on one line, capped, and keeps the plain text when none came", () => {
    expect(decisionTextFrom("  Photos show\n it done ", "x")).toBe("Photos show it done");
    expect(decisionTextFrom("a".repeat(900), "x")).toHaveLength(300);
    expect(decisionTextFrom(undefined, "x")).toBe("x");
    expect(decisionTextFrom("   ", "x")).toBe("x");
  });
});
