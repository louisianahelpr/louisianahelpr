import { splitDontPayAgain } from "./paymentReturnCopy";

/**
 * V-296 (visual audit 12-3): the unconfirmed-payment body with "Please don't pay again." bold on a line of its own,
 * above the rest. Drawn inside the page's body <p>, so it is phrasing content only (a block <strong>, then the text).
 */
export function UnknownBody({ body }: { body: string }) {
  const { lead, rest } = splitDontPayAgain(body);
  if (!lead) return <>{body}</>;
  return (
    <>
      <strong data-dont-pay-again="" className="block font-bold" style={{ color: "hsl(var(--ink-deep))" }}>{lead}</strong>
      {rest}
    </>
  );
}
