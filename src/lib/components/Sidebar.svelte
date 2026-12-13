<script lang="ts">
  import Icon, { type IconName } from "./Icon.svelte";
  import { app } from "$lib/state.svelte";
  import { updates } from "$lib/updates.svelte";
  import { importPlaylist } from "$lib/playlistFiles";
  import type { SidebarItemId, View } from "$lib/types";

  const v = $derived(app.view);
  const isFiles = $derived(["files", "artist", "album", "playlist", "smart"].includes(v.kind));

  let naming = $state(false);
  let newName = $state("");

  function create() {
    const id = app.createPlaylist(newName);
    naming = false;
    newName = "";
    app.go({ kind: "playlist", id });
  }

  const tabs: Record<Exclude<SidebarItemId, "filePlaylists">, { label: string; icon: IconName; view: View; active: () => boolean }> = {
    home: { label: "Home", icon: "home", view: { kind: "home" }, active: () => v.kind === "home" },
    spotify: { label: "Spotify", icon: "cloud", view: { kind: "spotify" }, active: () => ["spotify", "spPlaylist", "spAlbum", "spArtist"].includes(v.kind) },
    files: { label: "My Files", icon: "folder", view: { kind: "files", list: "songs" }, active: () => isFiles },
    stats: { label: "Stats", icon: "stats", view: { kind: "stats" }, active: () => v.kind === "stats" },
  };
  // Order and visibility come from Settings → Layout.
  const items = $derived(app.settings.sidebarItems.filter((i) => i.visible));
  const collapsed = $derived(app.settings.sidebarCollapsed);
</script>

