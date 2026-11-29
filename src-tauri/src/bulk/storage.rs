use std::ffi::OsStr;
use std::fs::File;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use rustix::fs::{self, AtFlags, Dir, FileType, Mode, OFlags, RenameFlags, CWD};
use rustix::io::Errno;
use unicode_normalization::UnicodeNormalization;

use crate::error::AppError;
use crate::files::{identity, random_id, unavailable};

pub(super) const MANIFEST: &str = "veilkit-manifest.json";
const MAX_MANIFEST: usize = 4 * 1024 * 1024;
pub(super) const MAX_FILES: usize = 2000;
const OPEN_DIRECTORY: OFlags = OFlags::RDONLY
    .union(OFlags::DIRECTORY)
    .union(OFlags::NOFOLLOW)
    .union(OFlags::CLOEXEC);
const OPEN_FILE: OFlags = OFlags::RDONLY
    .union(OFlags::NOFOLLOW)
    .union(OFlags::NONBLOCK)
    .union(OFlags::CLOEXEC);

#[derive(Clone, Debug)]
pub(super) struct Directory {
    pub path: PathBuf,
    fd: Arc<File>,
}

pub(super) fn manifest_error() -> AppError {
    AppError::new("BULK_MANIFEST_INVALID", "The Veilkit manifest is invalid.")
}

pub(super) fn conflict() -> AppError {
    AppError::new("BULK_PATH_CONFLICT", "The selected file or folder paths conflict.")
}

pub(super) fn path_key(path: &str) -> String {
    path.nfd().flat_map(char::to_lowercase).collect()
}

pub(super) fn relative(path: &str) -> Result<&Path, AppError> {
    if path.len() > 1024
        || path.bytes().filter(|byte| *byte == b'/').count() > 64
        || path.contains(['\0', '\\'])
        || path.split('/').any(|part| matches!(part, "" | "." | ".."))
        || path.split('/').next().is_some_and(|first| path_key(first) == MANIFEST)
    {
        return Err(manifest_error());
    }
    Ok(Path::new(path))
}

impl Directory {
    pub fn open(path: &Path) -> Result<Self, AppError> {
        if !path.is_absolute() {
            return Err(unavailable());
        }
        let path = path.canonicalize().map_err(|_| unavailable())?;
        path.to_str().ok_or_else(unavailable)?;
        let fd = fs::openat(CWD, &path, OPEN_DIRECTORY, Mode::empty()).map_err(|_| unavailable())?;
        Ok(Self {
            path,
            fd: Arc::new(File::from(fd)),
        })
    }

    pub fn stamp(&self) -> Result<[u64; 2], AppError> {
        self.fd
            .metadata()
            .map(|metadata| identity(&metadata))
            .map_err(|_| unavailable())
    }

    pub fn child(&self, name: &OsStr, create: bool) -> Result<Self, AppError> {
        if create {
            match fs::mkdirat(&*self.fd, name, Mode::from_bits_truncate(0o700)) {
                Ok(()) | Err(Errno::EXIST) => {}
                Err(_) => return Err(unavailable()),
            }
        }
        let fd = fs::openat(&*self.fd, name, OPEN_DIRECTORY, Mode::empty()).map_err(|_| unavailable())?;
        Ok(Self {
            path: self.path.join(name),
            fd: Arc::new(File::from(fd)),
        })
    }

    pub fn parent_for(&self, path: &Path, create: bool) -> Result<Self, AppError> {
        let mut parent = self.clone();
        for component in path.parent().ok_or_else(unavailable)?.components() {
            parent = parent.child(component.as_os_str(), create)?;
        }
        Ok(parent)
    }

    pub fn open_file(&self, name: &OsStr) -> Result<File, AppError> {
        let fd = fs::openat(&*self.fd, name, OPEN_FILE, Mode::empty()).map_err(|_| unavailable())?;
        let file = File::from(fd);
        if !file.metadata().map_err(|_| unavailable())?.is_file() {
            return Err(unavailable());
        }
        Ok(file)
    }

