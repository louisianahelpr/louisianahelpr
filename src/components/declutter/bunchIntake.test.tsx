/**
 * LEAD-BUNCH-34-SLOW: the photos just picked show at once with "Adding N of M…" while they are made ready; before,
 * nothing showed until the first batch was sorted ("like it's not even accepting the pictures").
 * @mutate src/components/declutter/DeclutterBunchIntake.tsx | aria-label={t("sf.pg.photosSorting")} | aria-label="Photos being sorted"
 * @mutate src/components/declutter/DeclutterBunchIntake.tsx |                 {url && <FallbackImg | {false && <FallbackImg
 * @mutate src/components/declutter/DeclutterBunchPhotosStep.tsx |         {sorting && (\n          <BunchIntake |         {false && (\n          <BunchIntake
 */
import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { BunchIntake } from "./DeclutterBunchIntake";
import { blankComments } from "@/test/helpers/blankNonCode";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";

describe("LEAD-BUNCH-34-SLOW: the photos being added show at once", () => {
  afterEach(() => {
    cleanup();
    __resetLangForTests();
  });

  it("FTU-0849: the photo list is labelled in Spanish for a Spanish member", async () => {
    setLang("es");
    await ensureLangLoaded();
    render(<BunchIntake keys={["a"]} urls={new Map()} ready={0} total={1} />);
    expect(screen.getByRole("list", { name: "Fotos que se están separando" })).toBeTruthy();
    expect(screen.queryByLabelText("Photos being sorted")).toBeNull();
  });

  it("shows a square per photo, with its picture as soon as it has one", () => {
    render(<BunchIntake keys={["a", "b", "c"]} urls={new Map([["a", "blob:a"]])} ready={1} total={3} />);
    // FTU-0879: the count is ReadingPhotos' to say, not a second line here.
    expect(screen.queryByRole("status")).toBeNull();
    expect(document.querySelectorAll("[data-bunch-intake-photo]")).toHaveLength(3);
    expect(document.querySelectorAll("[data-bunch-intake-thumb]")).toHaveLength(1);
  });

  it("is on Sell a bunch while a sort runs, fed by each photo's small copy", () => {
    const view = blankComments([readFileSync(resolve(process.cwd(), "src/components/declutter/DeclutterBunchView.tsx"), "utf8"), readFileSync(resolve(process.cwd(), "src/components/declutter/DeclutterBunchPhotosStep.tsx"), "utf8")].join("\n"));
    expect(view).toMatch(/\{sorting && \(\s*<BunchIntake /);
    expect(view).toContain("onCleaned: (key, copy) => {");
    // The small copies live in useSortingThumbs (split out of the view, componentSizeRatchet).
    expect(view).toContain("useSortingThumbs(photos, !!sorting)");
    const hook = blankComments(readFileSync(resolve(process.cwd(), "src/components/declutter/useBunchThumbs.ts"), "utf8"));
    expect(hook).toContain("useBunchThumbs(photos, { paused: sorting, ready: copyUrls })");
  });
});
