/**
 * SEC-05 (audit 12-25): an edge function's caller has finished signing in. A member with two-step on whose token has not
 * given the 6-digit code gets no user and an error; everyone else gets exactly what auth.getUser() said.
 *
 * @mutate supabase/functions/_shared/twoStepUser.ts |   return decodeJwtPayload(jwt)?.aal !== "aal2"; |   return false;
 * @mutate supabase/functions/_shared/twoStepUser.ts |   if (!factors.some((f) => f?.status === "verified")) return false; |   if (!factors.length) return false;
 */
import { describe, expect, it, vi } from "vitest";
import { getUserTwoStep } from "../../../supabase/functions/_shared/twoStepUser";

const token = (claims: object) => `h.${btoa(JSON.stringify(claims)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}.s`;
const VERIFIED = [{ status: "verified" }];
const client = (user: object | null, error: unknown = null) => ({ auth: { getUser: vi.fn(async (_jwt?: string) => ({ data: { user }, error })) } });

describe("getUserTwoStep", () => {
  it("refuses a member who owes the code, and one whose token does not say", async () => {
    for (const claims of [{ aal: "aal1" }, {}]) {
      const res = await getUserTwoStep(client({ id: "a", factors: VERIFIED }), `Bearer ${token(claims)}`);
      expect(res.data.user).toBeNull();
      expect(res.error).toMatchObject({ message: "two_step_required", status: 403 });
    }
    expect((await getUserTwoStep(client({ id: "a", factors: VERIFIED }), "not-a-token")).data.user).toBeNull();
  });

  it("lets the same member in once the code was given", async () => {
    const c = client({ id: "a", factors: VERIFIED });
    const jwt = token({ aal: "aal2" });
    expect((await getUserTwoStep(c, `Bearer ${jwt}`)).data.user).toMatchObject({ id: "a" });
    expect(c.auth.getUser).toHaveBeenCalledWith(jwt);
    expect((await getUserTwoStep(c, jwt)).data.user).toMatchObject({ id: "a" });
  });

  it("never asks a member who did not turn two-step on, or stopped halfway", async () => {
    for (const factors of [undefined, null, [], [{ status: "unverified" }]]) {
      expect((await getUserTwoStep(client({ id: "b", factors }), `Bearer ${token({ aal: "aal1" })}`)).data.user).toMatchObject({ id: "b" });
    }
  });

  it("passes auth's own refusal through unchanged", async () => {
    const refusal = { message: "invalid JWT" };
    expect(await getUserTwoStep(client(null, refusal), null)).toEqual({ data: { user: null }, error: refusal });
  });
});
