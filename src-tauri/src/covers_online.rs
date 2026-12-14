//! Find Missing Covers: for albums with no Cover Art in the files or the
//! folder, looks the album up on MusicBrainz (a free, open music database)
//! and downloads its front cover from the Cover Art Archive. Only runs when
//! the user turns it on or asks (Settings → My Files), since it sends album
//! and artist names to those sites. Found covers are kept in Petal's cache
//! folder; nothing is written into the music files.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

/// Where found covers are kept: <app cache>/found-covers/<key>.jpg
static FOUND_DIR: OnceLock<PathBuf> = OnceLock::new();
static RUNNING: AtomicBool = AtomicBool::new(false);

/// Albums looked up with no cover found are tried again after this long.
const RETRY_AFTER_SECS: u64 = 30 * 24 * 60 * 60;

pub fn init(app: &AppHandle) {
    if let Ok(dir) = app.path().app_cache_dir() {
        let _ = FOUND_DIR.set(dir.join("found-covers"));
    }
}

/// The same album always gets the same file name, whichever song asks.
fn album_key(artist: &str, album: &str) -> Option<String> {
    use sha2::{Digest, Sha256};
    let (artist, album) = (artist.trim().to_lowercase(), album.trim().to_lowercase());
    if artist.is_empty() || album.is_empty() || artist == "unknown artist" || album == "unknown album" {
        return None;
    }
    let mut h = Sha256::new();
    h.update(artist.as_bytes());
    h.update([0x1f]);
    h.update(album.as_bytes());
    Some(h.finalize()[..16].iter().map(|b| format!("{b:02x}")).collect())
}

fn found_path(dir: &Path, artist: &str, album: &str) -> Option<PathBuf> {
    Some(dir.join(format!("{}.jpg", album_key(artist, album)?)))
}

/// A cover found online earlier for this song's album, if there is one.
pub fn found_for(audio: &Path) -> Option<Vec<u8>> {
    let dir = FOUND_DIR.get()?;
    if !dir.is_dir() {
        return None;
    }
    let (artist, album) = crate::library::artist_and_album(audio)?;
    fs::read(found_path(dir, &artist, &album)?).ok()
}

#[derive(Clone)]
pub struct Sources {
    pub musicbrainz: String,
    pub cover_art_archive: String,
    /// The shortest wait between two questions to MusicBrainz (it asks for at most one a second).
    pub gap: Duration,
}

impl Default for Sources {
    fn default() -> Self {
        Sources {
            musicbrainz: "https://musicbrainz.org".into(),
            cover_art_archive: "https://coverartarchive.org".into(),
            gap: Duration::from_millis(1100),
        }
    }
}

/// Words with a special meaning in a MusicBrainz search are made plain.
fn escape(text: &str) -> String {
    let mut out = String::new();
    for c in text.chars() {
        if "+-&|!(){}[]^\"~*?:\\/".contains(c) {
            out.push('\\');
        }
        out.push(c);
    }
    out
}

#[derive(Deserialize)]
struct Search {
    #[serde(rename = "release-groups", default)]
    release_groups: Vec<ReleaseGroup>,
}

#[derive(Deserialize)]
struct ReleaseGroup {
    id: String,
    #[serde(default)]
    score: u32,
}

/// Failed to reach the site at all (offline, blocked): not the same as "no cover".
#[derive(Debug)]
pub struct Offline;

pub fn client(proxy: bool) -> reqwest::Client {
    let mut b = reqwest::Client::builder()
        .user_agent(concat!("Petal/", env!("CARGO_PKG_VERSION"), " (https://github.com/Snakes1354/Petal)"))
        .timeout(Duration::from_secs(20));
    if !proxy {
        b = b.no_proxy();
    }
    b.build().unwrap_or_default()
}

/// Looks one album up. `Ok(None)`: the sites were reached but have no cover for it.
pub async fn look_up(
    client: &reqwest::Client,
    src: &Sources,
    artist: &str,
    album: &str,
) -> Result<Option<Vec<u8>>, Offline> {
    let query = format!("releasegroup:\"{}\" AND artist:\"{}\"", escape(album), escape(artist));
    let url = reqwest::Url::parse_with_params(
        &format!("{}/ws/2/release-group/", src.musicbrainz),
        &[("query", query.as_str()), ("fmt", "json"), ("limit", "5")],
    )
    .map_err(|_| Offline)?;
    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|_| Offline)?;
    if !resp.status().is_success() {
        // Too many questions, or the site is down: try again another time.
        return Err(Offline);
    }
    let found: Search = resp.json().await.map_err(|_| Offline)?;
    // Only close matches, so a wrong album's cover isn't shown.
    for rg in found.release_groups.iter().filter(|r| r.score >= 90).take(3) {
        let resp = client
            .get(format!("{}/release-group/{}/front-500", src.cover_art_archive, rg.id))
            .send()
            .await
            .map_err(|_| Offline)?;
        if resp.status() == reqwest::StatusCode::NOT_FOUND {
            continue;
        }
        if !resp.status().is_success() {
            return Err(Offline);
        }
        let bytes = resp.bytes().await.map_err(|_| Offline)?;
        // Kept as a 600-pixel JPEG, checked to be a real picture.
        if let Some(jpeg) = crate::library::shrink_picture(&bytes, 600) {
            return Ok(Some(jpeg));
        }
    }
    Ok(None)
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    pub done: usize,
    pub total: usize,
    pub found: usize,
    pub finished: bool,
    /// Set when the sites couldn't be reached.
    pub offline: bool,
}

