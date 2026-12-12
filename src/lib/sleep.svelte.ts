// Sleep Timer: pauses whatever is playing (a Local File or a Spotify Song)
// after a set time, or when the current song ends. Not saved: it's off
// again when Petal restarts.

import { controls } from "./controls.svelte";

export type SleepMode = "off" | "time" | "endOfSong";

/** How long the volume takes to fade out before pausing. */
const FADE_SECS = 15;

class SleepTimer {
  mode = $state<SleepMode>("off");
  /** When the music pauses, for mode "time" (ms since 1970). */
  endsAt = $state(0);
  /** Seconds left, updated once a second while a timer is set. */
  left = $state(0);

  private tick: ReturnType<typeof setInterval> | null = null;
  private songKey = "";
  private fadeFrom: number | null = null;

  /** Pause after this many minutes. */
  startMinutes(mins: number) {
    this.reset();
    this.mode = "time";
    this.endsAt = Date.now() + mins * 60_000;
    this.left = mins * 60;
    this.run();
  }

  /** Pause when the song that's playing now ends. */
  startEndOfSong() {
    this.reset();
    const now = controls.now;
    if (!now) return;
    this.mode = "endOfSong";
    this.songKey = this.keyOf();
    this.left = Math.max(0, Math.round(now.duration - now.position));
    this.run();
  }

  cancel() {
    this.reset();
  }

  /** Short text for the button, e.g. "24 min" or "End of song". */
  get label(): string {
    if (this.mode === "endOfSong") return "End of song";
    if (this.mode === "time") {
      return this.left >= 60 ? `${Math.ceil(this.left / 60)} min` : `${this.left}s`;
    }
    return "";
  }

  private keyOf() {
    const n = controls.now;
    return n ? `${n.source}|${n.title}|${n.artist}|${n.album}` : "";
  }

  private run() {
    // Only ticks while a timer is set, so it costs nothing otherwise.
    this.tick = setInterval(() => this.step(), 1000);
  }

  private step() {
    const now = controls.now;
    if (this.mode === "time") {
      this.left = Math.max(0, Math.round((this.endsAt - Date.now()) / 1000));
      if (now?.playing && this.left <= FADE_SECS && this.left > 0) {
        // Fade out gently over the last few seconds.
        if (this.fadeFrom === null) this.fadeFrom = now.volume;
        controls.setVolume(this.fadeFrom * (this.left / FADE_SECS));
      }
      if (this.left <= 0) this.fire();
      return;
    }
    if (this.mode === "endOfSong") {
      if (!now) return this.reset();
      this.left = Math.max(0, Math.round(now.duration - now.position));
      // The next song has started (or the song is about to end): stop here.
      if (this.keyOf() !== this.songKey || (now.playing && now.duration > 0 && now.duration - now.position < 0.8)) {
        this.fire();
      }
    }
  }

  private fire() {
    const volume = this.fadeFrom;
    if (controls.now?.playing) controls.toggle();
    // Put the volume back so it isn't silent next time.
    if (volume !== null) setTimeout(() => controls.setVolume(volume), 600);
    this.reset();
  }

  private reset() {
    if (this.tick) clearInterval(this.tick);
    this.tick = null;
    this.mode = "off";
    this.endsAt = 0;
    this.left = 0;
    this.songKey = "";
    this.fadeFrom = null;
  }
}

export const sleep = new SleepTimer();
