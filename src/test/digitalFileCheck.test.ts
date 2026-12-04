/**
 * Shops digital downloads (owner 11-08): a file is a PDF, ZIP, PNG or JPG decided by its own first bytes, never by
 * its name alone; programs (MZ/ELF/Mach-O) match no signature; a ZIP that carries a program or script is refused by
 * entry name; a malformed or ZIP64 directory is refused, never guessed at. shop-digital calls these on every upload.
 */
// @mutate supabase/functions/_shared/digitalFileCheck.ts |   pdf: [[0x25, 0x50, 0x44, 0x46, 0x2d]], |   pdf: [[0x25, 0x50]],
// @mutate supabase/functions/_shared/digitalFileCheck.ts |   return !!m && EXECUTABLE_EXT.has(m[1].toLowerCase()); |   return !!m && EXECUTABLE_EXT.has(m[1]);
// @mutate supabase/functions/_shared/digitalFileCheck.ts |   if (out.length !== expectedEntries) return "unreadable"; |   if (false) return "unreadable";
// @mutate supabase/functions/_shared/digitalFileCheck.ts |   if (e === "jpeg") return "jpg"; |   if (e === "jpeg") return null;
// @mutate supabase/functions/_shared/digitalFileCheck.ts |   if (refusedName(localName)) return localName; |   if (false) return localName;
// @mutate supabase/functions/_shared/digitalFileCheck.ts | !local.every((b, i) => b === entry.nameBytes[i])) return "unreadable"; | false) return "unreadable";
// @mutate supabase/functions/_shared/digitalFileCheck.ts |   "zip", "7z", "rar", "tar", "gz", "tgz", "bz2", "xz", "cab", "zipx", |   "cab",
import { describe, expect, it } from "vitest";
import { bytesMatchExt, cleanDownloadName, digitalExtFromName, findZipDirectory, zipCentralEntries, zipLocalHeadersProblem, zipProgramEntry, type ZipCentralEntry } from "../../supabase/functions/_shared/digitalFileCheck";

const b = (...xs: number[]) => new Uint8Array(xs);
const ascii = (s: string) => new TextEncoder().encode(s);

/** A minimal stored ZIP: one local header + data per entry, the central directory, and the EOCD. `localNames`
 *  (SHO-373) gives a local header a different name than its central-directory entry. */
function zip(names: string[], localNames: string[] = names): Uint8Array {
  const parts: number[] = [];
  const central: number[] = [];
  const u16 = (n: number) => [n & 0xff, (n >> 8) & 0xff];
  const u32 = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff];
  names.forEach((name, k) => {
    const off = parts.length;
    const nb = [...ascii(name)];
    const lb = [...ascii(localNames[k])];
    parts.push(...u32(0x04034b50), ...u16(20), 0, 0, 0, 0, 0, 0, 0, 0, ...u32(0), ...u32(1), ...u32(1), ...u16(lb.length), ...u16(0), ...lb, 0x41);
    central.push(...u32(0x02014b50), ...u16(20), ...u16(20), 0, 0, 0, 0, 0, 0, 0, 0, ...u32(0), ...u32(1), ...u32(1),
      ...u16(nb.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off), ...nb);
  });
  const cdOffset = parts.length;
  const eocd = [...u32(0x06054b50), 0, 0, 0, 0, ...u16(names.length), ...u16(names.length), ...u32(central.length), ...u32(cdOffset), 0, 0];
  return new Uint8Array([...parts, ...central, ...eocd]);
}
/** The archive as shop-digital streams it: in small pieces, so headers fall across chunk edges. */
async function* pieces(file: Uint8Array, size = 7) {
  for (let i = 0; i < file.length; i += size) yield file.subarray(i, i + size);
}
/** shop-digital's whole ZIP check: the central directory's names, then every local header against them. */
async function checkZipFully(file: Uint8Array): Promise<string | null> {
  const dir = findZipDirectory(file, file.length);
  if (!dir) return "unreadable";
  const entries = zipCentralEntries(file.subarray(dir.cdOffset, dir.cdOffset + dir.cdSize), dir.entries);
  if (entries === "unreadable") return entries;
  if (!Array.isArray(entries)) return entries.bad;
  return zipLocalHeadersProblem(entries, dir.cdOffset, pieces(file.subarray(0, dir.cdOffset)));
}
function checkZip(file: Uint8Array): string | null {
  const dir = findZipDirectory(file.subarray(Math.max(0, file.length - 65_557)), file.length);
  if (!dir) return "unreadable";
  return zipProgramEntry(file.subarray(dir.cdOffset, dir.cdOffset + dir.cdSize), dir.entries);
}

