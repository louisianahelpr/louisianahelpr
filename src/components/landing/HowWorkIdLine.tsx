import { useIdCheckOnForViewer } from "@/lib/useIdCheckOnForViewer";
import { useGuestSpanish } from "./useGuestSpanish";

/**
 * FTU-0034 (audit 12-16): "I want to work" step 2 says a new Helpr's photo ID is checked at their first hire (owner
 * rule, OWNER-DECISIONS.md: Helpr ID at hire, once per account). Drawn only while the viewer's ID check is on.
 * Its own chunk: the switch read brings the session module with it, which stays off /'s critical path (Q178).
 */
export default function HowWorkIdLine() {
  const on = useIdCheckOnForViewer();
  const es = useGuestSpanish();
  if (!on) return null;
  return (
    <span data-how-id-line="">
      {" "}
      {es?.["landing.how.work2Id"] ?? "The first time you’re hired, you verify your photo ID (once)."}
    </span>
  );
}
