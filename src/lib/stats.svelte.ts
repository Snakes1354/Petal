// Listening Stats: how long you listen each day, and which songs, artists
// and albums you play most. Counts My Files and Spotify songs played
// through Petal. Kept only on this PC (stats.json), never sent anywhere.

import { invoke } from "@tauri-apps/api/core";
import { untrack } from "svelte";
import { controls } from "./controls.svelte";

/** A song's details, kept so the Stats page can show it even after it's gone from the library. */
export interface SongInfo {
  /** Title, artist, album. */
  t: string;
  a: string;
  al: string;
  /** Local File path (for its cover), or a Spotify cover picture address. */
  p?: string;
  img?: string;
}

/** Per day ("2026-12-12"), per song: [plays, seconds listened]. */
type Days = Record<string, Record<string, [number, number]>>;

export interface StatsFile {
  v: 1;
  songs: Record<string, SongInfo>;
  days: Days;
}

export type Range = "week" | "month" | "all";

/** One song's plays over different spans of time, and the last day it was played ("" if never). */
export interface FilePlays {
  week: number;
  month: number;
  year: number;
  all: number;
  last: string;
}

export interface Bar {
  /** Short label under the bar, e.g. "Mon" or "7" or "Dec". */
  label: string;
  /** Full label for the tooltip and table, e.g. "Monday 7 December". */
  long: string;
  secs: number;
}

export interface Ranked {
  key: string;
  name: string;
  sub: string;
  plays: number;
  secs: number;
  path?: string;
  img?: string;
}

/** A song counts as played after this much listening (or half of it, for short songs). */
export const PLAY_AFTER_SECS = 30;

