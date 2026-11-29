/**
 * Present an audit as terminal text or Markdown.
 */

import { CLOSE } from "./analyze.mjs";

/**
 * Text that comes from the audited code (file names, token names, easing
 * strings) is shown, never obeyed: control characters and bidi overrides are
 * written out as \u escapes so a file name can't move the cursor, clear the
 * screen or reorder what the report appears to say.
 */
const UNSAFE = /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g;
export const safe = (s) => String(s).replace(UNSAFE, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`);
/** Same, for a Markdown table cell or inline code. */
const md = (s) => safe(s).replace(/\|/g, "\\|").replace(/`/g, "'");

const pct = (x) => `${Math.round(x * 100)}%`;
const feelText = (f) => `${f.settleMs}ms, ${pct(f.overshoot)} overshoot`;
const cfgText = (c) => `${c.stiffness}/${c.damping}${c.mass !== 1 ? `/m${c.mass}` : ""}`;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function where(uses, max = 3, esc = safe) {
  const shown = uses.slice(0, max).map((u) => `${esc(u.file)}:${u.line}`);
  return shown.join(", ") + (uses.length > max ? `, +${uses.length - max} more` : "");
}

function colors(enabled) {
  const wrap = (open, close) => (s) => (enabled ? `\x1b[${open}m${s}\x1b[${close}m` : String(s));
  return { bold: wrap(1, 22), dim: wrap(2, 22), yellow: wrap(33, 39), green: wrap(32, 39), cyan: wrap(36, 39) };
}

/** The headline numbers, shared by both formats. */
export function summary(a) {
  const s = a.springs;
  const tokenNames = Object.keys(a.tokens.springs);
  const fitting = s.configs.length - s.noFit.length;
  return {
    springUses: s.uses,
    springConfigs: s.configs.length,
    tokens: tokenNames.length,
    fitting,
    noFit: s.noFit.length,
    unread: s.unread.length,
    tweenUses: a.tweens.uses,
    tweenCombos: a.tweens.combos.length,
    overlaps: a.tokens.overlaps.length,
  };
}

export function toText(a, { files, color = false, all = false } = {}) {
  const c = colors(color);
  const n = summary(a);
  const out = [];
  out.push(`${c.bold("DriftKit motion audit")} ${c.dim(`· ${plural(files, "file")} · tokens: ${safe(a.tokens.source)}`)}`);
  out.push("");

  if (n.springUses === 0) {
    out.push(`${c.green("✓")} No hand-written springs. Every spring comes from a token or is marked as custom on purpose.`);
  } else {
    out.push(
      `${c.bold("Springs")}  ${plural(n.springUses, "hand-written spring")} using ${plural(n.springConfigs, "different config")}.` +
        (n.fitting ? ` ${n.fitting} of those configs feel like one of your ${n.tokens} tokens.` : "")
    );
    for (const [name, g] of Object.entries(a.springs.byToken)) {
      const cfgs = [...g.close, ...g.loose];
      if (!cfgs.length) continue;
      const uses = cfgs.reduce((k, x) => k + x.uses.length, 0);
      const bar = "█".repeat(Math.max(1, Math.round((uses / Math.max(n.springUses, 1)) * 24)));
      out.push(
        `  ${c.cyan(safe(name).padEnd(8))} ${bar.padEnd(25)} ${String(uses).padStart(3)} ${uses === 1 ? "use " : "uses"} · ${plural(cfgs.length, "config")}` +
          (g.loose.length ? c.dim(`  (${g.loose.length} only roughly)`) : "")
      );
    }
    if (n.noFit) {
      const uses = a.springs.noFit.reduce((k, x) => k + x.uses.length, 0);
      out.push(`  ${c.yellow("no fit".padEnd(8))} ${plural(uses, "use")} · ${plural(n.noFit, "config")} ${n.noFit === 1 ? "feels" : "feel"} unlike any token: a new token, or deliberate decoration`);
    }
  }
  if (n.unread) out.push(c.dim(`  ${plural(n.unread, "spring")} built from computed values ${n.unread === 1 ? "wasn't" : "weren't"} measured.`));
  if (a.springs.ignored.length) out.push(c.dim(`  ${plural(a.springs.ignored.length, "spring")} marked custom on purpose (driftkit-audit-ignore).`));
  out.push("");

  out.push(
    n.tweenUses
      ? `${c.bold("Tweens")}   ${plural(n.tweenUses, "tween")} using ${plural(n.tweenCombos, "duration/easing combination")}.`
      : `${c.green("✓")} No hand-written tweens.`
  );
  out.push("");

  out.push(c.bold("Token check"));
  if (!a.tokens.overlaps.length) out.push(`  ${c.green("✓")} Every token feels distinct from the others.`);
  for (const o of a.tokens.overlaps) {
    const fa = a.tokens.feel[o.a];
    const fb = a.tokens.feel[o.b];
    out.push(
      `  ${c.yellow("!")} ${safe(o.a)} and ${safe(o.b)} feel almost the same (${feelText(fa)} vs ${feelText(fb)}). Merge them, or push them apart.`
    );
  }

  if (n.springConfigs) {
    out.push("");
    out.push(c.bold("What to change") + c.dim(all ? "" : "  (top 12; --all for everything)"));
    const rows = all ? a.springs.configs : a.springs.configs.slice(0, 12);
    for (const x of rows) {
      const target =
        x.match.distance > 2
          ? c.yellow("no close token")
          : x.exactToken
            ? `use spring.${safe(x.exactToken)} ${c.dim("(exact copy)")}`
            : `use spring.${safe(x.match.name)}${x.match.distance > CLOSE ? c.dim(" (roughly)") : ""}`;
      out.push(
        `  ${cfgText(x.config).padEnd(12)} ×${String(x.uses.length).padEnd(3)} ${c.dim(feelText(x.feel).padEnd(26))} → ${target}` +
          (x.approximate ? c.dim(" ~") : "")
      );
      out.push(c.dim(`  ${" ".repeat(17)}${where(x.uses)}`));
    }
  }
  return out.join("\n");
}

