import { wordInLang } from "@/lib/i18n/inLang";

/** JOBS-18: the poster's photos of the job, on a request a Helpr is about to price. Nothing when there are none. */
export function QuoteRequestPhotos({ photos }: { photos: string[] | null | undefined }) {
  if (!photos?.length) return null;
  return (
    <ul className="mt-3 grid grid-cols-4 gap-2" aria-label={wordInLang("qt.photos", "Photos of the job")} data-quote-request-photos="">
      {photos.map((src, i) => (
        <li key={src}>
          <img loading="lazy" src={src} alt={wordInLang("qt.photoAlt", "Photo {n} of the job", { n: i + 1 })} className="aspect-square w-full rounded-lg object-cover" />
        </li>
      ))}
    </ul>
  );
}
