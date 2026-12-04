import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useFeatureStatus } from "@/hooks/useFeature";
import type { Tab } from "./types";

/**
 * Instant book is off for everyone (switch 'instant_book', owner 11-01) and its tab draws nothing then, so an old
 * link or notice to ?tab=instant_book landed on a blank screen (Q2647). Once the switch answers off, swap that
 * entry (replace, so Back never walks into the blank tab again). FTU-1603: it goes to Jobs settings, where the
 * Instant book row lived, not You › Settings, which has nothing about it. Silent on purpose: toastPolicy drops a
 * plain toast.info. Lives outside Profile.tsx, which is over the component size line (componentSizeRatchet).
 */
export function useInstantBookTabRedirect(tab: Tab): void {
  const navigate = useNavigate();
  const instantBookSwitch = useFeatureStatus("instant_book");
  const instantBookOff = instantBookSwitch.settled && !instantBookSwitch.on;
  useEffect(() => {
    if (tab !== "instant_book" || !instantBookOff) return;
    navigate("/jobs/settings", { replace: true });
  }, [tab, instantBookOff, navigate]);
}
