/**
 * FTU-1551: the Trust & Safety blurb promises "Disputes, reporting, and ID checks", but "What if there's a dispute?"
 * sat under Payments. It now lives under Trust & Safety (Spanish twin too, same order), next to the ID answer
 * ("How are Helprs verified?") and the Helpr Guarantee, so the blurb is true.
 * @mutate src/pages/info/helpCenter/helpCenterContent.ts | Disputes, reporting, and ID checks. | Reporting and ID checks.
 */
import { describe, expect, it } from "vitest";
import { FAQ_SECTIONS, TOPICS } from "@/pages/info/helpCenter/helpCenterContent";
import { FAQ_SECTIONS_ES } from "@/pages/info/helpCenter/helpCenterContentEs";

const section = (topic: string) => FAQ_SECTIONS.find((s) => s.topic === topic)!;

describe("FTU-1551: the Trust & Safety card holds what its blurb names", () => {
  it("the blurb names disputes and ID checks", () => {
    expect(TOPICS.find((t) => t.label === "Trust & Safety")?.desc).toMatch(/Disputes.*ID checks/);
  });

  it("the dispute answer is under Trust & Safety, not Payments", () => {
    const qs = section("Trust & Safety").items.map((i) => i.q);
    expect(qs).toContain("What if there's a dispute?");
    expect(qs).toContain("How are Helprs verified?");
    expect(section("Payments & how your money is held").items.map((i) => i.q)).not.toContain("What if there's a dispute?");
  });

  it("the Spanish twin moved with it", () => {
    const es = FAQ_SECTIONS_ES.find((s) => s.topic === "Trust & Safety")!;
    expect(es.items.map((i) => i.q)).toContain("¿Y si hay una disputa?");
  });
});
