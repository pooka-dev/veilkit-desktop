import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";

const WINDOWS = process.platform === "win32";
// Vitest runs from app/; jsdom replaces import.meta.url with a page URL.
const PYTHON = resolve(process.cwd(), WINDOWS ? "../sidecar/.venv/Scripts/python.exe" : "../sidecar/.venv/bin/python");
// The variables the Rust shell passes to the sidecar (src-tauri/src/sidecar.rs).
// On Windows, Node also adds the system variables that libuv requires.
const ENVIRONMENT = WINDOWS
  ? Object.fromEntries(
      ["SystemRoot", "ProgramFiles", "ProgramW6432", "TEMP", "TMP"].flatMap((name) =>
        process.env[name] === undefined ? [] : [[name, process.env[name]]],
      ),
    )
  : { PATH: "/usr/bin:/bin" };

type Pending = { resolve: (value: unknown) => void; reject: (error: unknown) => void };

/**
 * Runs the real sidecar the way the Rust shell does, so screen tests exercise veilkit itself.
 * Mirrors the shell's method allowlist; only the WebView transport is replaced.
 */
export class SidecarBridge {
  readonly store: string;
  private readonly directory: string;
  private readonly key = randomBytes(32).toString("base64");
  private child: ChildProcessWithoutNullStreams;
  private readonly pending = new Map<number, Pending>();
  private nextId = 1;

  private constructor(private withoutDictionary: boolean) {
    if (!existsSync(PYTHON)) throw new Error("Run `uv sync --project sidecar` before the screen tests.");
    this.directory = mkdtempSync(join(tmpdir(), "veilkit-screen-"));
    this.store = join(this.directory, "keysets.sqlite3");
    this.child = this.spawn();
  }

  private spawn() {
    // Keep the same sidecar entry point while simulating an installation missing the optional module.
    const entry = this.withoutDictionary
      ? ["-c", "import runpy, sys; sys.modules['ahocorasick'] = None; runpy.run_module('veilkit_sidecar', run_name='__main__')"]
      : ["-m", "veilkit_sidecar"];
    const child = spawn(PYTHON, ["-I", "-X", "utf8", ...entry], {
      cwd: this.directory,
      env: ENVIRONMENT,
      windowsHide: true,
    });
    createInterface({ input: child.stdout }).on("line", (line) => {
      const message = JSON.parse(line) as { id: number; result?: unknown; error?: { message: string; data: { name: string } } };
      const waiter = this.pending.get(message.id);
      this.pending.delete(message.id);
      if (message.error) waiter?.reject({ code: message.error.data.name, message: message.error.message });
      else waiter?.resolve(message.result);
    });
    return child;
  }

  static async start({ withoutDictionary = false } = {}): Promise<SidecarBridge> {
    const bridge = new SidecarBridge(withoutDictionary);
    await bridge.init();
    return bridge;
  }

  private async init() {
    await this.send("init", { key: this.key, store: this.store });
  }

  private async halt() {
    // On Windows the venv launcher exits before the interpreter it started; "close" waits for the pipes they share.
    const closed = this.child.exitCode === null && this.child.signalCode === null ? once(this.child, "close") : undefined;
    this.child.kill();
    await closed;
  }

  async restart({ withoutDictionary = this.withoutDictionary } = {}) {
    await this.halt();
    this.withoutDictionary = withoutDictionary;
    this.child = this.spawn();
    await this.init();
  }

  send(method: string, params: unknown): Promise<unknown> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  }

  rpc(method: string, params: unknown): Promise<unknown> {
    if (!["capabilities", "detect", "mask_text", "restore_text"].includes(method)) {
      return Promise.reject({ code: "METHOD_NOT_ALLOWED", message: "" });
    }
    return this.send(method, params);
  }

  storeBytes(): string {
    return readFileSync(this.store).toString("base64");
  }

  async stop() {
    await this.halt();
    // Windows can keep the exited interpreter's working directory locked for a moment.
    // rmSync fails on that at once in Node 24; the promise version applies maxRetries.
    await rm(this.directory, { recursive: true, force: true, maxRetries: WINDOWS ? 10 : 0, retryDelay: 100 });
  }
}
