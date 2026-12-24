/**
 * V-119 / V-121 (visual audit 12-03): on Post a job's first screen, "Describe it in your own words" (the easiest way in
 * for someone unsure of the category) came last, and "Use a template" meant nothing to a first-time poster.
 * @mutate src/lib/i18n/enPostJob.ts | "postJob.useTemplate": "Start from a common job", | "postJob.useTemplate": "Use a template",
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { enPostJob } from "@/lib/i18n/enPostJob";
import { es } from "@/lib/i18n/es";

const entry = readFileSync(resolve(__dirname, "../../pages/post-job/EntryChoice.tsx"), "utf8");

describe("Post a job's other ways to start", () => {
  it("V-119: Describe it in your own words leads the links", () => {
    const at = (key: string) => entry.indexOf(`entryLink("${key}"`);
    expect(at("ai")).toBeGreaterThan(-1);
    expect(at("ai")).toBeLessThan(at("templates"));
    expect(at("templates")).toBeLessThan(at("offer"));
  });

  it("V-121: the template link says what it starts from, in both languages", () => {
    expect(enPostJob["postJob.useTemplate"]).toBe("Start from a common job");
    expect(es["postJob.useTemplate" as keyof typeof es]).toBe("Empezar con un trabajo común");
  });
});
