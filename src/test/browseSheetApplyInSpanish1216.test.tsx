/**
 * FTU-0376: Browse, the job sheet and the "Application sent" pop-up still had English lines for a Spanish reader.
 *
 * @mutate src/components/dashboard/ApplicationSentDialog.tsx |       title={w("jh.sent.title", "Application sent")} |       title="Application sent"
 * @mutate src/components/dashboard/jobDetailDialog/JobDetailTitleRow.tsx | {descExpanded ? wordInLang("jh.showLess", "Show less") : wordInLang("jh.readMore", "Read more")} | {descExpanded ? "Show less" : "Read more"}
 * @mutate src/components/dashboard/jobDetailDialog/JobDetailBadgeRow.tsx | data-recommended-word="">{t("jobCard.recommended")} | data-recommended-word="">Recommended
 * The feed's error and the distance line are the jobs train's JOB-031 / JOB-019 words (pub.jobsLoadFailed, jh.f.within).
 * @mutate src/components/dashboard/BrowseTasksFeed.tsx |           title={wordInLang("pub.jobsLoadFailed", "We couldn't load jobs.")} |           title="We couldn't load jobs."
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ApplicationSentDialog } from "@/components/dashboard/ApplicationSentDialog";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { blankComments } from "@/test/helpers/blankNonCode";
import { es } from "@/lib/i18n/es";

// Train merge with ftu-12 (FTU-1744): the pop-up reads the member's payout account through useCurrentUser.
// Train merge (FTU-1744): Application sent reads the member's payout account and the payout-setup switch.
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupBlock: () => "needs_hire", usePayoutSetupPaused: () => true }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "h" }, profile: { stripe_account_id: null, stripe_payouts_enabled: false }, loading: false }) }));

afterEach(() => { cleanup(); __resetLangForTests(); });

const src = (p: string) => blankComments(readFileSync(join(process.cwd(), p), "utf8"));

describe("FTU-0376: Browse, sheet and apply speak Spanish", () => {
  it("the Application sent pop-up reads in Spanish, with no English steps", async () => {
    await act(async () => { setLang("es"); await ensureLangLoaded(); });
    render(<ApplicationSentDialog sent={{ jobId: "j1", title: "Cortar el césped", noteWithheld: true, posterName: "Dana P." }} onClose={() => {}} onView={() => {}} />);
    const text = screen.getByTestId("what-next-sheet").textContent ?? "";
    expect(text).toContain("Postulación enviada");
    expect(text).toContain("Dana elige a un Helpr");
    expect(text).toContain("Su nota no se incluyó");
    expect(screen.getByRole("button", { name: "Entendido" })).toBeTruthy();
    for (const english of ["Application sent", "You applied", "picks a Helpr", "Do the job", "Got it", "Your note wasn't included"]) {
      expect(text, english).not.toContain(english);
    }
  });

  it("every new key has its Spanish twin", () => {
    for (const k of ["pub.jobsLoadFailed", "jh.loadMore", "jh.f.within", "jh.readMore", "jh.showLess", "jh.sent.title", "jh.sent.thenPaid", "jh.boostedTitle"]) {
      expect(es[k as keyof typeof es], k).toBeTruthy();
    }
  });

  it("the sheet's badges, read-more and the feed's errors go through the dictionary", () => {
    const badges = src("src/components/dashboard/jobDetailDialog/JobDetailBadgeRow.tsx");
    expect(badges).toContain('wordInLang(`jc.${job.category}`');
    expect(badges).toContain('wordInLang("jobCard.urgent", "Urgent")');
    expect(badges).toContain('wordInLang("jobCard.boosted", "Boosted")');
    expect(src("src/components/dashboard/BrowseTasksFeed.tsx")).toContain('wordInLang("jh.loadMore", "Load more")');
    expect(src("src/components/dashboard/JobFilters.tsx")).toContain('wordInLang("jh.f.within"');
  });
});
