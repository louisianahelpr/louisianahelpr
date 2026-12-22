import { ListRow } from "@/components/ui/ListRow";
import { wordInLang } from "@/lib/i18n/inLang";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ChevronDown, Heart, Search, UserCheck } from "lucide-react";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";

import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import UserAvatar from "@/components/UserAvatar";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { queryKeys } from "@/lib/queryKeys";
import { report } from "@/lib/errorLogger";
import { track } from "@/lib/analytics";

/**
 * "Offer it to a saved Helpr" — the missing START of the direct-offer flow.
 *
 * The flow's END already existed: arrive at `/post-job?offerTo=<id>` and the
 * form shows a "Direct offer to …" banner and routes the finished job straight
 * to that helpr. But nothing anywhere STARTED it (owner: "they need a way to
 * select their saved Helpr — how are they going to send a direct offer if
 * there's no one there to click"). The only route in was the "Hire again" chip
 * on a completed job, which meant a poster who wanted to hand work to someone
 * they had saved could not, unless that person happened to have finished a job
 * for them recently.
 *
 * It lives on the ENTRY screen beside the other ways to start a post (owner:
 * "put direct offer here instead of in each box") because that is what it is —
 * a fifth way to begin, not a setting inside the form.
 *
 * Always shown, for everyone (owner, 2026-10-01). It used to hide itself for a
 * poster with no saved Helprs; that made the entry screen a different height
 * per account. With nobody saved, opening it shows the Saved tab's empty state
 * (same copy), which says how a Helpr gets onto the list.
 */
interface SavedHelperLite {
  helper_id: string;
  full_name: string | null;
  avatar_url: string | null;
}

// `initialsOf` used to live here. It is now `avatarInitials` inside
// `<UserAvatar>` (`src/lib/avatarImage.ts`) — one derivation shared by every
// avatar in the app, hardened against the whitespace-only name that turns
// `split(" ").map(w => w[0]).join("")` into an empty string and paints a
// coloured circle with nothing in it.

/**
 * The saved-helprs read this card paints from. Exported so EntryChoice can hold
 * its arrival gate on the SAME query (one cache entry, one request): the card
 * self-hides when the list is empty, so painting the column before this read
 * settled meant a row that could vanish under the reader (Q1654 P1).
 */
export function useSavedHelpersLite() {
  const { user } = useCurrentUser();
  return useQuery({
    queryKey: queryKeys.savedHelpers.byUser(user?.id),
    queryFn: async () => (unwrap(await supabase.rpc("get_my_saved_helpers")) ?? []) as SavedHelperLite[],
    // Fetched on MOUNT, not on open. Deferring it until the card was opened
    // meant the self-hiding below could only fire AFTER a tap, so a poster
    // with no saved helprs saw the card, tapped it, and watched it vanish
    // under their finger — no empty state, nothing in its place (measured
    // 2026-09-02: present before the tap, gone by +300ms, still gone at +3s).
    // That is the opposite of the "sees nothing" this component documents, and
    // worse than the empty picker it was written to avoid.
    //
    // The round trip this used to save is one RPC on a screen that already
    // fetches the poster's recent jobs on mount for the Repost card — and
    // Repost is the sibling that gets this right.
    enabled: !!user,
    staleTime: 5 * 60 * 1000,
  });
}

