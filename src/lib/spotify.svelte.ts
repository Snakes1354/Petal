// Spotify: talks to Spotify's Web API for the user's music, and controls
// playback in the official Spotify app (Petal never plays Spotify audio
// itself, so everything counts toward Wrapped and stays within Spotify's rules).

import { invoke } from "@tauri-apps/api/core";
import { app } from "./state.svelte";

const API = "https://api.spotify.com/v1";

// ---- Shapes of Spotify's answers (only the fields Petal uses) ----

export interface SpImage {
  url: string;
  width?: number | null;
}
export interface SpArtistRef {
  id: string;
  name: string;
  uri: string;
}
export interface SpAlbumRef {
  id: string;
  name: string;
  uri: string;
  images: SpImage[];
  artists: SpArtistRef[];
}
export interface SpTrack {
  id: string;
  uri: string;
  name: string;
  duration_ms: number;
  artists: SpArtistRef[];
  album: SpAlbumRef;
  type?: string;
}
export interface SpPlaylist {
  id: string;
  uri: string;
  name: string;
  images: SpImage[] | null;
  owner: { id: string; display_name?: string | null };
  items?: { total: number } | null;
  tracks?: { total: number } | null;
}
export interface SpArtist {
  id: string;
  uri: string;
  name: string;
  images?: SpImage[];
}
export interface SpAlbum extends SpAlbumRef {
  release_date?: string;
  tracks: { items: Omit<SpTrack, "album">[]; next: string | null };
}
export interface SpDevice {
  id: string | null;
  name: string;
  type: string;
  is_active: boolean;
  volume_percent: number | null;
}
export interface SpPlayback {
  device: SpDevice | null;
  is_playing: boolean;
  progress_ms: number | null;
  shuffle_state: boolean;
  repeat_state: "off" | "context" | "track";
  item: SpTrack | null;
  timestamp?: number;
}
/** What the Spotify app is playing, read through Windows (Free mode; see spotify_free.rs). */
interface FreeNow {
  title: string;
  artist: string;
  album: string;
  playing: boolean;
  positionSecs: number;
  durationSecs: number;
  canSeek: boolean;
  canNext: boolean;
  canPrevious: boolean;
  shuffle: boolean | null;
  repeat: "off" | "one" | "all" | null;
}
interface Page<T> {
  items: T[];
  next: string | null;
  total: number;
}

/** Picks the smallest picture that is still at least `size` pixels wide. */
export function pickImage(images: SpImage[] | null | undefined, size = 300): string | null {
  if (!images || images.length === 0) return null;
  const sorted = [...images].sort((a, b) => (a.width ?? 0) - (b.width ?? 0));
  return (sorted.find((i) => (i.width ?? 0) >= size) ?? sorted[sorted.length - 1]).url;
}

export function artistNames(t: { artists: SpArtistRef[] }): string {
  return t.artists.map((a) => a.name).join(", ");
}

export function playlistTotal(p: SpPlaylist): number {
  return p.items?.total ?? p.tracks?.total ?? 0;
}

