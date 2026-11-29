"use client";

import React, { useState, useCallback, useMemo, useRef, useEffect } from "react";
import { motion } from "framer-motion";
import { Button } from "@/components/button";
import { Toggle } from "@/components/toggle";
import { Tabs } from "@/components/tabs";
import { spring, type SpringName } from "@/components/motion";
// Global nav handles navigation + mode switcher

// =============================================================================
// TYPES & PRESETS
// =============================================================================

// Stiffness and damping are the whole control surface. Mass stays at 1, as it
// does in every DriftKit spring, so the numbers here are the numbers the
// components use.
interface PhysicsConfig {
  stiffness: number;
  damping: number;
  preset: SpringName | "custom";
}

const presetOrder: SpringName[] = ["snappy", "smooth", "gentle", "bouncy", "wobbly"];

/** Read straight from motion.ts so the playground can't drift from the library. */
const presets = Object.fromEntries(
  presetOrder.map((name) => [name, { stiffness: spring[name].stiffness, damping: spring[name].damping }]),
) as Record<SpringName, { stiffness: number; damping: number }>;

const presetMeta: Record<SpringName, { label: string; description: string }> = {
  snappy: { label: "Snappy", description: "Toggles, presses, indicators" },
  smooth: { label: "Smooth", description: "Dialogs, popovers, tab content" },
  gentle: { label: "Gentle", description: "Drawers, sheets, big moves" },
  bouncy: { label: "Bouncy", description: "Badges and moments of delight" },
  wobbly: { label: "Wobbly", description: "Decorative jelly only" },
};

const ACCENT = "#6366f1";
const defaultConfig: PhysicsConfig = { ...presets.smooth, preset: "smooth" };

// =============================================================================
// SPRING MATH
// =============================================================================

const SIM_STEP = 1 / 1000;
const WINDOW = 1.5; // seconds shown on the curve

/**
 * Step response of a unit spring (mass 1), integrated the same way the motion
 * audit does. "Settled" means it stays within 1% of the target from then on.
 */
function simulateSpring({ stiffness, damping }: { stiffness: number; damping: number }) {
  let x = 0;
  let v = 0;
  let peak = 0;
  let lastOutside = 0;
  let crossings = 0;
  let side = -1;
  const samples: number[] = [x];
  const total = Math.round(WINDOW / SIM_STEP);
  for (let i = 1; i <= total; i++) {
    v += (-stiffness * (x - 1) - damping * v) * SIM_STEP;
    x += v * SIM_STEP;
    samples.push(x);
    if (x > peak) peak = x;
    if (Math.abs(x - 1) > 0.01) lastOutside = i * SIM_STEP;
    const nowSide = x > 1 ? 1 : -1;
    if (nowSide !== side && Math.abs(x - 1) > 0.01) {
      crossings++;
      side = nowSide;
    }
  }
  return {
    /** One value per millisecond, 0 → 1. */
    samples,
    settleMs: Math.round(lastOutside * 1000),
    overshoot: Math.max(0, peak - 1),
    oscillations: Math.floor(crossings / 2),
    zeta: damping / (2 * Math.sqrt(stiffness)),
  };
}

type SpringResult = ReturnType<typeof simulateSpring>;

/** How different two springs feel: settle time on a log scale, overshoot in 8% steps. */
function feelDistance(a: SpringResult, b: SpringResult) {
  const t = Math.log(Math.max(a.settleMs, 1) / Math.max(b.settleMs, 1)) / Math.log(1.35);
  const o = (a.overshoot - b.overshoot) / 0.08;
  return Math.hypot(t, o);
}

const presetResults = presetOrder.map((name) => ({ name, result: simulateSpring(presets[name]) }));

/** The named spring this one feels like, if any is within a just-noticeable difference. */
function nearestPreset(result: SpringResult): SpringName | null {
  const best = presetResults
    .map((p) => ({ name: p.name, d: feelDistance(result, p.result) }))
    .sort((a, b) => a.d - b.d)[0];
  return best.d < 1 ? best.name : null;
}

/**
 * A CSS linear() easing that traces the spring. The curve is sampled every
 * millisecond, then thinned with Ramer–Douglas–Peucker so every dropped point
 * is within half a percent of the line that replaces it.
 */
