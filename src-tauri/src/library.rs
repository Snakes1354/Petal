//! Reads the Music Folder: finds Local Files, reads their song details,
//! and finds their Cover Art (inside the file, else a Folder Cover).

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use lofty::config::ParseOptions;
use lofty::file::{AudioFile, TaggedFileExt};
use lofty::probe::Probe;
use lofty::tag::{Accessor, ItemKey};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};
use walkdir::WalkDir;

/// File types Petal plays. The webview decodes all of them natively.
pub const AUDIO_EXTENSIONS: [&str; 6] = ["mp3", "flac", "m4a", "wav", "ogg", "opus"];

/// Picture files used as a Folder Cover, in order of preference.
const FOLDER_COVER_NAMES: [&str; 5] = ["cover", "folder", "front", "album", "albumart"];
pub const PICTURE_EXTENSIONS: [&str; 4] = ["jpg", "jpeg", "png", "webp"];

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct LocalFile {
    pub path: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub track_number: Option<u32>,
    pub duration_secs: f64,
    pub format: String,
    /// Modification time, used to skip re-reading unchanged files.
    pub modified: u64,
    /// When the file arrived in the Music Folder (seconds since 1970).
    /// Windows sets a file's creation time when it is copied or downloaded
    /// there, so it says "added" better than the modification time does.
    #[serde(default)]
    pub added: u64,
}

pub fn is_audio(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| AUDIO_EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

fn modified_secs(path: &Path) -> u64 {
    fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn added_secs(path: &Path) -> u64 {
    let meta = fs::metadata(path).ok();
    let secs = |t: std::io::Result<std::time::SystemTime>| {
        t.ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_secs())
    };
    meta.as_ref()
        .and_then(|m| secs(m.created()))
        .or_else(|| meta.as_ref().and_then(|m| secs(m.modified())))
        .unwrap_or(0)
}

/// Reads one file's details. A file with no details falls back to its
/// file name as the title, so it still shows up and plays.
pub fn read_file(path: &Path) -> LocalFile {
    let fallback_title = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Unknown")
        .to_string();
    let format = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_uppercase();

    let mut file = LocalFile {
        path: path.to_string_lossy().into_owned(),
        title: fallback_title,
        artist: "Unknown artist".into(),
        album: "Unknown album".into(),
        track_number: None,
        duration_secs: 0.0,
        format,
        modified: modified_secs(path),
        added: added_secs(path),
    };

    // Pictures aren't needed for the list, so skip them: faster, less memory.
    let tagged = Probe::open(path).and_then(|p| p.options(ParseOptions::new().read_cover_art(false)).read());
    if let Ok(tagged) = tagged {
        file.duration_secs = tagged.properties().duration().as_secs_f64();
        if let Some(tag) = tagged.primary_tag().or_else(|| tagged.first_tag()) {
            if let Some(t) = tag.title().filter(|s| !s.trim().is_empty()) {
                file.title = t.into_owned();
            }
            if let Some(a) = tag.artist().filter(|s| !s.trim().is_empty()) {
                file.artist = a.into_owned();
            }
            if let Some(a) = tag.album().filter(|s| !s.trim().is_empty()) {
                file.album = a.into_owned();
            }
            file.track_number = tag.track();
        }
    }
    file
}

fn cache_path(app: &AppHandle) -> Option<PathBuf> {
    let dir = app.path().app_cache_dir().ok()?;
    fs::create_dir_all(&dir).ok()?;
    Some(dir.join("library.json"))
}

/// Lists every Local File in the Music Folder. Files whose modification
/// time hasn't changed since the last scan come from the cache, so
/// re-opening the app doesn't re-read thousands of files.
#[tauri::command]
pub async fn scan_music_folder(app: AppHandle, folder: String) -> Result<Vec<LocalFile>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = PathBuf::from(&folder);
        if !root.is_dir() {
            return Err(format!("Music Folder not found: {folder}"));
        }
        // Let the webview play files from this folder, and nothing else.
        app.asset_protocol_scope()
            .allow_directory(&root, true)
            .map_err(|e| e.to_string())?;

        let cache_file = cache_path(&app);
        let cached: HashMap<String, LocalFile> = cache_file
            .as_ref()
            .and_then(|p| fs::read_to_string(p).ok())
            .and_then(|t| serde_json::from_str::<Vec<LocalFile>>(&t).ok())
            .map(|v| v.into_iter().map(|f| (f.path.clone(), f)).collect())
            .unwrap_or_default();

        // Unchanged files come from the cache; the rest are read a few at
        // a time in parallel. Few threads, so a game running alongside
        // doesn't notice.
        let mut files: Vec<Option<LocalFile>> = Vec::new();
        let mut to_read: Vec<(usize, PathBuf)> = Vec::new();
        for entry in WalkDir::new(&root).follow_links(true).into_iter().flatten() {
            let path = entry.path();
            if !entry.file_type().is_file() || !is_audio(path) {
                continue;
            }
            let key = path.to_string_lossy().into_owned();
            match cached.get(&key) {
                Some(hit) if hit.modified == modified_secs(path) => {
                    let mut hit = hit.clone();
                    // Saved by an older Petal, before it kept this.
                    if hit.added == 0 {
                        hit.added = added_secs(path);
                    }
                    files.push(Some(hit));
                }
                _ => {
                    to_read.push((files.len(), path.to_path_buf()));
                    files.push(None);
                }
            }
        }
        if !to_read.is_empty() {
            let threads = std::thread::available_parallelism()
                .map(|n| (n.get() / 2).clamp(1, 4))
                .unwrap_or(2);
            let chunk = to_read.len().div_ceil(threads);
            let read: Vec<(usize, LocalFile)> = std::thread::scope(|s| {
                let jobs: Vec<_> = to_read
                    .chunks(chunk)
                    .map(|part| s.spawn(move || part.iter().map(|(i, p)| (*i, read_file(p))).collect::<Vec<_>>()))
                    .collect();
                jobs.into_iter().flat_map(|j| j.join().unwrap_or_default()).collect()
            });
            for (i, f) in read {
                files[i] = Some(f);
            }
        }
        let files: Vec<LocalFile> = files.into_iter().flatten().collect();

        if let Some(p) = cache_file {
            if let Ok(text) = serde_json::to_string(&files) {
                let _ = fs::write(p, text);
            }
        }
        Ok(files)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Lets the webview show one picture the user chose (the background picture).
#[tauri::command]
pub fn allow_picture(app: AppHandle, path: String) -> Result<(), String> {
    let p = PathBuf::from(&path);
    let ok = p
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| PICTURE_EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()))
        .unwrap_or(false);
    if !ok || !p.is_file() {
        return Err("Not a picture file".into());
    }
    app.asset_protocol_scope()
        .allow_file(&p)
        .map_err(|e| e.to_string())
}

