import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";

const version = "3.12.12";
const root = resolve(import.meta.dirname, "..");
const sidecar = join(root, "sidecar");
const veilkit = resolve(root, "../veilkit-oss/packages/veilkit");
const tauri = join(root, "src-tauri");
const destination = join(tauri, ".sidecar-bundle");

const run = (command, args) => execFileSync(command, args, { cwd: root, stdio: "inherit" });
const capture = (command, args) => execFileSync(command, args, { cwd: root, encoding: "utf8" }).trim();

if (process.platform !== "darwin" || process.arch !== "arm64") {
  throw new Error("Build the bundle on macOS with native Apple Silicon Node.js");
}

const staging = mkdtempSync(join(tauri, ".sidecar-stage-"));
try {
  run("uv", ["python", "install", version, "--no-bin"]);
  const installed = capture("uv", ["python", "find", version, "--managed-python"]);
  const source = dirname(dirname(installed));
  const bundle = join(staging, "bundle");
  const pythonRoot = join(bundle, "python");
  const interpreter = join(pythonRoot, "bin", "python3.12");
  mkdirSync(dirname(interpreter), { recursive: true });
  copyFileSync(installed, interpreter);
  const sourceLib = join(source, "lib");
  const sourcePackages = join(sourceLib, `python${version.split(".").slice(0, 2).join(".")}`, "site-packages");
  cpSync(sourceLib, join(pythonRoot, "lib"), {
    recursive: true,
    dereference: true,
    filter: (path) => path !== sourcePackages,
  });

  const target = capture(interpreter, ["-I", "-c", "import sysconfig; print(sysconfig.get_path('purelib'))"]);
  if (!target.startsWith(pythonRoot + sep)) {
    throw new Error("Bundled Python packages must be installed inside the bundle");
  }
  const requirements = join(staging, "requirements.txt");
  execFileSync("uv", ["export", "--project", sidecar, "--locked", "--extra", "files", "--no-emit-local", "--no-dev", "-o", requirements],
    { cwd: root, stdio: ["ignore", "ignore", "inherit"] });
  run("uv", ["pip", "install", "--python", interpreter, "--target", target,
    "--require-hashes", "--only-binary", ":all:", "-r", requirements]);

  const wheelDir = join(staging, "wheels");
  for (const project of [veilkit, sidecar]) {
    const sourceCopy = join(staging, basename(project));
    cpSync(project, sourceCopy, {
      recursive: true,
      filter: (path) => {
        const name = basename(path);
        return ![".venv", "build", "dist", "__pycache__"].includes(name) && !name.endsWith(".egg-info");
      },
    });
    run("uv", ["build", "--no-sources", "--wheel", "--out-dir", wheelDir, sourceCopy]);
  }
  const wheels = readdirSync(wheelDir).filter((name) => name.endsWith(".whl"));
  if (wheels.length !== 2) throw new Error("Expected one wheel each for veilkit and the sidecar");
  run("uv", ["pip", "install", "--python", interpreter, "--target", target, "--no-deps",
    ...wheels.map((name) => join(wheelDir, name))]);
  run("sh", [join(root, "scripts/build-file-formats.sh"), "--target", interpreter, target]);

  run(interpreter, ["-I", "-B", "-c", [
    "import cryptography, veilkit",
    "from veilkit_sidecar.files import file_capabilities",
    "veilkit.DictionaryMatcher(('synthetic',))",
    "available = file_capabilities()",
    "assert all(available[name] for name in ('docx', 'hwpx', 'xlsx', 'csv', 'markdown'))",
  ].join("\n")]);
  rmSync(destination, { recursive: true, force: true });
  renameSync(bundle, destination);
} finally {
  rmSync(staging, { recursive: true, force: true });
}