export class SpotifyError extends Error {
  constructor(
    message: string,
    public status: number,
    public reason?: string,
  ) {
    super(message);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Explains Spotify's error answers in plain words. */
function explain(status: number, reason?: string, message?: string): string {
  if (reason === "NO_ACTIVE_DEVICE") return "The Spotify app isn't running. Petal will try to start it.";
  if (message && /premium/i.test(message) && /owner/i.test(message))
    return "Spotify says the account that made your Client ID's app (on developer.spotify.com) needs Spotify Premium. Make the app while signed in to your Premium account, then paste its Client ID into Petal.";
  if (message && /premium/i.test(message))
    return "Spotify says this needs an active Spotify Premium subscription.";
  if (message && /not be registered|not registered/i.test(message))
    return "Spotify says your account isn't on your app's user list. On developer.spotify.com, open your app, then Settings → User Management, and add your Spotify email.";
  if (reason === "PREMIUM_REQUIRED" || status === 403)
    return "Spotify refused this. Playing music this way needs Spotify Premium, and your Client ID's app must list your account.";
  if (status === 404) return "Spotify couldn't find that.";
  if (status === 429) return "Spotify asked Petal to slow down. Try again in a moment.";
  if (status >= 500) return "Spotify is having trouble right now. Try again in a moment.";
  return message || `Spotify said no (${status}).`;
}

class Spotify {
  connected = $state(false);
  checking = $state(true);
  signingIn = $state(false);
  error = $state<string | null>(null);
  profile = $state<{ id: string; display_name: string | null; product?: string } | null>(null);

  playlists = $state.raw<SpPlaylist[]>([]);
  playlistsLoaded = $state(false);

  liked = $state.raw<SpTrack[]>([]);
  likedTotal = $state(0);
  private likedNext: string | null = null;
  private likedLoading = false;

  /** Whether each track (by URI) is in Liked Songs, as far as Petal knows. */
  likedState = $state<Record<string, boolean>>({});

  recent = $state.raw<SpTrack[]>([]);
  topArtists = $state.raw<SpArtist[]>([]);

  playback = $state<SpPlayback | null>(null);
  /** When `playback` was read, to move the position along between reads. */
  private readAt = 0;
  /** The position now, moved along smoothly between reads. */
  position = $state(0);
  devices = $state.raw<SpDevice[]>([]);
  queue = $state.raw<SpTrack[]>([]);
  private computerName = "";
  /** Free mode: the song whose cover was last asked for, and its cover. */
  private freeCoverFor = "";
  private freeCover: string | null = null;
  private pollTimer: ReturnType<typeof setTimeout> | undefined;
  private tickTimer: ReturnType<typeof setInterval> | undefined;
  /** Ignore reads for a moment after a button press, so the screen doesn't flick back. */
  private holdUntil = 0;
  /** Called when Spotify starts playing, so local playback can stop. */
  onStartedPlaying: () => void = () => {};

  isOwn(p: SpPlaylist) {
    return !!this.profile && p.owner.id === this.profile.id;
  }

  /** Free mode (Settings → Spotify): no Premium, so the Spotify app is followed and controlled through Windows. */
  get free() {
    return app.settings.spotifyPlan === "free";
  }

  // ---- Sign-in ----

  async init() {
    this.computerName = ((await invoke<string | null>("computer_name").catch(() => "")) ?? "").toLowerCase();
    if (this.free) {
      this.checking = false;
      // Songs are picked in the Spotify app, so it mustn't stay hidden from Premium mode.
      invoke("set_spotify_app_hidden", { hidden: false }).catch(() => {});
      this.startPolling();
      return;
    }
    try {
      const token = await invoke<string | null>("spotify_token");
      if (token) await this.afterSignIn();
    } catch (e) {
      this.error = String((e as Error)?.message ?? e);
    } finally {
      this.checking = false;
    }
  }

  /**
   * Premium (Petal picks and plays songs through Spotify's web service) or
   * Free (Petal follows and controls the Spotify app). A Premium sign-in is
   * kept while in Free mode, for switching back.
   */
  async setPlan(plan: "premium" | "free") {
    if (plan === app.settings.spotifyPlan) return;
    clearTimeout(this.pollTimer);
    clearInterval(this.tickTimer);
    app.settings.spotifyPlan = plan;
    app.saveSettings();
    this.error = null;
    this.playback = null;
    this.queue = [];
    this.devices = [];
    this.freeCoverFor = "";
    this.freeCover = null;
    this.connected = false;
    this.profile = null;
    this.checking = true;
    await this.init();
  }

  async signIn() {
    this.error = null;
    this.signingIn = true;
    try {
      await invoke("spotify_sign_in", { clientId: app.settings.spotifyClientId.trim() });
      await this.afterSignIn();
    } catch (e) {
      this.error = String((e as Error)?.message ?? e);
    } finally {
      this.signingIn = false;
    }
  }

  private async afterSignIn() {
    this.profile = await this.api("/me");
    this.connected = true;
    this.startPolling();
    this.loadPlaylists();
    this.loadHome();
  }

  async signOut() {
    await invoke("spotify_sign_out");
    clearTimeout(this.pollTimer);
    clearInterval(this.tickTimer);
    this.connected = false;
    this.profile = null;
    this.playlists = [];
    this.playlistsLoaded = false;
    this.liked = [];
    this.likedNext = null;
    this.likedTotal = 0;
    this.likedState = {};
    this.recent = [];
    this.topArtists = [];
    this.playback = null;
    this.queue = [];
  }

  // ---- Talking to the Web API ----

  async api<T = any>(
    path: string,
    opts: { method?: string; query?: Record<string, string | number | boolean>; body?: unknown } = {},
    retried = false,
  ): Promise<T> {
    if (this.free) throw new SpotifyError("This needs Spotify Premium. Petal is in Free mode (Settings → Spotify).", 0);
    const token = await invoke<string | null>("spotify_token", { forceRefresh: retried });
    if (!token) {
      this.connected = false;
      throw new SpotifyError("You're signed out of Spotify. Sign in again in Settings.", 401);
    }
    const url = new URL(path.startsWith("http") ? path : API + path);
    for (const [k, v] of Object.entries(opts.query ?? {})) url.searchParams.set(k, String(v));
    const res = await fetch(url, {
      method: opts.method ?? "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        ...(opts.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    if (res.status === 401 && !retried) return this.api(path, opts, true);
    if (res.status === 429 && !retried) {
      const wait = Math.min(10, Number(res.headers.get("Retry-After")) || 2);
      await sleep(wait * 1000);
      return this.api(path, opts, true);
    }
    if (res.status === 204 || res.status === 202) return null as T;
    const text = await res.text();
    // Spotify sometimes answers with a plain sentence instead of data
    // (for example "Active premium subscription required…").
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      if (res.ok) throw new SpotifyError("Spotify sent an answer Petal couldn't read. Try again in a moment.", res.status);
      throw new SpotifyError(explain(res.status, undefined, text.trim().slice(0, 200)), res.status);
    }
    if (!res.ok) {
      const reason = json?.error?.reason;
      throw new SpotifyError(explain(res.status, reason, json?.error?.message), res.status, reason);
    }
    return json as T;
  }

  /** Reads every page of a list, up to `max` items. */
  private async allPages<T>(path: string, query: Record<string, string | number> = {}, max = 2000): Promise<T[]> {
    const out: T[] = [];
    let page = await this.api<Page<T>>(path, { query: { limit: 50, ...query } });
    out.push(...page.items);
    while (page.next && out.length < max) {
      page = await this.api<Page<T>>(page.next);
      out.push(...page.items);
    }
    return out;
  }

  // ---- The user's music ----

  async loadPlaylists() {
    try {
      this.playlists = (await this.allPages<SpPlaylist>("/me/playlists")).filter(Boolean);
      this.playlistsLoaded = true;
    } catch (e) {
      this.error = String((e as Error).message ?? e);
    }
  }

  async loadHome() {
    try {
      const [recent, top] = await Promise.all([
        this.api<{ items: { track: SpTrack }[] }>("/me/player/recently-played", { query: { limit: 30 } }),
        this.api<Page<SpArtist>>("/me/top/artists", { query: { limit: 12, time_range: "short_term" } }),
      ]);
      const seen = new Set<string>();
      this.recent = recent.items
        .map((i) => i.track)
        .filter((t) => t && !seen.has(t.uri) && seen.add(t.uri))
        .slice(0, 12);
      this.topArtists = top.items;
    } catch (e) {
      this.error = String((e as Error).message ?? e);
    }
  }

  /** Loads the next page of Liked Songs (call again to load more). */
  async loadMoreLiked(first = false) {
    if (this.likedLoading || (!first && !this.likedNext)) return;
    this.likedLoading = true;
    try {
      const page = first
        ? await this.api<Page<{ track: SpTrack }>>("/me/tracks", { query: { limit: 50 } })
        : await this.api<Page<{ track: SpTrack }>>(this.likedNext!);
      const tracks = page.items.map((i) => i.track).filter(Boolean);
      this.liked = first ? tracks : [...this.liked, ...tracks];
      this.likedTotal = page.total;
      this.likedNext = page.next;
      for (const t of tracks) this.likedState[t.uri] = true;
    } catch (e) {
      this.error = String((e as Error).message ?? e);
    } finally {
      this.likedLoading = false;
    }
  }

  /** Checks which of these tracks are in Liked Songs. */
  async checkLiked(uris: string[]) {
    const unknown = [...new Set(uris)].filter((u) => !(u in this.likedState));
    for (let i = 0; i < unknown.length; i += 40) {
      const batch = unknown.slice(i, i + 40);
      try {
        const res = await this.api<boolean[]>("/me/library/contains", { query: { uris: batch.join(",") } });
        batch.forEach((u, j) => (this.likedState[u] = !!res[j]));
      } catch {
        return;
      }
    }
  }

  async toggleLike(track: SpTrack) {
    if (this.free) return;
    const was = !!this.likedState[track.uri];
    this.likedState[track.uri] = !was;
    try {
      await this.api("/me/library", { method: was ? "DELETE" : "PUT", query: { uris: track.uri } });
      if (was) {
        this.liked = this.liked.filter((t) => t.uri !== track.uri);
        this.likedTotal = Math.max(0, this.likedTotal - 1);
      } else {
        this.liked = [track, ...this.liked];
        this.likedTotal++;
      }
    } catch (e) {
      this.likedState[track.uri] = was;
      this.error = String((e as Error).message ?? e);
    }
  }

  async playlist(id: string): Promise<SpPlaylist> {
    return this.api<SpPlaylist>(`/playlists/${id}`);
  }

  /** One page of a playlist's songs; `next` loads the page after. */
  async playlistTracks(id: string, next: string | null = null): Promise<{ tracks: SpTrack[]; next: string | null; total: number }> {
    const page = next
      ? await this.api<Page<any>>(next)
      : await this.api<Page<any>>(`/playlists/${id}/items`, { query: { limit: 50 } });
    const tracks = page.items
      .map((e) => e?.item ?? e?.track)
      .filter((t: any) => t && t.uri && (t.type ?? "track") === "track" && !t.is_local) as SpTrack[];
    return { tracks, next: page.next, total: page.total };
  }

  async album(id: string): Promise<{ album: SpAlbum; tracks: SpTrack[] }> {
    const a = await this.api<SpAlbum>(`/albums/${id}`);
    const ref: SpAlbumRef = { id: a.id, name: a.name, uri: a.uri, images: a.images, artists: a.artists };
    const tracks: SpTrack[] = a.tracks.items.map((t) => ({ ...t, album: ref }));
    let next = a.tracks.next;
    while (next) {
      const page = await this.api<Page<Omit<SpTrack, "album">>>(next);
      tracks.push(...page.items.map((t) => ({ ...t, album: ref })));
      next = page.next;
    }
    return { album: a, tracks };
  }

  async artist(id: string): Promise<{ artist: SpArtist; albums: SpAlbumRef[] }> {
    const [artist, albums] = await Promise.all([
      this.api<SpArtist>(`/artists/${id}`),
      this.api<Page<SpAlbumRef>>(`/artists/${id}/albums`, { query: { include_groups: "album,single", limit: 10 } }),
    ]);
    return { artist, albums: albums.items };
  }

  async search(q: string) {
    return this.api<{
      tracks?: Page<SpTrack>;
      albums?: Page<SpAlbumRef>;
      artists?: Page<SpArtist>;
      playlists?: Page<SpPlaylist | null>;
    }>("/search", { query: { q, type: "track,album,artist,playlist", limit: 10 } });
  }

  async createPlaylist(name: string): Promise<SpPlaylist> {
    const p = await this.api<SpPlaylist>("/me/playlists", {
      method: "POST",
      body: { name: name.trim() || "New playlist", public: false },
    });
    this.playlists = [p, ...this.playlists];
    return p;
  }

  async addToPlaylist(p: SpPlaylist, track: SpTrack) {
    await this.api(`/playlists/${p.id}/items`, { method: "POST", body: { uris: [track.uri] } });
  }

  async removeFromPlaylist(p: SpPlaylist, track: SpTrack) {
    await this.api(`/playlists/${p.id}/items`, { method: "DELETE", body: { items: [{ uri: track.uri }] } });
  }

  // ---- Playback through the Spotify app ----

  /** Finds this PC's Spotify app in the device list, starting it if needed. */
  private async findDevice(): Promise<SpDevice> {
    const pick = (list: SpDevice[]) =>
      list.find((d) => d.type === "Computer" && d.name.toLowerCase() === this.computerName) ??
      list.find((d) => d.type === "Computer" && d.is_active) ??
      list.find((d) => d.type === "Computer");

    let found = pick(await this.loadDevices());
    if (found?.id) return found;

    await invoke("start_spotify_app");
    for (let i = 0; i < 25 && !found?.id; i++) {
      await sleep(1000);
      found = pick(await this.loadDevices());
    }
    if (!found?.id) {
      throw new SpotifyError(
        "Couldn't find the Spotify app. Make sure it's installed and signed in to the same Spotify account, then try again.",
        0,
      );
    }
    this.hideAppSoon();
    return found;
  }

  /** The Spotify app's window can take a moment to appear after it starts. */
  private hideAppSoon() {
    if (!app.settings.hideSpotifyApp) return;
    for (const ms of [500, 2000, 5000]) setTimeout(() => !this.free && invoke("set_spotify_app_hidden", { hidden: true }), ms);
  }

  async loadDevices(): Promise<SpDevice[]> {
    const res = await this.api<{ devices: SpDevice[] }>("/me/player/devices");
    this.devices = res?.devices ?? [];
    return this.devices;
  }

  private async control(run: () => Promise<unknown>, optimistic?: () => void) {
    this.error = null;
    optimistic?.();
    this.holdUntil = Date.now() + 1500;
    try {
      await run();
    } catch (e) {
      if (e instanceof SpotifyError && e.reason === "NO_ACTIVE_DEVICE") {
        try {
          const d = await this.findDevice();
          await this.api("/me/player", { method: "PUT", body: { device_ids: [d.id], play: false } });
          await sleep(500);
          await run();
        } catch (e2) {
          this.error = String((e2 as Error).message ?? e2);
        }
      } else {
        this.error = String((e as Error).message ?? e);
      }
    }
    this.pollSoon(700);
  }

  /** Plays a list (playlist, album, artist) from a given song, or a set of songs. */
  async play(target: { contextUri?: string; uris?: string[]; offsetUri?: string; offsetIndex?: number }): Promise<boolean> {
    this.error = null;
    try {
      const device = await this.findDevice();
      const body: Record<string, unknown> = {};
      if (target.contextUri) body.context_uri = target.contextUri;
      if (target.uris) body.uris = target.uris.slice(0, 100);
      if (target.offsetUri) body.offset = { uri: target.offsetUri };
      else if (target.offsetIndex !== undefined) body.offset = { position: target.offsetIndex };
      this.holdUntil = Date.now() + 1500;
      await this.api("/me/player/play", { method: "PUT", query: { device_id: device.id! }, body });
      this.onStartedPlaying();
      if (this.playback) this.playback.is_playing = true;
      this.pollSoon(600);
      return true;
    } catch (e) {
      this.error = String((e as Error).message ?? e);
      return false;
    }
  }

  /** Plays a list of tracks the user picked from, starting at one of them. */
  async playTracks(tracks: SpTrack[], index: number, contextUri?: string) {
    const t = tracks[index];
    if (!t) return;
    if (contextUri && (await this.play({ contextUri, offsetUri: t.uri }))) return;
    // No list to play from (search results), or Spotify refused the list:
    // send the songs themselves, starting from the one picked.
    const uris = tracks.slice(index, index + 100).map((x) => x.uri);
    await this.play({ uris, offsetIndex: 0 });
  }

  get isPlaying() {
    return !!this.playback?.is_playing;
  }

  /** Free mode: asks the Spotify app (through Windows) to do something, then reads it again. */
  private async freeControl(action: string, value?: number, optimistic?: () => void) {
    this.error = null;
    optimistic?.();
    this.holdUntil = Date.now() + 1200;
    const ok = await invoke<boolean>("spotify_free_control", { action, value: value ?? null }).catch(() => false);
    if (!ok) this.error = "The Spotify app didn't respond. Make sure it's open and playing something.";
    this.pollSoon(1300);
  }

  pause() {
    if (this.free) return this.freeControl("pause", undefined, () => this.playback && (this.playback.is_playing = false));
    return this.control(
      () => this.api("/me/player/pause", { method: "PUT" }),
      () => this.playback && (this.playback.is_playing = false),
    );
  }
  resume() {
    if (this.free)
      return this.freeControl("play", undefined, () => {
        if (this.playback) this.playback.is_playing = true;
        this.onStartedPlaying();
      });
    return this.control(
      () => this.api("/me/player/play", { method: "PUT" }),
      () => {
        if (this.playback) this.playback.is_playing = true;
        this.onStartedPlaying();
      },
    );
  }
  toggle() {
    return this.isPlaying ? this.pause() : this.resume();
  }
  next() {
    if (this.free) return this.freeControl("next");
    return this.control(() => this.api("/me/player/next", { method: "POST" }));
  }
  previous() {
    if (this.free) return this.freeControl("previous");
    return this.control(() => this.api("/me/player/previous", { method: "POST" }));
  }
  seek(secs: number) {
    const ms = Math.max(0, Math.round(secs * 1000));
    const moveNow = () => {
      if (this.playback) this.playback.progress_ms = ms;
      this.readAt = Date.now();
      this.position = secs;
    };
    if (this.free) return this.freeSeekable ? this.freeControl("seek", secs, moveNow) : undefined;
    return this.control(
      () => this.api("/me/player/seek", { method: "PUT", query: { position_ms: ms } }),
      () => {
        if (this.playback) this.playback.progress_ms = ms;
        this.readAt = Date.now();
        this.position = secs;
      },
    );
  }
  setVolume(v: number) {
    // Free mode: Windows doesn't let other apps set Spotify's volume; use the Spotify app or Windows.
    if (this.free) return;
    const pct = Math.round(Math.min(1, Math.max(0, v)) * 100);
    return this.control(
      () => this.api("/me/player/volume", { method: "PUT", query: { volume_percent: pct } }),
      () => this.playback?.device && (this.playback.device.volume_percent = pct),
    );
  }
  toggleShuffle() {
    const on = !this.playback?.shuffle_state;
    if (this.free) return this.freeControl("shuffle", on ? 1 : 0, () => this.playback && (this.playback.shuffle_state = on));
    return this.control(
      () => this.api("/me/player/shuffle", { method: "PUT", query: { state: on } }),
      () => this.playback && (this.playback.shuffle_state = on),
    );
  }
  cycleRepeat() {
    const order = ["off", "context", "track"] as const;
    const cur = this.playback?.repeat_state ?? "off";
    const next = order[(order.indexOf(cur) + 1) % 3];
    if (this.free) return this.freeControl("repeat", order.indexOf(next) === 2 ? 1 : order.indexOf(next) === 1 ? 2 : 0, () => this.playback && (this.playback.repeat_state = next));
    return this.control(
      () => this.api("/me/player/repeat", { method: "PUT", query: { state: next } }),
      () => this.playback && (this.playback.repeat_state = next),
    );
  }
  /** Moves playback to another device (phone, speaker, this PC). */
  transferTo(device: SpDevice) {
    return this.control(() =>
      this.api("/me/player", { method: "PUT", body: { device_ids: [device.id], play: this.isPlaying } }),
    );
  }
  addToQueue(track: SpTrack) {
    return this.control(() => this.api("/me/player/queue", { method: "POST", query: { uri: track.uri } }));
  }

  async loadQueue() {
    if (this.free) {
      this.queue = [];
      return;
    }
    try {
      const res = await this.api<{ queue: SpTrack[] }>("/me/player/queue");
      this.queue = (res?.queue ?? []).filter((t) => t && (t.type ?? "track") === "track").slice(0, 10);
    } catch {
      this.queue = [];
    }
  }

  // ---- Keeping up with what the Spotify app is doing ----

  private startPolling() {
    clearInterval(this.tickTimer);
    // Moves the position along between reads, only while something is on screen.
    this.tickTimer = setInterval(() => {
      if (!this.playback || app.resting || document.hidden) return;
      const base = (this.playback.progress_ms ?? 0) / 1000;
      const moved = this.playback.is_playing ? (Date.now() - this.readAt) / 1000 : 0;
      const dur = (this.playback.item?.duration_ms ?? 0) / 1000;
      this.position = Math.min(dur || Infinity, base + moved);
    }, 1000);
    this.pollSoon(0);
  }

  private pollSoon(ms: number) {
    clearTimeout(this.pollTimer);
    this.pollTimer = setTimeout(() => this.poll(), ms);
  }

  /** How long to wait before the next read: rarely while hidden or Resting. */
  private nextPollDelay(): number {
    if (app.resting || document.hidden) return 15_000;
    return this.playback?.is_playing ? 3_000 : 6_000;
  }

  /** Free mode: what Windows says Spotify allows. */
  freeSeekable = $state(false);
  freeCanShuffle = $state(false);
  freeCanRepeat = $state(false);

  private async pollFree() {
    if (!this.free) return;
    const held = this.holdUntil - Date.now();
    if (held > 0) {
      this.pollSoon(held + 100);
      return;
    }
    const n = await invoke<FreeNow | null>("spotify_free_now").catch(() => null);
    if (!this.free) return;
    if (Date.now() >= this.holdUntil) {
      const wasPlaying = this.isPlaying;
      if (!n) {
        this.playback = null;
      } else {
        const uri = `free:${n.title}\u001f${n.artist}\u001f${n.album}`;
        if (uri !== this.freeCoverFor) {
          this.freeCoverFor = uri;
          this.freeCover = null;
          // Spotify can take a moment to hand over the new cover.
          for (const ms of [0, 1500]) {
            setTimeout(async () => {
              const url = await invoke<string | null>("spotify_free_cover").catch(() => null);
              if (url && this.freeCoverFor === uri && this.playback?.item) {
                this.freeCover = url;
                this.playback.item.album.images = [{ url, width: 600 }];
              }
            }, ms);
          }
        }
        this.freeSeekable = n.canSeek;
        this.freeCanShuffle = n.shuffle !== null;
        this.freeCanRepeat = n.repeat !== null;
        this.playback = {
          device: null,
          is_playing: n.playing,
          progress_ms: Math.round(n.positionSecs * 1000),
          shuffle_state: !!n.shuffle,
          repeat_state: n.repeat === "one" ? "track" : n.repeat === "all" ? "context" : "off",
          item: {
            id: "",
            uri,
            name: n.title,
            duration_ms: Math.round(n.durationSecs * 1000),
            artists: n.artist ? [{ id: "", name: n.artist, uri: "" }] : [],
            album: { id: "", name: n.album, uri: "", images: this.freeCover ? [{ url: this.freeCover, width: 600 }] : [], artists: [] },
            type: "track",
          },
        };
        this.readAt = Date.now();
        this.position = n.positionSecs;
        if (n.playing && !wasPlaying) this.onStartedPlaying();
      }
    }
    let delay = app.resting || document.hidden ? 15_000 : this.isPlaying ? 2_000 : 4_000;
    const pb = this.playback;
    if (pb?.is_playing && pb.item?.duration_ms && !app.resting) {
      const left = pb.item.duration_ms - (pb.progress_ms ?? 0) - (Date.now() - this.readAt);
      if (left > 0) delay = Math.min(delay, left + 400);
    }
    this.pollSoon(delay);
  }

  private async poll() {
    if (this.free) return this.pollFree();
    if (!this.connected) return;
    // Just after a button press: read again as soon as the pause is over,
    // instead of waiting for the next regular read.
    const held = this.holdUntil - Date.now();
    if (held > 0) {
      this.pollSoon(held + 100);
      return;
    }
    try {
      const pb = await this.api<SpPlayback | null>("/me/player", { query: { additional_types: "track" } });
      if (Date.now() >= this.holdUntil) {
        const changed = pb?.item?.uri !== this.playback?.item?.uri;
        const wasPlaying = this.isPlaying;
        this.playback = pb;
        this.readAt = Date.now();
        this.position = (pb?.progress_ms ?? 0) / 1000;
        // Only stop local music when Spotify starts on this PC, not on a phone.
        if (pb?.is_playing && !wasPlaying && pb.device?.type === "Computer") this.onStartedPlaying();
        if (changed && pb?.item) {
          this.checkLiked([pb.item.uri]);
          if (app.nowPlayingOpen && app.settings.showNextUp) this.loadQueue();
        }
      }
    } catch {
      /* try again next time */
    }
    // Read again right after the song should end, so the next one shows quickly.
    let delay = this.nextPollDelay();
    const pb = this.playback;
    if (pb?.is_playing && pb.item && !app.resting) {
      const left = pb.item.duration_ms - (pb.progress_ms ?? 0) - (Date.now() - this.readAt);
      if (left > 0) delay = Math.min(delay, left + 400);
    }
    this.pollSoon(delay);
  }

  /** Call when the window becomes visible again, to catch up at once. */
  refreshNow() {
    if (this.connected || this.free) this.pollSoon(0);
  }
}

export const spotify = new Spotify();
