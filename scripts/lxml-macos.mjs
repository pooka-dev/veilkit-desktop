import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, posix, resolve } from "node:path";

// macOS builds lxml from its sdist against the libxml2, libxslt and libexslt that macOS ships in /usr/lib.
// The lxml wheels on PyPI link their own static copies, with GNU libiconv (LGPL) among them (docs/adr/0016).
const root = resolve(import.meta.dirname, "..");
export const buildConstraints = join(root, "third_party", "sidecar-python", "lxml-build-constraints.txt");
// The first macOS release the app supports (src-tauri/tauri.conf.json minimumSystemVersion).
export const deploymentTarget = "13.0";

// The libxml2 and libxslt in /usr/lib on macOS 13. lxml compiled against newer SDK headers can call functions that
// macOS 13 lacks, so the build stops when the SDK is newer. They have not been measured yet: run `xmllint --version`
// and `xsltproc --version` on macOS 13, write the dotted versions here and record the check in 261204_002 CP-05.
// Until then the macOS build stops.
export const systemLibraries = { libxml2: null, libxslt: null };

const sha256 = (data) => createHash("sha256").update(data).digest("hex");

// lxml runs xml2-config and xslt-config through a shell and splits their output on white space, so the paths in
// and to those scripts must not need quoting. A shell expands `~` only at the start of a word, so it may appear inside
// an absolute path.
function shellSafe(path, what) {
  if (!isAbsolute(path) || /[\s'"`$\\;&|<>()*?[\]{}!#]/.test(path)) {
    throw new Error(`Cannot use the ${what} path ${path}`);
  }
  return path;
}

// Version, URL and SHA-256 of a package's sdist in uv.lock.
export function lockedSdist(lock, name) {
  for (const block of lock.split(/\r?\n(?=\[\[package\]\])/)) {
    if (!block.split(/\r?\n/).includes(`name = "${name}"`)) continue;
    const version = /^version = "([^"]+)"$/m.exec(block)?.[1];
    const sdist = /^sdist = \{ url = "([^"]+)", hash = "sha256:([0-9a-f]{64})"/m.exec(block);
    if (version && sdist) return { version, url: sdist[1], sha256: sdist[2] };
  }
  throw new Error(`sidecar/uv.lock has no source distribution for ${name}`);
}

// The dotted version that a libxml2 or libxslt header defines, such as LIBXML_DOTTED_VERSION "2.9.13".
export function headerVersion(header, macro) {
  const match = new RegExp(`#define\\s+${macro}\\s+"([0-9.]+)"`).exec(header);
  if (!match) throw new Error(`The macOS SDK does not define ${macro}`);
  return match[1];
}

// The libxml2 and libxslt versions that the SDK's headers declare.
export function sdkLibraries(sdk, read = (path) => readFileSync(path, "utf8")) {
  const include = posix.join(shellSafe(sdk, "macOS SDK"), "usr", "include");
  return {
    libxml2: headerVersion(read(posix.join(include, "libxml2", "libxml", "xmlversion.h")), "LIBXML_DOTTED_VERSION"),
    libxslt: headerVersion(read(posix.join(include, "libxslt", "xsltconfig.h")), "LIBXSLT_DOTTED_VERSION"),
  };
}

const newer = (version, limit) => {
  const [a, b] = [version, limit].map((value) => value.split(".").map(Number));
  for (let index = 0; index < Math.max(a.length, b.length); index++) {
    if ((a[index] ?? 0) !== (b[index] ?? 0)) return (a[index] ?? 0) > (b[index] ?? 0);
  }
  return false;
};

// Reasons the SDK's libxml2 and libxslt headers cannot build an lxml for macOS 13.
export function sdkProblems(versions, limits = systemLibraries) {
  return Object.entries(versions).flatMap(([name, version]) => {
    const limit = limits[name];
    if (!limit) return [`The ${name} version of macOS ${deploymentTarget} is not recorded in scripts/lxml-macos.mjs`];
    return newer(version, limit) ? [`The macOS SDK declares ${name} ${version}, newer than the ${limit} in macOS ${deploymentTarget}`] : [];
  });
}

