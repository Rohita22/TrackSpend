// Runs Next.js bound to 127.0.0.1 with its telemetry switched off, on every platform.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const [command = "dev", ...rest] = process.argv.slice(2);
const args = [fileURLToPath(new URL("../node_modules/next/dist/bin/next", import.meta.url)), command, ...rest];
if (command !== "build") args.push("-H", "127.0.0.1");
const child = spawn(process.execPath, args, {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" },
});
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => child.kill(signal));
child.on("exit", (code) => process.exit(code ?? 1));
