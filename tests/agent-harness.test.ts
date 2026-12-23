/**
 * The Claude Code set-up of this repository (CLAUDE.md, .claude/agents, .claude/skills,
 * .claude/settings.json). Plan TB-MIGRATION-PLAN-2026-12, Wave 0a, revision R9: the rules
 * agents read must not drift from the code. When this fails, a file the agents are pointed at
 * was moved or renamed: fix the reference, do not delete the check.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const exists = (rel: string) => fs.existsSync(path.join(ROOT, rel));

function frontmatter(source: string): Record<string, string> {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(source);
  assert.ok(match, "the file starts with a --- front matter block ---");
  const fields: Record<string, string> = {};
  for (const line of match[1]!.split("\n")) {
    const at = line.indexOf(":");
    if (at > 0) fields[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  return fields;
}

const AGENT_DIR = ".claude/agents";
const SKILL_DIR = ".claude/skills";
const agentFiles = fs.readdirSync(path.join(ROOT, AGENT_DIR)).filter((f) => f.endsWith(".md")).sort();
const skillNames = fs
  .readdirSync(path.join(ROOT, SKILL_DIR), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();

test("the four agents exist, each with a name matching its file, a description, tools and a model", () => {
  assert.deepEqual(agentFiles, [
    "thibut-auditor.md",
    "thibut-developer.md",
    "thibut-release-guard.md",
    "thibut-tester.md",
  ]);
  for (const file of agentFiles) {
    const fields = frontmatter(read(`${AGENT_DIR}/${file}`));
    assert.equal(fields.name, file.replace(/\.md$/, ""), file);
    assert.ok((fields.description ?? "").length > 40, `${file}: a real description`);
    assert.ok(fields.tools, `${file}: tools listed`);
    assert.match(fields.model ?? "", /^(sonnet|opus|haiku|inherit)$/, `${file}: model`);
  }
});

test("the auditor and the release guard cannot write: no Write, Edit or MultiEdit tool", () => {
  for (const file of ["thibut-auditor.md", "thibut-release-guard.md"]) {
    const tools = frontmatter(read(`${AGENT_DIR}/${file}`)).tools!.split(",").map((t) => t.trim());
    for (const writing of ["Write", "Edit", "MultiEdit", "NotebookEdit"]) {
      assert.equal(tools.includes(writing), false, `${file} must not have ${writing}`);
    }
  }
});

test("the five core skills exist, each with a name matching its folder and a description", () => {
  assert.deepEqual(skillNames, [
    "thibut-additive-migrations",
    "thibut-artist-rights-no-ai",
    "thibut-auth-and-route-classification",
    "thibut-bilingual-editorial-ui",
    "thibut-money-ledger-payments",
  ]);
  for (const name of skillNames) {
    const fields = frontmatter(read(`${SKILL_DIR}/${name}/SKILL.md`));
    assert.equal(fields.name, name);
    assert.ok((fields.description ?? "").length > 40, `${name}: a real description`);
  }
  // Every skill the developer agent is told to load is one that exists.
  const developer = read(`${AGENT_DIR}/thibut-developer.md`);
  for (const named of developer.match(/`(thibut-[a-z-]+)`/g) ?? []) {
    assert.ok(skillNames.includes(named.slice(1, -1)), `the developer names a missing skill: ${named}`);
  }
});

test("every repository path the agents are pointed at exists", () => {
  const sources = [
    "CLAUDE.md",
    ".agents/rules/tibut.md",
    ...agentFiles.map((f) => `${AGENT_DIR}/${f}`),
    ...skillNames.map((n) => `${SKILL_DIR}/${n}/SKILL.md`),
  ];
  const PATH = /`((?:src|tests|docs|prisma|scripts|e2e|\.claude)\/[^`\s]+|[A-Z_]+\.md)`/g;
  const missing: string[] = [];
  for (const source of sources) {
    for (const match of read(source).matchAll(PATH)) {
      const ref = match[1]!;
      // Patterns written for a reader, not a file: <placeholder>, *glob, 00NN numbering.
      if (/[<>*]|00NN/.test(ref)) continue;
      if (!exists(ref.replace(/\/$/, ""))) missing.push(`${source}: ${ref}`);
    }
  }
  assert.deepEqual(missing, []);
});

test("settings: secrets cannot be read, force-push and reset are refused, data-writing commands ask first", () => {
  const settings = JSON.parse(read(".claude/settings.json")) as {
    permissions: { allow: string[]; ask: string[]; deny: string[] };
    hooks: { PostToolUse: { hooks: { command: string }[] }[] };
  };
  const { allow, ask, deny } = settings.permissions;
  for (const rule of ["Read(./.env)", "Read(./.env.local)", "Read(./.env.neon)", "Bash(git push --force:*)", "Bash(npx prisma migrate reset:*)"]) {
    assert.ok(deny.includes(rule), `deny ${rule}`);
  }
  for (const rule of ["Bash(git push:*)", "Bash(node --env-file=.env.local:*)", "Bash(npx prisma migrate:*)", "Bash(npx prisma db:*)"]) {
    assert.ok(ask.includes(rule), `ask before ${rule}`);
  }
  // Nothing that writes data or pushes is allowed without asking.
  assert.equal(allow.some((rule) => /push|prisma|env-file|seed|migrate/.test(rule)), false);
  // The hook script it runs is in the repository.
  const command = settings.hooks.PostToolUse[0]!.hooks[0]!.command;
  assert.match(command, /\.claude\/hooks\/lint-edited-file\.mjs/);
  assert.ok(exists(".claude/hooks/lint-edited-file.mjs"));
});

test("CLAUDE.md is the one rule file: it keeps the Next.js notice, stays short, and .agents points to it", () => {
  const claude = read("CLAUDE.md");
  assert.ok(claude.startsWith("@AGENTS.md\n"), "CLAUDE.md imports AGENTS.md first (the Next.js 16 notice)");
  assert.ok(claude.split("\n").length <= 150, "CLAUDE.md stays under 150 lines");
  assert.match(read(".agents/rules/tibut.md"), /CLAUDE\.md/);
  // Personal Claude settings are never committed.
  assert.match(read(".gitignore"), /^\.claude\/settings\.local\.json$/m);
});