// Stand-ins for xml2-config and xslt-config that point lxml's build at the headers in the macOS SDK. lxml takes
// only the -I and -L flags from them and links its own list (-lxslt -lexslt -lxml2 -lz -lm) against the SDK, whose
// stubs resolve to the libraries in /usr/lib at run time.
export function configScripts(sdk, versions) {
  const include = posix.join(shellSafe(sdk, "macOS SDK"), "usr", "include");
  const script = (version, cflags, libs) => [
    "#!/bin/sh",
    'case "$1" in',
    `  --version) echo '${version}' ;;`,
    `  --cflags) echo '${cflags}' ;;`,
    `  --libs) echo '${libs}' ;;`,
    "  *) exit 1 ;;",
    "esac",
    "",
  ].join("\n");
  return {
    "xml2-config": script(versions.libxml2, `-I${include}/libxml2`, "-lxml2"),
    "xslt-config": script(versions.libxslt, `-I${include} -I${include}/libxml2`, "-lxslt -lexslt -lxml2"),
  };
}

// The build PC's environment without compiler, linker, SDK, pkg-config or lxml build settings, so neither a
// Homebrew libxml2 nor lxml's static build (STATIC_DEPS) can replace the system libraries.
const buildSettings = new RegExp("^(CC|CXX|CPP|LD|CFLAGS|CPPFLAGS|CXXFLAGS|LDFLAGS|LDSHARED|ARCHFLAGS|SDKROOT|CPATH|" +
  "C_INCLUDE_PATH|LIBRARY_PATH|PKG_CONFIG.*|DYLD_.*|MACOSX_DEPLOYMENT_TARGET|STATIC|STATICBUILD|STATIC_DEPS|" +
  "XML2_CONFIG|XSLT_CONFIG|WITH_.*|WITHOUT_.*|LXML_.*|(LIBXML2|LIBXSLT|LIBICONV|ZLIB)_VERSION|AUTO_RPATH|MULTICORE|" +
  "DOWNLOAD_DIR)$", "i");
export const withoutBuildSettings = (environment = process.env) =>
  Object.fromEntries(Object.entries(environment).filter(([name]) => !buildSettings.test(name)));

// SDKROOT names the SDK whose headers the config scripts give, so the compiler and lxml's `xcrun --show-sdk-path`
// link against the same one.
export function lxmlEnvironment(configs, sdk, environment = process.env) {
  return {
    ...withoutBuildSettings(environment),
    WITH_XML2_CONFIG: configs["xml2-config"],
    WITH_XSLT_CONFIG: configs["xslt-config"],
    SDKROOT: sdk,
    MACOSX_DEPLOYMENT_TARGET: deploymentTarget,
    ARCHFLAGS: "-arch arm64",
  };
}

