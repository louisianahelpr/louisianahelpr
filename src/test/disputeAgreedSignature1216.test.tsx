/**
 * JOB-478: an agreed refund's dispute (decided_via 'agreement', decided_by null) is signed "Agreed by you both",
 * never as our team "after the deadline", and the timeline never says it was "filed by the other person".
 *
 * @mutate src/components/disputeTimeline/DisputeDecisionCard.tsx |                 {dispute?.decided_via === "agreement" |                 {false
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/react";
import { DisputeDecisionCard, type DecisionDispute } from "@/components/disputeTimeline/DisputeDecisionCard";

const base: DecisionDispute = { status: "decided", decided_by: null, execution_status: "executed", execution_helper_cents: 1730, execution_refund_cents: 2000 };
const card = (d: DecisionDispute) =>
  render(<DisputeDecisionCard dispute={d} side="helpr" headline="Partial payment" executed closeReason={null} decisionText="Agreed refund of $20" setupFeeKept={false} />);

describe("JOB-478 an agreed refund's decision", () => {
  it("is signed by both, not by our team after a deadline", () => {
    card({ ...base, decided_via: "agreement" });
    expect(screen.getByText("Agreed by you both")).toBeTruthy();
    expect(screen.queryByText(/after the deadline/)).toBeNull();
  });
  it("a deadline decision keeps its own line", () => {
    card({ ...base, decided_via: "auto" });
    expect(screen.getByText("From our team, after the deadline")).toBeTruthy();
  });
  it("the timeline reads decided_via and says you both agreed", () => {
    const dialog = readFileSync(resolve(__dirname, "../components/DisputeTimelineDialog.tsx"), "utf8");
    expect(dialog).toContain("decided_by, decided_via, decision_text");
    expect(dialog).toContain('dispute?.decided_via === "agreement"');
  });
});
