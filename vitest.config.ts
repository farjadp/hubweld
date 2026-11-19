import { defineConfig } from "vitest/config";
import path from "node:path";

// Tests run against a throwaway SQLite database (prisma/test.db), reset once
// per run by tests/global-setup.ts. Files run one at a time because they share it.
export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    globalSetup: "./tests/global-setup.ts",
    env: { DATABASE_URL: "file:./test.db", NODE_ENV: "test" },
    fileParallelism: false,
  },
});
