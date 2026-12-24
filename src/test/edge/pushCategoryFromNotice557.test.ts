/**
 * JOB-557 (audit 1216): every /posts and /jobs push carried Message / View (JOB_ACCEPTED), including "Your card was
 * not charged", "Refund issued: $5", "Application withdrawn" and "Job cancelled". The category now follows the notice
 * type (thread_id on a fanned-out push), and money, cancel and application notices carry none.
 * @mutate supabase/functions/send-push-notification/category.ts | if (NOT_LIVE_TITLE.test(title ?? '')) return undefined |
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const CATEGORY_PATH = "../../../supabase/functions/send-push-notification/category.ts";
const { categoryForNotice } = (await import(/* @vite-ignore */ CATEGORY_PATH)) as {
  categoryForNotice(type: string | null | undefined, title: string | null | undefined, link: string | null | undefined): string | undefined;
};

describe("push buttons follow the notice (JOB-557)", () => {
  it("chat, new jobs and live-job updates keep their buttons", () => {
    expect(categoryForNotice("message", "New message", "/messages?jobId=j")).toBe("MESSAGE");
    expect(categoryForNotice("job_match", "New job near you", "/home?job=j")).toBe("JOB_APPLY");
    expect(categoryForNotice("transit_updates", "Ann is on the way", "/posts?job=j")).toBe("JOB_ACCEPTED");
    expect(categoryForNotice("work_status", "Ann finished their part", "/posts?job=j")).toBe("JOB_ACCEPTED");
    expect(categoryForNotice("job_updates", "Starting soon", "/jobs?job=j")).toBe("JOB_ACCEPTED");
  });

  it("money, cancel and application notices on job links carry no buttons", () => {
    expect(categoryForNotice("payment", "Your card was not charged", "/posts?job=j")).toBeUndefined();
    expect(categoryForNotice("payment", "Refund issued: $5", "/posts?job=j")).toBeUndefined();
    expect(categoryForNotice("info", "Application withdrawn", "/posts?job=j")).toBeUndefined();
    expect(categoryForNotice("application", "New application", "/posts?job=j")).toBeUndefined();
    expect(categoryForNotice("job_updates", "Job cancelled", "/jobs?job=j")).toBeUndefined();
    expect(categoryForNotice("job_updates", "Job payment failed", "/jobs?job=j")).toBeUndefined();
    expect(categoryForNotice("financial_alerts", "Payout sent", "/earnings")).toBeUndefined();
  });

  it("no type (a direct caller): the link decides, as before", () => {
    expect(categoryForNotice(null, "x", "/messages")).toBe("MESSAGE");
    expect(categoryForNotice(undefined, "x", "/jobs?job=j")).toBe("JOB_ACCEPTED");
  });

  it("send-push-notification asks the notice, not only the link", () => {
    const src = readFileSync("supabase/functions/send-push-notification/index.ts", "utf8");
    expect(src).toContain("return categoryForNotice(payload.thread_id, payload.title, payload.link)");
  });
});
