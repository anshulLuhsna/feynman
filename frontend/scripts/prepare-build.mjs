import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const apiDir = path.join(root, "app", "api");
const stashDir = path.join(root, ".api-stash");
const onVercel = Boolean(process.env.VERCEL);
const command = process.argv[2] || "prepare";

function move(from, to) {
  fs.rmSync(to, { recursive: true, force: true });
  fs.renameSync(from, to);
}

if (command === "restore") {
  if (!fs.existsSync(apiDir) && fs.existsSync(stashDir)) move(stashDir, apiDir);
  process.exit(0);
}

if (onVercel) {
  if (!fs.existsSync(apiDir) && fs.existsSync(stashDir)) move(stashDir, apiDir);
} else if (fs.existsSync(apiDir)) {
  move(apiDir, stashDir);
}
