import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const baseByMode: Record<string, string> = {
  "github-pages": "/HexBoard/",
  "github-pages-main": "/HexBoard/",
  "github-pages-development": "/HexBoard/development/"
};

export default defineConfig(({ mode }) => ({
  base: baseByMode[mode] ?? "/",
  plugins: [react()],
  test: {
    environment: "node",
    setupFiles: "src/testSetup.ts",
    // The sampler tests prepare real sounds, which takes a slow computer a while.
    testTimeout: 30_000,
    include: ["src/**/*.test.{ts,tsx,js}"]
  }
}));
