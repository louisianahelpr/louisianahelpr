/**
 * FTU-0448 (first-time user audit 12-03): on You > Reviews, a job review's one-tap tags show as chips (as a Declutter
 * row's do), not inside the quoted text; a fallback name that starts the row is capitalized; an unknown job title
 * ("a job") shows no about line.
 *
 * @mutate src/components/profile/reviewsTab/reviewsAboutYou.tsx |         tags: [...new Set(tags)], |         tags: [],
 * @mutate src/components/profile/reviewsTab/reviewsAboutYou.tsx |         text: prose, |         text: r.feedback,
 * @mutate src/components/profile/reviewsTab/reviewsAboutYou.tsx | r.reviewerName === "a neighbor" ? "A neighbor" : r.reviewerName | r.reviewerName
 * @mutate src/components/profile/reviewsTab/reviewsAboutYou.tsx | r.jobTitle && r.jobTitle !== "a job" ? r.jobTitle : null | r.jobTitle
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: async () => ({ data: [], error: null }) } }));

import { aboutYouRows } from "@/components/profile/reviewsTab/reviewsAboutYou";

const job = (feedback: string, reviewerName = "Kyle M.", jobTitle = "Mow the yard") =>
  ({ id: "jr1", responseText: null, rating: 5, feedback, created_at: "2026-10-29T15:00:00Z", reviewerName, side: "helpr", jobTitle }) as never;

describe("FTU-0448: job review rows on the Reviews tab", () => {
  it("splits the one-tap tags out of the text into chips", () => {
    const [row] = aboutYouRows([job("Did a great job, On time, Would hire again")], []);
    expect(row.text).toBe("Did a great job");
    expect(row.tags).toEqual(["On time", "Would hire again"]);
  });

  it("a tags-only review has no quoted text, only chips", () => {
    const [row] = aboutYouRows([job("On time, Friendly")], []);
    expect(row.text).toBeNull();
    expect(row.tags).toEqual(["On time", "Friendly"]);
    expect(row.tags.length).toBeGreaterThan(1);
  });

  it("capitalizes the fallback name and drops the unknown about line", () => {
    const [row] = aboutYouRows([job("Nice", "a neighbor", "a job")], []);
    expect(row.name).toBe("A neighbor");
    expect(row.about).toBeNull();
  });

  it("keeps a real job title", () => {
    const [row] = aboutYouRows([job("Nice")], []);
    expect(row.about).toBe("Mow the yard");
    expect(row.tags).toEqual([]);
  });
});
