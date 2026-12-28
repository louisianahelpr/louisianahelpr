import { useState } from "react";
import { useLocation, useNavigationType } from "react-router-dom";
import { threadFromChatFlag } from "./constants";

/** The thread the Messages page should open from its URL, plus the thread a resumed open-chat flag names. */
export function useMessagesDeepLink(searchParams: URLSearchParams) {
  // F27: the thread a URL we MOUNTED on names in its open-chat flag (`?chat=<jobId>&with=<userId>`):
  // a resume from route memory, a reload, a shared link. Read once, at mount: once this page is
  // running, the flag follows the thread the user opens (chatOpenPath), and reading it live would
  // send every inbox tap back through the deep-link loader.
  const [resumedThread] = useState(() => threadFromChatFlag(searchParams));
  const deepLinkJobId = searchParams.get("jobId") ?? resumedThread?.jobId ?? null;
  const deepLinkUserId = searchParams.get("userId") ?? resumedThread?.userId ?? null;
  // `?teamThread=<user>` — a "Louisiana Helpr Team" thread (src/lib/teamThread.ts).
  const deepLinkTeamUserId = searchParams.get("teamThread") ?? resumedThread?.teamUserId ?? null;
  return { resumedThread, deepLinkJobId, deepLinkUserId, deepLinkTeamUserId };
}

/** The turn of a URL that names no thread of its own: what this page was opened with. */
export const FIRST_LINK = "first";

/**
 * MNO-03 (messages audit 12-27): each tapped alert is its own link. The page used to open one link per visit, so with a
 * chat open, tapping an alert about another chat closed the open one and left the member on the list.
 * `linkTurn` is new for every arrival, the same link tapped twice included; useMessagesData opens each turn once.
 * `freshLink`: the page was just sent to a thread, not taken back to an address that once named one.
 */
export function useLinkTurn(searchParams: URLSearchParams): { linkTurn: string; freshLink: boolean } {
  const { key } = useLocation();
  const byBack = useNavigationType() === "POP";
  const names = searchParams.has("jobId") || searchParams.has("userId") || searchParams.has("teamThread");
  return { linkTurn: names ? key : FIRST_LINK, freshLink: names && !byBack };
}
