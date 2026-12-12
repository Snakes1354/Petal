//! Discord Status: shows "Listening to <song>" on the user's Discord
//! profile, by talking to the Discord app running on the same PC (through
//! its local "IPC" pipe; nothing goes over the internet from Petal). Off
//! unless turned on in Settings, and it needs the Application ID of a
//! Discord app the user made (that app's name is what Discord shows).

use std::io::{Read, Write};
use std::sync::{Condvar, Mutex};
use std::time::Duration;

use serde::Deserialize;
use serde_json::{json, Value};

/// The song to show, as sent by the frontend.
#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Song {
    pub title: String,
    pub artist: String,
    pub album: String,
    /// When the song started, in milliseconds since 1970 (so Discord can count up).
    pub started_at: Option<i64>,
    /// When it will end, same units (so Discord shows the time left).
    pub ends_at: Option<i64>,
    /// An https picture of the cover (Spotify songs); Local Files have none.
    pub image_url: Option<String>,
}

#[derive(Default, Clone, PartialEq)]
struct Wanted {
    app_id: String,
    song: Option<Song>,
}

#[derive(Default)]
pub struct DiscordState {
    wanted: Mutex<(Wanted, u64)>,
    changed: Condvar,
}

/// Sets what Discord shows. An empty `app_id` or no song clears it.
#[tauri::command]
pub fn set_discord_status(state: tauri::State<'_, std::sync::Arc<DiscordState>>, app_id: String, song: Option<Song>) {
    let app_id: String = app_id.trim().chars().filter(|c| c.is_ascii_digit()).collect();
    if let Ok(mut w) = state.wanted.lock() {
        let next = Wanted { app_id, song };
        if w.0 != next {
            w.0 = next;
            w.1 += 1;
            state.changed.notify_all();
        }
    }
}

// ---- Talking to Discord ----

pub trait Pipe: Read + Write + Send {}
impl<T: Read + Write + Send> Pipe for T {}

fn write_frame(p: &mut dyn Pipe, op: u32, body: &Value) -> std::io::Result<()> {
    let data = serde_json::to_vec(body)?;
    let mut frame = Vec::with_capacity(8 + data.len());
    frame.extend(op.to_le_bytes());
    frame.extend((data.len() as u32).to_le_bytes());
    frame.extend(data);
    p.write_all(&frame)?;
    p.flush()
}

fn read_frame(p: &mut dyn Pipe) -> std::io::Result<(u32, Value)> {
    let mut head = [0u8; 8];
    p.read_exact(&mut head)?;
    let op = u32::from_le_bytes(head[0..4].try_into().unwrap());
    let len = u32::from_le_bytes(head[4..8].try_into().unwrap()) as usize;
    if len > 1 << 20 {
        return Err(std::io::Error::other("frame too big"));
    }
    let mut body = vec![0u8; len];
    p.read_exact(&mut body)?;
    Ok((op, serde_json::from_slice(&body).unwrap_or(Value::Null)))
}

/// Discord wants text 2 to 128 characters long.
fn fit(text: &str) -> String {
    let mut t: String = text.trim().chars().take(128).collect();
    while t.chars().count() < 2 {
        t.push(' ');
    }
    t
}

fn activity(song: &Song) -> Value {
    let mut a = json!({
        "type": 2, // "Listening to"
        "details": fit(&song.title),
        "state": fit(&format!("by {}", song.artist)),
    });
    let mut times = serde_json::Map::new();
    if let Some(s) = song.started_at {
        times.insert("start".into(), json!(s));
    }
    if let Some(e) = song.ends_at {
        times.insert("end".into(), json!(e));
    }
    if !times.is_empty() {
        a["timestamps"] = Value::Object(times);
    }
    let mut assets = serde_json::Map::new();
    if let Some(url) = song.image_url.as_ref().filter(|u| u.starts_with("https://") && u.len() <= 256) {
        assets.insert("large_image".into(), json!(url));
    }
    if !song.album.trim().is_empty() {
        assets.insert("large_text".into(), json!(fit(&song.album)));
    }
    if !assets.is_empty() {
        a["assets"] = Value::Object(assets);
    }
    a
}

/// Says hello to Discord. Fails if the Application ID is wrong.
pub fn handshake(p: &mut dyn Pipe, app_id: &str) -> std::io::Result<()> {
    write_frame(p, 0, &json!({ "v": 1, "client_id": app_id }))?;
    let (op, body) = read_frame(p)?;
    if op == 1 && body["evt"] == "READY" {
        Ok(())
    } else {
        Err(std::io::Error::other(format!("Discord said no: {body}")))
    }
}

pub fn set_activity(p: &mut dyn Pipe, song: Option<&Song>, nonce: u64) -> std::io::Result<()> {
    let body = json!({
        "cmd": "SET_ACTIVITY",
        "args": { "pid": std::process::id(), "activity": song.map(activity) },
        "nonce": nonce.to_string(),
    });
    write_frame(p, 1, &body)?;
    // Discord answers each request; the answer is read so the pipe doesn't fill up.
    let (op, _) = read_frame(p)?;
    if op == 2 {
        return Err(std::io::Error::other("Discord closed the connection"));
    }
    Ok(())
}

#[cfg(windows)]
fn connect() -> Option<Box<dyn Pipe>> {
    (0..10).find_map(|i| {
        std::fs::OpenOptions::new()
            .read(true)
            .write(true)
            .open(format!(r"\\.\pipe\discord-ipc-{i}"))
            .ok()
            .map(|f| Box::new(f) as Box<dyn Pipe>)
    })
}

