import { execSync } from "node:child_process";

/** Recreate the test database from the dev (SQLite) schema before the run. */
export default function setup() {
  execSync("npx prisma db push --force-reset --skip-generate", {
    env: { ...process.env, DATABASE_URL: "file:./test.db" },
    stdio: "pipe",
  });
}
