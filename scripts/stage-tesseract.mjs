import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { evaluateLicense } from "./license-audit.mjs";

export const audit = resolve(import.meta.dirname, "..", "third_party", "tesseract-windows");
export const triplet = "x64-windows-static-release";
// DLLs that every supported Windows ships. tesseract.exe may import nothing else: the build PC's System32 can
// hold the Visual C++ runtime, so a clean-PATH run alone would not catch a dynamic CRT.
export const windowsLibraries = new Set(["advapi32.dll", "bcrypt.dll", "crypt32.dll", "gdi32.dll", "kernel32.dll",
  "ntdll.dll", "ole32.dll", "oleaut32.dll", "shell32.dll", "user32.dll", "ws2_32.dll"]);

const sha256 = (data) => createHash("sha256").update(data).digest("hex");
// Git may check the vendored notices out with CRLF line endings.
const text = (path) => readFileSync(path, "utf8").replaceAll("\r\n", "\n");

// The build PC's environment without vcpkg settings, so overlay ports, triplets, binary or asset sources set for
// other projects cannot replace what the pinned commit builds. vcpkg metrics are always off.
export function vcpkgEnvironment(environment = process.env) {
  return {
    ...Object.fromEntries(Object.entries(environment).filter(([name]) => !/^(X_)?VCPKG_/i.test(name))),
    VCPKG_DISABLE_METRICS: "1",
  };
}

// DLL names a PE file imports, directly or through delay loading.
export function peImports(data) {
  const pe = data.readUInt32LE(0x3c);
  if (data.toString("latin1", 0, 2) !== "MZ" || data.toString("latin1", pe, pe + 4) !== "PE\0\0") {
    throw new Error("tesseract.exe is not a Windows program");
  }
  const sections = data.readUInt16LE(pe + 6);
  const optional = pe + 24;
  const directories = optional + (data.readUInt16LE(optional) === 0x20b ? 112 : 96);
  const table = optional + data.readUInt16LE(pe + 20);
  const offset = (rva) => {
    for (let index = 0; index < sections; index += 1) {
      const header = table + index * 40;
      const address = data.readUInt32LE(header + 12);
      const size = Math.max(data.readUInt32LE(header + 8), data.readUInt32LE(header + 16));
      if (rva >= address && rva < address + size) return rva - address + data.readUInt32LE(header + 20);
    }
    throw new Error(`tesseract.exe has an import outside its sections (RVA ${rva})`);
  };
  const names = [];
  // Import descriptors are 20 bytes with the name RVA at 12; delay-load descriptors are 32 bytes with it at 4.
  for (const [directory, size, field] of [[1, 20, 12], [13, 32, 4]]) {
    const rva = data.readUInt32LE(directories + directory * 8);
    if (!rva) continue;
    for (let entry = offset(rva); data.readUInt32LE(entry + field); entry += size) {
      const start = offset(data.readUInt32LE(entry + field));
      names.push(data.toString("latin1", start, data.indexOf(0, start)));
    }
  }
  return names;
}

export function readAudit(root = audit) {
  return JSON.parse(readFileSync(join(root, "components.json"), "utf8"));
}

// Build tesseract.exe from source at the pinned vcpkg commit. Returns vcpkg's install root.
export function buildTesseract(work, root = audit) {
  const { vcpkg } = readAudit(root);
  const checkout = join(work, "vcpkg");
  const git = (...args) => execFileSync("git", ["-C", checkout, ...args], { encoding: "utf8", stdio: "pipe" }).trim();
  mkdirSync(checkout, { recursive: true });
  if (!existsSync(join(checkout, ".git"))) git("init", "-q");
  let head = "";
  try {
    head = git("rev-parse", "HEAD");
  } catch {
    // A new checkout has no commit yet.
  }
  const tool = join(checkout, "vcpkg.exe");
  if (head !== vcpkg.commit) {
    git("fetch", "-q", "--depth", "1", vcpkg.repository, vcpkg.commit);
    git("-c", "advice.detachedHead=false", "checkout", "-q", "--force", "--detach", "FETCH_HEAD");
    rmSync(tool, { force: true });
  }
  if (git("status", "--porcelain", "--untracked-files=no")) {
    throw new Error(`Restore the vcpkg checkout in ${checkout}: its ports differ from commit ${vcpkg.commit}`);
  }
  const env = vcpkgEnvironment();
  if (!existsSync(tool)) {
    execFileSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
      join(checkout, "scripts", "bootstrap.ps1"), "-disableMetrics"], { stdio: "inherit", env });
  }
  const installed = join(work, "installed");
  execFileSync(tool, ["install", `--x-manifest-root=${root}`, `--x-install-root=${installed}`,
    `--overlay-triplets=${join(root, "triplets")}`, `--triplet=${triplet}`, "--binarysource=clear;default,readwrite",
    "--clean-after-build", "--disable-metrics"], { stdio: "inherit", env });
  return installed;
}

