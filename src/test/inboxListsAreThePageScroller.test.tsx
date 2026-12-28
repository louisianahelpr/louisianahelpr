/**
 * MNO-25 (messages audit 12-27): Back from a chat or a notice put the member at the top of the list again. The shared
 * restore (ScrollToTop + src/lib/scrollRestore.ts, DBR-01) follows [data-app-page-scroll]; the Inbox's two lists scroll
 * in their own pull-to-refresh box, which did not say it was the page's scroller. The restore itself is proven in
 * scrollRestoreBack1227.test.tsx.
 *
 * @mutate src/components/PullToRefreshWrapper.tsx |       data-app-page-scroll={pageScroll ? "" : undefined} |       data-app-page-scroll={undefined}
 * @mutate src/components/messages/ConversationListBody.tsx |             pageScroll\n |
 * @mutate src/components/NotificationPanelView.tsx |           pageScroll={inline}\n |
 */
import { readFileSync } from "node:fs";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import PullToRefreshWrapper from "@/components/PullToRefreshWrapper";
import { blankComments } from "./helpers/blankNonCode";

describe("the Inbox's lists are the page's scroller (MNO-25)", () => {
  it("the wrapper carries the shared marker only when it is the page's scroller", () => {
    const { container, rerender } = render(<PullToRefreshWrapper refreshing={false} isPulling={false} pageScroll>x</PullToRefreshWrapper>);
    expect(container.firstElementChild?.matches("[data-app-page-scroll]")).toBe(true);
    rerender(<PullToRefreshWrapper refreshing={false} isPulling={false}>x</PullToRefreshWrapper>);
    expect(container.firstElementChild?.matches("[data-app-page-scroll]")).toBe(false);
  });

  it("the chats list has it, the Notifications tab has it, the bell's pop-up and the open chat do not", () => {
    const code = (f: string) => blankComments(readFileSync(f, "utf8"));
    expect(code("src/components/messages/ConversationListBody.tsx")).toMatch(/ref=\{containerRef\}[^>]*\bpageScroll\s+className="flex-1 min-h-0 px-3 py-3"/);
    expect(code("src/components/NotificationPanelView.tsx")).toContain("pageScroll={inline}");
    expect(code("src/components/messages/ChatView.tsx")).not.toContain("pageScroll");
  });
});
