<script lang="ts">
  // Find Duplicates: songs saved more than once in the Music Folder, with
  // ways to play each copy, find it on the PC, or move extra copies to the
  // Recycle Bin (where they can be restored from).
  import { invoke } from "@tauri-apps/api/core";
  import { revealItemInDir } from "@tauri-apps/plugin-opener";
  import Icon from "./Icon.svelte";
  import Cover from "./Cover.svelte";
  import { app, formatTime } from "$lib/state.svelte";
  import { player } from "$lib/player.svelte";
  import { findDuplicates } from "$lib/duplicates";
  import type { LocalFile } from "$lib/types";

  const all = $derived(findDuplicates(app.files));
  const hiddenKeys = $derived(new Set(app.data.notDuplicates));
  let showHidden = $state(false);
  const groups = $derived(all.filter((g) => showHidden || !hiddenKeys.has(g.key)));
  const hiddenCount = $derived(all.filter((g) => hiddenKeys.has(g.key)).length);
  let error = $state<string | null>(null);

  const LOSSLESS = ["FLAC", "WAV"];
  /** The one lossless copy among compressed ones, if there's exactly one. */
  function best(files: LocalFile[]) {
    const l = files.filter((f) => LOSSLESS.includes(f.format));
    return l.length === 1 && files.length > l.length ? l[0].path : null;
  }

  /** Where the file is, shown from inside the Music Folder. */
  function place(f: LocalFile) {
    const root = app.settings.musicFolder ?? "";
    const rel = f.path.startsWith(root) ? f.path.slice(root.length).replace(/^[\\/]/, "") : f.path;
    return rel;
  }

  async function recycle(f: LocalFile) {
    if (!confirm(`Move "${place(f)}" to the Recycle Bin?\n\nYou can restore it from the Recycle Bin if you change your mind.`)) return;
    error = null;
    try {
      await player.whileEditing(f.path, async () => {});
      await invoke("move_to_recycle_bin", { folder: app.settings.musicFolder, path: f.path });
      app.files = app.files.filter((x) => x.path !== f.path);
      player.pruneMissing();
    } catch (e) {
      error = String(e);
    }
  }

  function toggleHidden(key: string) {
    const list = app.data.notDuplicates;
    app.data.notDuplicates = list.includes(key) ? list.filter((k) => k !== key) : [...list, key];
    app.saveData();
  }
</script>

<div class="dups">
  <p class="muted intro">
    {#if all.length === 0}
      No duplicates: every song is saved once.
    {:else}
      {all.length - hiddenCount} {all.length - hiddenCount === 1 ? "song is" : "songs are"} saved more than once (same title, artist and length).
      {#if hiddenCount}<button class="link" onclick={() => (showHidden = !showHidden)}>{showHidden ? "Hide" : "Show"} {hiddenCount} marked "not duplicates"</button>{/if}
    {/if}
  </p>
  {#if error}<p class="error" role="alert">{error}</p>{/if}

  {#each groups as g (g.key)}
    {@const top = best(g.files)}
    <section class="group" class:dim={hiddenKeys.has(g.key)} aria-label="{g.title} by {g.artist}">
      <div class="head">
        <div>
          <strong>{g.title}</strong>
          <span class="muted"> · {g.artist} · {g.files.length} copies</span>
        </div>
        <button class="link" onclick={() => toggleHidden(g.key)}>{hiddenKeys.has(g.key) ? "They're duplicates after all" : "Not duplicates"}</button>
      </div>
      {#each g.files as f (f.path)}
        <div class="copy">
          <Cover path={f.path} size={36} radius={6} />
          <div class="where">
            <span class="ellipsis" title={f.path}>{place(f)}</span>
            <small class="muted">{f.album} · {f.format} · {formatTime(f.durationSecs)}{#if top === f.path}<span class="badge">Best quality</span>{/if}</small>
          </div>
          <button class="icon-btn" aria-label="Play {place(f)}" title="Play" onclick={() => player.playOne(f)}><Icon name="play" size={16} /></button>
          <button class="pill small" onclick={() => revealItemInDir(f.path)}>Show in folder</button>
          <button class="pill small danger" onclick={() => recycle(f)}>Move to Recycle Bin</button>
        </div>
      {/each}
    </section>
  {/each}
</div>

<style>
  .dups {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding-bottom: 20px;
  }
  .intro {
    margin: 0;
  }
  .group {
    padding: 12px 14px;
    border-radius: calc(12px * var(--r, 1));
    background: var(--panel);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .group.dim {
    opacity: 0.6;
  }
  .head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 4px;
  }
  .copy {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 48px;
  }
  .where {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .badge {
    margin-left: 8px;
    padding: 1px 7px;
    border-radius: 999px;
    background: var(--accent);
    color: var(--on-accent);
    font-size: 11px;
    font-weight: 600;
  }
  .small {
    font-size: 12px;
    padding: 4px 10px;
    height: auto;
  }
  .danger:hover {
    border-color: #e5484d;
    color: #e5484d;
  }
  .link {
    border: 0;
    background: none;
    padding: 0;
    color: var(--accent);
    font: inherit;
    cursor: pointer;
  }
</style>
