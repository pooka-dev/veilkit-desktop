import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import {
  buildConstraints, buildLxml, configScripts, definedSymbols, deploymentTarget, headerVersion, linkedLibraries,
  lockedSdist, lxmlEnvironment, lxmlProblems, pruneLxml, sdkLibraries, sdkProblems, systemLibraries,
} from "./lxml-macos.mjs";

const root = resolve(import.meta.dirname, "..");
const sdk = "/Library/Developer/CommandLineTools/SDKs/MacOSX.sdk";
const headers = {
  [`${sdk}/usr/include/libxml2/libxml/xmlversion.h`]: '#define LIBXML_DOTTED_VERSION "2.9.13"\n',
  [`${sdk}/usr/include/libxslt/xsltconfig.h`]: '/* synthetic */\n#define LIBXSLT_DOTTED_VERSION "1.1.35"\n',
};
const read = (path) => {
  if (!(path in headers)) throw new Error(`ENOENT ${path}`);
  return headers[path];
};
const write = (path, data) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
};

let work;
beforeEach(() => { work = mkdtempSync(join(tmpdir(), "lxml-macos-")); });
afterEach(() => rmSync(work, { recursive: true, force: true }));

test("reads lxml's pinned sdist from sidecar/uv.lock", () => {
  const lock = readFileSync(join(root, "sidecar", "uv.lock"), "utf8");
  const { version, url, sha256 } = lockedSdist(lock, "lxml");
  assert.match(version, /^\d+\.\d+\.\d+$/);
  assert.match(url, new RegExp(`^https://files\\.pythonhosted\\.org/.+/lxml-${version.replaceAll(".", "\\.")}\\.tar\\.gz$`));
  assert.match(sha256, /^[0-9a-f]{64}$/);
  // A package whose name only contains "lxml" is not lxml, and a package without an sdist cannot be built.
  const synthetic = [
    '[[package]]\nname = "lxml-extra"\nversion = "1.0"\nsdist = { url = "https://example.invalid/e.tar.gz", hash = "sha256:' + "a".repeat(64) + '" }',
    '[[package]]\nname = "lxml"\nversion = "2.0"\nwheels = []',
  ].join("\n\n");
  assert.throws(() => lockedSdist(synthetic, "lxml"), /no source distribution for lxml/);
});

test("pins every lxml build dependency with hashes", () => {
  const requirements = readFileSync(buildConstraints, "utf8").replaceAll(/\\\r?\n\s*/g, " ").split(/\r?\n/)
    .filter((line) => line && !line.startsWith("#"));
  assert.deepEqual(requirements.map((line) => line.split(" ")[0]).sort(), ["cython==3.3.2", "setuptools==84.2.1"]);
  for (const line of requirements) assert.match(line, / --hash=sha256:[0-9a-f]{64}/, line);
});

test("points lxml at the macOS SDK headers", () => {
  assert.equal(headerVersion('#define LIBXML_DOTTED_VERSION  "2.12.9"', "LIBXML_DOTTED_VERSION"), "2.12.9");
  assert.throws(() => headerVersion("#define LIBXML_VERSION 21209", "LIBXML_DOTTED_VERSION"), /does not define/);
  const versions = sdkLibraries(sdk, read);
  assert.deepEqual(versions, { libxml2: "2.9.13", libxslt: "1.1.35" });
  const scripts = configScripts(sdk, versions);
  assert.deepEqual(Object.keys(scripts), ["xml2-config", "xslt-config"]);
  assert.match(scripts["xml2-config"], /--version\) echo '2\.9\.13' ;;/);
  assert.match(scripts["xml2-config"], new RegExp(`--cflags\\) echo '-I${sdk}/usr/include/libxml2' ;;`));
  assert.match(scripts["xslt-config"], /--version\) echo '1\.1\.35' ;;/);
  assert.match(scripts["xslt-config"], /--libs\) echo '-lxslt -lexslt -lxml2' ;;/);
  for (const bad of ["relative/MacOSX.sdk", "/Applications/My Xcode.app/MacOSX.sdk", "/tmp/it's", "/tmp/$(id)/MacOSX.sdk"]) {
    assert.throws(() => sdkLibraries(bad, read), /Cannot use the macOS SDK path/);
    assert.throws(() => configScripts(bad, versions), /Cannot use the macOS SDK path/);
  }
  delete headers[`${sdk}/usr/include/libxslt/xsltconfig.h`];
  assert.throws(() => sdkLibraries(sdk, read), /ENOENT/);
  headers[`${sdk}/usr/include/libxslt/xsltconfig.h`] = '#define LIBXSLT_DOTTED_VERSION "1.1.35"\n';
});

