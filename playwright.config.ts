import { defineConfig } from "@playwright/test";

/** Uses the Edge that comes with Windows, so no browser download */
export default defineConfig({
  testDir: "e2e",
  use: { baseURL: "http://localhost:5173", channel: "msedge", viewport: { width: 1920, height: 1080 } },
  webServer: { command: "npm run dev -- --port 5173 --strictPort", url: "http://localhost:5173", reuseExistingServer: true },
});
