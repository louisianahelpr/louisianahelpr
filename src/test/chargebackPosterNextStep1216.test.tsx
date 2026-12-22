/**
 * JOB-477 (poster half): the poster is the cardholder, so their card says who disputed it and what they can do;
 * the Helpr's card says whether their money is held or was taken back, and what happens next.
 *
 * @mutate src/components/job-card/PaymentProblemNotice.tsx |           {problem === "chargeback" && posterJobId ? | {false ?
 * @mutate src/components/job-card/PaymentProblemNotice.tsx |       {problem === "chargeback" && !posterJobId ? |       {false ?
 */
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { esMoneyPages } from "@/lib/i18n/esMoneyPages";
import { PaymentProblemNotice } from "@/components/job-card/PaymentProblemNotice";

const job = { payment_status: "chargeback", status: "completed" };

describe("JOB-477 the chargeback notice", () => {
  it("the poster gets a next step", () => {
    render(<MemoryRouter><PaymentProblemNotice job={job} posterJobId="j1" /></MemoryRouter>);
    expect(screen.getByText(/You or your bank disputed this charge\. If that was a mistake, you can ask your bank to drop the dispute/)).toBeTruthy();
    expect(screen.queryByText(/The cardholder disputed this charge/)).toBeNull();
  });
  it("the Helpr reads where the money stands and what happens next", () => {
    render(<MemoryRouter><PaymentProblemNotice job={job} /></MemoryRouter>);
    expect(screen.getByText("The cardholder disputed this charge with their bank.")).toBeTruthy();
    expect(screen.getByText(/held while the bank decides, and a payout already sent may be taken back/)).toBeTruthy();
    expect(screen.getByText(/no payment left to pay you from\. Message Helpr support/)).toBeTruthy();
  });
  it("Spanish says the same", () => {
    expect(esMoneyPages["mny.pp.chargebackHelperMoney"]).toMatch(/retenido mientras el banco decide/);
    expect(esMoneyPages["mny.pp.chargebackHelperMoney"]).toMatch(/ya no queda pago/);
  });
});
