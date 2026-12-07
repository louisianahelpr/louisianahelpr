import { useEffect, useRef, useState } from "react";
import { hasIdBadge } from "@/lib/awardGate";
import { report } from "@/lib/errorLogger";
import { loadModule, untilReload } from "@/lib/loadModule";
import { OFFER_RESUME_EVENT, clearOfferResume, readOfferResume, type OfferResume } from "@/lib/posterIdAtOffer";
import type { EnrichedApplication, Job } from "@/components/job-card/activityConstants";

/**
 * FTU-1701 (audit 12-03): a Hire refused for the poster's ID check left the poster to find the applicant again and
 * press Hire again once verified. The Hire sheet notes which job and application it was (noteOfferResume). Once the
 * poster is verified and the ID sheet is closed, this opens that job's applicants and that application's Hire sheet,
 * with the message and window the poster typed (the sheet reads them back by application id). It never sends: the
 * poster taps Hire. A job no longer on Posted, or an application gone from its list, opens nothing and drops the note.
 *
 * Self-contained and idle without a note: no QueryClient, and the ID sheet's code and the profile read load only
 * when there is an offer to resume (on mount after Stripe's return, or when the Hire sheet writes the note in place).
 */
export function useResumeOfferAfterId({
  postedJobs,
  selectedJob,
  applications,
  applicationsLoading,
  loadApplications,
  openHire,
}: {
  postedJobs: ReadonlyArray<Job>;
  selectedJob: Job | null;
  applications: ReadonlyArray<EnrichedApplication>;
  applicationsLoading: boolean;
  loadApplications: (job: Job) => Promise<void> | void;
  openHire: (app: EnrichedApplication) => void;
}): void {
  const [resume, setResume] = useState<OfferResume | null>(null);
  const loadingFor = useRef<string | null>(null);

  // A note and a verified poster: wait for the ID sheet to close ("You're all set. ... send it again now."), then resume.
  useEffect(() => {
    let live = true;
    let armed = false;
    const offs: Array<() => void> = [];
    const check = async () => {
      const note = readOfferResume();
      if (!note) return;
      try {
        const { supabase } = await import("@/integrations/supabase/client");
        const { data: auth } = await supabase.auth.getSession();
        const uid = auth.session?.user?.id;
        if (!uid) return;
        const { data, error } = await supabase.from("profiles").select("idv_status").eq("user_id", uid).maybeSingle();
        if (error) throw error;
        if (!live || !hasIdBadge((data as { idv_status?: string | null } | null)?.idv_status ?? null)) return;
        const m = await import("@/lib/identityCheck");
        if (live) offs.push(m.whenIdentitySheetClosed(() => { if (live) setResume(note); }));
      } catch (e) {
        // Quiet for the poster: the Hire sheet still opens by hand, and its typed words are still saved.
        report(e, { severity: "warning", tags: { area: "identity", op: "useResumeOfferAfterId" } });
      }
    };
    const arm = () => {
      if (armed || !readOfferResume()) return;
      armed = true;
      void check();
      // Every later close of the ID sheet (the check finished in the app, or the poster closed it and verified later).
      void loadModule(() => import("@/lib/identityCheck"))
        .then((m) => m ?? untilReload())
        .then((m) => { if (live) offs.push(m.onIdentitySheetClosed(() => void check())); })
        .catch((e: unknown) => report(e, { severity: "warning", tags: { area: "identity", op: "useResumeOfferAfterId.arm" } }));
    };
    arm();
    window.addEventListener(OFFER_RESUME_EVENT, arm);
    return () => {
      live = false;
      window.removeEventListener(OFFER_RESUME_EVENT, arm);
      offs.forEach((off) => off());
    };
  }, []);

  useEffect(() => {
    if (!resume) return;
    const job = postedJobs.find((j) => j.id === resume.jobId);
    if (!job) return;
    if (selectedJob?.id !== job.id) {
      if (loadingFor.current !== job.id) {
        loadingFor.current = job.id;
        void loadApplications(job);
      }
      return;
    }
    if (applicationsLoading) return;
    const app = applications.find((a) => a.id === resume.applicationId);
    clearOfferResume();
    setResume(null);
    if (app) openHire(app);
  }, [resume, postedJobs, selectedJob, applications, applicationsLoading, loadApplications, openHire]);
}
