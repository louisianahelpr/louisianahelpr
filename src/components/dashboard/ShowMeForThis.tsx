import { useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { report } from "@/lib/errorLogger";
import { wordInLang as w } from "@/lib/i18n/inLang";
import { JOB_CATEGORY_VALUES, skillChipLabel, skillWords, type JobCategory } from "@/lib/jobCategories";
import { queryKeys } from "@/lib/queryKeys";
import "@/lib/i18n/enJobsHelpr";

/**
 * GRO-14: 92 of the 121 members who applied for work were not on Find a Helpr, because they never picked a skill
 * (2026-12-27). Right after applying, a member with none is asked once per application, with one tap to say yes. Only
 * the tap lists them; nobody is added on their own. A job of kind "Other" names no skill, so it leads to the picker.
 * Guard: src/test/showMeForThis.test.tsx.
 */
export function ShowMeForThis({ category }: { category: string | null | undefined }) {
  const { user, profile } = useCurrentUser();
  // Decided as the sheet opens, so the answer stays on screen once their profile holds the skill.
  const [ask] = useState(() => !!profile && !(profile.skills ?? "").trim());
  const known = (JOB_CATEGORY_VALUES as readonly string[]).includes(category ?? "") ? (category as JobCategory) : null;
  return ask && user && known ? <Ask userId={user.id} known={known} named={!!profile?.full_name?.trim()} /> : null;
}

/** `named`: a member with no name on file is left out of the list (namedHelprs), so they are not told they are on it. */
function Ask({ userId, known, named }: { userId: string; known: JobCategory; named: boolean }) {
  const qc = useQueryClient();
  const [state, setState] = useState<"ask" | "saving" | "done" | "failed">("ask");
  const skill = skillChipLabel(known);
  const words = w(`jc.${known}`, skillWords(skill));
  const box = "mt-3 space-y-2 rounded-xl border border-border bg-muted/40 p-3 text-ds-13 text-foreground";
  if (known === "other") {
    return (
      <p className={box} data-show-me="pick">
        {w("jh.show.pickLead", "Want people to find you too?")}{" "}
        <Link to="/profile?tab=profile&focus=skills" className="font-semibold underline underline-offset-2">{w("jh.show.pickLink", "Pick what you can do")}</Link>
      </p>
    );
  }
  if (state === "done") {
    return (
      <p role="status" className={box} data-show-me="done">
        {named
          ? w("jh.show.done", "You’re on Find a Helpr under {skill}. You can change it in your profile.", { skill: words })
          : <>
              {w("jh.show.doneNoName", "Saved. You’ll show on Find a Helpr once your name is in your profile.")}{" "}
              <Link to="/profile?tab=profile" className="font-semibold underline underline-offset-2">{w("jh.show.addName", "Add your name")}</Link>
            </>}
      </p>
    );
  }
  const yes = async () => {
    setState("saving");
    // Only while they still have none: a skill picked on another screen meanwhile is never written over.
    const { data, error } = await supabase.from("profiles").update({ skills: skill }).eq("user_id", userId).or("skills.is.null,skills.eq.").select("user_id");
    if (error || !data || data.length === 0) {
      if (error) report(new Error(error.message), { tags: { source: "ShowMeForThis" } });
      setState("failed");
      return;
    }
    setState("done");
    void qc.invalidateQueries({ queryKey: queryKeys.currentUser.byId(userId) });
  };
  return (
    <div className={box} data-show-me="ask">
      <p>{w("jh.show.ask", "Show you on Find a Helpr under {skill}? People would see your first name and last initial, photo, town and reviews.", { skill: words })}</p>
      <Button type="button" variant="outline" size="sm" disabled={state === "saving"} onClick={() => void yes()}>
        {state === "saving" ? w("jh.show.saving", "Saving…") : w("jh.show.yes", "Yes, show me")}
      </Button>
      {state === "failed" && <p role="alert" className="text-destructive-ink">{w("jh.show.failed", "That didn’t save. Try again, or add it in your profile.")}</p>}
    </div>
  );
}
