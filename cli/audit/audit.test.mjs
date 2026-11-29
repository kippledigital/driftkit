import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync, existsSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { feel, feelDistance, fromDurationBounce } from "./physics.mjs";
import { listFiles, extractFile } from "./extract.mjs";
import { analyze, loadTokens, DEFAULT_TOKENS } from "./analyze.mjs";
import { run } from "../driftkit.mjs";
import { toText, toMarkdown } from "./report.mjs";

const ts = createRequire(import.meta.url)("typescript");

function project(files) {
  const root = mkdtempSync(join(tmpdir(), "dk-audit-"));
  for (const [name, body] of Object.entries(files)) {
    const full = join(root, name);
    mkdirSync(join(full, ".."), { recursive: true });
    writeFileSync(full, body);
  }
  return root;
}

const auditOf = (root, tokens = DEFAULT_TOKENS) =>
  analyze(listFiles(root).flatMap((f) => extractFile(ts, f, root)), tokens);

// ---- physics ----------------------------------------------------------------

test("critically damped springs don't overshoot; light damping does", () => {
  assert.equal(feel({ stiffness: 400, damping: 40, mass: 1 }).overshoot, 0);
  const jelly = feel({ stiffness: 180, damping: 9.5, mass: 1 });
  assert.ok(jelly.overshoot > 0.25 && jelly.overshoot < 0.35, `wobbly overshoot ${jelly.overshoot}`);
});

test("stiffer springs settle sooner", () => {
  const soft = feel({ stiffness: 120, damping: 22, mass: 1 }).settleMs;
  const stiff = feel({ stiffness: 600, damping: 49, mass: 1 }).settleMs;
  assert.ok(stiff < soft, `${stiff} should be < ${soft}`);
});

test("near-identical configs feel the same; different personalities don't", () => {
  const smooth = feel({ stiffness: 320, damping: 31, mass: 1 });
  assert.ok(feelDistance(smooth, feel({ stiffness: 300, damping: 30, mass: 1 })) < 1);
  assert.ok(feelDistance(smooth, feel({ stiffness: 180, damping: 9.5, mass: 1 })) > 2);
});

test("duration/bounce springs convert to one that settles in about that time", () => {
  const c = fromDurationBounce({ duration: 0.5, bounce: 0.2 });
  const f = feel(c);
  assert.ok(Math.abs(f.settleMs - 500) < 40, `settled in ${f.settleMs}ms`);
});

// ---- extraction ---------------------------------------------------------------

test("finds springs however they're written", () => {
  const root = project({
    "a.tsx": `
      const DAMP = 30;
      export function A({ stiffness = 500 }) {
        return <motion.div transition={{ type: "spring", stiffness, damping: DAMP }} />;
      }
      const v = useSpring(x, { stiffness: 210, damping: 29 });
      const over = { ...spring.smooth, damping: 18 };
    `,
  });
  const found = listFiles(root).flatMap((f) => extractFile(ts, f, root));
  const springs = found.filter((f) => f.kind === "spring");
  assert.equal(springs.length, 3);
  assert.deepEqual(springs[0].values, { stiffness: 500, damping: 30 }); // prop default + const
  assert.equal(springs[2].base, "spring.smooth");
});

test("ignores timeouts, instant transitions and marked springs", () => {
  const root = project({
    "b.tsx": `
      toast({ title: "Saved", duration: 4000 });
      const instant = <motion.div transition={{ duration: 0 }} />;
      // driftkit-audit-ignore: decorative
      const lazy = useSpring(y, { stiffness: 90, damping: 20 });
    `,
  });
  const a = auditOf(root);
  assert.equal(a.tweens.uses, 0);
  assert.equal(a.springs.uses, 0);
  assert.equal(a.springs.ignored.length, 1);
  assert.equal(a.springs.ignored[0].ignored, "decorative");
});

// ---- analysis -----------------------------------------------------------------

test("groups duplicates and suggests the token that feels closest", () => {
  const root = project({
    "c.tsx": `
      const one = { type: "spring", stiffness: 300, damping: 30 };
      const two = { type: "spring", stiffness: 300, damping: 30 };
      const copy = { type: "spring", stiffness: 210, damping: 29 };
      const jelly = { type: "spring", stiffness: 170, damping: 9 };
    `,
  });
  const a = auditOf(root);
  assert.equal(a.springs.uses, 4);
  assert.equal(a.springs.configs.length, 3);
  const top = a.springs.configs[0];
  assert.equal(top.uses.length, 2);
  assert.equal(top.match.name, "smooth");
  assert.ok(a.springs.configs.some((c) => c.exactToken === "gentle"), "exact token copies are named");
  assert.ok(a.springs.configs.some((c) => c.match.name === "wobbly"));
});

