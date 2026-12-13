// Smart Playlists: playlists of Local Files that fill themselves from rules,
// like "played at least 3 times in the last 7 days" or "liked, and not played
// in the last 60 days". The songs are worked out again whenever the playlist
// is shown, so it keeps up with your listening and your Music Folder.

import type { LocalFile } from "./types";
import { dayKey, type FilePlays } from "./stats.svelte";

export type SmartField = "artist" | "album" | "title" | "format" | "liked" | "plays" | "lastPlayed" | "added" | "length";
export type PlayPeriod = "week" | "month" | "year" | "all";
export type SmartSort = "mostPlayed" | "leastPlayed" | "recentlyPlayed" | "recentlyAdded" | "artist" | "title" | "random";

export interface SmartRule {
  field: SmartField;
  op: string;
  /** For artist, album, title and format. */
  text?: string;
  /** Times played, days, or minutes. */
  num?: number;
  /** For "Times played". */
  period?: PlayPeriod;
}

export interface SmartPlaylist {
  id: string;
  name: string;
  /** Songs must match every rule ("all") or at least one ("any"). */
  match: "all" | "any";
  rules: SmartRule[];
  sort: SmartSort;
  /** At most this many songs; 0 for no limit. */
  limit: number;
}

type ValueKind = "text" | "format" | "none" | "count" | "days" | "minutes";

/** What each rule can say, in the words the editor shows. */
export const FIELDS: Record<SmartField, { label: string; ops: [string, string][]; value: ValueKind }> = {
  artist: { label: "Artist", ops: [["is", "is"], ["isNot", "is not"], ["contains", "contains"], ["notContains", "doesn't contain"]], value: "text" },
  album: { label: "Album", ops: [["is", "is"], ["isNot", "is not"], ["contains", "contains"], ["notContains", "doesn't contain"]], value: "text" },
  title: { label: "Title", ops: [["is", "is"], ["isNot", "is not"], ["contains", "contains"], ["notContains", "doesn't contain"]], value: "text" },
  format: { label: "File type", ops: [["is", "is"], ["isNot", "is not"]], value: "format" },
  liked: { label: "Liked (♥)", ops: [["yes", "is liked"], ["no", "is not liked"]], value: "none" },
  plays: { label: "Times played", ops: [["atLeast", "at least"], ["atMost", "at most"]], value: "count" },
  lastPlayed: { label: "Last played", ops: [["within", "in the last"], ["notWithin", "not in the last"]], value: "days" },
  added: { label: "Added", ops: [["within", "in the last"], ["notWithin", "not in the last"]], value: "days" },
  length: { label: "Length", ops: [["longer", "longer than"], ["shorter", "shorter than"]], value: "minutes" },
};

export const FORMATS = ["MP3", "FLAC", "M4A", "WAV", "OGG", "OPUS"];

export const PERIODS: Record<PlayPeriod, string> = {
  week: "in the last 7 days",
  month: "in the last 30 days",
  year: "in the last year",
  all: "ever",
};

export const SORTS: Record<SmartSort, string> = {
  mostPlayed: "Most played",
  leastPlayed: "Least played",
  recentlyPlayed: "Recently played",
  recentlyAdded: "Recently added",
  artist: "Artist and album",
  title: "Title",
  random: "Random (new mix each day)",
};

/** The order in a few words, for the playlist page. */
export const SORT_SUMMARY: Record<SmartSort, string> = {
  mostPlayed: "most played first",
  leastPlayed: "least played first",
  recentlyPlayed: "last played first",
  recentlyAdded: "newest first",
  artist: "by artist and album",
  title: "by title",
  random: "random order, new each day",
};

/** A new rule for a field, with sensible starting values. */
export function newRule(field: SmartField): SmartRule {
  const f = FIELDS[field];
  const rule: SmartRule = { field, op: f.ops[0][0] };
  if (f.value === "text") rule.text = "";
  if (f.value === "format") rule.text = "FLAC";
  if (f.value === "count") {
    rule.num = 1;
    rule.period = "month";
  }
  if (f.value === "days") rule.num = 30;
  if (f.value === "minutes") rule.num = 6;
  return rule;
}

