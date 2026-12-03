import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { evaluateLicense } from "./license-audit.mjs";
import {
  audit, fetchDownloads, installedPorts, peImports, readAudit, stageTesseract, triplet, vcpkgEnvironment,
} from "./stage-tesseract.mjs";

const files = (folder) => readdirSync(folder, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => relative(folder, join(entry.parentPath, entry.name)).replaceAll("\\", "/"));
const digest = (data) => createHash("sha256").update(data).digest("hex");
const write = (path, data) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
};

// A minimal 64-bit Windows program that imports `direct` and delay-loads `delayed`.
function program(direct, delayed = []) {
  const data = Buffer.alloc(0x400);
  data.write("MZ", 0, "latin1");
  data.writeUInt32LE(0x40, 0x3c);
  data.write("PE\0\0", 0x40, "latin1");
  data.writeUInt16LE(0x8664, 0x44);
  data.writeUInt16LE(1, 0x46);
  data.writeUInt16LE(240, 0x54);
  const optional = 0x58;
  data.writeUInt16LE(0x20b, optional);
  // One section maps file offsets 0x200-0x3ff to RVAs 0x1000-0x11ff.
  const section = optional + 240;
  data.write(".idata", section, "latin1");
  for (const [field, value] of [[8, 0x200], [12, 0x1000], [16, 0x200], [20, 0x200]]) data.writeUInt32LE(value, section + field);
  const rva = (offset) => offset - 0x200 + 0x1000;
  let names = 0x300;
  const name = (text) => {
    const at = names;
    data.write(`${text}\0`, at, "latin1");
    names += text.length + 1;
    return rva(at);
  };
  direct.forEach((dll, index) => data.writeUInt32LE(name(dll), 0x200 + index * 20 + 12));
  delayed.forEach((dll, index) => data.writeUInt32LE(name(dll), 0x280 + index * 32 + 4));
  if (direct.length) data.writeUInt32LE(rva(0x200), optional + 112 + 8);
  if (delayed.length) data.writeUInt32LE(rva(0x280), optional + 112 + 13 * 8);
  return data;
}

