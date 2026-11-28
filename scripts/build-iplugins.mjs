import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { spawnSync } from "node:child_process";
import ts from "typescript";

const root = process.cwd();
const pluginsRoot = path.join(root, "iplugins");
const outputDir = path.join(root, "www", "iplugins");
const viteBin = path.join(root, "node_modules", "vite", "bin", "vite.js");

function fail(message) {
  console.error(`build-iplugins: ${message}`);
  process.exit(1);
}

// The manifest parser is a pure TS module. Transpile it once for this script
// instead of duplicating validation rules.
const source = fs.readFileSync(
  path.join(root, "src", "lib", "iplugin", "manifest.ts"),
  "utf8",
);
const js = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;
const manifestModule = await import(
  "data:text/javascript;base64," + Buffer.from(js, "utf8").toString("base64")
);
const { buildIPluginIndex, parseIPluginManifest } = manifestModule;

if (!fs.existsSync(viteBin)) fail(`missing Vite binary: ${viteBin}`);
if (!fs.existsSync(pluginsRoot)) {
  console.log("build-iplugins: no iplugins directory, nothing to build");
  process.exit(0);
}

const manifests = [];
for (const entry of fs.readdirSync(pluginsRoot, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const manifestPath = path.join(pluginsRoot, entry.name, "iplugin.json");
  if (!fs.existsSync(manifestPath)) continue;
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  } catch (error) {
    fail(`${entry.name}/iplugin.json is not valid JSON: ${error}`);
  }
  const manifest = parseIPluginManifest(raw);
  if (!manifest) fail(`${entry.name}/iplugin.json is not a valid manifest`);
  if (manifest.id !== entry.name) {
    fail(`${entry.name}/iplugin.json id is "${manifest.id}"`);
  }
  if (manifests.some((item) => item.id === manifest.id)) {
    fail(`duplicate iplugin id "${manifest.id}"`);
  }
  manifests.push(manifest);
}

fs.mkdirSync(outputDir, { recursive: true });

for (const manifest of manifests) {
  const config = path.join(pluginsRoot, manifest.id, "vite.config.ts");
  if (!fs.existsSync(config)) fail(`missing ${manifest.id}/vite.config.ts`);
  const result = spawnSync(
    process.execPath,
    [viteBin, "build", "--config", config],
    { cwd: root, stdio: "inherit" },
  );
  if (result.status !== 0) fail(`vite build failed for ${manifest.id}`);

  const htmlPath = path.join(outputDir, `${manifest.id}.html`);
  if (!fs.existsSync(htmlPath)) fail(`missing output ${htmlPath}`);
  const html = fs.readFileSync(htmlPath, "utf8");
  if (/<script[^>]*\bsrc=/i.test(html)) {
    fail(`${manifest.id}.html still references an external script`);
  }
  for (const tag of html.match(/<link[^>]*>/gi) ?? []) {
    if (!/rel=["']stylesheet["']/i.test(tag)) continue;
    if (!/href=["']https:\/\//i.test(tag)) {
      fail(`${manifest.id}.html still references an external stylesheet`);
    }
  }
  if (/<link[^>]*\brel=["']modulepreload["'][^>]*>/i.test(html)) {
    fail(`${manifest.id}.html still contains a modulepreload link`);
  }
  const gzip = zlib.gzipSync(Buffer.from(html, "utf8")).length;
  console.log(
    `${manifest.id}: ${(Buffer.byteLength(html) / 1024).toFixed(2)} kB ` +
      `(gzip ${(gzip / 1024).toFixed(2)} kB)`,
  );
}

const index = buildIPluginIndex(manifests);
fs.writeFileSync(
  path.join(outputDir, "index.json"),
  `${JSON.stringify(index, null, 2)}\n`,
);

const keep = new Set(manifests.map((manifest) => `${manifest.id}.html`));
for (const name of fs.readdirSync(outputDir)) {
  if (!name.endsWith(".html") || keep.has(name)) continue;
  fs.rmSync(path.join(outputDir, name));
  console.log(`removed stale ${name}`);
}

console.log(`build-iplugins: ${manifests.length} plugin(s), index written`);