export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** "2 h 5 min", "12 min", "40 sec" */
export function formatListening(secs: number): string {
  const s = Math.round(secs);
  if (s < 60) return `${s} sec`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${h} h ${rest} min` : `${h} h`;
}

class Stats {
  file = $state.raw<StatsFile>({ v: 1, songs: {}, days: {} });
  /** Goes up after each change, so the Stats page can update. */
  version = $state(0);
  loaded = false;

  private current: { key: string; secs: number; counted: boolean; lastPos: number } | null = null;
  private lastTick = 0;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  async load() {
    const raw = await invoke<StatsFile | null>("load_json", { name: "stats" }).catch(() => null);
    if (raw && typeof raw === "object" && raw.songs && raw.days) this.file = { v: 1, songs: raw.songs, days: raw.days };
    this.loaded = true;
  }

  /** Checks every 2 seconds whether music is playing and adds up the time. */
  start() {
    this.lastTick = Date.now();
    setInterval(() => this.tick(), 2000);
  }

  private tick() {
    const nowMs = Date.now();
    // A long gap (PC asleep) doesn't count as listening.
    const dt = Math.min(5, (nowMs - this.lastTick) / 1000);
    this.lastTick = nowMs;
    const n = controls.now;
    if (!this.loaded || !n || !n.playing || !n.title) return;
    const key = n.source === "local" ? `f:${n.coverPath}` : `s:${n.title}\u001f${n.artist}`;
    // A new song, or the same one started again (Repeat), is a new listen.
    if (!this.current || this.current.key !== key || n.position < this.current.lastPos - 5) {
      this.current = { key, secs: 0, counted: false, lastPos: n.position };
    }
    const c = this.current;
    c.lastPos = n.position;
    c.secs += dt;

    const f = this.file;
    const today = dayKey(new Date());
    const day = (f.days[today] ??= {});
    const entry = (day[key] ??= [0, 0]);
    entry[1] = Math.round((entry[1] + dt) * 10) / 10;
    const needed = n.duration > 0 ? Math.min(PLAY_AFTER_SECS, n.duration / 2) : PLAY_AFTER_SECS;
    if (!c.counted && c.secs >= needed) {
      c.counted = true;
      entry[0] += 1;
    }
    const img = n.bigCoverUrl ?? n.coverUrl;
    f.songs[key] = { t: n.title, a: n.artist, al: n.album, ...(n.source === "local" && n.coverPath ? { p: n.coverPath } : {}), ...(img?.startsWith("https://") ? { img } : {}) };
    this.version++;
    this.saveSoon();
  }

  private saveSoon() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => this.saveNow(), 30_000);
  }

  saveNow() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    if (!this.loaded) return;
    invoke("save_json", { name: "stats", value: this.file }).catch(() => {});
  }

  clear() {
    this.file = { v: 1, songs: {}, days: {} };
    this.current = null;
    this.version++;
    this.saveNow();
  }

  /** The days in a range, newest last ("all" covers every day with listening). */
  private daysIn(range: Range): string[] {
    if (range === "all") return Object.keys(this.file.days).sort();
    const count = range === "week" ? 7 : 30;
    const out: string[] = [];
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() - (count - 1));
    for (let i = 0; i < count; i++) {
      out.push(dayKey(d));
      d.setDate(d.getDate() + 1);
    }
    return out;
  }

  summary(range: Range) {
    this.version;
    const days = this.daysIn(range);
    return { ...this.totals(days), bars: this.bars(range, days) };
  }

  private perFileCache: { version: number; today: string; map: Map<string, FilePlays> } | null = null;

  /**
   * For Smart Playlists: each song from My Files (by path) with its plays in
   * the last 7, 30 and 365 days and in all, and the last day it was played.
   * Not live: it doesn't make a page update every time a second of music is
   * counted. Pages that use it refresh it now and then themselves.
   */
  perFile(): Map<string, FilePlays> {
    const v = untrack(() => this.version);
    const today = dayKey(new Date());
    if (this.perFileCache && this.perFileCache.version === v && this.perFileCache.today === today) return this.perFileCache.map;
    const since = (days: number) => {
      const d = new Date();
      d.setHours(12, 0, 0, 0);
      d.setDate(d.getDate() - (days - 1));
      return dayKey(d);
    };
    const week = since(7);
    const month = since(30);
    const year = since(365);
    const map = new Map<string, FilePlays>();
    for (const [day, songs] of Object.entries(this.file.days)) {
      for (const [key, [plays, secs]] of Object.entries(songs)) {
        if (!key.startsWith("f:") || (plays < 1 && secs < 1)) continue;
        const path = key.slice(2);
        const r = map.get(path) ?? { week: 0, month: 0, year: 0, all: 0, last: "" };
        r.all += plays;
        if (day >= year) r.year += plays;
        if (day >= month) r.month += plays;
        if (day >= week) r.week += plays;
        if (day > r.last) r.last = day;
        map.set(path, r);
      }
    }
    this.perFileCache = { version: v, today, map };
    return map;
  }

  /** Years with any listening, newest first. */
  years(): number[] {
    this.version;
    return [...new Set(Object.keys(this.file.days).map((d) => Number(d.slice(0, 4))))].sort((a, b) => b - a);
  }

  /** Everything Petal Wrapped shows for one year. */
  wrapped(year: number) {
    this.version;
    const days = Object.keys(this.file.days)
      .filter((d) => d.startsWith(`${year}-`))
      .sort();
    const t = this.totals(days, 5);
    const dayTotal = (d: string) => Object.values(this.file.days[d] ?? {}).reduce((n, [, s]) => n + s, 0);
    let busiestDay: { date: Date; secs: number } | null = null;
    const months = Array.from({ length: 12 }, () => 0);
    for (const d of days) {
      const secs = dayTotal(d);
      months[Number(d.slice(5, 7)) - 1] += secs;
      if (!busiestDay || secs > busiestDay.secs) busiestDay = { date: new Date(`${d}T12:00:00`), secs };
    }
    const bestMonth = months.reduce((best, s, i) => (s > months[best] ? i : best), 0);
    const artistCount = new Set(t.allSongs.map((s) => this.file.songs[s.key]?.a.toLowerCase())).size;
    return {
      year,
      ...t,
      activeDays: days.filter((d) => dayTotal(d) >= 1).length,
      busiestDay,
      months,
      bestMonth: months[bestMonth] > 0 ? bestMonth : null,
      artistCount,
    };
  }

  private totals(days: string[], top = 10) {
    const f = this.file;
    let secs = 0;
    let plays = 0;
    const songs = new Map<string, Ranked>();
    for (const day of days) {
      for (const [key, [p, s]] of Object.entries(f.days[day] ?? {})) {
        secs += s;
        plays += p;
        const info = f.songs[key];
        if (!info) continue;
        const r = songs.get(key) ?? { key, name: info.t, sub: info.a, plays: 0, secs: 0, path: info.p, img: info.img };
        r.plays += p;
        r.secs += s;
        songs.set(key, r);
      }
    }
    const artists = new Map<string, Ranked>();
    const albums = new Map<string, Ranked>();
    for (const s of songs.values()) {
      const info = f.songs[s.key];
      const ak = info.a.toLowerCase();
      const a = artists.get(ak) ?? { key: ak, name: info.a, sub: "", plays: 0, secs: 0, path: info.p, img: info.img };
      a.plays += s.plays;
      a.secs += s.secs;
      artists.set(ak, a);
      if (info.al) {
        const bk = `${ak}\u001f${info.al.toLowerCase()}`;
        const b = albums.get(bk) ?? { key: bk, name: info.al, sub: info.a, plays: 0, secs: 0, path: info.p, img: info.img };
        b.plays += s.plays;
        b.secs += s.secs;
        albums.set(bk, b);
      }
    }
    const bySecs = (a: Ranked, b: Ranked) => b.secs - a.secs || b.plays - a.plays;
    const byPlays = (a: Ranked, b: Ranked) => b.plays - a.plays || b.secs - a.secs;
    const allSongs = [...songs.values()].filter((s) => s.secs >= 1);
    return {
      secs,
      plays,
      songCount: allSongs.length,
      allSongs,
      topSongs: [...songs.values()].sort(byPlays).slice(0, top),
      topArtists: [...artists.values()].sort(bySecs).slice(0, 5),
      topAlbums: [...albums.values()].sort(bySecs).slice(0, 5),
    };
  }

  /** Listening time per day (last 7 or 30 days), or per month (all time, up to 24 months). */
  private bars(range: Range, days: string[]): Bar[] {
    const total = (day: string) => Object.values(this.file.days[day] ?? {}).reduce((t, [, s]) => t + s, 0);
    const date = (k: string) => new Date(`${k}T12:00:00`);
    if (range !== "all") {
      return days.map((k) => {
        const d = date(k);
        return {
          label: range === "week" ? d.toLocaleDateString(undefined, { weekday: "short" }) : String(d.getDate()),
          long: d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }),
          secs: total(k),
        };
      });
    }
    const months = new Map<string, number>();
    for (const k of days) months.set(k.slice(0, 7), (months.get(k.slice(0, 7)) ?? 0) + total(k));
    if (!months.size) return [];
    // Every month from the first one with listening to this one, empty ones included.
    const out: Bar[] = [];
    const first = [...months.keys()].sort()[0];
    const d = new Date(`${first}-01T12:00:00`);
    const end = dayKey(new Date()).slice(0, 7);
    for (;;) {
      const k = dayKey(d).slice(0, 7);
      out.push({
        label: d.toLocaleDateString(undefined, { month: "short" }),
        long: d.toLocaleDateString(undefined, { month: "long", year: "numeric" }),
        secs: months.get(k) ?? 0,
      });
      if (k >= end) break;
      d.setMonth(d.getMonth() + 1);
    }
    return out.slice(-24);
  }
}

export const stats = new Stats();
