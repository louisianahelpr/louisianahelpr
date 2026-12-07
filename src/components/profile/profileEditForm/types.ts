import type { Database } from "@/integrations/supabase/types";

export type Profile = Database["public"]["Tables"]["profiles"]["Row"];

export interface ProfileEditFormProps {
  profile: Profile | null;
  firstName: string;
  lastName: string;
  /** FTU-1388 (Q3-03): the name fields' setters. Profile.tsx's handleSave writes full_name from the two fields. */
  setFirstName?: (v: string) => void;
  setLastName?: (v: string) => void;
  phone: string;
  setPhone: (v: string) => void;
  location: string;
  setLocation: (v: string) => void;
  zipCode: string;
  setZipCode: (v: string) => void;
  bio: string;
  setBio: (v: string) => void;
  skills: string;
  setSkills: (v: string) => void;
  initials: string;
  avatarUploading: boolean;
  saving: boolean;
  justSaved: boolean;
  onSave: (e: React.FormEvent) => void;
  onAvatarUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onBack: () => void;
  /** Called after portfolio upload/remove with the full new URL list so
   *  the parent can sync its profile state without a refetch. */
  onPortfolioChange?: (urls: string[]) => void;
}
