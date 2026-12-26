// @mutate src/pages/info/helpCenter/helpCenterContent.ts | , and verify a photo ID and a selfie before you head out." : "One short | ." : "One short
// FTU-1440: Help says a delivery Helpr verifies a photo ID at the first delivery, and what a hired Helpr needs
// (the bank step and what Stripe asks for, and the ID step while the check is on). Spanish twins too.
import { beforeEach, describe, expect, it } from "vitest";
import { FAQ_SECTIONS } from "./helpCenterContent";
import { FAQ_SECTIONS_ES } from "./helpCenterContentEs";
import { setHelpIdOn } from "./helpIdViewer";

const find = (q: string) => FAQ_SECTIONS.flatMap((s) => s.items).find((i) => i.q === q)?.a ?? "";
const findEs = (q: string) => FAQ_SECTIONS_ES.flatMap((s) => s.items).find((i) => i.q === q)?.a ?? "";

beforeEach(() => setHelpIdOn(true)); // off until the switch is known (12-26)

describe("FTU-1440", () => {
  it("delivery answer names the one-time ID check while it is on, and not while off", () => {
    expect(find("Can I deliver Declutter items?")).toContain("You verify a photo ID and a selfie with Stripe once, when you take your first delivery.");
    expect(findEs("¿Puedo hacer entregas de Declutter?")).toContain("cuando toma su primera entrega");
    setHelpIdOn(false);
    expect(find("Can I deliver Declutter items?")).not.toMatch(/photo ID/);
  });
  it("'What do I need once I'm hired?' says what payout setup asks for", () => {
    const a = find("What do I need once I'm hired?");
    expect(a).toMatch(/last 4 of your Social Security number/);
    expect(a).toMatch(/verify a photo ID and a selfie before you head out/);
    expect(a).not.toMatch(/fee/i);
    expect(findEs("¿Qué necesito cuando me contratan?")).toMatch(/Seguro Social/);
    setHelpIdOn(false);
    expect(find("What do I need once I'm hired?")).not.toMatch(/photo ID/);
  });
});
