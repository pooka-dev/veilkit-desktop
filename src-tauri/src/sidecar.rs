use std::collections::HashMap;
use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering::SeqCst};
use std::sync::mpsc;
use std::sync::{Arc, Mutex as StdMutex};
use std::time::Duration;

use base64::Engine;
#[cfg(unix)]
use hmac::{Hmac, KeyInit, Mac};
use serde::Serialize;
use serde_json::Value;
#[cfg(unix)]
use sha2::Sha256;
use tokio::sync::{oneshot, Mutex};
use zeroize::Zeroizing;

use crate::error::AppError;
use crate::keystore::{self, Key};
use crate::profile::{KeySource, Profile};

const START_TIMEOUT: Duration = Duration::from_secs(30);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(120);
/// Below the sidecar's 32 MiB line limit, so the sidecar never answers an oversized line with a null id.
pub const MAX_REQUEST_BYTES: usize = 30 * 1024 * 1024;

type Reply = Result<Value, AppError>;
type Pending = Arc<StdMutex<HashMap<u64, oneshot::Sender<Reply>>>>;
type Line = Zeroizing<Vec<u8>>;

#[derive(Serialize)]
struct Request<'a, P: Serialize> {
    jsonrpc: &'static str,
    id: u64,
    method: &'a str,
    params: P,
}

#[derive(Serialize)]
struct InitParams<'a> {
    key: &'a str,
    store: &'a str,
}

/// Serialize one request line. With enough `capacity` the buffer never reallocates, so no unzeroed copy is left.
fn encode<P: Serialize>(id: u64, method: &str, params: P, capacity: usize) -> Result<Line, AppError> {
    let mut line = Zeroizing::new(Vec::with_capacity(capacity));
    let request = Request {
        jsonrpc: "2.0",
        id,
        method,
        params,
    };
    serde_json::to_writer(&mut *line, &request).map_err(|_| AppError::invalid_params())?;
    if line.len() > MAX_REQUEST_BYTES {
        return Err(AppError::request_too_large());
    }
    line.push(b'\n');
    Ok(line)
}

/// JSON escapes at most six bytes per input byte; the rest covers the envelope and the newline.
fn init_capacity(encoded_key: &str, store: &str) -> usize {
    128 + encoded_key.len() + 6 * store.len()
}

struct Process {
    generation: u64,
    child: Child,
    lines: mpsc::Sender<Line>,
    pending: Pending,
    alive: Arc<AtomicBool>,
}

impl Process {
    fn spawn(profile: &Profile, generation: u64) -> Result<Self, AppError> {
        let launcher = profile.launcher.clone()?;
        let mut command = Command::new(&launcher.program);
        command.env_clear();
        #[cfg(unix)]
        command.env("PATH", "/usr/bin:/bin").stderr(Stdio::inherit());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x0800_0000).stderr(Stdio::null()); // CREATE_NO_WINDOW for the stdio process.
            for name in ["SystemRoot", "ProgramFiles", "ProgramW6432", "TEMP", "TMP"] {
                if let Some(value) = std::env::var_os(name) {
                    command.env(name, value);
                }
            }
        }
        let mut child = command
            .args(&launcher.args)
            .current_dir(&profile.data_dir)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .map_err(|_| AppError::start_failed())?;
        let (Some(stdin), Some(stdout)) = (child.stdin.take(), child.stdout.take()) else {
            let _ = child.kill();
            return Err(AppError::start_failed());
        };
        let pending: Pending = Arc::default();
        let alive = Arc::new(AtomicBool::new(true));
        let (lines, queue) = mpsc::channel::<Line>();
        let (reader_pending, reader_alive, writer_alive) = (pending.clone(), alive.clone(), alive.clone());
        let threads = std::thread::Builder::new()
            .name("veilkit-sidecar-writer".into())
            .spawn(move || write_requests(stdin, queue, writer_alive))
            .and_then(|_| {
                std::thread::Builder::new()
                    .name("veilkit-sidecar-reader".into())
                    .spawn(move || read_replies(stdout, reader_pending, reader_alive))
            });
        if threads.is_err() {
            let _ = child.kill();
            return Err(AppError::start_failed());
        }
        Ok(Self {
            generation,
            child,
            lines,
            pending,
            alive,
        })
    }

    fn is_alive(&self) -> bool {
        self.alive.load(SeqCst)
    }

    /// Queue a line for the writer thread. A sidecar that stops reading blocks that thread, never this caller.
    fn send(&self, id: u64, line: Line) -> Result<oneshot::Receiver<Reply>, AppError> {
        let (sender, receiver) = oneshot::channel();
        self.pending.lock().unwrap().insert(id, sender);
        // The reader marks the process dead before draining, so a late insert is caught here.
        if !self.is_alive() || self.lines.send(line).is_err() {
            self.pending.lock().unwrap().remove(&id);
            self.alive.store(false, SeqCst);
            return Err(AppError::exited());
        }
        Ok(receiver)
    }
}

