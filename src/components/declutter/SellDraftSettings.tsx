/**
 * What a SAVED draft (/declutter/sell?item=) carries of its own on the one sell screen (FTU-0855: drafts used to keep
 * a second, five-step form). A new listing takes these from the seller's Settings; a draft was saved with its own
 * ways, address, "Keep it up until it sells" and "Make it free after", so they are shown and changed here.
 */
import { useState, type ReactNode } from "react";
import { StepHead, ReviewRow } from "./DeclutterSellSteps";
import { AutoFreeRow } from "./AutoFreeRow";
import { KeepUpSwitch } from "./KeepUpRow";
import { handoverSummary } from "./SellHandoverChoices";
import { SellWaysFields } from "./SellFormParts";
import type { SellFlow } from "./useSellFlowState";
import { t as tr } from "@/lib/i18n/language";
import "@/lib/i18n/enSellForm";
import "@/lib/i18n/enListingParts";

const CARD = "rounded-[20px] border border-border bg-card p-4";

/**
 * `asked`: the draft has no pickup details of its own, or the seller has none saved. S-F2 (app audit 1123; owner
 * 2026-10-30, setup is one-time): when both are there this is one line, and Edit opens the fields for this draft.
 */
export function SellDraftSettings({ s, itemId, asked, problem }: { s: SellFlow; itemId: string; asked: boolean; problem: ReactNode }) {
  const [opened, setOpened] = useState(false);
  // Once asked they stay open: typing the last missing answer must not fold the fields under the seller's hands.
  const [everAsked, setEverAsked] = useState(asked);
  if (asked && !everAsked) setEverAsked(true);
  const { form, keepUp } = s;
  return (
    <div className="space-y-4" data-sell-draft-settings="">
      <div className="space-y-4" data-sell-row="pickup">
        {everAsked || opened ? (
          <>
            <StepHead title={tr("sf.ds.waysQ")} sub={tr("sf.ds.waysSub")} />
            <SellWaysFields s={s} />
          </>
        ) : (
          <ul className="overflow-hidden rounded-[20px] border border-border bg-card">
            <ReviewRow title={tr("sf.ds.howGet")} body={[handoverSummary(s.savedWays), form.areaLabel.trim()].filter(Boolean).join(" · ")} onEdit={() => setOpened(true)} />
          </ul>
        )}
        {problem}
      </div>
      {/* Owner 2026-10-29: "Keep it up until it sells", saved on the draft at once; the line under it follows. */}
      <KeepUpSwitch keep={keepUp} as="div" rowClassName={`flex items-center gap-3 ${CARD}`} />
      <p className="text-ds-13 text-muted-foreground" data-sell-draft-stays="">{tr(keepUp.on ? "lp.lifeKeepUp" : "lp.life")}</p>
      {/* OWN-FREE: "make it free after __ days", saved on the draft at once (a free listing has nothing to choose). */}
      {!form.free && <AutoFreeRow itemId={itemId} as="div" rowClassName={`flex ${CARD}`} />}
    </div>
  );
}
