/**
 * DEC-582 (deep audit 12-03): a problem's evidence photo on the admin Problems card. The reporter's and the other side's
 * photos returned nothing while loading and on error, so a photo that failed to sign simply wasn't there and the admin
 * decided without knowing the evidence existed; and no photo on the card could be enlarged. Every photo now shows a
 * placeholder while it loads, says "This photo couldn't load." with Try again when it fails, and opens in the app's
 * own photo viewer (useInAppPhotoViewer, as WantedReportPanel does).
 */
import { useQuery } from "@tanstack/react-query";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { PhotoOpenButton } from "@/components/ui/PhotoOpenButton";
import { useInAppPhotoViewer } from "@/components/useInAppPhotoViewer";

export function SignedProblemPhoto({ queryKey, sign, alt, className = "h-32 w-32" }: {
  /** The photo's query key (the signed link is cached under it). */
  queryKey: readonly unknown[];
  /** Signs the private path; null when it can't be signed. */
  sign: () => Promise<string | null>;
  alt: string;
  /** The tile's size, e.g. "h-32 w-32" or "aspect-square w-full". */
  className?: string;
}) {
  const url = useQuery({ queryKey, queryFn: sign, staleTime: 5 * 60_000 });
  const { open, viewer } = useInAppPhotoViewer([url.data ?? null], [alt]);
  if (url.isError || url.data === null) {
    return (
      <p className="text-ds-11" role="alert" data-problem-photo-error="">
        This photo couldn't load. <InlineTextButton onClick={() => void url.refetch()}>Try again</InlineTextButton>
      </p>
    );
  }
  if (!url.data) return <div className={`${className} rounded-lg bg-muted`} aria-hidden data-problem-photo-loading="" />;
  return (
    <>
      <PhotoOpenButton onClick={() => open(0)} aria-label={`Open photo: ${alt}`} className={`${className} block overflow-hidden rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}>
        <img loading="lazy" src={url.data} alt={alt} className="h-full w-full object-cover" />
      </PhotoOpenButton>
      {viewer}
    </>
  );
}
