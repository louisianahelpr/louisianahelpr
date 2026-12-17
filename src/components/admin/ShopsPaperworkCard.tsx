/**
 * Admin > Shops: the paperwork part of the one Shops queue (docs/NOT-LAUNCHED.md Q1952; spec L47, L52, L56, L73;
 * migration 20261110195956).
 *
 *   Permits to check      food permits and inflatable registrations a shop sent. View the document, then Approve
 *                         (the shop shows "Permit on file" until the expiry date) or Turn down with a reason the
 *                         shop reads (shops_admin_review_permit).
 *   Registrations         Secretary of State numbers waiting for a check. Look the number up on the Louisiana
 *                         Secretary of State business search, then mark it found ("Registered business") or not
 *                         found (shops_admin_check_registration). The number is read through the admin-only
 *                         shops_admin_paperwork, never a column grant.
 *
 * Test rows (a seed shop or a test account's shop) are left out (owner 2026-10-27).
 * A brand-new RPC the database has not deployed yet (PGRST202) shows as "not on the server yet", never as an empty list.
 */
import { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useDocumentViewer } from "@/components/documents/useDocumentViewer";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { shopsErrorMessage } from "@/lib/shops/errors";
import {
  checkRegistration,
  fetchPaperwork,
  PERMIT_KIND_LABEL,
  permitDocumentUrl,
  reviewPermit,
  type Paperwork,
  type PendingPermit,
} from "@/lib/shops/permits";
import { AdminCard } from "./AdminViewShell";
import { ShopVisibilityButton } from "./AdminShopsHide";
import { isBrowserImagePath } from "@/lib/storagePath";
import { useSinglePhotoViewer } from "@/components/useInAppPhotoViewer";
import { withoutTestRows } from "./seedRows";

const KEY = ["admin-shops-paperwork"] as const;
const SOS_SEARCH_URL = "https://coraweb.sos.la.gov/commercialsearch/commercialsearch.aspx";

async function load(): Promise<Paperwork & { notDeployed?: boolean }> {
  const p = await fetchPaperwork();
  return { permits: withoutTestRows(p.permits), registrations: withoutTestRows(p.registrations), notDeployed: p.notDeployed };
}

