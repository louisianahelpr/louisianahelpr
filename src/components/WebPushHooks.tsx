import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useWebPushAskAfterJobAction, useWebPushBootSync } from "@/hooks/useWebPush";

/**
 * The push ask's two halves (useWebPush.ts), mounted by SessionManager from their own chunk (land #5157, Q178).
 *
 * SessionManager rides every page's boot. The ask code (useWebPush.ts, the push permission nudge, the web push
 * support checks and the job-action event module) was on that boot path for every visitor, guests included, while
 * neither half does anything before a member is signed in (the boot sync) or has done a job action (the ask). From
 * here it loads beside the first screen instead of with it: SessionManager starts the chunk on its first render, so
 * the listener is up long before a page can raise a job action. Same hooks, same arguments, same order.
 */
export default function WebPushHooks() {
  const { user } = useCurrentUser();
  useWebPushBootSync(user?.id);
  useWebPushAskAfterJobAction();
  return null;
}
