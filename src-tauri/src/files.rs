#[cfg(unix)]
use std::fs::Metadata;
#[cfg(windows)]
use std::fs::{File, OpenOptions};
#[cfg(windows)]
use std::io::{Read, Seek};
#[cfg(unix)]
use std::os::unix::fs::MetadataExt;
#[cfg(windows)]
use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
use std::path::{Path, PathBuf};
#[cfg(windows)]
use std::sync::Arc;
use std::sync::Mutex;

use base64::prelude::*;
#[cfg(unix)]
use serde::Deserialize;
use serde::Serialize;
use serde_json::{json, Value};
use tauri::{DragDropEvent, Emitter, Manager, State, WebviewWindow, Window, WindowEvent};
use tokio::sync::Semaphore;

use crate::error::AppError;
use crate::sidecar::Sidecar;

#[cfg(unix)]
const EXTENSIONS: &[&str] = &[
    "docx", "hwpx", "xlsx", "csv", "md", "markdown", "png", "jpg", "jpeg", "pdf",
];
#[cfg(windows)]
const EXTENSIONS: &[&str] = &["png", "jpg", "jpeg", "pdf"];
pub(crate) const FILE_LIMIT: u64 = 16 * 1024 * 1024;

#[derive(Clone, Copy, Debug, Eq, PartialEq, serde::Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Format {
    Docx,
    Hwpx,
    Xlsx,
    Csv,
    Markdown,
    Image,
    Pdf,
}

impl Format {
    #[cfg(unix)]
    pub(crate) fn for_bulk(path: &Path) -> Result<Self, AppError> {
        match Self::of(path)? {
            Self::Image | Self::Pdf => Err(AppError::new(
                "FILE_FORMAT_UNSUPPORTED",
                "Media files must be reviewed in the single-file workbench.",
            )),
            format => Ok(format),
        }
    }