test("stops when the SDK's libxml2 or libxslt is newer than macOS 13's or that version is not recorded", () => {
  const limits = { libxml2: "2.9.13", libxslt: "1.1.35" };
  assert.deepEqual(sdkProblems({ libxml2: "2.9.13", libxslt: "1.1.35" }, limits), []);
  assert.deepEqual(sdkProblems({ libxml2: "2.9.4", libxslt: "1.1.29" }, limits), []);
  // Versions compare by number: 2.10 is newer than 2.9.13.
  assert.deepEqual(sdkProblems({ libxml2: "2.10", libxslt: "1.1.35.1" }, limits), [
    `The macOS SDK declares libxml2 2.10, newer than the 2.9.13 in macOS ${deploymentTarget}`,
    `The macOS SDK declares libxslt 1.1.35.1, newer than the 1.1.35 in macOS ${deploymentTarget}`,
  ]);
  assert.deepEqual(sdkProblems({ libxml2: "2.9.13", libxslt: "1.1.35" }, { libxml2: null, libxslt: "1.1.35" }),
    [`The libxml2 version of macOS ${deploymentTarget} is not recorded in scripts/lxml-macos.mjs`]);
  for (const recorded of Object.values(systemLibraries)) assert.ok(recorded === null || /^\d+(\.\d+)+$/.test(recorded));
});

test("builds lxml without the build PC's compiler, pkg-config or static-build settings", () => {
  const configs = { "xml2-config": "/w/xml2-config", "xslt-config": "/w/xslt-config" };
  assert.deepEqual(lxmlEnvironment(configs, sdk, {
    PATH: "/usr/bin", HOME: "/Users/synthetic", CFLAGS: "-I/opt/homebrew/include", ldflags: "-L/opt/homebrew/lib",
    PKG_CONFIG_PATH: "/opt/homebrew/lib/pkgconfig", STATIC_DEPS: "true", XML2_CONFIG: "/opt/homebrew/bin/xml2-config",
    WITH_XSLT_CONFIG: "/elsewhere", LIBICONV_VERSION: "1.18", MACOSX_DEPLOYMENT_TARGET: "15.0", SDKROOT: "/x",
    DYLD_LIBRARY_PATH: "/opt/homebrew/lib", UV_CACHE_DIR: "/cache", DEVELOPER_DIR: "/Applications/Xcode-15.4.app", TMPDIR: "/t",
  }), {
    PATH: "/usr/bin", HOME: "/Users/synthetic", UV_CACHE_DIR: "/cache", DEVELOPER_DIR: "/Applications/Xcode-15.4.app", TMPDIR: "/t",
    WITH_XML2_CONFIG: "/w/xml2-config", WITH_XSLT_CONFIG: "/w/xslt-config", SDKROOT: sdk,
    MACOSX_DEPLOYMENT_TARGET: deploymentTarget, ARCHFLAGS: "-arch arm64",
  });
});