// Read installed/vcpkg/status, then the updates vcpkg has not merged into it yet, in order.
// A later paragraph for the same package replaces an earlier one.
export function installedPorts(installed, target = triplet) {
  const database = join(installed, "vcpkg");
  const updates = join(database, "updates");
  const records = [join(database, "status"), ...(existsSync(updates) ? readdirSync(updates).sort().map((name) => join(updates, name)) : [])];
  const ports = new Map();
  for (const paragraph of records.flatMap((file) => readFileSync(file, "utf8").split(/\r?\n\r?\n/))) {
    const fields = {};
    for (const line of paragraph.split(/\r?\n/)) {
      const match = /^([\w-]+): (.*)$/.exec(line);
      if (match) fields[match[1]] = match[2];
    }
    if (!fields.Package || fields.Feature || fields.Architecture !== target) continue;
    if (fields.Status === "install ok installed") {
      ports.set(fields.Package, `${fields.Version}#${fields["Port-Version"] ?? 0}`);
    } else {
      ports.delete(fields.Package);
    }
  }
  return ports;
}

// Download the language data once, and keep it only when it matches the audited hash.
export async function fetchDownloads(cache, root = audit, get = fetch) {
  for (const component of readAudit(root).components) {
    for (const [name, { url, sha256: digest }] of Object.entries(component.downloads ?? {})) {
      const file = join(cache, name);
      if (existsSync(file) && sha256(readFileSync(file)) === digest) continue;
      const response = await get(url);
      if (!response.ok) throw new Error(`Downloading ${name} failed with HTTP ${response.status}`);
      const data = Buffer.from(await response.arrayBuffer());
      if (sha256(data) !== digest) throw new Error(`${name} from ${url} does not match its audited SHA-256`);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, data);
    }
  }
  return cache;
}

// Stage tesseract.exe, the language data and every notice. Stop when the build differs from the audit.
export function stageTesseract(installed, downloads, output, root = audit) {
  const { vcpkg, components, licenseRefs = {} } = readAudit(root);
  const licenses = join(root, "licenses");
  const ports = installedPorts(installed);
  for (const component of components) {
    // Throws when the expression cannot be read.
    if (!evaluateLicense(component.license, Object.keys(licenseRefs)).allowed) {
      throw new Error(`${component.name} is licensed under ${component.license}. The Windows bundle takes no GPL or LGPL code, and only audited licenses.`);
    }
    for (const notice of component.notices) {
      if (!existsSync(join(licenses, notice))) throw new Error(`Missing notice ${notice} for ${component.name}`);
    }
    if (!component.port) continue;
    const version = `${component.version}#${component.portVersion ?? 0}`;
    if (ports.get(component.port) !== version) {
      throw new Error(`vcpkg must install ${component.port} ${version} for ${triplet}, as audited in components.json`);
    }
    ports.delete(component.port);
    // vcpkg installs the license of the source it built, so a new version shows up here.
    const notice = `${component.port}/copyright`;
    const built = join(installed, triplet, "share", component.port, "copyright");
    if (!component.notices.includes(notice) || !existsSync(built) || text(built) !== text(join(licenses, notice))) {
      throw new Error(`The license vcpkg installed for ${component.port} differs from licenses/${notice}. Audit the new text.`);
    }
  }
  if (ports.size) {
    throw new Error(`vcpkg also installed ${[...ports.keys()].join(", ")}. Audit it in components.json or turn it off.`);
  }

  const tools = join(installed, triplet, "tools", "tesseract");
  const libraries = readdirSync(tools).filter((name) => name.toLowerCase().endsWith(".dll"));
  if (libraries.length) throw new Error(`tesseract.exe must link statically, but ${libraries.join(", ")} sit beside it`);
  const foreign = peImports(readFileSync(join(tools, "tesseract.exe")))
    .filter((name) => !windowsLibraries.has(name.toLowerCase()));
  if (foreign.length) throw new Error(`tesseract.exe must need only Windows DLLs, but it imports ${foreign.join(", ")}`);
  mkdirSync(output, { recursive: true });
  copyFileSync(join(tools, "tesseract.exe"), join(output, "tesseract.exe"));
  for (const component of components) {
    for (const [name, { sha256: digest }] of Object.entries(component.downloads ?? {})) {
      const file = join(downloads, name);
      const target = join(output, name);
      if (existsSync(file)) {
        mkdirSync(dirname(target), { recursive: true });
        copyFileSync(file, target);
      }
      // Hash the copy, so the staged bytes are the audited ones.
      if (!existsSync(file) || sha256(readFileSync(target)) !== digest) {
        throw new Error(`${name} must match its audited SHA-256 in components.json`);
      }
    }
  }
  cpSync(licenses, join(output, "licenses"), { recursive: true });
  writeFileSync(join(output, "THIRD_PARTY_NOTICES.txt"), notices(vcpkg, components));
}

function notices(vcpkg, components) {
  const windowsPath = (path) => path.replaceAll("/", "\\");
  const lines = [
    "Third-party notices for the bundled Tesseract OCR",
    "",
    `tesseract.exe is built from source with vcpkg ${vcpkg.commit} (${vcpkg.repository}).`,
    "The libraries below are linked into it statically, with the static Microsoft Visual C++ runtime.",
    "None of these components is licensed under the GPL or LGPL.",
    "Each component's license texts are in the licenses folder.",
    "",
  ];
  for (const component of components) {
    const files = component.port ? ["tesseract.exe"] : Object.keys(component.downloads ?? {});
    lines.push(`${component.name} ${component.version}`, `  License: ${component.license}`);
    if (component.attribution) lines.push(`  ${component.attribution}`);
    lines.push(`  Files: ${files.map(windowsPath).join(", ")}`);
    lines.push(`  Notices: ${component.notices.map((notice) => `licenses\\${windowsPath(notice)}`).join(", ")}`);
    lines.push(`  Source: ${component.source}`, "");
  }
  return lines.join("\r\n");
}
