/**
 * FTU-1578: "Message / View" showed on payment, refund and cancel pushes because the buttons were picked by link path
 * alone. With notifications.type (the fan-out's thread_id), a job link gets Message/View only for job-progress types.
 * On the merged jobs train that rule is JOB-557's categoryForNotice(type, title, link); these checks read it.
 *
 * @mutate supabase/functions/send-push-notification/category.ts | if (!type) return inferCategoryFromLink(link) | return inferCategoryFromLink(link)
 */
import { describe, expect, it } from "vitest";

const CATEGORY_PATH = "../../../supabase/functions/send-push-notification/category.ts";
const { categoryForNotice } = (await import(/* @vite-ignore */ CATEGORY_PATH)) as {
  categoryForNotice(type: string | null | undefined, title: string | null | undefined, link: string | null | undefined): string | undefined;
};
const inferCategoryFromLink = (link: string, type?: string) => categoryForNotice(type, "", link);

describe("FTU-1578: push buttons follow what the push is about", () => {
  it("money, warning, application and info pushes on job links are a plain tap", () => {
    for (const type of ["payment", "financial_alerts", "warning", "application", "info"]) {
      expect(inferCategoryFromLink("/posts?job=4", type), type).toBeUndefined();
      expect(inferCategoryFromLink("/jobs?job=4", type), type).toBeUndefined();
    }
  });

  it("job-progress pushes keep Message/View", () => {
    for (const type of ["job_update", "job_updates", "transit_updates", "work_status"]) {
      expect(inferCategoryFromLink("/jobs/abc", type), type).toBe("JOB_ACCEPTED");
    }
  });

  it("no type given: the link rule as before; chats and browse unchanged", () => {
    expect(inferCategoryFromLink("/posts")).toBe("JOB_ACCEPTED");
    expect(inferCategoryFromLink("/messages/1", "message")).toBe("MESSAGE");
    expect(inferCategoryFromLink("/home", "job_match")).toBe("JOB_APPLY");
  });
});
