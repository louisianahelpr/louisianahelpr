/**
 * JOB-554 (audit 1216): deleting a chat message removes the row for BOTH people (Messages.tsx deletes it), and an alert
 * already sent keeps its preview; the confirm said only "This message will be permanently deleted".
 * JOB-559: wording slips in Messages: "Load earlier Messages", "1 New Message" (Title Case), "Replying to yourself",
 * and a load-failed line that blamed us even when the phone was offline. (The bell's own words already go through t()
 * and say "You're offline" when it is: FTU-0502 / FTU-0504, NotificationListStates.tsx.)
 *
 * @mutate src/pages/messages/Messages.tsx | otherUserName={activeConvo?.otherUserName} | otherUserName={undefined}
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { enMessages } from "@/lib/i18n/enMessages";
import { esMessages } from "@/lib/i18n/esMessages";
import { blankComments } from "./helpers/blankNonCode";

describe("JOB-554: Delete says it is for everyone", () => {
  it("names the other person and the alert they may have seen, in both languages", () => {
    expect(enMessages["msg.deleteTitle"]).toBe("Delete for everyone?");
    expect(enMessages["msg.deleteBody"]).toBe("This removes the message for you and {name}. If they already got an alert, they may have seen it. This can't be undone.");
    expect(esMessages["msg.deleteBody"]).toContain("{name}");
    // The confirm moved to DeleteMessageConfirm.tsx (size limit); Messages hands it the other person's name.
    const page = blankComments(readFileSync("src/pages/messages/Messages.tsx", "utf8"));
    expect(page.length).toBeGreaterThan(20000);
    expect(page).toContain("otherUserName={activeConvo?.otherUserName}");
    const dialog = blankComments(readFileSync("src/pages/messages/DeleteMessageConfirm.tsx", "utf8"));
    expect(dialog.length).toBeGreaterThan(700);
    expect(dialog).toMatch(/description=\{unsent \? t\("msg\.unsent\.deleteBody"\) : t\("msg\.deleteBody", \{ name: \(otherUserName \|\| t\("msg\.thisPerson"\)\)\.replace\(/);
  });
});

describe("JOB-559: Messages wording", () => {
  it("sentence case, a reply to yourself reads naturally, and no blame on our end", () => {
    expect(enMessages["msg.loadEarlier"]).toBe("Load earlier messages");
    expect(enMessages["msg.jumpNewOne"]).toBe("1 new message");
    expect(enMessages["msg.jumpNewN"]).toBe("{n} new messages");
    expect(enMessages["msg.replyingSelf"]).toBe("Replying to your message");
    expect(enMessages["msg.loadFailedBody"]).toBe("Check your connection, then tap Retry.");
    expect(esMessages["msg.loadFailedBody"]).not.toMatch(/nuestro/);
    for (const k of ["msg.loadFailedBody", "msg.deleteBody"] as const) expect(enMessages[k]).not.toMatch(/—|hiccup/);
  });
});
