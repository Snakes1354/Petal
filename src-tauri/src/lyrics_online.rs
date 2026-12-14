//! Find Lyrics Online: when a song from My Files has no lyrics, asks LRCLIB
//! (lrclib.net, a free and open lyrics database) for them. Only when the
//! user turns it on or presses "Look online", since it sends the song's
//! title, artist, album and length to that site. Found lyrics are kept in
//! Petal's cache folder; the music files and the Music Folder aren't changed.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Deserialize;
use tauri::{AppHandle, Manager};

/// Where found lyrics are kept: <app cache>/found-lyrics/<key>.lrc
static FOUND_DIR: OnceLock<PathBuf> = OnceLock::new();
/// One look-up at a time, so a fast skip through songs can't pile them up.
static ONE_AT_A_TIME: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
static MISSES_LOCK: Mutex<()> = Mutex::new(());

const SITE: &str = "https://lrclib.net";
/// Songs looked up with nothing found are only asked about again after this long
/// (unless the user presses "Look online").
const RETRY_AFTER_SECS: u64 = 30 * 24 * 60 * 60;
/// A found song's length may differ from ours by this many seconds.
const LENGTH_SLACK: f64 = 3.0;

pub fn init(app: &AppHandle) {
    if let Ok(dir) = app.path().app_cache_dir() {
        let _ = FOUND_DIR.set(dir.join("found-lyrics"));
    }
}

fn now_secs() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// The song being asked about.
#[derive(Clone, Debug)]
pub struct Song {
    pub title: String,
    pub artist: String,
    pub album: String,
    pub secs: u64,
}

impl Song {
    /// The same song always gets the same file name.
    fn key(&self) -> String {
        use sha2::{Digest, Sha256};
        let mut h = Sha256::new();
        for part in [&self.artist, &self.title, &self.album] {
            h.update(part.trim().to_lowercase().as_bytes());
            h.update([0x1f]);
        }
        h.update(self.secs.to_le_bytes());
        h.finalize()[..16].iter().map(|b| format!("{b:02x}")).collect()
    }
}

/// A song's details from its file; `None` if the artist or title isn't known
/// (a look-up by file name alone would too often find the wrong song).
fn song_for(audio: &Path) -> Option<Song> {
    let f = crate::library::read_file(audio);
    if f.artist == "Unknown artist" || f.title.trim().is_empty() {
        return None;
    }
    Some(Song {
        title: f.title,
        album: if f.album == "Unknown album" { String::new() } else { f.album },
        artist: f.artist,
        secs: f.duration_secs.round() as u64,
    })
}

