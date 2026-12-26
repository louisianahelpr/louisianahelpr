/**
 * Declutter safe meetup spots (Q2425, owner 2026-10-27; migration 20261027204500).
 *
 * MeetupSpotPicker: at checkout, under "Meet at a safe spot": the admin-curated public places near this seller's
 * items, nearest first; picking one saves it for this seller's cart (the server checks it again at checkout).
 * MeetupPanel: on a paid meetup order, the place (name, address, a map link; never the seller's home), each side's
 * "I'm here" from an hour before the meeting time, and who has arrived. The usual handover finishes it.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MapPin } from "lucide-react";
import { toast } from "sonner";
import {
  chooseMeetupSpot,
  fetchOrderMeetup,
  meetupHere,
  meetupMapUrl,
  type MeetupSpotNear,
} from "@/lib/declutter/meetup";
import { meetupErrorMessage } from "@/lib/declutter/meetupErrors";
import { ErrorState } from "@/components/ui/ErrorState";
import { Button } from "@/components/ui/button";
import { orderWhen } from "@/lib/declutter/timeLeft";
import { gotItOpensAt } from "./OrderSteps";
import { NativeRadio } from "@/components/ui/NativeRadio";
import { wordInLang } from "@/lib/i18n/inLang";
import { t, useLanguage } from "@/lib/i18n/language";
import { getLang } from "@/lib/i18n/currentLang";
import "@/lib/i18n/enDeclBuy";

// A3-52 (audit 11-01): only the spots Louisiana Helpr curated are called checked; a seller's own spot never is.
// FTU-1784: in the member's language (decl.mk.* in enDeclutter / esDeclutter); FTU-0776 (fix queue 12-03 Q3-43): each
// key sits beside its own English, so spanishScreensUseDictionary can check it against the dictionary.
const kindWords = (kind: MeetupSpotNear["kind"]): string => {
  switch (kind) {
    case "police": return wordInLang("decl.mk.police", "Police safe exchange spot · Louisiana Helpr checked");
    case "store": return wordInLang("decl.mk.store", "Busy store · Louisiana Helpr checked");
    case "other": return wordInLang("decl.mk.other", "Public place · Louisiana Helpr checked");
    // B110: a public place the seller added themselves (not reviewed).
    default: return wordInLang("decl.mk.seller", "Seller's spot · public place");
  }
};

export function MeetupSpotPicker({ sellerId, spots, onChosen }: { sellerId: string; spots: MeetupSpotNear[]; onChosen: () => void }) {
  useLanguage(); // FTU-0825 (fix queue 12-03 Q3-43): the picker and the panel in the member's language (dmt.*).
  const choose = useMutation({
    mutationFn: (spotId: string) => chooseMeetupSpot(sellerId, spotId),
    onSuccess: () => onChosen(),
    onError: (err) => toast.error(meetupErrorMessage(err)),
  });
  return (
    <fieldset className="space-y-2 rounded-xl border border-border p-3" data-meetup-picker="">
      <legend className="px-1 text-ds-11 font-medium">{t("dmt.pick")}</legend>
      <p className="text-ds-11 text-muted-foreground">{spots.every((s) => s.kind !== "seller")
        ? t("dmt.checked")
        : t("dmt.public")}</p>
      {spots.map((s) => (
        <label key={s.id} className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5 ${s.chosen ? "border-2 border-primary" : "border-border"}`}>
          <NativeRadio
            className="mt-1"
            name={`meetup-${sellerId}`}
            checked={s.chosen}
            disabled={choose.isPending}
            onChange={() => choose.mutate(s.id)}
          />
          <span className="min-w-0 flex-1">
            <span className="block text-ds-14 font-semibold [overflow-wrap:anywhere]">{s.name}</span>
            <span className="block text-ds-13 text-muted-foreground [overflow-wrap:anywhere]">
              {kindWords(s.kind)} · {s.address}
            </span>
            {s.note && <span className="block text-ds-12 text-muted-foreground [overflow-wrap:anywhere]">{s.note}</span>}
          </span>
          {s.miles !== null && <span className="shrink-0 text-ds-13 text-muted-foreground tabular-nums">{s.miles} mi</span>}
        </label>
      ))}
    </fieldset>
  );
}

const timeWords = (iso: string) => new Intl.DateTimeFormat(getLang() === "es" ? "es-US" : "en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" }).format(new Date(iso));

/** SELL-09: the spot on the buyer's closed card, under the time (the panel's own read and key). Nothing until it is in. */
export function MeetupPlace({ orderId }: { orderId: string }) {
  const m = useQuery({ queryKey: ["declutter", "order-meetup", orderId], queryFn: () => fetchOrderMeetup(orderId) }).data;
  if (!m) return null;
  return <p className="text-ds-13 [overflow-wrap:anywhere]" data-meetup-place=""><span className="font-medium">{m.spot_name}</span>, {m.spot_address}</p>;
}

