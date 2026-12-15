# Petal

A personal, customizable music app for Windows that plays Spotify Premium music and the user's own music files, and stays out of the way while games run.

## Sources

**Spotify Song**:
A song played through the user's Spotify Premium account. Counts toward Spotify Wrapped (and toward Petal Wrapped when Petal started it).
_Avoid_: Online song, stream

**Local File**:
A music file (MP3, FLAC, M4A, WAV, OGG, Opus) stored in the Music Folder on the user's PC. Never counts toward Spotify Wrapped; does count toward Petal Wrapped.
_Avoid_: My song, offline song, download

A Local File and a Spotify Song are never treated as the same song, even when they are the same recording.

**Free Mode**:
How Petal works with a Spotify account without Premium (chosen in Settings → Spotify). Songs are picked in the Spotify App; Petal follows what it plays and can play, pause and skip, but can't show the user's Spotify Playlists, Liked Songs or search, like songs or set the volume. The other way is Premium mode, where Petal picks and plays songs itself through the Spotify App.
_Avoid_: Basic mode, lite mode, offline mode

**Spotify App**:
The official Spotify desktop app on the user's PC. It plays every Spotify Song that Petal starts on the PC; Petal keeps it hidden.
_Avoid_: Spotify player, Spotify client

**Device**:
Anything signed in to the user's Spotify account that can play a Spotify Song: the Spotify App on this PC, a phone, a speaker.
_Avoid_: Output, speaker (for all devices)

**Spotify Playlist**:
A playlist of Spotify Songs, saved in the user's Spotify account.
_Avoid_: Online playlist

**File Playlist**:
A playlist of Local Files, saved only on the user's PC.
_Avoid_: Local playlist, offline playlist

**Playlist File**:
A `.m3u` or `.m3u8` file listing songs, which most music apps can open. Petal can save a playlist as one and make a File Playlist from one; songs in it that aren't in the Music Folder are left out.
_Avoid_: M3U (in anything the user reads), playlist export

**Smart Playlist**:
A playlist of Local Files that fills itself from rules the user sets (such as "played at least 3 times in the last 7 days" or "liked"), in an order the user picks, optionally capped at a number of songs. Its songs change by themselves as the user listens and the Music Folder changes; songs can't be added to it or taken out by hand. Saved only on the user's PC.
_Avoid_: Auto playlist, dynamic playlist, filter

**Added**:
When a Local File arrived in the Music Folder (copied, downloaded or moved there), as opposed to when the recording came out or when the file was last changed.
_Avoid_: Date added (as a column name), created, modified

**Liked Songs**:
The user's Spotify list of saved Spotify Songs.

**Liked Files**:
Petal's own list of saved Local Files, kept only on the PC.
_Avoid_: Favourites, liked songs (for files)

**Music Folder**:
The one folder on the PC that Petal reads Local Files from; the user can change it. Petal notices songs added to it, changed or taken out while it runs, unless the user turns that off.
_Avoid_: Library folder

**Song Details**:
The title, artist, album, track number and Cover Art saved inside a Local File. The user can change them in Petal; that changes the file itself, and everything else saved in the file stays as it was.
_Avoid_: Tags, metadata, ID3 (in anything the user reads)

**Duplicate**:
Two or more Local Files that are the same song: same title and artist (ignoring capitals, accents and punctuation) and about the same length. The user can mark a group as "not duplicates", and moving a copy away sends it to the Recycle Bin, never deletes it outright.
_Avoid_: Copy (for the group), double

## Pictures

**Cover Art**:
The picture belonging to an album, shared by every song on that album.
_Avoid_: Photo, album photo, image, thumbnail

**Folder Cover**:
A picture file (such as `cover.jpg` or `folder.jpg`) beside Local Files that stands in as their Cover Art when the files carry none inside them.
_Avoid_: Fallback image

**Found Cover**:
Cover Art that Petal looked up online for an album that had none in its files or folder. Kept by Petal only; the music files are not changed. Only looked up when the user turns it on.
_Avoid_: Downloaded art, online cover

