import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { assertNoGpl, bundledWheels, cargoProblems, npmProblems, pythonProblems } from "./license-audit.mjs";
import { buildLxml, lxmlProblems, pruneLxml } from "./lxml-macos.mjs";
import { buildTesseract, fetchDownloads, stageTesseract } from "./stage-tesseract.mjs";

const version = "3.12.12";
const root = resolve(import.meta.dirname, "..");
const sidecar = join(root, "sidecar");
const tauri = join(root, "src-tauri");
const windows = process.platform === "win32";
const destination = join(tauri, ".sidecar-bundle");

const run = (command, args) => execFileSync(command, args, { cwd: root, stdio: "inherit" });

// On Windows an antivirus scan or the search indexer can hold a new file open for a moment, so the rename
// fails with EPERM, EBUSY or EACCES. Wait a little longer each time, about 22 seconds in all.
function replaceFolder(source, target) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      rmSync(target, { recursive: true, force: true, maxRetries: 10 });
      renameSync(source, target);
      return;
    } catch (error) {
      if (attempt === 10 || !["EPERM", "EBUSY", "EACCES"].includes(error.code)) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500 * attempt);
    }
  }
}
const capture = (command, args) => execFileSync(command, args, { cwd: root, encoding: "utf8" }).trim();

if (!(process.platform === "darwin" && process.arch === "arm64") &&
    !(windows && process.arch === "x64")) {
  throw new Error("Use native Apple Silicon Node.js or x64 Windows Node.js");
}

// Stop before building when an npm package or crate offers no choice made only of audited licenses (docs/adr/0015).
const rustTarget = windows ? "x86_64-pc-windows-msvc" : "aarch64-apple-darwin";
assertNoGpl([
  ...npmProblems(root),
  ...cargoProblems(join(tauri, "Cargo.toml"), rustTarget),
  ...(windows ? cargoProblems(join(root, "native/windows-ocr/Cargo.toml"), rustTarget) : []),
]);
console.log("npm packages and Rust crates carry only audited licenses");

