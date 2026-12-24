/**
 * FTU-1618: a mangled sponsor or giveaway link ("/sponsor.", "/sponsor&source=gmail…") flashed "Page not found" before
 * opening the right page, because the redirect ran in an effect after paint. NotFound now returns <Navigate> during
 * render, so the 404 heading is never drawn for those links.
 * @mutate src/pages/info/NotFound.tsx | if (meant !== null) { | if (meant === undefined) {
 */
import { describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: true }) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

import NotFound from "@/pages/info/NotFound";

// The first render only (no effects run on the server): what would paint before any effect.
const firstPaint = (entry: string) =>
  renderToString(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/sponsor" element={<p>sponsor page</p>} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe("FTU-1618: mangled links never paint the 404", () => {
  it("trailing full stop and Gmail junk draw no not-found markup", () => {
    for (const entry of ["/sponsor.", "/sponsor&source=gmail&sa=E", "/25days%3Fref%3Dx"]) {
      expect(firstPaint(entry), entry).not.toContain('data-testid="not-found"');
    }
  });

  it("a real unknown path still draws the 404", () => {
    expect(firstPaint("/no-such-page")).toContain('data-testid="not-found"');
  });
});