/** Ready-made Smart Playlists to start from. */
export const TEMPLATES: { name: string; about: string; make: () => Omit<SmartPlaylist, "id"> }[] = [
  {
    name: "On repeat",
    about: "Your most played songs of the last 30 days",
    make: () => ({ name: "On repeat", match: "all", rules: [{ field: "plays", op: "atLeast", num: 2, period: "month" }], sort: "mostPlayed", limit: 50 }),
  },
  {
    name: "Never played",
    about: "Songs you haven't played in Petal yet",
    make: () => ({ name: "Never played", match: "all", rules: [{ field: "plays", op: "atMost", num: 0, period: "all" }], sort: "recentlyAdded", limit: 0 }),
  },
  {
    name: "Recently added",
    about: "Songs that came into your Music Folder in the last 30 days",
    make: () => ({ name: "Recently added", match: "all", rules: [{ field: "added", op: "within", num: 30 }], sort: "recentlyAdded", limit: 0 }),
  },
  {
    name: "Forgotten favourites",
    about: "Liked songs you haven't played in the last 60 days",
    make: () => ({ name: "Forgotten favourites", match: "all", rules: [{ field: "liked", op: "yes" }, { field: "lastPlayed", op: "notWithin", num: 60 }], sort: "random", limit: 0 }),
  },
  {
    name: "Best quality",
    about: "Your lossless FLAC and WAV files",
    make: () => ({ name: "Best quality", match: "any", rules: [{ field: "format", op: "is", text: "FLAC" }, { field: "format", op: "is", text: "WAV" }], sort: "artist", limit: 0 }),
  },
];

/** The rule in words, e.g. "Times played at least 3 in the last 7 days". */
export function describeRule(r: SmartRule): string {
  const f = FIELDS[r.field];
  const op = f.ops.find(([id]) => id === r.op)?.[1] ?? "";
  const n = r.num ?? 0;
  switch (f.value) {
    case "text":
      return `${f.label} ${op} "${r.text ?? ""}"`;
    case "format":
      return `${f.label} ${op} ${r.text ?? ""}`;
    case "none":
      return `${op[0].toUpperCase()}${op.slice(1)}`;
    case "count":
      return `Played ${op} ${n} ${n === 1 ? "time" : "times"} ${PERIODS[r.period ?? "all"]}`;
    case "days":
      return `${f.label} ${op} ${n} ${n === 1 ? "day" : "days"}`;
    case "minutes":
      return `${f.label} ${op} ${n} ${n === 1 ? "minute" : "minutes"}`;
  }
}

/** Everything needed to check the rules, besides the songs. */
export interface SmartContext {
  liked: Set<string>;
  plays: Map<string, FilePlays>;
  now: Date;
}

const NO_PLAYS: FilePlays = { week: 0, month: 0, year: 0, all: 0, last: "" };
const lower = (s: string | undefined) => (s ?? "").trim().toLocaleLowerCase();

/** The day key `days` days back, counting today as the first. */
function daysBack(now: Date, days: number) {
  const d = new Date(now);
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() - (Math.max(1, days) - 1));
  return dayKey(d);
}

function matches(r: SmartRule, f: LocalFile, ctx: SmartContext): boolean {
  const n = r.num ?? 0;
  switch (r.field) {
    case "artist":
    case "album":
    case "title": {
      const have = lower(f[r.field]);
      const want = lower(r.text);
      if (r.op === "is") return have === want;
      if (r.op === "isNot") return have !== want;
      if (r.op === "contains") return have.includes(want);
      return !have.includes(want);
    }
    case "format": {
      const same = f.format.toUpperCase() === (r.text ?? "").toUpperCase();
      return r.op === "is" ? same : !same;
    }
    case "liked":
      return ctx.liked.has(f.path) === (r.op === "yes");
    case "plays": {
      const p = (ctx.plays.get(f.path) ?? NO_PLAYS)[r.period ?? "all"];
      return r.op === "atLeast" ? p >= n : p <= n;
    }
    case "lastPlayed": {
      const last = ctx.plays.get(f.path)?.last ?? "";
      const recent = last !== "" && last >= daysBack(ctx.now, n);
      return r.op === "within" ? recent : !recent;
    }
    case "added": {
      // Unknown arrival times match neither way.
      if (!f.added) return false;
      const recent = f.added * 1000 >= ctx.now.getTime() - n * 86_400_000;
      return r.op === "within" ? recent : !recent;
    }
    case "length": {
      const secs = n * 60;
      return r.op === "longer" ? f.durationSecs > secs : f.durationSecs < secs;
    }
  }
}

