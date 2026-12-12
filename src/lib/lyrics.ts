// Reads lyrics text. Synced lyrics (the ".lrc" format) have a time in
// front of each line, like "[01:23.45]Some words", so the line being sung
// can be lit up; anything else is shown as plain text.

import { invoke } from "@tauri-apps/api/core";

export interface LyricLine {
  /** Seconds into the song, or null for plain lyrics. */
  time: number | null;
  text: string;
}

export interface Lyrics {
  synced: boolean;
  lines: LyricLine[];
}

export function parseLyrics(text: string): Lyrics {
  const timed: LyricLine[] = [];
  let offset = 0;
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    const off = /^\[offset:\s*([+-]?\d+)\s*\]$/i.exec(line);
    if (off) {
      offset = Number(off[1]) / 1000;
      continue;
    }
    // Details like [ar:Artist] or [ti:Title] aren't lyrics.
    if (/^\[[a-z]+:.*\]$/i.test(line)) continue;
    const times: number[] = [];
    let rest = line;
    let m: RegExpExecArray | null;
    // A line can have several times in front ("[00:12.00][01:30.00]Chorus").
    while ((m = /^\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/.exec(rest))) {
      times.push(Number(m[1]) * 60 + Number(m[2].replace(":", ".")));
      rest = rest.slice(m[0].length);
    }
    // Word-by-word timings ("<00:12.30>") are dropped; whole lines are lit up.
    rest = rest.replace(/<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g, "").trim();
    for (const t of times) timed.push({ time: Math.max(0, t - offset), text: rest });
  }
  if (timed.length >= 2) {
    timed.sort((a, b) => (a.time ?? 0) - (b.time ?? 0));
    return { synced: true, lines: timed };
  }
  // Plain text: trim blank lines at the start and end.
  const lines = text.replace(/\r\n?/g, "\n").split("\n").map((l) => l.trimEnd());
  while (lines.length && !lines[0].trim()) lines.shift();
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  return { synced: false, lines: lines.map((t) => ({ time: null, text: t })) };
}

/** The line being sung at `secs`, or -1 before the first line. */
export function currentLine(lyrics: Lyrics, secs: number): number {
  if (!lyrics.synced) return -1;
  let lo = 0;
  let hi = lyrics.lines.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if ((lyrics.lines[mid].time ?? 0) <= secs) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

const cache = new Map<string, Lyrics | null>();

/** Lyrics for a Local File (from a .lrc file beside it, or inside it), remembered for the last few songs. */
export async function lyricsFor(path: string): Promise<Lyrics | null> {
  if (cache.has(path)) return cache.get(path)!;
  const text = await invoke<string | null>("song_lyrics", { path }).catch(() => null);
  const lyrics = text ? parseLyrics(text) : null;
  cache.set(path, lyrics && lyrics.lines.length ? lyrics : null);
  if (cache.size > 20) cache.delete(cache.keys().next().value!);
  return cache.get(path)!;
}
