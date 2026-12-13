// Playlist files (.m3u8 / .m3u): save a playlist for other music apps, or
// bring one in from them as a File Playlist.

import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { app } from "./state.svelte";
import type { LocalFile } from "./types";

/** Paths compared the way Windows does: either slash, any letter case. */
const norm = (p: string) => p.replace(/\//g, "\\").toLowerCase();
/** The song's folder and file name, e.g. "album 1\\03 song.mp3". */
const tail = (p: string) => norm(p).split("\\").slice(-2).join("\\");

/**
 * Finds songs from a playlist file in the Music Folder: by full path, or, for
 * a playlist made on another PC or drive, by folder and file name (when only
 * one song matches that way).
 */
export function matchPaths(paths: string[], files: LocalFile[]): { found: string[]; missing: number } {
  const exact = new Map<string, string>();
  const byTail = new Map<string, string | null>();
  for (const f of files) {
    exact.set(norm(f.path), f.path);
    const t = tail(f.path);
    byTail.set(t, byTail.has(t) ? null : f.path);
  }
  const found: string[] = [];
  const seen = new Set<string>();
  let missing = 0;
  for (const p of paths) {
    const hit = exact.get(norm(p)) ?? byTail.get(tail(p)) ?? null;
    if (!hit) missing++;
    else if (!seen.has(hit)) {
      seen.add(hit);
      found.push(hit);
    }
  }
  return { found, missing };
}

/** A name Windows accepts for a file. */
function fileName(name: string) {
  return name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").trim() || "Playlist";
}

/** Asks where to save, then writes the songs as a playlist file. */
export async function exportPlaylist(name: string, files: LocalFile[]) {
  const folder = app.settings.musicFolder;
  const target = await save({
    title: "Save playlist file",
    defaultPath: folder ? `${folder}\\${fileName(name)}.m3u8` : `${fileName(name)}.m3u8`,
    filters: [{ name: "Playlist", extensions: ["m3u8", "m3u"] }],
  });
  if (!target) return;
  try {
    await invoke("export_playlist", {
      path: target,
      songs: files.map((f) => ({ path: f.path, title: f.title, artist: f.artist, durationSecs: f.durationSecs })),
    });
    app.showToast(`Saved "${name}" as a playlist file (${files.length} song${files.length === 1 ? "" : "s"}).`);
  } catch (e) {
    app.showToast(String(e), 7000);
  }
}

/** Asks for a playlist file and makes a File Playlist from the songs in it that are in the Music Folder. */
export async function importPlaylist() {
  const picked = await open({ title: "Open a playlist file", multiple: false, filters: [{ name: "Playlist", extensions: ["m3u8", "m3u"] }] });
  if (!picked || Array.isArray(picked)) return;
  let list: { name: string; paths: string[] };
  try {
    list = await invoke("import_playlist", { path: picked });
  } catch (e) {
    app.showToast(String(e), 7000);
    return;
  }
  const { found, missing } = matchPaths(list.paths, app.files);
  if (found.length === 0) {
    app.showToast(
      list.paths.length === 0 ? "That playlist file has no songs in it." : "None of the songs in that playlist are in your Music Folder, so nothing was added.",
      7000,
    );
    return;
  }
  const taken = new Set(app.data.filePlaylists.map((p) => p.name.toLowerCase()));
  let name = list.name.trim() || "Imported playlist";
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${list.name} (${n})`;
  const id = app.createPlaylist(name, found);
  app.go({ kind: "playlist", id });
  app.showToast(
    `Imported "${name}": ${found.length} song${found.length === 1 ? "" : "s"}.` +
      (missing ? ` ${missing} ${missing === 1 ? "isn't" : "aren't"} in your Music Folder, so ${missing === 1 ? "it was" : "they were"} left out.` : ""),
    7000,
  );
}
