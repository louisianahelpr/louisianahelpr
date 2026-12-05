/**
 * F441 (audit 11-10, Messages thread header): the presence dot was "unexplained". FTU-0482 (audit 12-3) flipped it to
 * the usual convention: a green dot named "Online now" (role img + aria-label, plus the hover `title`) while the other
 * member is here, and no dot at all when they are away.
 * @mutate src/components/ChatPresence.tsx |       role="img" |
 * @mutate src/components/ChatPresence.tsx |       aria-label={label} |
 * @mutate src/components/ChatPresence.tsx |   if (!isOnline) return null; |   if (false) return null;
 */
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { OnlineIndicator } from "@/components/ChatPresence";

afterEach(cleanup);

describe("F441 / FTU-0482: the presence dot is named and only shows when online", () => {
  it("online: one dot with the accessible name Online now and the hover title", () => {
    render(<OnlineIndicator isOnline />);
    const dot = screen.getByRole("img", { name: "Online now" });
    expect(dot.getAttribute("title")).toBe("Online now");
  });
  it("offline: no dot", () => {
    const { container } = render(<OnlineIndicator isOnline={false} />);
    expect(container.innerHTML).toBe("");
  });
});
