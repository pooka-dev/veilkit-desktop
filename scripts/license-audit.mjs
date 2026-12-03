import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
export const pythonAudit = join(root, "third_party", "sidecar-python", "packages.json");

// Licenses the installers may ship, each read from an audited dependency (docs/adr/0015).
// MPL-2.0 is file-level copyleft: those files stay MPL-2.0 and their source must stay available.
// Add an id only after reading its license text, and never a GPL, LGPL or AGPL one. A LicenseRef- id means
// something only in the document that defines it, so audit files define theirs in "licenseRefs" instead.
export const allowedLicenses = new Set([
  "0BSD", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "BSD-4.3TAHOE", "BSL-1.0", "BlueOak-1.0.0", "CC0-1.0",
  "FTL", "IJG", "ISC", "MIT", "MIT-0", "MIT-CMU", "MPL-2.0", "OFL-1.1", "PSF-2.0",
  "TCL", "Unicode-3.0", "Unlicense", "X11", "Zlib", "blessing", "bzip2-1.0.6", "libpng-2.0", "libtiff",
].map((id) => id.toLowerCase()));
export const allowedExceptions = new Set(["LLVM-exception"].map((id) => id.toLowerCase()));

const operators = ["AND", "OR", "WITH", "(", ")"];

// Reads an SPDX expression (AND, OR, WITH, parentheses, and Cargo's older "/" for OR). `allowed` is true when
// one choice uses only allowed licenses; `unknown` lists the ids that are on no list and need an audit.
// `references` are the LicenseRef- ids that the caller's audit file defines; other ids in it count for nothing.
// Throws when the expression cannot be read.
export function evaluateLicense(expression, references = []) {
  const defined = new Set(references.filter((id) => /^LicenseRef-/i.test(id)).map((id) => id.toLowerCase()));
  const tokens = String(expression ?? "").replaceAll("/", " OR ").match(/[()]|[^\s()]+/g) ?? [];
  const unknown = new Set();
  let at = 0;
  const peek = () => tokens[at]?.toUpperCase();
  const fail = () => {
    throw new Error(`cannot read the license "${expression}"`);
  };
  const name = () => {
    const token = tokens[at++];
    if (!token || operators.includes(token.toUpperCase())) fail();
    return token;
  };
  const operand = () => {
    if (peek() === "(") {
      at += 1;
      const value = any();
      if (peek() !== ")") fail();
      at += 1;
      return value;
    }
    const id = name();
    let value = allowedLicenses.has(id.toLowerCase()) || defined.has(id.toLowerCase());
    // GPL, LGPL and AGPL in any version or spelling are refused outright; every other id must be on the list.
    if (!value && !/^(A|L)?GPL/i.test(id)) unknown.add(id);
    if (peek() === "WITH") {
      at += 1;
      const exception = name();
      if (!allowedExceptions.has(exception.toLowerCase())) {
        unknown.add(exception);
        value = false;
      }
    }
    return value;
  };
  const all = () => {
    let value = operand();
    while (peek() === "AND") {
      at += 1;
      value = operand() && value;
    }
    return value;
  };
  const any = () => {
    let value = all();
    while (peek() === "OR") {
      at += 1;
      value = all() || value;
    }
    return value;
  };
  const allowed = any();
  if (at !== tokens.length) fail();
  return { allowed, unknown: [...unknown] };
}

function check(problems, label, license, references = []) {
  if (!license) {
    problems.push(`${label} declares no license`);
    return;
  }
  try {
    const { allowed, unknown } = evaluateLicense(license, references);
    if (allowed) return;
    problems.push(unknown.length
      ? `${label} is licensed under ${license}, and ${unknown.join(", ")} is not an audited license`
      : `${label} is licensed under ${license}`);
  } catch (error) {
    problems.push(`${label}: ${error.message}`);
  }
}

// Every package in package-lock.json, devDependencies included: build tools such as Tailwind and Vite put
// their own code into the web assets. Only this repository's root and workspace packages are skipped.
export function npmProblems(project = root) {
  const lock = JSON.parse(readFileSync(join(project, "package-lock.json"), "utf8"));
  if (!lock.packages) throw new Error("package-lock.json must use lockfileVersion 2 or later");
  const own = new Set(["", ...(lock.packages[""]?.workspaces ?? [])]);
  const problems = [];
  for (const [path, entry] of Object.entries(lock.packages)) {
    // A link points at another entry, which is checked under its own path.
    if (own.has(path) || entry.link) continue;
    const name = entry.name ?? path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length);
    check(problems, `npm ${name} ${entry.version}`, entry.license);
  }
  return problems;
}

