/**
 * FTUD-5 (12-11, partial): a guest who tapped Buy now / Make offer on a Declutter item and signed up landed on "Check
 * your email" with job links and "Start a post", and no way back to the item. Now the first button there is "Back to
 * the item" (the item page opens for a guest), and "Start a post" steps aside for a buyer.
 * @mutate src/pages/auth/SignupPending.tsx |             {pendingItem && <Button | {false && <Button
 * @mutate src/pages/auth/SignupPending.tsx |             {!keptHere && !pendingItem && <Button |             {!keptHere && <Button
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { safeStorage } from "@/lib/safeStorage";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      resend: vi.fn(async () => ({ error: null })),
      getSession: vi.fn(async () => ({ data: { session: null }, error: null })),
      refreshSession: vi.fn(async () => ({ data: {}, error: null })),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
  },
}));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

import SignupPending from "@/pages/auth/SignupPending";

const ITEM = "3f2a1b0c-1111-4222-8333-444455556666";
const show = () => render(
  <MemoryRouter initialEntries={[{ pathname: "/signup-pending", state: { email: "jane@example.com" } }]}><SignupPending /></MemoryRouter>,
);

beforeEach(() => { sessionStorage.clear(); safeStorage.removeItem("helpr.signupRedirect"); });
afterEach(() => { cleanup(); safeStorage.removeItem("helpr.signupRedirect"); });

describe("FTUD-5 Check your email leads back to the item", () => {
  it("a sign-up from a Declutter item: Back to the item first, no Start a post", () => {
    safeStorage.setItem("helpr.signupRedirect", `/declutter/item/${ITEM}`);
    show();
    const row = screen.getByTestId("pending-while-you-wait");
    const links = within(row).getAllByRole("link");
    expect(links.length).toBeGreaterThan(1);
    expect(links[0].textContent).toBe("Back to the item");
    expect(links[0].getAttribute("href")).toBe(`/declutter/item/${ITEM}`);
    expect(within(row).queryByText("Post a job")).toBeNull();
  });

  it("any other sign-up keeps the row as it was, Post a job included", () => {
    show();
    const row = screen.getByTestId("pending-while-you-wait");
    expect(within(row).queryByText("Back to the item")).toBeNull();
    expect(within(row).getAllByRole("link").length).toBeGreaterThan(2);
    expect(within(row).getByText("Post a job")).toBeInTheDocument();
  });
});
