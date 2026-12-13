// Find Duplicates: the same song saved more than once in the Music Folder.
// Two files count as the same song when their title and artist match
// (ignoring capitals, spaces and punctuation) and their lengths are
// within a few seconds of each other (so a live or extended version with
// the same name isn't counted).

import type { LocalFile } from "./types";

export interface DuplicateGroup {
  /** Stays the same while the files do, so "Not duplicates" is remembered. */
  key: string;
  title: string;
  artist: string;
  files: LocalFile[];
}

const MAX_LENGTH_GAP_SECS = 3;

function plain(text: string) {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function findDuplicates(files: LocalFile[]): DuplicateGroup[] {
  const byName = new Map<string, LocalFile[]>();
  for (const f of files) {
    const name = `${plain(f.title)}\u001f${plain(f.artist)}`;
    if (!plain(f.title)) continue;
    const list = byName.get(name);
    if (list) list.push(f);
    else byName.set(name, [f]);
  }
  const groups: DuplicateGroup[] = [];
  for (const list of byName.values()) {
    if (list.length < 2) continue;
    // Within the same name, files of about the same length go together.
    const sorted = [...list].sort((a, b) => a.durationSecs - b.durationSecs);
    let run: LocalFile[] = [sorted[0]];
    const flush = () => {
      if (run.length >= 2) {
        const paths = run.map((f) => f.path).sort();
        const files = [...run].sort((a, b) => a.path.localeCompare(b.path));
        // Named the way most copies spell it.
        const counts = new Map<string, number>();
        for (const f of files) counts.set(`${f.title}\u001f${f.artist}`, (counts.get(`${f.title}\u001f${f.artist}`) ?? 0) + 1);
        const name = files.reduce((best, f) => ((counts.get(`${f.title}\u001f${f.artist}`) ?? 0) > (counts.get(`${best.title}\u001f${best.artist}`) ?? 0) ? f : best), files[0]);
        groups.push({ key: paths.join("\n"), title: name.title, artist: name.artist, files });
      }
    };
    for (const f of sorted.slice(1)) {
      if (f.durationSecs - run[run.length - 1].durationSecs <= MAX_LENGTH_GAP_SECS) run.push(f);
      else {
        flush();
        run = [f];
      }
    }
    flush();
  }
  return groups.sort((a, b) => a.artist.localeCompare(b.artist) || a.title.localeCompare(b.title));
}
