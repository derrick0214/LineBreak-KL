import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { readingApi } from "./server/plugin.ts";

export default defineConfig({
  plugins: [react(), readingApi()],
  build: { chunkSizeWarningLimit: 3000 },
  test: { include: ["tests/**/*.test.ts"] },
});
