import { useNavigate } from "react-router-dom";
import { BarkPillButton } from "@/components/ui/BarkPillButton";
import { useAgeGate } from "@/hooks/useAgeGate";
import { wordInLang } from "@/lib/i18n/inLang";

/**
 * Fix queue 1203 V-432 / V-433: an empty year says what this page will count, and offers the two ways to start (the
 * card was a dead end: "start building your story" with no button). Moved out of HelprWrapped.tsx (god-component
 * ratchet). Same pill pair as Saved searches' empty state.
 */
export function WrappedEmptyYear({ year }: { year: number }) {
  const navigate = useNavigate();
  const { gate: ageGate, gatedProps: ageGatedProps } = useAgeGate();
  return (
    <>
      <p className="text-ds-15 font-semibold" style={{ color: "hsl(var(--ink-deep))" }}>
        No activity yet in {year}
      </p>
      <p className="text-ds-13 font-sans text-muted-foreground" data-wrapped-empty-body="">
        {wordInLang("acct.wrapped.emptyBody", "As you post jobs and help neighbors, we'll add up your jobs done, the people you worked with, and what you earned or paid for help this year.")}
      </p>
      <div className="!mt-4 flex flex-wrap justify-center gap-2" data-wrapped-empty-actions="">
        <BarkPillButton onClick={ageGate("post", () => navigate("/post-job"))} {...ageGatedProps("post")}>{wordInLang("acct.wrapped.postJob", "Post a job")}</BarkPillButton>
        <BarkPillButton variant="outline" onClick={() => navigate("/jobs?tab=browse")}>{wordInLang("acct.wrapped.findJobs", "Find jobs near you")}</BarkPillButton>
      </div>
    </>
  );
}