function springToLinear(result: SpringResult) {
  const end = Math.max(result.settleMs, 16);
  const pts: [number, number][] = [];
  for (let ms = 0; ms <= end; ms++) pts.push([ms / end, result.samples[Math.min(ms, result.samples.length - 1)]]);
  pts[pts.length - 1] = [1, 1];

  const keep = new Array<boolean>(pts.length).fill(false);
  keep[0] = keep[pts.length - 1] = true;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [x0, y0] = pts[a];
    const [x1, y1] = pts[b];
    let worst = -1;
    let worstErr = 0.005;
    for (let i = a + 1; i < b; i++) {
      const err = Math.abs(y0 + ((y1 - y0) * (pts[i][0] - x0)) / (x1 - x0) - pts[i][1]);
      if (err > worstErr) {
        worst = i;
        worstErr = err;
      }
    }
    if (worst >= 0) {
      keep[worst] = true;
      stack.push([a, worst], [worst, b]);
    }
  }
  const kept = pts.filter((_, i) => keep[i]);
  const body = kept
    .map(([x, y], i) => {
      const val = Number(y.toFixed(3)).toString();
      return i === 0 || i === kept.length - 1 ? val : `${val} ${Number((x * 100).toFixed(1))}%`;
    })
    .join(", ");
  return { easing: `linear(${body})`, durationMs: end, points: kept.length };
}

// =============================================================================
// MINI SPRING CURVE (inline, no axes — just the shape)
// =============================================================================

// =============================================================================
// ANIMATION DEMOS — each preset shows a different micro-interaction
// =============================================================================

interface DemoProps {
  isPlaying: boolean;
  /** Increments on every play; demos key off it to restart. */
  playCount: number;
  color: string;
  springTransition: object;
}

function ButtonPressDemo({ playCount, color, springTransition }: DemoProps) {

  return (
    <div className="flex items-center justify-center h-full">
      <motion.div
        key={playCount}
        className="px-6 py-2.5 rounded-lg text-white text-xs font-semibold shadow-lg"
        style={{ backgroundColor: color }}
        // Springs take two keyframes: start pressed and let the spring's own
        // overshoot supply the bounce, so it reflects the current settings.
        initial={playCount > 0 ? { scale: 0.85, y: 3 } : false}
        animate={{ scale: 1, y: 0 }}
        transition={springTransition}
      >
        Get Started
      </motion.div>
    </div>
  );
}

function ToggleSwitchDemo({ isPlaying, color, springTransition }: DemoProps) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 h-full">
      <div className="w-12 h-6 rounded-full p-0.5 relative" style={{ backgroundColor: isPlaying ? color : "#d1d5db" }}>
        <motion.div
          className="w-5 h-5 rounded-full bg-white shadow-md"
          animate={isPlaying ? { x: 24 } : { x: 0 }}
          transition={springTransition}
        />
      </div>
    </div>
  );
}

function NotificationBadgeDemo({ playCount, color, springTransition }: DemoProps) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 h-full">
      <div className="relative">
        <div className="w-10 h-10 rounded-xl bg-neutral-200 dark:bg-neutral-700 flex items-center justify-center text-neutral-500 dark:text-neutral-300">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>
        </div>
        <motion.div
          className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full text-white text-[10px] font-bold flex items-center justify-center"
          style={{ backgroundColor: color }}
          key={playCount}
          initial={playCount > 0 ? { scale: 0, opacity: 0 } : false}
          animate={{ scale: 1, opacity: 1 }}
          transition={springTransition}
        >
          3
        </motion.div>
      </div>
    </div>
  );
}

function CardSlideDemo({ isPlaying, color, springTransition }: DemoProps) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 h-full">
      <motion.div
        className="w-16 h-20 rounded-lg shadow-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 flex items-center justify-center"
        animate={isPlaying ? { y: [40, 0], opacity: [0, 1] } : { y: 0, opacity: 1 }}
        transition={springTransition}
      >
        <div className="space-y-1">
          <div className="w-10 h-1.5 rounded-full" style={{ backgroundColor: color, opacity: 0.6 }} />
          <div className="w-8 h-1 rounded-full bg-neutral-200 dark:bg-neutral-600" />
          <div className="w-10 h-1 rounded-full bg-neutral-200 dark:bg-neutral-600" />
        </div>
      </motion.div>
    </div>
  );
}

