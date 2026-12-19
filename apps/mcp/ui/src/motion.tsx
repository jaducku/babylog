/**
 * Motion (Framer Motion) pieces shared by the MCP App screens.
 *
 * Everything moves with transforms and opacity where it can: the host resizes the
 * iframe to the content height, so height animations are kept to small, local
 * things (a field opening, a row arriving or leaving). MotionConfig in main.tsx
 * turns animation off for people who ask for reduced motion.
 */
import { AnimatePresence, animate, m, type Transition, useReducedMotion } from "motion/react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { cn } from "@babylog/ui/utils";

export const SPRING: Transition = { type: "spring", stiffness: 520, damping: 38, mass: 0.8 };
export const SOFT: Transition = { type: "spring", stiffness: 300, damping: 30 };
export const EASE_OUT = [0.2, 0, 0, 1] as const;

/** Content that opens and closes in place (a form section, a panel). */
export function Collapse({ show, children, className }: { show: boolean; children: ReactNode; className?: string }) {
  return (
    <AnimatePresence initial={false}>
      {show && (
        <m.div
          key="c"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1, transition: { height: SOFT, opacity: { duration: 0.2, delay: 0.05 } } }}
          exit={{ height: 0, opacity: 0, transition: { height: { duration: 0.2, ease: EASE_OUT }, opacity: { duration: 0.12 } } }}
          className={cn("overflow-hidden", className)}
        >
          {children}
        </m.div>
      )}
    </AnimatePresence>
  );
}

/** A number that counts to its new value (tiles, totals). */
export function AnimatedNumber({ value, format = (n) => n.toLocaleString("ko-KR") }: { value: number; format?: (n: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const from = useRef(0);
  const reduce = useReducedMotion();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduce) {
      el.textContent = format(value);
      from.current = value;
      return;
    }
    const decimals = Number.isInteger(value) ? 0 : 1;
    const controls = animate(from.current, value, {
      duration: 0.6,
      ease: EASE_OUT,
      onUpdate: (v) => {
        el.textContent = format(Number(v.toFixed(decimals)));
      },
    });
    from.current = value;
    return () => controls.stop();
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <span ref={ref} className="tabular-nums">
      {format(reduce ? value : 0)}
    </span>
  );
}

/** Text that slides when it changes (a relative time, a label). */
export function SwapText({ text, className, dir = 1 }: { text: string; className?: string; dir?: 1 | -1 }) {
  return (
    <span className={cn("relative inline-grid overflow-hidden align-bottom", className)}>
      <AnimatePresence initial={false} mode="popLayout">
        <m.span
          key={text}
          initial={{ y: `${dir * 70}%`, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: `${-dir * 70}%`, opacity: 0 }}
          transition={SPRING}
          className="col-start-1 row-start-1"
        >
          {text}
        </m.span>
      </AnimatePresence>
    </span>
  );
}

/** The pill behind the chosen option of a segmented control; it slides between options. */
export function SegmentPill({ group, className }: { group: string; className?: string }) {
  return (
    <m.span
      layoutId={`pill-${group}`}
      transition={SPRING}
      aria-hidden="true"
      className={cn("bg-background dark:bg-input/50 absolute inset-0 rounded-md shadow-sm", className)}
    />
  );
}

export const useGroupId = () => useId().replace(/[^a-zA-Z0-9_-]/g, "");

/** A thin bar at the top of the view while a request runs longer than a moment. */
export function BusyBar({ busy }: { busy: boolean }) {
  const slow = useDelayed(busy, 150);
  return (
    <AnimatePresence>
      {slow && (
        <m.div
          key="bar"
          aria-hidden="true"
          className="pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5 overflow-hidden"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.25 } }}
        >
          <m.div
            className="bg-primary h-full w-2/5 rounded-full"
            initial={{ x: "-100%" }}
            animate={{ x: "250%" }}
            transition={{ duration: 0.9, ease: "easeInOut", repeat: Infinity }}
          />
        </m.div>
      )}
    </AnimatePresence>
  );
}

/** `value`, but switched on only after it has stayed on for `ms` (no flash for fast requests). */
export function useDelayed(value: boolean, ms: number): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!value) return setOn(false);
    const t = setTimeout(() => setOn(true), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return on;
}

/** Rows that come in one after another the first time a list shows. */
export const listItem = (i: number) => ({
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0, transition: { ...SOFT, delay: Math.min(i, 12) * 0.03 } },
});
