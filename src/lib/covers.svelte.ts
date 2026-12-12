// Find Missing Covers: asks Rust to look up albums with no Cover Art on
// MusicBrainz / the Cover Art Archive. Off unless the user turns it on,
// because album and artist names are sent to those sites.

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { app } from "./state.svelte";

export interface CoversProgress {
  done: number;
  total: number;
  found: number;
  finished: boolean;
  offline: boolean;
}

class Covers {
  progress = $state<CoversProgress | null>(null);

  async listen() {
    await listen<CoversProgress>("covers-progress", (e) => {
      this.progress = e.payload;
      // New covers: make every cover picture load again.
      if (e.payload.finished && e.payload.found > 0) app.coverVersion++;
    });
  }

  get running() {
    return !!this.progress && !this.progress.finished;
  }

  /** Looks up every album in My Files that has no cover (one song per album is sent). */
  async findNow() {
    const seen = new Set<string>();
    const paths: string[] = [];
    for (const f of app.files) {
      const key = `${f.artist.toLowerCase()}\u001f${f.album.toLowerCase()}`;
      if (seen.has(key) || f.artist === "Unknown artist" || f.album === "Unknown album") continue;
      seen.add(key);
      paths.push(f.path);
    }
    if (!paths.length) return;
    const started = await invoke<boolean>("find_missing_covers", { paths }).catch(() => false);
    if (started) this.progress = { done: 0, total: 0, found: 0, finished: false, offline: false };
  }

  async removeFound() {
    await invoke("clear_found_covers").catch(() => {});
    this.progress = null;
    app.coverVersion++;
  }
}

export const covers = new Covers();

// Each time the Music Folder is read, new albums get looked up (if turned on).
app.onScanned = () => {
  if (app.settings.findCoversOnline && app.files.length) covers.findNow();
};
