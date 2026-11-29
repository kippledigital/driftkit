#!/usr/bin/env node
/**
 * driftkit audit [path]
 *
 * Finds every hand-written spring and tween in a codebase, measures how each
 * one feels, and says which motion token it should become.
 */

import { createRequire } from "node:module";
import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { listFiles, extractFile } from "./audit/extract.mjs";
import { analyze, loadTokens, findTokensFile, DEFAULT_TOKENS } from "./audit/analyze.mjs";
import { toText, toMarkdown, summary } from "./audit/report.mjs";

const HELP = `driftkit audit [path] [options]

Find hand-written springs and tweens, measure how each one feels, and match
it to the motion token it should use.

Options
  --tokens <file>    Motion tokens file (default: found automatically, or DriftKit's)
  --ignore <text>    Skip paths containing this text (repeatable)
  --md               Markdown report, e.g. for a PR comment
  --json             Machine-readable output
  --all              List every config, not just the top 12
  --fail-on-literal  Exit with code 1 if any hand-written spring is found (for CI)
  --no-color         Plain text
  -h, --help         This help`;

function parseArgs(argv) {
  const opts = { path: ".", ignore: [], tokens: null, format: "text", all: false, failOnLiteral: false, color: process.stdout.isTTY && !process.env.NO_COLOR };
  const args = [...argv];
  if (args[0] === "audit") args.shift();
  while (args.length) {
    const a = args.shift();
    if (a === "-h" || a === "--help") opts.help = true;
    else if (a === "--tokens") opts.tokens = args.shift();
    else if (a === "--ignore") opts.ignore.push(args.shift());
    else if (a === "--md") opts.format = "md";
    else if (a === "--json") opts.format = "json";
    else if (a === "--all") opts.all = true;
    else if (a === "--fail-on-literal") opts.failOnLiteral = true;
    else if (a === "--no-color") opts.color = false;
    else if (a.startsWith("-")) throw new Error(`Unknown option ${a}. Run with --help.`);
    else opts.path = a;
  }
  return opts;
}

/**
 * Load TypeScript from where driftkit is installed, never from the folder
 * being audited. TypeScript is a peer dependency, so in a normal install this
 * is still the project's own copy; but resolving from the audited path would
 * run whatever `typescript` package that folder contains, and auditing a
 * checkout you don't trust must not execute its code.
 */
function loadTypeScript() {
  try {
    return createRequire(import.meta.url)("typescript");
  } catch {
    throw new Error("driftkit audit needs the `typescript` package. Install it with: npm i -D typescript");
  }
}

export function run(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  if (opts.help) {
    console.log(HELP);
    return 0;
  }
  const root = resolve(opts.path);
  if (!existsSync(root)) throw new Error(`No such path: ${opts.path}`);
  const ts = loadTypeScript();

  const files = listFiles(root, opts.ignore);
  const tokensFile = opts.tokens ? resolve(opts.tokens) : findTokensFile(files);
  if (opts.tokens && !statSync(tokensFile).isFile()) throw new Error(`--tokens must be a file: ${opts.tokens}`);
  const tokens = (tokensFile && loadTokens(ts, tokensFile, root)) || DEFAULT_TOKENS;
  const found = files.flatMap((f) => extractFile(ts, f, root));
  const audit = analyze(found, tokens);

  if (opts.format === "json") {
    console.log(JSON.stringify({ files: files.length, summary: summary(audit), ...audit }, (k, v) => (v instanceof Set ? [...v] : v), 2));
  } else if (opts.format === "md") {
    console.log(toMarkdown(audit, { files: files.length, all: opts.all || true }));
  } else {
    console.log(toText(audit, { files: files.length, color: opts.color, all: opts.all }));
  }
  return opts.failOnLiteral && audit.springs.uses > 0 ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("driftkit")) {
  try {
    process.exitCode = run();
  } catch (err) {
    console.error(`driftkit: ${err.message}`);
    process.exitCode = 2;
  }
}
