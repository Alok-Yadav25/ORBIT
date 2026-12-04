import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    include: ["tests/unit/**/*.test.{ts,tsx}"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@orbit/contracts": path.resolve(__dirname, "../../packages/contracts/src/index.ts"),
      "@orbit/design-tokens": path.resolve(__dirname, "../../packages/design-tokens/src/index.ts"),
    },
  },
});