test("the audit pins vcpkg, keeps every default feature off and names only audited licenses", () => {
  const { vcpkg, components, licenseRefs = {} } = readAudit();
  const references = Object.keys(licenseRefs);
  assert.ok(references.every((id) => id.startsWith("LicenseRef-") && licenseRefs[id]), "licenseRefs");
  assert.match(vcpkg.commit, /^[0-9a-f]{40}$/);
  assert.match(vcpkg.repository, /^https:\/\//);
  for (const component of components) {
    assert.ok(component.license && component.source && component.notices.length, component.name);
    assert.equal(evaluateLicense(component.license, references).allowed, true, `${component.name}: ${component.license}`);
    if (component.port) assert.ok(component.notices.includes(`${component.port}/copyright`), component.name);
    for (const { url, sha256 } of Object.values(component.downloads ?? {})) {
      assert.match(url, /^https:\/\//);
      assert.match(sha256, /^[0-9a-f]{64}$/);
    }
  }
  assert.ok(components.some((component) => component.port === "tesseract"));
  const downloads = components.flatMap((component) => Object.keys(component.downloads ?? {}));
  assert.deepEqual(downloads.sort(), ["tessdata/eng.traineddata", "tessdata/kor.traineddata"]);
  const referenced = new Set(components.flatMap((component) => component.notices));
  assert.deepEqual(files(join(audit, "licenses")).sort(), [...referenced].sort());

  const manifest = JSON.parse(readFileSync(join(audit, "vcpkg.json"), "utf8"));
  for (const dependency of manifest.dependencies) assert.equal(dependency["default-features"], false, dependency.name);
  const triplets = readFileSync(join(audit, "triplets", `${triplet}.cmake`), "utf8");
  assert.match(triplets, /VCPKG_CRT_LINKAGE static/);
  assert.match(triplets, /VCPKG_LIBRARY_LINKAGE static/);
});

let work;
beforeEach(() => { work = mkdtempSync(join(tmpdir(), "stage-tesseract-")); });
afterEach(() => rmSync(work, { recursive: true, force: true }));

const paragraph = (fields) => Object.entries(fields).map(([key, value]) => `${key}: ${value}`).join("\n");

function fixture() {
  const root = join(work, "audit");
  const installed = join(work, "installed");
  const downloads = join(work, "downloads");
  write(join(root, "licenses", "sample", "copyright"), "Synthetic sample license\n");
  write(join(root, "licenses", "helper", "copyright"), "Synthetic helper license\n");
  write(join(root, "licenses", "data", "LICENSE"), "Synthetic data license\n");
  write(join(root, "components.json"), JSON.stringify({
    vcpkg: { repository: "https://example.test/vcpkg", commit: "0".repeat(40) },
    components: [
      { name: "Sample", port: "sample", version: "1.0", license: "MIT", attribution: "Synthetic attribution.",
        notices: ["sample/copyright"], source: "https://example.test/sample" },
      { name: "Helper", port: "helper", version: "2.0", portVersion: 1, license: "Zlib",
        notices: ["helper/copyright"], source: "https://example.test/helper" },
      { name: "Data", version: "3.0", license: "Apache-2.0",
        downloads: { "data/sample.model": { url: "https://example.test/sample.model", sha256: digest("synthetic model") } },
        notices: ["data/LICENSE"], source: "https://example.test/data" },
    ],
  }));
  write(join(installed, "vcpkg", "status"), [
    paragraph({ Package: "sample", Version: "0.9", Architecture: triplet, Status: "install ok installed" }),
    paragraph({ Package: "sample", Version: "0.9", Architecture: triplet, Status: "purge ok not-installed" }),
    paragraph({ Package: "sample", Version: "1.0", Architecture: triplet, "Multi-Arch": "same",
      Description: "Synthetic port\n  continued description", Type: "Port", Status: "install ok installed" }),
    paragraph({ Package: "sample", Feature: "extra", Architecture: triplet, Status: "install ok installed" }),
    paragraph({ Package: "helper", Version: "2.0", "Port-Version": "1", Architecture: triplet, Status: "install ok installed" }),
    paragraph({ Package: "vcpkg-cmake", Version: "2024-04-23", Architecture: "x64-windows", Status: "install ok installed" }),
  ].join("\n\n") + "\n");
  write(join(installed, triplet, "share", "sample", "copyright"), "Synthetic sample license\r\n");
  write(join(installed, triplet, "share", "helper", "copyright"), "Synthetic helper license\n");
  write(join(installed, triplet, "tools", "tesseract", "tesseract.exe"), program(["KERNEL32.dll", "WS2_32.dll"]));
  write(join(installed, triplet, "tools", "tesseract", "tesseract.pdb"), "synthetic symbols");
  write(join(downloads, "data", "sample.model"), "synthetic model");
  return { root, installed, downloads, output: join(work, "output") };
}

const status = (installed) => join(installed, "vcpkg", "status");
const append = (installed, fields) => writeFileSync(status(installed),
  `${readFileSync(status(installed), "utf8")}\n${paragraph(fields)}\n`);

test("reads the installed version of each port for the target triplet", () => {
  const { installed } = fixture();
  assert.deepEqual([...installedPorts(installed)], [["sample", "1.0#0"], ["helper", "2.0#1"]]);
  // vcpkg records changes in numbered files in updates/ until it merges them into status.
  write(join(installed, "vcpkg", "updates", "0000000002"), `${paragraph({ Package: "helper", Version: "2.0",
    "Port-Version": "2", Architecture: triplet, Status: "install ok installed" })}\n`);
  write(join(installed, "vcpkg", "updates", "0000000001"), [
    paragraph({ Package: "extra", Version: "1.0", Architecture: triplet, Status: "install ok installed" }),
    paragraph({ Package: "helper", Version: "2.0", "Port-Version": "1", Architecture: triplet, Status: "purge ok not-installed" }),
  ].join("\n\n") + "\n");
  assert.deepEqual([...installedPorts(installed)], [["sample", "1.0#0"], ["extra", "1.0#0"], ["helper", "2.0#2"]]);
});

test("runs vcpkg without the build PC's vcpkg settings and with metrics off", () => {
  assert.deepEqual(vcpkgEnvironment({
    PATH: "synthetic", VCPKG_OVERLAY_PORTS: "o", vcpkg_binary_sources: "b", X_VCPKG_ASSET_SOURCES: "a",
    VCPKG_ROOT: "r", vcpkg_disable_metrics: "0", MYVCPKG_SETTING: "kept",
  }), { PATH: "synthetic", MYVCPKG_SETTING: "kept", VCPKG_DISABLE_METRICS: "1" });
  // Metrics stay off when the build PC never set the variable.
  assert.equal(vcpkgEnvironment({ PATH: "synthetic" }).VCPKG_DISABLE_METRICS, "1");
});

test("reads direct and delay-loaded imports of a Windows program", () => {
  assert.deepEqual(peImports(program(["KERNEL32.dll", "WS2_32.dll"], ["bcrypt.dll"])),
    ["KERNEL32.dll", "WS2_32.dll", "bcrypt.dll"]);
  assert.deepEqual(peImports(program([])), []);
  assert.throws(() => peImports(Buffer.alloc(0x400)), /not a Windows program/);
});

test("stages the static tesseract.exe, the language data and every notice", () => {
  const { root, installed, downloads, output } = fixture();
  stageTesseract(installed, downloads, output, root);
  assert.deepEqual(files(output).sort(), ["THIRD_PARTY_NOTICES.txt", "data/sample.model", "licenses/data/LICENSE",
    "licenses/helper/copyright", "licenses/sample/copyright", "tesseract.exe"]);
  const index = readFileSync(join(output, "THIRD_PARTY_NOTICES.txt"), "utf8");
  assert.ok(index.includes(`tesseract.exe is built from source with vcpkg ${"0".repeat(40)}`), index);
  assert.ok(index.includes("None of these components is licensed under the GPL or LGPL."), index);
  assert.ok(index.includes([
    "Sample 1.0",
    "  License: MIT",
    "  Synthetic attribution.",
    "  Files: tesseract.exe",
    "  Notices: licenses\\sample\\copyright",
    "  Source: https://example.test/sample",
  ].join("\r\n")), index);
  assert.ok(index.includes("Data 3.0\r\n  License: Apache-2.0\r\n  Files: data\\sample.model\r\n"), index);
});

test("refuses a build whose ports differ from the audit", () => {
  const { root, installed, downloads, output } = fixture();
  append(installed, { Package: "giflib", Version: "5.2.2", Architecture: triplet, Status: "install ok installed" });
  assert.throws(() => stageTesseract(installed, downloads, output, root), /vcpkg also installed giflib/);
  append(installed, { Package: "giflib", Version: "5.2.2", Architecture: triplet, Status: "purge ok not-installed" });
  append(installed, { Package: "helper", Version: "2.0", Architecture: triplet, Status: "install ok installed" });
  assert.throws(() => stageTesseract(installed, downloads, output, root), /vcpkg must install helper 2\.0#1/);
  append(installed, { Package: "helper", Version: "2.0", Architecture: triplet, Status: "purge ok not-installed" });
  assert.throws(() => stageTesseract(installed, downloads, output, root), /vcpkg must install helper 2\.0#1/);
  assert.equal(existsSync(join(output, "THIRD_PARTY_NOTICES.txt")), false);
});

test("refuses a GPL or LGPL component", () => {
  const { root, installed, downloads, output } = fixture();
  const audited = readAudit(root);
  audited.components[1].license = "LGPL-2.1-or-later";
  writeFileSync(join(root, "components.json"), JSON.stringify(audited));
  assert.throws(() => stageTesseract(installed, downloads, output, root), /Helper is licensed under LGPL-2\.1-or-later/);
  audited.components[1].license = "Zlib AND LicenseRef-Synthetic";
  writeFileSync(join(root, "components.json"), JSON.stringify(audited));
  assert.throws(() => stageTesseract(installed, downloads, output, root), /Helper is licensed under Zlib AND LicenseRef-Synthetic/);
  // The same id passes once components.json defines it.
  audited.licenseRefs = { "LicenseRef-Synthetic": "Synthetic terms defined by this audit" };
  writeFileSync(join(root, "components.json"), JSON.stringify(audited));
  stageTesseract(installed, downloads, output, root);
  assert.match(readFileSync(join(output, "THIRD_PARTY_NOTICES.txt"), "utf8"), /License: Zlib AND LicenseRef-Synthetic/);
  delete audited.licenseRefs;
  audited.components[1].license = "Zlib AND";
  writeFileSync(join(root, "components.json"), JSON.stringify(audited));
  assert.throws(() => stageTesseract(installed, downloads, output, root), /cannot read the license "Zlib AND"/);
});

test("refuses a license text that differs from the audited one", () => {
  const { root, installed, downloads, output } = fixture();
  writeFileSync(join(installed, triplet, "share", "helper", "copyright"), "Changed license\n");
  assert.throws(() => stageTesseract(installed, downloads, output, root), /installed for helper differs from licenses\/helper\/copyright/);
  rmSync(join(installed, triplet, "share", "helper", "copyright"));
  assert.throws(() => stageTesseract(installed, downloads, output, root), /installed for helper differs/);
});

test("refuses a tesseract.exe that needs DLLs", () => {
  const { root, installed, downloads, output } = fixture();
  write(join(installed, triplet, "tools", "tesseract", "leptonica-1.87.0.dll"), "synthetic library");
  assert.throws(() => stageTesseract(installed, downloads, output, root), /must link statically, but leptonica-1\.87\.0\.dll/);
});

test("refuses a tesseract.exe that imports a DLL Windows does not ship", () => {
  const { root, installed, downloads, output } = fixture();
  const exe = join(installed, triplet, "tools", "tesseract", "tesseract.exe");
  writeFileSync(exe, program(["KERNEL32.dll", "VCRUNTIME140.dll"]));
  assert.throws(() => stageTesseract(installed, downloads, output, root), /imports VCRUNTIME140\.dll/);
  writeFileSync(exe, program(["KERNEL32.dll"], ["vcomp140.dll"]));
  assert.throws(() => stageTesseract(installed, downloads, output, root), /imports vcomp140\.dll/);
  assert.equal(existsSync(join(output, "tesseract.exe")), false);
});

test("refuses language data that differs from the audit or is missing", () => {
  const { root, installed, downloads, output } = fixture();
  writeFileSync(join(downloads, "data", "sample.model"), "changed model");
  assert.throws(() => stageTesseract(installed, downloads, output, root), /data\/sample\.model must match/);
  // A copy left by an earlier run must not stand in for missing data.
  writeFileSync(join(downloads, "data", "sample.model"), "synthetic model");
  stageTesseract(installed, downloads, output, root);
  rmSync(join(output, "THIRD_PARTY_NOTICES.txt"));
  rmSync(join(downloads, "data"), { recursive: true });
  assert.throws(() => stageTesseract(installed, downloads, output, root), /data\/sample\.model must match/);
  assert.equal(existsSync(join(output, "THIRD_PARTY_NOTICES.txt")), false);
});

test("refuses a missing notice", () => {
  const { root, installed, downloads, output } = fixture();
  rmSync(join(root, "licenses", "data", "LICENSE"));
  assert.throws(() => stageTesseract(installed, downloads, output, root), /Missing notice data\/LICENSE for Data/);
});

test("downloads language data only when the cache does not match", async () => {
  const { root, downloads } = fixture();
  const requests = [];
  const respond = (body, ok = true) => async (url) => {
    requests.push(url);
    return { ok, status: ok ? 200 : 404, arrayBuffer: async () => new TextEncoder().encode(body).buffer };
  };
  await fetchDownloads(downloads, root, respond("unused"));
  assert.deepEqual(requests, []);

  const cache = join(work, "cache");
  await fetchDownloads(cache, root, respond("synthetic model"));
  assert.deepEqual(requests, ["https://example.test/sample.model"]);
  assert.equal(readFileSync(join(cache, "data", "sample.model"), "utf8"), "synthetic model");

  const empty = join(work, "empty");
  await assert.rejects(fetchDownloads(empty, root, respond("tampered model")), /data\/sample\.model from .* does not match/);
  await assert.rejects(fetchDownloads(empty, root, respond("", false)), /failed with HTTP 404/);
  assert.equal(existsSync(join(empty, "data", "sample.model")), false);
});
