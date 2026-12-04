/**
 * Fix queue 1203, packet Q4-19, FTU-0515: the Working card's face offered "I'm on my way" 3 hours before the start,
 * but the tracker and the server only turn it on 2 hours before, so a tap opened the card onto a greyed copy and the
 * queued step was dropped. The owner's 3 hours is kept: between 3 h and 2 h the face shows the step greyed, with when
 * it turns on, and the tracker and the face read one shared 2-hour constant.
 *
 * @mutate src/pages/jobs/appliedJobCard/helperFaceAction.ts |   if (step?.opensAt && Date.now() < step.opensAt.getTime()) { |   if (false) {
 * @mutate src/components/JobTrackingView.tsx |         const UNLOCK_BEFORE_MS = ON_MY_WAY_UNLOCK_BEFORE_MS; |         const UNLOCK_BEFORE_MS = 2 * 3_600_000;
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { helperFaceAction, helperFaceNextStep, ON_MY_WAY_LEAD_MS } from "@/pages/jobs/appliedJobCard/helperFaceAction";
import { ON_MY_WAY_UNLOCK_BEFORE_MS } from "@/lib/onMyWayWindow";
import { jobStartDateTime } from "@/lib/dateUtils";
import { enJobsHelpr } from "@/lib/i18n/enJobsHelpr";
import { esJobsHelpr } from "@/lib/i18n/esJobsHelpr";
import { blankComments } from "../helpers/blankNonCode";

const job = { id: "j1", status: "in_progress", date_needed: "2026-12-10", start_time: "10:00", helper_dayof_confirmed_at: "2026-12-09T15:00:00Z" };
const start = jobStartDateTime(job.date_needed, job.start_time)!.getTime();
const at = (msBefore: number) => vi.setSystemTime(new Date(start - msBefore));
const face = (step: ReturnType<typeof helperFaceNextStep>) =>
  helperFaceAction({ isMinimalCard: false, isOffered: false, owesReview: false, review: () => {}, manage: () => {}, open: () => {}, step });

afterEach(() => vi.useRealTimers());

describe("FTU-0515: the face never offers On my way before the tracker turns it on", () => {
  it("FTU-0515: between 3 h and 2 h before the start, the face shows I'm on my way greyed, with when it turns on", () => {
    vi.useFakeTimers();
    at(2.5 * 3_600_000);
    const step = helperFaceNextStep(job, null);
    expect(step?.key).toBe("on_the_way");
    const a = face(step);
    expect(a?.label).toBe("I'm on my way");
    expect(a?.disabled).toBe(true);
    expect(a?.note).toBe("I'm on my way turns on at 8:00 AM.");
  });

  it("FTU-0515: from 2 h before it is a live button; over 3 h before the face keeps Manage job", () => {
    vi.useFakeTimers();
    at(ON_MY_WAY_UNLOCK_BEFORE_MS - 60_000);
    const live = face(helperFaceNextStep(job, null));
    expect(live?.label).toBe("I'm on my way");
    expect(live?.disabled).toBeFalsy();
    expect(live?.note).toBeUndefined();
    at(ON_MY_WAY_LEAD_MS + 60_000);
    expect(helperFaceNextStep(job, null)).toBeNull();
  });

  it("FTU-0515: the tracker reads the same 2-hour constant, and the note has Spanish", () => {
    expect(ON_MY_WAY_UNLOCK_BEFORE_MS).toBe(2 * 3_600_000);
    const src = blankComments(readFileSync(join(process.cwd(), "src/components/JobTrackingView.tsx"), "utf8"));
    expect(src).toMatch(/const UNLOCK_BEFORE_MS = ON_MY_WAY_UNLOCK_BEFORE_MS;/);
    expect(enJobsHelpr["jh.face.omwOpensAt"]).toBe("I'm on my way turns on at {time}.");
    expect(esJobsHelpr["jh.face.omwOpensAt"]).toContain("{time}");
  });
});
