// Plays Local Files, keeps the queue, and reports to Windows' media
// overlay so media keys work. There are two <audio> elements so one song
// can fade into the next (Crossfade), or wait, loaded and ready, to follow
// the current song with no gap (Gapless albums). Only the "active" one is in
// charge, and events from the other are ignored.

import { invoke } from "@tauri-apps/api/core";
import { app, audioUrl, coverUrl, formatTime } from "./state.svelte";
import { audioGraph } from "./audiograph";
import type { LocalFile, RepeatMode, Session } from "./types";

function shuffled<T>(items: T[]): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

class Player {
  private els = [new Audio(), new Audio()];
  private active = 0;
  /** The element playing the current song. */
  private get audio() {
    return this.els[this.active];
  }
  /** While Crossfade runs: the song fading out, and the timer moving the volumes. */
  private fade: { from: HTMLAudioElement; timer: ReturnType<typeof setInterval> } | null = null;
  /** Gapless: the next song, already loaded on the other element, and the timer that starts it. */
  private gap: { el: HTMLAudioElement; index: number; path: string; timer: ReturnType<typeof setTimeout> | null } | null = null;
  /** The song on the active element, for remembering where you stopped in it. */
  private placePath: string | null = null;
  /** How fast songs play (1 = normal), the pitch kept as it is. */
  private speed = 1;
  /** The queue in the order the user chose, kept so shuffle can be undone. */
  private ordered: string[] = [];
  /** After playing one searched song: Shuffle picks from the whole library instead of the queue. */
  private shufflePool: string[] | null = null;

  /** Replaced as a whole, never changed in place. */
  queue = $state.raw<string[]>([]);
  index = $state(-1);
  playing = $state(false);
  position = $state(0);
  duration = $state(0);
  volume = $state(0.8);
  shuffle = $state(false);
  repeat = $state<RepeatMode>("off");
  error = $state<string | null>(null);

  current = $derived<LocalFile | undefined>(
    this.index >= 0 ? app.byPath.get(this.queue[this.index]) : undefined,
  );
  upNext = $derived(app.filesFor(this.queue.slice(this.index + 1, this.index + 21)));

  private lastSessionSave = 0;
  /** The queue as last written to disk (starts as the empty one). */
  private savedQueue: string[] = [];
  /** Called when a Local File starts playing, so Spotify can pause. */
  onStartedPlaying: () => void = () => {};

  constructor() {
    for (const el of this.els) {
      el.preload = "auto";
      el.preservesPitch = true;
      audioGraph.register(el);
      const mine = () => el === this.audio;
      el.addEventListener("play", () => {
        if (!mine()) return;
        this.playing = true;
        this.onStartedPlaying();
      });
      el.addEventListener("pause", () => {
        if (!mine()) return;
        this.playing = false;
        this.rememberPlace();
        this.saveSession();
      });
      el.addEventListener("loadedmetadata", () => mine() && (this.duration = el.duration));
      el.addEventListener("timeupdate", () => {
        if (!mine()) return;
        const t = el.currentTime;
        // Nothing to update on screen while Resting or hidden in the tray.
        // The clock shows whole seconds, so the screen is only updated once a
        // second instead of every time the browser reports (about 4 times).
        if (!app.resting && !document.hidden) {
          if (Math.floor(t) !== Math.floor(this.position) || Math.abs(t - this.position) > 1) this.position = t;
        }
        if (Date.now() - this.lastSessionSave > 15_000) this.saveSession();
        this.maybeGapless(el);
        this.maybeCrossfade(el);
      });
      el.addEventListener("ended", () => {
        if (!mine()) return;
        this.forgetPlace(this.placePath);
        this.onEnded();
      });
      el.addEventListener("error", () => {
        if (!mine() || !el.getAttribute("src")) return;
        this.error = "This file couldn't be played. Skipping it.";
        setTimeout(() => (this.error = null), 4000);
        if (this.index < this.queue.length - 1) this.next();
      });
    }

    const ms = navigator.mediaSession;
    if (ms) {
      ms.setActionHandler("play", () => this.play());
      ms.setActionHandler("pause", () => this.pause());
      ms.setActionHandler("nexttrack", () => this.next());
      ms.setActionHandler("previoustrack", () => this.previous());
      ms.setActionHandler("seekto", (d) => d.seekTime != null && this.seek(d.seekTime));
    }
  }

