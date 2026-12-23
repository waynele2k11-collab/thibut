#!/usr/bin/env node
/**
 * Claude Code PostToolUse hook: lints the one TypeScript file just edited, so mistakes surface
 * at once instead of at the end of a stage. Fast feedback only, not a security control (the
 * rules that protect secrets and the database are in .claude/settings.json "permissions").
 *
 * Reads the hook event (JSON) from stdin. Exit 0: nothing to say. Exit 2: lint problems, which
 * Claude Code shows back to the agent (stderr). Any error of the hook itself exits 0 so a broken
 * hook never blocks work.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

function main() {
  let event;
  try {
    event = JSON.parse(readFileSync(0, "utf8") || "{}");
  } catch {
    return 0;
  }
  const filePath = event?.tool_input?.file_path;
  if (typeof filePath !== "string" || !/\.(ts|tsx|mts)$/.test(filePath)) return 0;

  const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const relative = path.relative(root, path.resolve(root, filePath));
  if (relative.startsWith("..") || !/^(src|tests|e2e|scripts)[\\/]/.test(relative)) return 0;
  if (!existsSync(path.join(root, relative))) return 0;

  const eslint = path.join(root, "node_modules", ".bin", "eslint");
  if (!existsSync(eslint)) return 0;

  const result = spawnSync(eslint, ["--max-warnings=0", relative], {
    cwd: root,
    encoding: "utf8",
    timeout: 50_000,
  });
  if (result.error || result.status === 0) return 0;

  process.stderr.write(
    `ESLint found problems in ${relative}. Fix them before going on:\n${result.stdout || ""}${result.stderr || ""}`
  );
  return 2;
}

process.exit(main());
