/**
 * /admin/preview/onboarding — the onboarding screens no test account can reach without a write (Q2664 (b),
 * audit 1102d): the Terms + 18+ step every new member sees before Home (owner 11-14, completeProfile/ConsentStep.tsx),
 * the unfinished Complete your profile form (since 11-14 asked only on the way to a commitment route such as
 * /post-job, src/lib/profileGateRoutes.ts; a finished account is sent to /home). Admin only (the route). The
 * first-run picker stage went with the picker itself (owner 2026-11-24, C11).
 *
 * It draws the REAL screen: pages/auth/CompleteProfile.tsx (what /complete-profile draws), so a change to it shows
 * here with no change to this file. What it is fed is made up:
 *  - the form reads a made-up, unfinished profile from the preview's own query cache (the admin's real profile, in the
 *    app's cache, is never touched): blank for the Terms + 18+ step, Terms and 18+ already agreed for the full form;
 *  - every Supabase request is answered by the Messages preview's backend (messagesPreviewBackend.ts) and never sent:
 *    reads from the sample, every write, RPC and function answered "done" with a "Preview: this would ..." note;
 *  - every navigation stays on this page, with the same note.
 * Guard: src/test/adminOnboardingPreviewIsInert.test.tsx.
 */
import { lazy, Suspense, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useNavigate, useSearchParams } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { ChoicePill } from "@/components/ui/ChoicePill";
import { useDockYield } from "@/components/mobileNav/useDockYield";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { queryKeys } from "@/lib/queryKeys";
import { installMessagesPreviewFetch, messagesPreviewChecks } from "./messagesPreviewBackend";
import { EYE_GLYPH, InertNavigation, PreviewErrorBoundary, PreviewGlyph, forgetSharedReads, installInertRealtime, sayWouldHave } from "./previewParts";

const CompleteProfile = lazy(() => import("@/pages/auth/CompleteProfile"));

const ONBOARDING_PREVIEW_STAGES = [
  { key: "consent", label: "Terms + 18+" },
  { key: "profile", label: "Finish your profile" },
] as const;
export type OnboardingPreviewStage = (typeof ONBOARDING_PREVIEW_STAGES)[number]["key"];
const isStage = (v: string | null): v is OnboardingPreviewStage => ONBOARDING_PREVIEW_STAGES.some((s) => s.key === v);

/**
 * A sign-up that stopped after step 2: no name, no city, no photo. Made up. For the Terms + 18+ step nothing is ticked;
 * for the full form both were agreed (that step comes first), so the form itself is what draws.
 */
function onboardingSampleProfile(userId: string, agreed: boolean): Record<string, unknown> {
  const at = agreed ? new Date().toISOString() : null;
  return {
    id: userId, user_id: userId, first_name: null, last_name: null, full_name: null, location: null, zip_code: null,
    bio: null, avatar_url: null, accepted_terms_at: at, age_attested_at: at, date_of_birth: null,
    is_legacy_user: false, onboarding_tour_completed_at: null, created_at: new Date().toISOString(),
  };
}

/** The full form is asked on the way to a commitment route (profileGateRoutes.ts); the preview shows it as for /post-job. */
const FULL_FORM_NEXT = "/post-job";

/** Never stale: the form's own refetch (focus, mount) would otherwise read the admin's real, finished profile. */
const NEVER_STALE = 1000 * 60 * 60 * 24 * 365 * 100;

const SAMPLE = { reads: {}, tables: {} };

