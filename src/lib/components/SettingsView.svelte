<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { open } from "@tauri-apps/plugin-dialog";
  import { app } from "$lib/state.svelte";
  import { player } from "$lib/player.svelte";
  import { spotify } from "$lib/spotify.svelte";
  import { save } from "@tauri-apps/plugin-dialog";
  import Icon from "./Icon.svelte";
  import { getVersion } from "@tauri-apps/api/app";
  import { updates } from "$lib/updates.svelte";
  import { cleanSettings, cleanGames } from "$lib/state.svelte";
  import { applyShortcuts, setCloseToTray, setMiniSize, setStartWithWindows } from "$lib/system";
  import { covers } from "$lib/covers.svelte";
  import { EQ_BAND_NAMES, EQ_MAX_DB, EQ_PRESETS } from "$lib/audiograph";
  import { validAppId } from "$lib/discord.svelte";
  import { openUrl } from "@tauri-apps/plugin-opener";
  import {
    SHORTCUT_NAMES,
    THEMES,
    FONTS,
    DEFAULT_SETTINGS,
    LOOK_KEYS,
    NOW_PLAYING_LAYOUTS,
    SIDEBAR_NAMES,
    PLAYER_BUTTON_NAMES,
    SPEEDS,
    speedLabel,
    RESUME_AFTER,
    SONG_COLUMN_NAMES,
    type ShortcutAction,
    type PlayerButtonId,
    type SongColumnId,
    type Settings,
  } from "$lib/types";

  const GLASS_COLOURS = ["#7fb2ff", "#b98cff", "#ff8fc8", "#7fe3c4", "#ffc37a", "#ffffff"];
  const ACCENTS = ["#7c5cff", "#1db98a", "#ff6b3d", "#2f8bff", "#ff2e97", "#f5b301"];

  let failedKeys = $state<ShortcutAction[]>([]);
  let recording = $state<ShortcutAction | null>(null);
  let pictureError = $state<string | null>(null);

  async function chooseFolder() {
    const picked = await open({ directory: true, title: "Choose your Music Folder" });
    if (typeof picked === "string") {
      app.settings.musicFolder = picked;
      app.saveSettings();
      await app.scan();
      player.pruneMissing();
    }
  }

  async function chooseBackground() {
    pictureError = null;
    const picked = await open({
      title: "Choose a background picture",
      filters: [{ name: "Pictures", extensions: ["jpg", "jpeg", "png", "webp"] }],
    });
    if (typeof picked !== "string") return;
    try {
      await invoke("allow_picture", { path: picked });
      app.settings.backgroundImage = picked;
      app.saveSettings();
    } catch (e) {
      pictureError = String(e);
    }
  }

  function set<K extends keyof typeof app.settings>(key: K, value: (typeof app.settings)[K]) {
    app.settings[key] = value;
    app.saveSettings();
  }

  const SECTIONS = [
    { id: "look", name: "Look" },
    { id: "layout", name: "Layout" },
    { id: "playback", name: "Playback" },
    { id: "spotify", name: "Spotify" },
    { id: "discord", name: "Discord" },
    { id: "folder", name: "Music Folder and covers" },
    { id: "keys", name: "Shortcut keys" },
    { id: "startup", name: "Startup and gaming" },
    { id: "updates", name: "Updates" },
    { id: "backup", name: "Backup" },
  ];
  function jump(id: string) {
    document.getElementById(`settings-${id}`)?.scrollIntoView({ behavior: app.settings.effects ? "smooth" : "auto", block: "start" });
  }

  // Shown at the bottom, so it's easy to tell which Petal is installed.
  let version = $state("");
  getVersion().then((v) => (version = v)).catch(() => {});

  const SIZES = [0.8, 0.9, 1, 1.1, 1.25];
  const STEPS = [0.02, 0.05, 0.1, 0.2];

  function moveSidebarItem(i: number, by: number) {
    const list = app.settings.sidebarItems;
    const j = i + by;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    app.saveSettings();
  }
  function toggleSidebarItem(i: number) {
    const list = app.settings.sidebarItems;
    // Keep at least one page in the sidebar, so you can always get around.
    if (list[i].visible && list.filter((x) => x.visible && x.id !== "filePlaylists").length <= 1 && list[i].id !== "filePlaylists") return;
    list[i].visible = !list[i].visible;
    app.saveSettings();
  }
  function togglePlayerButton(id: PlayerButtonId) {
    app.settings.playerButtons[id] = !app.settings.playerButtons[id];
    app.saveSettings();
  }
  function toggleColumn(id: SongColumnId) {
    app.settings.songColumns[id] = !app.settings.songColumns[id];
    app.saveSettings();
  }

  function resetLook() {
    for (const k of LOOK_KEYS) (app.settings as unknown as Record<string, unknown>)[k] = structuredClone(DEFAULT_SETTINGS[k]);
    app.saveSettings();
  }

  // ---- Backup: save the setup to a file, or load one ----
  /** Settings that belong to this PC or account, so they aren't in a setup file. */
  function setGames(list: string[]) {
    app.settings.restGames = cleanGames(list);
    app.saveSettings();
    invoke("set_rest_games", { games: app.settings.restGames });
  }

  /** Programs open right now, shown when "Add a game" is clicked (null = closed). */
  let openPrograms = $state<{ name: string; title: string }[] | null>(null);

  async function addGame() {
    openPrograms = await invoke<{ name: string; title: string }[]>("open_programs").catch(() => []);
  }

  function pickProgram(name: string) {
    setGames([...app.settings.restGames, name]);
    openPrograms = null;
  }

  async function browseForGame() {
    const picked = await open({ title: "Pick the game's program (.exe)", filters: [{ name: "Programs", extensions: ["exe"] }] });
    if (typeof picked === "string") pickProgram(picked);
  }

  const PER_PC: (keyof Settings)[] = ["musicFolder", "backgroundImage", "spotifyClientId", "startWithWindows"];
  let backupMessage = $state<string | null>(null);

  async function saveSetup() {
    backupMessage = null;
    const path = await save({ title: "Save your Petal setup", defaultPath: "Petal setup.json", filters: [{ name: "Petal setup", extensions: ["json"] }] });
    if (!path) return;
    const value: Record<string, unknown> = { ...$state.snapshot(app.settings) };
    for (const k of PER_PC) delete value[k];
    try {
      await invoke("export_setup", { path, value: { petalSetup: 1, settings: value } });
      backupMessage = "Saved.";
    } catch (e) {
      backupMessage = String(e);
    }
  }
  async function loadSetup() {
    backupMessage = null;
    const path = await open({ title: "Load a Petal setup", filters: [{ name: "Petal setup", extensions: ["json"] }] });
    if (typeof path !== "string") return;
    try {
      const file = await invoke<{ petalSetup?: number; settings?: Record<string, unknown> }>("import_setup", { path });
      if (!file || file.petalSetup !== 1 || typeof file.settings !== "object") throw "That file isn't a Petal setup";
      const keep = Object.fromEntries(PER_PC.map((k) => [k, app.settings[k]]));
      app.settings = cleanSettings({ ...file.settings, ...keep });
      app.saveSettings();
      failedKeys = await applyShortcuts();
      invoke("set_auto_rest", { enabled: app.settings.autoRest });
      invoke("set_rest_games", { games: app.settings.restGames });
      invoke("set_close_to_tray", { enabled: app.settings.closeToTray });
      backupMessage = "Loaded.";
    } catch (e) {
      backupMessage = String(e);
    }
  }

  // Shortcut keys: click "Change", then press the new keys.
  const CODE_NAMES: Record<string, string> = { " ": "Space" };
  function describe(keys: string) {
    return keys.replace("Control", "Ctrl").replace(/Arrow(\w+)/, "$1 arrow").split("+").join(" + ");
  }
  async function onKey(e: KeyboardEvent) {
    if (!recording) return;
    e.preventDefault();
    if (e.key === "Escape") {
      recording = null;
      return;
    }
    if (["Control", "Alt", "Shift", "Meta"].includes(e.key)) return;
    const mods = [e.ctrlKey && "Control", e.altKey && "Alt", e.shiftKey && "Shift"].filter(Boolean);
    if (mods.length === 0) return; // a shortcut needs Ctrl, Alt or Shift so normal typing still works
    const key = CODE_NAMES[e.key] ?? e.code;
    app.settings.shortcuts[recording] = [...mods, key].join("+");
    recording = null;
    app.saveSettings();
    failedKeys = await applyShortcuts();
  }
  async function resetShortcuts() {
    app.settings.shortcuts = { ...DEFAULT_SETTINGS.shortcuts };
    app.saveSettings();
    failedKeys = await applyShortcuts();
  }
