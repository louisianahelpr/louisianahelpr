/**
 * Audit 12-1 #46 / #66 (rest): in Spanish a Saved Helprs row read "180 jobs together · Last job 1 day ago · Offer a
 * job", the Reviews tab title read "Reviews" and the /25days loader read "Loading…". Each reads the dictionary now.
 *
 * @mutate src/components/profile/savedHelpersTab/lastJobLine.ts |   return wordInLang("sh.lastJob", `Last job ${when}`, { when }); |   return `Last job ${when}`;
 * @mutate src/components/profile/savedHelpersTab/SavedHelperCard.tsx |           {wordInLang("sh.offer", "Offer a job")} |           Offer a job
 * @mutate src/components/profile/ReviewsTab.tsx |         title={wordInLang("acct.reviewsTitle", TAB_TITLES.reviews)} |         title={TAB_TITLES.reviews}
 * @mutate src/pages/sponsor/SponsorPage.tsx |  {wordInLang("acct.sponsorLoading", "Loading…")}</div> |  Loading…</div>
 */
import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";
import { jobsTogetherLine, lastJobLine } from "@/components/profile/savedHelpersTab/lastJobLine";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { es } from "@/lib/i18n/es";
import { enAccount } from "@/lib/i18n/enAccount";
import { esAccount } from "@/lib/i18n/esAccount";

const src = (f: string) => blankComments(readFileSync(resolve(__dirname, "..", "..", f), "utf8"));
const ph = (s: string) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort();
const now = new Date("2026-12-01T18:00:00Z");
const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000 - 60_000).toISOString();

describe("audit 12-1 #46 / #66: Saved Helprs rows, Reviews title, /25days loader in Spanish", () => {
  afterEach(() => __resetLangForTests());

  it("every new word has a Spanish twin with the same blanks", () => {
    const keys = Object.keys(enAccount).filter((k) => k.startsWith("sh.") || k === "acct.reviewsTitle" || k === "acct.sponsorLoading");
    expect(keys.length).toBeGreaterThan(18);
    for (const k of keys) {
      const w = (esAccount as Record<string, string>)[k];
      expect((es as Record<string, string>)[k], k).toBe(w);
      expect(w, `${k} still English`).not.toBe((enAccount as Record<string, string>)[k]);
      expect(ph(w), k).toEqual(ph((enAccount as Record<string, string>)[k]));
    }
  });

  it("English keeps its words", () => {
    expect(jobsTogetherLine(180)).toBe("180 jobs together");
    expect(jobsTogetherLine(1)).toBe("1 job together");
    expect(lastJobLine(daysAgo(1))).toMatch(/^Last job .* ago$/);
  });

  it("Spanish: the row reads Spanish", async () => {
    setLang("es");
    await ensureLangLoaded();
    expect(jobsTogetherLine(180)).toBe("180 trabajos juntos");
    expect(jobsTogetherLine(1)).toBe("1 trabajo juntos");
    expect(lastJobLine(daysAgo(0), now)).toBe("Último trabajo hoy");
    expect(lastJobLine(daysAgo(1), now)).toBe("Último trabajo hace 1 día");
    expect(lastJobLine(daysAgo(5), now)).toBe("Último trabajo hace 5 días");
    expect(lastJobLine(daysAgo(60), now)).toBe("Último trabajo hace 2 meses");
    expect(lastJobLine(daysAgo(800), now)).toBe("Último trabajo hace 2 años");
  });

  it("the card, the Reviews title and the /25days loader go through the dictionary", () => {
    const card = src("src/components/profile/savedHelpersTab/SavedHelperCard.tsx");
    for (const k of ["sh.offer", "sh.remove", "sh.noteLabel", "sh.addNote"]) expect(card, k).toContain(`wordInLang("${k}"`);
    expect(card).toContain("lastJobLine(h.last_job_at)");
    expect(card).toContain("jobsTogetherLine(h.completed_jobs_together)");
    expect(src("src/components/profile/ReviewsTab.tsx")).toContain('wordInLang("acct.reviewsTitle"');
    expect(src("src/pages/sponsor/SponsorPage.tsx")).toContain('wordInLang("acct.sponsorLoading"');
  });
});
