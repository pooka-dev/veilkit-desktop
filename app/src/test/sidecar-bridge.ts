import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";

// Vitest runs from app/; jsdom replaces import.meta.url with a page URL.
const PYTHON = resolve(process.cwd(), "../sidecar/.venv/bin/python");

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
      env: { PATH: "/usr/bin:/bin" },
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

  async restart({ withoutDictionary = this.withoutDictionary } = {}) {
    const exited = once(this.child, "exit");
    this.child.kill();
    await exited;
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

  stop() {
    this.child.kill();
    rmSync(this.directory, { recursive: true, force: true });
  }
}
