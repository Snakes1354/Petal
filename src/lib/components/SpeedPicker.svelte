<script lang="ts">
  // Playback speed for songs from My Files: a "1×" button in the player bar with a small list.
  import { app } from "$lib/state.svelte";
  import { SPEEDS, speedLabel } from "$lib/types";

  let open = $state(false);
  const speed = $derived(app.settings.speed);

  function pick(rate: number) {
    open = false;
    app.settings.speed = rate;
    app.saveSettings();
  }
</script>

<svelte:window onclick={() => (open = false)} onkeydown={(e) => e.key === "Escape" && (open = false)} />

<div class="wrap">
  <button
    class="speed-btn"
    class:on={speed !== 1}
    aria-label="Playback speed: {speedLabel(speed)}"
    title="Playback speed"
    aria-expanded={open}
    onclick={(e) => {
      e.stopPropagation();
      open = !open;
    }}>{speedLabel(speed)}</button>
  {#if open}
    <div class="menu" role="menu" tabindex="-1" onclick={(e) => e.stopPropagation()} onkeydown={() => {}}>
      <div class="label">Playback speed</div>
      {#each [...SPEEDS].reverse() as rate}
        <button role="menuitemradio" aria-checked={rate === speed} class:active={rate === speed} onclick={() => pick(rate)}>
          {speedLabel(rate)}{rate === 1 ? " (normal)" : ""}
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .wrap {
    position: relative;
  }
  .speed-btn {
    min-width: 44px;
    height: 32px;
    padding: 0 8px;
    border: 0;
    border-radius: calc(8px * var(--r, 1));
    background: none;
    color: var(--muted);
    font-size: 13px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    cursor: pointer;
  }
  .speed-btn:hover {
    color: var(--text);
    background: var(--hover);
  }
  .speed-btn.on {
    color: var(--accent);
  }
  .menu {
    position: absolute;
    bottom: 44px;
    right: 0;
    z-index: 50;
    width: 150px;
    padding: 6px;
    border-radius: calc(10px * var(--r, 1));
    background: var(--panel-2);
    border: 1px solid var(--line);
    box-shadow: 0 12px 32px var(--shadow);
    display: flex;
    flex-direction: column;
  }
  /* With the player bar at the top, the list opens downwards. */
  :global(.bar-top) .menu {
    bottom: auto;
    top: 44px;
  }
  .menu button {
    border: 0;
    background: none;
    text-align: left;
    padding: 7px 10px;
    border-radius: calc(6px * var(--r, 1));
    color: var(--text);
    cursor: pointer;
  }
  .menu button:hover {
    background: var(--hover);
  }
  .menu button.active {
    color: var(--accent);
    font-weight: 600;
  }
  .label {
    padding: 6px 10px;
    font-size: 12px;
    color: var(--muted);
  }
</style>