  /** Puts back the queue, song, place and volume from last time, paused. */
  restore(session: Session) {
    this.volume = session.volume;
    for (const el of this.els) el.volume = session.volume;
    this.shuffle = session.shuffle;
    this.repeat = session.repeat;
    const queue = session.queue.filter((p) => app.byPath.has(p));
    if (queue.length === 0) return;
    this.ordered = queue;
    this.queue = queue;
    if (session.queueFromFile && queue.length === session.queue.length) this.savedQueue = queue;
    const current = session.queueSong ?? session.queue[session.queueIndex];
    const i = current ? queue.indexOf(current) : 0;
    this.load(i >= 0 ? i : 0, false, i >= 0 ? session.position : 0);
  }

  /**
   * Runs `work` (saving new details into a song file). If that song is
   * playing, it is let go of first and picked up again at the same place,
   * since the file changes underneath it.
   */
  async whileEditing<T>(path: string, work: () => Promise<T>): Promise<T> {
    if (this.gap?.path === path) this.dropGap();
    if (this.queue[this.index] !== path) return work();
    const at = this.audio.currentTime;
    const wasPlaying = this.playing;
    this.stopFade();
    this.audio.pause();
    this.audio.removeAttribute("src");
    this.audio.load();
    try {
      return await work();
    } finally {
      this.load(this.index, wasPlaying, at, true);
    }
  }

  private load(i: number, autoplay: boolean, startAt = 0, again = false) {
    const path = this.queue[i];
    const file = path ? app.byPath.get(path) : undefined;
    if (!file) return;
    this.rememberPlace();
    this.stopFade();
    this.dropGap();
    // A long song you stopped part way through carries on from there.
    const saved = app.data.resumeAt[file.path];
    if (startAt === 0 && !again && saved && this.isLong(file)) {
      startAt = saved;
      if (autoplay) app.showToast(`Carrying on from ${formatTime(saved)}. Press Previous to start over.`);
    }
    this.placePath = file.path;
    this.index = i;
    this.position = startAt;
    this.duration = file.durationSecs;
    this.audio.src = audioUrl(file.path);
    if (startAt > 0) {
      this.audio.addEventListener("loadedmetadata", () => (this.audio.currentTime = startAt), {
        once: true,
      });
    }
    if (autoplay) {
      this.audio.play().catch(() => {});
      if (!again) app.markPlayed(file.path);
    }
    this.updateMediaSession(file);
    this.saveSession();
  }

  /** Plays a list of files, starting at one of them. */
  playList(files: LocalFile[], start = 0) {
    if (files.length === 0) return;
    this.shufflePool = null;
    const paths = files.map((f) => f.path);
    this.ordered = paths;
    if (this.shuffle) {
      const first = paths[start];
      this.queue = [first, ...shuffled(paths.filter((_, i) => i !== start))];
      this.load(0, true);
    } else {
      this.queue = paths;
      this.load(start, true);
    }
  }

  /**
   * Plays just one song (picked from search results): it plays and stops,
   * or plays again with Repeat on. With Shuffle on, random songs from the
   * whole library follow it.
   */
  playOne(file: LocalFile) {
    this.ordered = [file.path];
    this.shufflePool = app.sortedFiles.map((f) => f.path);
    this.queue = this.shuffle ? [file.path, ...shuffled(this.shufflePool.filter((p) => p !== file.path))] : [file.path];
    this.load(0, true);
  }

  /** Adds a file to play right after the current one. */
  playNext(file: LocalFile) {
    if (this.index < 0) return this.playList([file]);
    const q = [...this.queue];
    q.splice(this.index + 1, 0, file.path);
    this.queue = q;
    this.ordered.push(file.path);
  }

  // ---- Editing the queue (the Queue page) ----

  /** After an edit, the order to go back to when Shuffle is turned off follows the edit. */
  private edited(queue: string[]) {
    this.queue = queue;
    this.shufflePool = null;
    if (!this.shuffle) this.ordered = [...queue];
    else {
      const keep = new Set(queue);
      this.ordered = this.ordered.filter((p) => keep.has(p));
    }
    this.saveSession();
  }

