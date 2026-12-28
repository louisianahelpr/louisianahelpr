/**
 * JWO-20 (jobs audit 2026-12-27): a Spanish-speaking Helpr was told "toque Ya llegué" over a button reading "I've
 * arrived". The class: every label the step rule can put on the job page's bar or the card's face has a Spanish word, and
 * a side-by-side pair still fits its half of the row.
 *
 * JWO-16: once an agreed extra day has gone by, the Helpr's step is finishing it, never "I'm on my way".
 *
 * @mutate src/components/job-card/faceWords.ts |   "I've arrived": "jh.face.arrived", |
 * @mutate src/lib/continueDayWords.ts |   const passed = louisianaToday(new Date()) > row.new_date; |   const passed = false;
 * @mutate src/pages/jobs/appliedJobCard/helperFaceAction.ts |   if (job.continue_day_finish) return markDone; |
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { FACE_WORDS, faceWords } from "@/components/job-card/faceWords";
import { PAIR_LABEL_MAX, pairLabel } from "@/components/ui/pairLabel";
import { jobOnContinueDay } from "@/lib/continueDayWords";
import { helperFaceNextStep } from "@/pages/jobs/appliedJobCard/helperFaceAction";
import { enJobsHelpr } from "@/lib/i18n/enJobsHelpr";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";

afterEach(() => { __resetLangForTests(); vi.useRealTimers(); });

/** Every label helperFaceNextStep and crewMemberFace can return, and the bar's own come-back and message buttons. */
const STEP_LABELS = [
  "I'm on my way", "I've arrived", "Take the before photo", "Start working", "Take the after photo", "Mark it done",
  "Mark fix done", "Mark my part done", "Accept my spot", "Add your photos", "Leave a review", "Confirm",
  "Not finished? Set a day", "Ask for a different day", "Set a different day", "Change day", "Can't come back",
  "Didn't come back", "Message Eli", "Message them", "Find a job",
];

describe("the Helpr's buttons in Spanish", () => {
  it("English stays exactly as written", () => {
    for (const l of STEP_LABELS) expect(faceWords(l)).toBe(l);
  });
  it("every step label, and its short form in a pair, is Spanish", async () => {
    setLang("es");
    await ensureLangLoaded();
    for (const l of STEP_LABELS) {
      expect(faceWords(l), l).not.toBe(l);
      const short = pairLabel(faceWords(pairLabel(l)));
      expect(short, l).not.toBe(pairLabel(l));
    }
    expect(faceWords("I've arrived")).toBe("Ya llegué");
    // The step buttons that lead a pair fit half the row at 320 (pairLabel.ts).
    for (const l of STEP_LABELS.slice(0, 12)) expect(pairLabel(faceWords(pairLabel(l))).length, l).toBeLessThanOrEqual(PAIR_LABEL_MAX);
  });
  it("the English table holds the words the labels already say", () => {
    for (const [label, key] of Object.entries(FACE_WORDS)) expect(enJobsHelpr[key as keyof typeof enJobsHelpr], label).toBeTruthy();
  });
});

describe("an agreed extra day that has gone by", () => {
  const job = {
    id: "j1", status: "in_progress", date_needed: "2032-12-20", start_time: "09:00", require_photo_proof: true,
    helper_dayof_confirmed_at: "2032-12-19T12:00:00Z", helper_on_the_way_at: "2032-12-20T14:00:00Z", helper_arrived_at: "2032-12-20T15:00:00Z",
  };
  const row = (extra = {}) => ({ status: "set" as const, new_date: "2032-12-22", new_start_time: "13:00:00", new_after_photo_at: "2032-12-22T20:00:00Z", ...extra });
  const step = (r: ReturnType<typeof row>) => helperFaceNextStep(jobOnContinueDay(job, r, "job_confirmed"), null)?.label;
  it("offers the finish, its photo first when one is owed", () => {
    vi.useFakeTimers({ now: new Date("2032-12-24T18:00:00Z") });
    expect(step(row())).toBe("Mark it done");
    expect(step(row({ new_after_photo_at: null }))).toBe("Take the after photo");
  });
  it("on the day itself still offers setting out", () => {
    vi.useFakeTimers({ now: new Date("2032-12-22T18:00:00Z") });
    expect(step(row())).toBe("I'm on my way");
  });
});
