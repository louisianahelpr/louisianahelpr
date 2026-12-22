import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";

/**
 * Is the dispute's case (DisputeTimelineDialog) open on this job page?
 *
 * FTU-1663: a dispute outcome notice links to `/jobs/<id>?case=1` ("Tap to read our decision."), so the link
 * opens it. The param comes off the address on close, so Back or a refresh does not open it again and a second
 * tap on the notice does.
 */
export function useCaseOpen(jobId: string): [boolean, (open: boolean) => void] {
  const [params, setParams] = useSearchParams();
  const asked = params.get("case") === "1";
  const [open, setOpen] = useState(asked);
  useEffect(() => { if (asked) setOpen(true); }, [asked, jobId]);
  const set = useCallback((next: boolean) => {
    setOpen(next);
    if (!next && asked) {
      setParams((prev) => { const p = new URLSearchParams(prev); p.delete("case"); return p; }, { replace: true });
    }
  }, [asked, setParams]);
  return [open, set];
}
