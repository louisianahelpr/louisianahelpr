/**
 * SHO-014 (review nit, 12-09): the Shops sub-screen gate read English in Español. ShopsGate's loading frame had a
 * literal "Loading" status, and /shops/mine passed the literal title "My shop", so a Spanish member saw an English
 * header on Muy pronto or Couldn't check. Both now come from the member's language.
 *
 * @mutate src/components/shops/shopsUi.tsx | <p className="sr-only" role="status">{tr("shb.loadingMore")}</p> | <p className="sr-only" role="status">Loading</p>
 * @mutate src/pages/shops/ShopEditPage.tsx | <ShopsGate title={t("sed.title.mine")} backTo="/shops"> | <ShopsGate title="My shop" backTo="/shops">
 */
import { describe, it, expect, vi, beforeEach, afterAll, beforeAll } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
vi.mock("@/lib/declutter/bootPrefetch", () => ({ takeFirstScreenSwitches: async () => null }));
vi.mock("@/lib/profileBootTake", () => ({ takeProfileSwitches: async () => null, takeProfileSectionsOpen: async () => null }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "9a0b9a0c-0000-4000-8000-000000000014" }, isReady: true }) }));
vi.mock("@/components/AppPage", () => ({
  default: ({ title, children }: { title?: ReactNode; children?: ReactNode }) => <div data-app-page=""><h1>{title}</h1>{children}</div>,
}));
vi.mock("@/components/shops/ShopEditView", () => ({ default: () => <p>SHOP EDIT VIEW</p> }));

const ENGLISH = /\b(Loading|My shop|Coming soon|Try again)\b/;
const FAIL = { data: null, error: { message: "canceling statement due to statement timeout", code: "57014" } };

function renderEditPage(Page: () => JSX.Element) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: 1, retryDelay: 0 } } });
  return render(
    <MemoryRouter initialEntries={["/shops/mine"]}>
      <QueryClientProvider client={qc}><Page /></QueryClientProvider>
    </MemoryRouter>,
  );
}

describe("SHO-014 (review): /shops/mine's gate reads Spanish in Español", () => {
  let lang: typeof import("@/lib/i18n/language");
  beforeAll(async () => {
    lang = await import("@/lib/i18n/language");
  });
  const spanish = async () => {
    await act(async () => {
      lang.setLang("es");
      await lang.ensureLangLoaded();
    });
  };
  afterAll(() => lang.__resetLangForTests());
  beforeEach(() => {
    lang.__resetLangForTests();
    rpc.mockReset();
  });

  it("SHO-014: while the switch loads, the header is Mi tienda and the screen-reader status is Cargando…", async () => {
    const { default: ShopEditPage } = await import("@/pages/shops/ShopEditPage");
    rpc.mockImplementation(() => new Promise(() => {}));
    await spanish();
    const { container } = renderEditPage(ShopEditPage);
    expect(screen.getByRole("heading").textContent).toBe("Mi tienda");
    expect(screen.getByRole("status").textContent).toBe("Cargando…");
    expect(container.textContent).not.toMatch(ENGLISH);
  });

  it("SHO-014: Shops switched off: Muy pronto under the Mi tienda header", async () => {
    const { default: ShopEditPage } = await import("@/pages/shops/ShopEditPage");
    rpc.mockResolvedValue({ data: { shops: false }, error: null });
    await spanish();
    const { container } = renderEditPage(ShopEditPage);
    expect(await screen.findByText("Muy pronto")).toBeTruthy();
    expect(screen.getAllByRole("heading")[0].textContent).toBe("Mi tienda");
    expect(container.textContent).not.toMatch(ENGLISH);
  });

  it("SHO-014: a failed switch read: couldn't check, under the Mi tienda header", async () => {
    const { default: ShopEditPage } = await import("@/pages/shops/ShopEditPage");
    rpc.mockResolvedValue(FAIL);
    const { es } = await import("@/lib/i18n/es");
    await spanish();
    const { container } = renderEditPage(ShopEditPage);
    expect(await screen.findByText(es["shb.gate.failedTitle"])).toBeTruthy();
    expect(screen.getAllByRole("heading")[0].textContent).toBe("Mi tienda");
    expect(container.textContent).not.toMatch(ENGLISH);
  });

  it("SHO-014: English keeps My shop and Loading…", async () => {
    const { default: ShopEditPage } = await import("@/pages/shops/ShopEditPage");
    rpc.mockImplementation(() => new Promise(() => {}));
    renderEditPage(ShopEditPage);
    expect(screen.getByRole("heading").textContent).toBe("My shop");
    expect(screen.getByRole("status").textContent).toBe("Loading…");
  });
});
