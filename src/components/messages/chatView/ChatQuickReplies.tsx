import { useNavigate } from "react-router-dom";
import { QuickReplies, type QuickRepliesProps } from "@/components/QuickReplies";
import { loadModule } from "@/lib/loadModule";

/**
 * JOB-537: the chat's quick replies with their two job steps wired to the real thing. "Mark job done" opens the job
 * page, where the Helpr's Done runs rpc_helper_mark_done (arrival, photos and the 30-minute floor are checked there);
 * "On my way" sets the step on the server first (markOnTheWayFromChat, loaded on the tap, off the chat's first
 * paint) and only then sends the line. Its own component so the router hook lives only where the sheet mounts.
 */
export function ChatQuickReplies({ jobId, ...rest }: Omit<QuickRepliesProps, "onMarkDone" | "markOnTheWay"> & { jobId: string }) {
  const navigate = useNavigate();
  return (
    <QuickReplies
      {...rest}
      onMarkDone={() => navigate(`/jobs/${encodeURIComponent(jobId)}`)}
      markOnTheWay={async () => {
        const m = await loadModule(() => import("./markOnTheWayFromChat"));
        return m ? m.markOnTheWayFromChat(jobId) : false;
      }}
    />
  );
}
