export interface DetailsSectionProps {
  /** 1-based chapter number for the section header. */
  stepNumber: number;
  title: string;
  setTitle: (v: string) => void;
  description: string;
  setDescription: (v: string) => void;
  category: string;
  setCategory: (v: string) => void;
  imagePreviews: string[];
  imageFiles: File[];
  onImageSelect: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onRemoveImage: (index: number) => void;
  /** Per-image upload progress (0-1), keyed by the photo's index. */
  uploadProgressByIndex?: Record<number, number>;
  /** Persist a drag-reordered photo list. Indices map to imageFiles. */
  onReorderImages?: (nextOrder: number[]) => void;
  detailsComplete: boolean;
  /** 0 = open, 2 = licensed, 3 = licensed + insured.
   *  Only shown for CREDENTIAL_TIER_CATEGORIES; all others stay at 0. */
  credentialTier: number;
  setCredentialTier: (tier: number) => void;
  /** jobs.tax_kind, asked outside the two movable-repair categories (Q2083,
   *  owner Option 1). Absent = the question is not shown. */
  taxKind?: "item_repair" | "fabric_cleaning" | "clothes_cleaning" | "clothing_alterations" | null;
  setTaxKind?: (next: "item_repair" | "fabric_cleaning" | "clothes_cleaning" | "clothing_alterations" | null) => void;
  /** Does the helper have to upload before AND after photos before they can
   *  mark this job complete? Pre-set from the category in usePostJobForm and
   *  overridable here; persisted to jobs.require_photo_proof and read by the
   *  DB trigger enforce_helper_completion_gates(). */
  requirePhotoProof: boolean;
  setRequirePhotoProof: (next: boolean) => void;
  /** Optional scope video — blob URL or storage URL once uploaded. */
  scopeVideoUrl?: string | null;
  /** Called when the user selects a video file. */
  onVideoSelect?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  /** Clear the selected video. */
  onClearVideo?: () => void;
  /** Continue was pressed with a [placeholder] still in the description (POST-H15): the field shows it in red. */
  placeholdersRefused?: boolean;
  /** Owner 11-20: a guest starting a post. Photos cannot ride the draft through sign-up, so they are added after. */
  photosAfterSignup?: boolean;
  /** FTU-0287: the poster asked for the photos (a resumed post's "Add photos"): the photos fold opens. */
  openExtras?: boolean;
}