fn mime_for(bytes: &[u8]) -> &'static str {
    if bytes.starts_with(&[0x89, b'P', b'N', b'G']) {
        "image/png"
    } else if bytes.len() > 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        "image/webp"
    } else {
        "image/jpeg"
    }
}

fn folder_cover(audio: &Path) -> Option<Vec<u8>> {
    let dir = audio.parent()?;
    let mut found: Vec<(usize, PathBuf)> = fs::read_dir(dir)
        .ok()?
        .flatten()
        .filter_map(|e| {
            let p = e.path();
            let stem = p.file_stem()?.to_str()?.to_ascii_lowercase();
            let ext = p.extension()?.to_str()?.to_ascii_lowercase();
            if !PICTURE_EXTENSIONS.contains(&ext.as_str()) {
                return None;
            }
            let rank = FOLDER_COVER_NAMES.iter().position(|n| *n == stem)?;
            Some((rank, p))
        })
        .collect();
    found.sort_by_key(|(rank, _)| *rank);
    found.into_iter().find_map(|(_, p)| fs::read(p).ok())
}

/// Cover Art for a Local File: the picture inside the file first, then a
/// Folder Cover, then one found online (Find Missing Covers). `None` means
/// the frontend shows the Placeholder Tile.
pub fn cover_art(audio: &Path) -> Option<(Vec<u8>, &'static str)> {
    let bytes = own_cover(audio).or_else(|| crate::covers_online::found_for(audio))?;
    let mime = mime_for(&bytes);
    Some((bytes, mime))
}