export function toMarkdown(a, { files, all = true } = {}) {
  const n = summary(a);
  const out = [];
  out.push(`## Motion audit`);
  out.push("");
  out.push(
    `${plural(files, "file")} scanned against **${md(a.tokens.source)}**. ` +
      (n.springUses
        ? `**${plural(n.springUses, "hand-written spring")}** use **${plural(n.springConfigs, "config")}**; ${n.fitting} of those configs feel like an existing token.`
        : `No hand-written springs.`) +
      ` ${plural(n.tweenUses, "tween")} use ${plural(n.tweenCombos, "duration/easing combination")}.`
  );
  out.push("");
  if (a.tokens.overlaps.length) {
    out.push(`### Token check`);
    for (const o of a.tokens.overlaps)
      out.push(`- ⚠️ \`${md(o.a)}\` and \`${md(o.b)}\` feel almost the same (${feelText(a.tokens.feel[o.a])} vs ${feelText(a.tokens.feel[o.b])}).`);
    out.push("");
  }
  if (n.springConfigs) {
    out.push(`### Springs`);
    out.push("");
    out.push(`| Config | Uses | Feel | Suggestion | Where |`);
    out.push(`|---|---:|---|---|---|`);
    for (const x of all ? a.springs.configs : a.springs.configs.slice(0, 12)) {
      const s =
        x.match.distance > 2
          ? "no close token"
          : `\`spring.${md(x.exactToken ?? x.match.name)}\`${x.exactToken ? " (exact copy)" : x.match.distance > CLOSE ? " (roughly)" : ""}`;
      out.push(`| \`${cfgText(x.config)}\`${x.approximate ? " ~" : ""} | ${x.uses.length} | ${feelText(x.feel)} | ${s} | ${where(x.uses, 4, md)} |`);
    }
    out.push("");
  }
  if (n.tweenCombos) {
    out.push(`### Tweens`);
    out.push("");
    out.push(`| Duration | Easing | Uses | Suggestion |`);
    out.push(`|---|---|---:|---|`);
    for (const t of a.tweens.combos)
      out.push(`| ${t.duration ?? "computed"}${typeof t.duration === "number" ? "s" : ""} | \`${md(t.ease ?? "default")}\` | ${t.uses.length} | ${t.suggestion ? `\`${md(t.suggestion)}\`` : ""} |`);
  }
  return out.join("\n");
}
