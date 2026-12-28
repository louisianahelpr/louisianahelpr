import { useQueryClient } from "@tanstack/react-query";
import { DisputeAnswerBox } from "@/components/disputeTimeline/DisputeAnswerBox";
import { ReportErrorScreen } from "@/components/ui/ReportErrorScreen";
import { queryKeys } from "@/lib/queryKeys";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enJobWorking";
import { useCrewSides } from "./crewSidesData";

function Words({ label, words }: { label: string; words: string }) {
  return (
    <div className="rounded-ds-sm bg-muted/50 p-2.5">
      <p className="text-ds-12 font-semibold text-muted-foreground">{label}</p>
      <p className="mt-0.5 break-words text-ds-13 text-foreground">"{words}"</p>
    </div>
  );
}

/**
 * JWO-23 (review of 8858d68e05, F4): what was said about ONE crew member, and what the crew wrote back, for the people
 * who may read it. The poster reads their own words and every answer; a member reads what was said about their part and
 * writes their side (rpc_answer_dispute). Nobody on the crew reads another member's.
 */
export function CrewReportSides({ jobId, isPoster, open }: {
  jobId: string;
  isPoster: boolean;
  /** The dispute is still open, so a member can still write their side. */
  open: boolean;
}) {
  const queryClient = useQueryClient();
  const sides = useCrewSides(jobId, true);
  if (sides.isError) {
    return (
      <>
        <ReportErrorScreen source="CrewReportSides" title="We couldn't load what was said." />
        <p role="alert" className="text-ds-13 text-muted-foreground">{wordInLang("jw.crewSidesFailed", "We couldn't load what was said. Refresh the page.")}</p>
      </>
    );
  }
  if (!sides.data) return null;
  if (isPoster) {
    if (sides.data.length === 0) return null;
    return (
      <div className="space-y-2" data-crew-sides="poster">
        {sides.data.map((s, i) => (
          <div key={s.helper_id ?? i} className="space-y-2">
            {s.report_words && <Words label={wordInLang("jw.crewYouSaid", `You said about ${s.name}:`, { name: s.name })} words={s.report_words} />}
            {s.answer && <Words label={wordInLang("jw.crewTheySaid", `${s.name} said:`, { name: s.name })} words={s.answer} />}
          </div>
        ))}
      </div>
    );
  }
  const mine = sides.data[0] ?? null;
  return (
    <div className="space-y-2" data-crew-sides="member">
      {mine?.report_words && <Words label={wordInLang("jw.crewAboutYou", "The person who posted this job said this about your part:")} words={mine.report_words} />}
      {!open && mine?.answer && <Words label={wordInLang("jw.crewYourSide", "Your side:")} words={mine.answer} />}
      {open && (
        <DisputeAnswerBox
          jobId={jobId}
          canAnswer
          answer={mine?.answer ?? null}
          onSaved={() => void queryClient.invalidateQueries({ queryKey: [...queryKeys.activity.all, "crewSides", jobId] })}
        />
      )}
    </div>
  );
}
