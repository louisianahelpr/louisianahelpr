/**
 * Audit 12-1 round 2 (jobs): the English left after round 1 on the Helpr's side.
 *  - High #3: the tracker step hint ("Confirmado: what this step is waiting on"), the Waiting line HELPR_NO_REPLY
 *    ("No reply, so support checks it") and the More sheet's Message row.
 *  - High #1: the job page's person card ("5.0 · 1 review", sr-only "stars from").
 *  - Low #104: /jobs/<missing id> titled "Job" in Spanish (JobDetail's fallback).
 * English stays word for word; Spanish reads the es twins.
 *
 * @mutate src/components/tracker/JobProgress.tsx | t("js.tipWaiting", { step: named })}</span> | `${named}: what this step is waiting on`}</span>
 * @mutate src/components/job-card/jobStatusLine.ts | const helprNoReply = (): string => inLang("cl.helprNoReply", HELPR_NO_REPLY); | const helprNoReply = (): string => HELPR_NO_REPLY;
 * @mutate src/components/declutter/DeclutterSellerCard.tsx | {reviews === 1 ? wordInLang("ip.reviewOne", "1 review") : wordInLang("ip.reviewMany", `${reviews} reviews`, { n: reviews })} | {reviews} review{reviews === 1 ? "" : "s"}
 * @mutate src/pages/jobs/appliedJobCard/ConfirmedSection.tsx |           label={wordInLang("jw.message", "Message")} |           label="Message"
 * @mutate src/pages/jobs/JobDetail.tsx | w("jobPage.title", "Job") | "Job"
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, queryAllByRole, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments } from "./helpers/blankNonCode";

vi.mock("@/integrations/supabase/client", async () => (await import("@/test/helpers/emptySupabaseClient")).emptySupabaseModule());
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchSellerCard: async () => ({ name: "Lexi Lombas", avatarUrl: null, joinedAt: "2026-05-02T12:00:00Z" }),
  fetchSellerRating: async () => ({ avg: 5, count: 1 }),
  fetchSellerReviewTags: async () => [],
  fetchSellerPickupCount: async () => 0,
}));

const { JobProgress } = await import("@/components/tracker/JobProgress");
const { helperDeadline } = await import("@/components/job-card/jobStatusLine");
const { DeclutterSellerCard } = await import("@/components/declutter/DeclutterSellerCard");
const { setLang, ensureLangLoaded, __resetLangForTests } = await import("@/lib/i18n/language");
type Progress = import("@/components/tracker/jobProgressState").JobProgressState;
type Job = import("@/components/job-card/activityConstants").Job;

const ROOT = resolve(__dirname, "..", "..");
const code = (f: string) => blankComments(readFileSync(resolve(ROOT, f), "utf8"));

afterEach(() => { cleanup(); __resetLangForTests(); });
const spanish = () => act(async () => { setLang("es"); await ensureLangLoaded(); });

const live: Progress = { stage: 5, waitingOnYou: false, tone: "progress", word: "", next: "Hallie arrived.", held: true, why: "Waiting on Hallie" } as Progress;

function stepHint(): string {
  const { container } = render(<JobProgress progress={live} />);
  const tip = container.querySelector('[data-step-tip="5"]') as HTMLElement;
  expect(tip).toBeTruthy();
  let got = "";
  queryAllByRole(document.body, "button", { name: (name, node) => { if (node === tip) got = name; return false; } });
  return got;
}

const waitingJob = { id: "j1", revision_acceptance_deadline: "2020-01-01T00:00:00Z" } as unknown as Job;

async function personCard(): Promise<string> {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter><DeclutterSellerCard sellerId="u1" noun="poster" seeLabel="See who posted this job" /></MemoryRouter>
    </QueryClientProvider>,
  );
  await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
  return (document.querySelector("[data-seller-rating]") as HTMLElement | null)?.textContent ?? "";
}

describe("audit 12-1 round 2: the Helpr's Jobs words in Spanish", () => {
  it("English is word for word what it was", async () => {
    expect(stepHint()).toBe("Arrived: what this step is waiting on");
    expect(helperDeadline("revision_sent", waitingJob)?.expiredText).toBe("No reply, so support checks it");
    cleanup();
    expect(await personCard()).toMatch(/5\.0\s*stars from\s*·\s*1 review$/);
  });

  it("Spanish: the step hint, the Waiting line and the review count", async () => {
    await spanish();
    expect(stepHint()).toMatch(/: qué espera este paso$/);
    expect(stepHint()).not.toMatch(/waiting on/);
    cleanup();
    const line = helperDeadline("revision_sent", waitingJob)?.expiredText ?? "";
    expect(line).toBe("Sin respuesta, soporte revisa");
    // One line on a 375 card (CARD_COUNTDOWN_MAX_CHARS).
    expect(line.length).toBeLessThanOrEqual(30);
    const card = await personCard();
    expect(card).toMatch(/5\.0\s*estrellas de\s*·\s*1 reseña$/);
    expect(card).not.toMatch(/review/);
  });

  it("the Helpr's Message chips and the missing-job title go through the dictionaries", async () => {
    const files = ["ActiveJobSection", "ConfirmedSection", "CrewMemberSection", "DisputedSection"].map((f) => code(`src/pages/jobs/appliedJobCard/${f}.tsx`));
    expect(files.length).toBe(4);
    for (const src of files) {
      expect(src).toContain('label={wordInLang("jw.message", "Message")}');
      expect(src).not.toMatch(/label="Message"/);
    }
    expect(code("src/pages/jobs/JobDetail.tsx")).toContain('w("jobPage.title", "Job")');
    await spanish();
    const { wordInLang } = await import("@/lib/i18n/inLang");
    expect(wordInLang("jw.message", "Message")).toBe("Mensaje");
    expect(wordInLang("jw.messageName", "Message Ann", { name: "Ann" })).toBe("Escribir a Ann");
    // Walk2 review: the short, natural "Escribir a", so the Confirmed card's primary stays near the English length at 375.
    expect(wordInLang("jw.messagePoster", "Message the person who posted it")).toBe("Escribir a quien lo publicó");
    expect(wordInLang("jobPage.title", "Job")).toBe("Trabajo");
  });
});