**Playlist Picture**:
The square shown for a File Playlist or Smart Playlist: a picture the user chose for it, or else a collage of the Cover Art of its first four albums (one Cover Art if it has fewer). Petal keeps its own copy of a chosen picture.
_Avoid_: Playlist cover (it isn't Cover Art), thumbnail

**Placeholder Tile**:
The plain music-note square shown when a song has no Cover Art anywhere.
_Avoid_: Default image, blank cover

## Screens and modes

**Main Window**:
The full app window with the library on the left, the page in the middle and the Player Bar along the bottom.

**Player Bar**:
The strip along the bottom of the Main Window with the playing song and its controls.
_Avoid_: Footer, now playing bar

**Mini-Player**:
A small always-on-top window showing the playing song and its controls, in two sizes: Small (a slim bar) and Large (with volume and the next song).
_Avoid_: Widget, compact window

**Now Playing View**:
The full-screen view of the playing song with large Cover Art.
_Avoid_: Full-screen mode

**Queue**:
The songs lined up to play, in order: the one playing and those coming next. The user can reorder it and take songs out on the Queue page.
_Avoid_: Up next (for the whole list), playlist

**Crossfade**:
The end of one Local File fading out while the next fades in, for a length the user picks (off by default).
_Avoid_: Blend, gapless

**Resume Point**:
The place in a long Local File where the user stopped part way through, so it carries on from there the next time it plays. Only songs longer than a length the user picks get one; it is forgotten once the song plays to the end or starts over.
_Avoid_: Bookmark, saved position

**Gapless**:
Songs of one album, played in order, following each other with no silence between them and no Crossfade, so an album that runs on from song to song sounds unbroken. On by default; for Local Files only.
_Avoid_: Seamless, no-gap

**Playback Speed**:
How fast Local Files play, from half to double speed, with the pitch unchanged. Spotify Songs always play at normal speed.
_Avoid_: Tempo, rate

**Equalizer**:
Five sliders that make low, middle and high sounds of Local Files louder or quieter, set by hand or from a Preset (such as Bass boost). Off by default. Spotify Songs are not changed by it.
_Avoid_: EQ (in anything the user reads), sound effects

**Visualizer**:
Moving bars at the bottom of the Now Playing View that follow the music of the playing Local File. Off by default.
_Avoid_: Spectrum, waveform

**Lyrics**:
The words of the playing song, shown on the Now Playing View. Synced Lyrics carry a time for each line, so the line being sung lights up; plain lyrics are shown as text.
_Avoid_: Subtitles, karaoke

**Found Lyrics**:
Lyrics that Petal looked up online (on LRCLIB) for a Local File that had none beside it or inside it. Kept by Petal only; the music files are not changed. Only looked up when the user asks or turns it on.
_Avoid_: Downloaded lyrics, online lyrics

**Sort Order**:
The order a song list is shown in: its own order (a playlist's order, or album track order) or sorted by title, artist, album, length, plays or when Added, either way round. Each playlist keeps its own. Filters (Liked only, a file type) only hide songs for a while and are not kept.
_Avoid_: Arrangement, view

**Discord Status**:
The "Listening to" line on the user's Discord profile, showing the song that is playing (nothing while paused). Off unless the user turns it on.
_Avoid_: Rich presence, activity

**Listening Stats**:
How long the user listened each day and which songs, artists and albums they played most, kept only on the user's PC.
_Avoid_: History, analytics, Wrapped

**Petal Wrapped**:
A look back at one calendar year of Listening Stats, shown one card at a time: listening time, top song, top artists, top album, busiest month and how many different songs. For the current year it covers the year so far. Not the same as Spotify Wrapped, which Spotify makes from Spotify Songs only.
_Avoid_: Wrapped (alone), recap, year in review

**Play**:
One counted listen of a song in Listening Stats: it counts once the song has played for 30 seconds (or half of it, for very short songs).
_Avoid_: Stream, listen (as a count)

**Compact Mode**:
A setting that shrinks rows so more songs fit on screen.

**Resting**:
The state Petal enters while a full-screen program, or one of the user's Listed Games, is in front: hidden in the tray, not drawing, using as little memory as it can, music still playing.
_Avoid_: Game mode, sleep, background mode

**Listed Game**:
A game the user added in Settings so Petal rests for it even when it plays in a window (full-screen games are found without being listed).

**Theme**:
A named set of colours for the whole app (Midnight, Light, OLED Black, Neon, or Custom with the user's own background, panel and text colours), combined with the user's Accent Colour.
_Avoid_: Skin, style

**Sidebar**:
The column on the left of the Main Window with Home, Spotify, My Files, Stats, File Playlists and Settings. The user picks its order and which items show, and can shrink it to icons.
_Avoid_: Menu, navigation

**Effects**:
Blur, shadows and animations. A setting turns them all off, which is lighter on older PCs.
_Avoid_: Animations (for all of them), eye candy

**Glass**:
A look, switched on or off in Settings, where the Sidebar, player bar and other panels become see-through frosted panes tinted with the user's Glass Colour. It works with any Theme. How frosted it is can be changed; with Effects off the panes stay tinted but are not blurred.
_Avoid_: Transparency, blur mode

**Setup File**:
A file holding the user's choices (look, layout, shortcut keys and so on), saved from Settings and loaded on this or another PC. Never holds the Music Folder or the Spotify sign-in.
_Avoid_: Settings file, profile, backup (for the file itself)
