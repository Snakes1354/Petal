//! Playlist files (.m3u / .m3u8), the kind most music apps can read and
//! write. Petal saves a File Playlist as one, and reads one from another
//! app into a File Playlist.

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Component, Path, PathBuf};

/// One song to write into a playlist file.
#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct M3uSong {
    pub path: String,
    pub title: String,
    pub artist: String,
    pub duration_secs: f64,
}

/// What a playlist file held: its name and the song paths in it.
#[derive(Serialize, Debug)]
pub struct ImportedPlaylist {
    pub name: String,
    pub paths: Vec<String>,
}

/// Only .m3u and .m3u8 files: the commands never touch any other kind.
fn playlist_file(path: &str) -> Result<PathBuf, String> {
    let p = PathBuf::from(path);
    let ok = p
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("m3u") || e.eq_ignore_ascii_case("m3u8"));
    if ok {
        Ok(p)
    } else {
        Err("Pick a .m3u or .m3u8 playlist file".into())
    }
}

/// Lower-case on Windows, where paths ignore case; as-is elsewhere.
fn fold(s: &str) -> String {
    if cfg!(windows) {
        s.to_lowercase()
    } else {
        s.to_string()
    }
}

/// The playlist file's text. Songs inside the playlist's own folder are
/// written relative to it, so the folder can move as a whole; others in full.
pub fn write_m3u(dir: Option<&Path>, songs: &[M3uSong]) -> String {
    let mut out = String::from("#EXTM3U\n");
    let base = dir.map(|d| {
        let mut s = d.to_string_lossy().into_owned();
        if !s.ends_with(std::path::MAIN_SEPARATOR) {
            s.push(std::path::MAIN_SEPARATOR);
        }
        s
    });
    for song in songs {
        let secs = if song.duration_secs.is_finite() && song.duration_secs > 0.0 {
            song.duration_secs.round() as i64
        } else {
            -1
        };
        let label = format!("{} - {}", song.artist, song.title).replace(['\r', '\n'], " ");
        out.push_str(&format!("#EXTINF:{secs},{label}\n"));
        let path = match &base {
            Some(b) if fold(&song.path).starts_with(&fold(b)) => &song.path[b.len()..],
            _ => song.path.as_str(),
        };
        out.push_str(&path.replace(['\r', '\n'], ""));
        out.push('\n');
    }
    out
}

/// Text from a playlist file: UTF-8 (with or without a BOM), or, from older
/// apps, Windows' Western European code page.
pub fn decode(bytes: &[u8]) -> String {
    let bytes = bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(bytes);
    match std::str::from_utf8(bytes) {
        Ok(s) => s.to_string(),
        Err(_) => bytes.iter().map(|&b| cp1252(b)).collect(),
    }
}

/// Windows-1252: like Latin-1, plus curly quotes, dashes and the like in 0x80–0x9F.
fn cp1252(b: u8) -> char {
    const HIGH: [char; 32] = [
        '€', '\u{81}', '‚', 'ƒ', '„', '…', '†', '‡', 'ˆ', '‰', 'Š', '‹', 'Œ', '\u{8D}', 'Ž', '\u{8F}', '\u{90}', '‘', '’', '“', '”', '•', '–', '—', '˜', '™', 'š', '›', 'œ', '\u{9D}', 'ž', 'Ÿ',
    ];
    if (0x80..0xA0).contains(&b) {
        HIGH[(b - 0x80) as usize]
    } else {
        b as char
    }
}

/// "%20" and friends in file:// addresses.
fn percent_decode(s: &str) -> String {
    let hex = |c: u8| (c as char).to_digit(16).map(|d| d as u8);
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(h), Some(l)) = (hex(bytes[i + 1]), hex(bytes[i + 2])) {
                out.push(h * 16 + l);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Whether a path from a playlist names a full location ("C:\…", "\\server\…", "/…").
fn is_full(p: &str) -> bool {
    let b = p.as_bytes();
    (b.len() >= 3 && b[0].is_ascii_alphabetic() && b[1] == b':' && (b[2] == b'\\' || b[2] == b'/')) || p.starts_with("\\\\") || p.starts_with('/')
}

/// Joins a relative path onto the playlist's folder and tidies "." and "..".
fn resolve(base: &Path, rel: &str) -> String {
    let rel = rel.replace(['/', '\\'], std::path::MAIN_SEPARATOR_STR);
    let mut out = PathBuf::new();
    for c in base.join(rel).components() {
        match c {
            Component::ParentDir => {
                out.pop();
            }
            Component::CurDir => {}
            other => out.push(other),
        }
    }
    out.to_string_lossy().into_owned()
}

/// The song paths in a playlist file, in order, made full using the folder the file is in.
pub fn parse_m3u(text: &str, base: &Path) -> Vec<String> {
    let mut out = Vec::new();
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let path = if let Some(rest) = line.strip_prefix("file:///") {
            let p = percent_decode(rest);
            // "file:///C:/Music/…" on Windows, "file:///home/…" elsewhere.
            if p.as_bytes().get(1) == Some(&b':') {
                p.replace('/', "\\")
            } else {
                format!("/{p}")
            }
        } else if line.contains("://") {
            // Web addresses (internet radio and the like) aren't songs on this PC.
            continue;
        } else if is_full(line) {
            if line.as_bytes().get(1) == Some(&b':') || line.starts_with("\\\\") {
                line.replace('/', "\\")
            } else {
                line.to_string()
            }
        } else {
            resolve(base, line)
        };
        out.push(path);
    }
    out
}

