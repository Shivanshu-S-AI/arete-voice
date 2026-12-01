import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..");
const mobileDir = path.join(repoRoot, "apps", "mobile");
const outputDir = path.join(repoRoot, "apps", "web", "public", "student");

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const result = {};
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

function buildExpoEnv() {
  const localWebEnv = parseEnvFile(path.join(repoRoot, "apps", "web", ".env.local"));
  const merged = { ...localWebEnv, ...process.env };

  const mappings = [
    ["EXPO_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL"],
    ["EXPO_PUBLIC_SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_ANON_KEY"],
    ["EXPO_PUBLIC_AI_API_URL", "NEXT_PUBLIC_AI_API_URL"],
    ["EXPO_PUBLIC_APP_ENV", "NEXT_PUBLIC_APP_ENV"],
  ];

  for (const [expoKey, nextKey] of mappings) {
    if (!merged[expoKey] && merged[nextKey]) {
      merged[expoKey] = merged[nextKey];
    }
  }
  if (!merged.CI) {
    merged.CI = "1";
  }
  return merged;
}

if (process.argv.includes("--if-missing") && fs.existsSync(path.join(outputDir, "index.html"))) {
  process.exit(0);
}

fs.rmSync(outputDir, { recursive: true, force: true });
fs.mkdirSync(outputDir, { recursive: true });

const hasExpoInstalled =
  fs.existsSync(path.join(repoRoot, "node_modules", "expo", "package.json")) ||
  fs.existsSync(path.join(mobileDir, "node_modules", "expo", "package.json"));

if (!hasExpoInstalled) {
  console.log("[build_student_web] Installing workspace dependencies at repo root...");
  execFileSync("npm", ["install", "--no-audit", "--no-fund"], {
    cwd: repoRoot,
    stdio: "inherit",
  });
}

console.log("[build_student_web] Building @arete/shared...");
execFileSync("npm", ["--workspace", "@arete/shared", "run", "build"], {
  cwd: repoRoot,
  stdio: "inherit",
});

console.log(`[build_student_web] Exporting Expo Web to ${outputDir}...`);
execFileSync(
  "npx",
  ["expo", "export", "--platform", "web", "--output-dir", outputDir, "--clear"],
  {
    cwd: mobileDir,
    env: buildExpoEnv(),
    stdio: "inherit",
  }
);

console.log("[build_student_web] Done.");
