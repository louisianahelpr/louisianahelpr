import { useState, type Dispatch, type SetStateAction } from "react";
import { Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { AdminCard } from "../AdminViewShell";
import { minBuildProblem } from "./minBuildProblem";

/** Admin -> Settings: the Minimum Supported Build card (moved verbatim out of AdminSettings.tsx, Q806).
 *  The value and saveMinBuild (validation, write, audit log) stay in AdminSettings; this is only the markup. */
export function MinSupportedBuildCard({
  minBuild,
  setMinBuild,
  saveMinBuild,
  savingMinBuild,
  storeBuild,
  savedMinBuild,
}: {
  minBuild: string;
  setMinBuild: Dispatch<SetStateAction<string>>;
  saveMinBuild: () => void;
  savingMinBuild: boolean;
  /** platform_settings.app_store_build: the newest build people can download. null = not known. */
  storeBuild: number | null;
  savedMinBuild: number;
}) {
  const [asking, setAsking] = useState(false);
  const problem = minBuildProblem(minBuild, storeBuild, savedMinBuild);
  const unchanged = !problem && Number(minBuild) === savedMinBuild;
  const turnsOff = !problem && Number(minBuild) === 0;
  return (
    <AdminCard
      title={<span className="flex items-center gap-2"><Smartphone className="w-4 h-4 text-primary" /> Minimum supported build</span>}
      subtitle={
        <>
          {/* ENFORCED as of 2026-09-01. This copy said "nothing enforces it
              yet" for as long as that was true, which was the right call —
              an operator would otherwise have set it during an incident and
              believed old builds were being turned away. It is no longer
              true, and a stale reassurance is worse than the original lie:
              it would now talk an operator OUT of using the one lever that
              works while a bad build sits in App Review.

              What reads it: src/hooks/useVersionCheck.ts, via
              get_public_platform_settings() (migration 20260901035235 — the
              table itself is admin-only under RLS, so the column had to
              travel through the RPC to reach a normal user's app).
              src/components/ForceUpdateScreen.tsx renders the block.

              The three qualifications below are not hedging, they are the
              actual behaviour, and an operator who does not know them will
              misread what this control did:
                · NATIVE ONLY. The web app has no build number and updates on
                  reload, so it is never blocked — including /admin, which is
                  where this number gets lowered again.
                · FAILS OPEN. A failed settings read, an unparseable build, a
                  missing column: all let the user in. A gate that blocks on
                  its own failure is an outage that needs App Review to fix.
                · Takes about a minute to reach a running app (60s cache),
                  and lands on a backgrounded install when it next comes to
                  the foreground — not only on a cold start. */}
          iPhones with an older build than this see{" "}
          <strong className="text-foreground">“Update Louisiana Helpr to continue”</strong> and can&apos;t use the app
          until they update. It takes about a minute. <strong className="text-foreground">0</strong> means nobody is
          blocked. The website is never blocked.
          <br />
          {/* Not a hypothetical caveat (audit NL-05, 2026-11-23). Build 8502
              (1.0.4, on the App Store since 2026-11-19) was built while the
              listing still 404'd, so ITS copy of the block screen says "Open
              TestFlight" and shows no App Store button. Store users have no
              TestFlight, so blocking 8502 strands them with wrong steps. Later
              builds send people to the App Store. Stated here, next to the
              control, because this is the moment an operator can still decide
              not to. The same screen also opens when a database change raises
              the data version past what 8502 reads (lib/clientCompat.ts). */}
          <span className="text-ds-11 text-[hsl(var(--destructive-ink))]">
            Do not set this above 8502 while people still use 1.0.4 (build 8502).
            That build’s update screen tells App Store users to open TestFlight
            and has no App Store button, so they would be stuck. Builds after
            8502 send people to the App Store.
          </span>
        </>
      }
    >
      <div className="flex items-end gap-2">
        <div className="flex-1 space-y-1.5">
          <Label htmlFor="minBuild">Oldest build allowed</Label>
          <Input
            id="minBuild"
            inputMode="numeric"
            autoComplete="off"
            value={minBuild}
            aria-invalid={!!problem}
            aria-describedby="minBuild-says"
            onChange={(e) => setMinBuild(e.target.value)}
            className="max-w-[160px] font-mono tabular-nums"
          />
        </div>
        <Button onClick={() => (turnsOff ? saveMinBuild() : setAsking(true))} disabled={savingMinBuild || !!problem || unchanged}>
          {savingMinBuild ? "Saving…" : "Save"}
        </Button>
      </div>
      <p id="minBuild-says" role="status" className={`mt-2 text-ds-13 ${problem ? "text-destructive-ink" : "text-muted-foreground"}`}>
        {problem ?? (storeBuild === null ? "" : `The newest build in the App Store is ${storeBuild}.`)}
      </p>
      <BrandConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={`Block iPhones older than build ${minBuild.trim()}?`}
        description={`Anyone whose app is older than build ${minBuild.trim()} can't use it until they update from the App Store. That can be a lot of members. To undo it, set this back to 0.`}
        primaryLabel="Block Older Apps"
        primaryTone="sienna"
        onPrimary={() => { setAsking(false); saveMinBuild(); }}
        secondaryLabel="Cancel"
      />
    </AdminCard>
  );
}
