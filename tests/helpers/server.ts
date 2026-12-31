/** Starts the built app for one test file, with its own temporary data and backup folders. */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT } from "./samples";

export const API_ENABLED = process.env.TRACKSPEND_API_TESTS === "1";
export const SKIP_NOTE = "API tests skipped: build the app, then run with TRACKSPEND_API_TESTS=1";
if (!API_ENABLED) console.log(SKIP_NOTE);

export interface Server {
  port: number;
  url: string;
  dataDir: string;
  stop(): Promise<void>;
}

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const s = createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });

export async function startServer(): Promise<Server> {
  if (!existsSync(join(ROOT, ".next", "BUILD_ID"))) throw new Error("No production build: run `next build` first");
  const base = mkdtempSync(join(tmpdir(), "trackspend-test-"));
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  let log = "";
  // Its own process group, so stop() ends exactly what was started here, children included.
  const child: ChildProcess = spawn(
    process.execPath,
    [join(ROOT, "node_modules/next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(port)],
    {
      cwd: ROOT,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        NODE_ENV: "production",
        NEXT_TELEMETRY_DISABLED: "1",
        TRACKSPEND_DATA_DIR: join(base, "data"),
        TRACKSPEND_BACKUP_DIR: join(base, "backups"),
      },
    },
  );
  child.stdout?.on("data", (d) => (log += d));
  child.stderr?.on("data", (d) => (log += d));

  const stop = async () => {
    if (child.exitCode === null && child.signalCode === null && child.pid) {
      const gone = new Promise((r) => child.once("exit", r));
      process.kill(-child.pid, "SIGTERM");
      await Promise.race([gone, new Promise((r) => setTimeout(r, 5000).unref())]);
      if (child.exitCode === null && child.signalCode === null) process.kill(-child.pid, "SIGKILL");
    }
    rmSync(base, { recursive: true, force: true });
  };

  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline && child.exitCode === null) {
    try {
      if ((await fetch(`${url}/api/health`)).ok) return { port, url, dataDir: join(base, "data"), stop };
    } catch {
      /* not listening yet */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  await stop();
  throw new Error(`Server did not start:\n${log.slice(-2000)}`);
}
