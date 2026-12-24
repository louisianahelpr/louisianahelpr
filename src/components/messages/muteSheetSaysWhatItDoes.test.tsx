/**
 * JOB-555 (audit 1216): the Mute sheet showed only a title and four times. It now says what muting does on a live job:
 * no alerts for this person's new messages here, messages still arrive, job alerts still come.
 *
 * @mutate src/components/messages/MuteSheet.tsx | about this job. Messages still arrive here, and job alerts like starting soon or cancelled still reach you. | about this job.
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { enMessages } from "@/lib/i18n/enMessages";
import { esMessages } from "@/lib/i18n/esMessages";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { MuteSheet } from "./MuteSheet";
import type { Conversation } from "./types";

describe("Mute sheet explains itself (JOB-555)", () => {
  it("names the person and what keeps coming", () => {
    render(<MuteSheet open onOpenChange={() => {}} convo={{ jobId: "j1", otherUserId: "u2", otherUserName: "Marcus", isMuted: false } as unknown as Conversation} onSnoozeMute={() => {}} onUnmute={() => {}} />);
    expect(screen.getByText(/^No alerts for new messages from Marcus about this job\. Messages still arrive here, and job alerts like starting soon or cancelled still reach you\.$/)).toBeTruthy();
  });

  it("the words are in both dictionaries with the name slot", () => {
    expect(enMessages["msg.mt.what"]).toContain("{name}");
    expect(esMessages["msg.mt.what"]).toContain("{name}");
  });
});