<nav class="sidebar glass-pane" class:collapsed>
  <div class="brand">
    <div class="logo"><Icon name="music" size={18} /></div>
    {#if !collapsed}<span>Petal</span>{/if}
  </div>

  {#each items as entry (entry.id)}
    {#if entry.id === "filePlaylists"}
      {#if collapsed}
        <button class="tab" class:active={v.kind === "playlist" || v.kind === "smart" || (v.kind === "files" && v.list === "liked")} title="File Playlists" aria-label="Liked Files and File Playlists" onclick={() => app.go({ kind: "files", list: "liked" })}>
          <Icon name="heart" />
        </button>
      {:else}
        <div class="heading">
          <span>File Playlists</span>
          <span class="heading-buttons">
          <button class="icon-btn small" aria-label="Import a playlist file" title="Import a playlist file (.m3u) from another app" onclick={importPlaylist}>
            <Icon name="import" size={16} />
          </button>
          <button class="icon-btn small" aria-label="New Smart Playlist" title="New Smart Playlist (fills itself from rules)" onclick={() => (app.smartEditor = { id: null })}>
            <Icon name="sparkle" size={16} />
          </button>
          <button class="icon-btn small" aria-label="New File Playlist" title="New File Playlist" onclick={() => (naming = true)}>
            <Icon name="plus" size={16} />
          </button>
          </span>
        </div>

        <div class="lists">
          <button class="item" class:current={v.kind === "files" && v.list === "liked"} onclick={() => app.go({ kind: "files", list: "liked" })}>
            Liked Files
          </button>
          {#each app.data.smartPlaylists as p (p.id)}
            <button class="item ellipsis smart" class:current={v.kind === "smart" && v.id === p.id} title="Smart Playlist: fills itself" onclick={() => app.go({ kind: "smart", id: p.id })}>
              <Icon name="sparkle" size={13} />{p.name}
            </button>
          {/each}
          {#each app.data.filePlaylists as p (p.id)}
            <button class="item ellipsis" class:current={v.kind === "playlist" && v.id === p.id} onclick={() => app.go({ kind: "playlist", id: p.id })}>
              {p.name}
            </button>
          {/each}
          {#if naming}
            <form onsubmit={(e) => { e.preventDefault(); create(); }}>
              <!-- svelte-ignore a11y_autofocus -->
              <input
                autofocus
                placeholder="Playlist name"
                aria-label="New playlist name"
                bind:value={newName}
                onblur={() => (newName.trim() ? create() : (naming = false))}
                onkeydown={(e) => e.key === "Escape" && (naming = false)} />
            </form>
          {/if}
        </div>
      {/if}
    {:else}
      {@const item = tabs[entry.id]}
      <button class="tab" class:active={item.active()} title={collapsed ? item.label : undefined} aria-label={collapsed ? item.label : undefined} onclick={() => app.go(item.view)}>
        <Icon name={item.icon} />{#if !collapsed}{item.label}{/if}
      </button>
    {/if}
  {/each}

  <div class="spacer"></div>
  <button class="tab settings" class:active={v.kind === "settings"} title={collapsed ? "Settings" : undefined} aria-label={collapsed ? "Settings" : undefined} onclick={() => app.go({ kind: "settings" })}>
    <span class="icon-wrap"><Icon name="settings" />{#if updates.available}<span class="dot" title="A new version of Petal is ready"></span>{/if}</span>{#if !collapsed}Settings{/if}
  </button>
  <button
    class="tab collapse"
    title={collapsed ? "Show the full sidebar" : "Shrink the sidebar to icons"}
    aria-label={collapsed ? "Show the full sidebar" : "Shrink the sidebar to icons"}
    onclick={() => { app.settings.sidebarCollapsed = !collapsed; app.saveSettings(); }}>
    <Icon name={collapsed === (app.settings.sidebarSide === "right") ? "chevronLeft" : "chevronRight"} />{#if !collapsed}<span class="muted small-text">Shrink</span>{/if}
  </button>
</nav>

<style>
  nav {
    width: 232px;
    flex-shrink: 0;
    padding: 18px 12px 12px;
    display: flex;
    flex-direction: column;
    gap: 4px;
    background: var(--panel);
    min-height: 0;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0 8px 16px;
    font-size: 21px;
    font-weight: 700;
    letter-spacing: -0.02em;
  }
  .logo {
    width: 32px;
    height: 32px;
    border-radius: calc(9px * var(--r, 1));
    background: var(--accent);
    color: var(--on-accent);
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .tab {
    height: 42px;
    border: 0;
    border-radius: calc(10px * var(--r, 1));
    padding: 0 12px;
    display: flex;
    align-items: center;
    gap: 12px;
    background: transparent;
    color: var(--muted);
    font-weight: 600;
    text-align: left;
  }
  .tab:hover {
    color: var(--text);
    background: var(--hover);
  }
  .tab.active {
    background: var(--accent);
    color: var(--on-accent);
  }
  .heading {
    margin: 18px 4px 4px 12px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--muted);
  }
  .small {
    width: 28px;
    height: 28px;
  }
  .lists {
    flex: 0 1 auto;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  .item {
    border: 0;
    background: transparent;
    text-align: left;
    padding: 8px 12px;
    border-radius: calc(8px * var(--r, 1));
    color: var(--muted);
  }
  .item:hover {
    color: var(--text);
    background: var(--hover);
  }
  .heading-buttons {
    display: flex;
    gap: 2px;
  }
  .item.smart :global(svg) {
    vertical-align: -2px;
    margin-right: 6px;
  }
  .item.current {
    color: var(--accent);
  }
  input {
    width: 100%;
    margin-top: 4px;
    padding: 8px 12px;
    border-radius: calc(8px * var(--r, 1));
    border: 1px solid var(--line);
    background: var(--bg);
    outline: none;
  }
  .settings {
    margin-top: 8px;
  }
  .icon-wrap {
    position: relative;
    display: inline-flex;
  }
  .dot {
    position: absolute;
    top: -3px;
    right: -4px;
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: #ff5a5f;
    border: 2px solid var(--panel);
  }
  .spacer {
    flex: 1;
  }
  .collapse {
    height: 34px;
  }
  .small-text {
    font-size: 12px;
    font-weight: 500;
  }
  nav.collapsed {
    width: 68px;
    padding-left: 10px;
    padding-right: 10px;
  }
  nav.collapsed .brand {
    padding: 0 6px 16px;
  }
  nav.collapsed .tab {
    justify-content: center;
    padding: 0;
  }
</style>
