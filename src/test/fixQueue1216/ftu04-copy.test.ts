/**
 * Audit fix lane ftu-04 (12-16): first-time-user copy on the poster's job card, job page and job-done box.
 *
 * FTU-0387 the stalled notice and its reminders name the poster's own Mark done and release, never a missing "report a problem".
 * FTU-0391 the missed-day sheet names the decider "our team" (JOB-467's one name), not "Louisiana Helpr".
 * FTU-0406 one destination (/post-job?rebook=) is "Post again" on chips and links, "Post this job again" on a lone button.
 * FTU-0408 the job-done box heading matches its button: "Book <name> again?".
 * FTU-0411 sentence case: "Why this is waiting", "Upload 2 files".
 * FTU-0407 the dispute view is "See the dispute" on the chip, the card front and the job page, both sides.
 * FTU-0415 the poster's Mark done confirm explains the extra day instead of saying "continue day".
 *
 * @mutate src/components/jobDone/JobDoneSummary.tsx | >Book {firstName} again?< | >Hire {firstName} again?<
 * @mutate src/pages/posts/postedJobCard/steps/CompletedStep.tsx | label="Post again" | label="Re-Post"
 * @mutate src/components/jobs/MissedReturnSheet.tsx | "Send to our team" | "Send to Louisiana Helpr"
 */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";
import {
  STALLED_APPROVE_DETAIL_TITLE,
  STALLED_APPROVE_DISABLED_DETAIL,
  stalledNudgeBodyPosted,
} from "../../../supabase/functions/_shared/stalledCompletion";
import { enJobs } from "@/lib/i18n/enJobs";
import { POSTER_FINISH_LABEL } from "../../../supabase/functions/_shared/posterFinish";

const code = (f: string) => blankComments(readFileSync(resolve(__dirname, "../../..", f), "utf8"));