#[cfg(unix)]
fn connect() -> Option<Box<dyn Pipe>> {
    let dir = ["XDG_RUNTIME_DIR", "TMPDIR", "TMP", "TEMP"]
        .iter()
        .find_map(|k| std::env::var(k).ok())
        .unwrap_or_else(|| "/tmp".into());
    (0..10).find_map(|i| {
        std::os::unix::net::UnixStream::connect(format!("{dir}/discord-ipc-{i}"))
            .ok()
            .map(|s| {
                let _ = s.set_read_timeout(Some(Duration::from_secs(10)));
                Box::new(s) as Box<dyn Pipe>
            })
    })
}

/// The background thread: keeps Discord showing what `state` wants.
/// When Discord isn't running it tries again every 20 seconds.
pub fn start(state: std::sync::Arc<DiscordState>) {
    std::thread::spawn(move || {
        let mut pipe: Option<(Box<dyn Pipe>, String)> = None;
        let mut shown: Option<Wanted> = None;
        let mut nonce = 0u64;
        loop {
            let (wanted, _) = {
                let Ok(guard) = state.wanted.lock() else { return };
                let seen = guard.1;
                let guard = if shown.as_ref() == Some(&guard.0) {
                    // Nothing new to show: wait for a change (or the retry time).
                    state
                        .changed
                        .wait_timeout_while(guard, Duration::from_secs(20), |g| g.1 == seen)
                        .map(|(g, _)| g)
                        .unwrap_or_else(|e| e.into_inner().0)
                } else {
                    guard
                };
                guard.clone()
            };
            if shown.as_ref() == Some(&wanted) {
                continue;
            }
            // Turned off, or a different Application ID: let go of the old connection.
            if pipe.as_ref().is_some_and(|(_, id)| *id != wanted.app_id) {
                if let Some((mut p, _)) = pipe.take() {
                    let _ = set_activity(p.as_mut(), None, nonce);
                }
            }
            if wanted.app_id.is_empty() {
                shown = Some(wanted);
                continue;
            }
            if pipe.is_none() {
                pipe = connect().and_then(|mut p| handshake(p.as_mut(), &wanted.app_id).ok().map(|_| (p, wanted.app_id.clone())));
            }
            let Some((p, _)) = pipe.as_mut() else {
                // Discord isn't open: try again later (the wait above times out).
                shown = None;
                std::thread::sleep(Duration::from_secs(20));
                continue;
            };
            nonce += 1;
            if set_activity(p.as_mut(), wanted.song.as_ref(), nonce).is_ok() {
                shown = Some(wanted);
            } else {
                pipe = None;
                shown = None;
                std::thread::sleep(Duration::from_secs(5));
            }
        }
    });
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::os::unix::net::UnixListener;

    #[test]
    fn talks_to_discord() {
        let path = std::env::temp_dir().join(format!("petal-discord-{}", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let listener = UnixListener::bind(&path).unwrap();
        // A pretend Discord app: answers the hello and each request, keeping what it got.
        let server = std::thread::spawn(move || {
            let (mut s, _) = listener.accept().unwrap();
            let mut got = Vec::new();
            let (op, hello) = read_frame(&mut s).unwrap();
            got.push((op, hello));
            write_frame(&mut s, 1, &json!({ "cmd": "DISPATCH", "evt": "READY" })).unwrap();
            while let Ok((op, body)) = read_frame(&mut s) {
                write_frame(&mut s, 1, &json!({ "cmd": "SET_ACTIVITY", "nonce": body["nonce"] })).unwrap();
                got.push((op, body));
            }
            got
        });

        let mut c = std::os::unix::net::UnixStream::connect(&path).unwrap();
        handshake(&mut c, "123456789012345678").unwrap();
        let song = Song {
            title: "A".into(),
            artist: "Mira Vale".into(),
            album: "Album 2".into(),
            started_at: Some(1_700_000_000_000),
            ends_at: Some(1_700_000_200_000),
            image_url: Some("https://i.scdn.co/image/abc".into()),
        };
        set_activity(&mut c, Some(&song), 1).unwrap();
        let local = Song { image_url: Some("http://not-https".into()), album: String::new(), ends_at: None, ..song.clone() };
        set_activity(&mut c, Some(&local), 2).unwrap();
        set_activity(&mut c, None, 3).unwrap();
        drop(c);

        let got = server.join().unwrap();
        let _ = std::fs::remove_file(&path);
        assert_eq!(got[0], (0, json!({ "v": 1, "client_id": "123456789012345678" })));
        let a = &got[1].1["args"]["activity"];
        assert_eq!(got[1].1["cmd"], "SET_ACTIVITY");
        assert_eq!(a["type"], 2);
        assert_eq!(a["details"], "A "); // padded to Discord's 2-character minimum
        assert_eq!(a["state"], "by Mira Vale");
        assert_eq!(a["timestamps"], json!({ "start": 1_700_000_000_000i64, "end": 1_700_000_200_000i64 }));
        assert_eq!(a["assets"], json!({ "large_image": "https://i.scdn.co/image/abc", "large_text": "Album 2" }));
        // Only https pictures are sent; no album means no hover text.
        let b = &got[2].1["args"]["activity"];
        assert!(b.get("assets").is_none(), "{b}");
        assert!(b["timestamps"].get("end").is_none());
        // Clearing sends an empty activity.
        assert_eq!(got[3].1["args"]["activity"], Value::Null);
    }

    #[test]
    fn long_text_is_cut_to_fit() {
        assert_eq!(fit(&"x".repeat(300)).len(), 128);
        assert_eq!(fit(""), "  ");
    }
}
