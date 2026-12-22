/**
 * Owner 11-21 on the public /browse page: "just name it jobs not browse jobs". The arrow she asked for that day went with
 * the quiet list she picked 12-21 (docs: the header is the logo and "Join / Log in", nothing else; D-145): Jobs is a
 * top-level page the site bar already names, and the logo beside it leads home. So the title is "Jobs" ("Jobs (4)" with
 * the count) with NO arrow, on the page, in its loading frame (GuestBrowseSkeleton) and in the raw-HTML first paint
 * (browseShellCards.mjs), so nothing moves when the page lands. PublicHeaderPage keeps its named back for the pages
 * that pass one.
 *
 * @mutate src/pages/home/DashboardGuest.tsx |       hideBack\n |       onBack={() => navigate("/")}\n
 * @mutate src/pages/home/DashboardGuest.tsx | `${tr("nav.jobs")} (${countLabel})` : tr("nav.jobs")} | `${tr("nav.jobs")} (${countLabel})` : "Browse jobs"}
 * @mutate src/components/GuestBrowseSkeleton.tsx | <PageHeader title={t("nav.jobs")} hideBack width="public" topInsetHandled /> | <PageHeader title={t("nav.jobs")} hideBack reserveBackSlot width="public" topInsetHandled />
 * @mutate src/components/marketing/PublicHeaderPage.tsx |       onBack={onBack}\n | \n
 * @mutate src/components/PageHeader.tsx | <BackButton onClick={onBack} to={backTo} label={backLabel} /> | <BackButton onClick={onBack} to={backTo} />
 * @mutate src/components/BackButton.tsx | aria-label={label ?? wordInLang("pub.goBack", "Go back")} | aria-label="Go back"
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";
import { blankComments } from "./helpers/blankNonCode";

vi.mock("@/components/marketing/PublicLayout", () => ({ default: ({ children }: { children: ReactNode }) => <div data-frame="public">{children}</div> }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));

const { PublicHeaderPage } = await import("@/components/marketing/PublicHeaderPage");
const { browseShellHtml } = await import("@/lib/browseShellCards.mjs");

afterEach(cleanup);

const read = (p: string) => blankComments(readFileSync(p, "utf8"));
const guest = read("src/pages/home/DashboardGuest.tsx");
/** The web branch's PublicHeaderPage element, from its opening tag to its first `>` line. */
const webHeader = /<PublicHeaderPage\n([\s\S]*?)\n {4}>/.exec(guest)?.[1] ?? "";

describe("/browse: the title is Jobs, with no back arrow (owner 11-21, quiet list 12-21)", () => {
  it("the web page passes the title Jobs with its count, and hides the back", () => {
    expect(webHeader.length).toBeGreaterThan(40);
    expect(webHeader).toContain('title={countLabel ? `${tr("nav.jobs")} (${countLabel})` : tr("nav.jobs")}');
    expect(webHeader).toMatch(/^ {6}hideBack$/m);
    expect(webHeader).not.toMatch(/\bonBack=|\bbackLabel=/);
    expect(guest).not.toContain("Browse jobs");
  });

  it("PublicHeaderPage draws the arrow first on the title's row, named, and it runs the page's own back", async () => {
    const onBack = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/legal", "/browse"]} initialIndex={1}>
        <Routes>
          <Route path="/" element={<p>landing page</p>} />
          <Route path="/legal" element={<p>legal page</p>} />
          <Route path="/browse" element={<PublicHeaderPage title="Jobs" bottomPaddingClassName="pb-4" onBack={onBack} backLabel="Go to Home"><p>cards</p></PublicHeaderPage>} />
        </Routes>
      </MemoryRouter>
      </QueryClientProvider>,
    );
    const heading = screen.getByRole("heading", { level: 1, name: "Jobs" });
    const back = screen.getByRole("button", { name: "Go to Home" });
    const row = heading.parentElement!.parentElement!;
    expect(row.className.split(/\s+/)).toEqual(expect.arrayContaining(["flex", "items-center", "gap-3"]));
    expect(row.firstElementChild!.contains(back)).toBe(true);
    expect(back.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // onBack wins over history (the in-app history here would have gone back to /legal).
    fireEvent.click(back);
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("legal page")).toBeNull();
  });

  it("the loading frame and the raw-HTML first paint say Jobs and hold no arrow's box", () => {
    const skel = read("src/components/GuestBrowseSkeleton.tsx");
    expect(skel).toContain('<PageHeader title={t("nav.jobs")} hideBack width="public" topInsetHandled />');
    const html = browseShellHtml([{ title: "Mow the front yard", category: "yard_work", budget: 85, location: "Lafayette, LA", status: "open", created_at: "2026-10-31T12:00:00Z" }], Date.parse("2026-11-01T12:00:00Z"), { src: "/e.webp", srcset: "/e.webp 96w" });
    expect(html).toMatch(/<h1 class="text-page-title leading-tight truncate">Jobs \(1\)<\/h1>/);
    expect(html).not.toContain("lucide-arrow-left");
    expect(html).not.toContain("Browse jobs");
  });
});
