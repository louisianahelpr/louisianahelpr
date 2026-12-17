/**
 * FTU-0842: "How hiring a local Helpr works" says this is a job, so the poster's one-time photo ID check at the offer
 * is told at the choice, not discovered mid-hire. Shown only while the ID check is on for the viewer.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook } from "@testing-library/react";

const h = vi.hoisted(() => ({ idOn: true }));
vi.mock("@/lib/useIdCheckOnForViewer", () => ({ useIdCheckOnForViewer: () => h.idOn }));

import { useHelprListRows } from "@/components/declutter/HelprListExplainSheet";
import { ensureLangLoaded, setLang } from "@/lib/i18n/language";
import "@/lib/i18n/esSellForm";

afterEach(() => { cleanup(); setLang("en"); h.idOn = true; });

describe("FTU-0842: the sell-for-me sheet names the ID check at the offer", () => {
  it("has a 'Like any job' row about the one-time ID check at the offer", () => {
    const { result } = renderHook(() => useHelprListRows());
    const row = result.current.find((r) => r.title === "Like any job");
    expect(row?.line).toMatch(/send the Helpr an offer, we check your photo ID once/);
    expect(row?.line).not.toMatch(/—/);
  });

  it("drops the row when the ID check is off", () => {
    h.idOn = false;
    const { result } = renderHook(() => useHelprListRows());
    expect(result.current.some((r) => r.title === "Like any job")).toBe(false);
  });

  it("reads in Spanish", async () => {
    setLang("es");
    await ensureLangLoaded();
    const { result } = renderHook(() => useHelprListRows());
    expect(result.current.some((r) => r.title === "Como cualquier trabajo")).toBe(true);
  });
});