export function OfferToSavedHelpr({
  open,
  onOpenChange,
  headless = false,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  /** The picker only, no collapsible header row: Post a Job step 0's saved-Helpr panel. */
  headless?: boolean;
}) {
  const navigate = useNavigate();
  // Preserve whatever is already on /post-job — above all `gift_card` and
  // its `budget`. This card sits on the entry screen a gift recipient lands
  // on, so rebuilding the query string from scratch meant "offer it to a
  // saved Helpr" quietly threw the gift away and billed them in full.
  const [searchParams] = useSearchParams();

  const { data: helpers, isError, error, refetch, isFetching } = useSavedHelpersLite();

  // JOB-193 (audit 12-03): once per failure, not on every render while the read is failing.
  useEffect(() => {
    if (isError) report(error, { tags: { source: "OfferToSavedHelpr.get_my_saved_helpers" } });
  }, [isError, error]);

  // Never hidden (owner, 2026-10-01): it used to return null once the list
  // came back empty, so the entry screen had five cards for one account and
  // four for another, and its loading skeleton could match only one of them
  // (a 122px jump on arrival). An empty list now opens onto the Saved tab's
  // own empty state, below.

  const toggle = () => onOpenChange(!open);

  const pick = (helperId: string) => {
    track("post_job_entry_choice", { choice: "direct_offer" });
    const next = new URLSearchParams(searchParams);
    next.set("offerTo", helperId);
    // JOB-089: Back from the form it opens returns to the ways to start, not to Home.
    navigate(`/post-job?${next.toString()}`, { state: { fromPostEntry: true } });
  };

  const list = (
        <div className={`grid grid-cols-1 sm:grid-cols-2 gap-2 ${headless ? "" : "mt-3"}`}>
          {/* Area 03 L10 (design audit 11-18): a failed read said "Loading your saved Helprs…" for ever. It says it
              failed and offers Try again, the Saved Helprs tab's own words. Guard: src/test/area03JobsPosterPass2.test.tsx. */}
          {!helpers && isError ? (
            <div className="sm:col-span-2" data-saved-helprs-error="">
              <ErrorState
                variant="inline"
                title={wordInLang("pjs.savedErr", "We couldn't load your saved Helprs.")}
                body={wordInLang("pjs.savedErrBody", "Your saved Helprs are safe. Check your connection, then tap Try again.")}
                onRetry={() => void refetch()}
                retryDisabled={isFetching}
                retryLabel={isFetching ? wordInLang("pjs.tryingAgain", "Trying again…") : wordInLang("pjs.tryAgain", "Try again")}
              />
            </div>
          ) : !helpers ? (
            <p
              className="font-sans text-ds-12 py-2"
              style={{ color: "hsl(var(--olivewood) / 0.8)" }}
            >
              {wordInLang("pjs.savedLoading", "Loading your saved Helprs…")}
            </p>
          ) : helpers.length === 0 ? (
            // The SavedHelpersTab never-saved copy, verbatim — no new words
            // (owner, 2026-10-01). `bare` because this card owns the glass.
            <div className="sm:col-span-2">
              <EmptyState
                variant="bare"
                icon={Heart}
                title={wordInLang("pjs.savedNone", "No saved Helprs yet.")}
                body={wordInLang("sh.saved.emptyBody", "Tap the heart on any Helpr's profile to save them here. Then tap Offer a job to send them a job first, for a time you choose.")}
              />
            </div>
          ) : (
            helpers.map((h) => {
              // `.trim()` before the fallback: a whitespace-only `full_name`
              // is truthy, so `h.full_name || "Helpr"` rendered a button with
              // a blank label next to the avatar. Same defect class as the
              // empty monogram this file was opened for — measured in the
              // probe harness, 2026-08-31.
              const name = h.full_name?.trim() || "Helpr";
              return (
                <ListRow variant="flush"
                  key={h.helper_id}
                  onClick={() => pick(h.helper_id)}
                  className="w-auto flex items-center gap-2.5 px-3 py-2.5 rounded-ds-md squircle border border-border/60 bg-white/70 dark:bg-card/60 backdrop-blur text-left btn-press transition-all duration-200 hover:border-primary/50 min-h-11"
                >
                  {/* Migrated onto the shared `<UserAvatar>` (2026-08-31).
                      The `<img>` this replaces had no error path at ALL — not
                      even the `onError` fallback the rest of the app carried —
                      so a deleted storage object rendered an empty box, and a
                      blank-but-200 upload (a flat block, a DiceBear frame)
                      rendered a flat circle. This is the picker that starts a
                      direct offer, so the poster is identifying one saved
                      Helpr among several; identical blank circles make that
                      choice guesswork. See `src/lib/avatarImage.ts`. */}
                  <UserAvatar
                    userId={h.helper_id}
                    src={h.avatar_url}
                    name={name}
                    pixelSize={32}
                    aria-hidden
                    className="w-8 h-8 shrink-0"
                    fallbackClassName="text-ds-11 ring-0"
                  />
                  <span title={name} className="text-ds-13 font-semibold text-foreground truncate">
                    {name}
                  </span>
                </ListRow>
              );
            })
          )}
          {/* Q2437: not only saved Helprs. Find a Helpr lists Helprs by skill and
              town; its "Offer a job" lands back here with ?offerTo=. */}
          <Link
            to="/helprs"
            data-testid="offer-find-a-helpr"
            className="sm:col-span-2 inline-flex min-h-11 items-center gap-2 font-sans text-ds-13 font-semibold text-[hsl(var(--bark))]"
          >
            <Search className="h-4 w-4" aria-hidden />
            {wordInLang("pjs.findHelpr", "Find a Helpr near you")}
          </Link>
        </div>
  );
  if (headless) return list;

  return (
    <div className="rounded-2xl liquid-glass p-card flex flex-col justify-center" style={{ minHeight: "104px" }}>
      <ListRow variant="flush"
        onClick={toggle}
        aria-expanded={open}
        className="w-full flex items-center gap-4 text-left active:scale-[0.99] transition-transform min-h-11 px-0 py-0"
      >
        <span
          className="inline-flex items-center justify-center w-11 h-11 rounded-full shrink-0"
          style={{ background: "hsl(var(--boost-tint) / 0.16)" }}
          aria-hidden
        >
          <UserCheck className="w-5 h-5" style={{ color: "hsl(var(--boost-ink))" }} />
        </span>
        <span className="min-w-0 flex-1">
          <span
            className="block font-display font-bold text-ds-17"
            style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.01em" }}
          >
            {wordInLang("pjs.offerSaved", "Offer it to a saved Helpr")}
          </span>
          <span
            className="block font-sans mt-0.5 text-ds-13"
            style={{ color: "hsl(var(--olivewood) / 0.8)" }}
          >
            {/* JOB-185: plain words, at a readable size (it was 11 px "first refusal"). */}
            {wordInLang("postJob.offerH", "They get the job first, for a time you pick. Then it opens to everyone.")}
          </span>
        </span>
        <ChevronDown
          className="w-5 h-5 shrink-0 transition-transform"
          style={{
            color: "hsl(var(--olivewood) / 0.8)",
            transform: open ? "rotate(180deg)" : undefined,
          }}
          aria-hidden
        />
      </ListRow>

      {open && list}
    </div>
  );
}

