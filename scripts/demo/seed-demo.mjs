#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(here, "seed-demo.ts");
const result = spawnSync(process.execPath, ["--import", "tsx", script], {
  stdio: "inherit",
  env: process.env,
});
process.exit(result.status ?? 1);
