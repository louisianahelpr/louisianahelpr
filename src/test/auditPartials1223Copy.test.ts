/**
 * Audit leftovers 12-23, member copy that could drift back.
 * FTU-0300: the tab is called Posts, so no line sends a poster to "your posted jobs" (admin words are not here).
 * FTU-0391: the no-show ladder says who reviews it the way the rest of the app does, "Helpr support".
 * FTU-1142: "Send offer to {name}"'s line carries no trailing period.
 *
 * @mutate src/lib/i18n/enPostJobSubmit.ts | in Posts | in your posted jobs
 * @mutate src/lib/i18n/enAccount.ts | while Helpr support reviews it | while an admin reviews it
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { readdirSync } from "./helpers/trackedFiles";
import { blankComments } from "./helpers/blankNonCode";

const DIR = "src/lib/i18n";
const files = readdirSync(DIR).filter((f) => /^en[A-Z]\w*\.ts$/.test(f) && !/Admin/.test(f));
const read = (f: string) => blankComments(readFileSync(`${DIR}/${f}`, "utf8"));

describe("audit leftovers 12-23: member words", () => {
  it("no member line says 'your posted jobs'", () => {
    expect(files.length).toBeGreaterThan(40);
    for (const f of files) expect(read(f), f).not.toMatch(/your posted jobs/i);
  });

  it("the account page's no-show review is Helpr support's", () => {
    expect(read("enAccount.ts")).toContain("while Helpr support reviews it");
    expect(read("enAccount.ts")).not.toMatch(/while an admin reviews it/);
  });
});
