/**
 * Find every spring and tween in a codebase.
 *
 * Files are parsed with the TypeScript compiler (it reads .ts, .tsx, .js, .jsx
 * and .mjs), so motion written as object literals is found however it is
 * formatted: inline in a `transition={{ ... }}` prop, in a variants object, in
 * a `useSpring(value, { ... })` call, or in a constant.
 */

import { lstatSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative } from "node:path";

const EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"]);
const SKIP_DIRS = new Set(["node_modules", ".next", ".git", "dist", "build", "out", "coverage", ".turbo", ".vercel"]);
const SPRING_KEYS = ["stiffness", "damping", "mass", "bounce", "visualDuration"];

/** Source files bigger than this are generated or vendored; skip them. */
const MAX_BYTES = 1024 * 1024;

/**
 * Walk `root` for source files, skipping build output and dependencies.
 *
 * Symlinks are never followed and only regular files are read: a checkout
 * you don't trust could link `x.ts` to /dev/zero (an endless read) or a
 * folder to somewhere outside itself, or back into itself.
 */
export function listFiles(root, ignore = []) {
  const out = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const name = entry.name;
      if (SKIP_DIRS.has(name) || name.startsWith(".")) continue;
      const full = join(dir, name);
      const rel = relative(root, full);
      if (ignore.some((pattern) => rel.includes(pattern))) continue;
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && EXTENSIONS.has(extname(name)) && !name.endsWith(".d.ts") && lstatSync(full).size <= MAX_BYTES) {
        out.push(full);
      }
    }
  };
  const st = statSync(root);
  if (st.isDirectory()) walk(root);
  else if (st.isFile()) out.push(root);
  return out.sort();
}

/**
 * @typedef {Object} Found
 * @property {"spring"|"tween"} kind
 * @property {string} file       path relative to the audit root
 * @property {number} line
 * @property {Record<string, number|string>} values  literal values that were read
 * @property {string[]} dynamic  keys whose value isn't a literal (left unaudited)
 * @property {string|null} base  token spread into the object, e.g. "spring.smooth"
 * @property {string} text       the source of the object, trimmed for display
 */

/**
 * Extract motion from one file.
 * @param {typeof import("typescript")} ts
 * @returns {Found[]}
 */