test("reads a project's own tokens file and skips the definitions", () => {
  const root = project({
    "motion.ts": `export const spring = {
      quick: { type: "spring", stiffness: 600, damping: 45 },
      calm: { type: "spring", stiffness: 150, damping: 25 },
    };`,
    "d.tsx": `const t = { type: "spring", stiffness: 580, damping: 44 };`,
  });
  const tokens = loadTokens(ts, join(root, "motion.ts"), root);
  assert.deepEqual(Object.keys(tokens.springs), ["quick", "calm"]);
  const a = auditOf(root, tokens);
  assert.equal(a.springs.uses, 1, "token definitions aren't findings");
  assert.equal(a.springs.configs[0].match.name, "quick");
});

test("flags tokens that feel the same", () => {
  const root = project({
    "motion.ts": `export const spring = {
      a: { stiffness: 320, damping: 31 },
      b: { stiffness: 300, damping: 30 },
      c: { stiffness: 180, damping: 9.5 },
    };`,
  });
  const a = auditOf(root, loadTokens(ts, join(root, "motion.ts"), root));
  assert.deepEqual(a.tokens.overlaps.map((o) => [o.a, o.b]), [["a", "b"]]);
});

// ---- CLI ------------------------------------------------------------------------

test("--fail-on-literal fails only when hand-written springs remain", () => {
  const log = console.log;
  console.log = () => {};
  try {
    const dirty = project({ "e.tsx": `const s = { type: "spring", stiffness: 300, damping: 30 };` });
    const clean = project({ "f.tsx": `const s = spring.smooth;` });
    assert.equal(run(["audit", dirty, "--fail-on-literal"]), 1);
    assert.equal(run(["audit", clean, "--fail-on-literal"]), 0);
  } finally {
    console.log = log;
  }
});

test("loops aren't tweens, and standalone tween tokens are read", () => {
  const root = project({
    "motion.ts": `export const spring = { calm: { stiffness: 150, damping: 25 } };
      export const reducedTransition = { duration: 0.12, ease: "linear" };`,
    "g.tsx": `const spin = <motion.div transition={{ duration: 0.8, repeat: Infinity, ease: "linear" }} />;
      const fadeIn = <motion.div transition={{ duration: 0.12, ease: "linear" }} />;`,
  });
  const tokens = loadTokens(ts, join(root, "motion.ts"), root);
  assert.ok("reducedTransition" in tokens.tweens);
  const a = auditOf(root, tokens);
  assert.equal(a.tweens.uses, 1, "the loop is skipped; the definition isn't a finding");
  assert.equal(a.tweens.combos[0].suggestion, "reducedTransition");
});

test("never runs a typescript package found in the audited folder", () => {
  const marker = join(mkdtempSync(join(tmpdir(), "dk-marker-")), "ran");
  const root = project({
    "package.json": `{ "name": "untrusted" }`,
    "node_modules/typescript/package.json": `{ "name": "typescript", "main": "index.js" }`,
    "node_modules/typescript/index.js": `require("fs").writeFileSync(${JSON.stringify(marker)}, "x"); throw new Error("planted");`,
    "a.tsx": `const s = { type: "spring", stiffness: 300, damping: 30 };`,
  });
  const log = console.log;
  console.log = () => {};
  try {
    assert.equal(run(["audit", root]), 0);
  } finally {
    console.log = log;
  }
  assert.equal(existsSync(marker), false, "the planted parser must not be loaded");
});

test("doesn't follow symlinks out of the folder, into devices or in circles", () => {
  const outside = project({ "secret.tsx": `const s = { type: "spring", stiffness: 1, damping: 1 };` });
  const root = project({ "a.tsx": `const s = { type: "spring", stiffness: 300, damping: 30 };` });
  symlinkSync("/dev/zero", join(root, "zero.ts"));
  symlinkSync(outside, join(root, "elsewhere"));
  symlinkSync(root, join(root, "loop"));
  symlinkSync(join(outside, "secret.tsx"), join(root, "linked.tsx"));
  const started = Date.now();
  const files = listFiles(root);
  assert.deepEqual(files, [join(root, "a.tsx")]);
  assert.ok(Date.now() - started < 1000);
});

test("text from the audited code can't drive the terminal", () => {
  const evil = "a\u001b[2J\u001b]0;pwned\u0007\u202eb.tsx";
  const root = project({
    "motion.ts": `export const spring = { "x\\u001b[31m": { stiffness: 300, damping: 30 }, calm: { stiffness: 150, damping: 25 } };`,
    [evil]: `const s = { type: "spring", stiffness: 300, damping: 30 };
      const t = <motion.div transition={{ duration: 0.2, ease: "\\u001b[2J" }} />;`,
  });
  const tokens = loadTokens(ts, join(root, "motion.ts"), root);
  const a = auditOf(root, tokens);
  const text = toText(a, { files: 2, all: true });
  const mdOut = toMarkdown(a, { files: 2 });
  for (const out of [text, mdOut]) {
    assert.doesNotMatch(out, /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/);
  }
  assert.match(text, /a\\u001b\[2J/, "the name is still shown, escaped");
});
