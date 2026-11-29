#!/bin/sh
set -eu

project=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
interpreter="$project/sidecar/.venv/bin/python"
target=
if [ "$#" -eq 3 ] && [ "$1" = "--target" ]; then
  interpreter=$2
  target=$3
elif [ "$#" -ne 0 ]; then
  printf '%s\n' 'Usage: build-file-formats.sh [--target <interpreter> <site-packages>]' >&2
  exit 2
fi
manifest="$project/../veilkit-oss/native/formats/Cargo.toml"
wheel_dir=$(mktemp -d)
trap 'rm -rf "$wheel_dir"' EXIT

CARGO_TARGET_DIR="$project/src-tauri/target/veilkit-native-formats" \
  uvx --from maturin==1.13.3 maturin build --locked --release \
  --manifest-path "$manifest" --interpreter "$interpreter" --out "$wheel_dir"

set -- "$wheel_dir"/veilkit_native_formats-*.whl
if [ -n "$target" ]; then
  set -- --target "$target" "$@"
fi
uv pip install --no-deps --reinstall --python "$interpreter" "$@"
