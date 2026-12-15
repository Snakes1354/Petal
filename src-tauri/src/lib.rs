mod covers_online;
mod discord;
mod edit_details;
mod library;
mod lyrics_online;
mod m3u;
mod playlist_pictures;
mod resting;
mod spotify;
mod spotify_free;
mod storage;
mod watcher;

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use tauri::http::{Response, StatusCode};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, WindowEvent};

/// Brings the main window back from the tray.
fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// Where the note "reopen hidden" is kept while an update installs.
fn open_hidden_note(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|d| d.join("open-hidden.txt"))
}

fn now_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// Before an update installs while Petal is hidden in the tray: the next
/// start (straight after the update) stays in the tray instead of popping up.
#[tauri::command]
fn open_hidden_next_time(app: AppHandle, hidden: bool) {
    let Some(path) = open_hidden_note(&app) else { return };
    if hidden {
        if let Some(dir) = path.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        let _ = std::fs::write(&path, now_secs().to_string());
    } else {
        let _ = std::fs::remove_file(&path);
    }
}

/// True if the note was left within the last 10 minutes; the note is used up either way,
/// so an old one can never keep the window hidden on a normal start.
fn take_open_hidden(app: &AppHandle) -> bool {
    let Some(path) = open_hidden_note(app) else { return false };
    let Ok(text) = std::fs::read_to_string(&path) else { return false };
    let _ = std::fs::remove_file(&path);
    let written: u64 = text.trim().parse().unwrap_or(0);
    now_secs().saturating_sub(written) < 600
}

/// Really quits (closing the window only hides it to the tray).
#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

/// Whether the window's close button (and Alt+F4) hides Petal to the
/// tray, or quits it. Set from Settings.
static CLOSE_TO_TRAY: AtomicBool = AtomicBool::new(true);

#[tauri::command]
fn set_close_to_tray(enabled: bool) {
    CLOSE_TO_TRAY.store(enabled, Ordering::Relaxed);
}

