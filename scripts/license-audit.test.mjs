import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import {
  assertNoGpl, bundledWheels, cargoProblems, evaluateLicense, npmProblems, pythonAudit, pythonProblems,
} from "./license-audit.mjs";

const root = resolve(import.meta.dirname, "..");
const write = (path, data) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
};

let work;
beforeEach(() => { work = mkdtempSync(join(tmpdir(), "license-audit-")); });
afterEach(() => rmSync(work, { recursive: true, force: true }));

test("a license passes when one choice uses only audited licenses", () => {
  for (const expression of ["MIT", "MIT OR Apache-2.0", "MIT/Apache-2.0", "Apache-2.0 WITH LLVM-exception",
    "FTL OR GPL-2.0-or-later", "(MIT OR GPL-3.0-only) AND BSD-3-Clause", "mit and zlib",
    "Apache-2.0 OR (GPL-2.0-only AND MIT)", "MIT OR Proprietary"]) {
    assert.equal(evaluateLicense(expression).allowed, true, expression);
  }
  const refused = {
    "GPL-3.0-only": [], "LGPL-2.1-or-later": [], "AGPL-3.0": [], "GPLv2": [], "lgpl-2.1+": [],
    "MIT AND LGPL-2.1-only": [], "(MIT OR Apache-2.0) AND GPL-2.0-only": [],
    "GPL-2.0-only WITH Classpath-exception-2.0": ["Classpath-exception-2.0"], "GPL-2.0-only OR LGPL-2.1-only": [],
    // Spellings that are on no audited list need an audit, GPL in disguise or not.
    UNLICENSED: ["UNLICENSED"], Proprietary: ["Proprietary"], "SEE-LICENSE-IN-LICENSE": ["SEE-LICENSE-IN-LICENSE"],
    "LicenseRef-GPL-3.0": ["LicenseRef-GPL-3.0"], "GNU-GPL-3.0": ["GNU-GPL-3.0"], "MIT,GPL-3.0": ["MIT,GPL-3.0"],
    "eCos-2.0": ["eCos-2.0"], "MIT WITH Synthetic-exception": ["Synthetic-exception"],
  };
  for (const [expression, unknown] of Object.entries(refused)) {
    assert.deepEqual(evaluateLicense(expression), { allowed: false, unknown }, expression);
  }
  // A LicenseRef- id passes only where the audit file that uses it defines it, and nothing else can be defined.
  const references = ["LicenseRef-Synthetic", "GPL-3.0-only", "Proprietary"];
  assert.deepEqual(evaluateLicense("MIT AND LicenseRef-Synthetic"), { allowed: false, unknown: ["LicenseRef-Synthetic"] });
  assert.equal(evaluateLicense("MIT AND licenseref-synthetic", references).allowed, true);
  assert.deepEqual(evaluateLicense("LicenseRef-Other", references), { allowed: false, unknown: ["LicenseRef-Other"] });
  assert.deepEqual(evaluateLicense("GPL-3.0-only", references), { allowed: false, unknown: [] });
  assert.deepEqual(evaluateLicense("Proprietary", references), { allowed: false, unknown: ["Proprietary"] });
  for (const expression of ["", "MIT AND", "(MIT", "MIT)", "MIT Apache-2.0", "OR MIT", "MIT WITH", "MIT WITH AND",
    "MIT WITH )", "MIT WITH (", undefined]) {
    assert.throws(() => evaluateLicense(expression), /cannot read the license/, String(expression));
  }
});

test("assertNoGpl lists every problem and passes on none", () => {
  assert.doesNotThrow(() => assertNoGpl([]));
  assert.throws(() => assertNoGpl(["first", "second"]), /no GPL or LGPL code[\s\S]*first\n {2}second/);
});

test("npm checks every locked package, dev ones too, but not this repository's own", () => {
  write(join(work, "package-lock.json"), JSON.stringify({
    lockfileVersion: 3,
    packages: {
      "": { name: "synthetic", license: "GPL-3.0-only", workspaces: ["app"] },
      app: { name: "synthetic-app", license: "GPL-3.0-only" },
      "node_modules/synthetic-app": { resolved: "app", link: true },
      "node_modules/vendored": { resolved: "../vendor/vendored", link: true },
      "../vendor/vendored": { name: "vendored", version: "0.1.0", license: "LGPL-3.0-only" },
      "node_modules/permissive": { version: "1.0.0", license: "MIT" },
      "node_modules/tool": { version: "2.0.0", license: "GPL-3.0-only", dev: true },
      "node_modules/either": { version: "3.0.0", devOptional: true, license: "(MIT OR GPL-3.0-only)" },
      "node_modules/@scope/copyleft": { version: "4.0.0", license: "LGPL-2.1-only" },
      "node_modules/permissive/node_modules/nested": { version: "5.0.0", license: "AGPL-3.0" },
      "node_modules/unlicensed": { version: "6.0.0" },
      "node_modules/free-form": { version: "7.0.0", license: "see LICENSE" },
      "node_modules/private": { version: "8.0.0", license: "UNLICENSED", dev: true },
    },
  }));
  assert.deepEqual(npmProblems(work), [
    "npm vendored 0.1.0 is licensed under LGPL-3.0-only",
    "npm tool 2.0.0 is licensed under GPL-3.0-only",
    "npm @scope/copyleft 4.0.0 is licensed under LGPL-2.1-only",
    "npm nested 5.0.0 is licensed under AGPL-3.0",
    "npm unlicensed 6.0.0 declares no license",
    'npm free-form 7.0.0: cannot read the license "see LICENSE"',
    "npm private 8.0.0 is licensed under UNLICENSED, and UNLICENSED is not an audited license",
  ]);

  write(join(work, "package-lock.json"), JSON.stringify({ lockfileVersion: 1, dependencies: {} }));
  assert.throws(() => npmProblems(work), /lockfileVersion 2/);
});

