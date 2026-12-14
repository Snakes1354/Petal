//! Playlist Pictures: a picture the user chose for one of their playlists.
//! A copy (made smaller, as a JPEG) is kept in Petal's own folder, so the
//! playlist keeps its picture even if the original is moved or deleted.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

const FOLDER: &str = "playlist-pictures";
/// Pictures bigger than this aren't read (no real photo is this big).
const MAX_BYTES: u64 = 40 * 1024 * 1024;
/// Width and height of the saved copy, at most.
const SIZE: u32 = 640;

fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join(FOLDER);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// Playlist ids are made by Petal; anything else is refused so a name can't reach other folders.
fn safe_id(id: &str) -> Result<&str, String> {
    let ok = !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    if ok {
        Ok(id)
    } else {
        Err("Not a playlist".into())
    }
}

/// Removes every saved picture of one playlist.
fn remove_all(dir: &Path, id: &str) {
    let prefix = format!("{id}-");
    if let Ok(entries) = fs::read_dir(dir) {
        for e in entries.flatten() {
            let name = e.file_name();
            if name.to_str().is_some_and(|n| n.starts_with(&prefix) && n.ends_with(".jpg")) {
                let _ = fs::remove_file(e.path());
            }
        }
    }
}

/// Makes a smaller JPEG copy of `source` for playlist `id` in `dir` and returns its path.
fn save(dir: &Path, id: &str, source: &Path) -> Result<PathBuf, String> {
    let size = fs::metadata(source).map_err(|_| "That picture can't be opened.".to_string())?.len();
    if size > MAX_BYTES {
        return Err("That picture is too big.".into());
    }
    let bytes = fs::read(source).map_err(|_| "That picture can't be opened.".to_string())?;
    let small = crate::library::shrink_picture(&bytes, SIZE).ok_or("That file isn't a picture Petal can read.")?;
    remove_all(dir, id);
    // A new name each time, so the app shows the new picture, not an old copy it remembers.
    let stamp = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let out = dir.join(format!("{id}-{stamp}.jpg"));
    fs::write(&out, small).map_err(|e| e.to_string())?;
    Ok(out)
}

/// Lets the app show saved Playlist Pictures (called once when Petal starts).
pub fn init(app: &AppHandle) {
    if let Ok(dir) = folder(app) {
        let _ = app.asset_protocol_scope().allow_directory(&dir, false);
    }
}

#[tauri::command]
pub async fn set_playlist_picture(app: AppHandle, id: String, path: String) -> Result<String, String> {
    let id = safe_id(&id)?.to_string();
    let dir = folder(&app)?;
    let out = tauri::async_runtime::spawn_blocking(move || save(&dir, &id, Path::new(&path)))
        .await
        .map_err(|e| e.to_string())??;
    let _ = app.asset_protocol_scope().allow_file(&out);
    Ok(out.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn remove_playlist_picture(app: AppHandle, id: String) -> Result<(), String> {
    let id = safe_id(&id)?;
    remove_all(&folder(&app)?, id);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn picture(path: &Path, w: u32, h: u32) {
        image::RgbImage::from_pixel(w, h, image::Rgb([200, 40, 90])).save(path).unwrap();
    }

    #[test]
    fn keeps_a_small_copy_and_only_the_newest() {
        let tmp = std::env::temp_dir().join(format!("petal-pp-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();
        let src = tmp.join("big.png");
        picture(&src, 1600, 900);
        let dir = tmp.join("pics");
        fs::create_dir_all(&dir).unwrap();

        let first = save(&dir, "abc-123", &src).unwrap();
        let img = image::open(&first).unwrap();
        assert!(img.width() <= SIZE && img.height() <= SIZE);
        assert_eq!(img.width(), SIZE);

        std::thread::sleep(std::time::Duration::from_millis(5));
        let second = save(&dir, "abc-123", &src).unwrap();
        assert_ne!(first, second);
        assert!(!first.exists() && second.exists());

        // Another playlist's picture is left alone.
        let other = save(&dir, "other", &src).unwrap();
        remove_all(&dir, "abc-123");
        assert!(!second.exists() && other.exists());

        // Not a picture.
        let txt = tmp.join("note.txt");
        fs::write(&txt, "hello").unwrap();
        assert!(save(&dir, "abc-123", &txt).is_err());
        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn refuses_odd_ids() {
        assert!(safe_id("../x").is_err());
        assert!(safe_id("").is_err());
        assert!(safe_id("a/b").is_err());
        assert!(safe_id("8f14e45f-ceea-467f-a8d3-2f1f2b2d1c3a").is_ok());
    }
}
