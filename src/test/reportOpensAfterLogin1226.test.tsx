/**
 * NEW-12 (audit 12-25): a visitor who tapped "Report this listing" logged in and landed on the plain item, and had to
 * find the report line again. The address they come back to opens the report, once: the mark comes off the page's own
 * history entry, not the copy an open sheet adds (useCloseOnBack), so a reload after closing opens nothing.
 *
 * @mutate src/components/declutter/DeclutterReportListing.tsx |     setOpen(true);\n  }, []); |   }, []);
 * @mutate src/components/declutter/DeclutterReportListing.tsx | url.searchParams.delete(REPORT_BACK_PARAM); | void 0;
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

// The dialog's own Back handling is real: it is what adds and removes the extra history entry.
vi.mock("@/components/ReportDialog", async () => {
  const { useCloseOnBack } = await import("@/hooks/useCloseOnBack");
  return {
    default: function FakeReport({ open, onClose, reportedId }: { open: boolean; onClose: () => void; reportedId: string }) {
      useCloseOnBack(open, onClose);
      return <button type="button" onClick={onClose}>report {reportedId}</button>;
    },
  };
});

import { DeclutterReportListing } from "@/components/declutter/DeclutterReportListing";
import { REPORT_BACK_PARAM } from "@/lib/declutter/reportBack";

afterEach(() => window.history.replaceState(null, "", "/"));

describe("the report opens after log-in", () => {
  it("opens from the address, and closing it cleans the address", async () => {
    window.history.replaceState(null, "", `/declutter/item/i1?from=share&${REPORT_BACK_PARAM}=1`);
    render(<DeclutterReportListing itemId="i1" />);
    const button = await screen.findByText("report i1");
    expect(window.history.state).toMatchObject({ lhSheet: true });
    fireEvent.click(button);
    // Closing steps back off the sheet's copy (lhSheet, seen above), onto the page's own entry: that is the address a reload reads.
    await waitFor(() => expect(window.history.state === null).toBe(true));
    expect(window.location.search).toBe("?from=share");
    expect(screen.queryByText("report i1")).toBeNull();
  });

  it("control: a plain item address opens nothing", () => {
    window.history.replaceState(null, "", "/declutter/item/i1");
    render(<DeclutterReportListing itemId="i1" />);
    expect(screen.queryByText("report i1")).toBeNull();
  });
});