test("cargo follows normal and build dependencies on the target and skips dev crates and workspace members", () => {
  const crate = (id, license, source = "registry+https://github.com/rust-lang/crates.io-index") =>
    ({ id, name: id, version: "1.0.0", source, license });
  const edge = (pkg, ...kinds) => ({ pkg, dep_kinds: kinds.map((kind) => ({ kind, target: null })) });
  const metadata = {
    packages: [
      crate("app", "MIT", null),
      crate("member", "GPL-3.0-only", null),
      crate("vendored", "LGPL-3.0-only", null),
      crate("permissive", "MIT/Apache-2.0"),
      crate("transitive", "GPL-2.0-only"),
      crate("builder", "LGPL-2.1-or-later"),
      crate("tested", "GPL-3.0-only"),
      crate("shared", "GPL-3.0-or-later"),
      crate("bare", null),
      crate("unreached", "GPL-3.0-only"),
    ],
    workspace_members: ["app", "member"],
    resolve: {
      root: "app",
      nodes: [
        { id: "app", deps: [edge("permissive", null), edge("builder", "build"), edge("tested", "dev"),
          edge("shared", "dev", null), edge("member", null), edge("vendored", null)] },
        { id: "member", deps: [edge("bare", null)] },
        { id: "vendored", deps: [] },
        { id: "permissive", deps: [edge("transitive", null)] },
        { id: "transitive", deps: [] },
        { id: "builder", deps: [] },
        { id: "tested", deps: [edge("unreached", null)] },
        { id: "shared", deps: [] },
        { id: "bare", deps: [] },
        { id: "unreached", deps: [] },
      ],
    },
  };
  const calls = [];
  const run = (command, args) => {
    calls.push([command, ...args]);
    return JSON.stringify(metadata);
  };
  assert.deepEqual(cargoProblems("synthetic/Cargo.toml", "x86_64-pc-windows-msvc", run).sort(), [
    "crate bare 1.0.0 declares no license",
    "crate builder 1.0.0 is licensed under LGPL-2.1-or-later",
    "crate shared 1.0.0 is licensed under GPL-3.0-or-later",
    "crate transitive 1.0.0 is licensed under GPL-2.0-only",
    "crate vendored 1.0.0 is licensed under LGPL-3.0-only",
  ]);
  assert.deepEqual(calls, [["cargo", "metadata", "--format-version", "1", "--locked",
    "--filter-platform", "x86_64-pc-windows-msvc", "--manifest-path", "synthetic/Cargo.toml"]]);
});

function distribution(sitePackages, name, version, expression) {
  const fields = { "Metadata-Version": "2.4", Name: name, Version: version };
  if (expression) fields["License-Expression"] = expression;
  const header = Object.entries(fields).map(([key, value]) => `${key}: ${value}`).join("\n");
  write(join(sitePackages, `${name.replaceAll("-", "_")}-${version}.dist-info`, "METADATA"),
    `${header}\n\nLicense-Expression: GPL-3.0-only in the description body\n`);
}

