/**
 * Whole-app audit 11-10, Builder 2:
 *   F427 Job chat: an unlabelled trash icon sat beside every message you sent, one tap from the delete confirm. The
 *         inline button is gone; delete lives in the long-press MessageActionSheet (its handleDelete, same confirm).
 *   F432 Messages list: the only unread cue was a weight step and a small dot; unread rows now carry a count pill
 *         ("2") in the top-right cluster beside the time.
 *   F235 /support (public and Profile > Support): the reply-time promise showed only after sending; it now sits at
 *         the top of both forms. (Signed-in members were already not asked for name/email: Support.tsx `identified`.)
 *
 * @mutate src/components/messages/ConversationRow.tsx | {hasUnreadFromOther && (\n                  <span\n                    aria-hidden="true"\n                    data-testid="row-unread-count" | {false && (\n                  <span\n                    aria-hidden="true"\n                    data-testid="row-unread-count"
 * @mutate src/components/messages/ConversationRow.tsx | {c.unread > 99 ? "99+" : c.unread} | {c.unread}
 * @mutate src/components/support/SupportForm.tsx | `We reply by email to ${draft.email.trim()}. ${SUPPORT_REPLY_PROMISE}` | `We reply by email to ${draft.email.trim()}.`
 * Area 08 L15 (design audit 11-18): on /support the promise is said ONCE in the form (under Send), not twice.
 * @mutate src/components/support/SupportForm.tsx | {wl("fd.sup.realPerson", "A real person reads every message.")} | {wl("fd.sup.realPerson", "A real person reads every message.")} {SUPPORT_REPLY_PROMISE}
 * FTU-0926 (12-21): the You tab and /support are one form (SupportForm), so one file is checked.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { blankComments } from "./helpers/blankNonCode";

const code = (f: string) => blankComments(readFileSync(f, "utf8"));

describe("F427: no inline trash button on a sent message", () => {
  it("MessageBubble renders no delete control; MessageActionSheet still owns delete", () => {
    const bubble = code("src/components/messages/MessageBubble.tsx");
    expect(bubble).not.toContain("Trash2");
    expect(bubble).not.toContain('aria-label={t("chat.deleteMessage")}');
    // MNO-05 (12-27): the one inline Delete is on a message that was never sent, in words, never on a sent one.
    expect(bubble.match(/onClick=\{\(\) => onDelete\(m\.id\)\}/g)).toHaveLength(1);
    expect(bubble).toMatch(/\{\(isFailed \|\| isRefused\) && onDelete && \(\s*<InlineTextButton onClick=\{\(\) => onDelete\(m\.id\)\}/);
    const sheet = code("src/components/messages/MessageActionSheet.tsx");
    expect(sheet).toContain("onDelete(message.id);");
  });
});

describe("F432: unread rows carry a count pill beside the time", () => {
  it("renders row-unread-count only for unread rows, capped at 99+", () => {
    const src = code("src/components/messages/ConversationRow.tsx");
    const start = src.indexOf('data-testid="row-time-cluster"');
    expect(start).toBeGreaterThan(0);
    const cluster = src.slice(start, src.indexOf("</span>\n            </div>", start));
    expect(cluster).toMatch(/\{hasUnreadFromOther && \(\s*<span\s+aria-hidden="true"\s+data-testid="row-unread-count"/);
    expect(cluster).toContain('{c.unread > 99 ? "99+" : c.unread}');
    expect(cluster).toContain('background: "hsl(var(--bark))"');
  });
});

describe("F235: the support form states the reply time before sending", () => {
  it("heads the form with a real person, and says the reply time exactly once, under Send", () => {
    const src = code("src/components/support/SupportForm.tsx");
    const form = src.slice(src.indexOf("<form"), src.indexOf("</form>"));
    expect(form.length).toBeGreaterThan(500);
    // Area 08 L15: "A real person reads every message." heads the form, without the reply time.
    expect(form).toMatch(/data-support-reply-time="">\s*\{wl\("fd\.sup\.realPerson", "A real person reads every message\."\)\}\s*<\/p>/);
    expect(form).not.toMatch(/(?<!\$)\{SUPPORT_REPLY_PROMISE\}/);
    expect((form.match(/data-support-reply-promise=""/g) ?? []).length).toBe(1);
    expect(form.indexOf("data-support-reply-promise")).toBeGreaterThan(form.indexOf('type="submit"'));
    // Both doors draw that form.
    for (const f of ["src/pages/info/Support.tsx", "src/components/profile/SupportInline.tsx"]) expect(code(f), f).toContain("<SupportForm");
  });
});