    pub fn entries(&self) -> Result<Vec<(String, FileType)>, AppError> {
        let reader = Dir::read_from(&*self.fd).map_err(|_| unavailable())?;
        let mut entries = Vec::new();
        for entry in reader {
            let entry = entry.map_err(|_| unavailable())?;
            let name = entry.file_name().to_str().map_err(|_| unavailable())?;
            if matches!(name, "." | "..") {
                continue;
            }
            let file_type = match entry.file_type() {
                FileType::Unknown => {
                    let stat = fs::statat(&*self.fd, name, AtFlags::SYMLINK_NOFOLLOW).map_err(|_| unavailable())?;
                    FileType::from_raw_mode(stat.st_mode)
                }
                file_type => file_type,
            };
            entries.push((name.to_owned(), file_type));
            if entries.len() > MAX_FILES {
                return Err(too_many());
            }
        }
        entries.sort_unstable_by(|(left, _), (right, _)| left.cmp(right));
        Ok(entries)
    }

    pub fn read_manifest(&self) -> Result<Vec<u8>, AppError> {
        self.read_record(MANIFEST)
    }

    fn read_record(&self, name: &str) -> Result<Vec<u8>, AppError> {
        let file = self.open_file(OsStr::new(name)).map_err(|_| manifest_error())?;
        let mut bytes = Vec::new();
        file.take((MAX_MANIFEST + 1) as u64)
            .read_to_end(&mut bytes)
            .map_err(|_| manifest_error())?;
        if bytes.len() > MAX_MANIFEST {
            return Err(manifest_error());
        }
        Ok(bytes)
    }

    // Only unlink a displaced manifest if its bytes match this job's previous publication.
    pub fn publish_manifest(&self, bytes: &[u8], previous: Option<&[u8]>) -> Result<(), AppError> {
        if bytes.len() > MAX_MANIFEST {
            return Err(manifest_error());
        }
        let name = format!(".veilkit-{}", random_id()?);
        let fd = fs::openat(
            &*self.fd,
            name.as_str(),
            OFlags::WRONLY | OFlags::CREATE | OFlags::EXCL | OFlags::CLOEXEC,
            Mode::from_bits_truncate(0o600),
        )
        .map_err(|_| unavailable())?;
        let mut file = File::from(fd);
        let result = file
            .write_all(bytes)
            .and_then(|()| file.sync_all())
            .map_err(|_| unavailable());
        let mut clean = true;
        let result = result.and_then(|()| match previous {
            None => fs::linkat(&*self.fd, name.as_str(), &*self.fd, MANIFEST, AtFlags::empty()).map_err(|error| {
                if error == Errno::EXIST {
                    conflict()
                } else {
                    unavailable()
                }
            }),
            Some(previous) => {
                // Handle an external replacement between the first check and the swap without
                // deleting the replacement. If the swap-back fails, leave it beside the manifest.
                if self.read_manifest().as_deref() != Ok(previous) {
                    return Err(conflict());
                }
                let exchange =
                    || fs::renameat_with(&*self.fd, name.as_str(), &*self.fd, MANIFEST, RenameFlags::EXCHANGE);
                exchange().map_err(|_| unavailable())?;
                if self.read_record(&name).as_deref() != Ok(previous) {
                    clean = exchange().is_ok();
                    return Err(conflict());
                }
                Ok(())
            }
        });
        if clean {
            let _ = fs::unlinkat(&*self.fd, name.as_str(), AtFlags::empty());
        }
        result
    }
}

pub(super) fn too_many() -> AppError {
    AppError::new("BULK_TOO_MANY", "The batch has too many files or directories.")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::symlink;

    #[test]
    fn manifest_is_never_replaced_by_a_different_job() {
        let root = tempfile::tempdir().unwrap();
        let directory = Directory::open(root.path()).unwrap();
        directory.publish_manifest(b"first", None).unwrap();
        assert!(directory.publish_manifest(b"second", None).is_err());
        assert!(directory.publish_manifest(b"second", Some(b"different")).is_err());
        assert_eq!(directory.read_manifest().unwrap(), b"first");
        directory.publish_manifest(b"second", Some(b"first")).unwrap();
        assert_eq!(directory.read_manifest().unwrap(), b"second");
    }

    #[test]
    fn nested_output_directory_does_not_follow_symlinks() {
        let root = tempfile::tempdir().unwrap();
        let other = tempfile::tempdir().unwrap();
        symlink(other.path(), root.path().join("linked")).unwrap();
        let directory = Directory::open(root.path()).unwrap();
        assert!(directory.parent_for(Path::new("linked/new/output.md"), true).is_err());
        assert!(!other.path().join("new").exists());
    }
}
