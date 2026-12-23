import { useIdCheckOnForViewer } from "@/lib/useIdCheckOnForViewer";
import { useGuestSpanish } from "./useGuestSpanish";

/**
 * FTU-0034: "I need help" step 2 says the poster's own photo ID is checked at their first offer (owner 11-20,
 * OWNER-DECISIONS.md: anyone can post with no ID; the check is when an offer goes out). A fact, never a prompt.
 * Drawn only while the viewer's ID check is on. Its own chunk, like HowWorkIdLine: the switch read brings the session
 * module, which stays off /'s critical path (Q178).
 */
export default function HowHireIdLine() {
  const on = useIdCheckOnForViewer();
  const es = useGuestSpanish();
  if (!on) return null;
  return (
    <span data-how-hire-id-line="">
      {" "}
      {es?.["landing.how.hire2Id"] ?? "Before your first offer goes out, you verify your photo ID (once)."}
    </span>
  );
}
