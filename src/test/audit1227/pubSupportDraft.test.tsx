/**
 * Audit 12-27 PUB-12: what someone typed to support survives a refresh or a look at the quick answers, is forgotten once
 * sent, and is never shown to another account on the same device.
 *
 * @mutate src/components/support/useKeptSupportDraft.ts |     if (!kept \|\| kept.who !== who) return null; |     return null;
 * @mutate src/components/support/useKeptSupportDraft.ts | writeKept(!done && typed ? | writeKept(typed ?
 * @mutate src/components/support/useKeptSupportDraft.ts | if (!kept \|\| kept.who !== who) return null; | if (!kept) return null;
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const who = vi.hoisted(() => ({ user: null as null | { id: string } }));
const sent = vi.hoisted(() => ({ bodies: [] as Record<string, unknown>[] }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: who.user, isReady: true }) }));
vi.mock("@/hooks/useProfile", () => ({ useProfile: () => ({ data: who.user ? { full_name: "Lucy M.", email: "lucy@example.com" } : undefined, isLoading: false }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/lib/haptics", () => ({ hapticError: vi.fn(), hapticLight: vi.fn(), hapticSuccess: vi.fn(), hapticMedium: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: async (_name: string, opts: { body: Record<string, unknown> }) => { sent.bodies.push(opts.body); return { data: { success: true }, error: null }; } } },
}));
import { SupportForm } from "@/components/support/SupportForm";

const open = (url = "/support") => render(
  <QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={[url]}><SupportForm /></MemoryRouter></QueryClientProvider>,
);
const box = (id: string) => document.getElementById(id) as HTMLInputElement;
const type = (id: string, value: string) => fireEvent.change(box(id), { target: { value } });

beforeEach(() => { sessionStorage.clear(); who.user = null; sent.bodies = []; });
afterEach(cleanup);

describe("PUB-12: the support message is kept until it is sent", () => {
  it("comes back after the page is closed and opened again in the same tab", () => {
    open();
    type("support-name", "Ann Smith");
    type("support-message", "My payout has not arrived yet.");
    cleanup(); // a refresh, or a tap on Quick answers
    open();
    expect(box("support-name").value).toBe("Ann Smith");
    expect(box("support-message").value).toBe("My payout has not arrived yet.");
  });

  it("a link with its own subject keeps that subject over the kept one", () => {
    open();
    type("support-subject", "Something else");
    type("support-message", "My payout has not arrived yet.");
    cleanup();
    open("/support?topic=report&subject=Account%20suspension%20appeal");
    expect(box("support-subject").value).toBe("Account suspension appeal");
    expect(box("support-message").value).toBe("My payout has not arrived yet.");
  });

  it("another account on the same device never sees it", () => {
    who.user = { id: "u-1" };
    open();
    type("support-message", "This is private to me.");
    cleanup();
    who.user = { id: "u-2" };
    open();
    expect(box("support-message").value).toBe("");
  });

  it("is forgotten once it is sent", async () => {
    who.user = { id: "u-1" };
    open("/support?topic=report");
    type("support-message", "The page did not open for me.");
    fireEvent.submit(box("support-message").closest("form")!);
    await waitFor(() => expect(document.querySelector("[data-support-sent]")).not.toBeNull());
    expect(sent.bodies).toHaveLength(1);
    cleanup();
    open();
    expect(box("support-message").value).toBe("");
    expect(screen.queryByText("The page did not open for me.")).toBeNull();
  });
});