function PreviewBackend({ children }: { children: ReactNode }) {
  const { user } = useCurrentUser();
  const ownRef = useRef<string | null>(user?.id ?? null);
  ownRef.current = user?.id ?? null;
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    let lastGesture = -Infinity;
    const mark = () => { lastGesture = Date.now(); };
    document.addEventListener("pointerdown", mark, true);
    document.addEventListener("keydown", mark, true);
    const { uninstall } = installMessagesPreviewFetch({
      supabaseUrl: (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? "",
      sample: () => SAMPLE,
      ownUserId: () => ownRef.current,
      ownRowTables: ["member_section_prefs"],
      onBlocked: (what) => { if (Date.now() - lastGesture < 2000) sayWouldHave(what); },
      onUnlisted: (what) => messagesPreviewChecks.onUnlisted?.(what),
    });
    const undoRealtime = installInertRealtime();
    forgetSharedReads();
    setReady(true);
    return () => {
      undoRealtime();
      forgetSharedReads();
      uninstall();
      document.removeEventListener("pointerdown", mark, true);
      document.removeEventListener("keydown", mark, true);
      setReady(false);
    };
  }, []);
  return ready ? <>{children}</> : null;
}

function Controls({ stage, onStage, onLeave }: { stage: OnboardingPreviewStage; onStage: (s: OnboardingPreviewStage) => void; onLeave: () => void }) {
  // Q1646: the panel sits on the screen edge, over the phone's tab bar, so the tab bar yields while it shows
  // (as the Messages preview's open panel does).
  useDockYield(true);
  return createPortal(
    <div
      data-preview-controls=""
      role="region"
      aria-label="Onboarding preview controls"
      // Above the full-screen form, so a stage can always be changed or left.
      className="preview-dock mb-[var(--sticky-action-h,0px)] fixed inset-x-2 bottom-[calc(var(--safe-area-bottom,0px)+0.5rem)] z-[80] mx-auto max-w-md rounded-2xl border border-border bg-card p-3 shadow-lg pointer-events-auto lg:bottom-4 lg:right-4 lg:left-auto lg:mx-0 lg:w-[26rem]"
    >
      <div className="flex items-center gap-2">
        <PreviewGlyph d={EYE_GLYPH} className="h-4 w-4 shrink-0 text-primary" />
        <p className="min-w-0 flex-1 truncate text-ds-14 font-semibold">Preview: sign-up after step 2</p>
        <Button variant="outline" size="sm" className="rounded-full" onClick={onLeave}>Leave</Button>
      </div>
      <div role="radiogroup" aria-label="Stage" className="mt-2 flex flex-wrap gap-2">
        {ONBOARDING_PREVIEW_STAGES.map((s) => (
          <ChoicePill key={s.key} selected={s.key === stage} onClick={() => onStage(s.key)}>{s.label}</ChoicePill>
        ))}
      </div>
    </div>,
    document.body,
  );
}

export default function OnboardingPreviewPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useCurrentUser();
  const stageParam = params.get("stage");
  const stage: OnboardingPreviewStage = isStage(stageParam) ? stageParam : "consent";
  const me = user?.id ?? "";
  // Its own cache per stage: the form's profile read is the sample, never the admin's own.
  const client = useMemo(() => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
    if (me) {
      qc.setQueryData(queryKeys.currentUser.byId(me), { profile: onboardingSampleProfile(me, stage === "profile"), isAdmin: true, adminCheckFailed: false }, { updatedAt: Date.now() + NEVER_STALE });
    }
    return qc;
  }, [me, stage]);
  return (
    <PreviewBackend>
      <QueryClientProvider client={client}>
        <InertNavigation>
          <PreviewErrorBoundary resetKey={stage}>
            {/* Audit 11-30 Low #67: keyed by the stage, so a chip remounts the form at that stage (the chip turned green
                but the form kept its old step). */}
            <div key={stage} data-preview-view={stage}>
              {me && (
                <Suspense fallback={<div role="status" aria-busy="true" aria-label="Loading the preview" />}>
                  {stage === "profile" ? <CompleteProfile next={FULL_FORM_NEXT} /> : <CompleteProfile />}
                </Suspense>
              )}
            </div>
          </PreviewErrorBoundary>
        </InertNavigation>
      </QueryClientProvider>
      <PreviewErrorBoundary resetKey="controls">
        <Controls stage={stage} onStage={(s) => setParams({ stage: s }, { replace: true })} onLeave={() => navigate("/admin?view=previews")} />
      </PreviewErrorBoundary>
    </PreviewBackend>
  );
}
