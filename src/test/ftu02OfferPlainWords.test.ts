/** FTU-0304 (audit 12-16 lane ftu-02): "Hire a saved Helpr" says what happens in plain words, never "first refusal". */
import { describe, expect, it } from "vitest";
import { enPostJob } from "@/lib/i18n/enPostJob";
import { es } from "@/lib/i18n/es";
import { readSource } from "@/test/helpers/walkSource";

describe("offer to a saved Helpr: plain words", () => {
  it("both the panel and the card read postJob.offerH, which has no jargon", () => {
    expect(enPostJob["postJob.offerH"]).toBe("Send the job to one Helpr first. If they don't accept in time, it opens to everyone.");
    expect(es["postJob.offerH"]).not.toMatch(/primera opción/);
    const card = readSource("src/pages/post-job/OfferToSavedHelpr.tsx");
    expect(card).not.toMatch(/first refusal/);
    expect(card).toContain('{t("postJob.offerH")}');
  });
});