describe("digital download file check", () => {
  it("names map to the four types (jpeg is jpg); anything else is refused", () => {
    expect(digitalExtFromName("Bayou Book.PDF")).toBe("pdf");
    expect(digitalExtFromName("pages.zip")).toBe("zip");
    expect(digitalExtFromName("cover.jpeg")).toBe("jpg");
    expect(digitalExtFromName("cover.png")).toBe("png");
    for (const n of ["setup.exe", "book.pdf.exe", "noext", "a.docx", "run.sh"]) expect(digitalExtFromName(n), n).toBeNull();
  });

  it("the bytes must be the extension's signature", () => {
    expect(bytesMatchExt("pdf", ascii("%PDF-1.7\n"))).toBe(true);
    expect(bytesMatchExt("png", b(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBe(true);
    expect(bytesMatchExt("jpg", b(0xff, 0xd8, 0xff, 0xe0))).toBe(true);
    expect(bytesMatchExt("zip", b(0x50, 0x4b, 0x03, 0x04))).toBe(true);
    // A JPG renamed .pdf, and a too-short head.
    expect(bytesMatchExt("pdf", b(0xff, 0xd8, 0xff, 0xe0))).toBe(false);
    expect(bytesMatchExt("pdf", ascii("%P"))).toBe(false);
    expect(bytesMatchExt("pdf", ascii("%PD-"))).toBe(false);
  });

  it("programs match no signature (Windows MZ, Linux ELF, Mac Mach-O)", () => {
    const programs = [ascii("MZ\x90\x00"), b(0x7f, 0x45, 0x4c, 0x46), b(0xcf, 0xfa, 0xed, 0xfe), b(0xca, 0xfe, 0xba, 0xbe)];
    for (const head of programs) for (const ext of ["pdf", "zip", "png", "jpg"] as const) expect(bytesMatchExt(ext, head)).toBe(false);
  });

  it("a ZIP of pages passes; a ZIP carrying a program or script is refused by name", () => {
    expect(checkZip(zip(["page1.pdf", "art/page2.PNG", "readme.txt"]))).toBeNull();
    expect(checkZip(zip(["page1.pdf", "tools/Setup.EXE"]))).toBe("tools/Setup.EXE");
    expect(checkZip(zip(["install.sh"]))).toBe("install.sh");
    expect(checkZip(zip(["App.app/Contents/x.dylib"]))).toBe("App.app/Contents/x.dylib");
  });

  it("a malformed or truncated directory is refused, never guessed at", () => {
    const z = zip(["a.pdf", "b.pdf"]);
    const dir = findZipDirectory(z, z.length);
    expect(dir?.entries).toBe(2);
    // The directory claims one more entry than it holds.
    expect(zipProgramEntry(z.subarray(dir!.cdOffset, dir!.cdOffset + dir!.cdSize), 3)).toBe("unreadable");
    // A directory cut short.
    expect(zipProgramEntry(z.subarray(dir!.cdOffset, dir!.cdOffset + 20), 2)).toBe("unreadable");
    // No EOCD at all.
    expect(findZipDirectory(ascii("PK\x03\x04 not really a zip"), 20)).toBeNull();
  });

  it("SHO-373 a nested archive inside a ZIP is refused (its inside is never read)", () => {
    for (const inner of ["more.zip", "x/stuff.7z", "b.rar", "c.tar", "d.tar.gz", "e.tgz", "f.cab", "g.zipx"]) {
      expect(checkZip(zip(["page1.pdf", inner])), inner).toBe(inner);
    }
  });

  it("SHO-373 a local header that names another file than the central directory is refused", async () => {
    // Agreeing headers pass, read across chunk edges.
    expect(await checkZipFully(zip(["page1.pdf", "art/page2.png", "readme.txt"]))).toBeNull();
    // The central directory says .pdf, the local header (what many unzip tools use) says .exe: refused by the local name.
    expect(await checkZipFully(zip(["readme.pdf", "setup.pdf"], ["readme.pdf", "setup.exe"]))).toBe("setup.exe");
    expect(await checkZipFully(zip(["a.pdf"], ["b.zip"]))).toBe("b.zip");
    // A longer local name is read only to the central name's length, so it never matches: unreadable.
    expect(await checkZipFully(zip(["a.pdf"], ["inner.zip"]))).toBe("unreadable");
    // Any other difference (same length or not) is not read further.
    expect(await checkZipFully(zip(["a.pdf"], ["b.pdf"]))).toBe("unreadable");
    expect(await checkZipFully(zip(["a.pdf"], ["longer.pdf"]))).toBe("unreadable");
  });

  it("SHO-373 a local header outside the archive's data, or a stream cut short, is unreadable", async () => {
    const z = zip(["a.pdf", "b.pdf"]);
    const dir = findZipDirectory(z, z.length)!;
    const entries = zipCentralEntries(z.subarray(dir.cdOffset, dir.cdOffset + dir.cdSize), dir.entries) as ZipCentralEntry[];
    expect(entries.map((e) => e.name)).toEqual(["a.pdf", "b.pdf"]);
    // A central entry pointing into the directory itself.
    const moved = [entries[0], { ...entries[1], localOffset: dir.cdOffset }];
    expect(await zipLocalHeadersProblem(moved, dir.cdOffset, pieces(z.subarray(0, dir.cdOffset)))).toBe("unreadable");
    // The stream ends before the second header.
    expect(await zipLocalHeadersProblem(entries, dir.cdOffset, pieces(z.subarray(0, entries[1].localOffset + 5)))).toBe("unreadable");
    // Not a local header signature at the offset.
    const shifted = [{ ...entries[0], localOffset: 1 }];
    expect(await zipLocalHeadersProblem(shifted, dir.cdOffset, pieces(z.subarray(0, dir.cdOffset)))).toBe("unreadable");
  });

  it("the saved name keeps no path parts or control characters", () => {
    expect(cleanDownloadName("../../etc/pass\\wd.pdf", "pdf")).toBe("....etcpasswd.pdf");
    expect(cleanDownloadName("\u0000\u001f", "zip")).toBe("download.zip");
    expect(cleanDownloadName("x".repeat(300), "pdf").length).toBe(120);
  });
});
