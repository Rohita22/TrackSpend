// Started by start.command and start.bat. Installs, builds and starts Trackspend, then opens the browser.
// Uses only Node's own modules, because node_modules may not exist yet.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
process.chdir(root);
const DEFAULT_PORT = 4310;
const windows = process.platform === "win32";
const env = { ...process.env, NEXT_TELEMETRY_DISABLED: "1" };
const runtime = path.join(root, ".runtime");
const installStamp = path.join(root, "node_modules", ".trackspend-install");
const buildStamp = path.join(root, ".next", ".trackspend-build");

const read = (file) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "");
const fail = (message) => {
  console.error(`\n${message}\n`);
  process.exit(1);
};

function hashOf(paths) {
  const hash = createHash("sha256");
  const visit = (p) => {
    if (!fs.existsSync(p)) return;
    if (fs.statSync(p).isDirectory()) {
      for (const name of fs.readdirSync(p).sort()) if (name !== ".DS_Store") visit(path.join(p, name));
    } else {
      hash.update(path.relative(root, p).replaceAll("\\", "/")).update("\0").update(fs.readFileSync(p)).update("\0");
    }
  };
  paths.forEach((p) => visit(path.join(root, p)));
  return hash.digest("hex");
}

function install() {
  // better-sqlite3 is native, so packages from another system or Node version must not be reused.
  const wanted = `${process.platform}-${process.arch}-${process.versions.modules}-${hashOf(["package-lock.json"])}`;
  if (read(installStamp) === wanted) return;
  console.log("Installing packages. This needs the internet and takes a minute or two...");
  // A shell is needed to run npm on Windows. The arguments are fixed text, so nothing needs quoting.
  const result = spawnSync("npm ci --no-audit --no-fund", { cwd: root, env, stdio: "inherit", shell: true });
  if (result.status !== 0) fail("Installing packages failed. Check your internet connection, then start again.");
  fs.writeFileSync(installStamp, wanted);
}

const wantedBuild = () =>
  `${read(installStamp)}-${hashOf(["src", "public", "next.config.ts", "postcss.config.mjs", "tsconfig.json", "package.json"])}`;

function build() {
  const wanted = wantedBuild();
  if (read(buildStamp) === wanted && fs.existsSync(path.join(root, ".next", "BUILD_ID"))) return;
  console.log("Preparing the app...");
  const result = spawnSync(process.execPath, [path.join(root, "scripts", "next.mjs"), "build"], { cwd: root, env, stdio: "inherit" });
  if (result.status !== 0) fail("Building the app failed. The messages above say why.");
  fs.writeFileSync(buildStamp, wanted);
}

const isFree = (port) =>
  new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.listen(port, "127.0.0.1", () => server.close(() => resolve(true)));
  });

async function isTrackspend(port) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(2000) });
    return (await response.json()).app === "trackspend";
  } catch {
    return false;
  }
}

/** The process that answers on a port, found through the system. Null when it cannot be told. */
function processOn(port) {
  try {
    const out = windows
      ? execFileSync("netstat", ["-ano", "-p", "TCP"], { encoding: "utf8" }).split(/\r?\n/)
        .map((l) => l.trim().split(/\s+/)).find((c) => c[1] === `127.0.0.1:${port}` && c[4] !== "0" && c[2]?.endsWith(":0"))?.[4]
      : execFileSync("lsof", ["-tnP", `-iTCP:${port}`, "-sTCP:LISTEN"], { encoding: "utf8" }).trim().split("\n")[0];
    return Number(out) || null;
  } catch {
    return null;
  }
}

/** Stops an older copy of this app. What is saved is in the database already. */
async function stopOld(port) {
  const pid = processOn(port);
  if (pid) {
    try { process.kill(pid); } catch { /* it has just ended */ }
    for (let i = 0; i < 40; i++) {
      // Its own window removes the port file when it ends, so wait for that too.
      if (!(await isTrackspend(port)) && !fs.existsSync(portFile)) return true;
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  return !(await isTrackspend(port));
}

function openBrowser(url) {
  if (process.env.TRACKSPEND_NO_BROWSER) return;
  const [command, args] = windows
    ? ["cmd", ["/c", "start", "", url]]
    : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  spawn(command, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref();
}

fs.mkdirSync(runtime, { recursive: true });
const portFile = path.join(runtime, "port");
const lastPort = Number(read(portFile));
if (lastPort && (await isTrackspend(lastPort))) {
  if (read(buildStamp) === wantedBuild()) {
    const url = `http://127.0.0.1:${lastPort}`;
    console.log(`Trackspend is already running at ${url}`);
    openBrowser(url);
    process.exit(0);
  }
  console.log("There is a newer version. Stopping the old one...");
  if (!(await stopOld(lastPort))) fail("The old version is still running. Close its window, then start again.");
}

install();
build();

let port = DEFAULT_PORT;
while (!(await isFree(port))) {
  if (++port > DEFAULT_PORT + 100) fail("Could not find a free port.");
}
const url = `http://127.0.0.1:${port}`;
const server = spawn(
  process.execPath,
  [path.join(root, "node_modules", "next", "dist", "bin", "next"), "start", "-H", "127.0.0.1", "-p", String(port)],
  { cwd: root, env, stdio: "inherit" },
);
fs.writeFileSync(portFile, String(port));
let stopping = false;
const stop = () => {
  stopping = true;
  server.kill();
};
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, stop);
server.on("exit", (code) => {
  fs.rmSync(portFile, { force: true });
  process.exit(stopping ? 0 : (code ?? 1));
});

const deadline = Date.now() + 60_000;
while (!(await isTrackspend(port))) {
  if (Date.now() > deadline) {
    stop();
    fail("The app did not start within a minute. The messages above may say why.");
  }
  await new Promise((r) => setTimeout(r, 250));
}
console.log(`\nTrackspend is running at ${url}\nKeep this window open while you use it. Close it to stop.\n`);
openBrowser(url);