/// Lyrics found online earlier for this song, if any.
pub fn found_for(audio: &Path) -> Option<String> {
    let dir = FOUND_DIR.get()?;
    if !dir.is_dir() {
        return None;
    }
    let song = song_for(audio)?;
    let text = fs::read_to_string(dir.join(format!("{}.lrc", song.key()))).ok()?;
    (!text.trim().is_empty()).then_some(text)
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
struct Record {
    #[serde(default)]
    duration: Option<f64>,
    #[serde(default)]
    instrumental: bool,
    #[serde(default)]
    plain_lyrics: Option<String>,
    #[serde(default)]
    synced_lyrics: Option<String>,
}

impl Record {
    /// Synced lyrics if it has them (lines light up as they're sung), else plain.
    fn text(self) -> Option<String> {
        if self.instrumental {
            return None;
        }
        [self.synced_lyrics, self.plain_lyrics]
            .into_iter()
            .flatten()
            .find(|t| !t.trim().is_empty())
    }
}

/// The site couldn't be reached (offline, blocked, busy): not the same as "no lyrics".
#[derive(Debug, PartialEq)]
pub struct Offline;

pub fn client(proxy: bool) -> reqwest::Client {
    let mut b = reqwest::Client::builder()
        // LRCLIB asks apps to say who they are.
        .user_agent(concat!("Petal/", env!("CARGO_PKG_VERSION"), " (https://github.com/Snakes1354/Petal)"))
        .timeout(Duration::from_secs(15));
    if !proxy {
        b = b.no_proxy();
    }
    b.build().unwrap_or_default()
}

/// Asks the site about one song. `Ok(None)`: the site was reached but has no lyrics for it.
pub async fn look_up(client: &reqwest::Client, site: &str, song: &Song) -> Result<Option<String>, Offline> {
    // First the exact song (title, artist, album and length must match).
    let secs = song.secs.to_string();
    let mut params = vec![("track_name", song.title.as_str()), ("artist_name", song.artist.as_str())];
    if !song.album.is_empty() {
        params.push(("album_name", song.album.as_str()));
    }
    params.push(("duration", secs.as_str()));
    let url = reqwest::Url::parse_with_params(&format!("{site}/api/get"), &params).map_err(|_| Offline)?;
    let resp = client.get(url).send().await.map_err(|_| Offline)?;
    match resp.status().as_u16() {
        200 => {
            let rec: Record = resp.json().await.map_err(|_| Offline)?;
            if rec.instrumental {
                return Ok(None);
            }
            if let Some(t) = rec.text() {
                return Ok(Some(t));
            }
        }
        404 => {}
        _ => return Err(Offline),
    }
    // Then a search by title and artist, keeping only a song of about the same length.
    let url = reqwest::Url::parse_with_params(
        &format!("{site}/api/search"),
        &[("track_name", song.title.as_str()), ("artist_name", song.artist.as_str())],
    )
    .map_err(|_| Offline)?;
    let resp = client.get(url).send().await.map_err(|_| Offline)?;
    if !resp.status().is_success() {
        return Err(Offline);
    }
    let found: Vec<Record> = resp.json().await.map_err(|_| Offline)?;
    let close = |r: &Record| r.duration.is_some_and(|d| (d - song.secs as f64).abs() <= LENGTH_SLACK);
    let mut best: Vec<Record> = found.into_iter().filter(|r| close(r) && !r.instrumental).collect();
    // Synced first.
    best.sort_by_key(|r| r.synced_lyrics.as_deref().map_or(1, |t| if t.trim().is_empty() { 1 } else { 0 }));
    Ok(best.into_iter().find_map(Record::text))
}

fn misses_path(dir: &Path) -> PathBuf {
    dir.join("misses.json")
}

fn recently_missed(dir: &Path, key: &str) -> bool {
    let _g = MISSES_LOCK.lock();
    let misses: HashMap<String, u64> = fs::read(misses_path(dir))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default();
    misses.get(key).is_some_and(|t| now_secs().saturating_sub(*t) < RETRY_AFTER_SECS)
}

fn remember_miss(dir: &Path, key: &str) {
    let _g = MISSES_LOCK.lock();
    let mut misses: HashMap<String, u64> = fs::read(misses_path(dir))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default();
    let now = now_secs();
    misses.retain(|_, t| now.saturating_sub(*t) < RETRY_AFTER_SECS);
    misses.insert(key.to_string(), now);
    if let Ok(json) = serde_json::to_vec(&misses) {
        let _ = fs::write(misses_path(dir), json);
    }
}

/// What a look-up came to, for the app to explain.
#[derive(serde::Serialize, Debug, PartialEq)]
#[serde(tag = "kind", content = "text", rename_all = "camelCase")]
pub enum Outcome {
    Found(String),
    /// The site has none for this song.
    None,
    /// Asked recently with nothing found; not asked again yet.
    Skipped,
    /// The song's artist or title isn't known, so it can't be looked up.
    Unknown,
    Offline,
}

/// Looks one song up and keeps what's found. `force`: ask even if it was missed recently.
pub async fn find(client: &reqwest::Client, site: &str, dir: &Path, song: Song, force: bool) -> Outcome {
    let key = song.key();
    let file = dir.join(format!("{key}.lrc"));
    if let Ok(t) = fs::read_to_string(&file) {
        if !t.trim().is_empty() {
            return Outcome::Found(t);
        }
    }
    if !force && recently_missed(dir, &key) {
        return Outcome::Skipped;
    }
    let _turn = ONE_AT_A_TIME.lock().await;
    match look_up(client, site, &song).await {
        Ok(Some(text)) => {
            let _ = fs::create_dir_all(dir);
            let _ = fs::write(&file, &text);
            Outcome::Found(text)
        }
        Ok(None) => {
            let _ = fs::create_dir_all(dir);
            remember_miss(dir, &key);
            Outcome::None
        }
        Err(Offline) => Outcome::Offline,
    }
}

#[tauri::command]
pub async fn find_lyrics_online(path: String, force: bool) -> Outcome {
    let Some(dir) = FOUND_DIR.get().cloned() else {
        return Outcome::Offline;
    };
    let audio = PathBuf::from(&path);
    let song = tauri::async_runtime::spawn_blocking(move || {
        if !crate::library::is_audio(&audio) || !audio.is_file() {
            return None;
        }
        song_for(&audio)
    })
    .await
    .ok()
    .flatten();
    match song {
        Some(song) => find(&client(true), SITE, &dir, song, force).await,
        None => Outcome::Unknown,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader, Write};
    use std::net::TcpListener;
    use std::sync::Arc;

    /// A tiny stand-in for LRCLIB.
    fn fake_site(asked: Arc<Mutex<Vec<String>>>) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = format!("http://{}", listener.local_addr().unwrap());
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
                let (status, body) = if decoded.starts_with("/api/get?") && decoded.contains("track_name=Exact Song") {
                    ("200 OK", r#"{"id":1,"duration":200,"instrumental":false,"plainLyrics":"la la","syncedLyrics":"[00:01.00]la\n[00:02.00]la"}"#)
                } else if decoded.starts_with("/api/get?") && decoded.contains("track_name=Quiet One") {
                    ("200 OK", r#"{"id":2,"duration":120,"instrumental":true,"plainLyrics":null,"syncedLyrics":null}"#)
                } else if decoded.starts_with("/api/get?") && decoded.contains("track_name=Busy") {
                    ("429 Too Many Requests", r#"{}"#)
                } else if decoded.starts_with("/api/get?") {
                    ("404 Not Found", r#"{"code":404,"name":"TrackNotFound"}"#)
                } else if decoded.starts_with("/api/search?") && decoded.contains("track_name=Searched Song") {
                    (
                        "200 OK",
                        r#"[{"duration":400,"instrumental":false,"plainLyrics":"wrong length","syncedLyrics":null},
                            {"duration":181.5,"instrumental":false,"plainLyrics":"plain words","syncedLyrics":""},
                            {"duration":179,"instrumental":false,"plainLyrics":"x","syncedLyrics":"[00:05.00]synced words\n[00:06.00]more"}]"#,
                    )
                } else {
                    ("200 OK", "[]")
                };
                let mut s = stream;
                let _ = write!(s, "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len());
                let _ = s.write_all(body.as_bytes());
            }
        });
        addr
    }

    fn song(title: &str, secs: u64) -> Song {
        Song { title: title.into(), artist: "Some Band".into(), album: "An Album".into(), secs }
    }

    #[test]
    fn finds_lyrics_and_remembers_misses() {
        let asked = Arc::new(Mutex::new(Vec::new()));
        let site = fake_site(asked.clone());
        let dir = std::env::temp_dir().join(format!("petal-lyrics-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let c = client(false);
        tauri::async_runtime::block_on(async {
            // Exact match: synced lyrics are preferred and kept.
            let got = find(&c, &site, &dir, song("Exact Song", 200), false).await;
            assert_eq!(got, Outcome::Found("[00:01.00]la\n[00:02.00]la".into()));
            let n = asked.lock().unwrap().len();
            // Asked again: read from the kept copy, the site isn't asked.
            assert_eq!(find(&c, &site, &dir, song("Exact Song", 200), false).await, Outcome::Found("[00:01.00]la\n[00:02.00]la".into()));
            assert_eq!(asked.lock().unwrap().len(), n);

            // Not found exactly: a search, keeping only songs of about the same length, synced first.
            assert_eq!(find(&c, &site, &dir, song("Searched Song", 180), false).await, Outcome::Found("[00:05.00]synced words\n[00:06.00]more".into()));

            // Instrumental, or nothing at all: remembered, and not asked again soon…
            assert_eq!(find(&c, &site, &dir, song("Quiet One", 120), false).await, Outcome::None);
            assert_eq!(find(&c, &site, &dir, song("Nobody Knows", 100), false).await, Outcome::None);
            let n = asked.lock().unwrap().len();
            assert_eq!(find(&c, &site, &dir, song("Nobody Knows", 100), false).await, Outcome::Skipped);
            assert_eq!(asked.lock().unwrap().len(), n);
            // …unless the user asks.
            assert_eq!(find(&c, &site, &dir, song("Nobody Knows", 100), true).await, Outcome::None);
            assert!(asked.lock().unwrap().len() > n);

            // A busy site isn't the same as "none": nothing is remembered.
            assert_eq!(find(&c, &site, &dir, song("Busy", 100), false).await, Outcome::Offline);
            assert_eq!(find(&c, &site, &dir, song("Busy", 100), false).await, Outcome::Offline);

            // Nobody listening at all.
            assert_eq!(find(&c, "http://127.0.0.1:9", &dir, song("Elsewhere", 100), false).await, Outcome::Offline);
        });
        let asked = asked.lock().unwrap();
        // The right details are sent, and Petal says who it is.
        assert!(asked[0].contains("track_name=Exact Song") && asked[0].contains("artist_name=Some Band") && asked[0].contains("album_name=An Album") && asked[0].contains("duration=200"), "{}", asked[0]);
        assert!(asked[0].contains("Petal/") && asked[0].contains("github.com/Snakes1354/Petal"), "{}", asked[0]);
        let _ = fs::remove_dir_all(&dir);
    }
}
