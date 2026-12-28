// Tells a host when a guest's stay moved or was cancelled after we first saw it (PRO-11, audit 12-27). The client is
// passed in so a test can run it (index.ts calls serve() at load).

import { LISTED_PAYMENT_STATUSES } from '../_shared/listedPaymentStatus.ts';
import { checkoutDayLabel, parseIcalDate } from './dates.ts';
import type { CheckoutChanges, KnownCheckout } from './feed.ts';

export const dayKey = (d: Date): string => d.toISOString().slice(0, 10);

export interface StoredCheckout extends KnownCheckout {
  job_id: string | null;
  jobs: { status: string; payment_status: string | null; date_needed: string | null } | null;
}

/** The cleaning is already posted and paid for (the app's own rule, turnoverPrefill.ts isTurnoverPosted). */
const isPosted = (e: StoredCheckout | undefined): boolean =>
  !!e?.job_id && !!e.jobs && !['cancelled', 'completed'].includes(e.jobs.status)
  && (LISTED_PAYMENT_STATUSES as readonly string[]).includes(e.jobs.payment_status ?? '');

const dayWords = (day: string, es = false): string => checkoutDayLabel(parseIcalDate(day.replace(/-/g, '')), es ? 'es-US' : 'en-US');
const GONE_TITLE = 'A guest cancelled, but your cleaning is still booked';
const GONE_TITLE_ES = 'Un huésped canceló, pero su limpieza sigue en pie';

/**
 * PRO-11: bring the stored checkouts in line with the calendar and tell the host. Each write names the day it replaces,
 * so the cron and a "Sync now" at the same moment tell them once. A notice that fails puts the old value back, and the
 * next run tries again. Returns how many stays changed.
 */
export async function applyChanges(
  // deno-lint-ignore no-explicit-any
  supabase: { from(table: string): any }, // the generated client type is not needed here
  conn: { id: string; user_id: string; auto_create_cleaning: boolean | null },
  propName: string,
  changes: CheckoutChanges,
  known: StoredCheckout[],
  defects: { record(message: string): void },
): Promise<number> {
  const full = new Map(known.map((k) => [k.id, k]));
  let changed = 0;
  let es: boolean | null = null;
  /** The words in the host's own language, then the notice. False when it could not be sent. */
  const tell = async (words: (es: boolean) => { title: string; message: string }, link: string, jobId: string | null): Promise<boolean> => {
    if (es === null) {
      const { data } = await supabase.from('profiles').select('language').eq('user_id', conn.user_id).maybeSingle();
      es = data?.language === 'es';
    }
    const { error } = await supabase.from('notifications').insert({ user_id: conn.user_id, ...words(es), type: 'job_updates', link, ...(jobId ? { job_id: jobId } : {}) });
    if (error) defects.record(`${conn.id}: changed-stay notice failed: ${error.message}`);
    return !error;
  };

  for (const r of changes.renamed) {
    const { error } = await supabase.from('str_processed_events').update({ event_uid: r.uid }).eq('id', r.known.id);
    if (error && error.code !== '23505') defects.record(`${conn.id}: booking id update failed: ${error.message}`);
  }

  for (const m of changes.moved) {
    const row = full.get(m.known.id);
    const { data: claimed, error } = await supabase.from('str_processed_events')
      .update({ checkout_date: m.day }).eq('id', m.known.id).eq('checkout_date', m.known.checkout_date).select('id');
    if (error) { defects.record(`${conn.id}: checkout day update failed: ${error.message}`); continue; }
    if (!claimed?.length) continue; // another run got here first and tells them
    changed++;
    const posted = isPosted(row);
    if (posted ? row?.jobs?.date_needed === m.day : !conn.auto_create_cleaning) continue; // already on the new day, or no notices asked for
    const was = m.known.checkout_date;
    const told = posted
      ? await tell((es) => es
        ? { title: 'Su limpieza está para el día equivocado', message: `Los huéspedes ahora salen de ${propName} el ${dayWords(m.day, es)}, no el ${dayWords(was, es)}. Su limpieza sigue para el ${dayWords(row?.jobs?.date_needed ?? was, es)}. Abra el trabajo para cambiar el día.` }
        : { title: 'Your cleaning is booked for the wrong day', message: `Guests now check out of ${propName} on ${dayWords(m.day)}, not ${dayWords(was)}. Your cleaning is still booked for ${dayWords(row?.jobs?.date_needed ?? was)}. Open the job to change the day.` },
        `/posts?job=${row?.job_id}`, row?.job_id ?? null)
      : await tell((es) => es
        ? { title: 'Cambió el día de salida', message: `Los huéspedes ahora salen de ${propName} el ${dayWords(m.day, es)}, no el ${dayWords(was, es)}. Toque para publicar la limpieza para el nuevo día.` }
        : { title: 'A checkout day changed', message: `Guests now check out of ${propName} on ${dayWords(m.day)}, not ${dayWords(was)}. Tap to post the cleaning job for the new day.` },
        `/post-job?turnover=${m.known.id}`, null);
    if (!told) await supabase.from('str_processed_events').update({ checkout_date: m.known.checkout_date }).eq('id', m.known.id).eq('checkout_date', m.day);
  }

  for (const g of changes.gone) {
    const row = full.get(g.id);
    if (isPosted(row)) {
      // The row stays (it is the link to their job). Told once: a notice for this job with this title already went out.
      const { data: before, error } = await supabase.from('notifications').select('id').eq('user_id', conn.user_id).eq('job_id', row!.job_id!).in('title', [GONE_TITLE, GONE_TITLE_ES]).limit(1);
      if (error) { defects.record(`${conn.id}: earlier notice could not be read: ${error.message}`); continue; }
      if (before?.length) continue;
      if (await tell((es) => es
        ? { title: GONE_TITLE_ES, message: `La estadía en ${propName} que terminaba el ${dayWords(g.checkout_date, es)} ya no está en su calendario. Si no necesita la limpieza, abra el trabajo y cancélelo.` }
        : { title: GONE_TITLE, message: `The stay at ${propName} that ended ${dayWords(g.checkout_date)} is off your calendar. If you don't need the cleaning, open the job and cancel it.` },
        `/posts?job=${row!.job_id}`, row!.job_id)) changed++;
      continue;
    }
    // Nothing posted for it: it stops being offered. If the booking comes back it is a new checkout again.
    const { data: dropped, error } = await supabase.from('str_processed_events').delete().eq('id', g.id).eq('checkout_date', g.checkout_date).select('id');
    if (error) defects.record(`${conn.id}: cancelled stay could not be removed: ${error.message}`);
    else if (dropped?.length) changed++;
  }
  return changed;
}
