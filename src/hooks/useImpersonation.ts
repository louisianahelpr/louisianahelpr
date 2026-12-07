/**
 * The retired admin "View as this member" flag.
 *
 * FTU-1629 (fix queue 1203): the admin console's "View as this member" button wrote this localStorage flag and opened
 * /home. The admin stayed signed in as themselves, so nothing of the member showed; there was no banner and nothing
 * could clear the flag; and while it was set, assertWritable() below made the admin's own chat sends, applying and
 * posting silently do nothing on that device, for good. The button is gone (ActionsTab.tsx). A device that tapped it
 * still has the flag, so it is removed the first time this module loads, which is before any assertWritable() call
 * can read it (every caller imports this module). If a member view is wanted later, it is a read-only admin page,
 * not a client flag.
 */
import { safeStorage } from "@/lib/safeStorage";

const IMPERSONATION_KEY = "helpr.admin_impersonating.v1";

safeStorage.removeItem(IMPERSONATION_KEY);

const isImpersonating = (): boolean => safeStorage.getItem(IMPERSONATION_KEY) !== null;

/**
 * Mutation guard: returns true when writes are allowed. Nothing sets the flag any more and a stuck one is cleared
 * above, so this is true; it stays so the send, apply and post handlers keep one guard to call.
 */
export const assertWritable = (): boolean => {
  if (!isImpersonating()) return true;
  return false;
};