</script>

<svelte:window onkeydown={onKey} />

<div class="page">
  <h1>Settings</h1>
  <nav class="jump" aria-label="Settings sections">
    {#each SECTIONS as sec}
      <button class="pill" onclick={() => jump(sec.id)}>{sec.name}</button>
    {/each}
  </nav>

  <section class="glass-pane" id="settings-look">
    <h2>Look</h2>
    <div class="row">
      <span>Theme</span>
      <div class="choices wrap">
        {#each THEMES as t}
          <button class="pill" class:primary={app.settings.theme === t.id} aria-pressed={app.settings.theme === t.id} onclick={() => set("theme", t.id)}>{t.name}</button>
        {/each}
      </div>
    </div>
    {#if app.settings.theme === "custom"}
      <div class="row">
        <span>Custom colours <small class="muted">pick your own; Petal mixes the rest</small></span>
        <div class="choices">
          {#each [["background", "Background"], ["panel", "Panels"], ["text", "Text"]] as [key, label]}
            {@const k = key as keyof Settings["customColours"]}
            <label class="colour">
              <input type="color" aria-label="Custom theme {label} colour" value={app.settings.customColours[k]} oninput={(e) => { app.settings.customColours[k] = e.currentTarget.value; app.saveSettings(); }} />
              <small>{label}</small>
            </label>
          {/each}
        </div>
      </div>
    {/if}
    <div class="row">
      <span>Accent colour</span>
      <div class="choices">
        {#each ACCENTS as c}
          <button class="swatch" class:picked={app.settings.accent === c} style="background:{c}" aria-label="Accent colour {c}" aria-pressed={app.settings.accent === c} onclick={() => set("accent", c)}></button>
        {/each}
        <label class="custom" title="Pick any colour">
          <input type="color" aria-label="Pick any accent colour" value={app.settings.accent} oninput={(e) => set("accent", e.currentTarget.value)} />
        </label>
      </div>
    </div>
    <div class="row">
      <span>Font</span>
      <select aria-label="Font" value={app.settings.font} onchange={(e) => set("font", e.currentTarget.value as Settings["font"])}>
        {#each FONTS as f}<option value={f.id} style="font-family:{f.css}">{f.name}</option>{/each}
      </select>
    </div>
    <div class="row">
      <span>Size <small class="muted">makes everything in the window bigger or smaller</small></span>
      <div class="choices">
        {#each SIZES as z}
          <button class="pill" class:primary={app.settings.scale === z} aria-pressed={app.settings.scale === z} onclick={() => set("scale", z)}>{Math.round(z * 100)}%</button>
        {/each}
      </div>
    </div>
    <div class="row">
      <span>Corners</span>
      <div class="choices">
        {#each [["sharp", "Sharp"], ["normal", "Normal"], ["round", "Round"]] as [id, label]}
          <button class="pill" class:primary={app.settings.roundness === id} aria-pressed={app.settings.roundness === id} onclick={() => set("roundness", id as Settings["roundness"])}>{label}</button>
        {/each}
      </div>
    </div>
    <div class="row">
      <span>Card size <small class="muted">albums, artists and playlists</small></span>
      <div class="choices">
        {#each [["small", "Small"], ["medium", "Medium"], ["large", "Large"]] as [id, label]}
          <button class="pill" class:primary={app.settings.cardSize === id} aria-pressed={app.settings.cardSize === id} onclick={() => set("cardSize", id as Settings["cardSize"])}>{label}</button>
        {/each}
      </div>
    </div>
    <div class="row">
      <span>Compact mode <small class="muted">smaller rows, more songs on screen</small></span>
      <input type="checkbox" class="toggle" aria-label="Compact mode" checked={app.settings.compact} onchange={(e) => set("compact", e.currentTarget.checked)} />
    </div>
    <div class="row">
      <span>Effects <small class="muted">blur, shadows and animations; turn off for older PCs</small></span>
      <input type="checkbox" class="toggle" aria-label="Effects" checked={app.settings.effects} onchange={(e) => set("effects", e.currentTarget.checked)} />
    </div>
    <div class="row">
      <span>Glass <small class="muted">see-through frosted panels, like a phone's glass look</small></span>
      <input type="checkbox" class="toggle" aria-label="Glass" checked={app.settings.glass} onchange={(e) => set("glass", e.currentTarget.checked)} />
    </div>
    {#if app.settings.glass}
      <div class="row">
        <span>Glass colour</span>
        <div class="choices">
          {#each GLASS_COLOURS as c}
            <button class="swatch" class:picked={app.settings.glassColour === c} style="background:{c}" aria-label="Glass colour {c}" aria-pressed={app.settings.glassColour === c} onclick={() => set("glassColour", c)}></button>
          {/each}
          <label class="custom" title="Pick any colour">
            <input type="color" aria-label="Pick any glass colour" value={app.settings.glassColour} oninput={(e) => set("glassColour", e.currentTarget.value)} />
          </label>
        </div>
      </div>
      <div class="row">
        <span>Frost <small class="muted">{app.settings.effects ? "from clear to frosted" : "needs Effects on; the glass is plain see-through without it"}</small></span>
        <div class="choices">
          <small class="muted">Clear</small>
          <input type="range" aria-label="Glass frost" min="0" max="40" step="1" disabled={!app.settings.effects} value={app.settings.glassFrost} oninput={(e) => set("glassFrost", +e.currentTarget.value)} />
          <small class="muted">Frosted</small>
        </div>
      </div>
      {#if !app.settings.backgroundImage}
        <p class="muted note">Tip: add a background picture below to see it through the glass.</p>
      {/if}
    {/if}
    <div class="row">
      <span>Background picture</span>
      <div class="choices">
        <button class="pill" onclick={chooseBackground}>{app.settings.backgroundImage ? "Change picture" : "Choose picture"}</button>
        {#if app.settings.backgroundImage}<button class="pill" onclick={() => set("backgroundImage", null)}>Remove</button>{/if}
      </div>
    </div>
    {#if pictureError}<p class="error">{pictureError}</p>{/if}
    {#if app.settings.backgroundImage}
      <div class="row">
        <span>Picture blur {#if !app.settings.effects}<small class="muted">needs Effects on</small>{/if}</span>
        <div class="choices">
          <input type="range" aria-label="Background picture blur" min="0" max="40" step="1" value={app.settings.backgroundBlur} oninput={(e) => set("backgroundBlur", +e.currentTarget.value)} />
          <span class="value">{app.settings.backgroundBlur}</span>
        </div>
      </div>
      <div class="row">
        <span>Picture dimness <small class="muted">higher makes text easier to read</small></span>
        <div class="choices">
          <input type="range" aria-label="Background picture dimness" min="0" max="0.9" step="0.05" value={app.settings.backgroundDim} oninput={(e) => set("backgroundDim", +e.currentTarget.value)} />
          <span class="value">{Math.round(app.settings.backgroundDim * 100)}%</span>
        </div>
      </div>
    {/if}
    <button class="pill" onclick={resetLook}>Reset look and layout</button>
  </section>

  <section class="glass-pane" id="settings-layout">
    <h2>Layout</h2>
    <div class="row top">
      <span>Sidebar <small class="muted">order and which items show</small></span>
      <div class="list">
        {#each app.settings.sidebarItems as item, i (item.id)}
          <div class="list-row" class:off={!item.visible}>
            <label><input type="checkbox" class="toggle" checked={item.visible} onchange={() => toggleSidebarItem(i)} />{SIDEBAR_NAMES[item.id]}</label>
            <button class="icon-btn" aria-label="Move {SIDEBAR_NAMES[item.id]} up" disabled={i === 0} onclick={() => moveSidebarItem(i, -1)}><Icon name="up" size={16} /></button>
            <button class="icon-btn" aria-label="Move {SIDEBAR_NAMES[item.id]} down" disabled={i === app.settings.sidebarItems.length - 1} onclick={() => moveSidebarItem(i, 1)}><Icon name="down" size={16} /></button>
          </div>
        {/each}
      </div>
    </div>
    <div class="row">
      <span>Sidebar side</span>
      <div class="choices">
        {#each [["left", "Left"], ["right", "Right"]] as [id, label]}
          <button class="pill" class:primary={app.settings.sidebarSide === id} aria-pressed={app.settings.sidebarSide === id} onclick={() => set("sidebarSide", id as Settings["sidebarSide"])}>{label}</button>
        {/each}
      </div>
    </div>
    <div class="row">
      <span>Player bar</span>
      <div class="choices">
        {#each [["bottom", "Bottom"], ["top", "Top"]] as [id, label]}
          <button class="pill" class:primary={app.settings.playerBarAt === id} aria-pressed={app.settings.playerBarAt === id} onclick={() => set("playerBarAt", id as Settings["playerBarAt"])}>{label}</button>
        {/each}
      </div>
    </div>
    <div class="row">
      <span>Now Playing layout <small class="muted">Next up shows in Side by side</small></span>
      <div class="choices">
        {#each Object.entries(NOW_PLAYING_LAYOUTS) as [id, label]}
          <button class="pill" class:primary={app.settings.nowPlayingLayout === id} aria-pressed={app.settings.nowPlayingLayout === id} onclick={() => set("nowPlayingLayout", id as Settings["nowPlayingLayout"])}>{label}</button>
        {/each}
      </div>
    </div>
    <div class="row">
      <span>Shrink the sidebar to icons</span>
      <input type="checkbox" class="toggle" aria-label="Shrink the sidebar to icons" checked={app.settings.sidebarCollapsed} onchange={(e) => set("sidebarCollapsed", e.currentTarget.checked)} />
    </div>
    <div class="row top">
      <span>Player bar buttons</span>
      <div class="choices wrap">
        {#each Object.keys(PLAYER_BUTTON_NAMES) as PlayerButtonId[] as id}
          <button class="pill" class:primary={app.settings.playerButtons[id]} aria-pressed={app.settings.playerButtons[id]} onclick={() => togglePlayerButton(id)}>{PLAYER_BUTTON_NAMES[id]}</button>
        {/each}
      </div>
    </div>
    <div class="row">
      <span>Song list columns</span>
      <div class="choices wrap">
        {#each Object.keys(SONG_COLUMN_NAMES) as SongColumnId[] as id}
          <button class="pill" class:primary={app.settings.songColumns[id]} aria-pressed={app.settings.songColumns[id]} onclick={() => toggleColumn(id)}>{SONG_COLUMN_NAMES[id]}</button>
        {/each}
      </div>
    </div>
    <div class="row">
      <span>Mini-Player <small class="muted">Small is a slim bar. Large adds a bigger cover, volume and the next song. You can also switch with the arrow button on the Mini-Player</small></span>
      <div class="choices" role="group" aria-label="Mini-Player size">
        {#each [["small", "Small"], ["large", "Large"]] as const as [id, label]}
          <button class="pill" class:primary={app.settings.miniSize === id} aria-pressed={app.settings.miniSize === id} onclick={() => setMiniSize(id)}>{label}</button>
        {/each}
      </div>
    </div>
    <p class="muted note">To rearrange or hide Home sections, click Customize Home on the Home page.</p>
  </section>

  <section class="glass-pane" id="settings-playback">
    <h2>Playback</h2>
    <div class="row">
      <span>Play songs with a double click <small class="muted">off: one click plays</small></span>
      <input type="checkbox" class="toggle" aria-label="Play songs with a double click" checked={app.settings.doubleClickToPlay} onchange={(e) => set("doubleClickToPlay", e.currentTarget.checked)} />
    </div>
    <div class="row">
      <span>Volume keys change the volume by</span>
      <div class="choices">
        {#each STEPS as step}
          <button class="pill" class:primary={app.settings.volumeStep === step} aria-pressed={app.settings.volumeStep === step} onclick={() => set("volumeStep", step)}>{Math.round(step * 100)}%</button>
        {/each}
      </div>
    </div>
    <div class="row">
      <span>Now Playing background</span>
      <div class="choices">
        {#each [["cover", "Blurred cover"], ["accent", "Accent colour"], ["plain", "Plain"]] as [id, label]}
          <button class="pill" class:primary={app.settings.nowPlayingBackground === id} aria-pressed={app.settings.nowPlayingBackground === id} onclick={() => set("nowPlayingBackground", id as Settings["nowPlayingBackground"])}>{label}</button>
        {/each}
      </div>
    </div>
    <div class="row">
      <span>Show "Next up" in Now Playing</span>
      <input type="checkbox" class="toggle" aria-label="Show Next up in Now Playing" checked={app.settings.showNextUp} onchange={(e) => set("showNextUp", e.currentTarget.checked)} />
    </div>
    <div class="row">
      <span>Crossfade <small class="muted">{app.settings.crossfadeSecs === 0 ? "off: each song plays to the end before the next starts" : `the last ${app.settings.crossfadeSecs} seconds of a song fade into the next one`}. For My Files songs; for Spotify, turn on Crossfade in the Spotify app's settings</small></span>
      <div class="choices">
        <small class="muted">Off</small>
        <input type="range" aria-label="Crossfade seconds" min="0" max="12" step="1" value={app.settings.crossfadeSecs} oninput={(e) => set("crossfadeSecs", +e.currentTarget.value)} />
        <small class="muted crossfade-secs">{app.settings.crossfadeSecs}s</small>
      </div>
    </div>
    <div class="row">
      <span>Gapless albums <small class="muted">songs of one album played in order follow each other with no silence and no Crossfade, so live albums and mixes flow as they should. For My Files songs</small></span>
      <input type="checkbox" class="toggle" aria-label="Gapless albums" checked={app.settings.gapless} onchange={(e) => set("gapless", e.currentTarget.checked)} />
    </div>
    <div class="row">
      <span>Carry on where I stopped <small class="muted">long songs, mixes and audiobooks from My Files start again where you left off. Press Previous to start from the beginning</small></span>
      <div class="choices" role="group" aria-label="Carry on where I stopped">
        {#each RESUME_AFTER as min}
          <button class="pill" class:primary={app.settings.resumeLongerThan === min} aria-pressed={app.settings.resumeLongerThan === min} onclick={() => set("resumeLongerThan", min)}>{min === 0 ? "Off" : `Over ${min} min`}</button>
        {/each}
      </div>
    </div>
    <div class="row">
      <span>Playback speed <small class="muted">slower or faster, with the same pitch. For My Files songs</small></span>
      <div class="choices" role="group" aria-label="Playback speed">
        {#each SPEEDS as rate}
          <button class="pill" class:primary={app.settings.speed === rate} aria-pressed={app.settings.speed === rate} onclick={() => set("speed", rate)}>{speedLabel(rate)}</button>
        {/each}
      </div>
    </div>
    <div class="row">
      <span>Equalizer <small class="muted">more or less bass, middle and treble. For My Files songs; for Spotify, use the equalizer in the Spotify app's settings</small></span>
      <input type="checkbox" class="toggle" aria-label="Equalizer" checked={app.settings.eqOn} onchange={(e) => set("eqOn", e.currentTarget.checked)} />
    </div>
    {#if app.settings.eqOn}
      <div class="eq">
        <div class="choices presets" role="group" aria-label="Equalizer presets">
          {#each Object.entries(EQ_PRESETS) as [id, p]}
            <button class="pill" class:primary={app.settings.eqPreset === id} aria-pressed={app.settings.eqPreset === id} onclick={() => { set("eqGains", [...p.gains]); set("eqPreset", id); }}>{p.name}</button>
          {/each}
          {#if app.settings.eqPreset === "custom"}<span class="pill primary custom-pill">Your own</span>{/if}
        </div>
        <div class="bands">
          {#each EQ_BAND_NAMES as name, i}
            <label class="band">
              <small class="db">{app.settings.eqGains[i] > 0 ? "+" : ""}{app.settings.eqGains[i]} dB</small>
              <input type="range" class="vertical" aria-label="{name} band" min={-EQ_MAX_DB} max={EQ_MAX_DB} step="1" value={app.settings.eqGains[i]} oninput={(e) => { const g = [...app.settings.eqGains]; g[i] = +e.currentTarget.value; set("eqGains", g); set("eqPreset", "custom"); }} />
              <small class="muted">{name}</small>
            </label>
          {/each}
        </div>
        <p class="muted note">Left is bass, right is treble. Petal turns the sound down a little when you boost, so loud songs don't crackle.</p>
      </div>
    {/if}
  </section>

  <section class="glass-pane" id="settings-spotify">
    <h2>Spotify</h2>
    <div class="row">
      <span>My Spotify account <small class="muted">{app.settings.spotifyPlan === "free"
        ? "Free: pick songs in the Spotify app; Petal shows what's playing and can play, pause and skip. Your playlists, Liked Songs and search aren't shown in Petal, because Spotify only allows that with Premium"
        : "Premium: browse your playlists, Liked Songs and search in Petal, and play them from here"}</small></span>
      <div class="choices" role="group" aria-label="My Spotify account">
        <button class="pill" class:primary={app.settings.spotifyPlan === "premium"} aria-pressed={app.settings.spotifyPlan === "premium"} onclick={() => spotify.setPlan("premium")}>Premium</button>
        <button class="pill" class:primary={app.settings.spotifyPlan === "free"} aria-pressed={app.settings.spotifyPlan === "free"} onclick={() => spotify.setPlan("free")}>Free (no Premium)</button>
      </div>
    </div>
    {#if app.settings.spotifyPlan === "free"}
      <div class="row">
        <span>Spotify app <small class="muted">open it to pick what to play. Needs the Spotify app for Windows, signed in</small></span>
        <button class="pill" onclick={() => invoke("start_spotify_app").catch((e) => (spotify.error = String(e)))}>Open Spotify app</button>
      </div>
    {:else}
      {#if spotify.connected}
        <div class="row">
          <span>Signed in as <strong>{spotify.profile?.display_name ?? spotify.profile?.id}</strong>
            {#if spotify.profile?.product && spotify.profile.product !== "premium"}<small class="error">Playing needs Spotify Premium.</small>{/if}
          </span>
          <button class="pill" onclick={() => spotify.signOut()}>Sign out</button>
        </div>
      {:else}
        <div class="row">
          <span>Not signed in</span>
          <button class="pill primary" onclick={() => app.go({ kind: "spotify" })}>Connect Spotify</button>
        </div>
      {/if}
      <div class="row">
        <span>Keep the Spotify app hidden <small class="muted">Petal plays through it; it stays out of sight</small></span>
        <input type="checkbox" class="toggle" aria-label="Keep the Spotify app hidden" checked={app.settings.hideSpotifyApp} onchange={(e) => { set("hideSpotifyApp", e.currentTarget.checked); invoke("set_spotify_app_hidden", { hidden: e.currentTarget.checked }); }} />
      </div>
      <div class="row">
        <span>Spotify app <small class="muted">open it to change its own settings</small></span>
        <button class="pill" onclick={() => invoke("start_spotify_app").catch((e) => (spotify.error = String(e)))}>Show Spotify app</button>
      </div>
    {/if}
    {#if spotify.error}<p class="error">{spotify.error}</p>{/if}
  </section>

  <section class="glass-pane" id="settings-discord">
    <h2>Discord</h2>
    <div class="row">
      <span>Show what I'm listening to on Discord <small class="muted">your Discord profile shows the song, artist and time left while music plays (not while paused). Needs the Discord app open on this PC</small></span>
      <input type="checkbox" class="toggle" aria-label="Show what I'm listening to on Discord" checked={app.settings.discordStatus} onchange={(e) => set("discordStatus", e.currentTarget.checked)} />
    </div>
    {#if app.settings.discordStatus}
      <ol class="steps">
        <li>Open Discord's developer page and sign in with your Discord account. <button class="pill" onclick={() => openUrl("https://discord.com/developers/applications")}><Icon name="external" size={14} />Open developer page</button></li>
        <li>Click <strong>New Application</strong>, name it <code>Petal</code> (Discord will say "Listening to Petal"), tick the box and click <strong>Create</strong>.</li>
        <li>On the page that opens, copy the <strong>Application ID</strong> and paste it here:</li>
      </ol>
      <div class="row">
        <span>Application ID <small class="muted">{!app.settings.discordAppId ? "a long number" : validAppId(app.settings.discordAppId) ? "ready: play a song and look at your Discord profile" : "that doesn't look right: it's a long number, like 1234567890123456789"}</small></span>
        <input class="text" aria-label="Discord Application ID" placeholder="Paste the Application ID" spellcheck="false" inputmode="numeric" value={app.settings.discordAppId} oninput={(e) => set("discordAppId", e.currentTarget.value.replace(/\D/g, "").slice(0, 25))} />
      </div>
      <p class="muted note">Not showing? In Discord, open User Settings → Activity Privacy and turn on "Share your detected activities with others". The Application ID isn't a password; nothing goes through the internet from Petal for this.</p>
    {/if}
  </section>

  <section class="glass-pane" id="settings-folder">
    <h2>Music Folder and covers</h2>
    <div class="row">
      <span class="ellipsis">{app.settings.musicFolder ?? "Not chosen"}</span>
      <div class="choices">
        <button class="pill" onclick={chooseFolder}>Change folder</button>
        <button class="pill" disabled={app.scanning} onclick={() => app.scan().then(() => player.pruneMissing())}>{app.scanning ? "Reading…" : "Re-read folder"}</button>
      </div>
    </div>
    <p class="muted note">Plays MP3, FLAC, M4A, WAV, OGG and Opus files, including those in folders inside it.</p>
    <div class="row">
      <span>Notice new songs by itself <small class="muted">songs you add, remove or rename in the folder show up in Petal within a few seconds, without "Re-read folder"</small></span>
      <input type="checkbox" class="toggle" aria-label="Notice new songs by itself" checked={app.settings.watchFolder} onchange={(e) => set("watchFolder", e.currentTarget.checked)} />
    </div>
    <div class="row">
      <span>Find missing covers online <small class="muted">albums with no cover picture get one from MusicBrainz, a free music database. This sends album and artist names (nothing else) to musicbrainz.org and coverartarchive.org. Your music files aren't changed</small></span>
      <input type="checkbox" class="toggle" aria-label="Find missing covers online" checked={app.settings.findCoversOnline} onchange={(e) => { set("findCoversOnline", e.currentTarget.checked); if (e.currentTarget.checked) covers.findNow(); }} />
    </div>
    {#if app.settings.findCoversOnline || covers.progress}
      <div class="row">
        <span class="covers-status">
          {#if !covers.progress}
            New albums are looked up each time the folder is read.
          {:else if !covers.progress.finished}
            Looking for covers… {covers.progress.done} of {covers.progress.total} albums{covers.progress.found ? `, ${covers.progress.found} found` : ""}
          {:else if covers.progress.offline}
            Couldn't reach MusicBrainz (no internet?). {covers.progress.found ? `Found ${covers.progress.found} before stopping. ` : ""}It tries again next time.
          {:else if covers.progress.total === 0}
            Every album has a cover, or was looked up already.
          {:else}
            Done: found {covers.progress.found} of {covers.progress.total} missing covers.{covers.progress.found < covers.progress.total ? " The rest aren't in MusicBrainz, or their names didn't match; they're tried again in a month." : ""}
          {/if}
        </span>
        <div class="choices">
          <button class="pill" disabled={covers.running || !app.files.length} onclick={() => covers.findNow()}>Find missing covers now</button>
          <button class="pill" disabled={covers.running} onclick={() => covers.removeFound()}>Remove found covers</button>
        </div>
      </div>
    {/if}
    <div class="row">
      <span>Find lyrics online <small class="muted">when a song from My Files has no lyrics, Petal asks LRCLIB, a free lyrics site, as the song plays with lyrics shown. This sends the song's title, artist, album and length (nothing else) to lrclib.net. Found lyrics are kept on this PC; your music files aren't changed. Without this, you can still press "Look online" on a song with no lyrics</small></span>
      <input type="checkbox" class="toggle" aria-label="Find lyrics online" checked={app.settings.lyricsOnline} onchange={(e) => set("lyricsOnline", e.currentTarget.checked)} />
    </div>
  </section>

  <section class="glass-pane" id="settings-keys">
    <h2>Shortcut keys</h2>
    <p class="muted note">These work everywhere, even inside a game. Your keyboard's media keys also work.</p>
    {#each Object.keys(SHORTCUT_NAMES) as ShortcutAction[] as action}
      <div class="row">
        <span>{SHORTCUT_NAMES[action]}</span>
        <div class="choices">
          <kbd class:failed={failedKeys.includes(action)}>{recording === action ? "Press the new keys…" : describe(app.settings.shortcuts[action])}</kbd>
          <button class="pill" onclick={() => (recording = recording === action ? null : action)}>{recording === action ? "Cancel" : "Change"}</button>
        </div>
      </div>
    {/each}
    {#if failedKeys.length}<p class="error">Keys shown in red are already used by another app. Pick different ones.</p>{/if}
    <button class="pill" onclick={resetShortcuts}>Reset to defaults</button>
  </section>

  <section class="glass-pane" id="settings-startup">
    <h2>Startup and gaming</h2>
    <div class="row">
      <span>Open Petal on</span>
      <div class="choices">
        {#each [["last", "Where I left off"], ["home", "Home"], ["spotify", "Spotify"], ["files", "My Files"]] as [id, label]}
          <button class="pill" class:primary={app.settings.startPage === id} aria-pressed={app.settings.startPage === id} onclick={() => set("startPage", id as Settings["startPage"])}>{label}</button>
        {/each}
      </div>
    </div>
    <div class="row">
      <span>Greeting on Home <small class="muted">"Good evening" at the top</small></span>
      <input type="checkbox" class="toggle" aria-label="Greeting on Home" checked={app.settings.showGreeting} onchange={(e) => set("showGreeting", e.currentTarget.checked)} />
    </div>
    {#if app.settings.showGreeting}
      <div class="row">
        <span>Your name in the greeting <small class="muted">optional</small></span>
        <input class="text" maxlength="40" placeholder="Your name" aria-label="Your name in the greeting" value={app.settings.greetingName} oninput={(e) => set("greetingName", e.currentTarget.value)} />
      </div>
    {/if}
    <div class="row">
      <span>The window's close button</span>
      <div class="choices">
        <button class="pill" class:primary={app.settings.closeToTray} aria-pressed={app.settings.closeToTray} onclick={() => setCloseToTray(true)}>Hides to the tray</button>
        <button class="pill" class:primary={!app.settings.closeToTray} aria-pressed={!app.settings.closeToTray} onclick={() => setCloseToTray(false)}>Quits Petal</button>
      </div>
    </div>
    <div class="row">
      <span>Rest while a full-screen game is running <small class="muted">hides Petal to the tray so it doesn't draw anything or cost FPS; music keeps playing</small></span>
      <input type="checkbox" class="toggle" aria-label="Rest while a full-screen game is running" checked={app.settings.autoRest} onchange={(e) => { set("autoRest", e.currentTarget.checked); invoke("set_auto_rest", { enabled: e.currentTarget.checked }); }} />
    </div>
    {#if app.settings.autoRest}
      <div class="row games">
        <span>Games that play in a window <small class="muted">full-screen games are found by themselves; add games you play in a window so Petal rests for them too</small></span>
        <div class="game-list">
          {#each app.settings.restGames as game (game)}
            <span class="game">{game}<button class="icon-btn" aria-label="Remove {game}" title="Remove" onclick={() => setGames(app.settings.restGames.filter((g) => g !== game))}><Icon name="close" /></button></span>
          {/each}
          <button class="pill" onclick={addGame}>Add a game…</button>
        </div>
      </div>
      {#if openPrograms}
        <div class="picker">
          <p class="muted note">Start the game first, then pick it here. These are the programs open right now:</p>
          {#if openPrograms.length === 0}
            <p class="muted note">No other programs are open.</p>
          {/if}
          <div class="program-list">
            {#each openPrograms.filter((p) => !app.settings.restGames.includes(p.name)) as p (p.name)}
              <button class="program" onclick={() => pickProgram(p.name)}><strong>{p.title}</strong><small class="muted">{p.name}</small></button>
            {/each}
          </div>
          <div class="choices">
            <button class="pill" onclick={browseForGame}>Find the game's file instead…</button>
            <button class="pill" onclick={() => (openPrograms = null)}>Cancel</button>
          </div>
        </div>
      {/if}
    {/if}
    <div class="row">
      <span>Start Petal when Windows starts</span>
      <input type="checkbox" class="toggle" aria-label="Start Petal when Windows starts" checked={app.settings.startWithWindows} onchange={(e) => setStartWithWindows(e.currentTarget.checked)} />
    </div>
  </section>

  <section class="glass-pane" id="settings-updates">
    <h2>Updates</h2>
    <div class="row">
      <span>
        {#if updates.status === "ready"}<strong>Petal {updates.version} is downloaded</strong><small class="muted">{app.settings.autoInstallUpdates ? "it installs by itself when you're not using Petal, or when you quit it" : `you have ${version || "an older version"}`}</small>
        {:else if updates.status === "available"}<strong>Petal {updates.version} is ready to install</strong><small class="muted">you have {version || "an older version"}</small>
        {:else if updates.status === "checking"}Looking for a new version…
        {:else if updates.status === "upToDate"}You have the newest Petal ({version})
        {:else if updates.status === "downloading"}Downloading Petal {updates.version}… {updates.progress >= 0 ? `${Math.round(updates.progress * 100)}%` : ""}
        {:else if updates.status === "installing"}Installing. Petal will close and open again by itself.
        {:else}Petal {version}{/if}
      </span>
      <div class="choices">
        {#if updates.available}
          <button class="pill primary" onclick={() => updates.install()}>{updates.status === "ready" ? "Restart now" : "Install and restart"}</button>
        {:else}
          <button class="pill" disabled={updates.status === "checking" || updates.status === "downloading" || updates.status === "installing"} onclick={() => updates.check()}>Check for updates</button>
        {/if}
      </div>
    </div>
    {#if updates.status === "downloading" && updates.progress >= 0}
      <progress max="1" value={updates.progress} aria-label="Download progress"></progress>
    {/if}
    {#if updates.available && updates.notes}<p class="muted note notes">{updates.notes}</p>{/if}
    {#if updates.error}<p class="error">{updates.error}</p>{/if}
    <div class="row">
      <span>Look for updates <small class="muted">when Petal opens and every few hours</small></span>
      <input type="checkbox" class="toggle" aria-label="Look for updates" checked={app.settings.checkForUpdates} onchange={(e) => set("checkForUpdates", e.currentTarget.checked)} />
    </div>
    <div class="row">
      <span>Install updates by itself <small class="muted">downloads quietly, then installs when no music from your files is playing and you haven't touched Petal for a few minutes, or when you quit. Nothing pops up while it installs</small></span>
      <input type="checkbox" class="toggle" aria-label="Install updates by itself" disabled={!app.settings.checkForUpdates} checked={app.settings.autoInstallUpdates} onchange={(e) => set("autoInstallUpdates", e.currentTarget.checked)} />
    </div>
  </section>

  <section class="glass-pane" id="settings-backup">
    <h2>Backup</h2>
    <p class="muted note">Save your look, layout, shortcut keys and other choices to a file, to keep them safe or use them on another PC. Your Music Folder and Spotify sign-in aren't included.</p>
    <div class="choices">
      <button class="pill" onclick={saveSetup}>Save my setup…</button>
      <button class="pill" onclick={loadSetup}>Load a setup…</button>
    </div>
    {#if backupMessage}<p class="note" class:error={backupMessage !== "Saved." && backupMessage !== "Loaded."}>{backupMessage}</p>{/if}
  </section>

  {#if version}<p class="muted note">Petal version {version}</p>{/if}
</div>

<style>
  .page {
    padding: 24px 28px 40px;
    display: flex;
    flex-direction: column;
    gap: 22px;
    max-width: 820px;
  }
  h1 {
    font-size: 32px;
  }
  h2 {
    font-size: 17px;
    margin-bottom: 6px;
  }
  section {
    padding: 18px 20px;
    border-radius: calc(14px * var(--r, 1));
    background: var(--panel);
    display: flex;
    flex-direction: column;
    gap: 10px;
    align-items: flex-start;
  }
  .row {
    width: 100%;
    min-height: 40px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }
  .picker {
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px;
    margin-bottom: 8px;
    border: 1px solid var(--line);
    border-radius: calc(12px * var(--r, 1));
  }
  .program-list {
    display: flex;
    flex-direction: column;
    max-height: 240px;
    overflow-y: auto;
  }
  .program {
    background: none;
    border: 0;
    color: inherit;
    font: inherit;
    cursor: pointer;
    display: flex;
    justify-content: space-between;
    gap: 12px;
    padding: 8px 10px;
    text-align: left;
    border-radius: calc(8px * var(--r, 1));
  }
  .program:hover,
  .program:focus-visible {
    background: var(--panel-2);
  }
  .program strong {
    font-weight: 500;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .game-list {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    align-items: center;
    gap: 8px;
    max-width: 55%;
  }
  .game {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 2px 4px 2px 12px;
    border: 1px solid var(--line);
    border-radius: calc(999px * var(--r, 1));
    font-size: 13px;
  }
  .game .icon-btn {
    width: 26px;
    height: 26px;
  }
  .row > span {
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .choices {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }
  .swatch {
    width: 28px;
    height: 28px;
    border-radius: 50%;
    border: 2px solid transparent;
  }
  .swatch.picked {
    border-color: var(--text);
  }
  .custom input {
    width: 32px;
    height: 32px;
    border: 0;
    padding: 0;
    background: none;
    cursor: pointer;
  }
  .toggle {
    width: 20px;
    height: 20px;
    accent-color: var(--accent);
    cursor: pointer;
  }
  kbd {
    padding: 6px 10px;
    border-radius: calc(6px * var(--r, 1));
    border: 1px solid var(--line);
    background: var(--bg);
    font-family: inherit;
    font-size: 13px;
  }
  kbd.failed,
  .error {
    color: #ff8a8a;
  }
  .note,
  .error {
    margin: 0;
    font-size: 13px;
  }
  .pill:disabled {
    opacity: 0.5;
  }
  .jump {
    position: sticky;
    top: 0;
    z-index: 5;
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding: 8px 0;
    margin: -8px 0 -6px;
    background: var(--bg);
  }
  .jump .pill {
    height: 30px;
    padding: 0 12px;
    font-size: 12px;
  }
  section {
    scroll-margin-top: 64px;
  }
  .choices.wrap {
    flex-wrap: wrap;
    justify-content: flex-end;
    flex-shrink: 1;
  }
  .row.top {
    align-items: flex-start;
  }
  .colour {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    font-size: 11px;
    color: var(--muted);
    cursor: pointer;
  }
  .colour input {
    width: 40px;
    height: 30px;
    border: 1px solid var(--line);
    border-radius: calc(6px * var(--r, 1));
    padding: 2px;
    background: var(--bg);
    cursor: pointer;
  }
  select,
  .text {
    height: 36px;
    min-width: 180px;
    padding: 0 10px;
    border-radius: calc(8px * var(--r, 1));
    border: 1px solid var(--line);
    background: var(--bg);
  }
  .text {
    outline: none;
  }
  .eq {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 4px 0 8px;
  }
  .presets {
    flex-wrap: wrap;
    justify-content: flex-start;
  }
  .custom-pill {
    cursor: default;
  }
  .bands {
    display: flex;
    gap: 8px;
    justify-content: space-around;
    max-width: 520px;
  }
  .band {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    min-width: 64px;
  }
  .band .db {
    font-variant-numeric: tabular-nums;
  }
  .vertical {
    writing-mode: vertical-lr;
    direction: rtl;
    height: 130px;
    width: 28px;
  }
  .steps {
    margin: 4px 0 8px;
    padding-left: 22px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    line-height: 1.5;
  }
  .steps .pill {
    margin-top: 6px;
    display: flex;
    width: fit-content;
  }
  .value {
    width: 40px;
    text-align: right;
    font-size: 13px;
    color: var(--muted);
  }
  progress {
    width: 100%;
    accent-color: var(--accent);
  }
  .notes {
    white-space: pre-line;
    max-height: 160px;
    overflow-y: auto;
  }
  .list {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 260px;
  }
  .list-row {
    display: flex;
    align-items: center;
    gap: 2px;
  }
  .list-row label {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 10px;
    cursor: pointer;
  }
  .list-row.off label {
    color: var(--muted);
  }
  .list-row .icon-btn {
    width: 30px;
    height: 30px;
  }
  .list-row .icon-btn:disabled {
    opacity: 0.3;
  }
</style>
