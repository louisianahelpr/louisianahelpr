/**
 * "Who is calling, and did they finish signing in?" The one way an edge function asks for its caller (SEC-05, 12-25).
 *
 * auth.getUser(token) says yes to any live session, also one that gave the right password but still owes the 6-digit
 * two-step code. Edge functions then act with the service role, so no check in the database (the policies in 20261226052632,
 * or public.api_pre_request once it is switched on) ever sees them: a stolen password alone could have reached payouts.
 *
 * getUserTwoStep() answers exactly what auth.getUser() answers, except that a member with a verified factor whose token
 * has not reached "aal2" gets no user and an error, which every caller already turns into its "not signed in" answer. A
 * member who never turned two-step on is untouched.
 *
 * Guard: src/test/accountSecurity1225.test.ts (no function calls auth.getUser() itself) and
 * src/test/edge/twoStepUser.test.ts.
 */
import { decodeJwtPayload } from "./recentSignIn.ts";

const TWO_STEP_REQUIRED = "two_step_required";

type GetUser = (jwt?: string) => Promise<unknown>;

/** True when this member turned two-step on and this token has not given the code. */
function owesTwoStep(user: unknown, jwt: string): boolean {
  const factors = (user as { factors?: { status?: string }[] | null } | null)?.factors ?? [];
  if (!factors.some((f) => f?.status === "verified")) return false;
  return decodeJwtPayload(jwt)?.aal !== "aal2";
}

/** @param authorization the request's Authorization header, or the bare token */
export async function getUserTwoStep<F extends GetUser>(
  client: { auth: { getUser: F } },
  authorization: string | null | undefined,
): Promise<Awaited<ReturnType<F>>> {
  const jwt = (authorization ?? "").replace(/^Bearer\s+/i, "");
  const answer = await client.auth.getUser(jwt);
  const user = (answer as { data?: { user?: unknown } | null } | null)?.data?.user;
  if (!user || !owesTwoStep(user, jwt)) return answer as Awaited<ReturnType<F>>;
  const error = Object.assign(new Error(TWO_STEP_REQUIRED), { status: 403, code: TWO_STEP_REQUIRED });
  return { data: { user: null }, error } as Awaited<ReturnType<F>>;
}
