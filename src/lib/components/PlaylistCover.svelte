<script lang="ts">
  // A playlist's picture: the one the user chose, or else a collage of the
  // covers of its first four albums (one cover if it has fewer albums).
  import { convertFileSrc } from "@tauri-apps/api/core";
  import { open } from "@tauri-apps/plugin-dialog";
  import Cover from "./Cover.svelte";
  import Icon from "./Icon.svelte";
  import { app } from "$lib/state.svelte";
  import type { LocalFile } from "$lib/types";

  let {
    id,
    files,
    size = 150,
    radius = 14,
    editable = false,
  }: { id: string | null | undefined; files: LocalFile[]; size?: number; radius?: number; /** Show Choose / Remove picture buttons. */ editable?: boolean } = $props();

  const picture = $derived(id ? app.data.playlistPictures[id] : undefined);
  let broken = $state<string | null>(null);

  /** One song from each of the first four albums. */
  const albums = $derived.by(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const f of files) {
      const key = `${f.album}\u0000${f.artist}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(f.path);
      if (out.length === 4) break;
    }
    return out;
  });
  const half = $derived(Math.floor(size / 2));

  let busy = $state(false);
  async function choose() {
    if (!id || busy) return;
    const picked = await open({
      title: "Choose a picture for this playlist",
      filters: [{ name: "Pictures", extensions: ["jpg", "jpeg", "png", "webp"] }],
    });
    if (typeof picked !== "string") return;
    busy = true;
    const err = await app.setPlaylistPicture(id, picked);
    busy = false;
    if (err) app.showToast(err);
  }
</script>

{#if editable && id}
  <div class="wrap" style="width:{size}px;height:{size}px">
    {@render art()}
    <div class="edit">
      <button class="pill small" disabled={busy} onclick={choose}><Icon name="image" size={13} />{picture ? "Change picture" : "Choose picture"}</button>
      {#if picture}
        <button class="pill small" onclick={() => app.removePlaylistPicture(id)}>Use covers</button>
      {/if}
    </div>
  </div>
{:else}
  {@render art()}
{/if}

{#snippet art()}

{#if picture && broken !== picture}
  <img
    class="own"
    src={convertFileSrc(picture)}
    alt=""
    style="width:{size}px;height:{size}px;border-radius:calc({radius}px * var(--r, 1))"
    onerror={() => (broken = picture)} />
{:else if albums.length === 4}
  <div class="grid" role="img" aria-label="Covers of four albums in this playlist" style="width:{half * 2}px;height:{half * 2}px;border-radius:calc({radius}px * var(--r, 1))">
    {#each albums as path (path)}
      <Cover {path} size={half} radius={0} />
    {/each}
  </div>
{:else}
  <Cover path={albums[0]} {size} {radius} />
{/if}
{/snippet}

<style>
  .wrap {
    position: relative;
    flex-shrink: 0;
  }
  .edit {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 8px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    opacity: 0;
    transition: opacity 0.15s;
  }
  .wrap:hover .edit,
  .edit:focus-within {
    opacity: 1;
  }
  .edit .pill {
    font-size: 12px;
    padding: 4px 10px;
    background: var(--panel-2);
    box-shadow: 0 2px 8px var(--shadow);
  }
  .own {
    object-fit: cover;
    flex-shrink: 0;
    display: block;
    background: var(--panel-2);
  }
  .grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    overflow: hidden;
    flex-shrink: 0;
  }
</style>
