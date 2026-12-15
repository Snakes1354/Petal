// App-wide state: settings, saved lists, the Local File library and the
// current view. Saved to disk through the Rust `save_json` command.

import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { audioDir } from "@tauri-apps/api/path";
import {
  CARD_SIZES,
  FONTS,
  ROUNDNESS,
  SPEEDS,
  RESUME_AFTER,
  THEMES,
  DEFAULT_DATA,
  DEFAULT_SESSION,
  DEFAULT_SETTINGS,
  type LocalFile,
  type SavedData,
  type Session,
  type Settings,
  type View,
} from "./types";
import { EQ_PRESETS } from "./audiograph";
import { cleanSmartPlaylists, type SmartPlaylist } from "./smart";
import { cleanSorts, type SongSort } from "./songSort";

/** Fills in any setting missing from an older saved file. */
function withDefaults<T extends object>(defaults: T, loaded: unknown): T {
  if (!loaded || typeof loaded !== "object") return structuredClone(defaults);
  const merged = { ...structuredClone(defaults), ...(loaded as object) } as T;
  return merged;
}

/** Compares names the way people expect ("Track 2" before "Track 10"). */
const byName = new Intl.Collator(undefined, { sensitivity: "base", numeric: true }).compare;

function debounce(fn: () => void, ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return () => {
    clearTimeout(timer);
    timer = setTimeout(fn, ms);
  };
}

/**
 * Settings from disk or a setup file, with anything missing or out of
 * range replaced by the default, so an old or hand-edited file can't break Petal.
 */
export function cleanSettings(loaded: unknown): Settings {
  const d = DEFAULT_SETTINGS;
  const s = withDefaults(d, loaded);
  const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
  s.shortcuts = { ...d.shortcuts, ...obj(s.shortcuts) };
  s.customColours = { ...d.customColours, ...obj(s.customColours) };
  s.playerButtons = { ...d.playerButtons, ...obj(s.playerButtons) };
  s.songColumns = { ...d.songColumns, ...obj(s.songColumns) };
  s.homeSections = withAll(d.homeSections, s.homeSections);
  s.sidebarItems = withAll(d.sidebarItems, s.sidebarItems);
  const num = (v: unknown, lo: number, hi: number, fallback: number) =>
    typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
  s.scale = num(s.scale, 0.8, 1.25, d.scale);
  s.volumeStep = num(s.volumeStep, 0.01, 0.25, d.volumeStep);
  s.backgroundBlur = num(s.backgroundBlur, 0, 40, d.backgroundBlur);
  s.glassFrost = num(s.glassFrost, 0, 40, d.glassFrost);
  s.backgroundDim = num(s.backgroundDim, 0, 0.9, d.backgroundDim);
  // The speed is always one of the choices offered (the nearest one).
  const speed = num(s.speed, 0.5, 2, d.speed);
  s.speed = SPEEDS.reduce<number>((best, r) => (Math.abs(r - speed) < Math.abs(best - speed) ? r : best), 1);
  s.crossfadeSecs = Math.round(num(s.crossfadeSecs, 0, 12, d.crossfadeSecs));
  s.eqGains = Array.from({ length: 5 }, (_, i) => Math.round(num(Array.isArray(s.eqGains) ? s.eqGains[i] : 0, -12, 12, 0)));
  if (typeof s.eqPreset !== "string" || (s.eqPreset !== "custom" && !(s.eqPreset in EQ_PRESETS))) s.eqPreset = "custom";
  const oneOf = <T,>(v: T, allowed: readonly T[], fallback: T) => (allowed.includes(v) ? v : fallback);
  s.resumeLongerThan = oneOf<number>(s.resumeLongerThan, RESUME_AFTER, d.resumeLongerThan);
  s.spotifyPlan = oneOf(s.spotifyPlan, ["premium", "free"] as const, d.spotifyPlan);
  s.miniSize = oneOf(s.miniSize, ["small", "large"] as const, d.miniSize);
  s.theme = oneOf(s.theme, THEMES.map((t) => t.id), d.theme);
  s.font = oneOf(s.font, FONTS.map((f) => f.id), d.font);
  s.roundness = oneOf(s.roundness, Object.keys(ROUNDNESS) as Settings["roundness"][], d.roundness);
  s.cardSize = oneOf(s.cardSize, Object.keys(CARD_SIZES) as Settings["cardSize"][], d.cardSize);
  s.nowPlayingBackground = oneOf(s.nowPlayingBackground, ["cover", "accent", "plain"] as const, d.nowPlayingBackground);
  s.sidebarSide = oneOf(s.sidebarSide, ["left", "right"] as const, d.sidebarSide);
  s.playerBarAt = oneOf(s.playerBarAt, ["bottom", "top"] as const, d.playerBarAt);
  s.nowPlayingLayout = oneOf(s.nowPlayingLayout, ["side", "centered", "cover"] as const, d.nowPlayingLayout);
  s.startPage = oneOf(s.startPage, ["last", "home", "spotify", "files"] as const, d.startPage);
  const colour = (v: unknown, fallback: string) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : fallback);
  s.accent = colour(s.accent, d.accent);
  s.glassColour = colour(s.glassColour, d.glassColour);
  for (const k of Object.keys(d.customColours) as (keyof Settings["customColours"])[]) {
    s.customColours[k] = colour(s.customColours[k], d.customColours[k]);
  }
  for (const k of ["compact", "effects", "glass", "sidebarCollapsed", "doubleClickToPlay", "showNextUp", "gapless", "showLyrics", "lyricsOnline", "eqOn", "showVisualizer", "showGreeting", "closeToTray", "checkForUpdates", "autoInstallUpdates", "findCoversOnline", "watchFolder", "discordStatus", "autoRest", "hideSpotifyApp"] as const) {
    if (typeof s[k] !== "boolean") s[k] = d[k];
  }
  s.restGames = cleanGames(s.restGames);
  s.discordAppId = typeof s.discordAppId === "string" ? s.discordAppId.replace(/\D/g, "").slice(0, 25) : "";
  if (typeof s.greetingName !== "string") s.greetingName = "";
  s.greetingName = s.greetingName.slice(0, 40);
  return s;
}

