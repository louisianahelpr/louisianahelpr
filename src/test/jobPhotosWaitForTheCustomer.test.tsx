// @mutate supabase/migrations/20261228095857_a_new_job_photo_asks_again.sql |   IF v_poster IS NULL OR v_ok IS NULL THEN |   IF v_poster IS NULL THEN
// @mutate supabase/migrations/20261228095857_a_new_job_photo_asks_again.sql |     NEW.job_photos_ok_at := NULL;\n |     NULL;\n
// @mutate supabase/migrations/20261228095857_a_new_job_photo_asks_again.sql | CREATE TRIGGER zzz_jobs_new_photo_asks_again | CREATE TRIGGER jobs_new_photo_asks_again
// @mutate supabase/migrations/20261228061016_job_photos_wait_for_the_customer.sql |   RETURN false; |   RETURN true;
// @mutate supabase/migrations/20261228061016_job_photos_wait_for_the_customer.sql |   NEW.photo_urls := NULL; |   NEW.photo_urls := NEW.photo_urls;
// @mutate src/components/jobs/JobPhotoAsk.tsx | checked={pending ?? saved} | checked={pending ?? !saved}
// @mutate src/pages/posts/CompletionChoiceSheet.tsx |             <JobPhotoAsk jobId={jobId} enabled={open && (groupJob \|\| afterUrls.length > 0)} className="mb-3" /> |
// @mutate src/components/profile/publicProfile/PublicJobPhotos.tsx | : setChecking({ | : void toggle(r.job_id, r.photo_path, true, {
/*
 * PRO-01 (audit 12-27): photos of a customer's house were on a Helpr's public page and the customer was never asked. No
 * job photo leaves the job until that job's customer says yes. The rule runs in PGlite on every migration
 * (src/test/pglite/jobPhotosWaitForCustomer.pglite.mjs); here: the newest definitions still carry it, the ask starts at
 * no and saves on its own, and a Helpr looks a photo over before it goes up.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";

const ROOT = join(__dirname, "..", "..");
const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
vi.mock("@/lib/proofPhotoStorage", () => ({ signProofPhotoUrls: async (p: string[]) => p.map((x) => `https://signed.test/${x}`) }));
const { JobPhotoAsk } = await import("@/components/jobs/JobPhotoAsk");
const { MyJobPhotosPicker } = await import("@/components/profile/publicProfile/PublicJobPhotos");

const wrap = (ui: React.ReactNode) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
beforeEach(() => rpc.mockReset());

describe("PRO-01: a job's photos wait for its customer", () => {
  const defs = effectiveDefs(join(ROOT, "supabase", "migrations"));
  const body = (fn: string) => blankSqlComments(defs.get(fn)!.stmt);

  it("the one rule behind the page and the image needs the customer's yes", () => {
    expect(body("job_photos_withheld")).toMatch(/IF v_poster IS NULL OR v_ok IS NULL THEN\s*RETURN true;/);
    expect(body("job_photos_withheld")).toContain("j.job_photos_ok_at INTO v_poster, v_ok");
    expect(body("profile_job_photo_visible")).toContain("AND NOT public.job_photos_withheld(pp.job_id)");
  });

  it("only the job's own customer can say yes, and our own posts and ads never can", () => {
    const set = body("set_my_job_photo_choice");
    expect(set.match(/WHERE j\.id = p_job_id AND j\.customer_id = v_uid/g)).toHaveLength(2);
    expect(body("job_photos_shareable").match(/RETURN \w+/g)).toEqual(["RETURN false"]);
  });

  it("a photo added after the yes, by one Helpr or a crew, takes the yes back", () => {
    const fn = defs.get("jobs_new_photo_asks_again")!;
    expect(blankSqlComments(fn.stmt)).toMatch(/IF v_added THEN\s*NEW\.job_photos_ok_at := NULL;/);
    const sql = blankSqlComments(readFileSync(join(ROOT, "supabase/migrations", fn.file), "utf8"));
    // After trg_helper_jobs_column_whitelist, or a Helpr's photo save would be refused.
    const name = /CREATE TRIGGER (\w+)\s+BEFORE UPDATE ON public\.jobs/.exec(sql)![1];
    expect(["trg_helper_jobs_column_whitelist", "update_jobs_updated_at", name].sort()[2]).toBe(name);
    expect(sql).toMatch(/AFTER INSERT OR UPDATE OF proof_after_urls ON public\.group_job_helpers/);
  });

  it("a review carries no photo addresses", () => {
    expect(body("reviews_carry_no_photos")).toMatch(/NEW\.photo_urls := NULL;/);
    const sql = blankSqlComments(readFileSync(join(ROOT, "supabase/migrations", defs.get("reviews_carry_no_photos")!.file), "utf8"));
    expect(sql).toContain("BEFORE INSERT OR UPDATE OF photo_urls ON public.reviews");
    expect(sql).toContain("UPDATE public.reviews SET photo_urls = NULL WHERE photo_urls IS NOT NULL;");
  });

  it("the question starts at no, saves the yes, and takes it back", async () => {
    rpc.mockImplementation(async (name: string, args?: { p_ok?: boolean }) => ({ data: name === "my_job_photo_choice" ? false : args?.p_ok ?? null, error: null }));
    wrap(<JobPhotoAsk jobId="j1" />);
    const sw = await screen.findByRole("switch", { name: "Can your Helpr show the photos from this job?" });
    expect(sw).toHaveAttribute("aria-checked", "false");
    fireEvent.click(sw);
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("set_my_job_photo_choice", { p_job_id: "j1", p_ok: true }));
    await waitFor(() => expect(sw).toHaveAttribute("aria-checked", "true"));
    fireEvent.click(sw);
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("set_my_job_photo_choice", { p_job_id: "j1", p_ok: false }));
    await waitFor(() => expect(sw).toHaveAttribute("aria-checked", "false"));
  });

  it("a save that fails puts the answer back to no", async () => {
    rpc.mockImplementation(async (name: string) => (name === "my_job_photo_choice" ? { data: false, error: null } : { data: null, error: { message: "boom" } }));
    wrap(<JobPhotoAsk jobId="j1" />);
    const sw = await screen.findByRole("switch");
    fireEvent.click(sw);
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(sw).toHaveAttribute("aria-checked", "false"));
  });

  it("asks nothing when there is nothing to ask", async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    const { container } = wrap(<JobPhotoAsk jobId="j1" />);
    await waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(container.querySelector("[data-job-photo-ask]")).toBeNull();
  });

  it("it is asked where the work is approved, and stays on the finished job", () => {
    const read = (p: string) => blankComments(readFileSync(join(ROOT, p), "utf8"));
    expect(read("src/pages/posts/CompletionChoiceSheet.tsx")).toContain("<JobPhotoAsk jobId={jobId} enabled={open && (groupJob || afterUrls.length > 0)}");
    expect(read("src/pages/jobs/jobPage/JobPage.tsx")).toMatch(/isPoster && job\.status === "completed" && \([^&]*\) && <JobPhotoAsk jobId=\{job\.id\} \/>/);
  });

  it("a Helpr looks the photo over before it goes up", async () => {
    rpc.mockImplementation(async (name: string) => ({
      data: name === "my_job_photos" ? [{ job_id: "j1", photo_path: "j1/after.jpg", category: "yard_work", month: "2026-11", shown: false, consented: false }] : true, error: null,
    }));
    wrap(<MyJobPhotosPicker handle="hal" />);
    fireEvent.click(await screen.findByRole("button", { name: /Show on my page/ }));
    expect(await screen.findByText(/no house number, faces, street signs or license plates/)).toBeInTheDocument();
    expect(rpc).not.toHaveBeenCalledWith("set_job_photo_shown", expect.anything());
    fireEvent.click(screen.getByRole("button", { name: "It's clear, use it" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("set_job_photo_shown", { p_job_id: "j1", p_photo_path: "j1/after.jpg", p_shown: true }));
  });
});
