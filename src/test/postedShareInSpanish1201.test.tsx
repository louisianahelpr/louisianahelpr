/**
 * Audit 12-1 High #10 (gap-walk-4): an open job nobody has applied to showed "Copy job link" (or "Share job") on its
 * Posted card in Español. usePosterFaceAction's share words come from enJobPoster/esJobPoster now.
 *
 * @mutate src/pages/posts/postedJobCard/posterFaceAction.ts |     shareLabel: opensSheet ? t("jp.shareJob") : t("jp.shareMyJob"), |     shareLabel: opensSheet ? "Share job" : "Share my job",
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";

vi.mock("@/integrations/supabase/client", async () => (await import("@/test/helpers/emptySupabaseClient")).emptySupabaseModule());
vi.mock("@/hooks/useHelprTakesTips", () => ({ useHelprTakesTips: () => false }));

const { usePosterFaceAction } = await import("@/pages/posts/postedJobCard/posterFaceAction");
const { setLang, ensureLangLoaded, __resetLangForTests } = await import("@/lib/i18n/language");
type Args = Parameters<typeof usePosterFaceAction>[0];

afterEach(() => __resetLangForTests());
const noop = () => {};
const args = { job: { id: "j1", title: "SEED Mow", status: "open", helper_id: null }, wait: "no_applicants", isExpanded: false, helperName: "",
  pendingApplicants: 0, confirmingArrival: false, completing: false, toggle: noop, navigate: noop, onLoadApplications: noop,
  onConfirmArrival: noop, onReview: noop, onTip: noop, onNoShow: noop, onCancel: noop, onViewDispute: noop } as unknown as Args;

describe("audit 12-1 #10: the Posted card's share button in Spanish", () => {
  it("English: Share job or Share my job (V-127)", () => {
    const { result } = renderHook(() => usePosterFaceAction(args));
    expect(["Share job", "Share my job"]).toContain(result.current.faceAction?.label);
  });

  it("Spanish: Compartir trabajo or Compartir mi trabajo (V-127)", async () => {
    await act(async () => { setLang("es"); await ensureLangLoaded(); });
    const { result } = renderHook(() => usePosterFaceAction(args));
    expect(["Compartir trabajo", "Compartir mi trabajo"]).toContain(result.current.faceAction?.label);
  });
});
