// Connections to Windows: shortcut keys, the Mini-Player window size,
// starting with Windows, and messages from the tray and Resting.

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { covers } from "./covers.svelte";
import { stats } from "./stats.svelte";
import { getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";
import { register, unregisterAll } from "@tauri-apps/plugin-global-shortcut";
import { enable, disable, isEnabled } from "@tauri-apps/plugin-autostart";
import { app } from "./state.svelte";
import { player } from "./player.svelte";
import { controls } from "./controls.svelte";
import { spotify } from "./spotify.svelte";
import { updates } from "./updates.svelte";
import type { ShortcutAction } from "./types";

/** The Mini-Player window, before the "Size" setting is applied. */
const MINI_SIZES = { small: { w: 480, h: 84 }, large: { w: 460, h: 244 } };
const MIN_FULL = { w: 900, h: 600 };
let sizeBeforeMini: LogicalSize | null = null;

function runAction(action: ShortcutAction) {
  switch (action) {
    case "playPause":
      return controls.toggle();
    case "next":
      return controls.next();
    case "previous":
      return controls.previous();
    case "volumeUp":
      return controls.changeVolume(app.settings.volumeStep);
    case "volumeDown":
      return controls.changeVolume(-app.settings.volumeStep);
  }
}

/**
 * Registers the shortcut keys from Settings. Returns the actions whose key
 * couldn't be registered (usually because another app already uses it).
 */
export async function applyShortcuts(): Promise<ShortcutAction[]> {
  await unregisterAll().catch(() => {});
  const failed: ShortcutAction[] = [];
  for (const [action, keys] of Object.entries(app.settings.shortcuts) as [ShortcutAction, string][]) {
    if (!keys) continue;
    try {
      await register(keys, (e) => {
        if (e.state === "Pressed") runAction(action);
      });
    } catch {
      failed.push(action);
    }
  }
  return failed;
}

export async function setStartWithWindows(on: boolean) {
  try {
    if (on) await enable();
    else await disable();
    app.settings.startWithWindows = await isEnabled();
  } catch {
    app.settings.startWithWindows = false;
  }
  app.saveSettings();
}

export async function enterMini() {
  const w = getCurrentWindow();
  const scale = await w.scaleFactor();
  sizeBeforeMini = (await w.innerSize()).toLogical(scale);
  app.nowPlayingOpen = false;
  app.mini = true;
  await sizeMini();
  await w.setResizable(false);
  await w.setAlwaysOnTop(true);
}

async function sizeMini() {
  const w = getCurrentWindow();
  // Grow with the "Size" setting so the Mini-Player's contents still fit.
  const z = app.settings.scale;
  const m = MINI_SIZES[app.settings.miniSize] ?? MINI_SIZES.small;
  const size = new LogicalSize(Math.round(m.w * z), Math.round(m.h * z));
  await w.setMinSize(size);
  await w.setSize(size);
}

/** Small (a slim bar) or Large (bigger art, volume and the next song). */
export async function setMiniSize(size: "small" | "large") {
  app.settings.miniSize = size;
  app.saveSettings();
  if (app.mini) await sizeMini().catch(() => {});
}

export async function leaveMini() {
  const w = getCurrentWindow();
  app.mini = false;
  await w.setAlwaysOnTop(false);
  await w.setResizable(true);
  await w.setMinSize(new LogicalSize(MIN_FULL.w, MIN_FULL.h));
  await w.setSize(sizeBeforeMini ?? new LogicalSize(1200, 760));
}

export function hideToTray() {
  getCurrentWindow().hide();
}

/** The window's close button: hide to the tray or quit, as set in Settings. */
export function closeButton() {
  if (app.settings.closeToTray) hideToTray();
  else quit();
}

export function setCloseToTray(on: boolean) {
  app.settings.closeToTray = on;
  app.saveSettings();
  invoke("set_close_to_tray", { enabled: on });
}

export function minimize() {
  getCurrentWindow().minimize();
}

export function toggleMaximize() {
  getCurrentWindow().toggleMaximize();
}

export async function quit() {
  player.saveSession();
  stats.saveNow();
  await app.saveDataNow();
  // A downloaded update installs on the way out (Petal closes either way;
  // if the install fails it just quits as normal).
  await updates.installOnQuit().catch(() => {});
  invoke("quit_app");
}

/** Listens for the tray menu and for Resting starting or ending. */
export async function listenToSystem() {
  await listen<string>("control", (e) => {
    if (e.payload === "quit") quit();
    else runAction(e.payload as ShortcutAction);
  });
  await covers.listen();
  // Songs were added, removed or changed in the Music Folder: read it
  // again (after Resting, if a game is running, so the game isn't disturbed).
  let folderChanged = false;
  const refresh = async () => {
    folderChanged = false;
    if (app.scanning) return;
    await app.scan();
    player.pruneMissing();
  };
  await listen("music-folder-changed", () => {
    if (app.resting) folderChanged = true;
    else refresh();
  });
  await listen<boolean>("resting", (e) => {
    app.resting = e.payload;
    if (!e.payload) spotify.refreshNow();
    if (!e.payload && folderChanged) refresh();
  });
  // Catch up with Spotify as soon as Petal is on screen again.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) spotify.refreshNow();
  });
}
