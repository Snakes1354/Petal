<script lang="ts">
  // Step-by-step sign-in: make a free Spotify developer app, paste its
  // Client ID, then sign in in the browser.
  import { openUrl } from "@tauri-apps/plugin-opener";
  import Icon from "./Icon.svelte";
  import { app } from "$lib/state.svelte";
  import { spotify } from "$lib/spotify.svelte";

  const REDIRECT_URI = "http://127.0.0.1:8898/callback";
  let copied = $state(false);

  async function copyRedirect() {
    await navigator.clipboard.writeText(REDIRECT_URI);
    copied = true;
    setTimeout(() => (copied = false), 2000);
  }
  function saveId(e: Event) {
    app.settings.spotifyClientId = (e.currentTarget as HTMLInputElement).value.trim();
    app.saveSettings();
  }
</script>

<div class="page">
  <div class="card glass-pane">
    <div class="badge"><Icon name="cloud" size={26} /></div>
    <h1>Connect Spotify</h1>
    <p class="muted">
      Petal shows your Spotify music and plays it through the Spotify app on this PC, with no ads. It needs Spotify
      Premium, and the Spotify app installed and signed in. Everything you play counts toward your Wrapped.
    </p>
    <p class="muted">
      No Premium? <button class="link" onclick={() => spotify.setPlan("free")}>Use Free mode</button>: pick songs in the
      Spotify app, and Petal shows what's playing and lets you pause and skip. No sign-in needed.
    </p>

    <ol>
      <li>
        <strong>Open Spotify's developer page</strong> and sign in with your Spotify account.
        <button class="pill" onclick={() => openUrl("https://developer.spotify.com/dashboard")}><Icon name="external" size={14} />Open developer page</button>
      </li>
      <li>
        Click <strong>Create app</strong>. Fill it in like this:
        <ul>
          <li>App name: <code>Petal</code></li>
          <li>App description: <code>My music player</code></li>
          <li>
            Redirect URI: <code>{REDIRECT_URI}</code>
            <button class="link" onclick={copyRedirect}>{copied ? "Copied" : "Copy"}</button>
            then click <strong>Add</strong>
          </li>
          <li>Under the APIs question, tick <strong>Web API</strong></li>
        </ul>
        Tick the box to agree to the terms, then click <strong>Save</strong>.
      </li>
      <li>On your new app's page, copy the <strong>Client ID</strong> and paste it here:</li>
    </ol>

    <label class="field">
      <span>Client ID</span>
      <input placeholder="Paste your Client ID" spellcheck="false" value={app.settings.spotifyClientId} oninput={saveId} />
    </label>

    <div class="actions">
      <button class="pill primary" disabled={!app.settings.spotifyClientId || spotify.signingIn} onclick={() => spotify.signIn()}>
        {spotify.signingIn ? "Waiting for you in the browser…" : "Sign in to Spotify"}
      </button>
    </div>
    {#if spotify.signingIn}
      <p class="muted small">Your browser opened Spotify's sign-in page. Click <strong>Agree</strong> there, then come back.</p>
    {/if}
    {#if spotify.error}<p class="error">{spotify.error}</p>{/if}
    <p class="muted small">
      The Client ID isn't a password. Your sign-in is kept only on this PC, and you can sign out any time in Settings.
    </p>
  </div>
</div>

<style>
  .page {
    padding: 32px 28px;
    display: flex;
    justify-content: center;
  }
  .card {
    max-width: 640px;
    padding: 30px 32px;
    border-radius: calc(16px * var(--r, 1));
    background: var(--panel);
    display: flex;
    flex-direction: column;
    gap: 12px;
    user-select: text;
  }
  .badge {
    width: 52px;
    height: 52px;
    border-radius: calc(14px * var(--r, 1));
    background: var(--accent);
    color: var(--on-accent);
    display: flex;
    align-items: center;
    justify-content: center;
  }
  h1 {
    font-size: 26px;
  }
  p {
    margin: 0;
    line-height: 1.55;
  }
  ol {
    margin: 4px 0;
    padding-left: 20px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    line-height: 1.55;
  }
  ol > li > .pill {
    margin-top: 6px;
    display: flex;
    width: fit-content;
  }
  ul {
    margin: 6px 0;
    padding-left: 18px;
  }
  code {
    padding: 1px 6px;
    border-radius: calc(4px * var(--r, 1));
    background: var(--bg);
    font-family: Consolas, monospace;
    font-size: 13px;
  }
  .link {
    border: 0;
    background: none;
    color: var(--accent);
    font-weight: 600;
    padding: 0 4px;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .field span {
    font-size: 12px;
    font-weight: 600;
    color: var(--muted);
  }
  .field input {
    height: 42px;
    padding: 0 14px;
    border-radius: calc(10px * var(--r, 1));
    border: 1px solid var(--line);
    background: var(--bg);
    outline: none;
    font-family: Consolas, monospace;
  }
  .actions {
    display: flex;
    gap: 8px;
  }
  .pill:disabled {
    opacity: 0.5;
    cursor: default;
  }
  .small {
    font-size: 12px;
  }
  .error {
    color: #ff8a8a;
    font-size: 13px;
  }
</style>
