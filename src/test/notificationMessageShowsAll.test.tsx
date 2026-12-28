/**
 * AUD31-19: the bell clamped every message to two lines and a tap on the row navigated, so the end of a long notice
 * ("Miss again and the sale is cancelled with a strike") was never shown. "More" opens the whole text in place,
 * without the row's navigation; a short message has no toggle.
 *
 * @mutate src/components/notificationPanel/NotificationMessage.tsx |           {long && ( |           {false && (
 * @mutate src/components/notificationPanel/NotificationMessage.tsx |             e.stopPropagation();\n                setOpen | setOpen
 * @mutate src/components/notificationPanel/NotificationMessage.tsx |   const long = cut ?? text.length > MESSAGE_FITS_THREE_LINES; |   const long = text.length > MESSAGE_FITS_THREE_LINES;
 * @mutate src/components/NotificationPanelView.tsx | <NotificationMessage text={say(n.message, sendersOwnWords(n.type === "message", n.title))} time={timeAgo(n.created_at)} /> | <p className="line-clamp-2">{say(n.message)}</p>
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { NotificationMessage } from "@/components/notificationPanel/NotificationMessage";
import { blankComments } from "@/test/helpers/blankNonCode";

const MISSED =
  "Lamp: You missed your pickup at 3:00 PM. The seller can pick a new time with you. Miss again and the sale is cancelled with a strike.";

describe("a bell row shows its whole message on More (AUD31-19)", () => {
  it("a long message starts clamped; More opens it in place and the row's tap never fires", () => {
    const rowTap = vi.fn();
    render(<div role="button" onClick={rowTap}><NotificationMessage text={MISSED} /></div>);
    const p = document.querySelector("[data-notif-message]")!;
    expect(p.className).toMatch(/\bline-clamp-3\b/);
    fireEvent.click(screen.getByRole("button", { name: "Read more" }));
    expect(p.className).not.toMatch(/line-clamp/);
    expect(p.textContent).toContain("Miss again and the sale is cancelled with a strike.");
    expect(screen.getByRole("button", { name: "Show less" }).getAttribute("aria-expanded")).toBe("true");
    expect(rowTap).not.toHaveBeenCalled();
  });

  it("a short message has no toggle", () => {
    render(<NotificationMessage text="Pickup booked for Sat 10:00 AM." />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("MNO-30: on a small phone a short notice that is really cut gets Read more; a long one that fits does not", () => {
    const height = (name: "clientHeight" | "scrollHeight", px: () => number) => vi.spyOn(HTMLElement.prototype, name, "get").mockImplementation(px);
    let whole = 80;
    const spies = [height("clientHeight", () => 60), height("scrollHeight", () => whole)];
    const cut = render(<NotificationMessage text={"Helpr support cancelled \"Clean the big kitchen\". Don't go."} />);
    expect(screen.getByRole("button", { name: "Read more" })).toBeTruthy();
    cut.unmount();
    whole = 60;
    render(<NotificationMessage text={MISSED} />);
    expect(screen.queryByRole("button")).toBeNull();
    spies.forEach((s) => s.mockRestore());
  });

  it("the bell's rows draw their message through it (no clamped paragraph of their own)", () => {
    const src = blankComments(readFileSync(path.resolve(__dirname, "../components/NotificationPanelView.tsx"), "utf8"));
    expect(src.length).toBeGreaterThan(5000);
    expect(src).toContain('<NotificationMessage text={say(n.message, sendersOwnWords(n.type === "message", n.title))} time={timeAgo(n.created_at)} />');
    expect(src).not.toMatch(/>\s*\{n\.message\}\s*</);
  });
});
