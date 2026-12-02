mod manifest;
mod plan;
mod storage;

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, DragDropEvent, Emitter, Manager, State, WebviewWindow, Window, WindowEvent};
use tokio::sync::Notify;
use zeroize::Zeroizing;

use crate::error::AppError;
use crate::files::{random_id, unavailable, FileSelection};
use crate::sidecar::Sidecar;
use manifest::{Entry, Issue, Manifest, ResultState};
use plan::{verify_completed, Plan, Source};
use storage::Directory;

#[derive(Default)]
pub struct Bulk {
    selection: Mutex<Option<(Selection, Source)>>,
    current: Mutex<Option<Arc<Job>>>,
}

#[derive(Clone, Serialize)]
pub struct Selection {
    id: String,
    label: String,
    folder: bool,
}

impl Bulk {
    fn select(&self, paths: &[PathBuf]) -> Result<Selection, AppError> {
        let source = Source::select(paths)?;
        let selection = Selection {
            id: random_id()?,
            label: source.label(),
            folder: matches!(source, Source::Folder(_)),
        };
        *self.selection.lock().unwrap() = Some((selection.clone(), source));
        Ok(selection)
    }

    fn source(&self, id: &str) -> Result<Source, AppError> {
        self.selection
            .lock()
            .unwrap()
            .as_ref()
            .filter(|(selection, _)| selection.id == id)
            .map(|(_, source)| source.clone())
            .ok_or_else(|| AppError::new("FILE_SELECTION_CHANGED", "The file selection has changed."))
    }

    fn current(&self) -> Option<Arc<Job>> {
        self.current.lock().unwrap().clone()
    }

    fn job(&self, id: &str) -> Result<Arc<Job>, AppError> {
        self.current().filter(|job| job.id == id).ok_or_else(invalid_action)
    }
}

