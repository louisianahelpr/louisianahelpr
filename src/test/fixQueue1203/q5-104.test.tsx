/**
 * Fix queue 1203, Q5-104 (Shops: digital downloads and options).
 *  - SHO-379: the upload names the file and says to keep the page open; a file whose check never answered reads
 *    "Not checked yet" with "Check it"; the helper text says when the seller is paid.
 *  - SHO-378: an ordinary options save says "Options saved."
 *  - SHO-374: the file is re-labelled with its extension's type before upload; a Storage type refusal says so.
 *  - SHO-373: a ZIP holding a nested archive, a page/link file, a newer installer or a macro Office file is refused.
 *  - SHO-380 + SHO-381: the billing step has a heading and says why the address is asked, names Shops > Orders, and
 *    the Downloads section is the same card as the cards around it. The buyer's paid notice and the already_bought hint
 *    (SQL, 20261204084657; PGlite proof src/test/pglite/shopsOrdersTabName.pglite.mjs) say Shops > Orders, and the
 *    setup fee is named on its own, charged once per account.
 */
// @mutate supabase/migrations/20261216120900_shops_request_one_unpaid_order_per_pair.sql | It is in Shops > Orders.'; | It is in Shops > My orders.';
// @mutate supabase/migrations/20261221209004_shops_notices_name_and_open_the_order.sql |         format('You paid $%s%s. Open Shops > Orders and tap Download. | format('You paid $%s%s. Open Shops > My orders and tap Download.
// @mutate src/lib/i18n/enShopsBrowse.ts | "shb.sp.dl.payWithSetup": "You pay {total} ({items} and a {setup} account setup fee, charged once per account) | "shb.sp.dl.payWithSetup": "You pay {total} ({items} and a {setup} account setup fee)
// @mutate supabase/functions/_shared/digitalFileCheck.ts | const leaf = (entryName.split(/[/\\]/).pop() ?? "") | const leaf = (entryName)
// @mutate supabase/functions/_shared/digitalFileCheck.ts | \u202a-\u202e |
import { describe, expect, it, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const h = vi.hoisted(() => ({
  toast: Object.assign(vi.fn(), { error: vi.fn() }),
  uploads: [] as unknown[][],
  storageError: null as null | { message: string; statusCode?: string },
  removed: [] as unknown[],
  setupFee: 0,
}));
vi.mock("sonner", () => ({ toast: h.toast }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: {
      invoke: vi.fn(async (_fn: string, { body }: { body: { action: string } }) => {
        if (body.action === "upload_url") return { data: { file_id: "f1", path: "p/f1", token: "t" }, error: null };
        if (body.action === "remove") h.removed.push(body);
        return { data: {}, error: null };
      }),
    },
    storage: {
      from: () => ({
        uploadToSignedUrl: async (...args: unknown[]) => {
          h.uploads.push(args);
          return { data: h.storageError ? null : {}, error: h.storageError };
        },
      }),
    },
  },
}));
vi.mock("@/lib/shops/digitalFiles", async (io) => ({
  ...(await io<typeof import("@/lib/shops/digitalFiles")>()),
  fetchMyDigitalFiles: async () => [{ id: "f2", file_name: "cut-off.zip", ext: "zip", byte_size: 10, position: 1, checked_at: null }],
  // The upload never ends here, so the screen stays in its uploading state.
  uploadDigitalFile: () => new Promise<void>(() => {}),
}));
vi.mock("@/lib/shops/variants", async (io) => ({
  ...(await io<typeof import("@/lib/shops/variants")>()),
  fetchItemOptions: async () => new Map([["i1", {
    item_id: "i1", option_names: ["Size"],
    variants: [{ id: "v1", values: ["Small"], price_cents: 1200, stock_count: null, active: true }],
  }]]),
  saveItemOptions: async () => false,
}));
vi.mock("@/lib/shops/items", async (io) => ({
  ...(await io<typeof import("@/lib/shops/items")>()),
  fetchShopItems: async () => [{ id: "d1", kind: "digital", status: "live", title: "Louisiana Christmas Coloring Book", price_cents: 800 }],
}));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeCents: () => h.setupFee, useFirstPayoutFeeKnown: () => true }));

import ShopDigitalFiles from "@/components/shops/ShopDigitalFiles";
import ShopItemOptionsEditor from "@/components/shops/ShopItemOptionsEditor";
import ShopDigitalBuy from "@/components/shops/ShopDigitalBuy";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { zipProgramEntry, zipRefusedEntryHint } from "../../../supabase/functions/_shared/digitalFileCheck";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankSqlComments } from "../helpers/blankNonCode";

const ROOT = resolve(__dirname, "../../..");
const qc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

