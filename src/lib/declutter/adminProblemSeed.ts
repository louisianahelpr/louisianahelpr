/**
 * DEC-604 (Declutter deep audit 12-03): the admin Problems card made, per problem, a case read, a talk read and one
 * signed-link request per photo (10 problems: about 21 reads and up to 60 signings on top of the list). The list read
 * (declutter_admin_open_problems, 20261213073124) now carries each problem's case facts and talk; this puts them in the
 * cache under the keys the card's parts read, and signs every photo the card shows with ONE createSignedUrls call per
 * bucket, cached under each photo's own key (SignedProblemPhoto keeps a link 5 minutes, so nothing signs again).
 *
 * Only for a list that came from the new read (case_facts present): an older server's rows keep the per-part reads.
 * A failed batch signing seeds nothing and each photo signs itself as before. Never throws.
 */
import type { QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { isStorageObjectPath } from "@/lib/storagePath";
import type { AdminProblem } from "@/lib/declutter/handover";

const HANDOVER_BUCKET = "declutter-handover";
const TASK_BUCKET = "helpr-tasks";
const SIGNED_FOR_S = 600;
/** How long a seeded case or chat counts as fresh, so the parts that read it do not ask again on mount. */
export const SEEDED_FRESH_MS = 60_000;

/** The keys each photo part reads its link under (DeclutterProblemsCard / DeclutterProblemCase / RefundRequest). */
const HANDOVER_KEYS = (p: string) => [["declutter", "problem-photo", p], ["declutter", "handover-photo", p]] as const;
const TASK_KEY = (p: string) => ["helpr-tasks", "photo", p] as const;

/** Whether the rows came from the one-read list (DEC-604); an older server's rows have no case_facts key. */
function rowsCarryCase(rows: AdminProblem[]): boolean {
  return rows.some((r) => !!r.detail && Object.prototype.hasOwnProperty.call(r.detail, "case_facts"));
}

/** Every photo path the card shows for these rows, by bucket. */
function problemPhotoPaths(rows: AdminProblem[]): { handover: string[]; task: string[] } {
  const handover = new Set<string>();
  const task = new Set<string>();
  const add = (set: Set<string>, p: string | null | undefined) => { if (p && isStorageObjectPath(p)) set.add(p); };
  for (const r of rows) {
    const d = r.detail;
    for (const p of r.photo_paths ?? []) add(r.reporter_side === "helpr" ? task : handover, p);
    if (!d) continue;
    for (const p of [...(d.other_side_photo_paths ?? []), ...(d.buyer_side_photo_paths ?? []), ...(d.refund_photo_paths ?? [])]) add(handover, p);
    for (const p of [d.set_out_photo_path, d.picked_up_photo_path, d.missed_set_out_photo_path, d.return_photo_path, d.returned_photo_path]) add(handover, p);
    add(task, d.case_facts?.helpr_pickup_photo_path);
    add(task, d.case_facts?.helpr_dropoff_photo_path);
  }
  return { handover: [...handover], task: [...task] };
}

async function signAll(bucket: string, paths: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (paths.length === 0) return out;
  try {
    // Sign only storage paths (signedUrlOnlyForStoragePaths); problemPhotoPaths already filtered, this is the gate.
    const only = paths.filter((p) => isStorageObjectPath(p));
    if (only.length === 0) return out;
    const { data, error } = await supabase.storage.from(bucket).createSignedUrls(only, SIGNED_FOR_S);
    if (error) {
      console.warn("[declutter] admin problem photos: batch signing failed", error.message);
      return out;
    }
    for (const s of data ?? []) if (s.path && s.signedUrl && !s.error) out.set(s.path, s.signedUrl);
  } catch (e) {
    // Each photo then signs itself (SignedProblemPhoto), as before this batch existed.
    console.warn("[declutter] admin problem photos: batch signing threw", e instanceof Error ? e.message : String(e));
  }
  return out;
}

/** Seeds the case, talk and photo links for the card's rows (see the file comment). */
export async function seedAdminProblemReads(qc: QueryClient, rows: AdminProblem[]): Promise<void> {
  if (!rowsCarryCase(rows)) return;
  for (const r of rows) {
    if (!r.detail) continue;
    qc.setQueryData(["declutter", "admin-problem-case", r.id], r.detail.case_facts ?? null);
    qc.setQueryData(["declutter", "admin-problem-talk", r.id], r.detail.talk ?? []);
  }
  const { handover, task } = problemPhotoPaths(rows);
  const [h, t] = await Promise.all([signAll(HANDOVER_BUCKET, handover), signAll(TASK_BUCKET, task)]);
  for (const [p, url] of h) for (const k of HANDOVER_KEYS(p)) qc.setQueryData(k, url);
  for (const [p, url] of t) qc.setQueryData(TASK_KEY(p), url);
}