/** Game program names: just the file name, lowercase, no repeats, at most 100. */
export function cleanGames(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const out: string[] = [];
  for (const g of list) {
    if (typeof g !== "string") continue;
    const name = programName(g);
    if (name && name.length < 260 && !out.includes(name)) out.push(name);
  }
  return out.slice(0, 100);
}

/** "C:\\Games\\Thing\\Game.exe" → "game.exe" */
export function programName(path: string): string {
  return (path.split(/[\\/]/).pop() ?? "").trim().toLowerCase();
}

/**
 * A saved list of items (Home sections, sidebar items) in the user's order,
 * keeping only known items and adding any that are newer than the save.
 */
function withAll<T extends { id: string; visible: boolean }>(defaults: T[], saved: unknown): T[] {
  const list = Array.isArray(saved) ? saved : [];
  const out: T[] = [];
  for (const item of list) {
    const known = defaults.find((x) => x.id === item?.id);
    if (known && !out.some((x) => x.id === known.id)) out.push({ ...known, visible: item.visible !== false });
  }
  for (const x of defaults) if (!out.some((o) => o.id === x.id)) out.push({ ...x });
  return out;
}

/** The page Petal opens on, as chosen in Settings. */
function startView(start: Settings["startPage"], last: View): View {
  if (start === "home") return { kind: "home" };
  if (start === "spotify") return { kind: "spotify" };
  if (start === "files") return { kind: "files", list: "songs" };
  return last;
}

export interface Album {
  name: string;
  artist: string;
  /** A file from the album, used to show its Cover Art. */
  coverPath: string;
  paths: string[];
}

