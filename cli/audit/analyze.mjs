/**
 * Turn raw findings into an audit: what feels like what, and what to change.
 */

import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { FRAMER_DEFAULTS, feel, feelDistance, fromDurationBounce } from "./physics.mjs";

/** DriftKit's own tokens, used when a project doesn't define any. */
export const DEFAULT_TOKENS = {
  springs: {
    snappy: { stiffness: 520, damping: 40, mass: 1 },
    smooth: { stiffness: 430, damping: 29, mass: 1 },
    gentle: { stiffness: 210, damping: 29, mass: 1 },
    bouncy: { stiffness: 380, damping: 20, mass: 1 },
    wobbly: { stiffness: 180, damping: 9.5, mass: 1 },
  },
  tweens: {
    "exit.quick": { duration: 0.12 },
    "exit.panel": { duration: 0.18 },
    "fade.in": { duration: 0.2 },
    "fade.out": { duration: 0.15 },
    "fade.swap": { duration: 0.15 },
    "draw.check": { duration: 0.3 },
  },
  source: "DriftKit defaults",
  file: null,
  lines: new Set(),
};

/** Feel distances: under CLOSE is the same motion, over LOOSE is a different one. */
export const CLOSE = 1;
export const LOOSE = 2;

/**
 * Read tokens from a motion file: `export const spring = { name: { stiffness, damping } }`
 * and optional tween maps such as `exit` and `fade`. The object lines are
 * remembered so the definitions themselves aren't reported as findings.
 * @param {typeof import("typescript")} ts
 */
export function loadTokens(ts, file, root) {
  const source = readFileSync(file, "utf8");
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const springs = {};
  const tweens = {};
  const lines = new Set();
  const line = (n) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;

  const readMap = (obj, varName) => {
    for (const p of obj.properties) {
      if (!ts.isPropertyAssignment(p) || !ts.isObjectLiteralExpression(p.initializer)) continue;
      const name = p.name.getText(sf).replace(/["']/g, "");
      const vals = {};
      for (const q of p.initializer.properties) {
        if (!ts.isPropertyAssignment(q)) continue;
        const k = q.name.getText(sf);
        const n = Number(q.initializer.getText(sf));
        if (!Number.isNaN(n)) vals[k] = n;
      }
      lines.add(line(p.initializer));
      if ("stiffness" in vals || "damping" in vals) {
        if (!(name in springs)) springs[name] = { ...FRAMER_DEFAULTS, ...vals };
      } else if ("duration" in vals) {
        tweens[`${varName}.${name}`] = vals;
      }
    }
  };

  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      let init = node.initializer;
      while (ts.isAsExpression(init) || ts.isSatisfiesExpression?.(init)) init = init.expression;
      if (ts.isObjectLiteralExpression(init)) {
        const own = init.properties.some((q) => ts.isPropertyAssignment(q) && q.name.getText(sf) === "duration");
        if (own) {
          // A single tween token, e.g. `reducedTransition = { duration, ease }`.
          const d = init.properties.find((q) => ts.isPropertyAssignment(q) && q.name.getText(sf) === "duration");
          const n = Number(d.initializer.getText(sf));
          if (!Number.isNaN(n)) tweens[node.name.text] = { duration: n };
          lines.add(line(init));
        } else readMap(init, node.name.text);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);

  if (Object.keys(springs).length === 0) return null;
  return { springs, tweens, source: relative(root, file) || file, file, lines };
}

/** Find a motion tokens file without being told: one that exports a `spring` map. */
export function findTokensFile(files) {
  return files.find((f) => {
    const s = readFileSync(f, "utf8");
    return /export\s+const\s+spring\s*=\s*\{/.test(s) && /stiffness/.test(s);
  });
}

/** Physical values for a spring finding, or why it can't be read. */
function resolveSpring(item, tokens) {
  if (item.dynamic.some((k) => ["stiffness", "damping", "mass", "bounce", "duration", "visualDuration"].includes(k))) {
    return { unread: `computed ${item.dynamic.join(", ")}` };
  }
  let base = {};
  if (item.base) {
    const name = item.base.split(".").pop();
    if (tokens.springs[name]) base = tokens.springs[name];
    else return { unread: `spreads ${item.base}` };
  }
  const v = item.values;
  if (!("stiffness" in v) && !("damping" in v) && ("bounce" in v || "duration" in v || "visualDuration" in v)) {
    return { config: fromDurationBounce(v), approximate: true };
  }
  return { config: { ...FRAMER_DEFAULTS, ...base, ...pick(v, ["stiffness", "damping", "mass"]) } };
}

function pick(o, keys) {
  return Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]));
}

