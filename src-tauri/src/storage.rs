//! Saves and loads Petal's JSON files (settings, saved lists, last session)
//! in the app's config folder. The frontend owns the shape of each file.

use std::fs;
use std::path::PathBuf;

use serde_json::Value;
use tauri::{AppHandle, Manager};

/// Only these names may be read or written, so the frontend can never
/// touch any other file through these commands.
const ALLOWED: [&str; 5] = ["settings", "data", "session", "queue", "stats"];

fn file_path(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
    if !ALLOWED.contains(&name) {
        return Err(format!("unknown store: {name}"));
    }
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join(format!("{name}.json")))
}

/// Returns the stored JSON, or `null` when nothing has been saved yet
/// (or the file is unreadable, so a damaged file never stops the app opening).
#[tauri::command]
pub fn load_json(app: AppHandle, name: String) -> Result<serde_json::Value, String> {
    let path = file_path(&app, &name)?;
    match fs::read_to_string(&path) {
        Ok(text) => Ok(serde_json::from_str(&text).unwrap_or(serde_json::Value::Null)),
        Err(_) => Ok(serde_json::Value::Null),
    }
}

/// Writes to a temporary file first and then renames it, so a crash or
/// power cut mid-save cannot leave a half-written file behind.
#[tauri::command]
pub fn save_json(app: AppHandle, name: String, value: serde_json::Value) -> Result<(), String> {
    let path = file_path(&app, &name)?;
    let tmp = path.with_extension("json.tmp");
    // The queue and Listening Stats can be big: kept compact. The rest stay readable.
    let text = if name == "queue" || name == "stats" {
        serde_json::to_string(&value)
    } else {
        serde_json::to_string_pretty(&value)
    }
    .map_err(|e| e.to_string())?;
    fs::write(&tmp, text).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &path).map_err(|e| e.to_string())
}

/// Only .json files the user picked in a Save or Open dialog.
fn setup_file(path: &str) -> Result<PathBuf, String> {
    let p = PathBuf::from(path);
    let is_json = p
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("json"));
    if !is_json {
        return Err("Pick a .json file".into());
    }
    Ok(p)
}

/// Saves the user's setup (their Settings) to a file they chose.
#[tauri::command]
pub fn export_setup(path: String, value: Value) -> Result<(), String> {
    let p = setup_file(&path)?;
    let text = serde_json::to_string_pretty(&value).map_err(|e| e.to_string())?;
    fs::write(p, text).map_err(|e| e.to_string())
}

/// Reads a setup file the user chose.
#[tauri::command]
pub fn import_setup(path: String) -> Result<Value, String> {
    let p = setup_file(&path)?;
    let len = fs::metadata(&p).map_err(|e| e.to_string())?.len();
    if len > 1_000_000 {
        return Err("That file is too big to be a Petal setup".into());
    }
    let text = fs::read_to_string(p).map_err(|e| e.to_string())?;
    serde_json::from_str(&text).map_err(|_| "That file isn't a Petal setup".to_string())
}
