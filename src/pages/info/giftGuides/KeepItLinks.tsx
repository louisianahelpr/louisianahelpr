import { Link } from "react-router-dom";
import { giftGuides as G } from "@/content/giftGuides";

/**
 * "Create a free account or sign in <tail>" (fix queue 1203, FTU-1019 / FTU-1018 / FTU-1502): two real links that come
 * back to `back` after sign-up or sign-in (Login and Signup read ?redirect=), so a signed-out list is never a dead end.
 * Used by My Wish List's device note, the signed-out share note and the gift planner's saved-where line.
 */
export function KeepItLinks({ back, tail }: { back: string; tail: string }) {
  const r = encodeURIComponent(back);
  return (
    <>
      <Link to={`/signup?redirect=${r}`} className="gg-link" data-gift-keep-signup="">{G.keep.account}</Link>{" "}
      {G.keep.or}{" "}
      <Link to={`/login?redirect=${r}`} className="gg-link" data-gift-keep-login="">{G.keep.signIn}</Link>{" "}
      {tail}
    </>
  );
}