const keyOf = (c) => `${+c.stiffness.toFixed(2)}/${+c.damping.toFixed(2)}/${+c.mass.toFixed(2)}`;

/**
 * @param {import("./extract.mjs").Found[]} found
 */
export function analyze(found, tokens) {
  const tokenFeel = Object.fromEntries(Object.entries(tokens.springs).map(([n, c]) => [n, feel(c)]));
  const nearest = (f) => {
    let best = null;
    for (const [name, tf] of Object.entries(tokenFeel)) {
      const d = feelDistance(f, tf);
      if (!best || d < best.distance) best = { name, distance: d };
    }
    return best;
  };

  const inTokensFile = (i) => tokens.file && i.file === tokens.source && tokens.lines.has(i.line);
  const ignored = found.filter((i) => i.ignored && !inTokensFile(i));
  const items = found.filter((i) => !inTokensFile(i) && !i.ignored);

  // ---- springs ------------------------------------------------------------
  const configs = new Map(); // key -> { config, feel, match, uses: [] }
  const unread = [];
  for (const item of items.filter((i) => i.kind === "spring")) {
    const r = resolveSpring(item, tokens);
    if (r.unread) {
      unread.push({ ...item, reason: r.unread });
      continue;
    }
    const key = keyOf(r.config);
    if (!configs.has(key)) {
      const f = feel(r.config);
      const exact = Object.entries(tokens.springs).find(([, c]) => keyOf({ ...FRAMER_DEFAULTS, ...c }) === key);
      configs.set(key, {
        key,
        config: r.config,
        approximate: !!r.approximate,
        feel: f,
        match: exact ? { name: exact[0], distance: 0 } : nearest(f),
        exactToken: exact ? exact[0] : null,
        uses: [],
      });
    }
    configs.get(key).uses.push(item);
  }
  const springConfigs = [...configs.values()].sort((a, b) => b.uses.length - a.uses.length);

  // Literal springs that should become tokens (exact copies of a token count too:
  // they'll drift the moment someone retunes the token).
  const literal = springConfigs.flatMap((c) => c.uses.map((u) => ({ ...u, config: c })));

  const byToken = {};
  for (const name of Object.keys(tokens.springs)) byToken[name] = { close: [], loose: [] };
  const noFit = [];
  for (const c of springConfigs) {
    if (c.match.distance <= LOOSE) byToken[c.match.name][c.match.distance <= CLOSE ? "close" : "loose"].push(c);
    else noFit.push(c);
  }

  // ---- the token set itself ------------------------------------------------
  const names = Object.keys(tokenFeel);
  const overlaps = [];
  for (let i = 0; i < names.length; i++)
    for (let j = i + 1; j < names.length; j++) {
      const d = feelDistance(tokenFeel[names[i]], tokenFeel[names[j]]);
      if (d < CLOSE) overlaps.push({ a: names[i], b: names[j], distance: d });
    }

  // ---- tweens --------------------------------------------------------------
  const tweenMap = new Map();
  for (const item of items.filter((i) => i.kind === "tween")) {
    const d = item.values.duration;
    const key = `${d ?? "?"}|${item.values.ease ?? "default"}`;
    if (!tweenMap.has(key)) {
      let suggestion = null;
      if (typeof d === "number") {
        for (const [name, t] of Object.entries(tokens.tweens)) {
          const ratio = Math.abs(Math.log(d / t.duration));
          if (ratio < Math.log(1.3) && (!suggestion || ratio < suggestion.ratio)) suggestion = { name, ratio };
        }
      }
      tweenMap.set(key, { duration: d, ease: item.values.ease ?? null, suggestion: suggestion?.name ?? null, uses: [] });
    }
    tweenMap.get(key).uses.push(item);
  }
  const tweens = [...tweenMap.values()].sort((a, b) => b.uses.length - a.uses.length);

  return {
    tokens: { source: tokens.source, springs: tokens.springs, feel: tokenFeel, overlaps },
    springs: {
      uses: literal.length,
      configs: springConfigs,
      byToken,
      noFit,
      unread,
      ignored: ignored.filter((i) => i.kind === "spring"),
    },
    tweens: { uses: tweens.reduce((n, t) => n + t.uses.length, 0), combos: tweens },
  };
}
