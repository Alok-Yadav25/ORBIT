import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const scriptDir = path.dirname(new URL(import.meta.url).pathname);
const repoRoot = path.resolve(scriptDir, "..");
const webPublicDir = path.join(repoRoot, "apps", "web", "public");
const targetCesiumDir = path.join(webPublicDir, "cesium");

let cesiumPkgPath;
try {
  cesiumPkgPath = require.resolve("cesium/package.json", {
    paths: [path.join(repoRoot, "apps", "web"), repoRoot],
  });
} catch {
  console.warn("[prepare_cesium_assets] cesium package not found yet; skipping copy.");
  process.exit(0);
}

const cesiumBuildDir = path.join(path.dirname(cesiumPkgPath), "Build", "Cesium");
if (!fs.existsSync(cesiumBuildDir)) {
  console.warn("[prepare_cesium_assets] Cesium Build/Cesium directory not found.");
  process.exit(0);
}

const folders = ["Workers", "ThirdParty", "Assets", "Widgets"];
fs.mkdirSync(targetCesiumDir, { recursive: true });

for (const folder of folders) {
  const src = path.join(cesiumBuildDir, folder);
  const dst = path.join(targetCesiumDir, folder);
  if (fs.existsSync(src)) {
    fs.cpSync(src, dst, { recursive: true, force: true });
  }
}

// Ensure Natural Earth II tiles are readable and copy a fallback Earth equirectangular texture if present
const texturesDir = path.join(webPublicDir, "textures");
fs.mkdirSync(texturesDir, { recursive: true });

console.log("[prepare_cesium_assets] Cesium static assets synced to apps/web/public/cesium");
