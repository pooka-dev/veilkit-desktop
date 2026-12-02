use std::path::{Path, PathBuf};

use rustix::fs::FileType;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use super::manifest::{mask_result, paths_are_unique, Entry, Issue, Manifest, RestoreOptions, ResultState};
use super::storage::{conflict, path_key, relative, too_many, Directory, MANIFEST, MAX_FILES};
use crate::error::AppError;
use crate::files::{identity, selected_path, unavailable, Format, FILE_LIMIT};
use crate::sidecar::Sidecar;

#[derive(Clone, Debug)]
pub(super) struct Document {
    path: PathBuf,
    stamp: [u64; 2],
}

impl Document {
    fn resolve(root: &Directory, relative: &Path) -> Result<Self, AppError> {
        let parent = root.parent_for(relative, false)?;
        let name = relative.file_name().ok_or_else(unavailable)?;
        let file = parent.open_file(name)?;
        let metadata = file.metadata().map_err(|_| unavailable())?;
        Ok(Self {
            path: parent.path.join(name),
            stamp: identity(&metadata),
        })
    }

    pub fn select(path: &Path) -> Result<Self, AppError> {
        let path = selected_path(path)?;
        let metadata = path.symlink_metadata().map_err(|_| unavailable())?;
        if !metadata.is_file() {
            return Err(unavailable());
        }
        Ok(Self {
            path,
            stamp: identity(&metadata),
        })
    }
}

#[derive(Clone, Debug)]
pub(super) enum Source {
    Folder(Directory),
    Files(Vec<Document>),
}

impl Source {
    pub fn select(paths: &[PathBuf]) -> Result<Self, AppError> {
        if paths.len() == 1 && paths[0].is_dir() {
            return Ok(Self::Folder(Directory::open(&paths[0])?));
        }
        if paths.is_empty() || paths.len() > MAX_FILES {
            return Err(too_many());
        }
        paths
            .iter()
            .map(|path| Document::select(path))
            .collect::<Result<Vec<_>, _>>()
            .map(Self::Files)
    }

    pub fn label(&self) -> String {
        match self {
            Self::Folder(directory) => directory
                .path
                .file_name()
                .unwrap_or(directory.path.as_os_str())
                .to_string_lossy()
                .into(),
            Self::Files(files) => format!("파일 {}개", files.len()),
        }
    }

    fn validate_output(&self, output: &Directory) -> Result<(), AppError> {
        if let Self::Folder(source) = self {
            let input_stamp = source.stamp()?;
            let output_stamp = output.stamp()?;
            let contains = |path: &Path, stamp: [u64; 2]| {
                path.ancestors()
                    .any(|path| path.metadata().is_ok_and(|metadata| identity(&metadata) == stamp))
            };
            if contains(&source.path, output_stamp) || contains(&output.path, input_stamp) {
                return Err(conflict());
            }
        }
        Ok(())
    }
}

#[derive(Clone)]
enum Location {
    Document(Document),
    Folder(Directory),
}

#[derive(Clone)]
enum Work {
    Mask(Location),
    Restore {
        folder: Directory,
        keyset_id: String,
        sha256: String,
        options: RestoreOptions,
    },
    Skip,
}

pub(super) struct Plan {
    pub entries: Vec<Entry>,
    work: Vec<Work>,
    korean_finance: bool,
}

impl Plan {
    pub fn new(
        source: Source,
        output: &Directory,
        restore: bool,
        manifest_key: &[u8; 32],
        korean_finance: bool,
    ) -> Result<Self, AppError> {
        source.validate_output(output)?;
        if restore {
            let Source::Folder(folder) = source else {
                return Err(AppError::new(
                    "BULK_RESTORE_NEEDS_FOLDER",
                    "Select the folder containing the Veilkit manifest.",
                ));
            };
            let manifest = Manifest::parse(&folder.read_manifest()?, manifest_key)?;
            let mut plan = Self {
                entries: Vec::new(),
                work: Vec::new(),
                korean_finance: false,
            };
            for entry in manifest.entries {
                let ResultState::Masked {
                    keyset_id,
                    sha256,
                    options,
                } = entry.result
                else {
                    continue;
                };
                plan.entries.push(Entry {
                    result: ResultState::Waiting,
                    ..entry
                });
                plan.work.push(Work::Restore {
                    folder: folder.clone(),
                    keyset_id,
                    sha256,
                    options,
                });
            }
            return Ok(plan);
        }

        let mut plan = Self {
            entries: Vec::new(),
            work: Vec::new(),
            korean_finance,
        };
        match source {
            Source::Folder(folder) => {
                let mut count = 0;
                plan.walk(&folder, &folder, "", 0, &mut count)?;
            }
            Source::Files(files) => {
                for file in files {
                    let name = file
                        .path
                        .file_name()
                        .and_then(|value| value.to_str())
                        .ok_or_else(unavailable)?
                        .to_owned();
                    plan.push(name, Work::Mask(Location::Document(file)))?;
                }
            }
        }
        if !paths_are_unique(&plan.entries) {
            return Err(conflict());
        }
        Ok(plan)
    }

