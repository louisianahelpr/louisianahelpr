export interface StoredFile { bucket: string; public: boolean; name: string; mimetype: string; cacheControl: string }
export interface BucketCounts { public: boolean; files: number; checked: number; withLocation: number; unreadable: number }
type Download = (f: StoredFile) => Promise<Uint8Array>;
export function scanFiles(io: { files: StoredFile[]; download: Download; onProgress?: (done: number, total: number) => void }): Promise<{
  byBucket: Record<string, BucketCounts>;
  found: StoredFile[];
  errors: string[];
}>;
export function cleanFiles(io: {
  found: StoredFile[];
  download: Download;
  backup: (rel: string, bytes: Uint8Array) => Promise<void> | void;
  readBackup: (rel: string) => Promise<Uint8Array | null> | Uint8Array | null;
  upload: (f: StoredFile, bytes: Uint8Array) => Promise<void>;
  record: (row: { bucket: string; public: boolean; name: string; before: string; after: string }) => Promise<void> | void;
}): Promise<{ cleaned: number; changed: number; errors: string[] }>;
export function checkLinks(io: {
  files: { bucket: string; public: boolean; name: string }[];
  /** What the public address serves; null when nothing is there. */
  publicCopy: (f: { bucket: string; name: string }) => Promise<Uint8Array | null>;
  tries?: number;
  wait?: () => Promise<unknown>;
}): Promise<{ clean: number; gone: number; old: number; errors: string[] }>;