  /** Moves an upcoming song (by its place in the queue) to another upcoming place. */
  moveInQueue(from: number, to: number) {
    const first = this.index + 1;
    if (from < first || to < first || from >= this.queue.length || to >= this.queue.length || from === to) return;
    const q = [...this.queue];
    const [p] = q.splice(from, 1);
    q.splice(to, 0, p);
    this.edited(q);
  }

  /** Takes an upcoming song out of the queue. */
  removeFromQueue(i: number) {
    if (i <= this.index || i >= this.queue.length) return;
    const q = [...this.queue];
    q.splice(i, 1);
    this.edited(q);
  }

  /** Removes everything after the song that's playing. */
  clearUpcoming() {
    if (this.index < 0) return;
    this.edited(this.queue.slice(0, this.index + 1));
  }

  /** Jumps to a song in the queue. */
  playQueueAt(i: number) {
    if (i >= 0 && i < this.queue.length) this.load(i, true);
  }

  play() {
    if (this.index < 0) {
      if (app.files.length) this.playList(app.files);
      return;
    }
    this.audio.play().catch(() => {});
  }
  pause() {
    this.stopFade();
    this.dropGap();
    this.audio.pause();
  }
  toggle() {
    if (this.playing) this.pause();
    else this.play();
  }

  next() {
    if (this.queue.length === 0) return;
    if (this.index < this.queue.length - 1) this.load(this.index + 1, true);
    else if (this.repeat === "all") this.load(0, true);
    else this.pause();
  }

  /** Goes back to the start of the song, or to the previous song if near the start. */
  previous() {
    if (this.audio.currentTime > 3 || this.index <= 0) {
      this.seek(0);
      return;
    }
    this.load(this.index - 1, true);
  }

  private onEnded() {
    // The gapless timer came too late: start the waiting song right away.
    if (this.gap) this.startGapless();
    else if (this.repeat === "one") {
      this.seek(0);
      this.audio.play().catch(() => {});
    } else {
      this.next();
    }
  }

  // ---- Crossfade ----

  /** The song that plays after this one by itself, or -1. */
  private nextIndex() {
    if (this.repeat === "one") return -1;
    if (this.index < this.queue.length - 1) return this.index + 1;
    return this.repeat === "all" && this.queue.length > 1 ? 0 : -1;
  }

  /** Near the end of a song, starts the next one quietly on the other element and fades between them. */
  private maybeCrossfade(el: HTMLAudioElement) {
    const secs = app.settings.crossfadeSecs;
    if (secs <= 0 || this.fade || el.paused) return;
    const left = el.duration - el.currentTime;
    // Very short songs, and songs whose length isn't known yet, just play out.
    // At a faster or slower speed, the time left in real seconds changes.
    const realLeft = left / this.speed;
    if (!Number.isFinite(realLeft) || realLeft > secs || el.duration / this.speed < secs * 2 + 1) return;
    const n = this.nextIndex();
    const file = n >= 0 ? app.byPath.get(this.queue[n]) : undefined;
    // An album that flows on plays gapless instead.
    if (!file || this.flowsInto(n)) return;
    this.dropGap();

    const from = el;
    const to = this.els[1 - this.active];
    this.forgetPlace(this.placePath);
    this.placePath = file.path;
    to.src = audioUrl(file.path);
    to.volume = 0;
    this.active = 1 - this.active;
    this.index = n;
    this.position = 0;
    this.duration = file.durationSecs;
    to.play().catch(() => {});
    app.markPlayed(file.path);
    this.updateMediaSession(file);
    this.saveSession();

    const started = Date.now();
    const length = Math.max(0.5, realLeft) * 1000;
    const timer = setInterval(() => {
      const t = Math.min(1, (Date.now() - started) / length);
      // Equal-power curves keep the loudness even through the middle of the fade.
      from.volume = this.volume * Math.cos((t * Math.PI) / 2);
      to.volume = this.volume * Math.sin((t * Math.PI) / 2);
      if (t >= 1) this.stopFade();
    }, 50);
    this.fade = { from, timer };
  }

