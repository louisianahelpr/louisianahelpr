/**
 * FTUD-150 (Declutter first-time-user audit 12-11): tapping a delivery chat alert landed on the tab (or the order) with
 * the chat closed. The alert now links with &delivery_talk=<task id> (20261212015807) and the chat opens from it.
 *
 * @mutate src/components/declutter/DeliveryTalk.tsx |   const taskId = params.get("delivery_talk"); |   const taskId = params.get("talk");
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const TASK = "00000000-0000-4000-8000-0000000000d1";
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" } }) }));
vi.mock("@/lib/helprTasks/talk", () => ({
  fetchDeliveryTalk: async () => ({ open: true, messages: [{ id: "m1", mine: false, side: "helpr", body: "Out front now", created_at: "2026-12-11T18:00:00Z" }] }),
  sendDeliveryMessage: async () => undefined,
}));

import { DeliveryTalkFromLink } from "./DeliveryTalk";

function Where() {
  const l = useLocation();
  return <p data-testid="where">{l.search}</p>;
}
const at = (url: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[url]}>
        <DeliveryTalkFromLink />
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );

afterEach(cleanup);

describe("FTUD-150: a delivery chat alert opens the chat", () => {
  it("opens the chat from ?delivery_talk=<task>, and closing takes the parameter off", async () => {
    at(`/declutter?tab=buying&order=o1&delivery_talk=${TASK}`);
    expect(await screen.findByText("Out front now")).toBeInTheDocument();
    expect(document.querySelector("[data-delivery-talk]")).not.toBeNull();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("?tab=buying&order=o1"));
  });

  it("opens nothing without the parameter, or with a bad one", () => {
    at("/declutter?tab=buying&order=o1");
    expect(document.querySelector("[data-delivery-talk]")).toBeNull();
    cleanup();
    at("/declutter?tab=deliver&delivery_talk=nope");
    expect(document.querySelector("[data-delivery-talk]")).toBeNull();
  });
});