fn now_secs() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// Looks up every album in `albums` (artist, album) that has no cover yet.
/// Reports progress with `report`. Returns how many covers were found.
pub fn find_all(
    dir: &Path,
    src: &Sources,
    client: &reqwest::Client,
    albums: Vec<(String, String)>,
    report: &dyn Fn(Progress),
) -> Progress {
    let _ = fs::create_dir_all(dir);
    let misses_file = dir.join("misses.json");
    let mut misses: HashMap<String, u64> =
        fs::read(&misses_file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    let now = now_secs();
    let todo: Vec<(String, String, String)> = albums
        .into_iter()
        .filter_map(|(artist, album)| {
            let key = album_key(&artist, &album)?;
            let tried_lately = misses.get(&key).is_some_and(|t| now.saturating_sub(*t) < RETRY_AFTER_SECS);
            (!tried_lately && !dir.join(format!("{key}.jpg")).exists()).then_some((key, artist, album))
        })
        .collect();

    let mut p = Progress { done: 0, total: todo.len(), found: 0, finished: false, offline: false };
    report(p.clone());
    let mut last: Option<Instant> = None;
    let mut failures = 0;
    for (key, artist, album) in todo {
        if let Some(t) = last {
            let since = t.elapsed();
            if since < src.gap {
                std::thread::sleep(src.gap - since);
            }
        }
        last = Some(Instant::now());
        match tauri::async_runtime::block_on(look_up(client, src, &artist, &album)) {
            Ok(Some(jpeg)) => {
                failures = 0;
                if fs::write(dir.join(format!("{key}.jpg")), jpeg).is_ok() {
                    p.found += 1;
                }
            }
            Ok(None) => {
                failures = 0;
                misses.insert(key, now);
            }
            Err(Offline) => {
                failures += 1;
                // Three in a row: no internet, so stop and try another time.
                if failures >= 3 {
                    p.offline = true;
                    break;
                }
            }
        }
        p.done += 1;
        report(p.clone());
    }
    if let Ok(json) = serde_json::to_vec(&misses) {
        let _ = fs::write(&misses_file, json);
    }
    p.finished = true;
    report(p.clone());
    p
}

/// Starts looking for covers for the albums of these songs (one song per
/// album is enough) in the background. Progress arrives as "covers-progress"
/// events. Returns false if a search is already running.
#[tauri::command]
pub fn find_missing_covers(app: AppHandle, paths: Vec<String>) -> bool {
    let Some(dir) = FOUND_DIR.get().cloned() else { return false };
    if RUNNING.swap(true, Ordering::SeqCst) {
        return false;
    }
    std::thread::spawn(move || {
        // Albums that already have a cover in their files or folder are skipped.
        let mut seen = std::collections::HashSet::new();
        let albums: Vec<(String, String)> = paths
            .iter()
            .map(PathBuf::from)
            .filter(|p| crate::library::own_cover(p).is_none())
            .filter_map(|p| crate::library::artist_and_album(&p))
            .filter(|(a, b)| seen.insert((a.to_lowercase(), b.to_lowercase())))
            .collect();
        let client = client(true);
        let result = find_all(&dir, &Sources::default(), &client, albums, &|p| {
            let _ = app.emit("covers-progress", p);
        });
        if result.found > 0 {
            crate::library::forget_missing_covers();
        }
        RUNNING.store(false, Ordering::SeqCst);
    });
    true
}

/// Removes every cover found online (Settings → "Remove found covers").
#[tauri::command]
pub fn clear_found_covers() {
    if let Some(dir) = FOUND_DIR.get() {
        let _ = fs::remove_dir_all(dir);
        // The small copies made from them go too (they're made again from the files).
        if let Some(cache) = dir.parent() {
            let _ = fs::remove_dir_all(cache.join("covers"));
        }
    }
    crate::library::forget_missing_covers();
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader, Write};
    use std::net::TcpListener;
    use std::sync::{Arc, Mutex};

    /// A tiny stand-in for MusicBrainz and the Cover Art Archive.
    fn fake_sites(asked: Arc<Mutex<Vec<String>>>) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = format!("http://{}", listener.local_addr().unwrap());
        let img = image::RgbImage::from_fn(900, 900, |x, _| image::Rgb([(x % 256) as u8, 40, 90]));
        let mut jpeg = std::io::Cursor::new(Vec::new());
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpeg, 90).encode_image(&img).unwrap();
        let jpeg = jpeg.into_inner();
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut line = String::new();
                reader.read_line(&mut line).unwrap();
                let mut ua = String::new();
                loop {
                    let mut h = String::new();
                    if reader.read_line(&mut h).unwrap() == 0 || h == "\r\n" {
                        break;
                    }
                    if h.to_lowercase().starts_with("user-agent:") {
                        ua = h.trim().to_string();
                    }
                }
                let url = line.split(' ').nth(1).unwrap_or("").to_string();
                let decoded = percent_encoding::percent_decode_str(&url.replace('+', " ")).decode_utf8_lossy().into_owned();
                asked.lock().unwrap().push(format!("{decoded} | {ua}"));
                let (status, kind, body): (&str, &str, Vec<u8>) = if url.starts_with("/ws/2/") {
                    let json = if decoded.contains("\"Good Album\"") {
                        r#"{"release-groups":[{"id":"weak","score":60},{"id":"rg-none","score":100},{"id":"rg-good","score":95}]}"#
                    } else if decoded.contains("\"Close\\: Call\"") {
                        r#"{"release-groups":[{"id":"weak","score":70}]}"#
                    } else {
                        r#"{"release-groups":[]}"#
                    };
                    ("200 OK", "application/json", json.as_bytes().to_vec())
                } else if url == "/release-group/rg-good/front-500" {
                    ("200 OK", "image/jpeg", jpeg.clone())
                } else {
                    ("404 Not Found", "text/plain", b"none".to_vec())
                };
                let mut s = stream;
                let _ = write!(s, "HTTP/1.1 {status}\r\nContent-Type: {kind}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len());
                let _ = s.write_all(&body);
            }
        });
        addr
    }

    #[test]
    fn finds_covers_and_remembers_misses() {
        let asked = Arc::new(Mutex::new(Vec::new()));
        let base = fake_sites(asked.clone());
        let src = Sources { musicbrainz: base.clone(), cover_art_archive: base, gap: Duration::from_millis(0) };
        let dir = std::env::temp_dir().join(format!("petal-found-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let c = client(false);
        let albums = vec![
            ("Some Band".to_string(), "Good Album".to_string()),
            ("Some Band".to_string(), "Close: Call".to_string()),
            ("Nobody".to_string(), "Nothing".to_string()),
            ("Unknown artist".to_string(), "Unknown album".to_string()),
        ];
        let reports = Mutex::new(Vec::new());
        let p = find_all(&dir, &src, &c, albums.clone(), &|p| reports.lock().unwrap().push(p));
        // The unknown album isn't looked up; one of three found.
        assert_eq!((p.total, p.done, p.found, p.offline, p.finished), (3, 3, 1, false, true));
        assert_eq!(reports.lock().unwrap().len(), 5);

        // The picture was kept, shrunk to 600 pixels.
        let saved = fs::read(found_path(&dir, "some band", " GOOD ALBUM ").unwrap()).unwrap();
        let img = image::load_from_memory(&saved).unwrap();
        assert_eq!((img.width(), img.height()), (600, 600));

        // A song from that album with no picture of its own now shows the found cover.
        FOUND_DIR.set(dir.clone()).unwrap();
        let song = dir.join("song.wav");
        crate::library::tests::silent_wav(&song);
        {
            use lofty::config::WriteOptions;
            use lofty::tag::{Accessor, Tag, TagExt, TagType};
            let mut tag = Tag::new(TagType::Id3v2);
            tag.set_artist("Some Band".into());
            tag.set_album("Good Album".into());
            tag.save_to_path(&song, WriteOptions::default()).unwrap();
        }
        assert!(crate::library::own_cover(&song).is_none());
        let (art, mime) = crate::library::cover_art(&song).expect("found cover used");
        assert_eq!((art, mime), (saved.clone(), "image/jpeg"));

        let log = asked.lock().unwrap().clone();
        // A poor match (score 60/70) is never downloaded; a 404 moves on to the next match.
        assert!(!log.iter().any(|l| l.contains("/release-group/weak")), "{log:#?}");
        assert!(log.iter().any(|l| l.contains("/release-group/rg-none/front-500")));
        // The ":" in the name was made plain, and Petal says who it is.
        assert!(log.iter().any(|l| l.contains("\"Close\\: Call\"")), "{log:#?}");
        assert!(log.iter().all(|l| l.contains("Petal/") && l.contains("github.com/Snakes1354/Petal")));

        // Second time: nothing is asked again (found, or tried lately).
        let before = log.len();
        let p = find_all(&dir, &src, &c, albums, &|_| {});
        assert_eq!((p.total, p.found), (0, 0));
        assert_eq!(asked.lock().unwrap().len(), before);

        // Offline: stops after three failures and doesn't remember them as misses.
        let off = Sources { musicbrainz: "http://127.0.0.1:9".into(), cover_art_archive: "http://127.0.0.1:9".into(), gap: Duration::from_millis(0) };
        let many: Vec<_> = (0..6).map(|i| ("A".to_string(), format!("Album {i}"))).collect();
        let p = find_all(&dir, &off, &c, many, &|_| {});
        assert!(p.offline && p.done == 2 && p.finished, "{}", p.done);
        let misses: HashMap<String, u64> = serde_json::from_slice(&fs::read(dir.join("misses.json")).unwrap()).unwrap();
        assert_eq!(misses.len(), 2);

        let _ = fs::remove_dir_all(&dir);
    }
}
