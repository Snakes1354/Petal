//! Edit Song Details: changes a Local File's title, artist, album, track
//! number and Cover Art inside the file itself. Each file type's own tag
//! is edited through lofty's "split and merge", so anything else stored in
//! the file (other details, lyrics, ratings...) is kept as it was.

use std::fs::File;
use std::path::Path;

use lofty::config::{ParseOptions, WriteOptions};
use lofty::file::{AudioFile, FileType};
use lofty::flac::FlacFile;
use lofty::id3::v2::{Id3v2Tag, Id3v2Version};
use lofty::iff::wav::WavFile;
use lofty::mp4::Mp4File;
use lofty::mpeg::MpegFile;
use lofty::ogg::tag::VorbisComments;
use lofty::ogg::{OggPictureStorage, OpusFile, VorbisFile};
use lofty::picture::{MimeType, Picture, PictureType};
use lofty::probe::Probe;
use lofty::tag::{Accessor, MergeTag, SplitTag, Tag};
use serde::{Deserialize, Serialize};

use crate::library::{is_audio, LocalFile, PICTURE_EXTENSIONS};

#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum CoverChange {
    Keep,
    Remove,
    Set { path: String },
}

#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct NewDetails {
    pub title: String,
    pub artist: String,
    pub album: String,
    pub track_number: Option<u32>,
    pub cover: CoverChange,
}

/// What's written in the file now (empty where nothing is).
#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SongDetails {
    pub title: String,
    pub artist: String,
    pub album: String,
    pub track_number: Option<u32>,
    pub has_cover_inside: bool,
}

fn checked(path: &Path) -> Result<(), String> {
    if !is_audio(path) || !path.is_file() {
        return Err("That song file wasn't found.".into());
    }
    Ok(())
}

pub fn read_details(path: &Path) -> Result<SongDetails, String> {
    use lofty::file::TaggedFileExt;
    checked(path)?;
    let tagged = Probe::open(path).and_then(|p| p.read()).map_err(|_| "This file's details couldn't be read.".to_string())?;
    let tag = tagged.primary_tag().or_else(|| tagged.first_tag());
    let text = |v: Option<std::borrow::Cow<'_, str>>| v.map(|s| s.into_owned()).unwrap_or_default();
    Ok(SongDetails {
        title: text(tag.and_then(|t| t.title())),
        artist: text(tag.and_then(|t| t.artist())),
        album: text(tag.and_then(|t| t.album())),
        track_number: tag.and_then(|t| t.track()),
        has_cover_inside: tagged.tags().iter().any(|t| !t.pictures().is_empty()),
    })
}

/// The new picture, checked to really be a picture (at most 20 MB).
fn load_picture(path: &str) -> Result<Picture, String> {
    let p = Path::new(path);
    let ok = p
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| PICTURE_EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()));
    let too_big = p.metadata().map(|m| m.len() > 20 * 1024 * 1024).unwrap_or(true);
    if !ok || too_big {
        return Err("Pick a JPG, PNG or WebP picture under 20 MB.".into());
    }
    let bytes = std::fs::read(p).map_err(|_| "That picture couldn't be opened.".to_string())?;
    let format = image::guess_format(&bytes).map_err(|_| "That file isn't a picture Petal can read.".to_string())?;
    image::load_from_memory(&bytes).map_err(|_| "That picture seems to be damaged.".to_string())?;
    let mime = match format {
        image::ImageFormat::Png => MimeType::Png,
        image::ImageFormat::Jpeg => MimeType::Jpeg,
        // WebP has no lofty MimeType; most players only read JPG and PNG
        // covers anyway, so it's stored as a JPEG.
        _ => {
            let jpeg = crate::library::shrink_picture(&bytes, 1400).ok_or("That picture seems to be damaged.")?;
            return Ok(Picture::unchecked(jpeg).pic_type(PictureType::CoverFront).mime_type(MimeType::Jpeg).build());
        }
    };
    Ok(Picture::unchecked(bytes).pic_type(PictureType::CoverFront).mime_type(mime).build())
}

