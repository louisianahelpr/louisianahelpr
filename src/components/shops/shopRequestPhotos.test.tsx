/**
 * SHO-327: a buyer adds up to 3 photos to a custom order request, and both sides see them on the request's card. The
 * request is sent first; a photo that fails stays for another try and never reads as a failed request.
 *
 * @mutate src/lib/shops/requestPhotos.ts |       left.push(file);\n |
 * @mutate src/lib/shops/requestPhotos.ts |   await invokeRequestPhotos({ action: "confirm", path });\n |
 * @mutate src/components/shops/ShopRequestPhotos.tsx | [...p, ...files].slice(0, REQUEST_PHOTOS_MAX) | [...p, ...files]
 * @mutate src/components/shops/ShopCustomRequestsList.tsx | {(r.photo_count ?? 0) > 0 && | {false &&
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactElement } from "react";

const sb = vi.hoisted(() => ({ rpc: vi.fn(), invoke: vi.fn(), upload: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { custom_orders: "full_hold" }, error: null }) }) }) }),
    rpc: sb.rpc,
    functions: { invoke: sb.invoke },
    storage: { from: () => ({ uploadToSignedUrl: sb.upload }) },
  },
}));
vi.mock("@/lib/declutter/photos", () => ({ LISTING_PHOTO_UPLOAD_TYPES: ["image/jpeg"], cleanListingPhoto: async (f: File) => f }));
const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

import ShopCustomRequestSheet from "./ShopCustomRequestSheet";
import ShopCustomRequestsList from "./ShopCustomRequestsList";

const show = (ui: ReactElement) => render(
  <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider></MemoryRouter>,
);
const photo = (n: number) => new File(["x"], `p${n}.jpg`, { type: "image/jpeg" });
const actions = () => sb.invoke.mock.calls.map((c) => (c[1] as { body: { action: string } }).body.action);

async function ask(files: File[]) {
  fireEvent.change(await screen.findByLabelText("What you'd like"), { target: { value: "A cake like this" } });
  fireEvent.change(document.querySelector("[data-testid=shop-custom-request-photos] input[type=file]") as HTMLInputElement, { target: { files } });
}
const send = () => fireEvent.click(screen.getByRole("button", { name: "Send to the shop" }));

let n = 0;
beforeEach(() => {
  n = 0;
  toast.mockClear();
  sb.rpc.mockReset().mockImplementation(async (name: string) => ({ data: name === "shops_send_custom_request" ? "req-1" : [], error: null }));
  sb.upload.mockReset().mockResolvedValue({ data: {}, error: null });
  sb.invoke.mockReset().mockImplementation(async (_: string, { body }: { body: { action: string } }) =>
    ({ data: body.action === "upload_url" ? { path: `path-${++n}`, token: "t" } : { ok: true }, error: null }));
});

describe("photos on a custom request", () => {
  it("holds 3 at most and says the extras were left out; one can be removed", async () => {
    show(<ShopCustomRequestSheet shopId="sh1" />);
    await ask([1, 2, 3, 4].map(photo));
    expect(screen.getAllByRole("button", { name: /Remove photo/ })).toHaveLength(3);
    expect(toast).toHaveBeenCalledWith("You can add up to 3 photos. The extra ones were left out.");
    fireEvent.click(screen.getByRole("button", { name: "Remove photo 2" }));
    expect(screen.getAllByRole("button", { name: /Remove photo/ })).toHaveLength(2);
    expect(sb.invoke).not.toHaveBeenCalled();
  });

  it("sends the request, then uploads and confirms each photo", async () => {
    show(<ShopCustomRequestSheet shopId="sh1" />);
    await ask([photo(1), photo(2)]);
    send();
    await screen.findByRole("button", { name: "Ask for something else" });
    expect(actions()).toEqual(["upload_url", "confirm", "upload_url", "confirm"]);
    expect(sb.invoke.mock.calls[0][1]).toEqual({ body: { action: "upload_url", request_id: "req-1" } });
    expect(screen.queryByTestId("shop-custom-request-photos-unsent")).toBeNull();
  });

  it("a photo that fails is said plainly, gives its place back, and can be tried again without a second request", async () => {
    sb.upload.mockResolvedValueOnce({ data: null, error: new Error("offline") });
    show(<ShopCustomRequestSheet shopId="sh1" />);
    await ask([photo(1), photo(2)]);
    send();
    await screen.findByText("The shop has your request, but 1 photo wasn't added.");
    expect(actions()).toEqual(["upload_url", "remove", "upload_url", "confirm"]);
    fireEvent.click(screen.getByRole("button", { name: "Try the photos again" }));
    await waitFor(() => {
      expect(actions()).toEqual(["upload_url", "remove", "upload_url", "confirm", "upload_url", "confirm"]);
      expect(screen.queryByTestId("shop-custom-request-photos-unsent")).toBeNull();
    });
    expect(sb.rpc.mock.calls.filter((c) => c[0] === "shops_send_custom_request")).toHaveLength(1);
  });

  it("a photo whose check fails gives its place back too", async () => {
    let failed = false;
    sb.invoke.mockImplementation(async (_: string, { body }: { body: { action: string } }) => {
      if (body.action === "confirm" && !failed) { failed = true; return { data: null, error: new Error("offline") }; }
      return { data: body.action === "upload_url" ? { path: `path-${++n}`, token: "t" } : { ok: true }, error: null };
    });
    show(<ShopCustomRequestSheet shopId="sh1" />);
    await ask([photo(1)]);
    send();
    await screen.findByText("The shop has your request, but 1 photo wasn't added.");
    expect(actions()).toEqual(["upload_url", "confirm", "remove"]);
  });

  /** Sends two photos, the first of which is answered `confirm` and then `remove` with these errors. */
  async function firstOfTwo(confirm: string, remove: string | null) {
    let first = true;
    sb.invoke.mockImplementation(async (_: string, { body }: { body: { action: string } }) => {
      if (body.action === "confirm" && first) { first = false; return { data: null, error: new Error(confirm) }; }
      if (body.action === "remove" && remove) return { data: null, error: new Error(remove) };
      return { data: body.action === "upload_url" ? { path: `path-${++n}`, token: "t" } : { ok: true }, error: null };
    });
    show(<ShopCustomRequestSheet shopId="sh1" />);
    await ask([photo(1), photo(2)]);
    send();
  }

  // @mutate src/lib/shops/requestPhotos.ts | if (e instanceof Error && e.message === "photo_already_added") return true; |
  it("a photo that was added but whose answer was lost is not called missing", async () => {
    await firstOfTwo("offline", "photo_already_added");
    await screen.findByRole("button", { name: "Ask for something else" });
    expect(actions()).toEqual(["upload_url", "confirm", "remove", "upload_url", "confirm"]);
    expect(screen.queryByTestId("shop-custom-request-photos-unsent")).toBeNull();
  });

  // @mutate src/lib/shops/requestPhotos.ts | if (e instanceof Error && e.message === "photo_not_an_image") throw e; |
  it("a file the check turned away is not given back a second time", async () => {
    await firstOfTwo("photo_not_an_image", null);
    await screen.findByText("The shop has your request, but 1 photo wasn't added.");
    expect(actions()).toEqual(["upload_url", "confirm", "upload_url", "confirm"]);
  });

  const row = (over: Record<string, unknown>) => ({
    id: "r1", shop_id: "sh1", shop_name: "Test Bakes", role: "shop", description: "A blue cake", wanted_date: null, payment_plan: "full_hold",
    status: "requested", quote_cents: null, quote_note: null, quoted_at: null, expires_at: null, created_at: "2026-12-06T10:00:00Z", ...over,
  });

  it.each(["buyer", "shop"] as const)("the %s's card shows the photos, and a failed read offers another try", async (role) => {
    sb.rpc.mockImplementation(async () => ({ data: [row({ role, photo_count: 2 })], error: null }));
    sb.invoke.mockResolvedValueOnce({ data: null, error: new Error("down") });
    show(<ShopCustomRequestsList side={role} />);
    await screen.findByText("We couldn't load the photos.");
    sb.invoke.mockResolvedValue({ data: { photos: [1, 2].map((i) => ({ request_id: "r1", url: `https://x.test/${i}` })) }, error: null });
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findAllByRole("button", { name: /Open photo \d of 2/ })).toHaveLength(2);
  });

  it("a request with no photos asks for none", async () => {
    sb.rpc.mockImplementation(async () => ({ data: [row({ photo_count: 0 })], error: null }));
    show(<ShopCustomRequestsList side="shop" />);
    await screen.findByTestId("shop-custom-request");
    expect(sb.invoke).not.toHaveBeenCalled();
  });
});