impl Drop for Process {
    fn drop(&mut self) {
        // Killing the child also unblocks a writer stuck on a full pipe.
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

fn write_requests(mut stdin: ChildStdin, queue: mpsc::Receiver<Line>, alive: Arc<AtomicBool>) {
    for line in queue {
        if stdin.write_all(&line).and_then(|()| stdin.flush()).is_err() {
            alive.store(false, SeqCst);
            break;
        }
    }
}

fn read_replies(stdout: ChildStdout, pending: Pending, alive: Arc<AtomicBool>) {
    let mut reader = BufReader::new(stdout);
    let mut line = Vec::new();
    let failure = loop {
        line.clear();
        match reader.read_until(b'\n', &mut line) {
            Ok(0) | Err(_) => break AppError::exited(),
            Ok(_) => {}
        }
        // An unreadable reply cannot be matched to its caller, so the process is replaced rather than trusted.
        let Some((id, reply)) = parse_reply(&line) else {
            break AppError::protocol();
        };
        if let Some(sender) = pending.lock().unwrap().remove(&id) {
            let _ = sender.send(reply);
        }
    };
    alive.store(false, SeqCst);
    for (_, sender) in pending.lock().unwrap().drain() {
        let _ = sender.send(Err(failure.clone()));
    }
}

fn parse_reply(line: &[u8]) -> Option<(u64, Reply)> {
    let message = serde_json::from_slice::<Value>(line).ok()?;
    let id = message.get("id").and_then(Value::as_u64)?;
    let reply = match message.get("error") {
        Some(error) => Err(AppError::from_sidecar(error)),
        None => Ok(message.get("result").cloned().unwrap_or(Value::Null)),
    };
    Some((id, reply))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum State {
    Idle,
    Starting,
    Ready,
    Failed,
}

#[derive(Debug, Clone, Serialize)]
pub struct Status {
    pub state: State,
    pub error: Option<AppError>,
    pub store_path: String,
    pub key_source: KeySource,
}

pub struct Sidecar {
    profile: Profile,
    process: Mutex<Option<Process>>,
    key: Mutex<Option<Key>>,
    status: StdMutex<(State, Option<AppError>)>,
    next_id: AtomicU64,
    request_timeout: Duration,
}

impl Sidecar {
    pub fn new(profile: Profile) -> Self {
        Self {
            profile,
            process: Mutex::new(None),
            key: Mutex::new(None),
            status: StdMutex::new((State::Idle, None)),
            next_id: AtomicU64::new(1),
            request_timeout: REQUEST_TIMEOUT,
        }
    }

    pub fn status(&self) -> Status {
        let (state, error) = self.status.lock().unwrap().clone();
        Status {
            state,
            error,
            store_path: self.profile.store_path.display().to_string(),
            key_source: self.profile.key_source,
        }
    }

    #[cfg(unix)]
    pub(crate) async fn manifest_key(&self) -> Result<Zeroizing<[u8; 32]>, AppError> {
        let key = self.load_key().await?;
        let mut mac = Hmac::<Sha256>::new_from_slice(&key).expect("HMAC accepts any key length");
        mac.update(b"veilkit-desktop/bulk-manifest/v2");
        Ok(Zeroizing::new(mac.finalize().into_bytes().into()))
    }

    pub async fn call(&self, method: &str, params: Value) -> Result<Value, AppError> {
        let (generation, receiver) = {
            let mut slot = self.process.lock().await;
            let process = self.ensure_started(&mut slot).await?;
            let id = self.next_id.fetch_add(1, SeqCst);
            let line = encode(id, method, params, 0)?;
            (process.generation, process.send(id, line)?)
        };
        match tokio::time::timeout(self.request_timeout, receiver).await {
            Ok(Ok(reply)) => reply,
            Ok(Err(_)) => Err(AppError::exited()),
            Err(_) => {
                // A stuck sidecar would block every later request, so replace it on the next call.
                let mut slot = self.process.lock().await;
                if slot.as_ref().is_some_and(|process| process.generation == generation) {
                    *slot = None;
                }
                Err(AppError::timeout())
            }
        }
    }

    pub fn shutdown(&self) {
        if let Ok(mut slot) = self.process.try_lock() {
            *slot = None;
        }
    }

    async fn ensure_started<'a>(&self, slot: &'a mut Option<Process>) -> Result<&'a mut Process, AppError> {
        if slot.as_ref().is_some_and(Process::is_alive) {
            return Ok(slot.as_mut().expect("checked above"));
        }
        *slot = None;
        self.set_status(State::Starting, None);
        match self.start().await {
            Ok(process) => {
                self.set_status(State::Ready, None);
                Ok(slot.insert(process))
            }
            Err(error) => {
                self.set_status(State::Failed, Some(error.clone()));
                Err(error)
            }
        }
    }

    async fn start(&self) -> Result<Process, AppError> {
        self.profile.launcher.as_ref().map_err(Clone::clone)?;
        prepare_data_dir(&self.profile)?;
        let store = self
            .profile
            .store_path
            .to_str()
            .ok_or_else(AppError::profile_unavailable)?;
        let key = self.load_key().await?;
        let id = self.next_id.fetch_add(1, SeqCst);
        let process = Process::spawn(&self.profile, id)?;
        let encoded = Zeroizing::new(base64::engine::general_purpose::STANDARD.encode(&key[..]));
        let line = encode(
            id,
            "init",
            InitParams { key: &encoded, store },
            init_capacity(&encoded, store),
        )?;
        let receiver = process.send(id, line)?;
        match tokio::time::timeout(START_TIMEOUT, receiver).await {
            Ok(Ok(Ok(_))) => Ok(process),
            Ok(Ok(Err(error))) => Err(error),
            Ok(Err(_)) => Err(AppError::start_failed()),
            Err(_) => Err(AppError::timeout()),
        }
    }

    async fn load_key(&self) -> Result<Key, AppError> {
        let mut cached = self.key.lock().await;
        if let Some(key) = cached.as_ref() {
            return Ok(key.clone());
        }
        let profile = self.profile.clone();
        // The keychain can show a system prompt, so keep it off the async workers.
        let key = tokio::task::spawn_blocking(move || keystore::load_or_create(&profile))
            .await
            .map_err(|_| AppError::keychain_unavailable())??;
        *cached = Some(key.clone());
        Ok(key)
    }

    fn set_status(&self, state: State, error: Option<AppError>) {
        *self.status.lock().unwrap() = (state, error);
    }
}

fn prepare_data_dir(profile: &Profile) -> Result<(), AppError> {
    fs::create_dir_all(&profile.data_dir).map_err(|_| AppError::profile_unavailable())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&profile.data_dir, fs::Permissions::from_mode(0o700))
            .map_err(|_| AppError::profile_unavailable())?;
    }
    Ok(())
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use crate::profile::Launcher;
    use serde_json::json;
    use std::time::Instant;

    fn sidecar(directory: &tempfile::TempDir) -> Sidecar {
        let profile = Profile::new(directory.path().join("profile"), KeySource::Ephemeral, "test");
        let launcher = profile
            .launcher
            .as_ref()
            .expect("debug builds use the development sidecar");
        assert!(
            launcher.program.exists(),
            "run `uv sync --project sidecar` before `cargo test`"
        );
        Sidecar::new(profile)
    }

    /// A stand-in sidecar: answers `init` (id 1 on a fresh `Sidecar`), then runs `rest` without reading stdin.
    fn scripted(directory: &tempfile::TempDir, rest: &str, timeout: Duration) -> Arc<Sidecar> {
        let mut profile = Profile::new(directory.path().join("profile"), KeySource::Ephemeral, "test");
        let script = format!(r#"read line; printf '{{"jsonrpc":"2.0","id":1,"result":{{}}}}\n'; {rest}"#);
        profile.launcher = Ok(Launcher {
            program: "/bin/sh".into(),
            args: vec!["-c".into(), script],
        });
        let mut sidecar = Sidecar::new(profile);
        sidecar.request_timeout = timeout;
        Arc::new(sidecar)
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn masks_and_restores_through_the_sidecar() {
        let directory = tempfile::tempdir().unwrap();
        let sidecar = sidecar(&directory);
        assert_eq!(sidecar.status().state, State::Idle);

        let capabilities = sidecar.call("capabilities", json!({})).await.unwrap();
        assert_eq!(capabilities["store_open"], json!(true));
        assert_eq!(sidecar.status().state, State::Ready);

        let masked = sidecar
            .call("mask_text", json!({"text": "메일 user@example.org"}))
            .await
            .unwrap();
        assert_eq!(masked["verified"], json!(true));
        let restored = sidecar
            .call("restore_text", json!({"text": masked["text"]}))
            .await
            .unwrap();
        assert_eq!(restored["text"], json!("메일 user@example.org"));
        assert!(directory.path().join("profile/keysets.sqlite3").exists());
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn restarts_after_exit_and_keeps_keysets() {
        let directory = tempfile::tempdir().unwrap();
        let sidecar = sidecar(&directory);
        let masked = sidecar
            .call("mask_text", json!({"text": "010-0000-0000"}))
            .await
            .unwrap();

        {
            let mut slot = sidecar.process.lock().await;
            let process = slot.as_mut().unwrap();
            process.child.kill().unwrap();
            process.child.wait().unwrap();
        }
        for _ in 0..50 {
            if !sidecar.process.lock().await.as_ref().unwrap().is_alive() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }

        let restored = sidecar
            .call("restore_text", json!({"text": masked["text"]}))
            .await
            .unwrap();
        assert_eq!(restored["text"], json!("010-0000-0000"));
    }

    #[cfg(target_os = "macos")]
    #[tokio::test(flavor = "multi_thread")]
    #[ignore = "requires an unlocked macOS login keychain"]
    async fn restores_after_reopening_with_a_real_keychain_entry() {
        const INPUT: &str = "지원 연락처 sample@example.org";
        let directory = tempfile::tempdir().unwrap();
        let suffix = directory.path().file_name().unwrap().to_str().unwrap();
        let service = format!("io.github.pooka-dev.veilkit-desktop.test.{suffix}");
        let entry = keyring::Entry::new(&service, crate::keystore::ACCOUNT).unwrap();
        let profile = Profile::new(directory.path().join("profile"), KeySource::Keychain, &service);
        let first = Sidecar::new(profile.clone());
        let masked = first.call("mask_text", json!({"text": INPUT})).await;
        drop(first);
        let restored = match &masked {
            Ok(masked) => {
                let reopened = Sidecar::new(profile);
                reopened.call("restore_text", json!({"text": masked["text"]})).await
            }
            Err(error) => Err(error.clone()),
        };
        let cleanup = entry.delete_credential();
        assert_eq!(masked.unwrap()["verified"], json!(true));
        assert_eq!(restored.unwrap()["text"], json!(INPUT));
        cleanup.unwrap();
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn timeout_recovers_while_a_large_request_is_blocked_on_the_pipe() {
        let directory = tempfile::tempdir().unwrap();
        let sidecar = scripted(&directory, "exec sleep 30", Duration::from_millis(500));
        let started = Instant::now();
        let small = tokio::spawn({
            let sidecar = sidecar.clone();
            async move { sidecar.call("detect", json!({"text": "a"})).await }
        });
        tokio::time::sleep(Duration::from_millis(100)).await;
        let large = tokio::spawn({
            let sidecar = sidecar.clone();
            async move { sidecar.call("detect", json!({"text": "x".repeat(1_000_000)})).await }
        });

        let small = tokio::time::timeout(Duration::from_secs(5), small)
            .await
            .expect("small call finishes")
            .unwrap();
        assert_eq!(small.unwrap_err().code, "SIDECAR_TIMEOUT");
        let large = tokio::time::timeout(Duration::from_secs(5), large)
            .await
            .expect("large call finishes")
            .unwrap();
        assert!(["SIDECAR_TIMEOUT", "SIDECAR_EXITED"].contains(&large.unwrap_err().code.as_str()));
        assert!(started.elapsed() < Duration::from_secs(5));
        assert!(sidecar.process.try_lock().is_ok(), "the process lock is free again");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn unreadable_replies_fail_fast_and_replace_the_process() {
        let directory = tempfile::tempdir().unwrap();
        let sidecar = scripted(
            &directory,
            "read line; printf 'not json\\n'; exec sleep 30",
            Duration::from_secs(30),
        );
        let started = Instant::now();
        let error = sidecar.call("detect", json!({"text": "a"})).await.unwrap_err();
        assert_eq!(error.code, "SIDECAR_PROTOCOL");
        assert!(started.elapsed() < Duration::from_secs(5));
        assert!(!sidecar.process.lock().await.as_ref().unwrap().is_alive());
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn sidecar_errors_keep_their_code() {
        let directory = tempfile::tempdir().unwrap();
        let sidecar = sidecar(&directory);
        let error = sidecar.call("detect", json!({"text": 1})).await.unwrap_err();
        assert_eq!(error.code, "INVALID_PARAMS");
        let error = sidecar.call("init", json!({"key": "", "store": ""})).await.unwrap_err();
        assert_eq!(error.code, "ALREADY_INITIALIZED");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn oversized_requests_are_rejected_before_sending() {
        let directory = tempfile::tempdir().unwrap();
        let sidecar = sidecar(&directory);
        let text = "x".repeat(MAX_REQUEST_BYTES);
        let error = sidecar.call("detect", json!({ "text": text })).await.unwrap_err();
        assert_eq!(error.code, "REQUEST_TOO_LARGE");
        let still = sidecar
            .call("detect", json!({"text": "user@example.org"}))
            .await
            .unwrap();
        assert_eq!(still["matches"][0]["kind"], json!("EMAIL"));
    }

    #[test]
    fn init_line_is_written_without_reallocating() {
        let encoded = "A".repeat(44);
        for store in [
            "/tmp/keysets.sqlite3",
            "/Users/사용자/Library/Application Support/\"quoted\"\n/keysets.sqlite3",
        ] {
            let capacity = init_capacity(&encoded, store);
            let line = encode(u64::MAX, "init", InitParams { key: &encoded, store }, capacity).unwrap();
            assert_eq!(line.capacity(), capacity);
            assert!(line.ends_with(b"\n"));
        }
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn missing_runtime_is_reported_as_failed_status() {
        let directory = tempfile::tempdir().unwrap();
        let mut profile = Profile::new(directory.path().join("profile"), KeySource::Ephemeral, "test");
        profile.launcher = Err(AppError::not_bundled());
        let sidecar = Sidecar::new(profile);
        let error = sidecar.call("capabilities", json!({})).await.unwrap_err();
        assert_eq!(error.code, "SIDECAR_NOT_BUNDLED");
        let status = sidecar.status();
        assert_eq!(
            (status.state, status.error.map(|error| error.code)),
            (State::Failed, Some(error.code))
        );
    }
}
