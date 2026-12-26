# The two-step switch: making the API ask for the code

## What it does

A member with two-step sign-in on gives a password, then a 6-digit code. Between the two the session is real but unfinished.
The app's screens, the edge functions, files and live updates already refuse an unfinished session. The rest of the API (every
other table and every RPC) does not until this switch is on.

The switch is one setting on the database role the API signs in with:

    ALTER ROLE authenticator SET pgrst.db_pre_request = 'public.api_pre_request';
    NOTIFY pgrst, 'reload config';

From then on the API runs `public.api_pre_request()` before EVERY request, by guests, members and our own servers. It refuses
only a member who has a verified factor and has not given the code (403, `two_step_required`). If the function cannot run for
a caller, that caller's every request fails. So the switch lands alone, at a quiet hour, with someone watching.

It is one migration on branch `fix/w2-two-step-switch-1226`. Everything it needs is in `20261226052632`, which must be live first.

## Before: the check

Call the function as each of the three callers. Expect `204` three times. Anything else: do not switch.

    URL=https://fncmgoasalhdgfwzhsqa.supabase.co/rest/v1/rpc/api_pre_request
    # ANON = the publishable key in .env. MEMBER = the access token of a signed-in test account without two-step.
    # SERVICE = the service role key, read from where it is kept; never paste it into a file, a chat or a log.
    ask() { curl -s -o /dev/null -w '%{http_code}\n' -X POST "$URL" -H "apikey: $1" -H "Authorization: Bearer $2" -H 'Content-Type: application/json' -d '{}'; }
    ask "$ANON" "$ANON"        # a guest
    ask "$ANON" "$MEMBER"      # a member
    ask "$SERVICE" "$SERVICE"  # the service role

- `404`: the migration is not live, or the API has not read the new function yet.
- `401` or `403`: that caller may not run it. For the member, check first that the account has no two-step.

Count who will be asked (0 members on 2026-12-26):

    SELECT count(DISTINCT user_id) FROM auth.mfa_factors WHERE status = 'verified';

## Switch

Land the branch by itself and watch its db-deploy run. **The switch is live as soon as the "Push migrations" step finishes**,
about 90 seconds before the run goes green. Start the checks below at that step, and do them even if a later step goes red.
First confirm the setting:

    SELECT s.setconfig FROM pg_db_role_setting s JOIN pg_roles r ON r.oid = s.setrole WHERE r.rolname = 'authenticator';

It must list `pgrst.db_pre_request=public.api_pre_request`.

## The first 10 minutes

1. At once: run the three calls above again. Still `204` three times.
2. At once: open the live site signed out, then signed in as a test account. Home, Messages and a job page must load.
3. Every 2 minutes: API answers by status (Supabase logs; this form ran on 2026-12-26):

       select toStartOfMinute(timestamp) as t, log_attributes['response.status_code'] as status, count() as n
       from logs where source = 'edge_logs' and log_attributes['request.path'] like '/rest/v1/%'
       group by t, status order by t, status

   Set the window to the last 15 minutes. In the 24 hours to 2026-12-26 08:06 UTC there were no 5xx answers, at most 9
   answers of 403 in an hour and at most 173 of 401. **Undo at once** if 5xx answers appear, if 401, 403 or 404 answers jump
   while the 200s fall, or if a page in step 2 does not load.
4. Do not rely on `error_logs` alone: the app leaves `two_step_required` out of it on purpose, and it writes through the same
   API, so a broken switch can also stop the reports.

## Undo

In the Supabase SQL Editor, which does not go through the API and so works even when the API refuses everything:

    ALTER ROLE authenticator RESET pgrst.db_pre_request;
    NOTIFY pgrst, 'reload config';

Name the one setting. `RESET ALL` would also remove the role's own time limits.

Then read the setting again (the query under "Switch": the line must be gone) and run the three calls and the two page loads.

**Reverting the commit does not undo it.** The migration has already run, and taking its file away changes nothing in the
database. It also leaves the database listing a migration the repo no longer has. Run the two lines above first. Then land a new
migration with the same two lines, so a database built from the migrations matches, and update
`src/test/accountSecurity1225.test.ts`.