/** A quick, repeatable number from text, for the day's random order. */
function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

const byName = new Intl.Collator(undefined, { sensitivity: "base", numeric: true }).compare;

/** The songs a Smart Playlist holds right now, in its order. */
export function smartFiles(pl: SmartPlaylist, files: LocalFile[], ctx: SmartContext): LocalFile[] {
  const rules = pl.rules;
  let out = rules.length === 0 ? [...files] : files.filter((f) => (pl.match === "all" ? rules.every((r) => matches(r, f, ctx)) : rules.some((r) => matches(r, f, ctx))));
  const plays = (f: LocalFile) => ctx.plays.get(f.path) ?? NO_PLAYS;
  const byTrack = (a: LocalFile, b: LocalFile) =>
    byName(a.artist, b.artist) || byName(a.album, b.album) || (a.trackNumber ?? 0) - (b.trackNumber ?? 0) || byName(a.title, b.title);
  // Which play count "most played" goes by: the time the rules ask about, if any.
  const period = rules.find((r) => r.field === "plays")?.period ?? "all";
  switch (pl.sort) {
    case "mostPlayed":
      out.sort((a, b) => plays(b)[period] - plays(a)[period] || plays(b).all - plays(a).all || byTrack(a, b));
      break;
    case "leastPlayed":
      out.sort((a, b) => plays(a)[period] - plays(b)[period] || plays(a).all - plays(b).all || byTrack(a, b));
      break;
    case "recentlyPlayed":
      out.sort((a, b) => (plays(b).last > plays(a).last ? 1 : plays(b).last < plays(a).last ? -1 : 0) || byTrack(a, b));
      break;
    case "recentlyAdded":
      out.sort((a, b) => (b.added ?? 0) - (a.added ?? 0) || byTrack(a, b));
      break;
    case "artist":
      out.sort(byTrack);
      break;
    case "title":
      out.sort((a, b) => byName(a.title, b.title) || byTrack(a, b));
      break;
    case "random": {
      const seed = pl.id + dayKey(ctx.now);
      const keys = new Map(out.map((f) => [f.path, hash(seed + f.path)]));
      out.sort((a, b) => keys.get(a.path)! - keys.get(b.path)!);
      break;
    }
  }
  if (pl.limit > 0) out = out.slice(0, pl.limit);
  return out;
}

/** Smart Playlists from disk, with anything broken fixed or left out. */
export function cleanSmartPlaylists(loaded: unknown): SmartPlaylist[] {
  if (!Array.isArray(loaded)) return [];
  const out: SmartPlaylist[] = [];
  for (const p of loaded) {
    if (!p || typeof p !== "object" || typeof p.id !== "string") continue;
    const rules: SmartRule[] = [];
    for (const r of Array.isArray(p.rules) ? p.rules : []) {
      if (!r || !(r.field in FIELDS)) continue;
      const f = FIELDS[r.field as SmartField];
      const rule = newRule(r.field);
      if (f.ops.some(([id]) => id === r.op)) rule.op = r.op;
      if (rule.text !== undefined && typeof r.text === "string") rule.text = f.value === "format" ? (FORMATS.includes(r.text.toUpperCase()) ? r.text.toUpperCase() : rule.text) : r.text;
      if (rule.num !== undefined && typeof r.num === "number" && Number.isFinite(r.num)) rule.num = Math.max(0, Math.min(100000, Math.round(r.num)));
      if (rule.period !== undefined && r.period in PERIODS) rule.period = r.period;
      rules.push(rule);
    }
    out.push({
      id: p.id,
      name: typeof p.name === "string" && p.name.trim() ? p.name : "Smart playlist",
      match: p.match === "any" ? "any" : "all",
      rules,
      sort: p.sort in SORTS ? p.sort : "artist",
      limit: typeof p.limit === "number" && p.limit > 0 ? Math.min(10000, Math.round(p.limit)) : 0,
    });
  }
  return out;
}
