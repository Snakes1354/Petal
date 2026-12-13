//! Auto-refresh: watches the Music Folder, and when songs (or cover
//! pictures) are added, removed, renamed or changed there, tells the
//! frontend to read the folder again. Changes are gathered for a few
//! seconds first, so copying a whole album only causes one refresh.

use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::sync::Mutex;
use std::time::Duration;

use notify::{EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use tauri::{AppHandle, Emitter};

use crate::library::{is_audio, PICTURE_EXTENSIONS};

#[derive(Default)]
pub struct WatchState(Mutex<Option<RecommendedWatcher>>);

/// A change Petal cares about: a song or picture file, or a whole folder
/// (moving a folder in reports only the folder).
fn matters(path: &Path) -> bool {
    if is_audio(path) {
        return true;
    }
    match path.extension().and_then(|e| e.to_str()) {
        Some(ext) => PICTURE_EXTENSIONS.contains(&ext.to_ascii_lowercase().as_str()),
        None => !path.is_file(),
    }
}

/// Starts watching `folder`. `on_change` runs once things have been quiet for `quiet`.
pub fn watch(folder: &Path, quiet: Duration, on_change: impl Fn() + Send + 'static) -> notify::Result<RecommendedWatcher> {
    let (tx, rx) = mpsc::channel::<()>();
    let mut watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        let Ok(event) = res else { return };
        // Opening or reading a file (Petal playing it) isn't a change.
        if matches!(event.kind, EventKind::Access(_)) {
            return;
        }
        if event.paths.iter().any(|p| matters(p)) {
            let _ = tx.send(());
        }
    })?;
    watcher.watch(folder, RecursiveMode::Recursive)?;
    std::thread::spawn(move || {
        // Ends by itself when the watcher is dropped (the sender goes away).
        while rx.recv().is_ok() {
            while rx.recv_timeout(quiet).is_ok() {}
            on_change();
        }
    });
    Ok(watcher)
}

/// Watches this folder from now on (or stops watching, with no folder).
/// Returns false if the folder can't be watched (for example some network drives).
#[tauri::command]
pub fn watch_music_folder(app: AppHandle, state: tauri::State<'_, WatchState>, folder: Option<String>) -> bool {
    let Ok(mut current) = state.0.lock() else { return false };
    *current = None;
    let Some(folder) = folder.map(PathBuf::from).filter(|f| f.is_dir()) else { return false };
    match watch(&folder, Duration::from_secs(3), move || {
        let _ = app.emit("music-folder-changed", ());
    }) {
        Ok(w) => {
            *current = Some(w);
            true
        }
        Err(_) => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;

    #[test]
    fn tells_about_new_songs_once() {
        let dir = std::env::temp_dir().join(format!("petal-watch-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let count = Arc::new(AtomicUsize::new(0));
        let c = count.clone();
        let w = watch(&dir, Duration::from_millis(400), move || {
            c.fetch_add(1, Ordering::SeqCst);
        })
        .unwrap();
        let wait = || std::thread::sleep(Duration::from_millis(1200));

        // Other files don't count.
        std::fs::write(dir.join("notes.txt"), "hi").unwrap();
        wait();
        assert_eq!(count.load(Ordering::SeqCst), 0);

        // A few songs copied in quickly: one refresh.
        for i in 0..5 {
            std::fs::write(dir.join(format!("{i}.mp3")), "x").unwrap();
        }
        wait();
        assert_eq!(count.load(Ordering::SeqCst), 1);

        // Deleting one, and a cover picture, each count.
        std::fs::remove_file(dir.join("0.mp3")).unwrap();
        wait();
        assert_eq!(count.load(Ordering::SeqCst), 2);
        std::fs::write(dir.join("cover.jpg"), "x").unwrap();
        wait();
        assert_eq!(count.load(Ordering::SeqCst), 3);

        // A folder inside, with a song in it.
        std::fs::create_dir_all(dir.join("Album")).unwrap();
        std::fs::write(dir.join("Album").join("a.flac"), "x").unwrap();
        wait();
        assert_eq!(count.load(Ordering::SeqCst), 4);

        // Reading a song (playing it) isn't a change.
        let _ = std::fs::read(dir.join("1.mp3")).unwrap();
        wait();
        assert_eq!(count.load(Ordering::SeqCst), 4);

        // Stopped: nothing more.
        drop(w);
        std::fs::write(dir.join("late.mp3"), "x").unwrap();
        wait();
        assert_eq!(count.load(Ordering::SeqCst), 4);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
