/**
 * Post a job in Spanish (UX-8 phase 1; Auditor 3 A3-3 part 2, 11-01): a member whose language is Spanish reads the
 * step bar, the step rail, each screen's question, the group grid and the Continue button in Spanish. English is
 * the old copy word for word, and the group tiles' English stays one list with jobCategoryGroups (GROUP_TILE_LABEL,
 * GROUP_EXAMPLES), which Edit profile's skill headings also read.
 *
 * @mutate src/components/postjob/JobCategoryGroups.tsx | {t(`postJob.group.${g.id}` as MsgKey)}</span> | {g.label}</span>
 * @mutate src/lib/jobCategoryGroups.ts | const GROUP_TILE_LABEL: Partial<Record<JobCategoryGroupId, string>> = { moving_errands: "Moving & errands" }; | const GROUP_TILE_LABEL: Partial<Record<JobCategoryGroupId, string>> = {};
 * @mutate src/components/postjob/JobCategoryGroups.tsx | placeholder={t("postJob.searchPlaceholder")} | placeholder="e.g. wash my driveway"
 * @mutate src/components/postjob/PostJobStepHeader.tsx |           {ready ? t("postJob.readyShort") : t("postJob.stepOf", { step, count: POST_JOB_STEP_COUNT })}\n |           {ready ? t("postJob.readyShort") : `${step} of ${POST_JOB_STEP_COUNT}`}\n
 * @mutate src/components/postjob/PostJobStepRail.tsx |           const label = t(`postJob.rail.${stepKey}` as MsgKey); |           const label = stepKey;
 * @mutate src/pages/post-job/FormStep.tsx |   return t(`postJob.kindQ.${id}` as MsgKey); |   return `What kind of ${id} job?`;
 * @mutate src/pages/post-job/FormStep.tsx | question={t("postJob.detailsQ")} helper={t("postJob.detailsH")} | question="Tell us about it" helper="A few words and a photo help Helprs say yes."
 * @mutate src/pages/post-job/EntryChoice.tsx | <nav aria-label={t("postJob.otherWays")} | <nav aria-label="Other ways to start"
 */
import { existsSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { es } from "@/lib/i18n/es";
import { enPostJob } from "@/lib/i18n/enPostJob";
import { enPostJobSubmit } from "@/lib/i18n/enPostJobSubmit";
import { crewSizeProblem } from "@/lib/groupJobs";
import { contactLeakFieldError } from "@/lib/contactLeakField";
import { JobCategoryGroups } from "@/components/postjob/JobCategoryGroups";
import { PostJobStepHeader } from "@/components/postjob/PostJobStepHeader";
import { PostJobStepRail } from "@/components/postjob/PostJobStepRail";
import { POST_JOB_SCREEN_COUNT, POST_JOB_STEPS } from "@/components/postjob/postJobScreens";
import { GROUP_EXAMPLES_MAX, JOB_CATEGORY_GROUPS, groupTileLabel } from "@/lib/jobCategoryGroups";
import { blankComments } from "./helpers/blankNonCode";

// The "suggest a category" link under the grid reads a feature switch (React Query); it is not under test here.
vi.mock("@/components/SuggestCategory", () => ({ SuggestCategory: () => null }));

const grid = () => render(<JobCategoryGroups category="" setCategory={() => {}} group={null} setGroup={() => {}} onPicked={() => {}} />);
const tileTitles = () => Array.from(document.querySelectorAll("[data-tile-title]")).map((n) => n.textContent);

describe("Post a job in Spanish", () => {
  afterEach(() => {
    cleanup();
    __resetLangForTests();
  });

  describe("a Spanish-speaking member", () => {
    beforeEach(async () => {
      __resetLangForTests();
      setLang("es");
      await ensureLangLoaded();
    });

    it("the group grid: tile titles, examples, search box", () => {
      grid();
      expect(JOB_CATEGORY_GROUPS.length).toBeGreaterThan(5);
      expect(tileTitles()).toEqual(JOB_CATEGORY_GROUPS.map((g) => es[`postJob.group.${g.id}` as keyof typeof es]));
      expect(tileTitles()).not.toContain("Home");
      expect(screen.getByPlaceholderText(es["postJob.searchPlaceholder"])).toBeTruthy();
      expect(screen.getByText(es["postJob.groupEx.yard"])).toBeTruthy();
    });

    it("the step bar and the step header", () => {
      render(<PostJobStepHeader screen="details" question="q" helper="h" />);
      expect(screen.getByText(es["postJob.stepOf"].replace("{step}", "1").replace("{count}", String(POST_JOB_SCREEN_COUNT)))).toBeTruthy();
      expect(screen.getByRole("progressbar").getAttribute("aria-label")).toBe(es["postJob.progress"]);
    });

    it("the computer's step rail", () => {
      render(<PostJobStepRail screen="price" />);
      const rail = screen.getByRole("navigation");
      expect(rail.getAttribute("aria-label")).toBe(es["postJob.steps"]);
      for (const { key } of POST_JOB_STEPS) expect(rail.textContent).toContain(es[`postJob.rail.${key}` as keyof typeof es]);
      expect(rail.textContent).not.toContain("Budget");
    });

    it("the Spanish tile examples fit the tile as the English must (GROUP_EXAMPLES_MAX)", () => {
      for (const g of JOB_CATEGORY_GROUPS) expect(es[`postJob.groupEx.${g.id}` as keyof typeof es].length, g.id).toBeLessThanOrEqual(GROUP_EXAMPLES_MAX);
    });
  });

  describe("English stays the old copy", () => {
    it("the grid's tiles and examples are jobCategoryGroups' words, word for word", () => {
      grid();
      expect(tileTitles()).toEqual(JOB_CATEGORY_GROUPS.map((g) => groupTileLabel(g)));
      for (const g of JOB_CATEGORY_GROUPS) {
        expect(enPostJob[`postJob.groupEx.${g.id}` as keyof typeof enPostJob]).toBe(g.examples);
        expect(enPostJob[`postJob.group.${g.id}` as keyof typeof enPostJob]).toBe(groupTileLabel(g));
      }
    });

    it("the rail words are the owner's four (11-20) and the questions are unchanged", () => {
      expect(POST_JOB_STEPS.map((s) => enPostJob[`postJob.rail.${s.key}` as keyof typeof enPostJob])).toEqual(["What you need", "When", "Budget", "Post"]);
      render(<PostJobStepHeader screen="details" question="q" helper="h" />);
      expect(screen.getByText(`1 of ${POST_JOB_SCREEN_COUNT}`)).toBeTruthy();
      expect(enPostJob["postJob.groupsQ"]).toBe("What do you need done?");
      expect(enPostJob["postJob.kindQ.yard"]).toBe("What kind of yard job?");
      expect(enPostJob["postJob.kindQ.pets"]).toBe("What kind of pet care?"); // JOB-091
      expect(enPostJob["postJob.kindQ.moving_errands"]).toBe("Which kind of move or errand?");
    });
  });

  it("the screens read their words through t(), not English literals", () => {
    const form = blankComments(readFileSync("src/pages/post-job/FormStep.tsx", "utf8"));
    const entry = blankComments(readFileSync("src/pages/post-job/EntryChoice.tsx", "utf8"));
    for (const lit of ['"What do you need done?"', '"Tell us about it"', '"When and where?"', '"Set a budget to continue"']) {
      expect(form, lit).not.toContain(lit);
    }
    // Screen 1b's question (groupQuestion) reads its words from t(), one key per group, all in Spanish too.
    const gq = form.match(/function groupQuestion\([^)]*\)[^{]*\{([\s\S]*?)\n\}/)?.[1] ?? "";
    expect(gq).toContain("t(`postJob.kindQ.${id}` as MsgKey)");
    expect(gq).not.toMatch(/What kind/);
    for (const g of JOB_CATEGORY_GROUPS) expect(es[`postJob.kindQ.${g.id}` as keyof typeof es], g.id).toMatch(/^¿/);
    for (const lit of ['"Use a template"', '"Offer a job to a saved Helpr"', '"Describe it in your own words"', '"Other ways to start"']) {
      expect(entry, lit).not.toContain(lit);
    }
  });

  // Audit 12-21 JOB-059: the lines beyond the page's own form. A new English toast or line in one of these fails here.
  describe("the submit toasts, picker, group card, tax question and AI builder (JOB-059)", () => {
    const files = [
      "src/pages/post-job/useJobSubmit.ts",
      "src/pages/post-job/useJobFormEffects.tsx",
      "src/pages/post-job/OfferToSavedHelpr.tsx",
      "src/pages/post-job/EntryChoice.tsx",
      "src/pages/post-job/FormStep.tsx",
      "src/pages/jobs/jobPage/ExpiredRepost.tsx",
      "src/components/postjob/GroupJobCard.tsx",
      "src/components/postjob/AiJobBuilder.tsx",
      "src/components/postjob/LogisticsSection.tsx",
      "src/components/postjob/detailsSection/TaxKindQuestion.tsx",
      "src/lib/groupJobs.ts",
    ].map((path) => ({ path, src: blankComments(readFileSync(existsSync(path) ? path : path.replace(/x$/, ""), "utf8")) }));

    // @mutate src/pages/post-job/useJobSubmit.ts | toast.error(wordInLang("pjs.needTitle", "Give your job a title.")) | toast.error("Give your job a title.")
    it("no toast, label or screen line is a bare English literal", () => {
      const bare: string[] = [];
      for (const { path, src } of files) {
        for (const re of [
          /toast\.\w+\(\s*["`][^"`]*["`]/g,
          /(?:description|label):\s*"[A-Z][^"]* [^"]*"(?!, sub:)/g,
          /(?:title|body|label|placeholder|aria-label)="[A-Z][^"]*"/g,
          />\s*[A-Z][a-z]+(?: [a-zA-Z']+){1,}[.?…]?\s*</g,
        ]) for (const m of src.match(re) ?? []) bare.push(`${path}: ${m.trim()}`);
      }
      expect(bare).toEqual([]);
    });

    // @mutate src/lib/i18n/enPostJobSubmit.ts | "Pick a date for the job." | "Pick a day."
    it("the dictionary's English is the code's English, and every key has Spanish of its own", () => {
      let checked = 0;
      for (const { path, src } of files) {
        for (const [, key, english] of src.matchAll(/wordInLang\("(pjs\.[^"]+)", "((?:[^"\\]|\\.)*)"/g)) {
          expect(enPostJobSubmit[key as keyof typeof enPostJobSubmit], `${path} ${key}`).toBe(JSON.parse(`"${english}"`));
          checked++;
        }
      }
      expect(checked).toBeGreaterThanOrEqual(60);
      for (const [key, english] of Object.entries(enPostJobSubmit)) {
        const spanish = es[key as keyof typeof es];
        expect(spanish, key).toBeTruthy();
        expect(spanish, key).not.toBe(english);
        expect(english, key).not.toMatch(/\u2014/);
        expect(spanish.match(/\{\w+\}/g)?.sort() ?? [], key).toEqual(english.match(/\{\w+\}/g)?.sort() ?? []);
      }
    });

    it("a Spanish poster reads the crew and contact lines in Spanish", async () => {
      setLang("es");
      await ensureLangLoaded();
      expect(crewSizeProblem("12", 100)).toBe("Un trabajo en grupo necesita de 2 a 10 Helprs.");
      expect(contactLeakFieldError("call 504-555-0123", "job title")).toMatch(/^Hay un número de teléfono en el título del trabajo/);
    });
  });
});