/// Changes a generic tag: the text, and the pictures (unless they live
/// outside the tag, as in FLAC files).
fn apply(tag: &mut Tag, d: &NewDetails, picture: &Option<Picture>, pictures_in_tag: bool) {
    let set = |tag: &mut Tag, v: &str, setter: fn(&mut Tag, String), remover: fn(&mut Tag)| {
        let v = v.trim();
        if v.is_empty() {
            remover(tag)
        } else {
            setter(tag, v.to_string())
        }
    };
    set(tag, &d.title, |t, v| t.set_title(v), |t| t.remove_title());
    set(tag, &d.artist, |t, v| t.set_artist(v), |t| t.remove_artist());
    set(tag, &d.album, |t, v| t.set_album(v), |t| t.remove_album());
    match d.track_number.filter(|n| *n > 0) {
        Some(n) => tag.set_track(n),
        None => tag.remove_track(),
    }
    if pictures_in_tag && !matches!(d.cover, CoverChange::Keep) {
        while !tag.pictures().is_empty() {
            tag.remove_picture(0);
        }
        if let Some(p) = picture {
            tag.push_picture(p.clone());
        }
    }
}

fn edit<T>(tag: T, d: &NewDetails, picture: &Option<Picture>, pictures_in_tag: bool) -> T
where
    T: SplitTag,
    T::Remainder: MergeTag<Merged = T>,
{
    let (rest, mut generic) = tag.split_tag();
    apply(&mut generic, d, picture, pictures_in_tag);
    rest.merge_tag(generic)
}

/// Keeps an MP3's ID3 version: Windows Explorer reads version 2.3 best.
fn id3_options(tag: Option<&Id3v2Tag>) -> WriteOptions {
    WriteOptions::default().use_id3v23(tag.is_some_and(|t| t.original_version() == Id3v2Version::V3))
}

pub fn write_details(path: &Path, d: &NewDetails) -> Result<(), String> {
    checked(path)?;
    let picture = match &d.cover {
        CoverChange::Set { path } => Some(load_picture(path)?),
        _ => None,
    };
    let kind = Probe::open(path)
        .ok()
        .and_then(|p| p.guess_file_type().ok())
        .and_then(|p| p.file_type())
        .ok_or("This file's type wasn't recognised.")?;
    let opts = ParseOptions::new();
    let unreadable = |_| "This file's details couldn't be read, so nothing was changed.".to_string();
    let mut f = File::open(path).map_err(|_| "That song file couldn't be opened.".to_string())?;
    let saved = match kind {
        FileType::Mpeg => {
            let mut file = MpegFile::read_from(&mut f, opts).map_err(unreadable)?;
            let w = id3_options(file.id3v2());
            let tag = file.remove_id3v2().unwrap_or_default();
            file.set_id3v2(edit(tag, d, &picture, true));
            drop(f);
            file.save_to_path(path, w)
        }
        FileType::Wav => {
            let mut file = WavFile::read_from(&mut f, opts).map_err(unreadable)?;
            let w = id3_options(file.id3v2());
            let tag = file.remove_id3v2().unwrap_or_default();
            file.set_id3v2(edit(tag, d, &picture, true));
            drop(f);
            file.save_to_path(path, w)
        }
        FileType::Mp4 => {
            let mut file = Mp4File::read_from(&mut f, opts).map_err(unreadable)?;
            let tag = file.remove_ilst().unwrap_or_default();
            file.set_ilst(edit(tag, d, &picture, true));
            drop(f);
            file.save_to_path(path, WriteOptions::default())
        }
        FileType::Vorbis => {
            let mut file = VorbisFile::read_from(&mut f, opts).map_err(unreadable)?;
            let tag = file.remove_vorbis_comments();
            file.set_vorbis_comments(edit(tag, d, &picture, true));
            drop(f);
            file.save_to_path(path, WriteOptions::default())
        }
        FileType::Opus => {
            let mut file = OpusFile::read_from(&mut f, opts).map_err(unreadable)?;
            let tag = file.remove_vorbis_comments();
            file.set_vorbis_comments(edit(tag, d, &picture, true));
            drop(f);
            file.save_to_path(path, WriteOptions::default())
        }
        FileType::Flac => {
            let mut file = FlacFile::read_from(&mut f, opts).map_err(unreadable)?;
            let tag = file.remove_vorbis_comments().unwrap_or_else(VorbisComments::default);
            // FLAC keeps pictures beside the details, not in them.
            file.set_vorbis_comments(edit(tag, d, &picture, true));
            if !matches!(d.cover, CoverChange::Keep) {
                for kind in [PictureType::CoverFront, PictureType::CoverBack, PictureType::Other, PictureType::Media, PictureType::Leaflet, PictureType::Artist, PictureType::Band] {
                    file.remove_picture_type(kind);
                }
            }
            drop(f);
            file.save_to_path(path, WriteOptions::default())
        }
        _ => return Err("Petal can't change details in this kind of file.".into()),
    };
    saved.map_err(|e| {
        if e.to_string().to_lowercase().contains("denied") || e.to_string().to_lowercase().contains("permission") {
            "Couldn't save: the file is read-only or another program is using it.".to_string()
        } else {
            format!("Couldn't save the details: {e}")
        }
    })
}