describe("ftu-04 copy fixes", () => {
  it("FTU-0387: the stalled detail and reminders point at Mark done and release, not a report control the card lacks", () => {
    expect(STALLED_APPROVE_DISABLED_DETAIL).toContain(POSTER_FINISH_LABEL);
    for (const second of [false, true]) {
      const body = stalledNudgeBodyPosted("Mow the lawn", second);
      expect(body).toContain(POSTER_FINISH_LABEL);
      expect(body).not.toMatch(/report a problem/i);
      expect(body).not.toContain("—");
    }
  });

  it("FTU-0408: the job-done box asks 'Book <name> again?' above its Book again button", () => {
    const src = code("src/components/jobDone/JobDoneSummary.tsx");
    expect(src).toContain(">Book {firstName} again?<");
    expect(src).not.toMatch(/>Hire \{firstName\} again\?</);
  });

  it("FTU-0406: the repost controls read Post again / Post this job again, never Re-Post or Repost", () => {
    const files = [
      "src/pages/posts/postedJobCard/steps/CompletedStep.tsx",
      "src/pages/posts/postedJobCard/PostedCancelledBlock.tsx",
      "src/pages/user/JobsList.tsx",
    ];
    for (const f of files) expect(code(f), f).not.toMatch(/"Re-Post|>\s*Re-Post|>\s*Repost\s*</);
    expect(code(files[0])).toContain('label="Post again"');
    expect(code(files[1])).toMatch(/>\s*Post this job again\s*</);
    expect(code(files[2])).toMatch(/>\s*Post again\s*</);
  });

  it("FTU-0411: the stalled detail title and the evidence upload button are sentence case", () => {
    expect(STALLED_APPROVE_DETAIL_TITLE).toBe("Why this is waiting");
    expect(code("src/components/DisputeTimelineDialog.tsx")).toContain("`Upload ${evidenceFiles.length} file${");
  });

  it("FTU-0415 + FTU-0391: the Mark done confirm explains the extra day; the missed-day sheet names our team", () => {
    const finish = code("src/components/jobs/PosterFinishSheet.tsx");
    expect(finish).toContain("cancels the extra day you set with");
    expect(finish).not.toContain("ends the continue day");
    const missed = code("src/components/jobs/MissedReturnSheet.tsx");
    expect(missed).toContain('"Send to our team"');
    expect(missed).not.toContain("Louisiana Helpr");
  });

  it("FTU-0407: one name for the dispute view: See the dispute", () => {
    expect(enJobs["jobPage.seeCase"]).toBe("See the dispute");
    for (const f of ["src/pages/posts/postedJobCard/steps/DisputedStep.tsx", "src/pages/jobs/appliedJobCard/DisputedSection.tsx"]) {
      expect(code(f), f).toContain('label="See the dispute"');
      expect(code(f), f).not.toContain("What's been sent");
    }
    expect(code("src/pages/posts/postedJobCard/posterFaceAction.ts")).toContain('label: "See the dispute"');
    expect(code("src/pages/jobs/appliedJobCard/helperFaceAction.ts")).toContain('label: "See the dispute"');
  });
});

describe("FTU-0399: the series payment notices name the day, never a raw date or the admin inbox", () => {
  it("every member message in charge-recurring-visits formats its visit date and points at Helpr support", () => {
    const src = code("supabase/functions/charge-recurring-visits/index.ts");
    expect(src).not.toContain("admin@louisianahelpr.com");
    // Member text: a notification's message, or tellVisitRefund's extra. Admin alerts lead with the intent id (${pi}).
    const member = [...src.matchAll(/(?:message|extra):[^`]*`([^`]*)`/g)].map((m) => m[1]).filter((t) => !t.startsWith("${pi}") && !t.startsWith("The payer paid") && !t.startsWith("["));
    expect(member.length).toBeGreaterThan(5);
    const raw = member.filter((t) => /on \$\{(?:row\.visit_date|visitDate|v\.visitDate)\}/.test(t));
    expect(raw).toEqual([]);
  });
});

describe("FTU-0403: a blocked cancel says who is coming and what to do instead", () => {
  it("names the Helpr, says Message or Helpr support, and has no em dash", async () => {
    const { cancelBlockedMessage } = await import("@/components/job-card/activityActions/useLifecycleHandlers");
    const on = cancelBlockedMessage("Eli", "on_the_way");
    expect(on).toBe("Eli is already on the way, so this job can't be cancelled here. Message Eli, or tell Helpr support and we'll sort out the payment.");
    expect(cancelBlockedMessage(null, "working")).toContain("Your Helpr is already there");
    expect(cancelBlockedMessage("Eli", "arrived", true)).toContain("Your crew is already there");
    expect(code("src/components/job-card/activityActions/useLifecycleHandlers.ts")).not.toContain("the Helpr is already on the way or working");
  });
});

describe("FTU-0405: the Done card and a refunded or fee-kept cancelled card link to the job's receipt", () => {
  it("CompletedStep has a See your receipt chip and PostedCancelledBlock a receipt link, both to /profile?tab=receipts&job=", () => {
    const done = code("src/pages/posts/postedJobCard/steps/CompletedStep.tsx");
    expect(done).toMatch(/key="receipt"[\s\S]{0,300}navigate\(`\/profile\?tab=receipts&job=\$\{job\.id\}`\)/);
    const cancelled = code("src/pages/posts/postedJobCard/PostedCancelledBlock.tsx");
    expect(cancelled).toContain('job.payment_status === "refunded"');
    expect(cancelled).toContain("to={`/profile?tab=receipts&job=${job.id}`}");
  });
});

describe("FTU-0410: the live tracker and the dispute card are readable, and Updated is Louisiana time", () => {
  it("no 10px text on either; the Updated stamp is formatted in America/Chicago", () => {
    const tracker = code("src/components/TrackingStatusLine.tsx");
    expect(tracker).not.toContain("text-ds-10");
    expect(tracker).toMatch(/toLocaleTimeString\("en-US", \{[^}]*timeZone: "America\/Chicago"/);
    expect(tracker).not.toContain("toLocaleTimeString([]");
    expect(code("src/pages/posts/postedJobCard/steps/DisputedStep.tsx")).not.toContain("text-ds-10");
  });
});

describe("FTU-0413: a new-time request names the person, and a clash says who is booked", () => {
  it("the clash names the Helpr on the poster's card and says You're on the Helpr's", async () => {
    const { scheduleClashMessage } = await import("@/components/schedule/ScheduleChangeControl");
    expect(scheduleClashMessage("poster", "Eli")).toBe("Eli is already booked then, so this change couldn't be made. The original time stays.");
    expect(scheduleClashMessage("helper", "Lexi")).toBe("You're already booked then, so this change couldn't be made. The original time stays.");
    expect(scheduleClashMessage(undefined, null)).toMatch(/^Your Helpr is already booked then/);
    const src = code("src/components/schedule/ScheduleChangeControl.tsx");
    expect(src).toContain('{otherFirst ?? "They"} asked to move this to');
    expect(src).not.toContain("lapses");
  });
});

describe("FTU-0438: tapping a review tag never types it into the text box", () => {
  it("the card toggles its own tag list and leaves the text alone", async () => {
    const { render, fireEvent, screen, cleanup } = await import("@testing-library/react");
    const React = await import("react");
    const { ReviewQuestionCard } = await import("@/components/reviewPanel/ReviewQuestionCard");
    const onFeedback = vi.fn();
    const onTags = vi.fn();
    render(React.createElement(ReviewQuestionCard, { question: "How did Eli do?", rating: 5, onRating: () => {}, tags: ["On time", "Friendly"], feedback: "Great job", onFeedback, selectedTags: ["Friendly"], onTags }));
    fireEvent.click(screen.getByRole("button", { name: "On time" }));
    expect(onTags).toHaveBeenCalledWith(["Friendly", "On time"]);
    fireEvent.click(screen.getByRole("button", { name: "Friendly" }));
    expect(onTags).toHaveBeenLastCalledWith([]);
    expect(onFeedback).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Friendly" }).getAttribute("aria-pressed")).toBe("true");
    cleanup();
  });
});

describe("FTU-0440: automatic tip notices name the Helpr and the job, in English and Spanish", () => {
  it("the success and failure notices say automatic tip and carry the name and title", async () => {
    const src = code("supabase/functions/auto-tip-charge/index.ts");
    expect(src).not.toContain("Your auto-tip was sent");
    expect(src).not.toContain("usually because");
    expect(src).toContain('title: first ? `Your automatic tip to ${first} was sent` : "Your automatic tip was sent"');
    expect(src).toContain('title: "Your automatic tip didn\'t go through"');
    const { noticeInSpanish } = await import("@/lib/i18n/noticeEs");
    expect(noticeInSpanish("Your automatic tip to Andre was sent")).toBe("Su propina automática para Andre se envió");
    expect(noticeInSpanish('We sent Andre a $15.00 tip for "Mow lawn". They get all of it. Your card was charged $15.79 in total. No action needed.'))
      .toBe('Le enviamos a Andre una propina de $15.00 por "Mow lawn". Recibe todo. A su tarjeta se le cobró $15.79 en total. No tiene que hacer nada.');
    expect(noticeInSpanish('You don\'t have a saved card, so your automatic tip for "Mow lawn" wasn\'t sent. Tap to tip Andre now.'))
      .toContain("No tiene una tarjeta guardada");
  });

  it("FTU-0387: the stalled reminders read in Spanish too", async () => {
    const { noticeInSpanish } = await import("@/lib/i18n/noticeEs");
    for (const second of [false, true]) {
      expect(noticeInSpanish(stalledNudgeBodyPosted("Mow lawn", second))).toContain("Marcar como hecho y pagar");
    }
  });
});

describe("FTU-0441: After a job says how a card gets saved for automatic tips", () => {
  it("the card line names the checkout box that saves one", () => {
    const src = code("src/pages/profile/AutoTip.tsx").replace(/\s+/g, " ");
    expect(src).toContain('To save one, tick the "next time" box when you pay for your next job.');
  });
});

describe("FTU-0442: review reminders name the person and the job, never 'Last reminder', and say until when", () => {
  it("builds the titles and the until line, and they read in Spanish", async () => {
    const { reviewNagCopy, reviewUntilLabel } = await import("../../../supabase/functions/_shared/reviewNagCopy");
    const until = reviewUntilLabel("2026-12-01T18:00:00Z");
    expect(until).toBe("Thu, Dec 31");
    const poster = reviewNagCopy({ side: "poster", jobTitle: "Mow lawn", revieweeFirst: "Andre", crew: false, until });
    expect(poster.title).toBe('How did Andre do on "Mow lawn"?');
    expect(poster.message).toBe('Take 30 seconds to rate Andre for "Mow lawn". Reviews help the next person feel safe choosing. You can review until Thu, Dec 31.');
    const helpr = reviewNagCopy({ side: "helpr", jobTitle: "Mow lawn", revieweeFirst: "Lexi", crew: false, until });
    expect(helpr.title).toBe("How was working for Lexi?");
    expect(reviewNagCopy({ side: "poster", jobTitle: "Move", revieweeFirst: null, crew: true, until: null }).title).toBe('How did your crew do on "Move"?');
    const src = code("supabase/functions/review-nag-cron/index.ts");
    expect(src).not.toContain("Last reminder");
    const { noticeInSpanish } = await import("@/lib/i18n/noticeEs");
    expect(noticeInSpanish(poster.title)).toBe('¿Cómo le fue a Andre en "Mow lawn"?');
    expect(noticeInSpanish(helpr.title)).toBe("¿Cómo le fue trabajando para Lexi?");
    expect(noticeInSpanish(poster.message)).toContain("Puede dejar su reseña hasta el");
  });

  it("the new titles are on the review email list", () => {
    const sql = readFileSync(resolve(__dirname, "../../../supabase/migrations/20261216210914_ftu0442_review_reminder_titles.sql"), "utf8");
    expect(sql).toContain(`p_title LIKE 'How did % do on "%"?'`);
    expect(sql).toContain("p_title LIKE 'How was working for %?'");
  });
});

describe("FTU-0479: the chat's small labels are sentence case and say what they mean", () => {
  it("new-message pill, load earlier, replying to your own message, message options", async () => {
    const { enMessages } = await import("@/lib/i18n/enMessages");
    const { enScreens } = await import("@/lib/i18n/enScreens");
    expect(enMessages["msg.jumpNewOne"]).toBe("1 new message");
    expect(enMessages["msg.jumpNewN"]).toBe("{n} new messages");
    expect(enMessages["msg.loadEarlier"]).toBe("Load earlier messages");
    expect(enMessages["msg.replyingSelf"]).toBe("Replying to your message");
    expect(enScreens["chat.whatNext"]).toBe("Message options");
  });
});

describe("FTU-0506: the notice quick-action pill and the Send test button are 44px", () => {
  it("pill min-h-11; Send test is the shared outline Button", () => {
    const panel = code("src/components/NotificationPanelView.tsx");
    expect(panel).not.toContain('className="h-9 px-3 text-ds-11');
    expect(panel).toContain('className="min-h-11 px-3 text-ds-12');
    const card = code("src/components/notificationPreferences/TestSendCard.tsx");
    expect(card).not.toMatch(/<button[\s>]/);
    expect(card).toMatch(/<Button[\s\S]{0,40}variant="outline"[\s\S]{0,20}size="sm"/);
  });
});

describe("FTU-0520: the Helpr's pay timing is one sentence with real numbers", () => {
  it("no 'usual payout schedule' or 'next payout' on the Helpr's submitted card and done line", async () => {
    const step = code("src/pages/jobs/appliedJobCard/steps/SubmittedStep.tsx");
    expect(step).not.toContain("usual payout schedule");
    expect(step).toContain("Your bank shows it {STANDARD_PAYOUT_WINDOW}.");
    const { enJobWorking } = await import("@/lib/i18n/enJobWorking");
    const { STANDARD_PAYOUT_PHRASE } = await import("../../../supabase/functions/_shared/escrowTiming");
    const { STANDARD_PAYOUT_WINDOW } = await import("@/lib/payoutTiming");
    expect(enJobWorking["jw.done.payNext"]).toBe(`Approved. We send your pay ${STANDARD_PAYOUT_PHRASE}. Your bank shows it ${STANDARD_PAYOUT_WINDOW}.`);
  });
});