function dateLabel(isoDate: string): string {
  // A date column ("2027-05-29"): read it as a calendar day, never through UTC midnight.
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

/** Today as a calendar day ("2026-12-16"), local, to compare with a date column. */
function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function ShopsPaperworkCard() {
  const qc = useQueryClient();
  const noteId = useId();
  const q = useQuery({ queryKey: KEY, queryFn: load });
  const [turningDown, setTurningDown] = useState<PendingPermit | null>(null);
  const [note, setNote] = useState("");
  // SHO-466/SHO-469: Approve waits until the admin opened that permit's document in this session.
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());

  const done = () => void qc.invalidateQueries({ queryKey: KEY });
  const decide = useMutation({
    mutationFn: ({ id, approve, why }: { id: string; approve: boolean; why: string }) => reviewPermit(id, approve, why),
    onSuccess: (status) => {
      toast(status === "verified" ? "Permit checked. The shop shows Permit on file." : "Permit turned down. The shop was told why.");
      setTurningDown(null);
      setNote("");
      done();
    },
    onError: (err) => toast.error(shopsErrorMessage(err)),
  });
  const registration = useMutation({
    mutationFn: ({ shopId, found }: { shopId: string; found: boolean }) => checkRegistration(shopId, found),
    onSuccess: (found) => {
      // SHO-037: both outcomes now tell the owner (shops_admin_check_registration, 20261206172709), and Not found leaves the list.
      toast(found ? "Marked registered. The owner was told." : "Marked not found. The owner was told to check the number.");
      done();
    },
    onError: (err) => toast.error(shopsErrorMessage(err)),
  });
  const photoViewer = useSinglePhotoViewer();
  const docs = useDocumentViewer();
  const view = async (permitId: string, path: string) => {
    setOpened((s) => (s.has(permitId) ? s : new Set(s).add(permitId)));
    // Owner 2026-11-15: a photo of the permit opens in the app's own viewer, never a new tab on the storage URL.
    if (isBrowserImagePath(path)) {
      await photoViewer.showSigned(() => permitDocumentUrl(path), "Permit document", (msg) => toast.error(msg));
      return;
    }
    try {
      // A PDF permit opens in the app's own document viewer (owner 2026-11-15: "add the PDF viewer too").
      docs.show(await permitDocumentUrl(path), "Permit document");
    } catch (err) {
      toast.error(`We couldn't open the document. ${shopsErrorMessage(err)}`);
    }
  };

  let body: JSX.Element;
  if (q.isLoading) {
    body = <div className="space-y-2" role="status" aria-label="Loading Shops paperwork"><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /></div>;
  } else if (q.isError) {
    body = <ErrorState variant="inline" title="We couldn't load the Shops paperwork." body={shopsErrorMessage(q.error)} onRetry={() => void q.refetch()} />;
  } else if (q.data?.notDeployed) {
    body = <p className="text-sm text-muted-foreground">This isn't on the server yet (it is still deploying). Try again in a few minutes.</p>;
  } else {
    const { permits, registrations } = q.data ?? { permits: [], registrations: [] };
    body = (
      <div className="space-y-5">
        <section aria-labelledby="shops-permits-h" className="space-y-2">
          <h3 id="shops-permits-h" className="text-sm font-semibold">Permits to check</h3>
          {permits.length === 0 ? <p className="text-sm text-muted-foreground">No permits waiting.</p> : (
            <ul className="space-y-3">
              {permits.map((p) => {
                const expired = p.expires_on < todayIso();
                const seen = opened.has(p.permit_id);
                const hintId = `shops-permit-hint-${p.permit_id}`;
                return (
                <li key={p.permit_id} className="space-y-2 text-sm" data-testid="admin-shops-permit">
                  <p className="[overflow-wrap:anywhere]">
                    <span className="font-semibold">{p.shop_name}</span> · {PERMIT_KIND_LABEL[p.kind]} · expires {dateLabel(p.expires_on)}
                  </p>
                  {/* SHO-469: an expired permit would give no badge, and approving it without a look would be a rubber stamp. */}
                  {expired ? (
                    <p id={hintId} className="text-xs font-medium text-destructive-ink">Expired. Turn it down and ask for a new copy.</p>
                  ) : !seen ? (
                    <p id={hintId} className="text-xs text-muted-foreground">Open the document first.</p>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" size="sm" variant="outline" onClick={() => void view(p.permit_id, p.document_path)}>View document</Button>
                    <Button type="button" size="sm" className="btn-grad-primary" disabled={decide.isPending || expired || !seen}
                      aria-describedby={expired || !seen ? hintId : undefined}
                      onClick={() => decide.mutate({ id: p.permit_id, approve: true, why: "" })}>Approve</Button>
                    <Button type="button" size="sm" variant="outline" disabled={decide.isPending}
                      onClick={() => { setNote(""); setTurningDown(p); }}>Turn down</Button>
                    {/* SHO-444: the same Hide shop… as Find a shop or order. */}
                    <ShopVisibilityButton shopId={p.shop_id} shopName={p.shop_name} hidden={false} />
                  </div>
                </li>
                );
              })}
            </ul>
          )}
        </section>
        <section aria-labelledby="shops-sos-h" className="space-y-2">
          <h3 id="shops-sos-h" className="text-sm font-semibold">Secretary of State numbers to check</h3>
          {registrations.length === 0 ? <p className="text-sm text-muted-foreground">No numbers waiting.</p> : (
            <>
              <p className="text-xs text-muted-foreground">
                Look each number up on the <a className="underline" href={SOS_SEARCH_URL} target="_blank" rel="noopener noreferrer">Louisiana Secretary of State business search</a>.
              </p>
              <ul className="space-y-3">
                {registrations.map((r) => (
                  <li key={r.shop_id} className="space-y-2 text-sm" data-testid="admin-shops-registration">
                    <p className="[overflow-wrap:anywhere]"><span className="font-semibold">{r.shop_name}</span> · {r.area_label} · number <span className="font-mono">{r.sos_number}</span></p>
                    <div className="flex flex-wrap gap-2">
                      <Button type="button" size="sm" variant="outline" disabled={registration.isPending}
                        onClick={() => registration.mutate({ shopId: r.shop_id, found: false })}>Not found</Button>
                      <Button type="button" size="sm" className="btn-grad-primary" disabled={registration.isPending}
                        onClick={() => registration.mutate({ shopId: r.shop_id, found: true })}>Registered</Button>
                      <ShopVisibilityButton shopId={r.shop_id} shopName={r.shop_name} hidden={false} />
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </div>
    );
  }

  return (
    <AdminCard title="Shop paperwork" subtitle={'Food permits, inflatable registrations and Secretary of State numbers. A checked permit shows "Permit on file" until it expires. Insurance and trade licenses are checked in Queues → License & insurance.'}>
      {body}
      {photoViewer.viewer}
      {docs.viewer}
      <BrandConfirmDialog
        open={!!turningDown}
        onOpenChange={(o) => { if (!o && !decide.isPending) setTurningDown(null); }}
        title="Turn down this permit?"
        description="The shop reads your reason and can send a new copy."
        primaryLabel={decide.isPending ? "Saving…" : "Turn down"}
        primaryDisabled={decide.isPending || note.trim().length < 3 || note.length > 500}
        onPrimary={(e) => {
          e.preventDefault();
          if (turningDown) decide.mutate({ id: turningDown.permit_id, approve: false, why: note.trim() });
        }}
        secondaryLabel="Cancel"
      >
        <div className="space-y-1">
          <Label htmlFor={noteId}>Reason (the shop sees it)</Label>
          <Textarea id={noteId} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
        </div>
      </BrandConfirmDialog>
    </AdminCard>
  );
}