/// The picture inside the file, or else a Folder Cover.
pub fn own_cover(audio: &Path) -> Option<Vec<u8>> {
    if !is_audio(audio) || !audio.is_file() {
        return None;
    }
    let embedded = Probe::open(audio)
        .and_then(|p| p.options(ParseOptions::new().read_properties(false)).read())
        .ok()
        .and_then(|tagged| {
        let tag = tagged.primary_tag().or_else(|| tagged.first_tag())?;
        tag.pictures().first().map(|p| p.data().to_vec())
    });
    embedded.or_else(|| folder_cover(audio))
}

/// The song's artist and album as Petal shows them, or `None` if either is unknown.
pub fn artist_and_album(audio: &Path) -> Option<(String, String)> {
    let f = read_file(audio);
    (f.artist != "Unknown artist" && f.album != "Unknown album").then_some((f.artist, f.album))
}

/// After covers were found online: files remembered as having none are looked at again.
pub fn forget_missing_covers() {
    if let Ok(mut set) = NO_COVER.lock() {
        set.clear();
    }
}

/// A picture made into a JPEG at most `size` pixels wide and high; `None` if it isn't a picture.
pub fn shrink_picture(bytes: &[u8], size: u32) -> Option<Vec<u8>> {
    shrink(bytes, size)
}

/// Lyrics for a Local File: a ".lrc" (or ".txt") file with the same name
/// next to the song first, then lyrics saved inside the file, then ones
/// found online earlier. Synced
/// lyrics have "[mm:ss.xx]" times in front of lines; the frontend works
/// that out. `None` means the song has no lyrics.
pub fn find_lyrics(audio: &Path) -> Option<String> {
    const MAX: u64 = 512 * 1024;
    if !is_audio(audio) || !audio.is_file() {
        return None;
    }
    for ext in ["lrc", "LRC", "txt"] {
        let side = audio.with_extension(ext);
        if side.metadata().map(|m| m.is_file() && m.len() < MAX).unwrap_or(false) {
            if let Ok(bytes) = fs::read(&side) {
                let text = String::from_utf8_lossy(&bytes).trim_start_matches('\u{feff}').to_string();
                if !text.trim().is_empty() {
                    return Some(text);
                }
            }
        }
    }
    let inside = Probe::open(audio)
        .and_then(|p| p.options(ParseOptions::new().read_properties(false).read_cover_art(false)).read())
        .ok()
        .and_then(|tagged| {
            tagged.tags().iter().find_map(|t| {
                // MP3 files keep them as "UnsyncLyrics"; FLAC, M4A and others as "Lyrics".
                [ItemKey::Lyrics, ItemKey::UnsyncLyrics]
                    .into_iter()
                    .find_map(|k| t.get_string(k).filter(|s| !s.trim().is_empty()).map(|s| s.to_string()))
            })
        });
    // Last, lyrics found online earlier (Find Lyrics Online).
    inside.or_else(|| crate::lyrics_online::found_for(audio))
}

#[tauri::command]
pub async fn song_lyrics(path: String) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || find_lyrics(Path::new(&path)))
        .await
        .ok()
        .flatten()
}

static NO_COVER: std::sync::LazyLock<std::sync::Mutex<std::collections::HashSet<String>>> =
    std::sync::LazyLock::new(Default::default);

/// Cover Art shrunk to `size` pixels, kept in the cache folder so each
/// picture is only shrunk once. Small pictures load fast and use little
/// memory; a song row shows a 40-pixel tile, not a 1500-pixel original.
pub fn cover_thumbnail(cache_dir: &Path, audio: &Path, size: u32) -> Option<(Vec<u8>, &'static str)> {
    use sha2::{Digest, Sha256};
    if !is_audio(audio) || !audio.is_file() {
        return None;
    }
    let mut hash = Sha256::new();
    hash.update(audio.to_string_lossy().as_bytes());
    hash.update(modified_secs(audio).to_le_bytes());
    hash.update(size.to_le_bytes());
    let name: String = hash.finalize()[..16].iter().map(|b| format!("{b:02x}")).collect();
    let dir = cache_dir.join("covers");
    let cached = dir.join(format!("{name}.jpg"));
    if let Ok(bytes) = fs::read(&cached) {
        return Some((bytes, "image/jpeg"));
    }
    if NO_COVER.lock().map(|set| set.contains(&name)).unwrap_or(false) {
        return None;
    }
    let _ = fs::create_dir_all(&dir);
    let Some((original, mime)) = cover_art(audio) else {
        // Remember there's no picture until Petal closes, so the file
        // isn't read again on every scroll (a Folder Cover added later
        // still shows up next time).
        if let Ok(mut set) = NO_COVER.lock() {
            set.insert(name);
        }
        return None;
    };
    match shrink(&original, size) {
        Some(small) => {
            let _ = fs::write(&cached, &small);
            Some((small, "image/jpeg"))
        }
        // A picture we can't shrink is still shown, just at full size.
        None => Some((original, mime)),
    }
}

