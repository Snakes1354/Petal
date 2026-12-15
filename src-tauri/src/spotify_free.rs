//! Spotify Free mode: for accounts without Spotify Premium. Spotify only lets
//! other apps choose what plays for Premium accounts, so here Petal doesn't
//! use Spotify's web service at all. Instead it reads and controls the
//! Spotify app on this PC through Windows' own media controls (the ones
//! behind the volume pop-up and the lock screen), which work for every
//! account. Songs are picked in the Spotify app; Petal shows what's playing
//! and can play, pause, skip and (where Spotify allows) seek.

use serde::Serialize;

/// What the Spotify app is playing.
#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FreeNow {
    pub title: String,
    pub artist: String,
    pub album: String,
    pub playing: bool,
    pub position_secs: f64,
    pub duration_secs: f64,
    pub can_seek: bool,
    pub can_next: bool,
    pub can_previous: bool,
    /// `None` when Spotify doesn't say (or doesn't let it be changed).
    pub shuffle: Option<bool>,
    /// "off", "one" or "all"; `None` when Spotify doesn't say.
    pub repeat: Option<String>,
}

/// Windows names each app's media session; the Spotify app's (from its website
/// or the Microsoft Store) has "spotify" in it.
pub fn is_spotify_session(app_id: &str) -> bool {
    app_id.to_ascii_lowercase().contains("spotify")
}

/// Windows tells where the song was when it last reported, and when that was;
/// while playing, the song has moved on since. Times are in 100-nanosecond steps.
pub fn position_now(position: i64, reported_at: i64, now: i64, playing: bool, duration: i64) -> f64 {
    let mut p = position;
    if playing && reported_at > 0 && now > reported_at {
        p += now - reported_at;
    }
    if duration > 0 {
        p = p.min(duration);
    }
    p.max(0) as f64 / 10_000_000.0
}

/// Now as Windows counts time: 100-nanosecond steps since 1601.
pub fn windows_now() -> i64 {
    let since_1970 = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos() as i64 / 100)
        .unwrap_or(0);
    since_1970 + 11_644_473_600 * 10_000_000
}

#[cfg(windows)]
mod platform {
    use super::*;
    use windows::Media::Control::{
        GlobalSystemMediaTransportControlsSession as Session,
        GlobalSystemMediaTransportControlsSessionManager as Manager,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
    };
    use windows::Media::MediaPlaybackAutoRepeatMode as Repeat;
    use windows::Storage::Streams::DataReader;

    fn session() -> Option<Session> {
        let manager = Manager::RequestAsync().ok()?.join().ok()?;
        let sessions = manager.GetSessions().ok()?;
        (0..sessions.Size().ok()?)
            .filter_map(|i| sessions.GetAt(i).ok())
            .find(|s| s.SourceAppUserModelId().map(|id| is_spotify_session(&id.to_string())).unwrap_or(false))
    }

    pub fn now() -> Option<FreeNow> {
        let s = session()?;
        let props = s.TryGetMediaPropertiesAsync().ok()?.join().ok()?;
        let title = props.Title().ok()?.to_string();
        if title.trim().is_empty() {
            return None;
        }
        let info = s.GetPlaybackInfo().ok()?;
        let controls = info.Controls().ok()?;
        let playing = info.PlaybackStatus().ok() == Some(Status::Playing);
        let timeline = s.GetTimelineProperties().ok()?;
        let start = timeline.StartTime().map(|t| t.Duration).unwrap_or(0);
        let end = timeline.EndTime().map(|t| t.Duration).unwrap_or(0);
        let duration = (end - start).max(0);
        let position = timeline.Position().map(|t| t.Duration).unwrap_or(0) - start;
        let reported = timeline.LastUpdatedTime().map(|t| t.UniversalTime).unwrap_or(0);
        let shuffle = controls
            .IsShuffleEnabled()
            .unwrap_or(false)
            .then(|| info.IsShuffleActive().ok().and_then(|r| r.Value().ok()))
            .flatten();
        let repeat = controls
            .IsRepeatEnabled()
            .unwrap_or(false)
            .then(|| info.AutoRepeatMode().ok().and_then(|r| r.Value().ok()))
            .flatten()
            .map(|m| match m {
                Repeat::Track => "one",
                Repeat::List => "all",
                _ => "off",
            }.to_string());
        Some(FreeNow {
            title,
            artist: props.Artist().map(|a| a.to_string()).unwrap_or_default(),
            album: props.AlbumTitle().map(|a| a.to_string()).unwrap_or_default(),
            playing,
            position_secs: position_now(position, reported, windows_now(), playing, duration),
            duration_secs: duration as f64 / 10_000_000.0,
            can_seek: controls.IsPlaybackPositionEnabled().unwrap_or(false) && duration > 0,
            can_next: controls.IsNextEnabled().unwrap_or(false),
            can_previous: controls.IsPreviousEnabled().unwrap_or(false),
            shuffle,
            repeat,
        })
    }

