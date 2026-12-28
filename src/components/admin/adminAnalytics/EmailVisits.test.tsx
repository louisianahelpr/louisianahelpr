/**
 * GRO-19: Admin > Analytics counts visits per email. Not deployed yet (PGRST202) keeps the card out; any other failure
 * is an error with a retry, never an empty table.
 *
 * @mutate src/components/admin/adminAnalytics/EmailVisits.tsx |       if (res.error && isMissingRpcNamed(res.error, "admin_email_visit_report")) return null; |
 * @mutate src/components/admin/adminAnalytics/EmailVisits.tsx | {r.members}</td> | {r.sent}</td>
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { EmailVisits } from "./EmailVisits";

const answer = vi.hoisted(() => ({ current: { data: null as unknown, error: null as unknown } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: async () => answer.current } }));

function show() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return Object.assign(render(<QueryClientProvider client={qc}><EmailVisits /></QueryClientProvider>), { qc });
}

beforeEach(() => { answer.current = { data: null, error: null }; });

describe("GRO-19: visits per email", () => {
  it("one row per email: sent, visits, members", async () => {
    answer.current = { data: [{ email_name: "come_back_2", sent: 60, visits: 9, members: 4 }], error: null };
    show();
    const rows = within(await screen.findByRole("table")).getAllByRole("row");
    expect(rows).toHaveLength(2);
    expect(rows[1].textContent).toBe("Come back 260" + "9" + "4");
  });

  it("stays out before the function is deployed; another failure says so", async () => {
    answer.current = { data: null, error: { code: "PGRST202", message: "Could not find the function public.admin_email_visit_report", hint: null } };
    const { container, qc } = show();
    await vi.waitFor(() => expect(qc.getQueryState(["admin", "email-visits", 30])?.status).toBe("success"));
    expect(container).toBeEmptyDOMElement();
    answer.current = { data: null, error: { code: "42501", message: "admin only" } };
    show();
    expect(await screen.findByText("Couldn't load email visits")).toBeInTheDocument();
  });
});