function ToastDemo({ isPlaying, color, springTransition }: DemoProps) {
  return (
    <div className="flex flex-col items-center justify-center h-full px-3">
      <motion.div
        className="w-full rounded-lg shadow-xl overflow-hidden"
        style={{ backgroundColor: color + "15", borderLeft: `3px solid ${color}` }}
        animate={isPlaying ? { x: [80, 0], opacity: [0, 1], scale: [0.95, 1] } : { x: 0, opacity: 1, scale: 1 }}
        transition={springTransition}
      >
        <div className="px-2.5 py-2">
          <div className="flex items-center gap-1.5 mb-0.5">
            <div className="w-4 h-4 rounded-full flex items-center justify-center text-[9px] shrink-0" style={{ backgroundColor: color }}>
              <span className="text-white font-bold">✓</span>
            </div>
            <span className="text-[11px] font-semibold text-neutral-900 dark:text-white truncate">Changes saved</span>
          </div>
          <p className="text-[9px] text-neutral-500 dark:text-neutral-400 pl-[22px] leading-tight">Updated successfully.</p>
        </div>
      </motion.div>
    </div>
  );
}

function DropdownDemo({ playCount, color, springTransition }: DemoProps) {
  return (
    <div className="flex flex-col items-center justify-center h-full px-4">
      <div className="w-full">
        <div className="w-full h-7 rounded-md border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 flex items-center px-2 justify-between">
          <span className="text-[10px] text-neutral-500">Select option...</span>
          <span className="text-[8px] text-neutral-400">▼</span>
        </div>
        <motion.div
          key={playCount}
          className="w-full mt-1 rounded-md border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 shadow-lg overflow-hidden"
          initial={{ opacity: 0, scaleY: 0.6, originY: 0 }}
          animate={playCount > 0 ? { opacity: 1, scaleY: 1 } : {}}
          transition={springTransition}
        >
          {["Design", "Engineering", "Marketing"].map((item, i) => (
            <div key={item} className="px-2 py-1.5 text-[10px] text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-700" style={i === 0 ? { backgroundColor: color + "15", color } : {}}>
              {item}
            </div>
          ))}
        </motion.div>
      </div>
    </div>
  );
}

function ModalDemo({ playCount, color, springTransition }: DemoProps) {
  return (
    <div className="flex items-center justify-center h-full relative">
      <motion.div
        key={playCount}
        className="w-28 rounded-lg bg-white dark:bg-neutral-800 shadow-2xl border border-neutral-200 dark:border-neutral-700 p-3"
        initial={playCount > 0 ? { scale: 0.75, y: 10 } : false}
        animate={{ scale: 1, y: 0 }}
        transition={springTransition}
      >
        <div className="w-full h-1.5 rounded-full mb-2" style={{ backgroundColor: color, opacity: 0.6 }} />
        <div className="w-16 h-1 rounded-full bg-neutral-200 dark:bg-neutral-600 mb-1" />
        <div className="w-20 h-1 rounded-full bg-neutral-200 dark:bg-neutral-600 mb-3" />
        <div className="flex gap-1.5 justify-end">
          <div className="px-2 py-0.5 rounded text-[8px] bg-neutral-100 dark:bg-neutral-700 text-neutral-500">Cancel</div>
          <div className="px-2 py-0.5 rounded text-[8px] text-white font-medium" style={{ backgroundColor: color }}>Confirm</div>
        </div>
      </motion.div>
    </div>
  );
}

function TabsDemo({ playCount, color, springTransition }: DemoProps) {
  const activeTab = playCount % 3;
  const tabs = ["Overview", "Details", "Settings"];
  return (
    <div className="flex flex-col justify-center h-full px-3">
      <div className="w-full">
        <div className="flex border-b border-neutral-200 dark:border-neutral-700 relative">
          {tabs.map((tab, i) => (
            <div key={tab} className={`px-2.5 py-1.5 text-[10px] relative ${i === activeTab ? "font-semibold" : "text-neutral-400"}`}
              style={i === activeTab ? { color } : {}}>
              {tab}
            </div>
          ))}
          <motion.div
            className="absolute bottom-0 h-0.5 rounded-full"
            style={{ backgroundColor: color }}
            animate={{ left: `${activeTab * 33.33}%`, width: "33.33%" }}
            transition={springTransition}
          />
        </div>
        <motion.div
          key={`content-${playCount}`}
          className="pt-2.5 space-y-1.5"
          animate={playCount > 0 ? { opacity: [0, 1], x: [15, 0] } : { opacity: 1, x: 0 }}
          transition={springTransition}
        >
          <div className="w-full h-1.5 rounded-full bg-neutral-200 dark:bg-neutral-700" />
          <div className="w-3/4 h-1 rounded-full bg-neutral-100 dark:bg-neutral-800" />
          <div className="w-5/6 h-1 rounded-full bg-neutral-100 dark:bg-neutral-800" />
        </motion.div>
      </div>
    </div>
  );
}