    fn walk(
        &mut self,
        root: &Directory,
        folder: &Directory,
        prefix: &str,
        depth: usize,
        count: &mut usize,
    ) -> Result<(), AppError> {
        if depth > 64 {
            return Err(too_many());
        }
        for (name, file_type) in folder.entries()? {
            *count += 1;
            if *count > MAX_FILES {
                return Err(too_many());
            }
            if prefix.is_empty() && path_key(&name) == MANIFEST {
                continue;
            }
            let path = if prefix.is_empty() {
                name.clone()
            } else {
                format!("{prefix}/{name}")
            };
            match file_type {
                FileType::Directory => {
                    let child = folder.child(name.as_ref(), false)?;
                    self.walk(root, &child, &path, depth + 1, count)?;
                }
                FileType::RegularFile => self.push(path, Work::Mask(Location::Folder(root.clone())))?,
                _ => self.push(path, Work::Skip)?,
            }
        }
        Ok(())
    }

    fn push(&mut self, path: String, work: Work) -> Result<(), AppError> {
        let format = Format::for_bulk(relative(&path)?).ok();
        let result = match (&work, format) {
            (Work::Skip, _) => ResultState::Skipped {
                code: Issue::FileUnavailable,
            },
            (_, None) => ResultState::Skipped {
                code: Issue::FileFormatUnsupported,
            },
            _ => ResultState::Waiting,
        };
        self.entries.push(Entry { path, format, result });
        self.work.push(work);
        Ok(())
    }

    fn request(&self, entry: &Entry, index: usize, target: &Directory) -> Result<(&'static str, Value), AppError> {
        let relative = relative(&entry.path)?;
        let (input, method, mut params) = match &self.work[index] {
            Work::Mask(Location::Document(file)) => (file.clone(), "mask_file", json!({ "options": {} })),
            Work::Mask(Location::Folder(folder)) => (
                Document::resolve(folder, relative)?,
                "mask_file",
                json!({ "options": {} }),
            ),
            Work::Restore {
                folder,
                keyset_id,
                sha256,
                options,
            } => (
                Document::resolve(folder, relative)?,
                "restore_file",
                json!({ "options": options, "keyset_id": keyset_id, "expected_sha256": sha256 }),
            ),
            Work::Skip => return Err(AppError::invalid_params()),
        };
        if self.korean_finance && entry.format == Some(Format::Xlsx) {
            params["options"]["korean_finance"] = json!(true);
        }
        let parent = target.parent_for(relative, true)?;
        params["input"] = json!(input.path);
        params["output"] = json!(parent.path.join(relative.file_name().ok_or_else(unavailable)?));
        params["identity"] = json!({ "input": input.stamp, "output_parent": parent.stamp()? });
        Ok((method, params))
    }

    pub async fn process(
        &self,
        entry: &Entry,
        index: usize,
        target: &Directory,
        sidecar: &Sidecar,
    ) -> Result<ResultState, AppError> {
        let (method, params) = self.request(entry, index, target)?;
        let value = sidecar.call(method, params).await?;
        match &self.work[index] {
            Work::Restore { keyset_id, .. } if value["keyset_id"] == *keyset_id => Ok(ResultState::Restored),
            Work::Mask(_) => mask_result(entry.format.ok_or_else(AppError::protocol)?, &value),
            _ => Err(AppError::protocol()),
        }
    }
}

pub(super) fn verify_completed(output: &Directory, entries: &[Entry]) -> Result<(), AppError> {
    use std::io::Read;

    for entry in entries {
        let ResultState::Masked { sha256, .. } = &entry.result else {
            continue;
        };
        let relative = relative(&entry.path)?;
        let parent = output.parent_for(relative, false)?;
        let file = parent.open_file(relative.file_name().ok_or_else(unavailable)?)?;
        let mut bytes = Vec::new();
        file.take(FILE_LIMIT + 1)
            .read_to_end(&mut bytes)
            .map_err(|_| unavailable())?;
        let hash: String = Sha256::digest(&bytes)
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect();
        if bytes.len() as u64 > FILE_LIMIT || hash != *sha256 {
            return Err(AppError::new(
                "FILE_HASH_MISMATCH",
                "The file does not match its recorded checksum.",
            ));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn mask_plan_attaches_finance_only_to_xlsx_requests() {
        let root = tempfile::tempdir().unwrap();
        let xlsx = root.path().join("input.xlsx");
        let csv = root.path().join("input.csv");
        let target_path = root.path().join("output");
        fs::write(&xlsx, []).unwrap();
        fs::write(&csv, []).unwrap();
        fs::create_dir(&target_path).unwrap();
        let target = Directory::open(&target_path).unwrap();
        let source = Source::select(&[xlsx, csv]).unwrap();

        for finance in [false, true] {
            let plan = Plan::new(source.clone(), &target, false, &[0; 32], finance).unwrap();
            for (index, entry) in plan.entries.iter().enumerate() {
                let (method, params) = plan.request(entry, index, &target).unwrap();
                assert_eq!(method, "mask_file");
                let options = if finance && entry.format == Some(Format::Xlsx) {
                    json!({ "korean_finance": true })
                } else {
                    json!({})
                };
                assert_eq!(params["options"], options);
            }
        }
    }
}