    pub(crate) fn of(path: &Path) -> Result<Self, AppError> {
        match path
            .extension()
            .and_then(|value| value.to_str())
            .map(str::to_ascii_lowercase)
            .as_deref()
        {
            Some("docx") => Ok(Self::Docx),
            Some("hwpx") => Ok(Self::Hwpx),
            Some("xlsx") => Ok(Self::Xlsx),
            Some("csv") => Ok(Self::Csv),
            Some("md" | "markdown") => Ok(Self::Markdown),
            Some("png" | "jpg" | "jpeg") => Ok(Self::Image),
            Some("pdf") => Ok(Self::Pdf),
            _ => Err(AppError::new(
                "FILE_FORMAT_UNSUPPORTED",
                "The requested file format is unsupported.",
            )),
        }
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct Selection {
    id: String,
    name: String,
    format: Format,
}

#[derive(Clone)]
struct Input {
    #[cfg(unix)]
    path: PathBuf,
    #[cfg(unix)]
    identity: [u64; 2],
    #[cfg(windows)]
    file: Arc<File>,
    selection: Selection,
}

pub struct FileSelection {
    input: Mutex<Option<Input>>,
    dialog: Semaphore,
}

impl Default for FileSelection {
    fn default() -> Self {
        Self {
            input: Mutex::new(None),
            dialog: Semaphore::new(1),
        }
    }
}

pub(crate) fn unavailable() -> AppError {
    AppError::new("FILE_UNAVAILABLE", "The input or output file is unavailable.")
}

fn selection_changed() -> AppError {
    AppError::new("FILE_SELECTION_CHANGED", "The file selection has changed.")
}

pub(crate) fn selected_path(path: &Path) -> Result<PathBuf, AppError> {
    let name = path
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(unavailable)?;
    let parent = path
        .parent()
        .filter(|parent| parent.is_absolute())
        .ok_or_else(unavailable)?;
    let path = parent.canonicalize().map_err(|_| unavailable())?.join(name);
    path.to_str().ok_or_else(unavailable)?;
    Ok(path)
}

#[cfg(unix)]
pub(crate) fn identity(metadata: &Metadata) -> [u64; 2] {
    [metadata.dev(), metadata.ino()]
}

pub(crate) fn random_id() -> Result<String, AppError> {
    let mut nonce = [0u8; 16];
    getrandom::fill(&mut nonce).map_err(|_| unavailable())?;
    Ok(nonce.iter().map(|byte| format!("{byte:02x}")).collect())
}

impl FileSelection {
    fn approve(&self, path: &Path) -> Result<Selection, AppError> {
        let path = selected_path(path)?;
        let format = Format::of(&path)?;
        #[cfg(unix)]
        let metadata = path.symlink_metadata().map_err(|_| unavailable())?;
        #[cfg(windows)]
        let file = {
            if !matches!(format, Format::Image | Format::Pdf) {
                return Err(AppError::new("FILE_FORMAT_UNSUPPORTED", "Choose a PNG, JPEG, or PDF."));
            }
            // Open and keep the selected file handle. A later path change cannot retarget it.
            const OPEN_REPARSE_POINT: u32 = 0x0020_0000;
            OpenOptions::new()
                .read(true)
                .custom_flags(OPEN_REPARSE_POINT)
                .open(&path)
                .map_err(|_| unavailable())?
        };
        #[cfg(windows)]
        let metadata = {
            const REPARSE_POINT: u32 = 0x400;
            let metadata = file.metadata().map_err(|_| unavailable())?;
            if metadata.file_attributes() & REPARSE_POINT != 0 {
                return Err(unavailable());
            }
            metadata
        };
        if !metadata.is_file() {
            return Err(unavailable());
        }
        if metadata.len() > FILE_LIMIT {
            return Err(AppError::new("FILE_TOO_LARGE", "The file exceeds size limits."));
        }
        let selection = Selection {
            id: random_id()?,
            name: path.file_name().unwrap().to_str().unwrap().to_owned(),
            format,
        };
        *self.input.lock().unwrap() = Some(Input {
            #[cfg(unix)]
            path,
            #[cfg(unix)]
            identity: identity(&metadata),
            #[cfg(windows)]
            file: Arc::new(file),
            selection: selection.clone(),
        });
        Ok(selection)
    }

    fn approve_drop(&self, paths: &[PathBuf]) -> Result<Selection, AppError> {
        let [path] = paths else {
            return Err(AppError::new("FILE_DROP_SINGLE", "Drop one file at a time."));
        };
        self.approve(path)
    }

    fn get(&self, id: &str) -> Result<Input, AppError> {
        self.input
            .lock()
            .unwrap()
            .as_ref()
            .filter(|input| input.selection.id == id)
            .cloned()
            .ok_or_else(selection_changed)
    }

    pub(crate) fn begin_dialog(&self) -> Result<tokio::sync::SemaphorePermit<'_>, AppError> {
        self.dialog
            .try_acquire()
            .map_err(|_| AppError::new("FILE_BUSY", "A file action is already open."))
    }
}

pub fn on_window_event(window: &Window, event: &WindowEvent) {
    if window.label() != "main" {
        return;
    }
    if let WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) = event {
        let selection = window.state::<FileSelection>();
        let Ok(_permit) = selection.begin_dialog() else { return };
        let _ = window.emit_to("main", "veilkit-file-drop", selection.approve_drop(paths));
    }
}

#[cfg(unix)]
#[derive(Clone, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum Operation {
    Mask { options: Value },
    Restore { options: Value, keyset_id: String },
}

#[cfg(unix)]
impl Operation {
    fn suggested_name(&self, input: &Input) -> Result<String, AppError> {
        let label = match self {
            Self::Mask { options } if options.is_object() => "masked",
            Self::Restore { options, keyset_id }
                if options.is_object()
                    && keyset_id.len() == 32
                    && keyset_id.bytes().all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f')) =>
            {
                "restored"
            }
            _ => return Err(AppError::invalid_params()),
        };
        if input.selection.format == Format::Image && !has_png_extension(&input.path) {
            return Err(AppError::new(
                "FILE_FORMAT_UNSUPPORTED",
                "JPEG is available only for AI preparation.",
            ));
        }
        let stem = input.path.file_stem().unwrap().to_str().unwrap();
        let extension = input.path.extension().unwrap().to_str().unwrap();
        Ok(format!("{stem}-{label}.{extension}"))
    }
}

#[cfg(unix)]
fn has_png_extension(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("png"))
}

