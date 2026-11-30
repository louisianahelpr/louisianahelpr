import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blankComments } from "./helpers/blankNonCode";

/**
 * Q1816 (slow-network run 45975881922, 2026-11-27; the journeys' post legs too): owner 11-20 put When and where
 * BEFORE the budget (FormStep page 3 = "where", page 4 = "price"), but e2e/journeys/postJobForm.ts still filled the
 * budget first, so every leg that posts waited 20 s for "What will you pay?" while "When and where?" was showing.
 * The e2e driver must walk the screens in the app's order: When and where, its Continue, then the budget, whose
 * screen carries "Review, then pay".
 */
// @mutate e2e/journeys/postJobForm.ts |   await next.click();\n  return fillBudget(page, dollars); |   return page.getByRole("button", { name: /Review, then pay/ });
// @mutate src/pages/post-job/FormStep.tsx | <div data-form-page="3" hidden={page !== 3} className="space-y-section"> | <div data-form-page="5" hidden={page !== 5} className="space-y-section">
const driver = blankComments(readFileSync("e2e/journeys/postJobForm.ts", "utf8"));
const form = blankComments(readFileSync("src/pages/post-job/FormStep.tsx", "utf8"));

function body(src: string, name: string): string {
  const start = src.indexOf(`export async function ${name}(`);
  expect(start, `${name} exists`).toBeGreaterThan(-1);
  const next = src.indexOf("\nexport ", start + 1);
  return src.slice(start, next < 0 ? undefined : next);
}

describe("the e2e post-a-job driver walks the form in the app's order", () => {
  it("the app shows When and where (page 3) before the budget (page 4)", () => {
    expect(form.length).toBeGreaterThan(1000); // floor
    const where = form.search(/data-form-page="3"[\s\S]{0,200}screen="where"/);
    const price = form.search(/data-form-page="4"[\s\S]{0,200}screen="price"/);
    expect(where).toBeGreaterThan(-1);
    expect(price).toBeGreaterThan(where);
  });
  it("fillLogistics presses When and where's Continue, then fills the budget", () => {
    const logistics = body(driver, "fillLogistics");
    expect(logistics).toMatch(/name: "Continue", exact: true[\s\S]*\.click\(\);\s*return fillBudget\(page, dollars\);/);
  });
  it("fillBudget waits for the budget screen and returns Review, then pay", () => {
    const budget = body(driver, "fillBudget");
    expect(budget).toMatch(/What will you pay\?/);
    expect(budget).toMatch(/Review, then pay/);
    expect(budget).not.toMatch(/\.click\(\)/);
  });
});
