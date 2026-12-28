/**
 * The page a poster is on when Stripe opens really puts up the full-screen wait (vacuity weekly #2894, class b): the
 * overlay had tests of its own, and nothing proved Post a job still mounts it, so a second tap could have come back.
 *
 * @mutate src/pages/post-job/PostJob.tsx | {form.redirecting && <RedirectingOverlay pageOpened={form.paymentPageOpened} />} | {null}
 * @mutate src/pages/post-job/PostJob.tsx | {form.redirecting && <RedirectingOverlay pageOpened={form.paymentPageOpened} />} | {<RedirectingOverlay />}
 */
import type { ReactNode } from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

const form = vi.hoisted(() => ({
  step: "checkout", formPage: "details", categoryGroup: null, entryPanel: null, redirecting: false, handlePostJobBack: () => {},
}));
vi.mock("@/pages/post-job/usePostJobForm", () => ({ usePostJobForm: () => form }));
vi.mock("@/pages/post-job/EntryChoice", () => ({ EntryChoice: () => null }));
vi.mock("@/pages/post-job/FormStep", () => ({ FormStep: () => null }));
vi.mock("@/pages/post-job/CheckoutStepView", () => ({ CheckoutStepView: () => <p>the order summary</p> }));
vi.mock("@/components/AppPage", () => ({ default: ({ children }: { children: ReactNode }) => <main>{children}</main> }));

const { default: Page } = await import("@/pages/post-job/PostJob");
const { MemoryRouter } = await import("react-router-dom");
const show = () => render(<MemoryRouter><Page /></MemoryRouter>);

afterEach(() => { cleanup(); form.redirecting = false; });

describe("Post a job while Stripe opens", () => {
  it("covers the page with the secure checkout wait", () => {
    form.redirecting = true;
    show();
    expect(screen.getByText("the order summary")).toBeTruthy();
    expect(screen.getByRole("alert", { name: "Opening secure checkout…" }).className).toContain("fixed inset-0");
  });
  it("shows no wait before the pay tap", () => {
    show();
    expect(screen.getByText("the order summary")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
