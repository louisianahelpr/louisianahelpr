/**
 * A test that did not go out never says "Test sent". create-notification answers `skipped` when the same test was sent
 * moments ago; that answer carries no channels, so it read as an old server's success.
 * @mutate src/components/notificationPreferences/useSendTestPush.ts |       if (data?.skipped) { |       if (false) {
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";

const h = vi.hoisted(() => ({ answer: {} as Record<string, unknown>, warning: vi.fn(), error: vi.fn(), sent: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: async () => ({ data: h.answer, error: null }) } } }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { warning: h.warning, error: h.error }) }));
vi.mock("@/lib/toastPolicy", () => ({ confirmConsequential: h.sent }));
vi.mock("@/lib/haptics", () => ({ hapticError: vi.fn() }));

import { useSendTestPush } from "./useSendTestPush";
import { en } from "@/lib/i18n/en";
import "@/lib/i18n/enNotifPrefs";

const press = async () => {
  const { result } = renderHook(() => useSendTestPush("me", vi.fn()));
  await act(() => result.current.sendTestPush());
};

beforeEach(() => vi.clearAllMocks());

describe("Send a test, when nothing went out", () => {
  it("says one was just sent, never that this one was", async () => {
    h.answer = { success: true, skipped: true, reason: "duplicate" };
    await press();
    expect(h.warning).toHaveBeenCalledWith("A test was just sent. Try again in a minute.");
    expect(h.sent).not.toHaveBeenCalled();
    expect(en["np.tr.justSent" as keyof typeof en]).toBe("A test was just sent. Try again in a minute.");
  });

  it("a real send still says so", async () => {
    h.answer = { success: true };
    await press();
    expect(h.sent).toHaveBeenCalledTimes(1);
    expect(h.warning).not.toHaveBeenCalled();
  });
});