const demoOptions = [
  { key: "button", label: "Button" },
  { key: "toggle", label: "Toggle" },
  { key: "toast", label: "Toast" },
  { key: "card", label: "Card" },
  { key: "badge", label: "Badge" },
  { key: "dropdown", label: "Dropdown" },
  { key: "modal", label: "Modal" },
  { key: "tabs", label: "Tabs" },
];

const demoComponents: Record<string, React.FC<DemoProps>> = {
  button: ButtonPressDemo,
  toggle: ToggleSwitchDemo,
  badge: NotificationBadgeDemo,
  card: CardSlideDemo,
  toast: ToastDemo,
  dropdown: DropdownDemo,
  modal: ModalDemo,
  tabs: TabsDemo,
};

// =============================================================================
// COMPARISON CARD
// =============================================================================

// =============================================================================
// FULL SPRING CURVE (detail view)
// =============================================================================

function SpringCurveDetail({ config }: { config: PhysicsConfig }) {
  const data = useMemo(() => simulateSpring(config), [config]);
  const near = useMemo(() => nearestPreset(data), [data]);

  const padding = { top: 12, right: 12, bottom: 24, left: 32 };
  const w = 700, h = 220;
  const plotW = w - padding.left - padding.right;
  const plotH = h - padding.top - padding.bottom;
  const maxY = Math.max(1.2, ...presetResults.map((p) => 1 + p.result.overshoot), 1 + data.overshoot);

  // One point every 10ms is plenty for a 700-unit-wide plot.
  const toPath = (samples: number[]) => {
    const out: string[] = [];
    for (let i = 0; i < samples.length; i += 10) {
      const x = padding.left + (i / (samples.length - 1)) * plotW;
      const y = padding.top + plotH - (samples[i] / maxY) * plotH;
      // Rounded: server and browser math can differ in the last float digit,
      // which made the SSR path disagree with the hydrated one.
      out.push(`${i === 0 ? "M" : "L"}${x.toFixed(2)},${y.toFixed(2)}`);
    }
    return out.join(" ");
  };

  const targetY = padding.top + plotH - (1 / maxY) * plotH;
  const timeLabels = [0, 0.375, 0.75, 1.125, 1.5];
  const valueLabels = [0, 0.5, 1];

  return (
    <div className="rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-100 dark:border-neutral-800 p-4 flex flex-col">
      <div className="flex items-start justify-between gap-x-6 gap-y-2 mb-3 flex-wrap">
        <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">Spring curve</h3>
        <div className="flex gap-x-4 gap-y-1 text-xs text-neutral-500 dark:text-neutral-400 flex-wrap" aria-live="polite">
          <span>Settles in <strong className="text-neutral-900 dark:text-white tabular-nums">{data.settleMs}ms</strong></span>
          <span>Overshoot <strong className="text-neutral-900 dark:text-white tabular-nums">{Math.round(data.overshoot * 100)}%</strong></span>
          <span>Damping ratio <strong className="text-neutral-900 dark:text-white tabular-nums">{data.zeta.toFixed(2)}</strong></span>
          <span>
            {near ? (
              <>Feels like <strong className="text-neutral-900 dark:text-white">{near}</strong></>
            ) : (
              <>Not close to a named spring</>
            )}
          </span>
        </div>
      </div>
      <div className="flex-1 min-h-0">
        <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-full" role="img" aria-label={`Spring curve: settles in ${data.settleMs} milliseconds with ${Math.round(data.overshoot * 100)} percent overshoot`}>
          {timeLabels.map(t => {
            const x = padding.left + (t / WINDOW) * plotW;
            return (
              <g key={`t-${t}`}>
                <line x1={x} y1={padding.top} x2={x} y2={padding.top + plotH} stroke="currentColor" strokeWidth={0.5} opacity={0.08} className="text-neutral-400" />
                <text x={x} y={h - 4} textAnchor="middle" className="fill-neutral-400" style={{ fontSize: 10 }}>{t}s</text>
              </g>
            );
          })}
          {valueLabels.map(v => {
            const y = padding.top + plotH - (v / maxY) * plotH;
            return (
              <g key={`v-${v}`}>
                <line x1={padding.left} y1={y} x2={padding.left + plotW} y2={y} stroke="currentColor" strokeWidth={0.5} opacity={0.08} className="text-neutral-400" />
                <text x={padding.left - 8} y={y + 3} textAnchor="end" className="fill-neutral-400" style={{ fontSize: 10 }}>{v}</text>
              </g>
            );
          })}
          <line x1={padding.left} y1={targetY} x2={padding.left + plotW} y2={targetY} stroke="currentColor" strokeWidth={1} strokeDasharray="4 4" opacity={0.2} className="text-neutral-500" />
          {/* The named springs, for reference; the closest one is darker. */}
          {presetResults.map(p => (
            <path key={p.name} d={toPath(p.result.samples)} fill="none" stroke="currentColor" strokeWidth={1.25}
              opacity={p.name === near ? 0.45 : 0.18} className="text-neutral-500 dark:text-neutral-400" />
          ))}
          <path d={toPath(data.samples)} fill="none" stroke={ACCENT} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
      <div className="flex items-center gap-4 mt-2 flex-wrap text-[10px] text-neutral-400">
        <div className="flex items-center gap-1.5">
          <div className="w-3 h-0.5 rounded-full bg-neutral-400" />
          Named springs
        </div>
        <div className="flex items-center gap-1.5 font-medium" style={{ color: ACCENT }}>
          <div className="w-3 h-0.5 rounded-full" style={{ backgroundColor: ACCENT }} />
          Your spring
        </div>
      </div>
    </div>
  );
}

