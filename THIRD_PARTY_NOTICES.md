# Third-Party Notices

## pooka design tokens and components — MIT

`app/src/styles/tokens.css`, `app/src/components/ui/button.tsx` and `app/src/lib/utils.ts` are adapted from pooka (`frontend/src/app/globals.css`, `frontend/src/components/ui/button.tsx`, `frontend/src/lib/utils.ts`).

```text
MIT License

Copyright (c) 2026 pooka contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Bundled fonts — SIL Open Font License 1.1

The app bundles Inter, Bricolage Grotesque and Geist Mono through the `@fontsource-variable` packages. Each package includes its license file under `node_modules/@fontsource-variable/<font>/LICENSE`.

## Windows installer: Tesseract OCR

The Windows x64 installer bundles `tesseract.exe` and Korean and English language data in `sidecar\tesseract`. `tesseract.exe` is built from source with [vcpkg](https://github.com/microsoft/vcpkg) at the commit pinned in [third_party/tesseract-windows/components.json](third_party/tesseract-windows/components.json). The libraries below are linked into it statically, together with the static Microsoft Visual C++ runtime, so it loads no DLL outside Windows. None of these components is licensed under the GPL or LGPL. The build turns off curl and libarchive, the LibTIFF port builds without JBIG, and the build stops if an audited license is not on the allowed list of [ADR 0015](docs/adr/0015-dependency-license-gate.md) or if `tesseract.exe` imports a DLL that Windows does not ship. `sidecar\tesseract\THIRD_PARTY_NOTICES.txt` lists each component with its version, license and source, and `sidecar\tesseract\licenses\` holds the license texts. For LibTIFF, Leptonica, OpenJPEG and GIFLIB, `source-notices.txt` next to the license text adds the copyright notices that appear only in their compiled source files. The same texts are in [third_party/tesseract-windows/licenses](third_party/tesseract-windows/licenses).

| Component | Version | License | Files |
| --- | --- | --- | --- |
| Tesseract OCR | 5.5.4 | Apache-2.0 | `tesseract.exe` |
| Leptonica | 1.87.0 | BSD-2-Clause AND LicenseRef-Leptonica-encoding AND CC0-1.0 | linked into `tesseract.exe` |
| libjpeg-turbo | 3.2.1 | IJG AND BSD-3-Clause AND Zlib | linked into `tesseract.exe` |
| libpng | 1.6.59 | libpng-2.0 | linked into `tesseract.exe` |
| LibTIFF | 4.7.2 | libtiff AND MIT AND BSD-4.3TAHOE | linked into `tesseract.exe` |
| zlib | 1.4 | Zlib | linked into `tesseract.exe` |
| GIFLIB | 6.1.3 | MIT | linked into `tesseract.exe` |
| OpenJPEG | 2.5.4 | BSD-2-Clause | linked into `tesseract.exe` |
| libwebp | 1.6.0 | BSD-3-Clause | linked into `tesseract.exe` |
| Tesseract language data (tessdata_fast) | 4.1.0 | Apache-2.0 | `tessdata\kor.traineddata`, `tessdata\eng.traineddata` |

libjpeg-turbo: this software is based in part on the work of the Independent JPEG Group.

LibTIFF: LZW support is derived from software developed by the University of California, Berkeley.

## Other bundled dependencies

The installers also bundle npm packages in the app's web assets, Rust crates linked into the app and the Windows OCR worker, and a CPython runtime with the sidecar's Python packages in `sidecar/python`. `scripts/stage-sidecar.mjs` stops the build when one of them, npm devDependencies included, offers no choice made only of the licenses allowed in `scripts/license-audit.mjs`, or declares no license it can read ([ADR 0015](docs/adr/0015-dependency-license-gate.md)). The GPL and LGPL are not on that list. Where a dependency offers a choice, such as FreeType's `FTL OR GPL-2.0-or-later` in Pillow and PDFium, it is used under the license that is not the GPL.

Through Tauri and dirs, the app links the MPL-2.0 crate option-ext. The MPL-2.0 crates cssparser, cssparser-macros, selectors and dtoa-short run only inside Tauri's macros at build time. They are used unmodified, and their source is available from crates.io. The bundled Python leaves out CPython's `ensurepip`, so neither pip nor the certifi (MPL-2.0) it vendors is installed.

The Python runtime and packages, including the native libraries their wheels carry, are audited in [third_party/sidecar-python/packages.json](third_party/sidecar-python/packages.json). The installers keep CPython's `LICENSE.txt` in `sidecar/python` and each third-party Python package's license files in its `*.dist-info` folder. The license texts of the npm packages, the Rust crates and the libraries built into CPython, such as OpenSSL and SQLite, are not yet collected into the installers.

The lxml wheels on PyPI link GNU libiconv (LGPL-2.1-or-later) statically, so the macOS build compiles lxml from its source instead ([ADR 0016](docs/adr/0016-macos-lxml-system-libraries.md)). That lxml links the libxml2, libxslt and libexslt that macOS provides in `/usr/lib`, so none of them is bundled. lxml is licensed under BSD-3-Clause, with parts under the ElementTree license and PSF-2.0; its `LICENSES.txt` is kept in its `*.dist-info` folder. The `lxml.isoschematron` package is left out, because two of its XSL files carry no license. This build has not yet been run on a Mac (`261204_002_macos-lxml-libiconv`).
