/**
 * V-332 (owner 12-22): a phone's back-arrow screens keep Help and carry the Inbox beside it, at the shared header, so
 * a member on a job, a setting or an item can reach their messages without going back out first.
 *
 * @mutate src/components/PageHeader.tsx | <HeaderInboxEntry /> | {null}
 * @mutate src/components/inbox/TopBarInbox.tsx | if (!user \|\| pathname.startsWith("/admin")) return null; | if (!user) return null;
 * @mutate src/components/PageHeader.tsx | const longTitleBelow = wrapTitle && !!titleActions | const longTitleBelow = false && !!titleActions
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import PageHeader from "@/components/PageHeader";

const auth = vi.hoisted(() => ({ user: { id: "u1" } as { id: string } | null }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: auth.user, isReady: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: auth.user, profile: null, isAdmin: false }) }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));

function Where() {
  return <output data-testid="where">{useLocation().pathname}</output>;
}
const mount = (path: string, props: Partial<Parameters<typeof PageHeader>[0]> = {}) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <PageHeader title="Payments" {...props} />
      <Where />
    </MemoryRouter>,
  );

describe("V-332: Help and the Inbox on a phone's back-arrow screens", () => {
  beforeEach(() => { auth.user = { id: "u1" }; });

  it("a member sees Help, then the Inbox beside it, and the Inbox opens", async () => {
    mount("/profile");
    const inbox = await screen.findByRole("button", { name: "Inbox" });
    const help = screen.getByRole("button", { name: "Help" });
    expect(inbox.parentElement).toBe(help.parentElement);
    expect(help.compareDocumentPosition(inbox) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(inbox);
    expect(screen.getByTestId("where").textContent).toBe("/messages");
  });

  it("a guest and Admin have neither", () => {
    auth.user = null;
    const { unmount, container } = mount("/profile");
    expect(container.querySelector("[data-inbox-placeholder], [data-testid=top-bar-inbox], [data-testid=help-entry]")).toBeNull();
    unmount();
    auth.user = { id: "u1" };
    const admin = mount("/admin");
    expect(admin.container.querySelector("[data-inbox-placeholder], [data-testid=top-bar-inbox], [data-testid=help-entry]")).toBeNull();
  });

  it("a long title beside page icons takes its own full line on a phone; a short one stays in the row", () => {
    const long = mount("/jobs/1", { title: "Haul off an old couch and two chairs", wrapTitle: true, titleActions: <button>Save</button> });
    expect(long.getByRole("heading", { level: 1 }).parentElement?.className).toContain("max-sm:basis-full");
    long.unmount();
    const short = mount("/jobs/1", { title: "Mow a lawn", wrapTitle: true, titleActions: <button>Save</button> });
    expect(short.getByRole("heading", { level: 1 }).parentElement?.className).not.toContain("basis-full");
  });
});