// =============================================================================
// CODE OUTPUT
// =============================================================================

type CodeFormat = "framer" | "spring" | "css";

interface CodeOutputProps {
  config: PhysicsConfig;
}

function CodeOutput({ config }: CodeOutputProps) {
  const [activeFormat, setActiveFormat] = useState<CodeFormat>("framer");
  const [copied, setCopied] = useState(false);

  const tokenNote = config.preset !== "custom" ? `// Same as spring.${config.preset} in motion.ts\n` : "";

  const framerCode = useMemo(() => `${tokenNote}const springConfig = {
  type: "spring",
  stiffness: ${config.stiffness},
  damping: ${config.damping},
};

// Hover
<motion.div whileHover={{ scale: 1.05 }} transition={springConfig}>
  <Button>Hover me</Button>
</motion.div>

// Enter
<motion.div
  initial={{ opacity: 0, y: 12 }}
  animate={{ opacity: 1, y: 0 }}
  transition={springConfig}
>
  <Card>Your content</Card>
</motion.div>`, [config, tokenNote]);

  // react-spring's tension/friction are the same physics as stiffness/damping.
  const springCode = useMemo(() => `import { useSpring, animated } from "@react-spring/web";

${tokenNote}const springConfig = { tension: ${config.stiffness}, friction: ${config.damping} };

// Hover
function HoverButton() {
  const [style, api] = useSpring(() => ({ scale: 1, config: springConfig }));
  return (
    <animated.div
      style={style}
      onMouseEnter={() => api.start({ scale: 1.05 })}
      onMouseLeave={() => api.start({ scale: 1 })}
    >
      <Button>Hover me</Button>
    </animated.div>
  );
}

// Enter
function EnterCard() {
  const style = useSpring({ from: { opacity: 0, y: 12 }, to: { opacity: 1, y: 0 }, config: springConfig });
  return <animated.div style={style}><Card>Your content</Card></animated.div>;
}`, [config, tokenNote]);

  // The spring itself, traced into a linear() easing: same curve, overshoot
  // included, over the time it takes to settle.
  const cssCode = useMemo(() => {
    const { easing, durationMs } = springToLinear(simulateSpring(config));
    return `/* stiffness ${config.stiffness}, damping ${config.damping}${config.preset !== "custom" ? ` (spring.${config.preset})` : ""}
   Traced from the spring: settles in ${durationMs}ms.
   linear() works in all current browsers; older ones fall back to ease-out. */
:root {
  --spring-duration: ${durationMs}ms;
  --spring-easing: ease-out;
}
@supports (transition-timing-function: linear(0, 1)) {
  :root {
    --spring-easing: ${easing};
  }
}

/* Hover */
.hover-button {
  transition: transform var(--spring-duration) var(--spring-easing);
}
.hover-button:hover {
  transform: scale(1.05);
}

/* Enter */
@starting-style {
  .enter-card { opacity: 0; transform: translateY(12px); }
}
.enter-card {
  transition:
    opacity 200ms ease-out,
    transform var(--spring-duration) var(--spring-easing);
}`;
  }, [config]);

  const currentCode =
    activeFormat === "spring" ? springCode : activeFormat === "css" ? cssCode : framerCode;

  const copyToClipboard = useCallback(async () => {
    const code = currentCode;
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      const textArea = document.createElement("textarea");
      textArea.value = code;
      document.body.appendChild(textArea);
      textArea.focus();
      textArea.select();
      document.execCommand("copy");
      document.body.removeChild(textArea);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [currentCode]);

  const tabs = [
    { id: "framer" as const, label: "Framer", icon: <svg viewBox="0 0 14 21" fill="currentColor" className="w-3 h-3"><path d="M0 0h14v7H7L0 0zm0 7h7l7 7H7v7L0 14V7z"/></svg> },
    { id: "spring" as const, label: "Spring", icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-3 h-3"><path d="M12 2a10 10 0 1 0 10 10" strokeLinecap="round"/><path d="M12 2a7 7 0 0 1 7 7" strokeLinecap="round"/></svg> },
    { id: "css" as const, label: "CSS", icon: <svg viewBox="0 0 24 24" fill="currentColor" className="w-3 h-3"><path d="M4.192 3.143h15.615l-1.42 16.034-6.404 1.812-6.369-1.813L4.192 3.143zm5.53 7.248l-.204-2.29 7.158-.005.208-2.256-9.974-.004.581 6.559h6.69l-.292 3.1-2.902.777-2.893-.777-.187-2.106h-2.29l.37 4.158L12 18.854l3.995-1.12.572-6.344H9.722z"/></svg> },
  ];

  return (
    <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden">
      {/* Header: title + tabs */}
      <div className="px-3 py-2.5 border-b border-neutral-100 dark:border-neutral-800 overflow-x-auto">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-xs font-semibold text-neutral-900 dark:text-white">Export Code</h3>
        </div>
        <Tabs
          value={activeFormat}
          onValueChange={(value) => setActiveFormat(value as CodeFormat)}
          items={tabs.map(tab => ({
            value: tab.id,
            label: <span className="flex items-center justify-center gap-1.5">{tab.icon}{tab.label}</span>,
            content: <div></div>, // Empty content since we render code separately
          }))}
          className="w-full [&_[role=tablist]]:w-full [&_[role=tab]]:flex-1 [&_[role=tab]]:text-center"
        />
      </div>

      {/* Code block with inline copy button */}
      <div className="relative bg-neutral-950">
        <Button
          onClick={copyToClipboard}
          variant="ghost"
          size="sm"
          className="absolute top-2 right-2 p-1.5 h-auto w-auto min-w-0 bg-neutral-800 hover:bg-neutral-700 text-neutral-400 hover:text-neutral-200 z-10"
          aria-label="Copy code"
        >
          {copied ? (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
          ) : (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
          )}
        </Button>
        <pre className="p-3 pr-10 text-[10px] font-mono text-neutral-200 leading-relaxed overflow-x-auto">
          <code>{currentCode}</code>
        </pre>
      </div>
    </div>
  );
}

// =============================================================================
// =============================================================================
// MAIN PLAYGROUND
// =============================================================================

function ShareButton() {
  const [copied, setCopied] = useState(false);
  const copy = useCallback(async () => {
    await navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, []);
  return (
    <Button
      onClick={copy}
      variant="ghost"
      size="md"
      className="w-full border border-neutral-200 dark:border-neutral-700"
      success={copied}
    >
      {copied ? "Copied link" : "Copy link to this spring"}
    </Button>
  );
}

function parseUrlConfig(): { config?: PhysicsConfig; demo?: string } {
  if (typeof window === "undefined") return {};
  const p = new URLSearchParams(window.location.search);
  const result: { config?: PhysicsConfig; demo?: string } = {};

  const preset = p.get("preset");
  if (preset && preset in presets) {
    result.config = { ...presets[preset as SpringName], preset: preset as SpringName };
  } else {
    // Older links may also carry m (mass) and b (bounce); they're ignored now
    // that every spring uses mass 1.
    const s = Number(p.get("s")), d = Number(p.get("d"));
    if (s > 0 || d > 0) {
      result.config = {
        stiffness: s > 0 ? s : defaultConfig.stiffness,
        damping: d > 0 ? d : defaultConfig.damping,
        preset: "custom",
      };
    }
  }

  const demo = p.get("demo");
  if (demo && demoOptions.some(o => o.key === demo)) result.demo = demo;

  return result;
}

function updateUrl(config: PhysicsConfig, demoKey: string) {
  if (typeof window === "undefined") return;
  const p = new URLSearchParams();
  if (config.preset !== "custom") {
    p.set("preset", config.preset);
  } else {
    p.set("s", String(config.stiffness));
    p.set("d", String(config.damping));
  }
  if (demoKey !== "button") p.set("demo", demoKey);
  const qs = p.toString();
  const url = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
  window.history.replaceState(null, "", url);
}

export default function PhysicsPlayground() {
  // Start from the default on both server and client, then apply a shared
  // link's settings after mount; reading the URL during render made the
  // server and client disagree.
  const [config, setConfig] = useState<PhysicsConfig>(defaultConfig);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playCount, setPlayCount] = useState(0);
  const [autoReplay, setAutoReplay] = useState(false);
  const [demoKey, setDemoKey] = useState("button");
  const [urlRead, setUrlRead] = useState(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    const parsed = parseUrlConfig();
    /* eslint-disable react-hooks/set-state-in-effect -- the URL only exists on the client */
    if (parsed.config) setConfig(parsed.config);
    if (parsed.demo) setDemoKey(parsed.demo);
    setUrlRead(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  // Keep the URL in sync, once the shared settings have been read from it.
  useEffect(() => {
    if (urlRead) updateUrl(config, demoKey);
  }, [config, demoKey, urlRead]);

  const handlePreset = useCallback((key: string) => {
    setConfig({ ...presets[key as SpringName], preset: key as SpringName });
  }, []);

  const handleSlider = useCallback((key: "stiffness" | "damping", value: number) => {
    setConfig(prev => {
      const next = { ...prev, [key]: value };
      // Landing back on a named spring's exact values selects it again.
      const match = presetOrder.find(n => presets[n].stiffness === next.stiffness && presets[n].damping === next.damping);
      return { ...next, preset: match ?? "custom" };
    });
  }, []);

  const play = useCallback(() => {
    setIsPlaying(true);
    setPlayCount((c) => c + 1);
    setTimeout(() => setIsPlaying(false), 1500);
  }, []);

  useEffect(() => {
    if (autoReplay) {
      // The first play happens in the toggle handler; this only keeps time.
      intervalRef.current = setInterval(play, 3000);
    } else if (intervalRef.current) {
      clearInterval(intervalRef.current);
    }
    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
  }, [autoReplay, play]);

  const sliders = [
    { key: "stiffness" as const, label: "Stiffness", min: 50, max: 1000, step: 10, hint: "How hard it pulls toward the target. Higher is faster." },
    { key: "damping" as const, label: "Damping", min: 4, max: 80, step: 0.5, hint: "How much it resists. Low wobbles, high creeps in." },
  ];

  return (
    <div className="min-h-screen bg-neutral-50 dark:bg-neutral-950">
      <main className="max-w-7xl mx-auto px-6 py-8 space-y-8">
        {/* Sidebar + Preview Area */}
        <section className="grid grid-cols-1 lg:grid-cols-[340px_1fr] gap-6 items-start">
          {/* Left sidebar — Controls (order-2 on mobile so preview shows first) */}
          <div className="flex flex-col gap-4 order-2 lg:order-1">
            <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-4">
              <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">Fine-tune</h3>
              {sliders.map(s => (
                <div key={s.key}>
                  <div className="flex justify-between mb-1.5">
                    <span className="text-xs font-medium text-neutral-700 dark:text-neutral-300 flex items-center gap-1.5">
                      {s.label}
                      <span className="relative group">
                        <span className="inline-flex items-center justify-center w-3.5 h-3.5 rounded-full border border-neutral-300 dark:border-neutral-600 text-[9px] text-neutral-400 cursor-help leading-none">i</span>
                        <span className="absolute left-full top-1/2 -translate-y-1/2 ml-2 px-2.5 py-1.5 text-[11px] leading-snug text-white bg-neutral-800 dark:bg-neutral-700 rounded-lg shadow-lg whitespace-normal w-48 opacity-0 translate-x-1 pointer-events-none group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-200 z-20">
                          {s.hint}
                        </span>
                      </span>
                    </span>
                    <span className="text-xs text-neutral-400 font-mono">{config[s.key]}</span>
                  </div>
                  <input
                    type="range"
                    min={s.min} max={s.max} step={s.step}
                    value={config[s.key]}
                    aria-label={s.label}
                    onChange={e => handleSlider(s.key, Number(e.target.value))}
                    className="w-full h-1.5 bg-neutral-200 dark:bg-neutral-700 rounded-full appearance-none cursor-pointer
                      [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:w-3.5
                      [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-neutral-900 dark:[&::-webkit-slider-thumb]:bg-white
                      [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:shadow-sm"
                  />
                </div>
              ))}
            </div>
            <ShareButton />
            <CodeOutput config={config} />
          </div>

          {/* Right — Preview area (order-1 on mobile so it shows first) */}
          <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden order-1 lg:order-2">
            {/* Header bar */}
            <div className="px-5 py-3 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-neutral-900 dark:text-white mb-0.5">Compare</h2>
                <p className="text-[11px] text-neutral-400">Same component, different physics</p>
              </div>
              <div className="flex items-center gap-2">
                <Toggle
                  checked={autoReplay}
                  onChange={(on) => {
                    setAutoReplay(on);
                    if (on) play();
                  }}
                  size="sm"
                  aria-label="Auto-replay animations"
                />
                <span className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                  {autoReplay ? "Auto-replay on" : "Auto-replay off"}
                </span>
              </div>
            </div>

            {/* Component selector */}
            <div className="px-5 py-2 border-b border-neutral-100 dark:border-neutral-800 overflow-x-auto scrollbar-none">
              <Tabs
                value={demoKey}
                onValueChange={setDemoKey}
                items={demoOptions.map(opt => ({
                  value: opt.key,
                  label: opt.label,
                  content: <div></div>, // Empty content since we render the demo separately
                }))}
                className="w-max"
              />
            </div>

            {/* Custom preview (big) — click to play */}
            <div className="p-4">
              <Button
                onClick={play}
                variant="ghost"
                className="w-full h-56 mb-4 border border-neutral-100 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 rounded-xl p-0 hover:border-indigo-300 dark:hover:border-indigo-700 relative overflow-hidden group"
              >
                {(() => {
                  const Demo = demoComponents[demoKey] || ToastDemo;
                  const springTransition = { type: "spring" as const, stiffness: config.stiffness, damping: config.damping, mass: 1 };
                  return (
                    <div className="w-full h-full flex items-center justify-center scale-125">
                      <div className="w-full max-w-sm h-full">
                        <Demo isPlaying={isPlaying} playCount={playCount} color={ACCENT} springTransition={springTransition} />
                      </div>
                    </div>
                  );
                })()}
                <div className="absolute bottom-2 left-3">
                  <span className="text-[10px] font-semibold text-neutral-500 bg-white/80 dark:bg-neutral-900/80 px-2 py-0.5 rounded-full backdrop-blur-sm">
                    {config.preset === "custom" ? "Your spring" : presetMeta[config.preset].label}
                  </span>
                </div>
                <div className="absolute bottom-2 right-3 opacity-0 group-hover:opacity-100 transition-opacity">
                  <span className="text-[10px] font-medium text-indigo-500 bg-white/80 dark:bg-neutral-900/80 px-2 py-0.5 rounded-full backdrop-blur-sm">
                    Click to play
                  </span>
                </div>
              </Button>

              {/* The five named springs from motion.ts */}
              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3">
                {presetOrder.map((key) => {
                  const p = presets[key];
                  const meta = presetMeta[key];
                  const isActive = config.preset === key;
                  const Demo = demoComponents[demoKey] || ToastDemo;
                  const springTransition = { type: "spring" as const, stiffness: p.stiffness, damping: p.damping, mass: 1 };
                  return (
                    <Button
                      key={key}
                      aria-pressed={isActive}
                      aria-label={`${meta.label}: ${meta.description}`}
                      onClick={() => {
                        handlePreset(key);
                        play();
                      }}
                      variant="ghost"
                      className={`relative text-left w-full h-auto p-0 border-2 overflow-hidden transition-colors ${
                        isActive
                          ? "border-indigo-500 dark:border-indigo-400 shadow-md shadow-indigo-500/10"
                          : "border-neutral-200 dark:border-neutral-800 hover:border-neutral-300 dark:hover:border-neutral-700"
                      } bg-neutral-50 dark:bg-neutral-950 rounded-xl`}
                    >
                      <div className="h-28 relative overflow-hidden">
                        <Demo isPlaying={isPlaying} playCount={playCount} color={ACCENT} springTransition={springTransition} />
                        <div className="absolute bottom-2 left-2">
                          <span className="text-[10px] font-semibold bg-white/80 dark:bg-neutral-900/80 px-2 py-0.5 rounded-full backdrop-blur-sm text-neutral-700 dark:text-neutral-300">
                            {meta.label}
                          </span>
                        </div>
                      </div>
                    </Button>
                  );
                })}
              </div>

              {/* Spring Curve */}
              <div className="mt-4">
                <SpringCurveDetail config={config} />
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
