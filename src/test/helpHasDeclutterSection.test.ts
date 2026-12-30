/**
 * AUD31-23 (Legal, help, rules, landing; Medium): Help had no Declutter section (one question under Getting Started),
 * though Declutter is open to everyone. Now a "Declutter" topic answers buying, selling, getting the item (pickup and
 * delivery), problems and refunds, and delivering, each restating the Declutter terms (TermsSection.tsx), with no fee
 * named (membersSeeNoFeeWords).
 *
 * @mutate src/pages/info/helpCenter/helpCenterContent.ts |   { label: "Declutter", desc: "Buy and sell used household things with neighbors: pickup, delivery and refunds." },\n |
 * @mutate src/pages/info/helpCenter/helpCenterContent.ts |         q: "What if something's wrong with my item?", |         q: "Something else?",
 */
import { describe, expect, it } from "vitest";
import { FAQ_SECTIONS, TOPICS } from "@/pages/info/helpCenter/helpCenterContent";

describe("Help has a Declutter section (AUD31-23)", () => {
  const section = FAQ_SECTIONS.find((s) => s.topic === "Declutter");
  it("is a topic with its blurb (the lookup is by exact label)", () => {
    expect(FAQ_SECTIONS.length).toBeGreaterThan(5);
    expect(section).toBeTruthy();
    expect(TOPICS.find((t) => t.label === "Declutter")?.desc).toBeTruthy();
  });

  it("answers buying, selling, getting it, problems and refunds, and delivering", () => {
    const qs = (section?.items ?? []).map((i) => i.q);
    expect(qs).toEqual([
      "How do I buy something on Declutter?",
      "How do I sell?",
      // FTU-0862 (Q4-15): what may not be listed (src/lib/declutter/notAllowed.ts), answered beside How do I sell.
      "What can't I sell?",
      "How do I get the item?",
      "What if something's wrong with my item?",
      "Can I deliver Declutter items?",
      // FTU-0941 (dfix-g-1212): Declutter never asks for an ID (owner 2026-11-20).
      "Do I need an ID to buy or sell on Declutter?",
      // FTU-1529 (Q3-10): giveaways and trades moved here from Getting started.
      "Can I give things away on Declutter?",
      "Can I trade on Declutter?",
      'What is a Declutter strike, and what does "Not approved" mean?', // FTUD-326
      "What is a bump, and what does it cost?",
      "What if I sold something and can't hand it over?", // DSE-06
      "I have my porch pickup, but the seller never posted a photo. What do I do?", // DBU-09
    ]);
    for (const i of section?.items ?? []) expect(i.a.length, i.q).toBeGreaterThan(80);
  });
});