/// Asks the webview to save where you left off and quit. If it doesn't
/// answer within two seconds, quits anyway.
fn quit_soon(app: &AppHandle) {
    let _ = app.emit("control", "quit");
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(2));
        app.exit(0);
    });
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "show", "Show Petal", true, None::<&str>)?;
    let play = MenuItem::with_id(app, "playPause", "Play / Pause", true, None::<&str>)?;
    let next = MenuItem::with_id(app, "next", "Next", true, None::<&str>)?;
    let prev = MenuItem::with_id(app, "previous", "Previous", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Petal", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&show, &sep, &play, &next, &prev, &sep, &quit])?;

    let mut tray = TrayIconBuilder::with_id("petal")
        .tooltip("Petal")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "show" => show_main(app),
            "quit" => quit_soon(app),
            // Playback lives in the webview, so pass the button on to it.
            action => {
                let _ = app.emit("control", action.to_string());
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

struct CoverJob {
    raw: String,
    size: Option<u32>,
    cache_dir: Option<PathBuf>,
    responder: tauri::UriSchemeResponder,
}

/// Starts the threads that load Cover Art and returns where to send work.
fn cover_workers() -> std::sync::mpsc::Sender<CoverJob> {
    let (tx, rx) = std::sync::mpsc::channel::<CoverJob>();
    let rx = Arc::new(std::sync::Mutex::new(rx));
    for _ in 0..3 {
        let rx = rx.clone();
        std::thread::spawn(move || loop {
            let job = match rx.lock() {
                Ok(r) => match r.recv() {
                    Ok(job) => job,
                    Err(_) => return,
                },
                Err(_) => return,
            };
            let path = PathBuf::from(
                percent_encoding::percent_decode_str(&job.raw).decode_utf8_lossy().into_owned(),
            );
            let art = match (job.size, &job.cache_dir) {
                (Some(size), Some(dir)) => library::cover_thumbnail(dir, &path, size),
                _ => library::cover_art(&path),
            };
            let response = match art {
                Some((bytes, mime)) => Response::builder()
                    .header("Content-Type", mime)
                    .header("Cache-Control", "max-age=86400")
                    .body(bytes),
                None => Response::builder().status(StatusCode::NOT_FOUND).body(Vec::new()),
            };
            job.responder.respond(response.unwrap_or_else(|_| Response::new(Vec::new())));
        });
    }
    tx
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let resting_state = Arc::new(resting::RestingState {
        enabled: AtomicBool::new(true),
        games: std::sync::Mutex::new(Vec::new()),
    });

    let discord_state = Arc::new(discord::DiscordState::default());

    tauri::Builder::default()
        // Opening Petal a second time just brings the first one forward.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main(app)))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        // Checks for, and installs, new versions published on GitHub. Only
        // when the user asks (see Settings → Updates); signed, so only
        // versions built from Petal's own repository are accepted.
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(spotify::SpotifyState::new())
        // cover://<file path>?s=<pixels> serves a Local File's Cover Art,
        // shrunk to that size (or the original with no ?s). A few worker
        // threads do the work, so fast scrolling can't start hundreds at once.
        .register_asynchronous_uri_scheme_protocol("cover", {
            let jobs = cover_workers();
            move |ctx, request, responder| {
                let raw = request.uri().path().trim_start_matches('/').to_string();
                let size = request
                    .uri()
                    .query()
                    .and_then(|q| q.split('&').find_map(|kv| kv.strip_prefix("s=")))
                    .and_then(|v| v.parse::<u32>().ok())
                    .map(|v| v.clamp(32, 1024));
                let cache_dir = ctx.app_handle().path().app_cache_dir().ok();
                let _ = jobs.send(CoverJob { raw, size, cache_dir, responder });
            }
        })
        .manage(resting_state.clone())
        .manage(discord_state.clone())
        .manage(watcher::WatchState::default())
        .setup(move |app| {
            // The window starts hidden (see tauri.conf.json) and is shown here,
            // unless Petal is reopening in the tray after an update.
            if !take_open_hidden(app.handle()) {
                show_main(app.handle());
            }
            build_tray(app.handle())?;
            covers_online::init(app.handle());
            playlist_pictures::init(app.handle());
            lyrics_online::init(app.handle());
            discord::start(discord_state.clone());
            resting::start(app.handle().clone(), resting_state.clone());
            Ok(())
        })
        .on_window_event(|window, event| {
            // The close button hides Petal to the tray (music keeps playing),
            // or quits, as chosen in Settings.
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                if CLOSE_TO_TRAY.load(Ordering::Relaxed) {
                    let _ = window.hide();
                } else {
                    quit_soon(window.app_handle());
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            quit_app,
            set_close_to_tray,
            open_hidden_next_time,
            storage::load_json,
            storage::save_json,
            storage::export_setup,
            storage::import_setup,
            library::scan_music_folder,
            library::allow_picture,
            library::song_lyrics,
            library::move_to_recycle_bin,
            covers_online::find_missing_covers,
            covers_online::clear_found_covers,
            discord::set_discord_status,
            watcher::watch_music_folder,
            edit_details::song_details,
            edit_details::save_song_details,
            m3u::export_playlist,
            m3u::import_playlist,
            lyrics_online::find_lyrics_online,
            playlist_pictures::set_playlist_picture,
            playlist_pictures::remove_playlist_picture,
            resting::set_auto_rest,
            resting::set_rest_games,
            resting::open_programs,
            spotify::spotify_sign_in,
            spotify::spotify_token,
            spotify::spotify_sign_out,
            spotify::computer_name,
            spotify::start_spotify_app,
            spotify::set_spotify_app_hidden,
            spotify_free::spotify_free_now,
            spotify_free::spotify_free_cover,
            spotify_free::spotify_free_control,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Petal");
}