// Build the lxml wheel for `python` from the sdist pinned in sidecar/uv.lock and return its path.
// The sdist is kept in `cache` once its SHA-256 matches; `work` must be a new folder. The config scripts go in a
// new folder under `temp`, whose path must not need quoting.
export async function buildLxml({
  python, work, cache, lock = readFileSync(join(root, "sidecar", "uv.lock"), "utf8"),
  get = fetch, run = execFileSync, read, limits = systemLibraries, temp = tmpdir(), environment = process.env,
}) {
  const { version, url, sha256: digest } = lockedSdist(lock, "lxml");
  const sdist = join(cache, `lxml-${version}.tar.gz`);
  if (!existsSync(sdist) || sha256(readFileSync(sdist)) !== digest) {
    const response = await get(url);
    if (!response.ok) throw new Error(`Downloading lxml ${version} failed with HTTP ${response.status}`);
    const data = Buffer.from(await response.arrayBuffer());
    if (sha256(data) !== digest) throw new Error(`lxml ${version} from ${url} does not match its SHA-256 in sidecar/uv.lock`);
    mkdirSync(cache, { recursive: true });
    writeFileSync(sdist, data);
  }

  // SDKROOT (an SDK name such as macosx14.0 or a path) and DEVELOPER_DIR choose the SDK. The other build settings
  // stay out of xcrun, and the lxml build gets the resolved path.
  const select = environment.SDKROOT ? ["--sdk", environment.SDKROOT] : [];
  const sdk = run("xcrun", [...select, "--show-sdk-path"], { encoding: "utf8", env: withoutBuildSettings(environment) }).trim();
  const versions = sdkLibraries(sdk, read);
  const problems = sdkProblems(versions, limits);
  if (problems.length) {
    throw new Error(`${problems.join("\n")}\nBuild with an SDK whose libxml2 and libxslt are not newer than macOS ` +
      `${deploymentTarget}'s: set SDKROOT to an older SDK, or DEVELOPER_DIR to an older Xcode (docs/adr/0016).`);
  }
  const folder = mkdtempSync(`${shellSafe(temp, "temporary folder")}/veilkit-lxml-`);
  try {
    const configs = {};
    for (const [name, script] of Object.entries(configScripts(sdk, versions))) {
      configs[name] = `${folder}/${name}`;
      writeFileSync(configs[name], script);
      chmodSync(configs[name], 0o755);
    }
    const out = join(work, "wheel");
    rmSync(out, { recursive: true, force: true });
    // --require-hashes makes uv check Cython and setuptools against lxml-build-constraints.txt.
    run("uv", ["build", "--wheel", "--out-dir", out, "--python", python, "--build-constraints", buildConstraints,
      "--require-hashes", sdist], { stdio: "inherit", env: lxmlEnvironment(configs, sdk, environment) });
    const wheels = existsSync(out) ? readdirSync(out).filter((name) => name.endsWith(".whl")) : [];
    if (wheels.length !== 1) throw new Error(`Building lxml ${version} must produce one wheel`);
    return join(out, wheels[0]);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

// Install names in `otool -L` output, without the file's own first line.
export function linkedLibraries(otool) {
  return otool.split(/\r?\n/).slice(1).map((line) => line.trim()).filter(Boolean)
    .map((line) => line.replace(/\s+\(compatibility version.*\)$/, ""));
}

// Names of the external symbols a file defines, from `nm -gU` output.
export function definedSymbols(nm) {
  return nm.split(/\r?\n/).map((line) => line.trim().split(/\s+/)).filter((fields) => fields.length >= 3)
    .map((fields) => fields.at(-1));
}

// lxml.isoschematron ships RNG2Schtrn.xsl and XSD2Schtrn.xsl, which carry no license (lxml's LICENSES.txt calls
// them unlicensed). Nothing in the sidecar imports it, so the bundle leaves the package out.
export function pruneLxml(sitePackages) {
  rmSync(join(sitePackages, "lxml", "isoschematron"), { recursive: true, force: true });
}

const systemLibrary = /^\/(usr\/lib|System\/Library)\//;
// A module that defines these carries its own copy of libxml2, libxslt, libexslt, zlib or libiconv.
const libraryCode = /^_(xml|html|xslt|exslt|libiconv|iconv|inflate|deflate|gz)/;

// Problems with the lxml in `sitePackages`: a compiled module links something other than a macOS system
// library or carries library code itself, nothing links the system libxml2, or isoschematron is still there.
export function lxmlProblems(sitePackages, run = execFileSync) {
  const folder = join(sitePackages, "lxml");
  const modules = existsSync(folder)
    ? readdirSync(folder, { recursive: true }).map((path) => path.replaceAll("\\", "/")).filter((path) => path.endsWith(".so")).sort()
    : [];
  if (!modules.length) return ["lxml has no compiled modules to check"];
  const problems = [];
  let systemLibxml2 = false;
  for (const module of modules) {
    const path = join(folder, module);
    const libraries = linkedLibraries(run("otool", ["-L", path], { encoding: "utf8" }));
    for (const library of libraries.filter((name) => !systemLibrary.test(name))) {
      problems.push(`lxml/${module} links ${library}, which macOS does not provide`);
    }
    const copied = definedSymbols(run("nm", ["-gU", path], { encoding: "utf8" })).filter((name) => libraryCode.test(name));
    if (copied.length) {
      problems.push(`lxml/${module} defines ${copied.slice(0, 3).join(", ")}${copied.length > 3 ? " and more" : ""}, ` +
        "so it carries its own libxml2, libxslt, zlib or libiconv");
    }
    if (libraries.includes("/usr/lib/libxml2.2.dylib")) systemLibxml2 = true;
  }
  if (!systemLibxml2) problems.push("No lxml module links the macOS libxml2 in /usr/lib");
  if (existsSync(join(folder, "isoschematron"))) problems.push("lxml/isoschematron ships XSLT files that carry no license");
  return problems;
}
