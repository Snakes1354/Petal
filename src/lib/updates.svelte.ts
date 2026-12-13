// In-app updates: Petal looks for a newer version on its GitHub Releases
// page. Updates are signed, and the updater refuses any that weren't signed
// with Petal's own key.
//
// With "Install updates by itself" on (the default), a new version is
// downloaded quietly and installed at a moment it can't get in the way:
// when Petal is quit, or once no Local File is playing, no game is in front
// and nobody has touched Petal for a few minutes. The installer runs silently
// (no window), then Petal opens again by itself, back in the tray if that's
// where it was.

import { check, type Update } from "@tauri-apps/plugin-updater";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { app } from "./state.svelte";
import { player } from "./player.svelte";

export type UpdateStatus =
  | "idle"
  | "checking"
  | "upToDate"
  | "available"
  | "downloading"
  | "ready"
  | "installing"
  | "error";

/** How often a running Petal looks again (it can sit in the tray for days). */
const CHECK_EVERY = 6 * 60 * 60 * 1000;
/** How long nobody must have touched Petal before it updates itself. */
const QUIET_FOR = 3 * 60 * 1000;

class Updates {
  status = $state<UpdateStatus>("idle");
  /** The newer version's number, e.g. "0.4.0". */
  version = $state<string | null>(null);
  /** What changed, as written on the release. */
  notes = $state<string | null>(null);
  /** Download progress from 0 to 1, or -1 when the size isn't known. */
  progress = $state(0);
  error = $state<string | null>(null);
  private found: Update | null = null;
  private lastTouched = Date.now();
  private started = false;

  /** A new version is waiting (shows the dot on Settings). */
  get available() {
    return this.status === "available" || this.status === "ready";
  }

  private get busy() {
    return this.status === "checking" || this.status === "downloading" || this.status === "installing";
  }

  /** Looks for a newer version. `quiet` hides failures (used for the automatic checks). */
  async check(quiet = false) {
    if (this.busy || this.status === "ready") return;
    this.status = "checking";
    this.error = null;
    try {
      const found = await check({ timeout: 20_000 });
      if (found) {
        this.found = found;
        this.version = found.version;
        this.notes = found.body?.trim() || null;
        this.status = "available";
        if (app.settings.autoInstallUpdates) await this.download(true);
      } else {
        this.status = "upToDate";
      }
    } catch (e) {
      this.status = quiet ? "idle" : "error";
      if (!quiet) this.error = "Couldn't check for updates. Check your internet connection and try again. (If no version has been published on GitHub yet, there's nothing to find.)";
      console.warn("update check failed", e);
    }
  }

  /** Fetches the new version without installing it yet. */
  private async download(quiet: boolean) {
    const update = this.found;
    if (!update) return false;
    this.status = "downloading";
    this.progress = 0;
    let total = 0;
    let got = 0;
    try {
      await update.download((event) => {
        if (event.event === "Started") {
          total = event.data.contentLength ?? 0;
          this.progress = total ? 0 : -1;
        } else if (event.event === "Progress") {
          got += event.data.chunkLength;
          if (total) this.progress = Math.min(1, got / total);
        }
      });
      this.status = "ready";
      return true;
    } catch (e) {
      // A failed download is tried again at the next check.
      this.status = quiet ? "available" : "error";
      if (!quiet) this.error = `The update didn't download: ${message(e)}`;
      console.warn("update download failed", e);
      return false;
    }
  }

  /**
   * Installs now. Petal closes; with `restart` the installer opens it again
   * (in the tray if it was hidden there).
   */
  async install(restart = true) {
    if (this.status === "installing") return;
    if (this.status !== "ready" && !(await this.download(false))) return;
    const update = this.found;
    if (!update) return;
    player.saveSession();
    this.status = "installing";
    let hidden = false;
    if (restart) {
      try {
        hidden = !(await getCurrentWindow().isVisible());
      } catch {
        hidden = false;
      }
      await invoke("open_hidden_next_time", { hidden }).catch(() => {});
    }
    try {
      await update.install({ restartAfterInstall: restart });
    } catch (e) {
      if (hidden) await invoke("open_hidden_next_time", { hidden: false }).catch(() => {});
      this.status = "error";
      this.error = `The update didn't install: ${message(e)}`;
    }
  }

  /** Called when Petal is quitting: a downloaded update installs on the way out. */
  async installOnQuit() {
    if (this.status !== "ready" || !app.settings.autoInstallUpdates) return false;
    await this.install(false);
    return true;
  }

  /** Starts the automatic checks, if allowed in Settings. */
  checkSoon() {
    if (this.started) return;
    this.started = true;
    const touched = () => (this.lastTouched = Date.now());
    for (const type of ["pointerdown", "pointermove", "keydown", "wheel"]) {
      window.addEventListener(type, touched, { passive: true });
    }
    const tryNow = () => {
      if (!app.settings.checkForUpdates) return;
      if (app.resting) setTimeout(tryNow, 60_000);
      else this.check(true);
    };
    setTimeout(tryNow, 15_000);
    setInterval(tryNow, CHECK_EVERY);
    setInterval(() => this.installIfQuiet(), 30_000);
  }

  /** The moment a downloaded update can go in without anyone noticing. */
  private installIfQuiet() {
    if (this.status !== "ready" || !app.settings.autoInstallUpdates) return;
    if (app.resting || player.playing) return;
    if (Date.now() - this.lastTouched < QUIET_FOR) return;
    this.install(true);
  }
}

function message(e: unknown) {
  return String((e as Error)?.message ?? e);
}

export const updates = new Updates();
