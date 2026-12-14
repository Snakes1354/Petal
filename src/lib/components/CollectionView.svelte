<script lang="ts">
  // One artist, album or File Playlist: a header and its songs.
  import Icon from "./Icon.svelte";
  import Cover from "./Cover.svelte";
  import SongList from "./SongList.svelte";
  import PlaylistCover from "./PlaylistCover.svelte";
  import { app } from "$lib/state.svelte";
  import { player } from "$lib/player.svelte";
  import { exportPlaylist } from "$lib/playlistFiles";
  import type { LocalFile, View } from "$lib/types";

  let { view }: { view: Extract<View, { kind: "artist" | "album" | "playlist" }> } = $props();

  const byTrack = (a: LocalFile, b: LocalFile) =>
    a.album.localeCompare(b.album) || (a.trackNumber ?? 0) - (b.trackNumber ?? 0) || a.title.localeCompare(b.title);

  const playlist = $derived(view.kind === "playlist" ? app.data.filePlaylists.find((p) => p.id === view.id) : undefined);

  const files = $derived.by(() => {
    if (view.kind === "artist") return app.files.filter((f) => f.artist === view.name).sort(byTrack);
    if (view.kind === "album") return app.files.filter((f) => f.album === view.name && f.artist === view.artist).sort(byTrack);
    return playlist ? app.filesFor(playlist.paths) : [];
  });

  const kicker = $derived(view.kind === "artist" ? "Artist" : view.kind === "album" ? `Album · ${view.artist}` : "File Playlist");
  const title = $derived(view.kind === "playlist" ? (playlist?.name ?? "Playlist not found") : view.name);

  let shown = $state<LocalFile[] | undefined>();
  const listKey = $derived(view.kind === "playlist" ? `playlist:${view.id}` : view.kind);

  let renaming = $state(false);
  let newName = $state("");
  let confirmDelete = $state(false);
</script>

<div class="page">
  <div class="header">
    {#if view.kind === "playlist"}
      <PlaylistCover id={playlist?.id} {files} editable={!!playlist} />
    {:else}
      <Cover path={files[0]?.path} size={150} radius={view.kind === "artist" ? 75 : 14} />
    {/if}
    <div class="info">
      <span class="kicker">{kicker}</span>
      {#if renaming && playlist}
        <form onsubmit={(e) => { e.preventDefault(); app.renamePlaylist(playlist.id, newName); renaming = false; }}>
          <!-- svelte-ignore a11y_autofocus -->
          <input autofocus aria-label="Playlist name" bind:value={newName} onblur={() => (renaming = false)} />
        </form>
      {:else}
        <h1 class="ellipsis">{title}</h1>
      {/if}
      <span class="muted">{files.length} song{files.length === 1 ? "" : "s"}</span>
      <div class="actions">
        <button class="pill primary" disabled={files.length === 0} onclick={() => player.playList(shown ?? files)}><Icon name="play" size={14} />Play</button>
        {#if playlist}
          <button class="pill" onclick={() => { newName = playlist.name; renaming = true; }}>Rename</button>
          <button class="pill" disabled={files.length === 0} title="Save as a playlist file other music apps can open" onclick={() => exportPlaylist(playlist.name, files)}><Icon name="export" size={14} />Export…</button>
          {#if confirmDelete}
            <button class="pill danger" onclick={() => app.deletePlaylist(playlist.id)}>Yes, delete it</button>
            <button class="pill" onclick={() => (confirmDelete = false)}>Keep it</button>
          {:else}
            <button class="pill" onclick={() => (confirmDelete = true)}><Icon name="trash" size={14} />Delete</button>
          {/if}
        {/if}
      </div>
    </div>
  </div>

  <SongList
    {files}
    {listKey}
    bind:shown
    customLabel={view.kind === "playlist" ? "Playlist order" : "Album order"}
    playlistId={playlist?.id ?? null}
    showAlbum={view.kind !== "album"}
    empty={playlist ? "Add songs with the ⋯ button next to any song." : "No songs found."} />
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
  input {
    font-size: 28px;
    font-weight: 700;
    padding: 4px 10px;
    border-radius: calc(8px * var(--r, 1));
    border: 1px solid var(--line);
    background: var(--bg);
    outline: none;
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
