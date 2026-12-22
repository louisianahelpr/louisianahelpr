import { useCallback, useEffect } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { t } from "@/lib/i18n/language";
import { isNotDeployedYet } from "@/lib/notDeployedYet";
import { report } from "@/lib/errorLogger";
import type { Tab } from "@/components/job-card/activityConstants";
import { readHiddenIds, setHiddenIds, useBulkDismiss } from "@/pages/posts/useBulkDismiss";
import "@/lib/i18n/enJobPoster";

/**
 * JOB-211 (audit 12-21): hidden Jobs cards follow the account (job_card_hidden, own rows only), so a new phone or a
 * reinstall keeps them hidden. The browser's copy (useBulkDismiss) still answers first, so a hide is instant.
 *
 * The browser copy is one per device, so it carries an owner: ids hidden before this shipped have none and go up once;
 * another member's are replaced by this member's, never uploaded to their account.
 */
type Err = { code?: string | null; message?: string | null } | null;
const LIST: Record<Tab, "posted" | "working"> = { posted: "posted", applied: "working" };
const ownerKey = (tab: Tab) => `activity:dismissed:owner:${tab}`;
const LOAD_CAP = 1000;
const UPLOAD_CAP = 200;
/** The last hide or show on its way to the account: a list that opens meanwhile waits for it before reading. */
let lastWrite: Promise<unknown> = Promise.resolve();

function readOwner(tab: Tab): string | null {
  try { return localStorage.getItem(ownerKey(tab)); } catch (e) { report(e, { localOnly: true, tags: { source: "hidden-cards", op: "read-owner" } }); return null; }
}
function writeOwner(tab: Tab, userId: string): void {
  try { localStorage.setItem(ownerKey(tab), userId); } catch (e) { report(e, { localOnly: true, tags: { source: "hidden-cards", op: "write-owner" } }); }
}

async function addRows(tab: Tab, userId: string, ids: string[]): Promise<Err> {
  if (ids.length === 0) return null;
  const { error } = await supabase
    .from("job_card_hidden")
    .upsert(ids.map((job_id) => ({ user_id: userId, job_id, jobs_list: LIST[tab] })), { onConflict: "user_id,jobs_list,job_id", ignoreDuplicates: true });
  return error;
}
async function removeRows(tab: Tab, userId: string, ids: string[] | "all"): Promise<Err> {
  const mine = supabase.from("job_card_hidden").delete().eq("user_id", userId).eq("jobs_list", LIST[tab]);
  const { error } = await (ids === "all" ? mine : mine.in("job_id", ids));
  return error;
}

/** Ids hidden before the account kept them. A job deleted since (23503) fails a whole batch, so those go one at a time. */
async function uploadLegacy(tab: Tab, userId: string): Promise<Err> {
  const ids = [...readHiddenIds(tab)].slice(-UPLOAD_CAP);
  const error = await addRows(tab, userId, ids);
  if (!error) return null;
  if (error.code !== "23503" && error.code !== "22P02") return error;
  for (const id of ids) {
    const one = await addRows(tab, userId, [id]);
    if (one && one.code !== "23503" && one.code !== "22P02") return one;
  }
  return null;
}

/** Bring the device's hidden cards in line with the account's. A failed read keeps what the device has. */
export async function loadHiddenCards(tab: Tab, userId: string): Promise<void> {
  await lastWrite;
  if (readOwner(tab) === null) {
    const error = await uploadLegacy(tab, userId);
    if (error) {
      if (!isNotDeployedYet(error)) report(error, { tags: { source: "hidden-cards", op: "upload" } });
      return;
    }
  }
  const before = readHiddenIds(tab);
  const { data, error } = await supabase
    .from("job_card_hidden").select("job_id").eq("user_id", userId).eq("jobs_list", LIST[tab])
    .order("hidden_at", { ascending: false }).limit(LOAD_CAP);
  if (error) {
    if (!isNotDeployedYet(error)) report(error, { tags: { source: "hidden-cards", op: "load" } });
    return;
  }
  // A card hidden or shown while the read was out wins: that write is on its way to the account already.
  if (readHiddenIds(tab) !== before) return;
  writeOwner(tab, userId);
  setHiddenIds(tab, (data ?? []).map((r) => r.job_id).reverse());
}

/** useBulkDismiss whose hides and shows are saved to the signed-in member's account. */
export function useAccountHiddenCards(tab: Tab, userId: string) {
  const local = useBulkDismiss(tab);
  const { dismissIds: hideHere, undismissIds: showHere, undismissAll: showAllHere, exitSelectionMode, selected } = local;

  useEffect(() => {
    if (!userId) return;
    loadHiddenCards(tab, userId).catch((e: unknown) => report(e, { tags: { source: "hidden-cards", op: "load" } }));
  }, [tab, userId]);

  /** Save a change already on screen; if the account refused it, put the screen back and say so. */
  const save = useCallback((write: () => Promise<Err>, undo: () => void, words: string) => {
    const failed = (e: unknown) => {
      report(e, { tags: { source: "hidden-cards", op: "save" } });
      undo();
      toast.error(words);
    };
    lastWrite = write().then((error) => { if (error && !isNotDeployedYet(error)) failed(error); }, failed);
  }, []);

  const dismissIds = useCallback((ids: string[]) => {
    hideHere(ids);
    save(() => addRows(tab, userId, ids), () => showHere(ids), t("jp.bulkHideFailed"));
  }, [hideHere, showHere, save, tab, userId]);
  const undismissIds = useCallback((ids: string[]) => {
    showHere(ids);
    save(() => removeRows(tab, userId, ids), () => hideHere(ids), t("jp.bulkShowFailed"));
  }, [hideHere, showHere, save, tab, userId]);
  const undismissAll = useCallback(() => {
    const had = [...readHiddenIds(tab)];
    showAllHere();
    save(() => removeRows(tab, userId, "all"), () => hideHere(had), t("jp.bulkShowFailed"));
  }, [hideHere, showAllHere, save, tab, userId]);
  const dismissSelected = useCallback(() => {
    dismissIds([...selected]);
    exitSelectionMode();
  }, [dismissIds, selected, exitSelectionMode]);

  return { ...local, dismissIds, undismissIds, undismissAll, dismissSelected };
}
