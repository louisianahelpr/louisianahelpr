/**
 * Whole-app audit 11-10, Builder 2:
 *   F239 /rules opened with five long bullets and the numbers that matter (24+ hours, the approval window, 72-hour)
 *     were buried in them; they are bold now, the words unchanged.
 *   F238 /privacy's short version did not answer "who sees my ID"; one line says Stripe checks it and no member sees it.
 *
 * @mutate src/pages/info/legal/CommunitySection.tsx | <strong className="font-semibold">24 hours</strong> before | 24 hours before
 * @mutate src/pages/info/legal/CommunitySection.tsx |   const b = (n: number) => <strong className="font-semibold">{n} hours</strong>; |   const b = (n: number) => <>{n} hours</>;
 * @mutate src/pages/info/legal/PrivacySection.tsx | ? "Your photo ID is checked by Stripe and never shown to other members." | ? ""
 */
import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { blankComments } from "./helpers/blankNonCode";
import { CommunityContent } from "@/pages/info/legal/CommunitySection";

afterEach(() => cleanup());

describe("F239: the rules short version bolds its numbers", () => {
  it("24+ hours, the approval window and 72-hour are <strong>; the sentences read the same", () => {
    render(<MemoryRouter><CommunityContent /></MemoryRouter>);
    const card = screen.getByText("The short version").closest("div.rounded-\\[20px\\]") as HTMLElement;
    const strong = [...card.querySelectorAll("li strong")].map((s) => s.textContent);
    // V-609 (12-9): the plain-words rewrite says "up to 24 hours before the job starts".
    const firstLine = card.querySelector("li")!;
    expect([...firstLine.querySelectorAll("strong")].map((s) => s.textContent)[1]).toBe("24 hours");
    // FTU-0922/FTU-1533 (12-9): the fix-and-dispute line is one timeline now; its windows are bold the same way.
    expect(strong).toContain("72 hours");
    expect(strong.some((s) => /^\d+ hours$/.test(s ?? ""))).toBe(true);
    const items = [...card.querySelectorAll("li")].map((li) => li.textContent ?? "");
    expect(items[0]).toMatch(/^If you hire someone: Cancel for free up to 24 hours before the job starts, less the small card processing cost\. After that, part of the price goes to the Helpr/);
    expect(items[2]).toMatch(/^If something goes wrong: Before you approve: .* the Helpr has 72 hours to fix it, .*Tap Not done right on the job page\.$/);
  });
});

describe("F238: the privacy short version says who sees your ID", () => {
  it("one line, for every reader", () => {
    const src = blankComments(readFileSync("src/pages/info/legal/PrivacySection.tsx", "utf8"));
    // Final review 12-26: while the ID check is off, the line does not say the reader's ID is checked.
    expect(src).toMatch(/idCheckOn\s*\? "Your photo ID is checked by Stripe and never shown to other members\."\s*: "If you verify a photo ID, Stripe checks it and it is never shown to other members\.",/);
  });
});
