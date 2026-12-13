<script lang="ts">
  // Edit Song Details: title, artist, album, track number and Cover Art,
  // saved into the song file itself (so other music apps see them too).
  import { onMount } from "svelte";
  import { invoke, convertFileSrc } from "@tauri-apps/api/core";
  import { open } from "@tauri-apps/plugin-dialog";
  import Cover from "./Cover.svelte";
  import { app } from "$lib/state.svelte";
  import { player } from "$lib/player.svelte";
  import type { LocalFile } from "$lib/types";

  let { path, onclose }: { path: string; onclose: () => void } = $props();

  type CoverChange = { kind: "keep" } | { kind: "remove" } | { kind: "set"; path: string };
  let title = $state("");
  let artist = $state("");
  let album = $state("");
  let track = $state("");
  let hasCoverInside = $state(false);
  let cover = $state<CoverChange>({ kind: "keep" });
  let preview = $state<string | null>(null);
  let loading = $state(true);
  let saving = $state(false);
  let error = $state<string | null>(null);
  let firstField = $state<HTMLInputElement>();

  const fileName = $derived(path.split(/[\\/]/).pop() ?? path);

  onMount(async () => {
    try {
      const d = await invoke<{ title: string; artist: string; album: string; trackNumber: number | null; hasCoverInside: boolean }>("song_details", { path });
      title = d.title;
      artist = d.artist;
      album = d.album;
      track = d.trackNumber ? String(d.trackNumber) : "";
      hasCoverInside = d.hasCoverInside;
    } catch (e) {
      error = String(e);
    }
    loading = false;
    queueMicrotask(() => firstField?.focus());
  });

  async function pickPicture() {
    const picked = await open({ title: "Choose a cover picture", filters: [{ name: "Pictures", extensions: ["jpg", "jpeg", "png", "webp"] }] });
    if (typeof picked !== "string") return;
    try {
      await invoke("allow_picture", { path: picked });
      preview = convertFileSrc(picked);
      cover = { kind: "set", path: picked };
      error = null;
    } catch {
      error = "That picture couldn't be opened.";
    }
  }

  async function save() {
    const n = track.trim() ? Number(track) : null;
    if (n !== null && (!Number.isInteger(n) || n < 1 || n > 999)) {
      error = "The track number should be a whole number, like 3.";
      return;
    }
    saving = true;
    error = null;
    try {
      const updated = await player.whileEditing(path, () =>
        invoke<LocalFile>("save_song_details", { path, details: { title, artist, album, trackNumber: n, cover } }),
      );
      app.updateFile(updated, cover.kind !== "keep");
      onclose();
    } catch (e) {
      error = String(e);
    } finally {
      saving = false;
    }
  }

  function onkey(e: KeyboardEvent) {
    if (e.key === "Escape" && !saving) onclose();
  }
</script>

<svelte:window onkeydown={onkey} />

<div class="backdrop" role="presentation" onclick={() => !saving && onclose()}>
  <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="edit-title" tabindex="-1" onclick={(e) => e.stopPropagation()} onkeydown={() => {}}>
    <h2 id="edit-title">Edit song details</h2>
    <p class="muted small ellipsis" title={path}>{fileName}</p>

    <form onsubmit={(e) => { e.preventDefault(); save(); }}>
      <div class="body">
        <div class="cover-col">
          {#if cover.kind === "set" && preview}
            <img class="preview" src={preview} alt="New cover" />
          {:else if cover.kind === "remove"}
            <Cover path={null} size={150} radius={10} />
          {:else}
            <Cover {path} size={150} radius={10} />
          {/if}
          <button type="button" class="pill" disabled={loading || saving} onclick={pickPicture}>Change picture…</button>
          {#if cover.kind !== "keep"}
            <button type="button" class="link" onclick={() => { cover = { kind: "keep" }; preview = null; }}>Undo picture change</button>
          {:else if hasCoverInside}
            <button type="button" class="link" onclick={() => (cover = { kind: "remove" })}>Remove picture</button>
          {/if}
          {#if cover.kind === "remove"}<small class="muted">A cover.jpg in the song's folder would still show.</small>{/if}
        </div>
        <div class="fields">
          <label>Title<input bind:this={firstField} bind:value={title} disabled={loading} placeholder="Empty: the file name is shown" maxlength="300" /></label>
          <label>Artist<input bind:value={artist} disabled={loading} maxlength="300" /></label>
          <label>Album<input bind:value={album} disabled={loading} maxlength="300" /></label>
          <label class="track">Track number<input bind:value={track} disabled={loading} inputmode="numeric" maxlength="3" /></label>
        </div>
      </div>
      <p class="muted small">Saved into the song file itself, so other music apps see the changes too. Nothing else in the file changes.</p>
      {#if error}<p class="error small" role="alert">{error}</p>{/if}
      <div class="actions">
        <button type="button" class="pill" disabled={saving} onclick={onclose}>Cancel</button>
        <button type="submit" class="pill primary" disabled={loading || saving}>{saving ? "Saving…" : "Save"}</button>
      </div>
    </form>
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 100;
    background: rgba(0, 0, 0, 0.5);
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .dialog {
    width: min(620px, calc(100vw - 40px));
    max-height: calc(100vh - 40px);
    overflow: auto;
    padding: 22px 24px;
    border-radius: calc(16px * var(--r, 1));
    background: var(--panel);
    color: var(--text);
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.45);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  h2 {
    margin: 0;
    font-size: 20px;
  }
  .body {
    display: flex;
    gap: 22px;
    margin: 12px 0;
  }
  .cover-col {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    width: 160px;
    flex-shrink: 0;
    text-align: center;
  }
  .preview {
    width: 150px;
    height: 150px;
    object-fit: cover;
    border-radius: calc(10px * var(--r, 1));
  }
  .fields {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 13px;
    color: var(--muted);
  }
  input {
    height: 36px;
    padding: 0 10px;
    border-radius: calc(8px * var(--r, 1));
    border: 1px solid var(--line);
    background: var(--bg);
    color: var(--text);
    font: inherit;
    font-size: 14px;
    outline: none;
  }
  input:focus {
    border-color: var(--accent);
  }
  .track input {
    width: 90px;
  }
  .small {
    font-size: 13px;
    margin: 0;
  }
  .link {
    border: 0;
    background: none;
    padding: 0;
    color: var(--accent);
    font: inherit;
    font-size: 13px;
    cursor: pointer;
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 10px;
  }
</style>
