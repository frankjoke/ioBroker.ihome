import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

const id = process.argv[2];
if (!id) {
  console.error("usage: npm run dev:iplugin -- <id>   (e.g. settings)");
  process.exit(1);
}
const dir = path.join("iplugins", id);
if (!fs.existsSync(path.join(dir, "package.json"))) {
  console.error(
    `iplugins/${id} is not a workspace package (missing package.json)`,
  );
  process.exit(1);
}

// Vite prints the URL; append the broker query for a standalone dev session.
console.log(
  `iPlugin dev: ${id}. Open the printed URL with ` +
    `?namespace=ihome.0&socket=<broker socket>&webBase=<broker web base>`,
);
const child = spawn(`npm run dev --workspace iplugins/${id}`, {
  stdio: "inherit",
  shell: true,
});
child.on("exit", (code) => process.exit(code ?? 0));