  /** Ends a fade at once: the old song stops and the new one is at full volume. */
  private stopFade() {
    if (!this.fade) return;
    clearInterval(this.fade.timer);
    this.fade.from.pause();
    this.fade.from.removeAttribute("src");
    this.fade = null;
    this.audio.volume = this.volume;
  }

  // ---- Carrying on where you stopped (long songs) ----

  private isLong(f: LocalFile) {
    const min = app.settings.resumeLongerThan;
    return min > 0 && f.durationSecs >= min * 60;
  }

  /** Notes the place in the song playing now, if it's a long one stopped part way through. */
  private rememberPlace() {
    const path = this.placePath;
    const file = path ? app.byPath.get(path) : undefined;
    // Not while a song is still loading: its place reads 0 until it's ready.
    if (!path || !file || !this.isLong(file) || !this.audio.getAttribute("src") || this.audio.readyState < 1) return;
    const at = Math.floor(this.audio.currentTime);
    const all = app.data.resumeAt;
    // Near the start or the end, there's nothing to carry on from.
    if (at < 30 || at > file.durationSecs - 30) return this.forgetPlace(path);
    if (all[path] === at) return;
    delete all[path];
    all[path] = at;
    // Only the 200 most recent are kept.
    const keys = Object.keys(all);
    for (const k of keys.slice(0, Math.max(0, keys.length - 200))) delete all[k];
    app.saveData();
  }

  private forgetPlace(path: string | null) {
    if (path && path in app.data.resumeAt) {
      delete app.data.resumeAt[path];
      app.saveData();
    }
  }

  // ---- Gapless albums ----

  /** Whether the song at `n` carries on the same album right after this one, so no gap should come between them. */
  private flowsInto(n: number): boolean {
    if (!app.settings.gapless || n < 0 || n === this.index) return false;
    const a = app.byPath.get(this.queue[this.index]);
    const b = app.byPath.get(this.queue[n]);
    if (!a || !b || !a.album.trim() || a.album.trim().toLowerCase() !== b.album.trim().toLowerCase()) return false;
    if (a.trackNumber && b.trackNumber) return b.trackNumber === a.trackNumber + 1;
    return n === this.index + 1;
  }

  /** Near the end of a song that flows into the next: loads the next one early, then starts it the moment this one ends. */
  private maybeGapless(el: HTMLAudioElement) {
    if (el.paused || this.fade) return;
    const n = this.nextIndex();
    if (!this.flowsInto(n)) {
      if (this.gap) this.dropGap();
      return;
    }
    const left = (el.duration - el.currentTime) / this.speed;
    if (!Number.isFinite(left) || left > 10) return;
    const path = this.queue[n];
    if (!this.gap || this.gap.index !== n || this.gap.path !== path) {
      this.dropGap();
      const next = this.els[1 - this.active];
      next.src = audioUrl(path);
      next.volume = this.volume;
      next.playbackRate = this.speed;
      this.gap = { el: next, index: n, path, timer: null };
    }
    if (left < 1.5 && !this.gap.timer) this.waitForEnd();
  }

  /** Checks the time left more and more often, and starts the next song just as this one runs out. */
  private waitForEnd() {
    const g = this.gap;
    if (!g) return;
    const el = this.audio;
    const left = ((el.duration - el.currentTime) / this.speed) * 1000;
    // A few milliseconds early: starting a song takes that long.
    if (left <= 25) {
      g.timer = null;
      this.startGapless();
      return;
    }
    g.timer = setTimeout(() => this.waitForEnd(), Math.min(left - 25, Math.max(5, (left - 25) / 2)));
  }

  /** Switches to the waiting song. */
  private startGapless() {
    const g = this.gap;
    this.gap = null;
    if (!g) return;
    if (g.timer) clearTimeout(g.timer);
    // The queue changed while it waited: carry on the normal way.
    if (this.queue[g.index] !== g.path || g.index !== this.nextIndex()) {
      g.el.removeAttribute("src");
      return this.next();
    }
    const file = app.byPath.get(g.path);
    const from = this.audio;
    this.forgetPlace(this.placePath);
    this.placePath = g.path;
    this.active = 1 - this.active;
    this.index = g.index;
    this.position = 0;
    this.duration = file?.durationSecs ?? 0;
    g.el.volume = this.volume;
    g.el.play().catch(() => {});
    if (file) {
      app.markPlayed(file.path);
      this.updateMediaSession(file);
    }
    this.saveSession();
    // The old song plays out its last few milliseconds, then lets go of the file.
    setTimeout(() => {
      if (from !== this.audio && !this.fade) {
        from.pause();
        from.removeAttribute("src");
      }
    }, 400);
  }

