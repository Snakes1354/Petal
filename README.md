# Petal

A light, customizable music player for Windows. It plays your Spotify Premium music and the music files on your PC, without ads. It gets out of the way while you game.

## What works now

- **Spotify:** your Home (recently played, top artists, playlists), Spotify Playlists, Liked Songs (♥), search, albums and artists. Make new playlists and add or remove songs. Music plays through the Spotify App on your PC, which Petal keeps hidden, so it counts toward your Spotify Wrapped. Use "Play on another device" to move it to your phone or a speaker. Needs Spotify Premium.
- **No Premium? Free mode** (Settings → Spotify → My Spotify account): pick songs in the Spotify app; Petal shows what's playing and can play, pause and skip it, with no sign-in. Playlists, Liked Songs and search in Petal need Premium, because Spotify only allows other apps to do that for Premium accounts
- **My Files:** plays MP3, FLAC, M4A, WAV, OGG and Opus from your Music Folder, with real Cover Art (from inside the file, or a `cover.jpg` / `folder.jpg` next to it)
- Browse by Songs, Artists and Albums, with search
- **Sort and filter** any song list: by title, artist, album, length, most played or recently added (or click a column name), reversed or not, with "Liked only" and file-type filters. Each playlist remembers its own sort
- **Liked Files** (♥) and **File Playlists** (+ in the sidebar), shown with a collage of their album covers or a picture you choose. Save any playlist as a `.m3u8` file other music apps can open (Export… on the playlist), or bring in `.m3u` / `.m3u8` playlists from other apps (the import button next to File Playlists)
- **Smart Playlists** (✦ in the sidebar): playlists that fill themselves from rules, like "played at least 3 times in the last 7 days", "never played" or "liked but not played in 60 days". Start from a ready-made one or make your own, pick the order and how many songs
- **Home page** you can customize: show, hide and reorder sections
- **Now Playing view** with a big Cover Art and the queue, and **lyrics** that light up line by line (from a `.lrc` file next to the song, or lyrics saved inside it); click a line to jump there. Songs with none can get lyrics from LRCLIB, a free lyrics site ("Look online", or turn on "Find lyrics online"); only the title, artist, album and length are sent
- **Queue page:** see what plays next, drag to reorder, remove songs or clear the rest
- **Crossfade:** songs from My Files fade into each other (0 to 12 seconds, Settings → Playback)
- **Gapless albums:** songs of one album played in order follow each other with no silence (and no Crossfade), so live albums and mixes flow
- **Carry on where you stopped:** long songs, mixes and audiobooks from My Files (over 20 minutes, or what you pick in Settings → Playback) start again where you left off
- **Playback speed:** 0.5× to 2× for songs from My Files, with the same pitch (the 1× button in the player bar)
- **Find missing covers** (off until you turn it on): albums with no Cover Art get one from MusicBrainz and the Cover Art Archive. Only album and artist names are sent; your files aren't changed
- **Discord status:** your Discord profile shows "Listening to" the song playing (Settings → Discord walks you through the one-time setup)
- **Stats:** listening time per day and your top songs, artists and albums, kept only on your PC
- **Petal Wrapped:** your year in Petal, one card at a time (top song, top artists, top album, busiest month and more), from the Stats page
- **Equalizer** (Settings → Playback): five sliders and ready-made presets like Bass boost, Vocal and Late night, for songs from My Files
- **Visualizer:** moving bars on Now Playing that follow the music of songs from My Files (button at the top)
- **Notices new songs by itself:** songs you add to, change in or take out of your Music Folder show up without pressing Refresh
- **Edit song details:** fix a song's title, artist, album, track number or cover picture (right-click a song → Edit details…). Everything else saved in the file is kept
- **Find duplicates** (My Files → Duplicates): songs saved more than once, with the best-quality copy marked; play, show in folder, or move a copy to the Recycle Bin
- **Mini-Player:** a small always-on-top player (button at the top right) with a seek bar and like button; the Large size adds a bigger cover, volume and the next song
- **Make it yours (Settings):** themes (Midnight, Light, OLED Black, Neon, or your own colours), any accent colour, font, size, sharp or round corners, card size, compact mode, Glass mode (see-through frosted panels in a colour you pick, with a tick box to turn it on or off), background picture with blur and dimness; reorder or hide sidebar items, shrink it to icons, or put it on the right; player bar at the bottom or top; three Now Playing layouts (side by side, centred, big cover); pick the player bar buttons and song list columns; one or double click to play; Now Playing background; which page Petal opens on; greeting with your name; what the close button does. Save your whole setup to a file and load it on another PC.
- **Light on your PC:** small cached copies of Cover Art, a fast first scan, an Effects switch to turn off blur and animations, and barely any work while music plays or Petal sits in the tray, even with a huge library
- **Shortcut keys** that work inside games (Ctrl+Alt+Space play/pause, Ctrl+Alt+arrows to skip and change volume), plus media keys
- **Resting:** when a full-screen game is in front (or a game you listed that plays in a window), Petal hides to the tray, stops drawing and frees memory, so it costs no FPS; the music keeps playing
- Closing the window hides Petal to the tray; quit from the tray icon's menu
- Reopens where you left off

## Coming next

- Tell us what you'd like next

## Connecting Spotify

Petal walks you through this on its Spotify page. In short:

1. Go to [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard) and sign in with your Spotify account.
2. Click **Create app**. Name it `Petal`, add the Redirect URI `http://127.0.0.1:8898/callback`, tick **Web API**, agree to the terms and click **Save**.
3. Copy the app's **Client ID** into Petal and click **Sign in to Spotify**.

Your sign-in is saved only on your PC, never in this repository.

## Getting Petal

Download the newest `-setup.exe` from the **Releases** page of this repository (on the right of the repository's main page) and run it.

Windows may say **"Windows protected your PC"** the first time, because the app isn't signed with a paid certificate. Click **More info**, then **Run anyway**. If **Smart App Control** blocks it, it has to be turned off to run Petal (Windows Security → App & browser control).

After that, Petal updates itself. It looks for a new version when it opens and every few hours, downloads it quietly, and installs it when you quit Petal or when no music from your files is playing and you haven't touched Petal for a few minutes. It installs fully in the background: no installer window pops up, and Petal opens again by itself (back in the tray if that's where it was). To choose for yourself instead, turn off **Settings → Updates → Install updates by itself**; **Check for updates** and **Restart now** are there too.

Test builds of every change are also under the **Actions** tab (click a run, then **Petal-Windows-installer** under Artifacts).

### Publishing a new version (for developers)

1. Raise the version in `package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`.
2. Write what changed in `release-notes.md` (shown in Petal's Updates section).
3. Push to `main`. GitHub builds, signs and publishes the release (tag `v<version>`) by itself, and everyone's Petal updates itself. No tag to push. An hourly check publishes any version that was missed, for example one pushed before the secrets below were added.

Signing needs the repository secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (Settings → Secrets and variables → Actions). Without them builds still run, but nothing is published. The matching public key is in `src-tauri/tauri.conf.json`. Never commit the private key.

## For developers

- Built with [Tauri 2](https://tauri.app) (Rust) and SvelteKit (TypeScript).
- `npm install`, then `npm run tauri dev` to run it, `npm run check` to type-check.
- Words used in the code and docs are defined in [GLOSSARY.md](GLOSSARY.md).