export function extractFile(ts, file, root) {
  const source = readFileSync(file, "utf8");
  // Cheap pre-filter: most files have no motion at all.
  if (!/stiffness|damping|bounce|duration|ease/.test(source)) return [];
  const kind = file.endsWith("x") ? ts.ScriptKind.TSX : file.endsWith(".ts") ? ts.ScriptKind.TS : ts.ScriptKind.JS;
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind);
  const consts = collectNumericConsts(ts, sf);
  const lines = source.split("\n");
  const found = [];

  const visit = (node) => {
    if (ts.isObjectLiteralExpression(node)) {
      const item = readMotionObject(ts, node, sf, consts);
      if (item) {
        // `// driftkit-audit-ignore: reason` on the line above (or the same line)
        // marks motion that is custom on purpose, e.g. a decorative effect.
        const near = `${lines[item.line - 2] ?? ""}\n${lines[item.line - 1] ?? ""}`;
        const ignored = near.match(/driftkit-audit-ignore(?::\s*(.*?))?\s*(?:\*\/)?$/m);
        found.push({ ...item, file: relative(root, file) || file, ignored: ignored ? ignored[1] || "no reason given" : null });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

/**
 * Numbers a spring can be built from: `const DAMPING = 30`, and prop defaults
 * like `function Card({ stiffness = 300 })`. A prop default is a hand-written
 * spring too; it's just one the caller can override.
 */
function collectNumericConsts(ts, sf) {
  const map = new Map();
  const visit = (node) => {
    const isDecl = ts.isVariableDeclaration(node) || ts.isBindingElement(node) || ts.isParameter(node);
    if (isDecl && ts.isIdentifier(node.name) && node.initializer) {
      const n = numberOf(ts, node.initializer, map);
      if (n !== undefined) map.set(node.name.text, n);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return map;
}

function numberOf(ts, expr, consts) {
  if (ts.isNumericLiteral(expr)) return Number(expr.text);
  if (ts.isPrefixUnaryExpression(expr) && expr.operator === ts.SyntaxKind.MinusToken) {
    const n = numberOf(ts, expr.operand, consts);
    return n === undefined ? undefined : -n;
  }
  if (ts.isParenthesizedExpression(expr)) return numberOf(ts, expr.expression, consts);
  if (ts.isAsExpression?.(expr) || ts.isSatisfiesExpression?.(expr)) return numberOf(ts, expr.expression, consts);
  if (ts.isIdentifier(expr) && consts?.has(expr.text)) return consts.get(expr.text);
  return undefined;
}

function propName(ts, prop) {
  const n = prop.name;
  if (!n) return undefined;
  if (ts.isIdentifier(n) || ts.isStringLiteral(n)) return n.text;
  return undefined;
}

/** Decide whether an object literal describes motion, and read it. */
function readMotionObject(ts, node, sf, consts) {
  const values = {};
  const dynamic = [];
  let base = null;
  let typeValue;

  for (const prop of node.properties) {
    if (ts.isSpreadAssignment(prop)) {
      // `{ ...spring.smooth, damping: 20 }` is a token with an override.
      base = prop.expression.getText(sf);
      continue;
    }
    if (ts.isShorthandPropertyAssignment(prop)) {
      // `{ stiffness, damping }`: a local value, usually a prop. Read it if it's
      // a known constant, otherwise it can't be measured statically.
      const name = prop.name.text;
      if (![...SPRING_KEYS, "duration", "type", "ease"].includes(name)) continue;
      if (consts.has(name)) values[name] = consts.get(name);
      else if (name !== "type" && name !== "ease") dynamic.push(name);
      continue;
    }
    if (!ts.isPropertyAssignment(prop)) continue;
    const name = propName(ts, prop);
    if (!name) continue;
    const init = prop.initializer;
    if (name === "type" && ts.isStringLiteral(init)) {
      typeValue = init.text;
      continue;
    }
    if (name === "ease" || name === "easing") {
      values.ease = init.getText(sf).replace(/\s+/g, "");
      continue;
    }
    if (name === "repeat") {
      values.repeat = init.getText(sf);
      continue;
    }
    if ([...SPRING_KEYS, "duration", "restDelta", "restSpeed", "velocity", "delay"].includes(name)) {
      const n = numberOf(ts, init, consts);
      if (n === undefined) dynamic.push(name);
      else values[name] = n;
    }
  }

  const hasSpringKey = SPRING_KEYS.some((k) => k in values || dynamic.includes(k));
  const isSpring = typeValue === "spring" || hasSpringKey || (base && /spring/i.test(base) && Object.keys(values).length > 0);
  // Tweens: an easing, or an explicit tween, or a duration sitting in a
  // transition. A bare `duration` elsewhere (a toast's 4000ms timeout, say)
  // isn't motion, so it needs one of those signals.
  const inTransition = isTransitionContext(ts, node);
  const isTween =
    !isSpring &&
    (typeValue === "tween" || "ease" in values || (("duration" in values || dynamic.includes("duration")) && inTransition));

  if (!isSpring && !isTween) return null;
  // `{ duration: 0 }` means "don't animate" (reduced motion, instant jumps).
  if (isTween && values.duration === 0) return null;
  // A loop's duration is its speed, not a transition anyone waits on.
  if (isTween && "repeat" in values) return null;
  // A spread token with no overrides is already on the system: nothing to audit.
  if (base && Object.keys(values).length === 0 && dynamic.length === 0) return null;

  const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
  return {
    kind: isSpring ? "spring" : "tween",
    line: line + 1,
    values,
    dynamic,
    base,
    text: node.getText(sf).replace(/\s+/g, " ").slice(0, 120),
  };
}

/** Is this object the value of a `transition` prop/key, or inside one? */
function isTransitionContext(ts, node) {
  for (let p = node.parent, depth = 0; p && depth < 4; p = p.parent, depth++) {
    if (ts.isPropertyAssignment(p)) {
      const name = p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) ? p.name.text : "";
      if (/transition|exit|enter|animate|initial|variants?/i.test(name)) return true;
    }
    if (ts.isJsxAttribute(p)) {
      const name = p.name.getText();
      if (/transition|exit|animate|initial|while/i.test(name)) return true;
    }
    if (ts.isCallExpression(p)) {
      const callee = p.expression.getText();
      if (/animate|useSpring|useAnimate|spring|transition/i.test(callee)) return true;
    }
  }
  return false;
}
