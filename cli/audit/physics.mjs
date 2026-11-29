/**
 * Spring physics for the audit.
 *
 * Stiffness, damping and mass are hard to compare by eye: 300/30 and 520/40
 * look unrelated but feel almost the same. So every spring is turned into two
 * numbers a person can feel:
 *
 *   settleMs   how long until it has visibly arrived (within 1% and staying)
 *   overshoot  how far past the target it travels, as a fraction of the move
 *
 * The step response is simulated rather than solved in closed form so that
 * overdamped, critically damped and underdamped springs all go through the
 * same code, the same way Framer Motion integrates them.
 */

/** Framer Motion's defaults when a spring leaves a value out. */
export const FRAMER_DEFAULTS = { stiffness: 100, damping: 10, mass: 1 };

const DT = 1 / 2000; // seconds; small enough for very stiff springs
const MAX_T = 12; // seconds; anything slower than this is effectively stuck
const SETTLE_BAND = 0.01; // 1% of the distance travelled

/**
 * Simulate a unit step (0 → 1) and measure how it feels.
 * @param {{stiffness:number, damping:number, mass:number}} s
 * @returns {{settleMs:number, overshoot:number, zeta:number}}
 */
export function feel({ stiffness, damping, mass }) {
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));
  let x = 0;
  let v = 0;
  let peak = 0;
  let lastOutside = 0;
  for (let t = 0; t < MAX_T; t += DT) {
    // Semi-implicit Euler: stable for stiff springs at this step size.
    const a = (-stiffness * (x - 1) - damping * v) / mass;
    v += a * DT;
    x += v * DT;
    if (x > peak) peak = x;
    if (Math.abs(x - 1) > SETTLE_BAND) lastOutside = t + DT;
  }
  return {
    settleMs: Math.round(lastOutside * 1000),
    overshoot: Math.max(0, peak - 1),
    zeta,
  };
}

/**
 * Framer Motion also accepts springs described by `duration` / `visualDuration`
 * and `bounce`. Convert them to physical values so they can be compared with
 * everything else. Mass is 1; damping ratio is 1 - bounce (Framer's own
 * definition); stiffness is searched so the spring settles in the requested
 * time. The result is an approximation and is reported as one.
 * @param {{duration?:number, visualDuration?:number, bounce?:number}} s seconds
 */
export function fromDurationBounce({ duration, visualDuration, bounce = 0.25 }) {
  const target = (visualDuration ?? duration ?? 0.8) * 1000;
  const zeta = Math.max(0.05, 1 - bounce);
  let lo = 1;
  let hi = 20000;
  for (let i = 0; i < 40; i++) {
    const k = Math.sqrt(lo * hi);
    const c = 2 * zeta * Math.sqrt(k);
    if (feel({ stiffness: k, damping: c, mass: 1 }).settleMs > target) lo = k;
    else hi = k;
  }
  const stiffness = Math.round(Math.sqrt(lo * hi));
  return { stiffness, damping: Math.round(2 * zeta * Math.sqrt(stiffness) * 10) / 10, mass: 1 };
}

/**
 * How different two feels are, in "just noticeable" units. Under 1 reads as
 * the same motion; above 2 is clearly a different personality.
 * Settle time is compared on a log scale (200ms vs 300ms matters more than
 * 1200ms vs 1300ms); overshoot is compared in 8-point steps.
 */
export function feelDistance(a, b) {
  const time = Math.abs(Math.log(Math.max(a.settleMs, 1) / Math.max(b.settleMs, 1))) / Math.log(1.35);
  const over = Math.abs(a.overshoot - b.overshoot) / 0.08;
  return Math.hypot(time, over);
}