class AppState {
  settings = $state<Settings>(structuredClone(DEFAULT_SETTINGS));
  data = $state<SavedData>(structuredClone(DEFAULT_DATA));
  view = $state<View>({ kind: "home" });
  nowPlayingOpen = $state(false);
  /** The Local File whose details are being edited, if any. */
  editingPath = $state<string | null>(null);
  /** The Smart Playlist editor: open for a new one (id null) or to change one. */
  smartEditor = $state<{ id: string | null } | null>(null);
  /** A short message shown for a few seconds at the bottom of the window. */
  toast = $state<string | null>(null);
  private toastTimer: ReturnType<typeof setTimeout> | undefined;
  showToast(text: string, ms = 5000) {
    this.toast = text;
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => (this.toast = null), ms);
  }
  mini = $state(false);
  resting = $state(false);
  ready = $state(false);

  /** Replaced as a whole after each scan, never changed in place (lighter on big libraries). */
  files = $state.raw<LocalFile[]>([]);
  /** Goes up when covers were found online, so cover pictures load again. */
  coverVersion = $state(0);
  scanning = $state(false);
  scanError = $state<string | null>(null);

  byPath = $derived(new Map(this.files.map((f) => [f.path, f])));

  /** Every Local File by artist, album and track; sorted once per scan. */
  sortedFiles = $derived(
    [...this.files].sort(
      (a, b) => byName(a.artist, b.artist) || byName(a.album, b.album) || (a.trackNumber ?? 0) - (b.trackNumber ?? 0),
    ),
  );

  albums = $derived.by(() => {
    const map = new Map<string, Album>();
    for (const f of this.files) {
      const key = `${f.album}\u0000${f.artist}`;
      let a = map.get(key);
      if (!a) {
        a = { name: f.album, artist: f.artist, coverPath: f.path, paths: [] };
        map.set(key, a);
      }
      a.paths.push(f.path);
    }
    return [...map.values()].sort((a, b) => byName(a.name, b.name));
  });

  artists = $derived.by(() => {
    const map = new Map<string, { name: string; coverPath: string; count: number }>();
    for (const f of this.files) {
      const a = map.get(f.artist);
      if (a) a.count++;
      else map.set(f.artist, { name: f.artist, coverPath: f.path, count: 1 });
    }
    return [...map.values()].sort((a, b) => byName(a.name, b.name));
  });

  likedSet = $derived(new Set(this.data.likedFiles));

  private saveSettingsSoon = debounce(() => {
    invoke("save_json", { name: "settings", value: $state.snapshot(this.settings) });
  }, 400);
  private saveDataSoon = debounce(() => {
    invoke("save_json", { name: "data", value: $state.snapshot(this.data) });
  }, 400);

  async load(): Promise<Session> {
    const [s, d, sess, q] = await Promise.all([
      invoke("load_json", { name: "settings" }),
      invoke("load_json", { name: "data" }),
      invoke("load_json", { name: "session" }),
      invoke<{ queue?: unknown } | null>("load_json", { name: "queue" }),
    ]);
    this.settings = cleanSettings(s);
    this.data = withDefaults(DEFAULT_DATA, d);
    this.data.smartPlaylists = cleanSmartPlaylists(this.data.smartPlaylists);
    const r = this.data.resumeAt;
    this.data.resumeAt = r && typeof r === "object" && !Array.isArray(r) ? Object.fromEntries(Object.entries(r).filter(([, v]) => typeof v === "number" && v > 0)) : {};
    this.data.listSorts = cleanSorts(this.data.listSorts);
    const pics = this.data.playlistPictures;
    this.data.playlistPictures =
      pics && typeof pics === "object" && !Array.isArray(pics) ? Object.fromEntries(Object.entries(pics).filter(([, v]) => typeof v === "string" && v)) : {};
    const session = withDefaults(DEFAULT_SESSION, sess);
    const saved = q?.queue;
    if (Array.isArray(saved) && saved.every((p) => typeof p === "string")) {
      session.queue = saved;
      session.queueFromFile = true;
    }
    this.view = startView(this.settings.startPage, session.view);

    if (!this.settings.musicFolder) {
      try {
        this.settings.musicFolder = await audioDir();
        this.saveSettings();
      } catch {
        /* no Music folder on this PC; the user picks one in Settings */
      }
    }
    if (this.settings.backgroundImage) {
      await invoke("allow_picture", { path: this.settings.backgroundImage }).catch(() => {
        this.settings.backgroundImage = null;
      });
    }
    invoke("set_auto_rest", { enabled: this.settings.autoRest });
    invoke("set_rest_games", { games: this.settings.restGames });
    invoke("set_close_to_tray", { enabled: this.settings.closeToTray });
    this.ready = true;
    await this.scan();
    return session;
  }

  async scan() {
    if (!this.settings.musicFolder) return;
    this.scanning = true;
    this.scanError = null;
    try {
      this.files = await invoke<LocalFile[]>("scan_music_folder", {
        folder: this.settings.musicFolder,
      });
    } catch (e) {
      this.scanError = String(e);
      this.files = [];
    } finally {
      this.scanning = false;
    }
    this.onScanned();
  }
  /** Called after the Music Folder is read (Find Missing Covers runs then, if turned on). */
  onScanned: () => void = () => {};

  saveSettings() {
    this.saveSettingsSoon();
  }
  saveData() {
    this.saveDataSoon();
  }
  /** Writes the data at once (when quitting). */
  saveDataNow() {
    return invoke("save_json", { name: "data", value: $state.snapshot(this.data) }).catch(() => {});
  }

  go(view: View) {
    this.view = view;
    this.nowPlayingOpen = false;
  }

  // ---- Liked Files ----
  toggleLike(path: string) {
    const i = this.data.likedFiles.indexOf(path);
    if (i >= 0) this.data.likedFiles.splice(i, 1);
    else this.data.likedFiles.unshift(path);
    this.saveData();
  }

  // ---- File Playlists ----
  createPlaylist(name: string, paths: string[] = []): string {
    const id = crypto.randomUUID();
    this.data.filePlaylists.push({ id, name: name.trim() || "New playlist", paths });
    this.saveData();
    return id;
  }
  renamePlaylist(id: string, name: string) {
    const p = this.data.filePlaylists.find((p) => p.id === id);
    if (p && name.trim()) {
      p.name = name.trim();
      this.saveData();
    }
  }
  deletePlaylist(id: string) {
    this.data.filePlaylists = this.data.filePlaylists.filter((p) => p.id !== id);
    delete this.data.listSorts[`playlist:${id}`];
    this.forgetPicture(id);
    if (this.view.kind === "playlist" && this.view.id === id) this.go({ kind: "files", list: "songs" });
    this.saveData();
  }
  addToPlaylist(id: string, path: string) {
    const p = this.data.filePlaylists.find((p) => p.id === id);
    if (p && !p.paths.includes(path)) {
      p.paths.push(path);
      this.saveData();
    }
  }
  removeFromPlaylist(id: string, path: string) {
    const p = this.data.filePlaylists.find((p) => p.id === id);
    if (p) {
      p.paths = p.paths.filter((x) => x !== path);
      this.saveData();
    }
  }

  // ---- Smart Playlists ----
  /** Saves a new or changed Smart Playlist; returns its id. */
  saveSmartPlaylist(pl: Omit<SmartPlaylist, "id"> & { id?: string }): string {
    const id = pl.id ?? crypto.randomUUID();
    const clean = cleanSmartPlaylists([{ ...$state.snapshot(pl), id, name: pl.name.trim() }])[0];
    const i = this.data.smartPlaylists.findIndex((p) => p.id === id);
    if (i >= 0) this.data.smartPlaylists[i] = clean;
    else this.data.smartPlaylists.push(clean);
    this.saveData();
    return id;
  }
  deleteSmartPlaylist(id: string) {
    this.data.smartPlaylists = this.data.smartPlaylists.filter((p) => p.id !== id);
    delete this.data.listSorts[`smart:${id}`];
    this.forgetPicture(id);
    if (this.view.kind === "smart" && this.view.id === id) this.go({ kind: "files", list: "songs" });
    this.saveData();
  }

  // ---- Playlist Pictures ----
  /** Saves a copy of a picture file as a playlist's picture. Returns an error message, or null. */
  async setPlaylistPicture(id: string, file: string): Promise<string | null> {
    try {
      const saved = await invoke<string>("set_playlist_picture", { id, path: file });
      this.data.playlistPictures[id] = saved;
      this.saveData();
      return null;
    } catch (e) {
      return typeof e === "string" ? e : "That picture couldn't be used.";
    }
  }
  /** Back to the automatic collage of the playlist's covers. */
  removePlaylistPicture(id: string) {
    this.forgetPicture(id);
    this.saveData();
  }
  private forgetPicture(id: string) {
    if (!(id in this.data.playlistPictures)) return;
    delete this.data.playlistPictures[id];
    invoke("remove_playlist_picture", { id }).catch(() => {});
  }

  // ---- How song lists are sorted ----
  listSort(key: string): SongSort {
    return this.data.listSorts[key] ?? { by: "custom", desc: false };
  }
  setListSort(key: string, sort: SongSort) {
    if (sort.by === "custom" && !sort.desc) delete this.data.listSorts[key];
    else this.data.listSorts[key] = { ...sort };
    this.saveData();
  }

  // ---- Recently played ----
  /** After a song's details were edited: shows the new details (and cover). */
  updateFile(f: LocalFile, coverChanged: boolean) {
    this.files = this.files.map((x) => (x.path === f.path ? f : x));
    if (coverChanged) this.coverVersion++;
  }

  markPlayed(path: string) {
    const list = this.data.recentlyPlayed.filter((p) => p !== path);
    list.unshift(path);
    this.data.recentlyPlayed = list.slice(0, 30);
    this.saveData();
  }

  /** Files for a list of paths, skipping any that have left the Music Folder. */
  filesFor(paths: string[]): LocalFile[] {
    const out: LocalFile[] = [];
    for (const p of paths) {
      const f = this.byPath.get(p);
      if (f) out.push(f);
    }
    return out;
  }
}

export const app = new AppState();

/**
 * URL for a Local File's Cover Art, served by Rust's cover:// protocol,
 * shrunk to fit `size` screen pixels. A few fixed sizes are used so the
 * small copies Rust keeps on disk are shared between screens.
 */
export function coverUrl(path: string, size = 320): string {
  const px = size * (typeof window === "undefined" ? 1 : window.devicePixelRatio || 1);
  const step = px <= 96 ? 96 : px <= 192 ? 192 : px <= 320 ? 320 : 640;
  const v = app.coverVersion ? `&v=${app.coverVersion}` : "";
  return `${convertFileSrc(path, "cover")}?s=${step}${v}`;
}

/** URL the webview plays a Local File from. */
export function audioUrl(path: string): string {
  return convertFileSrc(path);
}

export function formatTime(secs: number): string {
  if (!Number.isFinite(secs) || secs < 0) secs = 0;
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}