#[tauri::command]
pub async fn song_details(path: String) -> Result<SongDetails, String> {
    tauri::async_runtime::spawn_blocking(move || read_details(Path::new(&path)))
        .await
        .map_err(|e| e.to_string())?
}

/// Saves new details into the file and returns the song as Petal now sees it.
#[tauri::command]
pub async fn save_song_details(path: String, details: NewDetails) -> Result<LocalFile, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let p = Path::new(&path);
        write_details(p, &details)?;
        crate::library::forget_missing_covers();
        Ok(crate::library::read_file(p))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use lofty::id3::v2::{Frame, PrivateFrame};

    fn details(title: &str, track: Option<u32>, cover: CoverChange) -> NewDetails {
        NewDetails { title: title.into(), artist: "New Artist".into(), album: "New Album".into(), track_number: track, cover }
    }

    #[test]
    fn edits_mp3_style_tags_and_keeps_the_rest() {
        let dir = std::env::temp_dir().join(format!("petal-edit-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let song = dir.join("song.wav");
        crate::library::tests::silent_wav(&song);

        // A version 2.3 tag with a detail Petal doesn't know about (private data from another app).
        let mut id3 = Id3v2Tag::new();
        id3.set_title("Old".into());
        id3.insert(Frame::Private(PrivateFrame::new("other.app", vec![1u8, 2, 3])));
        let mut file = WavFile::read_from(&mut File::open(&song).unwrap(), ParseOptions::new()).unwrap();
        file.set_id3v2(id3);
        file.save_to_path(&song, WriteOptions::default().use_id3v23(true)).unwrap();

        let png = dir.join("art.png");
        image::RgbImage::from_pixel(64, 64, image::Rgb([200, 30, 30])).save(&png).unwrap();

        write_details(&song, &details("  New Title ", Some(7), CoverChange::Set { path: png.to_string_lossy().into() })).unwrap();
        let d = read_details(&song).unwrap();
        assert_eq!(d, SongDetails { title: "New Title".into(), artist: "New Artist".into(), album: "New Album".into(), track_number: Some(7), has_cover_inside: true });
        assert_eq!(crate::library::read_file(&song).title, "New Title");
        assert!(crate::library::own_cover(&song).is_some());
        // The sound is still there, the unknown detail was kept, the version too.
        assert!((crate::library::read_file(&song).duration_secs - 1.0).abs() < 0.1);
        let file = WavFile::read_from(&mut File::open(&song).unwrap(), ParseOptions::new()).unwrap();
        let tag = file.id3v2().unwrap();
        let private = tag.into_iter().find_map(|f| match f {
            Frame::Private(p) => Some(p.private_data.to_vec()),
            _ => None,
        });
        assert_eq!(private, Some(vec![1, 2, 3]));
        assert_eq!(tag.original_version(), Id3v2Version::V3);

        // Keep the picture, clear the title and track: the file name shows again.
        write_details(&song, &details("", None, CoverChange::Keep)).unwrap();
        let d = read_details(&song).unwrap();
        assert_eq!((d.title.as_str(), d.track_number, d.has_cover_inside), ("", None, true));
        assert_eq!(crate::library::read_file(&song).title, "song");

        // Remove the picture.
        write_details(&song, &details("T", None, CoverChange::Remove)).unwrap();
        assert!(!read_details(&song).unwrap().has_cover_inside);

        // Not a picture: refused, nothing changed.
        let fake = dir.join("fake.jpg");
        std::fs::write(&fake, b"not a picture").unwrap();
        assert!(write_details(&song, &details("X", None, CoverChange::Set { path: fake.to_string_lossy().into() })).is_err());
        assert_eq!(read_details(&song).unwrap().title, "T");
        // Not a song: refused.
        assert!(write_details(&png, &details("X", None, CoverChange::Keep)).is_err());

        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Runs over real MP3, FLAC, M4A, OGG and Opus files when given a folder of them
    /// (cargo test -- --ignored, with PETAL_TEST_SONGS set).
    #[test]
    #[ignore]
    fn edits_every_kind_of_file() {
        let Ok(dir) = std::env::var("PETAL_TEST_SONGS") else { return };
        let png = std::env::temp_dir().join("petal-edit-art.png");
        image::RgbImage::from_pixel(32, 32, image::Rgb([0, 90, 200])).save(&png).unwrap();
        for ext in ["mp3", "flac", "m4a", "ogg", "opus"] {
            let original = Path::new(&dir).join(format!("song.{ext}"));
            let song = std::env::temp_dir().join(format!("petal-edit-copy.{ext}"));
            std::fs::copy(&original, &song).unwrap();
            let length = crate::library::read_file(&song).duration_secs;
            // Every detail in the file, apart from the ones Petal changes.
            let others = |p: &Path| -> Vec<String> {
                use lofty::file::TaggedFileExt;
                use lofty::tag::ItemKey;
                let t = Probe::open(p).unwrap().read().unwrap();
                let mut v: Vec<String> = t
                    .tags()
                    .iter()
                    .flat_map(|tag| tag.items())
                    .filter(|i| ![ItemKey::TrackTitle, ItemKey::TrackArtist, ItemKey::AlbumTitle, ItemKey::TrackNumber].contains(&i.key()))
                    .map(|i| format!("{:?}={:?}", i.key(), i.value()))
                    .collect();
                v.sort();
                v
            };
            let before = others(&song);
            assert!(!before.is_empty(), "{ext}: has other details");
            write_details(&song, &details("Changed", Some(3), CoverChange::Set { path: png.to_string_lossy().into() })).unwrap_or_else(|e| panic!("{ext}: {e}"));
            let d = read_details(&song).unwrap();
            assert_eq!((d.title.as_str(), d.artist.as_str(), d.album.as_str(), d.track_number, d.has_cover_inside), ("Changed", "New Artist", "New Album", Some(3), true), "{ext}");
            assert!(crate::library::own_cover(&song).is_some(), "{ext} cover");
            assert!((crate::library::read_file(&song).duration_secs - length).abs() < 0.05, "{ext} length");
            // Everything else (the comment, the encoder...) is still there.
            assert_eq!(others(&song), before, "{ext} other details");
            // Even details lofty can't read (ffmpeg puts an MP3's comment in a TXXX frame) stay.
            let bytes = std::fs::read(&song).unwrap();
            assert!(bytes.windows(7).any(|w| w == b"keep me"), "{ext} raw comment");
            println!("{ext}: kept {before:?}");
            write_details(&song, &details("Again", None, CoverChange::Remove)).unwrap();
            let d = read_details(&song).unwrap();
            assert_eq!((d.title.as_str(), d.track_number, d.has_cover_inside), ("Again", None, false), "{ext} remove");
            // The sound still decodes from start to end without errors.
            if let Ok(out) = std::process::Command::new("ffmpeg").args(["-v", "error", "-i"]).arg(&song).args(["-f", "null", "-"]).output() {
                assert!(out.status.success() && out.stderr.is_empty(), "{ext} decode: {}", String::from_utf8_lossy(&out.stderr));
            }
            println!("{ext}: ok");
            let _ = std::fs::remove_file(&song);
        }
    }
}