#[cfg(unix)]
fn approved_request(input: &Input, output: &Path, operation: Operation) -> Result<(&'static str, Value), AppError> {
    let target = selected_path(output)?;
    if Format::of(&target)? != input.selection.format
        || (input.selection.format == Format::Image && !has_png_extension(&target))
    {
        return Err(AppError::new(
            "FILE_FORMAT_UNSUPPORTED",
            "The input and output file formats must match.",
        ));
    }
    match target.symlink_metadata() {
        Ok(_) => return Err(AppError::new("FILE_EXISTS", "The output already exists.")),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(_) => return Err(unavailable()),
    }
    let parent = target.parent().unwrap().symlink_metadata().map_err(|_| unavailable())?;
    if !parent.is_dir() {
        return Err(unavailable());
    }
    let mut params = json!({
        "input": input.path,
        "output": target,
        "identity": { "input": input.identity, "output_parent": identity(&parent) },
    });
    let method = match operation {
        Operation::Mask { options } => {
            params["options"] = options;
            "mask_file"
        }
        Operation::Restore { options, keyset_id } => {
            params["options"] = options;
            params["keyset_id"] = keyset_id.into();
            "restore_file"
        }
    };
    Ok((method, params))
}

#[tauri::command]
pub async fn pick_file(window: WebviewWindow, access: State<'_, FileSelection>) -> Result<Option<Selection>, AppError> {
    let _permit = access.begin_dialog()?;
    let file = rfd::AsyncFileDialog::new()
        .set_parent(&window)
        .set_title("입력 파일 선택")
        .add_filter("문서", EXTENSIONS)
        .pick_file()
        .await;
    file.map(|file| access.approve(file.path())).transpose()
}

#[tauri::command]
pub async fn preview_media(
    access: State<'_, FileSelection>,
    sidecar: State<'_, Sidecar>,
    input_id: String,
    page: u16,
    layout: Option<bool>,
) -> Result<Value, AppError> {
    let _permit = access.begin_dialog()?;
    let input = access.get(&input_id)?;
    sidecar
        .call(
            "preview_media",
            json!({
                "media": input.media_source()?, "page": page, "layout": layout.unwrap_or(false),
            }),
        )
        .await
}

impl Input {
    fn media_source(&self) -> Result<Value, AppError> {
        if !matches!(self.selection.format, Format::Image | Format::Pdf) {
            return Err(AppError::invalid_params());
        }
        #[cfg(unix)]
        return Ok(json!({ "input": self.path, "identity": self.identity }));
        #[cfg(windows)]
        {
            // The single-file semaphore serializes reads of this handle and its cursor.
            let mut file = &*self.file;
            file.rewind().map_err(|_| unavailable())?;
            let mut data = Vec::new();
            file.take(FILE_LIMIT + 1)
                .read_to_end(&mut data)
                .map_err(|_| unavailable())?;
            if data.len() as u64 > FILE_LIMIT {
                return Err(AppError::new("FILE_TOO_LARGE", "The file exceeds size limits."));
            }
            Ok(json!({ "format": self.selection.format, "data": BASE64_STANDARD.encode(data) }))
        }
    }
}

#[tauri::command]
pub async fn prepare_payload(
    access: State<'_, FileSelection>,
    sidecar: State<'_, Sidecar>,
    input_id: String,
    dictionary: Vec<String>,
    visible_only: bool,
    korean_finance: Option<bool>,
) -> Result<Value, AppError> {
    let _permit = access.begin_dialog()?;
    let input = access.get(&input_id)?;
    sidecar
        .call(
            "prepare_payload",
            json!({
                "media": input.media_source()?,
                "dictionary": dictionary,
                "visible_only": visible_only,
                "korean_finance": korean_finance.unwrap_or_default(),
            }),
        )
        .await
}

#[tauri::command]
pub async fn restore_payload(sidecar: State<'_, Sidecar>, id: String, text: String) -> Result<Value, AppError> {
    sidecar.call("restore_payload", json!({ "id": id, "text": text })).await
}

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ImageApproval {
    page: u16,
    digest: String,
    bounds: Vec<[u16; 4]>,
}

