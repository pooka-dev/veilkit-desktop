import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";

const version = "3.12.12";
const root = resolve(import.meta.dirname, "..");
const sidecar = join(root, "sidecar");
const tauri = join(root, "src-tauri");
const windows = process.platform === "win32";
const destination = join(tauri, ".sidecar-bundle");

const run = (command, args) => execFileSync(command, args, { cwd: root, stdio: "inherit" });
const capture = (command, args) => execFileSync(command, args, { cwd: root, encoding: "utf8" }).trim();

if (!(process.platform === "darwin" && process.arch === "arm64") &&
    !(windows && process.arch === "x64")) {
  throw new Error("Use native Apple Silicon Node.js or x64 Windows Node.js");
}

const staging = mkdtempSync(join(tauri, ".sidecar-stage-"));
try {
  run("uv", ["python", "install", version, "--no-bin"]);
  const installed = capture("uv", ["python", "find", version, "--managed-python"]);
  const bundle = join(staging, "bundle");
  const pythonRoot = join(bundle, "python");
  const interpreter = join(pythonRoot, windows ? "python.exe" : "bin/python3.12");
  mkdirSync(dirname(interpreter), { recursive: true });
  if (windows) {
    const source = dirname(installed);
    const sourcePackages = join(source, "Lib", "site-packages");
    cpSync(source, pythonRoot, {
      recursive: true,
      dereference: true,
      filter: (path) => path.toLowerCase() !== sourcePackages.toLowerCase(),
    });
    const native = join(root, "native/windows-ocr");
    const nativeTarget = "x86_64-pc-windows-msvc";
    const cargoTarget = join(tauri, "target", "veilkit-windows-ocr");
    // Link the VC runtime statically: the worker sits outside python/, so it cannot reach the bundled vcruntime140.dll.
    // Environment flags would replace a --config value, so append to them. This also overrides cargo
    // config-file rustflags for this worker build; the worker needs none.
    const inherited = process.env.CARGO_ENCODED_RUSTFLAGS
      ?? (process.env.RUSTFLAGS ?? "").trim().split(/\s+/).join("\x1f");
    execFileSync("cargo", ["build", "--manifest-path", join(native, "Cargo.toml"), "--locked", "--release",
      "--target", nativeTarget, "--target-dir", cargoTarget], {
      cwd: root,
      stdio: "inherit",
      env: {
        ...process.env,
        CARGO_ENCODED_RUSTFLAGS: [inherited, "-Ctarget-feature=+crt-static"].filter(Boolean).join("\x1f"),
      },
    });
    copyFileSync(join(cargoTarget, nativeTarget, "release", "windows-ocr.exe"), join(bundle, "windows-ocr.exe"));

    const tesseract = process.env.VEILKIT_BUILD_TESSERACT_DIR;
    if (tesseract) {
      const output = join(bundle, "tesseract");
      mkdirSync(join(output, "tessdata"), { recursive: true });
      copyFileSync(join(tesseract, "tesseract.exe"), join(output, "tesseract.exe"));
      // The UB Mannheim installer keeps its notices under doc\.
      const notices = ["", "doc"]
        .filter((folder) => existsSync(join(tesseract, folder)))
        .flatMap((folder) => readdirSync(join(tesseract, folder))
          .filter((name) => /^(licen[sc]e|copying|notice)/i.test(name))
          .map((name) => join(folder, name)));
      if (!notices.length) throw new Error("Tesseract directory must include its redistribution notices");
      for (const name of [...notices, ...readdirSync(tesseract).filter((entry) => /\.dll$/i.test(entry))]) {
        mkdirSync(dirname(join(output, name)), { recursive: true });
        cpSync(join(tesseract, name), join(output, name), { recursive: true });
      }
      for (const lang of ["kor", "eng"]) {
        const model = `${lang}.traineddata`;
        copyFileSync(join(tesseract, "tessdata", model), join(output, "tessdata", model));
      }
      const languages = capture(join(output, "tesseract.exe"), ["--tessdata-dir", join(output, "tessdata"), "--list-langs"]);
      if (!["kor", "eng"].every((lang) => languages.split(/\r?\n/).includes(lang))) {
        throw new Error("Staged Tesseract must recognize both kor and eng");
      }
    }
  } else {
    run("xcrun", ["swiftc", "-O", "-target", "arm64-apple-macosx13.0",
      join(root, "native/vision-ocr.swift"), "-o", join(bundle, "vision-ocr")]);
    copyFileSync(installed, interpreter);
    const sourceLib = join(dirname(dirname(installed)), "lib");
    const sourcePackages = join(sourceLib, `python${version.split(".").slice(0, 2).join(".")}`, "site-packages");
    cpSync(sourceLib, join(pythonRoot, "lib"), {
      recursive: true,
      dereference: true,
      filter: (path) => path !== sourcePackages,
    });
  }

  const target = capture(interpreter, ["-I", "-c", "import sysconfig; print(sysconfig.get_path('purelib'))"]);
  if (!resolve(target).toLowerCase().startsWith(resolve(pythonRoot).toLowerCase() + sep)) {
    throw new Error("Bundled Python packages must be installed inside the bundle");
  }
  const requirements = join(staging, "requirements.txt");
  execFileSync("uv", ["export", "--project", sidecar, "--locked", "--extra", windows ? "media" : "files", "--no-emit-local", "--no-dev", "-o", requirements],
    { cwd: root, stdio: ["ignore", "ignore", "inherit"] });
  run("uv", ["pip", "install", "--python", interpreter, "--target", target,
    "--require-hashes", "--only-binary", ":all:", "-r", requirements]);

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

  run(interpreter, ["-I", "-B", "-c", [
    "import cryptography, veilkit",
    "from veilkit_sidecar.files import file_capabilities",
    "veilkit.DictionaryMatcher(('synthetic',))",
    "available = file_capabilities()",
    windows
      ? "assert available['image'] and available['pdf']"
      : "assert all(available[name] for name in ('docx', 'hwpx', 'xlsx', 'csv', 'markdown', 'image', 'pdf'))",
  ].join("\n")]);
  rmSync(destination, { recursive: true, force: true });
  renameSync(bundle, destination);
} finally {
  rmSync(staging, { recursive: true, force: true });
}