pub fn on_window_event(window: &Window, event: &WindowEvent) {
    if window.label() != "main" {
        return;
    }
    if let WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) = event {
        let selection = window.state::<FileSelection>();
        let Ok(_permit) = selection.begin_dialog() else { return };
        let _ = window.emit_to("main", "veilkit-bulk-drop", window.state::<Bulk>().select(paths));
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Pick {
    Folder,
    Files,
}

#[tauri::command]
pub async fn bulk_pick(
    window: WebviewWindow,
    bulk: State<'_, Bulk>,
    files: State<'_, FileSelection>,
    pick: Pick,
) -> Result<Option<Selection>, AppError> {
    let _permit = files.begin_dialog()?;
    let dialog = rfd::AsyncFileDialog::new().set_parent(&window);
    let paths: Option<Vec<_>> = match pick {
        Pick::Folder => dialog
            .set_title("입력 폴더 선택")
            .pick_folder()
            .await
            .map(|folder| vec![folder.path().to_owned()]),
        Pick::Files => dialog
            .set_title("입력 파일 선택")
            .pick_files()
            .await
            .map(|files| files.iter().map(|file| file.path().to_owned()).collect()),
    };
    paths.map(|paths| bulk.select(&paths)).transpose()
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
enum Phase {
    Running,
    Pausing,
    Paused,
    Cancelling,
    Cancelled,
    Completed,
    Failed,
}

impl Phase {
    fn active(self) -> bool {
        matches!(self, Self::Running | Self::Pausing | Self::Paused | Self::Cancelling)
    }
}

#[derive(Serialize)]
struct IssueView {
    path: String,
    code: Issue,
}

#[derive(Serialize)]
pub struct Snapshot {
    id: String,
    phase: Phase,
    restore: bool,
    total: usize,
    done: usize,
    failed: usize,
    skipped: usize,
    issues: Vec<IssueView>,
    error: Option<AppError>,
}

struct Progress {
    phase: Phase,
    entries: Vec<Entry>,
    manifest: Option<Vec<u8>>,
    error: Option<AppError>,
}

struct Job {
    id: String,
    restore: bool,
    output: Directory,
    manifest_key: Zeroizing<[u8; 32]>,
    plan: Plan,
    progress: Mutex<Progress>,
    wake: Notify,
}

enum Next {
    Work(usize, Entry),
    Wait,
    Finish(Phase),
}

impl Job {
    fn create(
        source: Source,
        destination: PathBuf,
        restore: bool,
        manifest_key: Zeroizing<[u8; 32]>,
        korean_finance: bool,
    ) -> Result<Self, AppError> {
        let output = Directory::open(&destination)?;
        let mut plan = Plan::new(source, &output, restore, &manifest_key, korean_finance)?;
        let entries = std::mem::take(&mut plan.entries);
        let id = random_id()?;
        let manifest = if restore {
            None
        } else {
            let bytes = Manifest::encode(&id, &entries, &manifest_key)?;
            output.publish_manifest(&bytes, None)?;
            Some(bytes)
        };
        Ok(Self {
            id,
            restore,
            output,
            manifest_key,
            plan,
            progress: Mutex::new(Progress {
                phase: Phase::Running,
                entries,
                manifest,
                error: None,
            }),
            wake: Notify::new(),
        })
    }

    fn snapshot(&self) -> Snapshot {
        let progress = self.progress.lock().unwrap();
        let mut done = 0;
        let mut failed = 0;
        let mut skipped = 0;
        let mut issues = Vec::new();
        for entry in &progress.entries {
            let code = match entry.result {
                ResultState::Waiting => continue,
                ResultState::Masked { .. } | ResultState::Restored => {
                    done += 1;
                    continue;
                }
                ResultState::Failed { code } => {
                    failed += 1;
                    code
                }
                ResultState::Skipped { code } => {
                    skipped += 1;
                    code
                }
            };
            if issues.len() < 30 {
                issues.push(IssueView {
                    path: entry.path.clone(),
                    code,
                });
            }
        }
        Snapshot {
            id: self.id.clone(),
            phase: progress.phase,
            restore: self.restore,
            total: progress.entries.len(),
            done,
            failed,
            skipped,
            issues,
            error: progress.error.clone(),
        }
    }

    fn next(&self, cursor: usize) -> Next {
        let mut progress = self.progress.lock().unwrap();
        if progress.phase == Phase::Cancelling {
            return Next::Finish(Phase::Cancelled);
        }
        if matches!(progress.phase, Phase::Pausing | Phase::Paused) {
            progress.phase = Phase::Paused;
            return Next::Wait;
        }
        let next = progress
            .entries
            .iter()
            .enumerate()
            .skip(cursor)
            .find(|(_, entry)| matches!(entry.result, ResultState::Waiting));
        match next {
            Some((index, entry)) => Next::Work(index, entry.clone()),
            None => Next::Finish(Phase::Completed),
        }
    }

    fn finish(&self, phase: Phase) {
        let publication = {
            let progress = self.progress.lock().unwrap();
            progress.manifest.as_ref().map(|previous| {
                (
                    previous.clone(),
                    Manifest::encode(&self.id, &progress.entries, &self.manifest_key),
                )
            })
        };
        let persisted = match publication {
            Some((previous, bytes)) => bytes.and_then(|bytes| {
                self.output.publish_manifest(&bytes, Some(&previous))?;
                Ok(Some(bytes))
            }),
            None => Ok(None),
        };
        let mut progress = self.progress.lock().unwrap();
        // Keep a cancel request received while the runner was finishing the last file.
        let phase = if progress.phase == Phase::Cancelling {
            Phase::Cancelled
        } else {
            phase
        };
        match persisted {
            Ok(manifest) => {
                progress.manifest = manifest;
                progress.phase = phase;
            }
            Err(error) => {
                progress.error = Some(error);
                progress.phase = Phase::Failed;
            }
        }
    }

    async fn run(&self, sidecar: &Sidecar) {
        let mut cursor = 0;
        loop {
            match self.next(cursor) {
                Next::Work(index, entry) => {
                    let result = self
                        .plan
                        .process(&entry, index, &self.output, sidecar)
                        .await
                        .unwrap_or_else(|error| {
                            let code = Issue::from(&error);
                            if matches!(code, Issue::FileTooLarge | Issue::FileFormatUnsupported) {
                                ResultState::Skipped { code }
                            } else {
                                ResultState::Failed { code }
                            }
                        });
                    self.progress.lock().unwrap().entries[index].result = result;
                    cursor = index + 1;
                    tokio::task::yield_now().await;
                }
                Next::Wait => self.wake.notified().await,
                Next::Finish(phase) => {
                    self.finish(phase);
                    return;
                }
            }
        }
    }

    fn retry(&self) -> Result<(), AppError> {
        let (entries, previous) = {
            let progress = self.progress.lock().unwrap();
            if !matches!(progress.phase, Phase::Completed | Phase::Cancelled) {
                return Err(invalid_action());
            }
            (progress.entries.clone(), progress.manifest.clone())
        };
        if let Some(previous) = &previous {
            if self.output.read_manifest().as_deref() != Ok(previous.as_slice()) {
                return Err(AppError::new(
                    "BULK_MANIFEST_CHANGED",
                    "The previously published Veilkit manifest has changed.",
                ));
            }
        }
        verify_completed(&self.output, &entries)?;
        let mut progress = self.progress.lock().unwrap();
        let mut waiting = false;
        for entry in &mut progress.entries {
            if matches!(entry.result, ResultState::Failed { .. } | ResultState::Waiting) {
                entry.result = ResultState::Waiting;
                waiting = true;
            }
        }
        if !waiting {
            return Err(invalid_action());
        }
        progress.phase = Phase::Running;
        Ok(())
    }

    fn control(&self, action: Action) -> Result<(), AppError> {
        let mut progress = self.progress.lock().unwrap();
        progress.phase = match (action, progress.phase) {
            (Action::Pause, Phase::Running) => Phase::Pausing,
            (Action::Resume, Phase::Pausing | Phase::Paused) => Phase::Running,
            (Action::Cancel, Phase::Running | Phase::Pausing | Phase::Paused) => Phase::Cancelling,
            _ => return Err(invalid_action()),
        };
        self.wake.notify_one();
        Ok(())
    }
}

fn invalid_action() -> AppError {
    AppError::new("BULK_ACTION_UNAVAILABLE", "The batch action is unavailable.")
}

fn spawn_job(app: AppHandle, job: Arc<Job>) {
    tauri::async_runtime::spawn(async move { job.run(&app.state::<Sidecar>()).await });
}

#[tauri::command]
pub fn bulk_status(bulk: State<'_, Bulk>) -> Option<Snapshot> {
    bulk.current().map(|job| job.snapshot())
}

#[tauri::command]
pub async fn bulk_start(
    window: WebviewWindow,
    bulk: State<'_, Bulk>,
    files: State<'_, FileSelection>,
    sidecar: State<'_, Sidecar>,
    input_id: String,
    restore: bool,
    korean_finance: Option<bool>,
) -> Result<Option<Snapshot>, AppError> {
    let _permit = files.begin_dialog()?;
    if bulk
        .current()
        .is_some_and(|job| job.progress.lock().unwrap().phase.active())
    {
        return Err(invalid_action());
    }
    let source = bulk.source(&input_id)?;
    let manifest_key = sidecar.manifest_key().await?;
    let chosen = rfd::AsyncFileDialog::new()
        .set_parent(&window)
        .set_title("결과 폴더 선택")
        .pick_folder()
        .await;
    let Some(folder) = chosen else { return Ok(None) };
    let destination = folder.path().to_owned();
    let job = Arc::new(
        tauri::async_runtime::spawn_blocking(move || {
            Job::create(
                source,
                destination,
                restore,
                manifest_key,
                korean_finance.unwrap_or_default(),
            )
        })
        .await
        .map_err(|_| unavailable())??,
    );
    *bulk.current.lock().unwrap() = Some(job.clone());
    let snapshot = job.snapshot();
    spawn_job(window.app_handle().clone(), job);
    Ok(Some(snapshot))
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Action {
    Pause,
    Resume,
    Cancel,
}

#[tauri::command]
pub fn bulk_control(bulk: State<'_, Bulk>, job_id: String, action: Action) -> Result<Snapshot, AppError> {
    let job = bulk.job(&job_id)?;
    job.control(action)?;
    Ok(job.snapshot())
}

#[tauri::command]
pub async fn bulk_retry(
    app: AppHandle,
    bulk: State<'_, Bulk>,
    files: State<'_, FileSelection>,
    job_id: String,
) -> Result<Snapshot, AppError> {
    let _permit = files.begin_dialog()?;
    let job = bulk.job(&job_id)?;
    let retry = job.clone();
    tauri::async_runtime::spawn_blocking(move || retry.retry())
        .await
        .map_err(|_| unavailable())??;
    let snapshot = job.snapshot();
    spawn_job(app, job);
    Ok(snapshot)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::profile::{KeySource, Profile};
    use serde_json::json;
    use std::fs;
    use std::os::unix::fs::symlink;

    #[tokio::test]
    async fn masks_mixed_batch_retries_failures_and_restores_verified_files() {
        let root = tempfile::tempdir().unwrap();
        let source = root.path().join("source");
        let masked = root.path().join("masked");
        let restored = root.path().join("restored");
        let changed = root.path().join("changed");
        let missing = root.path().join("missing");
        for path in [&source.join("nested"), &masked, &restored, &changed, &missing] {
            fs::create_dir_all(path).unwrap();
        }
        let markdown = "# Sample\n\nsynthetic@example.org\n";
        let csv = "Contact\r\nsynthetic@example.org\r\n";
        fs::write(source.join("nested/sample.md"), markdown).unwrap();
        fs::write(source.join("scope.csv"), csv.replace("\r\n", "\n")).unwrap();
        fs::write(source.join("skipped.txt"), markdown).unwrap();
        fs::File::create(source.join("oversized.markdown"))
            .unwrap()
            .set_len(crate::files::FILE_LIMIT + 1)
            .unwrap();
        symlink(source.join("nested/sample.md"), source.join("link.md")).unwrap();
        let sidecar = Sidecar::new(Profile::new(
            root.path().join("profile"),
            KeySource::Ephemeral,
            "bulk-test",
        ));
        let capabilities = sidecar.call("capabilities", json!({})).await.unwrap();
        if capabilities["formats"]["markdown"] != true || capabilities["formats"]["csv"] != true {
            return;
        }
        let manifest_key = sidecar.manifest_key().await.unwrap();

        let selected = Source::select(std::slice::from_ref(&source)).unwrap();
        assert!(Job::create(
            selected.clone(),
            source.join("nested"),
            false,
            manifest_key.clone(),
            false
        )
        .is_err());
        let job = Job::create(selected, masked.clone(), false, manifest_key.clone(), false).unwrap();
        job.run(&sidecar).await;
        let snapshot = job.snapshot();
        assert_eq!((snapshot.done, snapshot.failed, snapshot.skipped), (1, 1, 3));
        let masked_md = fs::read(masked.join("nested/sample.md")).unwrap();
        let contents = fs::read_to_string(masked.join(storage::MANIFEST)).unwrap();
        assert!(!contents.contains("synthetic@example.org"));
        assert!(!contents.contains(source.to_str().unwrap()));
        assert!(!contents.contains(masked.to_str().unwrap()));
        assert!(contents.contains("FILE_TOO_LARGE"));
        assert!(contents.contains("FILE_ROUND_TRIP_FAILED"));

        fs::write(source.join("scope.csv"), csv).unwrap();
        fs::write(masked.join(storage::MANIFEST), "{}\n").unwrap();
        assert_eq!(job.retry().unwrap_err().code, "BULK_MANIFEST_CHANGED");
        assert!(!masked.join("scope.csv").exists());
        fs::write(masked.join(storage::MANIFEST), &contents).unwrap();
        job.retry().unwrap();
        job.run(&sidecar).await;
        let snapshot = job.snapshot();
        assert_eq!((snapshot.done, snapshot.failed, snapshot.skipped), (2, 0, 3));
        assert_eq!(fs::read(masked.join("nested/sample.md")).unwrap(), masked_md);

        let selected = Source::select(std::slice::from_ref(&masked)).unwrap();
        let restore = Job::create(selected.clone(), restored.clone(), true, manifest_key.clone(), false).unwrap();
        restore.run(&sidecar).await;
        assert_eq!(restore.snapshot().done, 2);
        assert_eq!(fs::read_to_string(restored.join("nested/sample.md")).unwrap(), markdown);
        assert_eq!(fs::read_to_string(restored.join("scope.csv")).unwrap(), csv);
        assert_eq!(fs::read_to_string(source.join("nested/sample.md")).unwrap(), markdown);
        assert!(!restored.join(storage::MANIFEST).exists());

        fs::write(masked.join("nested/sample.md"), "# changed").unwrap();
        let restore = Job::create(selected.clone(), changed.clone(), true, manifest_key.clone(), false).unwrap();
        restore.run(&sidecar).await;
        let snapshot = restore.snapshot();
        assert_eq!((snapshot.done, snapshot.failed), (1, 1));
        assert_eq!(snapshot.issues[0].code, Issue::FileHashMismatch);
        assert!(!changed.join("nested/sample.md").exists());
        fs::remove_file(masked.join("scope.csv")).unwrap();
        let restore = Job::create(selected, missing.clone(), true, manifest_key, false).unwrap();
        restore.run(&sidecar).await;
        let snapshot = restore.snapshot();
        assert_eq!((snapshot.done, snapshot.failed), (0, 2));
        assert!(snapshot.issues.iter().any(|issue| issue.code == Issue::FileUnavailable));
        assert!(!missing.join("scope.csv").exists());
        sidecar.shutdown();
    }

    #[tokio::test]
    async fn rejects_manifest_edits_before_creating_any_restored_files() {
        let root = tempfile::tempdir().unwrap();
        let source = root.path().join("source");
        let masked = root.path().join("masked");
        let restored = root.path().join("restored");
        for path in [&source, &masked, &restored] {
            fs::create_dir(path).unwrap();
        }
        fs::write(source.join("a.md"), "# Sample\n\nfirst@example.org\n").unwrap();
        fs::write(source.join("b.md"), "# Sample\n\nsecond@example.org\n").unwrap();
        let sidecar = Sidecar::new(Profile::new(
            root.path().join("profile"),
            KeySource::Ephemeral,
            "bulk-test",
        ));
        if sidecar.call("capabilities", json!({})).await.unwrap()["formats"]["markdown"] != true {
            return;
        }
        let key = sidecar.manifest_key().await.unwrap();
        let job = Job::create(
            Source::select(&[source]).unwrap(),
            masked.clone(),
            false,
            key.clone(),
            false,
        )
        .unwrap();
        job.run(&sidecar).await;
        assert_eq!(job.snapshot().done, 2);
        let path = masked.join(storage::MANIFEST);
        let manifest: serde_json::Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
        let selection = Source::select(&[masked]).unwrap();
        let mut remapped = manifest.clone();
        remapped["entries"][0]["result"]["keyset_id"] = manifest["entries"][1]["result"]["keyset_id"].clone();
        let mut incomplete = manifest.clone();
        incomplete["entries"].as_array_mut().unwrap().remove(0);
        let mut legacy = manifest;
        legacy["version"] = json!(1);
        legacy.as_object_mut().unwrap().remove("authentication");
        for changed in [remapped, incomplete, legacy] {
            fs::write(&path, serde_json::to_vec(&changed).unwrap()).unwrap();
            let attempt = Job::create(selection.clone(), restored.clone(), true, key.clone(), false);
            assert!(fs::read_dir(&restored).unwrap().next().is_none());
            assert_eq!(attempt.err().unwrap().code, "BULK_MANIFEST_UNAUTHENTICATED");
        }
        sidecar.shutdown();
    }

    #[tokio::test]
    async fn cancel_does_not_dispatch_a_paused_item() {
        let root = tempfile::tempdir().unwrap();
        let source = root.path().join("source");
        let target = root.path().join("target");
        fs::create_dir(&source).unwrap();
        fs::create_dir(&target).unwrap();
        fs::write(source.join("wait.md"), "# Sample\n\nsynthetic@example.org\n").unwrap();
        let job = Job::create(
            Source::select(&[source]).unwrap(),
            target.clone(),
            false,
            Zeroizing::new([7; 32]),
            false,
        )
        .unwrap();
        let sidecar = Sidecar::new(Profile::new(
            root.path().join("profile"),
            KeySource::Ephemeral,
            "bulk-test",
        ));
        job.control(Action::Pause).unwrap();
        assert!(matches!(job.next(0), Next::Wait));
        assert_eq!(job.snapshot().phase, Phase::Paused);
        job.control(Action::Resume).unwrap();
        assert_eq!(job.snapshot().phase, Phase::Running);
        job.control(Action::Pause).unwrap();
        job.control(Action::Cancel).unwrap();
        job.run(&sidecar).await;
        assert_eq!(job.snapshot().phase, Phase::Cancelled);
        assert_eq!(job.snapshot().done, 0);
        assert!(!target.join("wait.md").exists());
    }
}