// Crates a Rust binary links or builds with on one target. dev-dependencies stay out of it.
export function cargoProblems(manifest, target, run = execFileSync) {
  const metadata = JSON.parse(run("cargo", ["metadata", "--format-version", "1", "--locked",
    "--filter-platform", target, "--manifest-path", manifest], { encoding: "utf8", maxBuffer: 1 << 28 }));
  const packages = new Map(metadata.packages.map((item) => [item.id, item]));
  const nodes = new Map(metadata.resolve.nodes.map((node) => [node.id, node]));
  const own = new Set(metadata.workspace_members);
  const reached = new Set();
  const todo = [metadata.resolve.root];
  while (todo.length) {
    for (const dep of nodes.get(todo.pop()).deps) {
      if (reached.has(dep.pkg) || dep.dep_kinds.every(({ kind }) => kind === "dev")) continue;
      reached.add(dep.pkg);
      todo.push(dep.pkg);
    }
  }
  const problems = [];
  for (const id of reached) {
    if (own.has(id)) continue;
    const crate = packages.get(id);
    check(problems, `crate ${crate.name} ${crate.version}`, crate.license);
  }
  return problems;
}

const normalize = (name) => name.toLowerCase().replace(/[-_.]+/g, "-");

// Name, version and License-Expression of each distribution in a site-packages folder.
export function installedDistributions(sitePackages) {
  return readdirSync(sitePackages).filter((name) => name.endsWith(".dist-info")).map((folder) => {
    const fields = {};
    for (const line of readFileSync(join(sitePackages, folder, "METADATA"), "utf8").split(/\r?\n/)) {
      if (!line) break;
      const match = /^([\w-]+):\s*(.*)$/.exec(line);
      if (match && !(match[1] in fields)) fields[match[1]] = match[2].trim();
    }
    return { name: normalize(fields.Name ?? folder), version: fields.Version, expression: fields["License-Expression"] };
  });
}

// Compare the bundled Python runtime and packages with the audit in third_party/sidecar-python.
// `version` is what the bundled interpreter reports, and `build` the python-build-standalone release that uv
// recorded in the BUILD file of the installation it copied.
export function pythonProblems({ version, build, sitePackages, platform = process.platform, audit }) {
  audit ??= JSON.parse(readFileSync(pythonAudit, "utf8"));
  const { runtime } = audit;
  const references = Object.keys(audit.licenseRefs ?? {});
  const problems = [];
  if (runtime.version !== version) {
    problems.push(`Python ${version} differs from the audited runtime ${runtime.version}`);
  }
  if (build?.trim() !== runtime.build) {
    problems.push(build
      ? `Python build ${build.trim()} differs from the audited build ${runtime.build}`
      : `The Python build is unknown, and the audit covers build ${runtime.build}`);
  }
  check(problems, `${runtime.name} ${runtime.version}`, runtime.license, references);
  for (const library of runtime.bundled[platform] ?? []) {
    check(problems, `${library.name} in Python`, library.license, references);
  }

  const audited = audit.packages[platform];
  if (!audited) return [...problems, `No Python packages are audited for ${platform}`];
  const expected = new Map(audited.map((entry) => [normalize(entry.name), entry]));
  for (const { name, version: installed, expression } of installedDistributions(sitePackages)) {
    const entry = expected.get(name);
    expected.delete(name);
    const label = `python ${name} ${installed}`;
    if (!entry) problems.push(`${label} is not audited in third_party/sidecar-python/packages.json`);
    else if (entry.version !== installed) problems.push(`${label} differs from the audited version ${entry.version}`);
    else if (expression && expression !== entry.license) {
      problems.push(`${label} declares ${expression}, but the audit says ${entry.license}`);
    } else {
      check(problems, label, entry.license, references);
      for (const library of entry.bundled ?? []) check(problems, `${library.name} in ${label}`, library.license, references);
    }
  }
  for (const entry of expected.values()) problems.push(`python ${entry.name} ${entry.version} is audited but not installed`);
  return problems;
}

// Wheel files anywhere in the bundled Python, as paths relative to it. The audit covers installed distributions,
// not wheels kept for later installs: CPython's ensurepip keeps pip that way, with certifi vendored inside.
export function bundledWheels(pythonRoot) {
  return readdirSync(pythonRoot, { recursive: true })
    .filter((path) => path.toLowerCase().endsWith(".whl"))
    .map((path) => path.replaceAll("\\", "/"))
    .sort();
}

export function assertNoGpl(problems) {
  if (problems.length) {
    throw new Error(`The bundle takes no GPL or LGPL code, and every bundled dependency needs an audited license:\n  ${
      problems.join("\n  ")}`);
  }
}
