<script lang="ts">
  // Sleep Timer button: pause the music after a while or at the end of the song.
  import Icon from "./Icon.svelte";
  import { sleep } from "$lib/sleep.svelte";
  import { controls } from "$lib/controls.svelte";

  let open = $state(false);
  const CHOICES = [15, 30, 45, 60, 90];

  function toggle(e: MouseEvent) {
    e.stopPropagation();
    open = !open;
  }
  function pickMinutes(m: number) {
    open = false;
    sleep.startMinutes(m);
  }
  function pickEnd() {
    open = false;
    sleep.startEndOfSong();
  }
  function off() {
    open = false;
    sleep.cancel();
  }
</script>

<svelte:window onclick={() => (open = false)} onkeydown={(e) => e.key === "Escape" && (open = false)} />

<div class="wrap">
  <button
    class="icon-btn"
    class:on={sleep.mode !== "off"}
    aria-label="Sleep timer"
    title={sleep.mode === "off" ? "Sleep timer" : `Sleep timer: ${sleep.label}`}
    aria-expanded={open}
    onclick={toggle}>
    <Icon name="moon" />
    {#if sleep.mode === "time"}<span class="left">{sleep.label}</span>{/if}
  </button>
  {#if open}
    <div class="menu" role="menu" tabindex="-1" onclick={(e) => e.stopPropagation()} onkeydown={() => {}}>
      <div class="label">
        {#if sleep.mode === "off"}Pause the music after…{:else}Pausing in {sleep.label}{/if}
      </div>
      {#each CHOICES as m}
        <button role="menuitem" onclick={() => pickMinutes(m)}>{m < 60 ? `${m} minutes` : m === 60 ? "1 hour" : `${m / 60} hours`}</button>
      {/each}
      <button role="menuitem" disabled={!controls.now} onclick={pickEnd}>End of this song</button>
      {#if sleep.mode !== "off"}<button role="menuitem" class="off" onclick={off}>Turn off timer</button>{/if}
    </div>
  {/if}
</div>

<style>
  .wrap {
    position: relative;
  }
  .icon-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  .left {
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }
  .menu {
    position: absolute;
    bottom: 44px;
    right: 0;
    z-index: 50;
    width: 200px;
    padding: 6px;
    border-radius: calc(10px * var(--r, 1));
    background: var(--panel-2);
    border: 1px solid var(--line);
    box-shadow: 0 12px 32px var(--shadow);
    display: flex;
    flex-direction: column;
  }
  :global(.bar-top) .menu {
    bottom: auto;
    top: 44px;
  }
  .menu button {
    border: 0;
    background: none;
    text-align: left;
    padding: 8px 10px;
    border-radius: calc(6px * var(--r, 1));
  }
  .menu button:hover:not(:disabled) {
    background: var(--hover);
  }
  .menu button:disabled {
    opacity: 0.45;
  }
  .menu button.off {
    color: var(--accent);
  }
  .label {
    padding: 6px 10px;
    font-size: 12px;
    color: var(--muted);
  }
</style>
