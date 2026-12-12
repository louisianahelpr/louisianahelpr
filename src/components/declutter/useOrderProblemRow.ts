import { useQuery } from "@tanstack/react-query";
import { fetchOrderProblem, type OpenProblem } from "@/lib/declutter/handover";

/**
 * An order card's newest problem row, the same read and key as DeclutterProblemSides (one fetch).
 * FTU-0820 review: has the side that did not report already added its side? Then the note stops asking for it.
 * DEC-259: with no problem open, did THIS member take back their own report? The server then refuses a new report,
 * a no-show and Ask Louisiana Helpr (problem_taken_back), so the card does not offer them.
 */
export function useOrderProblemRow(orderId: string, side: "buyer" | "seller", problem: OpenProblem | null): { otherSideAdded: boolean; tookBack: boolean } {
  const row = useQuery({ queryKey: ["declutter", "problem", orderId], queryFn: () => fetchOrderProblem(orderId) }).data;
  const otherSideAdded = !!problem && row?.id === problem.id && !!(row.other_side_at || row.other_side_note);
  const tookBack = !problem && row?.status === "withdrawn" && row.reporter_side === side;
  return { otherSideAdded, tookBack };
}
