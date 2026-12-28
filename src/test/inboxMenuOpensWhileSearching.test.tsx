/**
 * The Inbox's filter menu opens on the first tap while its search is open (2026-12-28). Opening the menu moves the focus
 * out of the empty search field, which folds the search away; the folded row drew a NEW menu button, so the menu that
 * had just opened went with the old one and nothing showed. Prod audit #2245 had it as "the more menu has no Any
 * status" at 320, 375, 414 and 1440 (run 52074226040): the menu held nothing because there was no menu.
 *
 * @mutate src/components/messages/MessagesSearchRow.tsx | const more = <Fragment key="more">{moreMenu}</Fragment>; | const more = moreMenu;
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MessagesSearchRow } from "@/components/messages/MessagesSearchRow";
import { MessagesMoreMenu } from "@/components/messages/InboxMenus";

const row = () => (
  <MessagesSearchRow
    value=""
    onChange={vi.fn()}
    moreMenu={<MessagesMoreMenu isDefaultFilter showTabs inboxTab="all" onTab={vi.fn()} canSelect={false} onSelect={vi.fn()} onPinned={vi.fn()} />}
  />
);
const menuButton = () => screen.getByRole("button", { name: "Inbox views and options", hidden: true });

describe("the Inbox's filter menu beside its search", () => {
  it("opens on the first tap while the search is open, and the empty search folds away", async () => {
    render(row());
    fireEvent.click(screen.getByRole("button", { name: "Search conversations" }));
    const field = screen.getByRole("searchbox", { name: "Search conversations" });
    expect(field).toHaveFocus();
    fireEvent.pointerDown(menuButton(), { button: 0, ctrlKey: false, pointerType: "mouse" });
    expect(await screen.findByRole("menuitemradio", { name: "Any status" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Pinned" })).toBeInTheDocument();
    // The state that lost it: the field is gone and the menu is still here.
    expect(screen.queryByRole("searchbox", { hidden: true })).toBeNull();
  });

  it("opens with the search shut, as before", async () => {
    render(row());
    fireEvent.pointerDown(menuButton(), { button: 0, ctrlKey: false, pointerType: "mouse" });
    expect(await screen.findByRole("menuitemradio", { name: "Hired & working" })).toBeInTheDocument();
  });
});
