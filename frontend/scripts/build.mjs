import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, stdio: "inherit", env: process.env });
  if (result.status) process.exit(result.status ?? 1);
}

run("node", ["scripts/prepare-build.mjs"]);
const build = spawnSync("npx", ["next", "build"], { cwd: root, stdio: "inherit", env: process.env });
run("node", ["scripts/prepare-build.mjs", "restore"]);
process.exit(build.status ?? 1);