#[tauri::command]
pub async fn export_payload_image(
    window: WebviewWindow,
    access: State<'_, FileSelection>,
    sidecar: State<'_, Sidecar>,
    input_id: String,
    approval: ImageApproval,
) -> Result<Option<String>, AppError> {
    let _permit = access.begin_dialog()?;
    let input = access.get(&input_id)?;
    let source = input.media_source()?;
    let result = sidecar
        .call(
            "export_payload_image",
            json!({
                "media": source, "page": approval.page, "digest": approval.digest, "bounds": approval.bounds,
            }),
        )
        .await?;
    let jpeg = BASE64_STANDARD
        .decode(result.as_str().ok_or_else(AppError::invalid_params)?)
        .map_err(|_| AppError::invalid_params())?;
    if jpeg.len() > 4 * 1024 * 1024 || !jpeg.starts_with(&[0xff, 0xd8]) {
        return Err(AppError::invalid_params());
    }
    let suggested = format!("veilkit-page-{}.jpg", u32::from(approval.page) + 1);
    let file = rfd::AsyncFileDialog::new()
        .set_parent(&window)
        .set_title("공유용 JPEG 저장")
        .add_filter("JPEG", &["jpg", "jpeg"])
        .set_file_name(suggested)
        .save_file()
        .await;
    let Some(file) = file else { return Ok(None) };
    let target = selected_path(file.path())?;
    if !target
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("jpg") || ext.eq_ignore_ascii_case("jpeg"))
    {
        return Err(AppError::invalid_params());
    }
    publish_jpeg(&target, &jpeg)?;
    Ok(Some(target.file_name().unwrap().to_string_lossy().into_owned()))
}

fn output_exists() -> AppError {
    AppError::new("FILE_EXISTS", "The output already exists.")
}

#[cfg(unix)]
fn publish_jpeg(path: &Path, bytes: &[u8]) -> Result<(), AppError> {
    use rustix::fs::{self, AtFlags, Mode, OFlags};
    use rustix::io::Errno;
    use std::io::Write;

    let folder = fs::open(
        path.parent().unwrap(),
        OFlags::RDONLY | OFlags::DIRECTORY | OFlags::NOFOLLOW | OFlags::CLOEXEC,
        Mode::empty(),
    )
    .map_err(|_| unavailable())?;
    let temporary = format!(".veilkit-{}", random_id()?);
    let fd = fs::openat(
        &folder,
        temporary.as_str(),
        OFlags::WRONLY | OFlags::CREATE | OFlags::EXCL | OFlags::CLOEXEC,
        Mode::RUSR | Mode::WUSR,
    )
    .map_err(|_| unavailable())?;
    let mut file = std::fs::File::from(fd);
    let result = file
        .write_all(bytes)
        .and_then(|()| file.sync_all())
        .map_err(|_| unavailable());
    let result = result.and_then(|()| {
        let name = path.file_name().unwrap();
        fs::linkat(&folder, temporary.as_str(), &folder, name, AtFlags::empty()).map_err(|error| {
            if error == Errno::EXIST {
                output_exists()
            } else {
                unavailable()
            }
        })
    });
    let _ = fs::unlinkat(&folder, temporary.as_str(), AtFlags::empty());
    result
}

#[cfg(windows)]
fn publish_jpeg(path: &Path, bytes: &[u8]) -> Result<(), AppError> {
    use std::io::Write;
    let parent = path.parent().unwrap();
    // Keep the approved directory open without FILE_SHARE_DELETE during publication.
    let folder = OpenOptions::new()
        .read(true)
        .share_mode(0x1 | 0x2)
        .custom_flags(0x0200_0000 | 0x0020_0000) // BACKUP_SEMANTICS | OPEN_REPARSE_POINT
        .open(parent)
        .map_err(|_| unavailable())?;
    let metadata = folder.metadata().map_err(|_| unavailable())?;
    if !metadata.is_dir() || metadata.file_attributes() & 0x400 != 0 {
        return Err(unavailable());
    }
    let mut draft = tempfile::NamedTempFile::new_in(parent).map_err(|_| unavailable())?;
    draft.write_all(bytes).map_err(|_| unavailable())?;
    draft.persist_noclobber(path).map_err(|error| {
        if error.error.kind() == std::io::ErrorKind::AlreadyExists {
            output_exists()
        } else {
            unavailable()
        }
    })?;
    Ok(())
}

#[cfg(unix)]
#[derive(Serialize)]
pub struct Processed {
    name: String,
    #[serde(flatten)]
    result: Value,
}