  /** Forgets the waiting song (after a skip, pause, seek or queue change). */
  private dropGap() {
    const g = this.gap;
    if (!g) return;
    this.gap = null;
    if (g.timer) clearTimeout(g.timer);
    if (g.el !== this.audio) {
      g.el.pause();
      g.el.removeAttribute("src");
    }
  }

  /** Playback speed for songs from My Files, 0.5 to 2 (the pitch stays the same). */
  setSpeed(rate: number) {
    this.speed = Math.min(2, Math.max(0.5, rate || 1));
    for (const el of this.els) {
      el.defaultPlaybackRate = this.speed;
      el.playbackRate = this.speed;
    }
    // The gapless timer was set for the old speed.
    if (this.gap?.timer) {
      clearTimeout(this.gap.timer);
      this.gap.timer = null;
    }
  }

  seek(secs: number) {
    this.stopFade();
    this.dropGap();
    this.audio.currentTime = Math.max(0, secs);
    this.position = this.audio.currentTime;
  }

  setVolume(v: number) {
    this.volume = Math.min(1, Math.max(0, v));
    // While fading, the fade timer sets the volumes from this.volume.
    if (!this.fade) for (const el of this.els) el.volume = this.volume;
    this.saveSession();
  }

  toggleShuffle() {
    this.shuffle = !this.shuffle;
    const current = this.queue[this.index];
    if (this.shuffle) {
      const rest = (this.shufflePool ?? this.queue).filter((p, i) => (this.shufflePool ? p !== current : i !== this.index));
      this.queue = current ? [current, ...shuffled(rest)] : shuffled(rest);
      this.index = current ? 0 : -1;
    } else {
      this.queue = [...this.ordered];
      this.index = current ? this.queue.indexOf(current) : -1;
      // A song Shuffle picked from the library isn't in the original list: keep just it.
      if (current && this.index < 0) {
        this.queue = [current];
        this.index = 0;
      }
    }
    this.saveSession();
  }

  cycleRepeat() {
    this.repeat = this.repeat === "off" ? "all" : this.repeat === "all" ? "one" : "off";
    this.saveSession();
  }

  /** Called when the Music Folder is re-read: drops files that are gone. */
  pruneMissing() {
    const current = this.queue[this.index];
    if (this.gap && !app.byPath.has(this.gap.path)) this.dropGap();
    if (current && !app.byPath.has(current)) {
      this.stopFade();
      this.audio.pause();
      this.audio.removeAttribute("src");
      this.queue = [];
      this.ordered = [];
      this.index = -1;
    }
  }

  private updateMediaSession(file: LocalFile) {
    const ms = navigator.mediaSession;
    if (!ms || typeof MediaMetadata === "undefined") return;
    ms.metadata = new MediaMetadata({
      title: file.title,
      artist: file.artist,
      album: file.album,
      artwork: [{ src: coverUrl(file.path) }],
    });
  }

  /**
   * Saves where you are. The queue can hold a whole library, so it goes in
   * its own file, written only when it changes; the small session file
   * (song, place, volume) is what gets written every few seconds.
   */
  saveSession() {
    this.lastSessionSave = Date.now();
    this.rememberPlace();
    if (!sameList(this.queue, this.savedQueue)) {
      this.savedQueue = this.queue;
      invoke("save_json", { name: "queue", value: { queue: this.queue } });
    }
    const session: Session = {
      view: $state.snapshot(app.view),
      queue: [],
      queueSong: this.queue[this.index] ?? null,
      queueIndex: this.index,
      position: this.audio.currentTime || 0,
      volume: this.volume,
      shuffle: this.shuffle,
      repeat: this.repeat,
    };
    invoke("save_json", { name: "session", value: session });
  }
}

/** Comparing is far cheaper than writing a big queue to disk again. */
function sameList(a: string[], b: string[]) {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export const player = new Player();
