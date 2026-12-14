// Sorting and filtering a song list (the bar above every list of songs).
import type { LocalFile } from "./types";
import type { FilePlays } from "./stats.svelte";

export type SongSortBy = "custom" | "title" | "artist" | "album" | "time" | "plays" | "added";

export interface SongSort {
  by: SongSortBy;
  /** Biggest / newest / Z first. */
  desc: boolean;
}

export const SONG_SORTS: { id: SongSortBy; label: string; /** Which way a new pick starts. */ desc: boolean }[] = [
  { id: "custom", label: "Custom order", desc: false },
  { id: "title", label: "Title", desc: false },
  { id: "artist", label: "Artist", desc: false },
  { id: "album", label: "Album", desc: false },
  { id: "time", label: "Length", desc: false },
  { id: "plays", label: "Most played", desc: true },
  { id: "added", label: "Recently added", desc: true },
];

export const CUSTOM_SORT: SongSort = { by: "custom", desc: false };

const byName = new Intl.Collator(undefined, { sensitivity: "base", numeric: true }).compare;

/** Keeps only sorts this version knows, so an odd saved file can't break a list. */
export function cleanSort(v: unknown): SongSort | null {
  if (!v || typeof v !== "object") return null;
  const { by, desc } = v as Record<string, unknown>;
  if (!SONG_SORTS.some((s) => s.id === by)) return null;
  return { by: by as SongSortBy, desc: desc === true };
}

export function cleanSorts(v: unknown): Record<string, SongSort> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const out: Record<string, SongSort> = {};
  for (const [k, s] of Object.entries(v)) {
    const c = cleanSort(s);
    if (c && (c.by !== "custom" || c.desc)) out[k] = c;
  }
  return out;
}

/**
 * The songs in the chosen order. "custom" keeps the list's own order (a
 * playlist's order, or album track order). Ties keep their original order.
 */
export function sortSongs(files: LocalFile[], sort: SongSort, plays: () => Map<string, FilePlays>): LocalFile[] {
  if (sort.by === "custom") return sort.desc ? [...files].reverse() : files;
  const dir = sort.desc ? -1 : 1;
  let cmp: (a: LocalFile, b: LocalFile) => number;
  switch (sort.by) {
    case "title":
      cmp = (a, b) => byName(a.title, b.title);
      break;
    case "artist":
      cmp = (a, b) => byName(a.artist, b.artist) || byName(a.album, b.album) || (a.trackNumber ?? 0) - (b.trackNumber ?? 0);
      break;
    case "album":
      cmp = (a, b) => byName(a.album, b.album) || (a.trackNumber ?? 0) - (b.trackNumber ?? 0);
      break;
    case "time":
      cmp = (a, b) => a.durationSecs - b.durationSecs;
      break;
    case "plays": {
      const m = plays();
      cmp = (a, b) => (m.get(a.path)?.all ?? 0) - (m.get(b.path)?.all ?? 0);
      break;
    }
    case "added":
      cmp = (a, b) => (a.added || a.modified) - (b.added || b.modified);
      break;
  }
  return files
    .map((f, i) => ({ f, i }))
    .sort((a, b) => dir * cmp(a.f, b.f) || a.i - b.i)
    .map((x) => x.f);
}

/** Short name for a file type, e.g. "MP3". */
export function formatLabel(format: string): string {
  return (format || "?").toUpperCase();
}
