/**
 * JOB-277: the "Access notes updated" notice goes only to people can_read_job_access_notes lets read them, and an
 * open card re-reads the note (a gate code changed on the job day).
 *
 * @mutate supabase/migrations/20261217110450_access_notes_notice_only_to_readers.sql | CASE WHEN v_helper_confirmed IS NOT NULL THEN v_helper END AS uid | v_helper AS uid
 */
import { describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankSqlComments } from "./helpers/blankNonCode";

const fetchNote = vi.fn(async () => "Gate 1234");
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { notes: await fetchNote() }, error: null }) }) }) }) },
}));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
const { useJobAccessNote, ACCESS_NOTE_REFRESH_MS } = await import("@/hooks/useJobAccessNote");

describe("JOB-277: who is told", () => {
  const b = blankSqlComments(effectiveDefs("supabase/migrations").get("job_access_notes_changed")?.stmt ?? "").replace(/\s+/g, " ");
  it("the job's Helpr only once confirmed, crew members only once confirmed, visit Helprs only once confirmed", () => {
    expect(b).toContain("SELECT CASE WHEN v_helper_confirmed IS NOT NULL THEN v_helper END AS uid");
    expect(b).toContain("WHERE g.job_id = v_job AND g.helper_confirmed_at IS NOT NULL");
    expect(b).toContain("IF v_visit.helper_confirmed_at IS NOT NULL THEN v_visit_helprs := v_visit_helprs || v_visit.helper_id;");
    expect(b).not.toMatch(/SELECT v_helper AS uid/);
  });
});

describe("JOB-277: an open card re-reads the note", () => {
  it("on the refresh clock and when the app comes back into view", async () => {
    vi.useFakeTimers();
    try {
      fetchNote.mockClear();
      renderHook(() => useJobAccessNote("job-1", true));
      await act(async () => { await vi.advanceTimersByTimeAsync(5); });
      expect(fetchNote).toHaveBeenCalledTimes(1);
      await act(async () => { await vi.advanceTimersByTimeAsync(ACCESS_NOTE_REFRESH_MS + 5); });
      expect(fetchNote).toHaveBeenCalledTimes(2);
      await act(async () => { document.dispatchEvent(new Event("visibilitychange")); await vi.advanceTimersByTimeAsync(5); });
      expect(fetchNote).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });
});