test("python compares the installed runtime and packages with the audit", () => {
  const sitePackages = join(work, "site-packages");
  const audit = {
    runtime: {
      name: "Synthetic Python", version: "3.99.0", build: "20990101", license: "PSF-2.0",
      bundled: { synthetic: [{ name: "Synthetic SSL", license: "Apache-2.0" }] },
    },
    licenseRefs: { "LicenseRef-Synthetic": "Synthetic terms defined by this audit" },
    packages: {
      synthetic: [
        { name: "Clean_Pkg", version: "1.0", license: "MIT AND LicenseRef-Synthetic", bundled: [{ name: "zlib", license: "Zlib" }] },
        { name: "declared", version: "1.0", license: "MIT OR Apache-2.0" },
        { name: "wrapped", version: "1.0", license: "BSD-3-Clause", bundled: [{ name: "libiconv", license: "LGPL-2.1-or-later" }] },
        { name: "copyleft", version: "1.0", license: "GPL-3.0-only" },
        { name: "moved", version: "1.0", license: "MIT" },
        { name: "mismatch", version: "1.0", license: "MIT" },
        { name: "missing", version: "1.0", license: "MIT" },
      ],
    },
  };
  distribution(sitePackages, "clean-pkg", "1.0");
  distribution(sitePackages, "declared", "1.0", "MIT OR Apache-2.0");
  distribution(sitePackages, "wrapped", "1.0");
  distribution(sitePackages, "copyleft", "1.0");
  distribution(sitePackages, "moved", "2.0");
  distribution(sitePackages, "mismatch", "1.0", "MIT AND LGPL-3.0-only");
  distribution(sitePackages, "stray", "1.0", "MIT");
  const check = (overrides = {}) =>
    pythonProblems({ version: "3.99.0", build: "20990101\n", sitePackages, platform: "synthetic", audit, ...overrides });

  assert.deepEqual(check().sort(), [
    "libiconv in python wrapped 1.0 is licensed under LGPL-2.1-or-later",
    "python copyleft 1.0 is licensed under GPL-3.0-only",
    "python mismatch 1.0 declares MIT AND LGPL-3.0-only, but the audit says MIT",
    "python missing 1.0 is audited but not installed",
    "python moved 2.0 differs from the audited version 1.0",
    "python stray 1.0 is not audited in third_party/sidecar-python/packages.json",
  ]);

  const runtime = (overrides) => check(overrides).filter((problem) => /^(Python|The Python)/.test(problem));
  assert.deepEqual(runtime({ version: "3.99.1", build: "20990202" }), [
    "Python 3.99.1 differs from the audited runtime 3.99.0",
    "Python build 20990202 differs from the audited build 20990101",
  ]);
  // Without uv's BUILD record the runtime cannot be matched to the audit.
  assert.deepEqual(runtime({ build: undefined }), ["The Python build is unknown, and the audit covers build 20990101"]);
  audit.runtime.bundled.synthetic.push({ name: "GNU readline", license: "GPL-3.0-or-later" });
  assert.ok(check().includes("GNU readline in Python is licensed under GPL-3.0-or-later"));
  assert.deepEqual(check({ platform: "other" }), ["No Python packages are audited for other"]);
  delete audit.licenseRefs;
  assert.ok(check().includes(
    "python clean-pkg 1.0 is licensed under MIT AND LicenseRef-Synthetic, and LicenseRef-Synthetic is not an audited license"));
});

test("bundledWheels finds wheel files at any depth of the bundled Python", () => {
  const python = join(work, "python");
  write(join(python, "Lib", "ensurepip", "_bundled", "pip-99.0-py3-none-any.whl"), "synthetic");
  write(join(python, "Lib", "site-packages", "Sample.WHL"), "synthetic");
  write(join(python, "Lib", "site-packages", "sample-1.0.dist-info", "METADATA"), "Name: sample\n");
  write(join(python, "python.exe"), "synthetic");
  assert.deepEqual(bundledWheels(python), ["Lib/ensurepip/_bundled/pip-99.0-py3-none-any.whl", "Lib/site-packages/Sample.WHL"]);
  rmSync(join(python, "Lib"), { recursive: true });
  assert.deepEqual(bundledWheels(python), []);
});

function lockedPackages() {
  const lock = readFileSync(join(root, "sidecar", "uv.lock"), "utf8");
  return new Map([...lock.matchAll(/^\[\[package\]\]\r?\nname = "([^"]+)"\r?\nversion = "([^"]+)"/gm)]
    .map(([, name, version]) => [name, version]));
}

test("the Python audit matches the sidecar lock and keeps both platforms free of the GPL and LGPL", () => {
  const audit = JSON.parse(readFileSync(pythonAudit, "utf8"));
  assert.match(audit.runtime.version, /^3\.12\.\d+$/);
  assert.match(audit.runtime.build, /^\d{8}$/);
  assert.deepEqual(Object.keys(audit.packages).sort(), ["darwin", "win32"]);
  assert.deepEqual(Object.keys(audit.runtime.bundled).sort(), ["darwin", "win32"]);

  const references = Object.keys(audit.licenseRefs ?? {});
  assert.ok(references.every((id) => id.startsWith("LicenseRef-") && audit.licenseRefs[id]), "licenseRefs");
  const locked = lockedPackages();
  const audited = new Set();
  const failing = {};
  for (const [platform, packages] of Object.entries(audit.packages)) {
    const entries = [audit.runtime, ...audit.runtime.bundled[platform]];
    for (const entry of packages) {
      assert.equal(entry.version, locked.get(entry.name), `${platform} ${entry.name}`);
      audited.add(entry.name);
      entries.push(entry, ...(entry.bundled ?? []));
    }
    failing[platform] = entries.filter((entry) => !evaluateLicense(entry.license, references).allowed)
      .map((entry) => entry.name);
  }
  assert.deepEqual([...audited].sort(), [...locked.keys()].sort());
  // macOS builds lxml against the system libraries instead of taking the wheel with GNU libiconv (docs/adr/0016).
  assert.deepEqual(failing, { win32: [], darwin: [] });
});

test("the app's npm packages carry only audited licenses", () => {
  assert.deepEqual(npmProblems(root), []);
});
