<script lang="ts">
  // One Smart Playlist: its rules in words, and the songs that match them now.
  import Icon from "./Icon.svelte";
  import SongList from "./SongList.svelte";
  import PlaylistCover from "./PlaylistCover.svelte";
  import { app } from "$lib/state.svelte";
  import { player } from "$lib/player.svelte";
  import { exportPlaylist } from "$lib/playlistFiles";
  import { stats } from "$lib/stats.svelte";
  import { describeRule, smartFiles, SORT_SUMMARY } from "$lib/smart";

  let { id }: { id: string } = $props();

  let shown = $state<import("$lib/types").LocalFile[] | undefined>();
  const pl = $derived(app.data.smartPlaylists.find((p) => p.id === id));

  // Play counts change as you listen; the list catches up once a minute
  // (not every second, so it doesn't jump around while you look at it).
  let tick = $state(0);
  $effect(() => {
    const timer = setInterval(() => tick++, 60_000);
    return () => clearInterval(timer);
  });

  const files = $derived.by(() => {
    tick;
    if (!pl) return [];
    return smartFiles(pl, app.files, { liked: new Set(app.data.likedFiles), plays: stats.perFile(), now: new Date() });
  });

  let confirmDelete = $state(false);
</script>

<div class="page">
  <div class="header">
    <PlaylistCover id={pl?.id} {files} editable={!!pl} />
    <div class="info">
      <span class="kicker">Smart Playlist</span>
      <h1 class="ellipsis">{pl?.name ?? "Playlist not found"}</h1>
      {#if pl}
        <span class="muted">
          {files.length} song{files.length === 1 ? "" : "s"} · {SORT_SUMMARY[pl.sort]}{pl.limit ? ` · at most ${pl.limit}` : ""} · fills itself
        </span>
        <p class="rules muted" aria-label="Rules">
          {#if pl.rules.length === 0}
            Every song in My Files
          {:else}
            {pl.rules.length > 1 ? (pl.match === "all" ? "All of: " : "Any of: ") : ""}{pl.rules.map(describeRule).join(pl.match === "all" ? " · " : " · or ")}
          {/if}
        </p>
        <div class="actions">
          <button class="pill primary" disabled={files.length === 0} onclick={() => player.playList(shown ?? files)}><Icon name="play" size={14} />Play</button>
          <button class="pill" onclick={() => (app.smartEditor = { id })}>Edit rules</button>
          <button class="pill" disabled={files.length === 0} title="Save the songs it holds now as a playlist file other music apps can open" onclick={() => exportPlaylist(pl.name, files)}><Icon name="export" size={14} />Export…</button>
          {#if confirmDelete}
            <button class="pill danger" onclick={() => app.deleteSmartPlaylist(id)}>Yes, delete it</button>
            <button class="pill" onclick={() => (confirmDelete = false)}>Keep it</button>
          {:else}
            <button class="pill" onclick={() => (confirmDelete = true)}><Icon name="trash" size={14} />Delete</button>
          {/if}
        </div>
      {/if}
    </div>
  </div>

  <SongList {files} listKey="smart:{id}" bind:shown customLabel="Smart Playlist order" empty={pl ? "No songs match these rules yet." : "This Smart Playlist was deleted."} />
</div>

<style>
  .page {
    height: 100%;
    display: flex;
    flex-direction: column;
    gap: 22px;
    padding: 24px 28px 12px;
  }
  .header {
    display: flex;
    align-items: flex-end;
    gap: 24px;
  }
  .info {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }
  .kicker {
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--muted);
  }
  h1 {
    font-size: 40px;
    letter-spacing: -0.03em;
  }
  .rules {
    margin: 0;
    font-size: 13px;
  }
  .actions {
    display: flex;
    gap: 8px;
    margin-top: 6px;
  }
  .pill:disabled {
    opacity: 0.5;
  }
  .danger {
    background: #c42b1c;
    border-color: #c42b1c;
    color: #fff;
  }
</style>
