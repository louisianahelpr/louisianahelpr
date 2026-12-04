/**
 * Fix queue 1203, packets Q4-25 + Q4-135, second round: the rest of the inbox, the no-show notice and the welcome
 * email's headings.
 *
 * V-258: chat titles were cut to about 15 letters in a 400px list ("SEED Trim two cr…"). The title's basis is 12rem, so
 * the status chip drops under it instead of eating it, and the list is 480px from 1400px.
 * FTU-0457: Archived was both the last inbox chip and an item in the filter menu. The chip stays; the menu says
 * "Select conversations" (it picks conversations) and Pinned.
 * FTU-0545: a Helpr's no-show warning said only that a warning exists. It says who reported it, what it means and
 * where to write, in the server's notice and the template alike (proof: src/test/pglite/noShowWarningWords.pglite.mjs).
 * FTU-0120: with no saved place the welcome email listed the newest items statewide under "For sale near you". Those
 * are headed "Just listed" now (jobs were already "Open jobs in Louisiana", FTU-1740).
 *
 * @mutate src/components/messages/ConversationRow.tsx | basis-[12rem] grow text-ds-15 | basis-[7.5rem] grow text-ds-15
 * @mutate src/pages/messages/useTwoPane.ts | "w-[360px] min-[1300px]:w-[420px] min-[1400px]:w-[480px]" | "w-[360px] min-[1300px]:w-[420px]"
 * @mutate src/components/messages/InboxMenus.tsx |           {wordInLang("msg.selectConversations", "Select conversations")} |           {wordInLang("msg.selectMessages", "Select messages")}
 * @mutate supabase/functions/_shared/notification-templates.ts | `The poster reported you didn't show up for "${jobTitle(f)}". | `You received a no-show warning for "${jobTitle(f)}".
 * @mutate supabase/functions/_shared/email-templates/welcome.tsx | heading={itemsNear ? copy.itemsHeading : copy.itemsHeadingFar} | heading={copy.itemsHeading}
 * @mutate supabase/functions/welcome-emails/index.ts |               itemsNear: m.latitude != null && m.longitude != null, | 
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

import { ConversationRow } from "@/components/messages/ConversationRow";
import { MessageThreadSkeleton } from "@/components/ui/skeletons/MessageThreadSkeleton";
import type { Conversation } from "@/components/messages/types";
import { InboxOptionsMenu } from "@/components/messages/InboxMenus";
import { MESSAGES_LIST_PANE_CLASS } from "@/pages/messages/useTwoPane";
import { enMessages } from "@/lib/i18n/enMessages";
import { esMessages } from "@/lib/i18n/esMessages";
import { NOTIFICATION_TEMPLATES } from "../../../supabase/functions/_shared/notification-templates";
import { noticeInSpanish } from "../../../supabase/functions/_shared/noticeEs";
import { WELCOME_COPY } from "../../../supabase/functions/_shared/welcomeEmail";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";

afterEach(cleanup);

const src = (rel: string) => blankComments(readFileSync(resolve(__dirname, "../../..", rel), "utf8"));
const basisRem = (el: Element) => Number(/\bbasis-\[(\d+(?:\.\d+)?)rem\]/.exec(el.className.toString())?.[1] ?? 0);

describe("V-258: chat titles are not cut to 15 letters", () => {
  it("V-258: the title's basis holds about 24 letters, so the status chip drops under it, and the skeleton matches", () => {
    render(
      <ConversationRow
        convo={{
          otherUserId: "u-1",
          otherUserName: "Hallie H.",
          jobId: "j-1",
          jobTitle: "Trim two crepe myrtles in the front yard",
          jobStatus: "completed",
          lastMessage: "Thanks again",
          lastAt: "2026-10-28T15:00:00Z",
          unread: 0,
        } as unknown as Conversation}
        currentUserId="me"
        openConvo={() => {}}
      />,
    );
    const title = screen.getByTestId("row-title");
    // ~8px a letter at ds-15: 24 letters need about 192px (12rem); the old 7.5rem held about 15.
    expect(basisRem(title) * 16).toBeGreaterThanOrEqual(192);
    expect(screen.getByTestId("row-status-chip").parentElement).toBe(title.parentElement);
    cleanup();
    render(<MessageThreadSkeleton />);
    expect(basisRem(screen.getByTestId("skeleton-name"))).toBe(12);
  });

  it("V-258: the desktop list is 480px from 1400px (about 900px of chat sat empty beside a 400px list at 1440)", () => {
    expect(MESSAGES_LIST_PANE_CLASS.split(/\s+/)).toContain("min-[1400px]:w-[480px]");
  });
});

describe("FTU-0457: the inbox filter menu does not repeat the Archived chip", () => {
  it("FTU-0457: the menu holds Select conversations and Pinned, and no Archived", () => {
    render(<InboxOptionsMenu canSelect onSelect={() => {}} onPinned={() => {}} triggerClassName="" iconClassName="" />);
    const trigger = screen.getByRole("button");
    trigger.focus();
    fireEvent.keyDown(trigger, { key: "Enter" });
    const items = screen.getAllByRole("menuitem").map((e) => (e.textContent ?? "").trim());
    expect(items).toEqual(["Select conversations", "Pinned"]);
    expect(items).not.toContain("Archived");
  });

  it("FTU-0457: the new words are in both languages, and the Archived chip is still the inbox's last chip", () => {
    expect(enMessages["msg.selectConversations"]).toBe("Select conversations");
    expect(esMessages["msg.selectConversations"]).toBe("Seleccionar conversaciones");
    const sections = src("src/pages/messages/useMessageSections.tsx");
    expect(sections).toContain('{ value: "archived", label: t("msg.filterArchived") },');
  });
});

describe("FTU-0545: the no-show warning says what it means and how to answer", () => {
  const built = NOTIFICATION_TEMPLATES.no_show_reported.build({
    job: { id: "J", title: "Mow two lawns", status: "open" },
    senderRole: "poster",
    noShowAction: "warning",
  } as unknown as Parameters<typeof NOTIFICATION_TEMPLATES.no_show_reported.build>[0]);

  it("FTU-0545: the warning names the report, the next step on the ladder and the email", () => {
    expect(built?.message).toBe(
      'The poster reported you didn\'t show up for "Mow two lawns". This is a warning on your record. If a different poster reports a no-show too, your account is restricted for 7 days. If you were there, email admin@louisianahelpr.com and tell us what happened.',
    );
    expect(built?.type).toBe("job_updates");
    expect(built?.link).toBe("/profile?tab=warnings");
  });

  it("FTU-0545: the server's own notice (the newest report_helper_no_show) writes the same words", () => {
    const def = effectiveDefs("supabase/migrations").get("report_helper_no_show");
    expect(def?.file).toBe("20261204001500_no_show_warning_says_what_it_means.sql");
    const body = blankSqlComments(def?.stmt ?? "").replace(/\s+/g, " ");
    const [before, after] = built!.message.split("Mow two lawns");
    const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
    expect(body).toContain(`ELSE ${q(before)} || COALESCE(NULLIF(btrim(v_job_title), ''), 'your job') || ${q(after)} END`);
  });

  it("FTU-0545: the warning reads in Spanish too", () => {
    const es = noticeInSpanish(built!.message);
    expect(es).toContain('reportó que usted no llegó a "Mow two lawns"');
    expect(es).toContain("admin@louisianahelpr.com");
  });
});

describe("FTU-0120: the welcome email does not call statewide items near", () => {
  it("FTU-0120: with no saved place the items are headed Just listed, in both languages", () => {
    for (const step of [1, 3] as const) {
      expect(WELCOME_COPY.en[step].itemsHeadingFar).toBe("Just listed");
      expect(WELCOME_COPY.es[step].itemsHeadingFar).toBe("Recién publicado");
      expect(WELCOME_COPY.en[step].itemsHeadingFar).not.toMatch(/near/i);
    }
    expect(src("supabase/functions/_shared/email-templates/welcome.tsx")).toContain("heading={itemsNear ? copy.itemsHeading : copy.itemsHeadingFar}");
    expect(src("supabase/functions/welcome-emails/index.ts")).toContain("itemsNear: m.latitude != null && m.longitude != null,");
  });
});