fn shrink(bytes: &[u8], size: u32) -> Option<Vec<u8>> {
    let img = image::load_from_memory(bytes).ok()?;
    let img = if img.width() > size || img.height() > size { img.thumbnail(size, size) } else { img };
    let mut out = std::io::Cursor::new(Vec::new());
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 85)
        .encode_image(&img.to_rgb8())
        .ok()?;
    Some(out.into_inner())
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use lofty::config::WriteOptions;
    use lofty::picture::{MimeType, Picture, PictureType};
    use lofty::tag::{Tag, TagExt, TagType};

    /// A one-second silent WAV file with no details.
    pub(crate) fn silent_wav(path: &Path) {
        let rate: u32 = 8000;
        let samples = vec![0u8; rate as usize * 2];
        let mut wav = Vec::new();
        wav.extend(b"RIFF");
        wav.extend((36 + samples.len() as u32).to_le_bytes());
        wav.extend(b"WAVEfmt ");
        wav.extend(16u32.to_le_bytes());
        wav.extend(1u16.to_le_bytes()); // plain PCM
        wav.extend(1u16.to_le_bytes()); // mono
        wav.extend(rate.to_le_bytes());
        wav.extend((rate * 2).to_le_bytes());
        wav.extend(2u16.to_le_bytes());
        wav.extend(16u16.to_le_bytes());
        wav.extend(b"data");
        wav.extend((samples.len() as u32).to_le_bytes());
        wav.extend(samples);
        fs::write(path, wav).unwrap();
    }

    /// A one-second WAV file with a title and a big cover picture inside.
    fn song_with_cover(dir: &Path) -> PathBuf {
        let path = dir.join("song.wav");
        silent_wav(&path);

        let big = image::RgbImage::from_fn(1600, 1600, |x, y| image::Rgb([(x % 256) as u8, (y % 256) as u8, 128]));
        let mut jpeg = std::io::Cursor::new(Vec::new());
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpeg, 95).encode_image(&big).unwrap();

        let mut tag = Tag::new(TagType::Id3v2);
        tag.set_title("Test Song".into());
        tag.set_artist("Test Artist".into());
        tag.push_picture(
            Picture::unchecked(jpeg.into_inner())
                .pic_type(PictureType::CoverFront)
                .mime_type(MimeType::Jpeg)
                .build(),
        );
        tag.save_to_path(&path, WriteOptions::default()).unwrap();
        path
    }

    #[test]
    fn knows_when_a_file_arrived() {
        let dir = std::env::temp_dir().join(format!("petal-added-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let song = dir.join("new.wav");
        silent_wav(&song);
        let now = std::time::SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs();
        let file = read_file(&song);
        assert!(file.added > 0 && file.added <= now + 1 && now - file.added < 120, "added {}", file.added);
        // A cache entry from an older Petal has no arrival time; it reads as 0.
        let old: LocalFile = serde_json::from_str(r#"{"path":"a","title":"t","artist":"a","album":"b","trackNumber":null,"durationSecs":1.0,"format":"WAV","modified":5}"#).unwrap();
        assert_eq!(old.added, 0);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn reads_details_and_makes_small_covers() {
        let dir = std::env::temp_dir().join(format!("petal-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let song = song_with_cover(&dir);

        // Song details still read with pictures skipped.
        let file = read_file(&song);
        assert_eq!(file.title, "Test Song");
        assert_eq!(file.artist, "Test Artist");
        assert!((file.duration_secs - 1.0).abs() < 0.1, "length {}", file.duration_secs);

        // The original picture is big; the small copy is 96 pixels and much lighter.
        let (original, _) = cover_art(&song).expect("cover inside the file");
        let cache = dir.join("cache");
        let (small, mime) = cover_thumbnail(&cache, &song, 96).expect("small cover");
        assert_eq!(mime, "image/jpeg");
        let img = image::load_from_memory(&small).unwrap();
        assert_eq!((img.width(), img.height()), (96, 96));
        assert!(small.len() * 20 < original.len(), "small {} vs original {}", small.len(), original.len());
        println!("original cover {} KB, small copy {} KB", original.len() / 1024, small.len() / 1024);

        // The second time it comes from the cache folder.
        assert_eq!(fs::read_dir(cache.join("covers")).unwrap().count(), 1);
        let (again, _) = cover_thumbnail(&cache, &song, 96).unwrap();
        assert_eq!(again, small);

        // A file with no picture gets the Placeholder Tile (None).
        let plain = dir.join("plain.wav");
        silent_wav(&plain);
        assert_eq!(read_file(&plain).title, "plain");
        assert!(cover_thumbnail(&cache, &plain, 96).is_none());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn finds_lyrics_beside_or_inside_the_song() {
        let dir = std::env::temp_dir().join(format!("petal-lyrics-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        // No lyrics anywhere.
        let plain = dir.join("plain.wav");
        silent_wav(&plain);
        assert!(find_lyrics(&plain).is_none());

        // Lyrics saved inside the file.
        let inside = dir.join("inside.wav");
        silent_wav(&inside);
        let mut tag = Tag::new(TagType::Id3v2);
        tag.insert_text(ItemKey::UnsyncLyrics, "Hello inside".into());
        tag.save_to_path(&inside, WriteOptions::default()).unwrap();
        assert_eq!(find_lyrics(&inside).as_deref(), Some("Hello inside"));

        // A .lrc file next to the song wins.
        fs::write(dir.join("inside.lrc"), "\u{feff}[00:01.00]Hello beside").unwrap();
        assert_eq!(find_lyrics(&inside).as_deref(), Some("[00:01.00]Hello beside"));

        let _ = fs::remove_dir_all(&dir);
    }
}

/// Moves a song to the Recycle Bin (so it can be restored), only if it's
/// a music file inside the Music Folder. Used by Find Duplicates.
pub fn recycle_song(folder: &Path, song: &Path) -> Result<(), String> {
    let root = folder.canonicalize().map_err(|_| "The Music Folder wasn't found.".to_string())?;
    let file = song.canonicalize().map_err(|_| "That song file wasn't found.".to_string())?;
    if !file.starts_with(&root) || !is_audio(&file) || !file.is_file() {
        return Err("Petal only removes music files inside your Music Folder.".into());
    }
    trash::delete(&file).map_err(|e| format!("Couldn't move it to the Recycle Bin: {e}"))
}

#[tauri::command]
pub async fn move_to_recycle_bin(folder: String, path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || recycle_song(Path::new(&folder), Path::new(&path)))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod recycle_tests {
    use super::*;

    #[test]
    fn only_songs_inside_the_music_folder() {
        let base = std::env::temp_dir().join(format!("petal-recycle-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let music = base.join("Music");
        fs::create_dir_all(music.join("Album")).unwrap();
        let song = music.join("Album").join("twice.mp3");
        fs::write(&song, "x").unwrap();
        let notes = music.join("notes.txt");
        fs::write(&notes, "x").unwrap();
        let outside = base.join("outside.mp3");
        fs::write(&outside, "x").unwrap();

        assert!(recycle_song(&music, &notes).is_err());
        assert!(recycle_song(&music, &outside).is_err());
        // "Music/../outside.mp3" is still outside.
        assert!(recycle_song(&music, &music.join("..").join("outside.mp3")).is_err());
        assert!(notes.exists() && outside.exists());

        recycle_song(&music, &song).unwrap();
        assert!(!song.exists());
        let _ = fs::remove_dir_all(&base);
    }
}