    /// The cover picture Spotify shows for the song, as bytes.
    pub fn cover() -> Option<Vec<u8>> {
        const MAX: u32 = 8 * 1024 * 1024;
        let s = session()?;
        let props = s.TryGetMediaPropertiesAsync().ok()?.join().ok()?;
        let stream = props.Thumbnail().ok()?.OpenReadAsync().ok()?.join().ok()?;
        let size = stream.Size().ok()?;
        if size == 0 || size > MAX as u64 {
            return None;
        }
        let reader = DataReader::CreateDataReader(&stream).ok()?;
        let got = reader.LoadAsync(size as u32).ok()?.join().ok()?;
        let mut buf = vec![0u8; got as usize];
        reader.ReadBytes(&mut buf).ok()?;
        Some(buf)
    }

    pub fn control(action: &str, value: f64) -> bool {
        let Some(s) = session() else { return false };
        let op = match action {
            "play" => s.TryPlayAsync(),
            "pause" => s.TryPauseAsync(),
            "toggle" => s.TryTogglePlayPauseAsync(),
            "next" => s.TrySkipNextAsync(),
            "previous" => s.TrySkipPreviousAsync(),
            "seek" => {
                let start = s.GetTimelineProperties().and_then(|t| t.StartTime()).map(|t| t.Duration).unwrap_or(0);
                s.TryChangePlaybackPositionAsync(start + (value.max(0.0) * 10_000_000.0) as i64)
            }
            "shuffle" => s.TryChangeShuffleActiveAsync(value > 0.5),
            "repeat" => s.TryChangeAutoRepeatModeAsync(match value as i32 {
                1 => Repeat::Track,
                2 => Repeat::List,
                _ => Repeat::None,
            }),
            _ => return false,
        };
        op.and_then(|o| o.join()).unwrap_or(false)
    }
}

#[cfg(not(windows))]
mod platform {
    use super::FreeNow;
    pub fn now() -> Option<FreeNow> {
        None
    }
    pub fn cover() -> Option<Vec<u8>> {
        None
    }
    pub fn control(_action: &str, _value: f64) -> bool {
        false
    }
}

/// What the Spotify app is playing now, or nothing if it isn't open or has nothing on.
#[tauri::command]
pub async fn spotify_free_now() -> Option<FreeNow> {
    tauri::async_runtime::spawn_blocking(platform::now).await.ok().flatten()
}

/// The playing song's cover as a picture the app can show, or nothing.
#[tauri::command]
pub async fn spotify_free_cover() -> Option<String> {
    use base64::Engine;
    let bytes = tauri::async_runtime::spawn_blocking(platform::cover).await.ok().flatten()?;
    let small = crate::library::shrink_picture(&bytes, 600).unwrap_or(bytes);
    Some(format!("data:image/jpeg;base64,{}", base64::engine::general_purpose::STANDARD.encode(small)))
}

/// Play, pause, toggle, next, previous, seek (value: seconds), shuffle (value: 1 on, 0 off),
/// repeat (value: 0 off, 1 one, 2 all). Returns whether Spotify accepted it.
#[tauri::command]
pub async fn spotify_free_control(action: String, value: Option<f64>) -> bool {
    tauri::async_runtime::spawn_blocking(move || platform::control(&action, value.unwrap_or(0.0)))
        .await
        .unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn knows_spotify_sessions() {
        assert!(is_spotify_session("Spotify.exe"));
        assert!(is_spotify_session("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify"));
        assert!(!is_spotify_session("Microsoft.ZuneMusic_8wekyb3d8bbwe!Microsoft.ZuneMusic"));
        assert!(!is_spotify_session("chrome.exe"));
    }

    #[test]
    fn works_out_where_the_song_is_now() {
        let s = 10_000_000; // one second
        // Paused: stays where it was.
        assert_eq!(position_now(30 * s, 100 * s, 105 * s, false, 200 * s), 30.0);
        // Playing: moved on by the time since it was reported.
        assert_eq!(position_now(30 * s, 100 * s, 105 * s, true, 200 * s), 35.0);
        // Never past the end, never below zero, and no report time: as reported.
        assert_eq!(position_now(198 * s, 100 * s, 110 * s, true, 200 * s), 200.0);
        assert_eq!(position_now(-5, 0, 110 * s, true, 0), 0.0);
        assert_eq!(position_now(12 * s, 0, 110 * s, true, 200 * s), 12.0);
        // The clock is in Windows' count (since 1601), well past 1970's.
        assert!(windows_now() > 11_644_473_600 * 10_000_000);
    }
}