/// Saves songs as a playlist file where the user chose.
#[tauri::command]
pub fn export_playlist(path: String, songs: Vec<M3uSong>) -> Result<(), String> {
    let p = playlist_file(&path)?;
    let text = write_m3u(p.parent(), &songs);
    fs::write(&p, text).map_err(|e| format!("The playlist couldn't be saved: {e}"))
}

/// Reads a playlist file the user chose.
#[tauri::command]
pub fn import_playlist(path: String) -> Result<ImportedPlaylist, String> {
    let p = playlist_file(&path)?;
    let len = fs::metadata(&p).map_err(|e| e.to_string())?.len();
    if len > 5_000_000 {
        return Err("That file is too big to be a playlist".into());
    }
    let bytes = fs::read(&p).map_err(|e| e.to_string())?;
    let base = p.parent().map(Path::to_path_buf).unwrap_or_default();
    let name = p
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Imported playlist")
        .to_string();
    Ok(ImportedPlaylist {
        name,
        paths: parse_m3u(&decode(&bytes), &base),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn song(path: &str, title: &str) -> M3uSong {
        M3uSong {
            path: path.into(),
            title: title.into(),
            artist: "Mira Vale".into(),
            duration_secs: 201.4,
        }
    }

    #[test]
    fn writes_songs_inside_the_folder_relative() {
        let dir = std::env::temp_dir().join("petal-m3u-out");
        let sep = std::path::MAIN_SEPARATOR;
        let inside = format!("{}{sep}Album{sep}1.mp3", dir.to_string_lossy());
        let text = write_m3u(Some(&dir), &[song(&inside, "One"), song("/elsewhere/2.flac", "Two\nlines")]);
        assert_eq!(
            text,
            format!("#EXTM3U\n#EXTINF:201,Mira Vale - One\nAlbum{sep}1.mp3\n#EXTINF:201,Mira Vale - Two lines\n/elsewhere/2.flac\n")
        );
    }

    #[test]
    fn reads_other_apps_playlists() {
        let base = Path::new("/music/lists");
        let text = "\u{FEFF}#EXTM3U\r\n#EXTINF:12,x - y\r\n../Album/1.mp3\r\n\r\n./2.mp3\r\nsub\\3.mp3\r\nC:/Music/4.mp3\r\nD:\\Music\\5.mp3\r\n\\\\nas\\share\\6.mp3\r\nfile:///C:/My%20Music/7.mp3\r\nfile:///home/me/8%C3%A9.mp3\r\nhttp://radio.example/stream\r\n/abs/9.mp3\r\n";
        let sep = std::path::MAIN_SEPARATOR;
        let got = parse_m3u(&decode(text.as_bytes()), base);
        assert_eq!(
            got,
            vec![
                format!("{sep}music{sep}Album{sep}1.mp3"),
                format!("{sep}music{sep}lists{sep}2.mp3"),
                format!("{sep}music{sep}lists{sep}sub{sep}3.mp3"),
                "C:\\Music\\4.mp3".to_string(),
                "D:\\Music\\5.mp3".to_string(),
                "\\\\nas\\share\\6.mp3".to_string(),
                "C:\\My Music\\7.mp3".to_string(),
                "/home/me/8é.mp3".to_string(),
                "/abs/9.mp3".to_string(),
            ]
        );
    }

    #[test]
    fn reads_old_western_european_text() {
        // "Beyoncé – Halo.mp3" saved by an old app in Windows-1252.
        let bytes = b"Beyonc\xE9 \x96 Halo.mp3";
        assert_eq!(decode(bytes), "Beyoncé – Halo.mp3");
        // A stray "%" or "%" before a non-hex letter is kept as it is.
        assert_eq!(percent_decode("100%_é%2"), "100%_é%2");
    }

    #[test]
    fn only_playlist_files() {
        assert!(playlist_file("C:\\a\\list.M3U8").is_ok());
        assert!(playlist_file("C:\\a\\list.m3u").is_ok());
        assert!(playlist_file("C:\\Windows\\system.ini").is_err());
        assert!(export_playlist("/tmp/evil.exe".into(), vec![]).is_err());
    }

    #[test]
    fn saves_and_reads_back() {
        let dir = std::env::temp_dir().join(format!("petal-m3u-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("Album")).unwrap();
        let a = dir.join("Album").join("1.mp3").to_string_lossy().into_owned();
        let file = dir.join("Mix.m3u8").to_string_lossy().into_owned();
        export_playlist(file.clone(), vec![song(&a, "One"), song("/other/2.mp3", "Two")]).unwrap();
        let back = import_playlist(file).unwrap();
        assert_eq!(back.name, "Mix");
        assert_eq!(back.paths, vec![a, "/other/2.mp3".to_string()]);
        fs::remove_dir_all(&dir).unwrap();
    }
}