export function MeetupPanel({ orderId, side, slotStart }: { orderId: string; side: "buyer" | "seller"; slotStart: string | null }) {
  useLanguage();
  const qc = useQueryClient();
  const meetup = useQuery({ queryKey: ["declutter", "order-meetup", orderId], queryFn: () => fetchOrderMeetup(orderId) });
  const here = useMutation({
    mutationFn: () => meetupHere(orderId),
    onSuccess: () => {
      toast(t("dmt.hereToast"));
      void qc.invalidateQueries({ queryKey: ["declutter", "order-meetup", orderId] });
    },
    onError: (err) => toast.error(meetupErrorMessage(err)),
  });
  // An error with a retry (audit 2026-10-28: "Pull to refresh" with no button, and a desktop page cannot be pulled).
  if (meetup.isError) return <ErrorState variant="inline" title={t("dmt.loadErr")} body={meetupErrorMessage(meetup.error)} onRetry={() => void meetup.refetch()} />;
  const m = meetup.data;
  if (m === undefined) return null;
  // DEC-195 (owner 12-11): no spot on the order: no Helpr took the delivery, so the two pick the place in their order chat.
  if (m === null) {
    return (
      <section className="space-y-2 border-t border-border pt-3" data-meetup-in-chat="" aria-label={t("dmt.aria")}>
        <p className="flex items-center gap-2 text-ds-14 font-semibold"><MapPin className="h-4 w-4 text-primary" aria-hidden />{wordInLang("decl.meetWhere", "Where you'll meet")}</p>
        <p className="text-ds-14">{t("dmt.chatPlace")}</p>
      </section>
    );
  }
  const mine = side === "buyer" ? m.buyer_here_at : m.seller_here_at;
  const theirs = side === "buyer" ? m.seller_here_at : m.buyer_here_at;
  const open = !!slotStart && Date.now() >= new Date(slotStart).getTime() - 60 * 60_000;
  return (
    <section className="space-y-2 border-t border-border pt-3" data-meetup-panel="" aria-label={t("dmt.aria")}>
      {/* FTU-1171: the order's frozen spot carries no kind (a seller's own unchecked spot looks the same), so the heading
          makes no safety claim and wears no shield (A3-52: only curated spots are called checked). */}
      <p className="flex items-center gap-2 text-ds-14 font-semibold"><MapPin className="h-4 w-4 text-primary" aria-hidden />{wordInLang("decl.meetWhere", "Where you'll meet")}</p>
      <p className="text-ds-14 [overflow-wrap:anywhere]">{m.spot_name}</p>
      <p className="text-ds-13 text-muted-foreground [overflow-wrap:anywhere]">{m.spot_address}</p>
      <a className="inline-flex min-h-11 items-center gap-1.5 text-ds-14 font-semibold text-primary" href={meetupMapUrl(m)} target="_blank" rel="noopener noreferrer">
        <MapPin className="h-4 w-4" aria-hidden /> {t("dmt.maps")}
      </a>
      <p className="text-ds-13" aria-live="polite">
        {mine ? t("dmt.mine", { time: timeWords(mine) }) : null}{" "}
        {theirs
          ? t(side === "buyer" ? "dmt.sellerHere" : "dmt.buyerHere", { time: timeWords(theirs) })
          : t(side === "buyer" ? "dmt.sellerNot" : "dmt.buyerNot")}
      </p>
      {!mine && (
        open ? (
          <Button type="button" variant="outline" size="sm" className="w-full text-ds-15 font-semibold" disabled={here.isPending} onClick={() => here.mutate()}>
            {here.isPending ? t("dmt.checking") : t("dmt.here")}
          </Button>
        ) : (
          // Audit 1028 D1-13: only the buyer books the meeting time, so the seller is never told to book it.
          <p className="text-ds-13 text-muted-foreground">{slotStart ? t("dmt.fromHourWhen", { when: orderWhen(gotItOpensAt(slotStart)) }) : side === "buyer" ? t("dmt.bookFirst") : t("dmt.buyerBooks")}</p>
        )
      )}
    </section>
  );
}
