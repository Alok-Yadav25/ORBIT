import { defineConfig } from "@playwright/test";
import { existsSync, mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const root = path.resolve(__dirname, "../..");
const tempDir = mkdtempSync(path.join(os.tmpdir(), "orbit-e2e-"));
const dbUrl = `sqlite:///${path.join(tempDir, "orbit.db")}`;
const localPython = path.join(root, ".venv/bin/python");
const python = process.env.ORBIT_TEST_PYTHON || (existsSync(localPython) ? localPython : "python");

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 240_000,
  workers: 1,
  webServer: process.env.PLAYWRIGHT_BASE_URL ? undefined : [
    {
      command: `"${python}" scripts/prepare_e2e_db.py && "${python}" -m uvicorn app.main:app --app-dir services/api --host 127.0.0.1 --port 8000`,
      cwd: root,
      url: "http://127.0.0.1:8000/api/v1/ready",
      timeout: 60_000,
      reuseExistingServer: false,
      env: {
        APP_ENV: "test", DATABASE_URL: dbUrl, ORBIT_E2E_DATABASE: dbUrl,
        ORBITAL_DATA_CACHE_DIR: path.join(tempDir, "cache"),
        GROQ_ENABLED: "false", GROQ_API_KEY: "", ORBIT_ADMIN_TOKEN: "",
        CORS_ORIGINS: "http://127.0.0.1:3000,http://localhost:3000",
      },
    },
    {
      command: "pnpm run build && pnpm run start --hostname 127.0.0.1",
      url: "http://127.0.0.1:3000",
      timeout: 180_000,
      reuseExistingServer: false,
      env: { NEXT_PUBLIC_API_URL: "http://127.0.0.1:8000" },
    },
  ],
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3000",
    headless: true,
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { browserName: "chromium" },
    },
  ],
});
