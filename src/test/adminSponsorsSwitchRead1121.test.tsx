/**
 * Holiday audit 1121 #82 (2026-11-21): /admin/sponsors told the admin "The 25 Days page is switched off" (turn it on) when
 * the switch read itself had failed, because a failed read and an off switch both gave on = false. A failed read now
 * says it could not check, with Try again; only a settled, answered "off" says switched off.
 *
 * @mutate src/pages/admin/sponsors/AdminSponsorsPage.tsx |         {!allowed && sw.settled && !sw.failed ? ( |         {!allowed && sw.settled ? (
 * @mutate src/pages/admin/sponsors/AdminSponsorsPage.tsx | (allowed ? dataQ.isPending \|\| !backend : !sw.settled && !sw.failed) | allowed && (dataQ.isPending \|\| !backend)
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const sw = vi.hoisted(() => ({ value: { on: false, settled: true, lastAnswer: null as boolean | null, failed: true, tryAgain: vi.fn() } }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false, useFeatureStatus: () => sw.value }));
vi.mock("@/pages/admin/sponsors/sponsorAdminApi", () => ({ sponsorAdminBackend: async () => ({ overview: async () => ({}) }) }));
import AdminSponsorsPage from "@/pages/admin/sponsors/AdminSponsorsPage";

afterEach(cleanup);
const draw = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><AdminSponsorsPage /></MemoryRouter>
    </QueryClientProvider>,
  );

describe("admin sponsors: a failed switch read is not 'switched off' (holiday audit 1121 #82)", () => {
  it("a failed read says it couldn't check, with Try again, and never says switched off", () => {
    sw.value = { on: false, settled: true, lastAnswer: null, failed: true, tryAgain: vi.fn() };
    draw();
    expect(screen.getByText("Couldn't check the switch")).toBeTruthy();
    expect(screen.queryByText("The 25 Days page is switched off")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(sw.value.tryAgain).toHaveBeenCalledTimes(1);
  });
  it("while the switch is still being read it says Loading, never a page with only a title (ui-sweep 52498521540)", () => {
    sw.value = { on: false, settled: false, lastAnswer: null, failed: false, tryAgain: vi.fn() };
    draw();
    expect(screen.getByRole("status")).toHaveTextContent("Loading…");
    expect(screen.queryByText("The 25 Days page is switched off")).toBeNull();
  });
  it("an answered off still says switched off", () => {
    sw.value = { on: false, settled: true, lastAnswer: false, failed: false, tryAgain: vi.fn() };
    draw();
    expect(screen.getByText("The 25 Days page is switched off")).toBeTruthy();
    expect(screen.queryByText("Couldn't check the switch")).toBeNull();
  });
});