const staging = mkdtempSync(join(tauri, ".sidecar-stage-"));
try {
  run("uv", ["python", "install", version, "--no-bin"]);
  const installed = capture("uv", ["python", "find", version, "--managed-python"]);
  const bundle = join(staging, "bundle");
  const pythonRoot = join(bundle, "python");
  const interpreter = join(pythonRoot, windows ? "python.exe" : "bin/python3.12");
  mkdirSync(dirname(interpreter), { recursive: true });
  // The runtime is copied without site-packages and without ensurepip, whose pip wheel vendors certifi (MPL-2.0).
  // The sidecar never installs packages at run time.
  if (windows) {
    const source = dirname(installed);
    const skipped = [join(source, "Lib", "site-packages"), join(source, "Lib", "ensurepip")]
      .map((path) => path.toLowerCase());
    cpSync(source, pythonRoot, {
      recursive: true,
      dereference: true,
      filter: (path) => !skipped.includes(path.toLowerCase()),
    });
    const native = join(root, "native/windows-ocr");
    const cargoTarget = join(tauri, "target", "veilkit-windows-ocr");
    // Link the VC runtime statically: the worker sits outside python/, so it cannot reach the bundled vcruntime140.dll.
    // Environment flags would replace a --config value, so append to them. This also overrides cargo
    // config-file rustflags for this worker build; the worker needs none.
    const inherited = process.env.CARGO_ENCODED_RUSTFLAGS
      ?? (process.env.RUSTFLAGS ?? "").trim().split(/\s+/).join("\x1f");
    execFileSync("cargo", ["build", "--manifest-path", join(native, "Cargo.toml"), "--locked", "--release",
      "--target", rustTarget, "--target-dir", cargoTarget], {
      cwd: root,
      stdio: "inherit",
      env: {
        ...process.env,
        CARGO_ENCODED_RUSTFLAGS: [inherited, "-Ctarget-feature=+crt-static"].filter(Boolean).join("\x1f"),
      },
    });
    copyFileSync(join(cargoTarget, rustTarget, "release", "windows-ocr.exe"), join(bundle, "windows-ocr.exe"));

    if (process.env.VEILKIT_BUILD_TESSERACT === "1") {
      const work = join(tauri, "target", "tesseract-windows");
      const installed = buildTesseract(work);
      const downloads = await fetchDownloads(join(work, "downloads"));
      const output = join(bundle, "tesseract");
      stageTesseract(installed, downloads, output);
      // stageTesseract refused imports beyond Windows DLLs. Start it with only Windows on PATH and check both languages.
      const system = process.env.SystemRoot ?? "C:\\Windows";
      const languages = execFileSync(join(output, "tesseract.exe"),
        ["--tessdata-dir", join(output, "tessdata"), "--list-langs"],
        { cwd: output, encoding: "utf8", env: { SystemRoot: system, PATH: `${join(system, "System32")};${system}` } });
      if (!["kor", "eng"].every((lang) => languages.split(/\r?\n/).includes(lang))) {
        throw new Error("Staged Tesseract must recognize both kor and eng");
      }
    }
  } else {
    run("xcrun", ["swiftc", "-O", "-target", "arm64-apple-macosx13.0",
      join(root, "native/vision-ocr.swift"), "-o", join(bundle, "vision-ocr")]);
    copyFileSync(installed, interpreter);
    const sourceLib = join(dirname(dirname(installed)), "lib");
    const stdlib = join(sourceLib, `python${version.split(".").slice(0, 2).join(".")}`);
    const skipped = [join(stdlib, "site-packages"), join(stdlib, "ensurepip")];
    cpSync(sourceLib, join(pythonRoot, "lib"), {
      recursive: true,
      dereference: true,
      filter: (path) => !skipped.includes(path),
    });
  }

  const target = capture(interpreter, ["-I", "-c", "import sysconfig; print(sysconfig.get_path('purelib'))"]);
  if (!resolve(target).toLowerCase().startsWith(resolve(pythonRoot).toLowerCase() + sep)) {
    throw new Error("Bundled Python packages must be installed inside the bundle");
  }
  const requirements = join(staging, "requirements.txt");
  // macOS builds lxml from its sdist below (docs/adr/0016). The export names every other locked package,
  // so the install takes it as complete.
  const lxmlFromSource = windows ? [] : ["--no-emit-package", "lxml"];
  execFileSync("uv", ["export", "--project", sidecar, "--locked", "--extra", windows ? "media" : "files", "--no-emit-local", "--no-dev",
    ...lxmlFromSource, "-o", requirements], { cwd: root, stdio: ["ignore", "ignore", "inherit"] });
  run("uv", ["pip", "install", "--python", interpreter, "--target", target,
    "--require-hashes", "--only-binary", ":all:", ...(windows ? [] : ["--no-deps"]), "-r", requirements]);
  if (!windows) {
    // Build with the uv-managed interpreter, which has the headers the copied one lacks; both are the same build.
    const lxml = await buildLxml({ python: installed, work: join(staging, "lxml"), cache: join(tauri, "target", "lxml-macos") });
    run("uv", ["pip", "install", "--python", interpreter, "--target", target, "--no-deps", lxml]);
    pruneLxml(target);
  }

  const wheelDir = join(staging, "wheels");
  const sourceCopy = join(staging, "sidecar");
  cpSync(sidecar, sourceCopy, {
    recursive: true,
    filter: (path) => {
      const name = basename(path);
      return ![".venv", "build", "dist", "__pycache__"].includes(name) && !name.endsWith(".egg-info");
    },
  });
  run("uv", ["build", "--no-sources", "--wheel", "--out-dir", wheelDir, sourceCopy]);
  const wheels = readdirSync(wheelDir).filter((name) => name.endsWith(".whl"));
  if (wheels.length !== 1) throw new Error("Expected one sidecar wheel");
  run("uv", ["pip", "install", "--python", interpreter, "--target", target, "--no-deps",
    join(wheelDir, wheels[0])]);
  // The runtime and every installed distribution must match third_party/sidecar-python/packages.json.
  // uv records the python-build-standalone release in BUILD at the root of the installation it copied.
  const buildRecord = join(windows ? dirname(installed) : dirname(dirname(installed)), "BUILD");
  assertNoGpl([
    ...pythonProblems({
      version: capture(interpreter, ["-I", "-c", "import platform; print(platform.python_version())"]),
      build: existsSync(buildRecord) ? readFileSync(buildRecord, "utf8") : undefined,
      sitePackages: target,
    }),
    ...bundledWheels(pythonRoot).map((path) => `python/${path} is a wheel inside the bundle, which the audit does not cover`),
    // lxml must link the macOS system libraries and carry no copy of libxml2, libxslt or GNU libiconv.
    ...(windows ? [] : lxmlProblems(target)),
  ]);
  console.log("The Python runtime and packages match the license audit");

  run(interpreter, ["-I", "-B", "-c", [
    "import cryptography, veilkit",
    "from veilkit_sidecar.files import file_capabilities",
    "veilkit.DictionaryMatcher(('synthetic',))",
    "available = file_capabilities()",
    windows
      ? "assert available['image'] and available['pdf']"
      : "assert all(available[name] for name in ('docx', 'hwpx', 'xlsx', 'csv', 'markdown', 'image', 'pdf'))",
    // file_capabilities only finds the modules. Loading lxml shows that the macOS libraries resolve its symbols.
    ...(windows ? [] : [
      "import docx, lxml.etree, lxml.objectify",
      "lxml.etree.fromstring(b'<a/>', lxml.etree.XMLParser(resolve_entities=False, no_network=True))",
      "lxml.etree.XSLT(lxml.etree.XML(b'<xsl:stylesheet version=\"1.0\" xmlns:xsl=\"http://www.w3.org/1999/XSL/Transform\"/>'))",
    ]),
  ].join("\n")]);
  replaceFolder(bundle, destination);
} finally {
  rmSync(staging, { recursive: true, force: true });
}