#[cfg(unix)]
#[tauri::command]
pub async fn process_file(
    window: WebviewWindow,
    access: State<'_, FileSelection>,
    sidecar: State<'_, Sidecar>,
    input_id: String,
    operation: Operation,
) -> Result<Option<Processed>, AppError> {
    let _permit = access.begin_dialog()?;
    let input = access.get(&input_id)?;
    let suggested = operation.suggested_name(&input)?;
    let file = rfd::AsyncFileDialog::new()
        .set_parent(&window)
        .set_title("결과 파일 저장")
        .set_directory(input.path.parent().unwrap())
        .set_file_name(suggested)
        .save_file()
        .await;
    let Some(file) = file else {
        return Ok(None);
    };
    let path = file.path();
    let (method, params) = approved_request(&input, path, operation)?;
    let mut result = sidecar.call(method, params).await?;
    if let Some(result) = result.as_object_mut() {
        result.remove("sha256");
    }
    let name = path.file_name().unwrap().to_str().unwrap().to_owned();
    Ok(Some(Processed { name, result }))
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use crate::profile::{KeySource, Profile};
    use std::fs;
    use std::os::unix::fs::symlink;

    #[test]
    fn accepts_only_one_regular_supported_document_and_exposes_no_path() {
        let directory = tempfile::tempdir().unwrap();
        let source = directory.path().join("synthetic.MD");
        fs::write(&source, "").unwrap();
        let link = directory.path().join("link.md");
        symlink(&source, &link).unwrap();
        let access = FileSelection::default();
        assert_eq!(access.approve_drop(&[]).unwrap_err().code, "FILE_DROP_SINGLE");
        assert_eq!(access.approve(&link).unwrap_err().code, "FILE_UNAVAILABLE");
        let selected = access.approve_drop(std::slice::from_ref(&source)).unwrap();
        assert_eq!(
            serde_json::to_value(&selected).unwrap(),
            json!({ "id": selected.id, "name": "synthetic.MD", "format": "markdown" })
        );
        assert!(access.get(&source.to_string_lossy()).is_err());
        assert!(access.get(&selected.id).is_ok());
        access.approve(&source).unwrap();
        assert!(access.get(&selected.id).is_err());

        fs::File::create(&source).unwrap().set_len(FILE_LIMIT + 1).unwrap();
        assert_eq!(access.approve(&source).unwrap_err().code, "FILE_TOO_LARGE");
    }

    #[tokio::test]
    async fn selected_files_round_trip_through_the_sidecar() {
        let directory = tempfile::tempdir().unwrap();
        let root = directory.path();
        let original = "# Sample\n\nsynthetic@example.org\n";
        let source = root.join("input.md");
        let masked = root.join("masked.markdown");
        let restored = root.join("restored.md");
        fs::write(&source, original).unwrap();
        let access = FileSelection::default();
        let input = access.get(&access.approve(&source).unwrap().id).unwrap();
        let mask = Operation::Mask { options: json!({}) };
        assert_eq!(
            approved_request(&input, &source, mask.clone()).unwrap_err().code,
            "FILE_EXISTS"
        );
        assert_eq!(
            approved_request(&input, &root.join("bad.csv"), mask.clone())
                .unwrap_err()
                .code,
            "FILE_FORMAT_UNSUPPORTED"
        );

        let sidecar = Sidecar::new(Profile::new(root.join("profile"), KeySource::Ephemeral, "test"));
        let formats = sidecar.call("capabilities", json!({})).await.unwrap();
        if formats["formats"]["markdown"] != true {
            // The default environment intentionally omits native formats.
            return;
        }
        let (method, params) = approved_request(&input, &masked, mask).unwrap();
        let reply = sidecar.call(method, params.clone()).await.unwrap();
        assert_eq!(reply["verified"], true);
        assert!(!fs::read_to_string(&masked).unwrap().contains("synthetic@example.org"));
        assert_eq!(sidecar.call(method, params).await.unwrap_err().code, "FILE_EXISTS");

        let input = access.get(&access.approve(&masked).unwrap().id).unwrap();
        let restore = Operation::Restore {
            options: json!({}),
            keyset_id: reply["keyset_id"].as_str().unwrap().into(),
        };
        let (method, params) = approved_request(&input, &restored, restore).unwrap();
        sidecar.call(method, params).await.unwrap();
        assert_eq!(fs::read_to_string(&restored).unwrap(), original);
        assert_eq!(fs::read_to_string(&source).unwrap(), original);
        sidecar.shutdown();
    }
}