/** A central directory listing `names` (what zipProgramEntry reads). */
function centralDirectory(names: string[]): Uint8Array {
  const out: number[] = [];
  const u16 = (n: number) => [n & 0xff, (n >> 8) & 0xff];
  const u32 = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff];
  for (const name of names) {
    const nb = [...new TextEncoder().encode(name)];
    out.push(...u32(0x02014b50), ...u16(20), ...u16(20), 0, 0, 0, 0, 0, 0, 0, 0, ...u32(0), ...u32(1), ...u32(1),
      ...u16(nb.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(0), ...nb);
  }
  return new Uint8Array(out);
}

beforeEach(() => {
  h.toast.mockClear();
  h.uploads.length = 0;
  h.removed.length = 0;
  h.storageError = null;
});

describe("Q5-104", () => {
  it("SHO-379 uploading names the file and says keep this page open; waiting row is Not checked yet / Check it; payout timing shown", async () => {
    const { container } = render(<QueryClientProvider client={qc()}><ShopDigitalFiles itemId="i1" /></QueryClientProvider>);
    expect(await screen.findByText("cut-off.zip")).toBeTruthy();
    expect(screen.getByTestId("shop-digital-file-waiting").textContent).toBe("Not checked yet");
    expect(screen.getByRole("button", { name: "Check cut-off.zip" }).textContent).toBe("Check it");
    expect(screen.getByTestId("shop-digital-files").textContent).toContain("You're paid 72 hours after each sale, unless the buyer reports a problem with the file.");
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(["x"], "Bayou Book.pdf", { type: "application/pdf" })] } });
    expect((await screen.findByTestId("shop-digital-uploading")).textContent).toBe("Uploading Bayou Book.pdf… keep this page open.");
  });

  it("SHO-378 an ordinary options save says Options saved.", async () => {
    render(<QueryClientProvider client={qc()}><ShopItemOptionsEditor shopId="s1" itemId="i1" basePriceCents={1500} /></QueryClientProvider>);
    const price = await screen.findByLabelText("Price ($)", { selector: "#combo-price-Small" });
    fireEvent.change(price, { target: { value: "13" } });
    fireEvent.click(screen.getByRole("button", { name: "Save options" }));
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith("Options saved."));
  });

  it("SHO-374 a ZIP the browser labels with no type is uploaded as application/zip; a type refusal is not 'did not finish'", async () => {
    const real = await vi.importActual<typeof import("@/lib/shops/digitalFiles")>("@/lib/shops/digitalFiles");
    await real.uploadDigitalFile("i1", new File(["PK"], "pages.zip", { type: "" }));
    const sent = h.uploads[0][2] as File;
    expect(sent.type).toBe("application/zip");
    expect(sent.name).toBe("pages.zip");
    // A JPG the browser labels application/octet-stream goes up as image/jpeg (the type its extension calls for).
    await real.uploadDigitalFile("i1", new File(["x"], "cover.JPEG", { type: "application/octet-stream" }));
    expect((h.uploads[1][2] as File).type).toBe("image/jpeg");

    h.storageError = { message: "mime type application/octet-stream is not supported", statusCode: "415" };
    const err = await real.uploadDigitalFile("i1", new File(["PK"], "pages.zip", { type: "" })).catch((e: unknown) => e);
    expect((err as Error).message).toBe("file_type_not_allowed");
    expect(shopsErrorMessage(err)).toBe("Upload a PDF, ZIP, PNG or JPG file.");
    h.storageError = { message: "network down" };
    const cut = await real.uploadDigitalFile("i1", new File(["PK"], "pages.zip", { type: "" })).catch((e: unknown) => e);
    expect((cut as Error).message).toBe("upload_missing");
  });

  it("SHO-373 nested archives, page and link files, newer installers and macro Office files are refused inside a ZIP", () => {
    for (const bad of ["inner/setup.zip", "a.7z", "b.rar", "c.tar", "d.gz", "page.html", "page.htm", "logo.svg",
      "app.msix", "app.appx", "go.url", "go.webloc", "run.desktop", "sheet.xlsm", "letter.docm"]) {
      expect(zipProgramEntry(centralDirectory(["readme.pdf", bad]), 2), bad).toBe(bad);
    }
    expect(zipProgramEntry(centralDirectory(["pages/one.pdf", "cover.png", "notes.txt"]), 3)).toBeNull();
  });

  it("SHO-373 the refusal names the file to take out and the kinds a ZIP can't hold", () => {
    const want = (leaf: string) =>
      `That ZIP has "${leaf}" inside. Downloads can't hold programs, web pages, SVG files or other ZIP files. Take it out and upload the ZIP again.`;
    expect(zipRefusedEntryHint("cuts/flower.svg")).toBe(want("flower.svg"));
    expect(zipRefusedEntryHint("inner\\more.zip")).toBe(want("more.zip"));
    expect(zipRefusedEntryHint("setup.exe")).toBe(want("setup.exe"));
    // Control characters are dropped and a very long name is cut, so the hint stays one readable line.
    expect(zipRefusedEntryHint("bad\u0000\nname.svg")).toBe(want("badname.svg"));
    // A right-to-left override can't make "photo\u202Egvs.png" read as a PNG.
    expect(zipRefusedEntryHint("photo\u202Egvs.png.svg")).toBe(want("photogvs.png.svg"));
    expect(zipRefusedEntryHint(`${"a".repeat(200)}.svg`)).toBe(want(`${"a".repeat(55)}….svg`));
    // No name to show: the plain words still say what to take out.
    expect(zipRefusedEntryHint("")).toBe(shopsErrorMessage(new Error("zip_has_program")));
    expect(shopsErrorMessage(new Error("zip_has_program"))).toBe(
      "That ZIP has a file we can't sell as a download inside: a program, web page, SVG or another ZIP. Take it out and upload the ZIP again.",
    );
    // The edge function sends the hint built from the refused entry (central directory or local header).
    const edge = readFileSync(resolve(ROOT, "supabase/functions/shop-digital/index.ts"), "utf8");
    expect(edge).toContain("hint: zipRefusedEntryHint(refusal.entry ?? \"\")");
    expect(edge).toContain("return { code: \"zip_has_program\", entry: entries.bad }");
    expect(edge).toContain("return { code: \"zip_has_program\", entry: local }");
    expect(edge).not.toContain("a program or script inside");
  });

  it("SHO-373 the files helper says what a ZIP can't hold", async () => {
    render(<QueryClientProvider client={qc()}><ShopDigitalFiles itemId="i1" /></QueryClientProvider>);
    expect((await screen.findByTestId("shop-digital-files")).textContent).toContain(
      "A ZIP can't hold programs, web pages, SVG files or other ZIP files.",
    );
  });

  it("SHO-380 SHO-381 billing step heading, why the address, Shops > Orders, and the Downloads card", async () => {
    render(
      <QueryClientProvider client={qc()}>
        <MemoryRouter initialEntries={["/shops/s1?buy=d1"]}><ShopDigitalBuy shopId="s1" /></MemoryRouter>
      </QueryClientProvider>,
    );
    const step = await screen.findByTestId("shop-digital-billing");
    expect(screen.getByRole("heading", { level: 3 }).textContent).toBe("Buy “Louisiana Christmas Coloring Book”");
    expect(step.textContent).toContain("Your card's billing address (for sales tax)");
    expect(step.textContent).toContain("Your download is in Shops > Orders as soon as you pay.");
    expect(step.textContent).not.toContain("My orders");
    const card = screen.getByTestId("shop-digital-buy");
    for (const c of ["rounded-2xl", "border", "bg-card", "p-4", "shadow-sm"]) expect(card.className.split(" ")).toContain(c);
    expect(screen.getByRole("heading", { level: 2, name: "Downloads" }).className).toContain("text-base font-bold");
    const title = screen.getAllByText("Louisiana Christmas Coloring Book").find((el) => el.tagName === "P")!;
    expect(title.className).toContain("line-clamp-2");
    expect(title.className).not.toContain("truncate");
    // The other places that named the tab.
    expect(shopsErrorMessage(new Error("already_bought"))).toBe("You already bought this. It is in Shops > Orders.");
    expect(readFileSync(resolve(ROOT, "supabase/functions/shop-checkout/index.ts"), "utf8")).not.toContain("Shops > My orders");
  });

  it("SHO-380 the setup fee is its own words, charged once per account, with the same amounts", async () => {
    h.setupFee = 200;
    try {
      render(
        <QueryClientProvider client={qc()}>
          <MemoryRouter initialEntries={["/shops/s1?buy=d1"]}><ShopDigitalBuy shopId="s1" /></MemoryRouter>
        </QueryClientProvider>,
      );
      const step = await screen.findByTestId("shop-digital-billing");
      // The total still counts the fee (S2-015); the brackets split it out.
      const m = /You pay \$([\d.]+) \(\$([\d.]+) and a \$2\.00 account setup fee, charged once per account\) plus sales tax where you live\./.exec(step.textContent ?? "");
      expect(m, step.textContent ?? "").not.toBeNull();
      expect(Math.round(Number(m![1]) * 100) - Math.round(Number(m![2]) * 100)).toBe(200);
      expect(step.textContent).not.toContain("including a one-time");
    } finally {
      h.setupFee = 0;
    }
  });

  it("SHO-380 the buyer's paid notice and the already_bought hint (the newest SQL) say Shops > Orders", () => {
    const defs = effectiveDefs(resolve(ROOT, "supabase/migrations"));
    const code = (name: string) => blankSqlComments(defs.get(name)?.stmt ?? "");
    const captured = code("shop_order_captured");
    const request = code("shops_request_digital_order");
    expect(captured.length).toBeGreaterThan(800);
    expect(request.length).toBeGreaterThan(800);
    expect(captured).toContain("Open Shops > Orders and tap Download.");
    expect(request).toContain("HINT = 'You already bought this. It is in Shops > Orders.'");
    expect(captured + request).not.toContain("My orders");
  });
});
