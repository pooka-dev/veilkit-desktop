use std::fs::Metadata;
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{DragDropEvent, Emitter, Manager, State, WebviewWindow, Window, WindowEvent};
use tokio::sync::Semaphore;

use crate::error::AppError;
use crate::sidecar::Sidecar;

const EXTENSIONS: &[&str] = &["docx", "hwpx", "xlsx", "csv", "md", "markdown"];
pub(crate) const FILE_LIMIT: u64 = 16 * 1024 * 1024;

#[derive(Clone, Copy, Debug, Eq, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Format {
    Docx,
    Hwpx,
    Xlsx,
    Csv,
    Markdown,
}

impl Format {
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
    path: PathBuf,
    identity: [u64; 2],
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
        let metadata = path.symlink_metadata().map_err(|_| unavailable())?;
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
            path,
            identity: identity(&metadata),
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

#[derive(Clone, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum Operation {
    Mask { options: Value },
    Restore { options: Value, keyset_id: String },
}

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
        let stem = input.path.file_stem().unwrap().to_str().unwrap();
        let extension = input.path.extension().unwrap().to_str().unwrap();
        Ok(format!("{stem}-{label}.{extension}"))
    }
}

fn approved_request(input: &Input, output: &Path, operation: Operation) -> Result<(&'static str, Value), AppError> {
    let target = selected_path(output)?;
    if Format::of(&target)? != input.selection.format {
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

#[derive(Serialize)]
pub struct Processed {
    name: String,
    #[serde(flatten)]
    result: Value,
}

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

#[cfg(test)]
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
