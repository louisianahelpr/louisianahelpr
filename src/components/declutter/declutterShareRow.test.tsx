/**
 * Q2426: the seller's own live listing shares in one tap. Selling boost (owner 11-20): "Share to Facebook" hands the
 * item's own link to the phone's share sheet (where Facebook and the groups are) on a touch screen, and opens
 * Facebook's share page for that link in a new tab on a computer. The link is /declutter/item/<id>, whose card api/share.ts builds.
 *
 * @mutate src/components/declutter/DeclutterShareCard.tsx |   t("decl.share.text", { title: it.title, price: sharePrice(it.current_price_cents) }); |   it.title;
 * Audit 11-30 #42 (owner 11-30): the share line, the link preview and the post carry the buyer's fee-included price, and
 * the Facebook buttons and the post sit in ONE card.
 * @mutate src/components/declutter/DeclutterShareCard.tsx | const sharePrice = (cents: number) => buyerPriceLabel(cents, t("decl.chip.free")); | const sharePrice = (cents: number) => (cents ? `$${cents / 100}` : t("decl.chip.free"));
 * @mutate src/components/declutter/DeclutterShareCard.tsx |       {lead ? <p className="text-ds-13 text-muted-foreground" data-share-lead="">{lead}</p> : null} |
 * Moved here 11-07 from declutterShareCard.test.ts (vacuity: that SQL/edge guard never renders the panel):
 * @mutate src/components/declutter/DeclutterManageListing.tsx |             <ShareListingRow item={item} lead={<>{t("lp.m.fb")} {free ? t("lp.m.fbFree") : t("lp.m.fbPaid")}</>} /> |
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const shareNative = vi.fn(async (_c: unknown) => "shared" as const);
vi.mock("@/lib/nativeShare", () => ({ shareNative: (c: unknown) => shareNative(c), copyToClipboard: vi.fn(async () => true) }));
vi.mock("@/lib/nativeInit", () => ({ isNativePlatform: false }));
// DEC-073 (91e179da90): the seller panel reads the listing's drop state; answer it here, never over the network.
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchItemDropState: async () => ({ sale_mode: "fixed", last_price_drop_on: null, drop_pct: 0, drops_stopped: false }),
}));

const ITEM = { id: "3f2a1b0c-1111-4222-8333-444455556666", title: "Oak rocking chair", current_price_cents: 0 };

afterEach(() => {
  shareNative.mockClear();
  vi.restoreAllMocks();
});

describe("ShareListingRow", () => {
  it("Share to Facebook on a phone hands the item's own link to the share sheet and says Free for a $0 item", async () => {
    // Selling boost (owner 11-20): a touch screen with a share sheet takes the sheet (Facebook, Messenger, groups).
    Object.defineProperty(navigator, "share", { configurable: true, writable: true, value: vi.fn() });
    const mm = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: q === "(pointer: coarse)", media: q, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false, onchange: null })) as typeof window.matchMedia;
    try {
      const { ShareListingRow } = await import("./DeclutterShareCard");
      render(<ShareListingRow item={ITEM} />);
      fireEvent.click(screen.getByRole("button", { name: "Share to Facebook" }));
      expect(shareNative).toHaveBeenCalledTimes(1);
      const arg = shareNative.mock.calls[0][0] as unknown as { url: string; text: string };
      expect(arg.url).toMatch(new RegExp(`/declutter/item/${ITEM.id}$`));
      expect(arg.text).toBe("Oak rocking chair · Free on Louisiana Helpr");
    } finally {
      window.matchMedia = mm;
      Object.defineProperty(navigator, "share", { configurable: true, writable: true, value: undefined });
    }
  });

  it("Share to Facebook on a computer opens Facebook's share page for the item link in a new tab", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue({} as Window);
    const { ShareListingRow } = await import("./DeclutterShareCard");
    render(<ShareListingRow item={ITEM} />);
    fireEvent.click(screen.getByRole("button", { name: "Share to Facebook" }));
    expect(open).toHaveBeenCalledTimes(1);
    const [url, target] = open.mock.calls[0];
    expect(String(url)).toMatch(/^https:\/\/www\.facebook\.com\/sharer\/sharer\.php\?u=/);
    expect(decodeURIComponent(String(url).split("?u=")[1])).toMatch(new RegExp(`/declutter/item/${ITEM.id}$`));
    expect(target).toBe("_blank");
    expect(shareNative).not.toHaveBeenCalled();
  });

  it("a blocked pop-up still does something: the share ladder gets the link", async () => {
    vi.spyOn(window, "open").mockReturnValue(null);
    const { ShareListingRow } = await import("./DeclutterShareCard");
    render(<ShareListingRow item={ITEM} />);
    fireEvent.click(screen.getByRole("button", { name: "Share to Facebook" }));
    expect(shareNative).toHaveBeenCalledTimes(1);
  });
});

describe("audit 11-30 #42: fee-included price, one block", () => {
  const PAID = { ...ITEM, current_price_cents: 2500, area_label: "Lafayette" };
  it("the share sheet line and the post say the buyer's price ($26.95 for a $25 item), never the bare $25", async () => {
    Object.defineProperty(navigator, "share", { configurable: true, writable: true, value: vi.fn() });
    const mm = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: q === "(pointer: coarse)", media: q, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false, onchange: null })) as typeof window.matchMedia;
    try {
      const { ShareListingRow } = await import("./DeclutterShareCard");
      const { container } = render(<ShareListingRow item={PAID} lead="Post it in your local Facebook groups." />);
      fireEvent.click(screen.getByRole("button", { name: "Share to Facebook" }));
      const arg = shareNative.mock.calls[0][0] as unknown as { text: string };
      expect(arg.text).toBe("Oak rocking chair · $26.95 on Louisiana Helpr");
      const post = container.querySelector("[data-group-post-text]")?.textContent ?? "";
      expect(post).toMatch(/^Selling my Oak rocking chair for \$26\.95 in Lafayette\./);
      expect(container.textContent).not.toMatch(/\$25(?!\.)/);
      // One card: the lead line, both Facebook buttons and the post share the same box.
      const boxes = container.querySelectorAll("[data-share-row]");
      expect(boxes.length).toBe(1);
      const box = boxes[0];
      expect(box.querySelector("[data-share-lead]")?.textContent).toBe("Post it in your local Facebook groups.");
      expect(box.contains(screen.getByRole("button", { name: "Copy link" }))).toBe(true);
      expect(box.contains(screen.getByRole("button", { name: "Copy this post" }))).toBe(true);
    } finally {
      window.matchMedia = mm;
      Object.defineProperty(navigator, "share", { configurable: true, writable: true, value: undefined });
    }
  });

  it("the link preview shows the fee-included price", async () => {
    const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
    const { ListingLinkCard } = await import("./DeclutterShareCard");
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
    const { container } = render(
      <QueryClientProvider client={qc}>
        <ListingLinkCard item={{ ...PAID, category: "furniture", status: "live", area_label: "Lafayette" }} />
      </QueryClientProvider>,
    );
    expect(container.textContent).toContain("Oak rocking chair · $26.95");
  });
});

describe("the seller's own listing carries the share row (Q2426)", () => {
  const listing = (status: string) => ({
    id: ITEM.id, seller_id: "me", status, title: "Mid-century lamp", description: "", category: "home_decor",
    condition_stars: 4, delivery_size: "small", price_cents: 4000, current_price_cents: 3800, area_label: "Delcambre",
    area_lat: 29.9, area_lng: -91.9, created_at: "2026-10-18T00:00:00Z", porch_ok: true,
  });
  const panel = async (status: string) => {
    const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
    const { SellerListingPanel } = await import("./DeclutterManageListing");
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={qc}>
        <SellerListingPanel item={listing(status) as never} coverUrl={null} />
      </QueryClientProvider>,
    );
  };

  it("a live listing shows Share to Facebook, Copy link and the local-groups tip", async () => {
    await panel("live");
    expect(screen.getByRole("button", { name: "Share to Facebook" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy link" })).toBeTruthy();
    expect(screen.getByText("Share to your local groups")).toBeTruthy();
  });

  it("a paused listing (buyers can't open it) shows no share row", async () => {
    await panel("paused");
    expect(screen.getByRole("button", { name: "Put back on sale" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Share to Facebook" })).toBeNull();
  });
});
