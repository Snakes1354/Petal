<script lang="ts">
  // Makes or changes a Smart Playlist: a name, rules, an order and a limit,
  // with a live count of the songs that match.
  import { untrack } from "svelte";
  import Icon from "./Icon.svelte";
  import { app } from "$lib/state.svelte";
  import { stats } from "$lib/stats.svelte";
  import {
    FIELDS,
    FORMATS,
    PERIODS,
    SORTS,
    TEMPLATES,
    newRule,
    smartFiles,
    type SmartField,
    type SmartPlaylist,
    type SmartRule,
    type SmartSort,
  } from "$lib/smart";

  let { id, onclose }: { id: string | null; onclose: () => void } = $props();

  // The editor works on a copy, taken once when it opens; nothing changes until Save.
  const existing = untrack(() => (id ? app.data.smartPlaylists.find((p) => p.id === id) : undefined));
  const start: Omit<SmartPlaylist, "id"> = existing
    ? structuredClone($state.snapshot(existing))
    : { name: "", match: "all", rules: [newRule("plays")], sort: "mostPlayed", limit: 0 };

  let name = $state(start.name);
  let match = $state(start.match);
  let rules = $state<SmartRule[]>(start.rules);
  let sort = $state<SmartSort>(start.sort);
  let limitOn = $state(start.limit > 0);
  let limit = $state(start.limit > 0 ? start.limit : 50);
  let nameField: HTMLInputElement | undefined = $state();

  const draft = $derived<SmartPlaylist>({ id: id ?? "draft", name, match, rules, sort, limit: limitOn ? Math.max(1, Math.round(limit) || 1) : 0 });
  const plays = stats.perFile();
  const liked = new Set(app.data.likedFiles);
  const count = $derived(smartFiles($state.snapshot(draft) as SmartPlaylist, app.files, { liked, plays, now: new Date() }).length);

  function useTemplate(t: (typeof TEMPLATES)[number]) {
    const p = t.make();
    name = p.name;
    match = p.match;
    rules = p.rules;
    sort = p.sort;
    limitOn = p.limit > 0;
    limit = p.limit > 0 ? p.limit : 50;
  }

  function changeField(i: number, field: SmartField) {
    rules[i] = newRule(field);
  }

  function save() {
    if (!name.trim()) {
      nameField?.focus();
      return;
    }
    const newId = app.saveSmartPlaylist({ ...$state.snapshot(draft), id: id ?? undefined });
    onclose();
    app.go({ kind: "smart", id: newId });
  }

  function onkey(e: KeyboardEvent) {
    if (e.key === "Escape") onclose();
  }
</script>

<svelte:window onkeydown={onkey} />