test("builds the wheel from the sdist whose hash matches uv.lock", async (t) => {
  // lxml runs the config scripts through a shell, so the test's temporary folder is written with forward slashes.
  const temp = join(work, "tmp").replaceAll("\\", "/");
  if (/[\s'"`$;&|<>()*?[\]{}!#]/.test(temp)) return t.skip(`the temporary folder ${temp} would need quoting in a shell`);
  const sdist = Buffer.from("synthetic lxml sdist");
  const digest = createHash("sha256").update(sdist).digest("hex");
  const lock = `[[package]]\nname = "lxml"\nversion = "9.9.9"\nsdist = { url = "https://example.invalid/lxml-9.9.9.tar.gz", hash = "sha256:${digest}", size = 20 }\n`;
  const cache = join(work, "cache");
  const downloads = [];
  const get = async (url) => {
    downloads.push(url);
    return { ok: true, arrayBuffer: async () => sdist };
  };
  const calls = [];
  const scripts = [];
  const run = (command, args, options) => {
    calls.push({ command, args, options });
    if (command === "xcrun") return `${sdk}\n`;
    scripts.push(readFileSync(options.env.WITH_XSLT_CONFIG, "utf8"));
    write(join(args[args.indexOf("--out-dir") + 1], "lxml-9.9.9-cp312-cp312-macosx_13_0_arm64.whl"), "synthetic");
    return "";
  };
  mkdirSync(temp);
  const environment = {
    PATH: "/usr/bin", DEVELOPER_DIR: "/Applications/Xcode-15.4.app", TMPDIR: temp,
    SDKROOT: "/Applications/Other.app/MacOSX.sdk", CFLAGS: "-I/opt/homebrew/include",
  };
  const options = { read, temp, environment, limits: { libxml2: "2.9.13", libxslt: "1.1.35" } };
  const wheel = await buildLxml({ python: "/py/bin/python3.12", work: join(work, "build"), cache, lock, get, run, ...options });
  assert.equal(wheel, join(work, "build", "wheel", "lxml-9.9.9-cp312-cp312-macosx_13_0_arm64.whl"));
  // The build PC's SDKROOT and DEVELOPER_DIR choose the SDK, its other build settings stay out of xcrun, and the
  // build pins SDKROOT to the path xcrun resolved.
  assert.deepEqual(calls[0].args, ["--sdk", "/Applications/Other.app/MacOSX.sdk", "--show-sdk-path"]);
  assert.deepEqual(calls[0].options.env, { PATH: "/usr/bin", DEVELOPER_DIR: "/Applications/Xcode-15.4.app", TMPDIR: temp });
  const build = calls.find((call) => call.command === "uv");
  assert.deepEqual(build.args, ["build", "--wheel", "--out-dir", join(work, "build", "wheel"), "--python", "/py/bin/python3.12",
    "--build-constraints", buildConstraints, "--require-hashes", join(cache, "lxml-9.9.9.tar.gz")]);
  assert.equal(build.options.env.SDKROOT, sdk);
  assert.equal(build.options.env.CFLAGS, undefined);
  assert.match(build.options.env.WITH_XML2_CONFIG, new RegExp(`^${temp}/veilkit-lxml-[A-Za-z0-9]+/xml2-config$`));
  assert.match(scripts[0], /^#!\/bin\/sh\n/);
  assert.equal(existsSync(dirname(build.options.env.WITH_XML2_CONFIG)), false);

  // The cached sdist is reused while it matches, and replaced when it does not.
  await buildLxml({ python: "/py", work: join(work, "again"), cache, lock, get, run, ...options });
  assert.equal(downloads.length, 1);
  writeFileSync(join(cache, "lxml-9.9.9.tar.gz"), "tampered");
  await buildLxml({ python: "/py", work: join(work, "third"), cache, lock, get, run, ...options });
  assert.equal(downloads.length, 2);
  assert.deepEqual(readFileSync(join(cache, "lxml-9.9.9.tar.gz")), sdist);

  // An SDK newer than macOS 13's libraries stops the build before lxml is compiled.
  const before = calls.length;
  await assert.rejects(buildLxml({ python: "/py", work: join(work, "newer"), cache, lock, get, run, ...options,
    limits: { libxml2: "2.9.12", libxslt: "1.1.35" } }), /libxml2 2\.9\.13, newer than the 2\.9\.12 in macOS 13\.0\n.*SDKROOT.*DEVELOPER_DIR/);
  assert.deepEqual(calls.slice(before).map((call) => call.command), ["xcrun"]);
  // Without SDKROOT, xcrun gives its default macOS SDK. A `~` inside an absolute path needs no quoting.
  const tilde = join(work, "SHORT~1").replaceAll("\\", "/");
  mkdirSync(tilde);
  const unset = { ...environment };
  delete unset.SDKROOT;
  await buildLxml({ python: "/py", work: join(work, "default"), cache, lock, get, run, ...options, temp: tilde, environment: unset });
  assert.deepEqual(calls.findLast((call) => call.command === "xcrun").args, ["--show-sdk-path"]);
  assert.deepEqual(readdirSync(tilde), []);
  const spaced = join(work, "with space").replaceAll("\\", "/");
  mkdirSync(spaced);
  await assert.rejects(buildLxml({ python: "/py", work: join(work, "spaced"), cache, lock, get, run, ...options, temp: spaced }),
    /Cannot use the temporary folder path/);
  assert.deepEqual(readdirSync(spaced), []);

  const other = async () => ({ ok: true, arrayBuffer: async () => Buffer.from("other bytes") });
  rmSync(cache, { recursive: true });
  await assert.rejects(buildLxml({ python: "/py", work: join(work, "bad"), cache, lock, get: other, run, ...options }),
    /does not match its SHA-256 in sidecar\/uv\.lock/);
  const failed = async () => ({ ok: false, status: 404, arrayBuffer: async () => sdist });
  await assert.rejects(buildLxml({ python: "/py", work: join(work, "missing"), cache, lock, get: failed, run, ...options }),
    /Downloading lxml 9\.9\.9 failed with HTTP 404/);
  const noWheel = (command) => (command === "xcrun" ? sdk : "");
  await assert.rejects(buildLxml({ python: "/py", work: join(work, "none"), cache, lock, get, run: noWheel, ...options }),
    /must produce one wheel/);
  const twoWheels = (command, args) => {
    if (command === "xcrun") return sdk;
    const out = args[args.indexOf("--out-dir") + 1];
    write(join(out, "lxml-9.9.9-cp312-cp312-macosx_13_0_arm64.whl"), "synthetic");
    write(join(out, "lxml-9.9.9-cp312-cp312-macosx_13_0_x86_64.whl"), "synthetic");
    return "";
  };
  await assert.rejects(buildLxml({ python: "/py", work: join(work, "two"), cache, lock, get, run: twoWheels, ...options }),
    /must produce one wheel/);
  // A failed build leaves no config scripts behind.
  assert.deepEqual(readdirSync(temp), []);
});

const otool = (path, ...libraries) =>
  [`${path}:`, ...libraries.map((library) => `\t${library} (compatibility version 1.0.0, current version 1.0.0)`)].join("\n");

test("reads otool and nm output", () => {
  assert.deepEqual(linkedLibraries(otool("/x/etree.so", "/usr/lib/libxml2.2.dylib", "/usr/lib/libSystem.B.dylib")),
    ["/usr/lib/libxml2.2.dylib", "/usr/lib/libSystem.B.dylib"]);
  assert.deepEqual(definedSymbols("0000000000003f60 T _PyInit_etree\n0000000000010000 D _xmlFree\n\n"),
    ["_PyInit_etree", "_xmlFree"]);
});

test("accepts lxml only when it links the macOS system libraries and carries none of them", () => {
  const sitePackages = join(work, "site-packages");
  for (const module of ["etree.cpython-312-darwin.so", "objectify.cpython-312-darwin.so", "html/diff.cpython-312-darwin.so"]) {
    write(join(sitePackages, "lxml", module), "synthetic");
  }
  write(join(sitePackages, "lxml", "__init__.py"), "");
  const system = ["/usr/lib/libxslt.1.dylib", "/usr/lib/libexslt.0.dylib", "/usr/lib/libxml2.2.dylib",
    "/usr/lib/libz.1.dylib", "/usr/lib/libSystem.B.dylib"];
  const outputs = {
    "etree.cpython-312-darwin.so": { libraries: system, symbols: "0000000000003f60 T _PyInit_etree" },
    "objectify.cpython-312-darwin.so": { libraries: system, symbols: "0000000000003f60 T _PyInit_objectify" },
    "html/diff.cpython-312-darwin.so": { libraries: ["/usr/lib/libSystem.B.dylib"], symbols: "" },
  };
  const run = (command, args) => {
    const module = args[1].replaceAll("\\", "/").split("/lxml/")[1];
    return command === "otool" ? otool(args[1], ...outputs[module].libraries) : outputs[module].symbols;
  };
  assert.deepEqual(lxmlProblems(sitePackages, run), []);

  // The PyPI wheel's way: static libxml2 and GNU libiconv inside etree, nothing from /usr/lib.
  outputs["etree.cpython-312-darwin.so"] = {
    libraries: ["/usr/lib/libSystem.B.dylib"],
    symbols: "1 T _xmlReadMemory\n2 T _xsltApplyStylesheet\n3 T _libiconv_open\n4 T _htmlParseDoc\n5 T _PyInit_etree",
  };
  outputs["objectify.cpython-312-darwin.so"].libraries = ["/opt/homebrew/opt/libxml2/lib/libxml2.2.dylib",
    "@rpath/libxslt.1.dylib", "/usr/lib/libSystem.B.dylib"];
  assert.deepEqual(lxmlProblems(sitePackages, run), [
    "lxml/etree.cpython-312-darwin.so defines _xmlReadMemory, _xsltApplyStylesheet, _libiconv_open and more, " +
      "so it carries its own libxml2, libxslt, zlib or libiconv",
    "lxml/objectify.cpython-312-darwin.so links /opt/homebrew/opt/libxml2/lib/libxml2.2.dylib, which macOS does not provide",
    "lxml/objectify.cpython-312-darwin.so links @rpath/libxslt.1.dylib, which macOS does not provide",
    "No lxml module links the macOS libxml2 in /usr/lib",
  ]);
  assert.deepEqual(lxmlProblems(join(work, "empty"), run), ["lxml has no compiled modules to check"]);
});

test("leaves out lxml.isoschematron, whose XSLT files carry no license", () => {
  const sitePackages = join(work, "site-packages");
  write(join(sitePackages, "lxml", "etree.cpython-312-darwin.so"), "synthetic");
  write(join(sitePackages, "lxml", "isoschematron", "resources", "xsl", "RNG2Schtrn.xsl"), "synthetic");
  const run = (command, args) => (command === "otool" ? otool(args[1], "/usr/lib/libxml2.2.dylib") : "");
  assert.deepEqual(lxmlProblems(sitePackages, run), ["lxml/isoschematron ships XSLT files that carry no license"]);
  pruneLxml(sitePackages);
  assert.deepEqual(lxmlProblems(sitePackages, run), []);
  assert.ok(existsSync(join(sitePackages, "lxml", "etree.cpython-312-darwin.so")));
});
