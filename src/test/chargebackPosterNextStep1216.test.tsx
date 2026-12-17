/**
 * JOB-477 (poster half): the poster is the cardholder, so their card says who disputed it and what they can do;
 * the Helpr's card keeps the shared words.
 *
 * @mutate src/components/job-card/PaymentProblemNotice.tsx |           {problem === "chargeback" && posterJobId ? | {false ?
 */
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { PaymentProblemNotice } from "@/components/job-card/PaymentProblemNotice";

const job = { payment_status: "chargeback", status: "completed" };

describe("JOB-477 the chargeback notice", () => {
  it("the poster gets a next step", () => {
    render(<MemoryRouter><PaymentProblemNotice job={job} posterJobId="j1" /></MemoryRouter>);
    expect(screen.getByText(/You or your bank disputed this charge\. If that was a mistake, you can ask your bank to drop the dispute/)).toBeTruthy();
    expect(screen.queryByText(/The cardholder disputed this charge/)).toBeNull();
  });
  it("the Helpr keeps the shared words", () => {
    render(<MemoryRouter><PaymentProblemNotice job={job} /></MemoryRouter>);
    expect(screen.getByText("The cardholder disputed this charge with their bank.")).toBeTruthy();
  });
});