<div class="backdrop" role="presentation" onclick={onclose}>
  <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="smart-title" tabindex="-1" onclick={(e) => e.stopPropagation()} onkeydown={() => {}}>
    <h2 id="smart-title">{id ? "Edit Smart Playlist" : "New Smart Playlist"}</h2>
    <p class="muted small">A playlist that fills itself with songs from My Files that match your rules, and keeps up as you listen and add music.</p>

    {#if !id}
      <div class="templates" role="group" aria-label="Start from">
        {#each TEMPLATES as t}
          <button type="button" class="template" title={t.about} onclick={() => useTemplate(t)}>
            <strong>{t.name}</strong><small class="muted">{t.about}</small>
          </button>
        {/each}
      </div>
    {/if}

    <form onsubmit={(e) => { e.preventDefault(); save(); }}>
      <label class="name">Name<input bind:this={nameField} bind:value={name} maxlength="100" placeholder="e.g. Gym mix" /></label>

      <div class="match">
        Songs must match
        <select aria-label="Match" bind:value={match}>
          <option value="all">all</option>
          <option value="any">any</option>
        </select>
        of these rules:
      </div>

      <div class="rules">
        {#each rules as rule, i}
          {@const f = FIELDS[rule.field]}
          <div class="rule" role="group" aria-label="Rule {i + 1}">
            <select aria-label="Rule {i + 1} what" value={rule.field} onchange={(e) => changeField(i, e.currentTarget.value as SmartField)}>
              {#each Object.entries(FIELDS) as [fid, def]}
                <option value={fid}>{def.label}</option>
              {/each}
            </select>
            <select aria-label="Rule {i + 1} how" bind:value={rule.op}>
              {#each f.ops as [op, label]}
                <option value={op}>{label}</option>
              {/each}
            </select>
            {#if f.value === "text"}
              <input aria-label="Rule {i + 1} text" bind:value={rule.text} maxlength="200" />
            {:else if f.value === "format"}
              <select aria-label="Rule {i + 1} file type" bind:value={rule.text}>
                {#each FORMATS as fmt}<option value={fmt}>{fmt}</option>{/each}
              </select>
            {:else if f.value === "count"}
              <input class="num" type="number" min="0" max="10000" aria-label="Rule {i + 1} times" bind:value={rule.num} />
              <span class="unit">{rule.num === 1 ? "time" : "times"}</span>
              <select aria-label="Rule {i + 1} when" bind:value={rule.period}>
                {#each Object.entries(PERIODS) as [pid, label]}<option value={pid}>{label}</option>{/each}
              </select>
            {:else if f.value === "days" || f.value === "minutes"}
              <input class="num" type="number" min="0" max="100000" aria-label="Rule {i + 1} {f.value}" bind:value={rule.num} />
              <span class="unit">{f.value === "days" ? (rule.num === 1 ? "day" : "days") : rule.num === 1 ? "minute" : "minutes"}</span>
            {/if}
            <button type="button" class="icon-btn remove" aria-label="Remove rule {i + 1}" title="Remove rule" onclick={() => rules.splice(i, 1)}><Icon name="close" size={16} /></button>
          </div>
        {:else}
          <p class="muted small">No rules: every song in My Files.</p>
        {/each}
        <button type="button" class="pill add" onclick={() => rules.push(newRule("artist"))}><Icon name="plus" size={14} />Add rule</button>
      </div>

      <div class="order">
        <label>Order<select aria-label="Order" bind:value={sort}>
          {#each Object.entries(SORTS) as [sid, label]}<option value={sid}>{label}</option>{/each}
        </select></label>
        <label class="limit">
          <input type="checkbox" bind:checked={limitOn} aria-label="Limit the number of songs" />
          Only the first
          <input class="num" type="number" min="1" max="10000" aria-label="How many songs" bind:value={limit} disabled={!limitOn} />
          songs
        </label>
      </div>

      <div class="actions">
        <span class="count" aria-live="polite">{count} song{count === 1 ? "" : "s"} match right now</span>
        <button type="button" class="pill" onclick={onclose}>Cancel</button>
        <button type="submit" class="pill primary" disabled={!name.trim()}>{id ? "Save" : "Make playlist"}</button>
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
    width: min(720px, calc(100vw - 40px));
    max-height: calc(100vh - 40px);
    overflow: auto;
    padding: 22px 24px;
    border-radius: calc(16px * var(--r, 1));
    background: var(--panel);
    color: var(--text);
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.45);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  h2 {
    margin: 0;
    font-size: 20px;
  }
  .small {
    font-size: 13px;
    margin: 0;
  }
  .templates {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
    gap: 8px;
  }
  .template {
    display: flex;
    flex-direction: column;
    gap: 2px;
    text-align: left;
    padding: 10px 12px;
    border-radius: calc(10px * var(--r, 1));
    border: 1px solid var(--line);
    background: var(--panel-2);
    color: var(--text);
    cursor: pointer;
  }
  .template:hover {
    border-color: var(--accent);
  }
  .template small {
    font-size: 12px;
  }
  form {
    display: flex;
    flex-direction: column;
    gap: 14px;
    margin-top: 6px;
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 13px;
    color: var(--muted);
  }
  input,
  select {
    height: 34px;
    padding: 0 10px;
    border-radius: calc(8px * var(--r, 1));
    border: 1px solid var(--line);
    background: var(--bg);
    color: var(--text);
    font: inherit;
    font-size: 14px;
    outline: none;
  }
  input:focus,
  select:focus {
    border-color: var(--accent);
  }
  input[type="checkbox"] {
    height: auto;
    accent-color: var(--accent);
  }
  .num {
    width: 84px;
  }
  .match {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 14px;
  }
  .rules {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .rule {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .rule input:not(.num) {
    flex: 1;
    min-width: 140px;
  }
  .unit {
    font-size: 14px;
    color: var(--muted);
  }
  .remove {
    margin-left: auto;
  }
  .add {
    align-self: flex-start;
  }
  .order {
    display: flex;
    align-items: flex-end;
    gap: 20px;
    flex-wrap: wrap;
  }
  .limit {
    flex-direction: row;
    align-items: center;
    gap: 8px;
    font-size: 14px;
    color: var(--text);
  }
  .actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
  }
  .count {
    margin-right: auto;
    font-size: 13px;
    color: var(--muted);
  }
  .pill:disabled {
    opacity: 0.5;
  }
</style>
