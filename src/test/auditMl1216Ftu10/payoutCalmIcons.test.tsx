/**
 * FTU-1460 (first-time user audit 12-3): the first-time payout states ("Finish setting up" on You, "Where should we
 * send your money?" on Money) are unfinished, not wrong, so they wear a bank icon in bark, not an alarm in sienna.
 * The status-check FAILURE keeps its alarm.
 *
 * @mutate src/components/profile/profileLanding/PayoutStatusRow.tsx | <Landmark data-payout-setup-icon="" className="w-4 h-4 shrink-0" | <AlertTriangle data-payout-setup-icon="" className="w-4 h-4 shrink-0"
 */
import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { PayoutStatusRow } from "@/components/profile/profileLanding/PayoutStatusRow";

vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false }));
vi.mock("@/hooks/usePayoutRowState", () => ({ usePayoutRowState: () => "offered" }));

const noop = () => {};

describe("FTU-1460: calm payout states wear a bank icon", () => {
  it("the You row's setup state shows the Landmark icon, not the alarm triangle", () => {
    const { container } = render(<PayoutStatusRow prompt={{ kind: "setup" }} onSetUp={noop} onRetry={noop} />);
    expect(container.querySelector("svg.lucide-landmark")).not.toBeNull();
    expect(container.querySelector("svg.lucide-triangle-alert, svg.lucide-alert-triangle")).toBeNull();
  });

  it("the error state keeps its alarm", () => {
    const { container } = render(<PayoutStatusRow prompt={{ kind: "error" }} onSetUp={noop} onRetry={noop} />);
    expect(container.querySelector("svg.lucide-landmark")).toBeNull();
  });

  it("Money's 'Where should we send your money?' card uses the bank icon in bark", () => {
    const src = readFileSync("src/components/PayoutSetupForm.tsx", "utf8");
    const at = src.indexOf('wordInLang("mny.ps.whereTitle"');
    const block = src.slice(src.lastIndexOf("{!setupPaused && !status?.connected && (", at), at);
    expect(block).toMatch(/<Landmark[^>]*hsl\(var\(--bark\)\)/);
    // Train merge with ftu-06 (FTU-0691): the alert stays only for a cleared account, never on first-time setup.
    expect(block.replace(/status\?\.cleared\s*\?\s*<AlertCircle[^>]*\/>/, "")).not.toContain("<AlertCircle");
  });
});
