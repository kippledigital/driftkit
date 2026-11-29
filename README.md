# DriftKit

**Motion-first UI components. Beautiful physics. Copy, paste, ship.**

A premium collection of **49+ React components** built with spring physics at their core. Every interaction feels natural — no easing curves, no keyframes, just physics-based motion that responds to user intent.

[![React 19](https://img.shields.io/badge/React-19.2-61dafb?logo=react)](https://react.dev)
[![Framer Motion 12](https://img.shields.io/badge/Framer%20Motion-12.34-ff69b4?logo=framer)](https://www.framer.com/motion/)
[![Tailwind v4](https://img.shields.io/badge/Tailwind-v4-38bdf8?logo=tailwindcss)](https://tailwindcss.com)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178c6?logo=typescript)](https://typescriptlang.org)
[![MIT License](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

## Philosophy

- **Motion IS the design** — not decoration bolted on afterward
- **Spring physics over bezier curves** — interactive elements should feel physical
- **Interruptible animations** — hover mid-press? It should feel smooth, not jarring
- **Reduced motion respected** — motion degrades to a short crossfade, decorative loops switch off
- **Copy, don't install** — grab the code, make it yours, customize freely

---

## Motion system

Every component draws its motion from one file, [`src/components/motion.ts`](src/components/motion.ts), so the whole library moves like one family and a single edit retunes everything.

| Token | Use it for | Feel |
|---|---|---|
| `snappy` | toggles, presses, indicators | fast, lands without wobble |
| `smooth` | dialogs, popovers, tab content | the default; a hint of settle |
| `gentle` | drawers, carousels, big moves | no overshoot over long distances |
| `bouncy` | moments of delight | visible overshoot, one per screen |
| `wobbly` | decorative jelly only | never on UI someone is waiting on |

Two rules sit on top of the tokens:

- **Enter with a spring, exit with a tween.** People wait for things to appear; they've already moved on when they dismiss them.
- **Sizes never overshoot.** A panel whose height overshoots shows a gap under its content, so height and width use `gentle` (or `snappy` for small things).
- **Reduced motion is a first-class state.** `useMotionPrefs()` swaps travel for a short crossfade when someone asks for less motion.

Overlays (Dialog, Drawer, Command Palette, Expandable Card) also share [`overlay.ts`](src/components/overlay.ts): focus trap and restore, Escape that closes only the topmost layer, and scroll lock without a layout jump.

Copying a component? Copy `motion.ts` (and `overlay.ts` for overlays) into the same folder. Each component's docs page says which it needs.

### Motion audit

Springs drift. Someone types `stiffness: 300, damping: 30` instead of using a token, and a year later there are dozens of near-identical configs. `driftkit audit` finds them in any React codebase:

```bash
npx driftkit audit src
```

It reads every `.ts`, `.tsx`, `.js` and `.jsx` file, finds each spring and tween, and simulates every spring to measure how it *feels*: how long it takes to settle and how far it overshoots. Then it says which token each one should become. Two configs that look different but feel the same are grouped together.

```
Springs  89 hand-written springs using 32 different configs. 30 of those configs feel like one of your 5 tokens.
  snappy   ███████                    25 uses · 7 configs
  smooth   ████████████               46 uses · 10 configs
  gentle   ██                          9 uses · 9 configs  (3 only roughly)
  …
What to change
  300/30       ×24  270ms, 0% overshoot        → use spring.smooth
  500/30/m0.5  ×15  187ms, 0% overshoot        → use spring.snappy
```

That's DriftKit's own components before the motion system. Today the same command reports none, for springs or tweens: everything comes from a token or is marked as custom on purpose.

- **Your tokens, not ours.** If your code exports a `spring` map like `motion.ts`, the audit uses it (or pass `--tokens <file>`). Otherwise it compares against DriftKit's five.
- **It checks the tokens too.** It warns when two tokens feel almost the same, because then nobody can say which one to use. (It caught DriftKit's own `snappy` and `smooth` settling 50ms apart; `smooth` was retuned.)
- **Loops are left alone.** Anything with `repeat` is a loop, and its duration is a speed rather than a transition, so it isn't reported.
- **Custom on purpose.** Put `// driftkit-audit-ignore: reason` above a spring that should stay custom, like a decorative effect.
- **CI.** `--fail-on-literal` exits with code 1 if any hand-written spring remains, and `--md` writes a Markdown report. [`checks.yml`](.github/workflows/checks.yml) runs both on every pull request.

It needs `typescript` installed in the project, to parse the files. The math is in [`cli/audit/physics.mjs`](cli/audit/physics.mjs).

---

## ✦ Showpieces

**Advanced components that push beyond standard UI**

| Component | Description |
|-----------|-------------|
| **[Typewriter](src/components/typewriter.tsx)** | Characters settle with spring physics. Loop mode cycles through phrases |
| **[Magnetic Dock](src/components/magnetic-dock.tsx)** | macOS-style fisheye magnification with cursor proximity |
| **[Magnetic Button](src/components/magnetic-button.tsx)** | Subtle cursor pull with spring physics (max 8px displacement) |
| **[Cursor Glow Card](src/components/glow-card.tsx)** | Radial spotlight follows cursor with zero re-renders |
| **[Number Ticker](src/components/number-ticker.tsx)** | Slot machine digit rolling — direction-aware with physics |
| **[Morphing Hamburger](src/components/morphing-hamburger.tsx)** | Three lines fold into X with per-line spring animation |
| **[Staggered List](src/components/staggered-list.tsx)** | Cascading entrance with 3 animation variants |
| **[Mode Switcher](src/components/mode-switcher.tsx)** | Sun↔moon SVG morph + iris wipe theme transition |
| **[Parallax Tilt Card](src/components/parallax-tilt-card.tsx)** | 3D perspective tilt with multi-depth layers |
| **[Swipe Cards](src/components/swipe-cards.tsx)** | Tinder-style card stack with drag-to-dismiss physics |
| **[Marquee](src/components/marquee.tsx)** | Infinite scroll with edge fade and variable speed |
| **[Gradient Border](src/components/gradient-border.tsx)** | Rotating conic gradient border with soft glow |
| **[Spotlight](src/components/spotlight.tsx)** | Animated light beam sweeps across content |
| **[Ripple Button](src/components/ripple-button.tsx)** | Material-style click ripple with spring physics |
| **[Scroll Reveal](src/components/scroll-reveal.tsx)** | Viewport-triggered entrance animations |
| **[Text Shimmer](src/components/text-shimmer.tsx)** | Animated gradient sweep across text |
| **[Wobble Card](src/components/wobble-card.tsx)** | Jelly-like hover with low-damping spring overshoot |
| **[Animated Tabs](src/components/animated-tabs.tsx)** | Tab indicator blob morphs with layout animation |
| **[Command Palette](src/components/command-palette.tsx)** | ⌘K modal with fuzzy search and keyboard nav |
| **[Expandable Card](src/components/expandable-card.tsx)** | Shared layout animation — compact to detail morph |
| **[Cursor Trail](src/components/cursor-trail.tsx)** | Decorative dots with staggered spring decay |
| **[Liquid Button](src/components/liquid-button.tsx)** | SVG blob shape that morphs toward cursor |
| **[Animated Counter](src/components/animated-counter.tsx)** | Count-up animation when scrolled into view |
| **[Progress Ring](src/components/progress-ring.tsx)** | Circular progress with spring overshoot |
| **[Spring Carousel](src/components/spring-carousel.tsx)** | Drag-to-navigate with spring snap physics |
| **[Parallax Scroll](src/components/parallax-scroll.tsx)** | Multi-speed scrolling with spring smoothing |
| **[Morphing Shape](src/components/morphing-shape.tsx)** | SVG path morphs between geometric shapes |
| **[Schedule Picker](src/components/schedule-picker.tsx)** | Weekly availability with expandable time slots |
| **[Date Range Picker](src/components/date-range-picker.tsx)** | Two-date selector with spring calendar dropdown |
| **[Multi Select](src/components/multi-select.tsx)** | Tag input with spring entrance/exit animations |
| **[Stepper](src/components/stepper.tsx)** | Multi-step form with animated progress |
| **[Drawer](src/components/drawer.tsx)** | Side panel with spring slide and backdrop blur |
| **[Context Menu](src/components/context-menu.tsx)** | Right-click menu with keyboard shortcuts |
| **[Popover](src/components/popover.tsx)** | Smart-positioning tooltip with spring entrance |
| **[Breadcrumbs](src/components/breadcrumbs.tsx)** | Navigation breadcrumbs with click interactions |
| **[Badge](src/components/badge.tsx)** | Labels, tags, and notification badges with pulse |

---

## Standard Components

**Essential UI building blocks enhanced with motion**

| Component | Description |
|-----------|-------------|
| **[Button](src/components/button.tsx)** | Hover lift, press sink, loading states with spring physics |
| **[Input](src/components/input.tsx)** | Floating label, focus ring, error shake, success checkmark |
| **[Toggle](src/components/toggle.tsx)** | Spring-animated switch with iOS-like press squish |
| **[Tabs](src/components/tabs.tsx)** | Direction-aware content slide with spring indicator |
| **[Accordion](src/components/accordion.tsx)** | Expandable sections with height animation |
| **[Dialog](src/components/dialog.tsx)** | Spring-in modal with backdrop blur and focus trap |
| **[Tooltip](src/components/tooltip.tsx)** | Spring pop-in with auto-flip positioning |
| **[Dropdown](src/components/dropdown.tsx)** | Origin-aware spring open with staggered children |
| **[Card](src/components/card.tsx)** | Hover lift + press sink with composable sub-components |
| **[Skeleton](src/components/skeleton.tsx)** | Shimmer loading with spring crossfade reveal |
| **[Toast](src/components/toast.tsx)** | Swipe-to-dismiss notifications with auto-dismiss |
| **[Nav Menu](src/components/nav-menu.tsx)** | Sliding indicator follows mouse with spring physics |

---

## Quick Start

### Prerequisites
- React 18+
- Framer Motion
- Tailwind CSS

```bash
npm install framer-motion
# Install Tailwind CSS if you haven't already
```

### Usage

**Copy any component file into your project:**

```tsx
// Example: Spring-powered button with hover lift
import { Button } from "@/components/button";

export function MyComponent() {
  return (
    <Button variant="default" size="md">
      Click me
    </Button>
  );
}
```

**Why springs instead of bezier curves?** Springs have no fixed duration — they respond to velocity and can be interrupted at any point, naturally blending into a new target. This makes hover→press→release feel alive instead of queued-up and robotic.

```tsx
// Every component uses consistent spring configs
const springs = {
  snappy: { type: "spring", stiffness: 500, damping: 30, mass: 0.5 },
  smooth: { type: "spring", stiffness: 300, damping: 30, mass: 1 },
  quick: { type: "spring", stiffness: 500, damping: 40, mass: 0.3 },
};
```

---

## Anti-AI-Slop Positioning

This library represents **human craft** in an AI-driven world:

- **Physics understanding** — Real spring math, not CSS approximations
- **Interaction design** — Thoughtful micro-interactions at every touchpoint  
- **Performance obsession** — GPU transforms, layout animation, tree-shakeable
- **Accessibility first** — `useReducedMotion`, focus management, ARIA labels
- **Designer-developer bridge** — Built by someone who designs *and* builds

**No generated code.** **No cookie-cutter patterns.** **Just physics-based motion that feels human.**

---

## Live Demo

**🚀 [View Interactive Demo →](https://driftkit.vercel.app)**

See all 49+ components in action with live code examples, spring configuration details, and copy-paste snippets.

---

## Contributing

We welcome contributions! Please see our [Contributing Guide](CONTRIBUTING.md) for details on:

- Development setup
- Component architecture
- Spring physics principles  
- Accessibility requirements
- Code style guidelines

---

## Credits

Built by **[Nikki Kipple](https://nikkikipple.com)** — design engineer, motion designer, and educator.

> *"Every pixel should have purpose, every transition should have physics, and every interaction should feel human."*

---

## License

[MIT License](LICENSE) — use it, modify it, ship it. 

Built with ❤️ for designers who build and developers who care about craft.

---

**DriftKit • Motion-first • 49+ Components • Copy & Paste • MIT License**