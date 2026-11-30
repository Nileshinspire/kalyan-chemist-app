import { useState, type ReactNode } from "react";
import { useLocation } from "react-router";
import { motion } from "framer-motion";

/**
 * Family Health screen transitions.
 *
 * The dashboard (level 0) and a member profile (level 1) are separate routes, so
 * the outgoing screen unmounts immediately. We animate the incoming screen from
 * the side the navigation came from: forward navigation slides in from the right,
 * Back slides in from the left. Direction is derived from the screen level, or
 * from an explicit intent set by the page before it navigates.
 *
 * Screens are resolved once per history entry (by `location.key`) so React
 * StrictMode remounts and re-renders never flip the direction mid-animation.
 */
const EASE = [0.22, 1, 0.36, 1] as const;

let pendingDirection: 1 | -1 | 0 = 0;
let lastKey: string | null = null;
let lastLevel = 0;
let lastDirection: 1 | -1 = 1;

/** Announce the next navigation direction before calling navigate(). */
export function setFamilyDirection(direction: 1 | -1) {
  pendingDirection = direction;
}

function resolveDirection(level: number, key: string): 1 | -1 {
  if (key === lastKey) return lastDirection;
  const direction: 1 | -1 = pendingDirection !== 0 ? pendingDirection : level < lastLevel ? -1 : 1;
  pendingDirection = 0;
  lastKey = key;
  lastLevel = level;
  lastDirection = direction;
  return direction;
}

export function FamilyScreen({ level, children }: { level: number; children: ReactNode }) {
  const { key } = useLocation();
  const [direction] = useState(() => resolveDirection(level, key));

  return (
    <motion.div
      initial={{ opacity: 0, x: direction * 26 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.34, ease: EASE }}
    >
      {children}
    </motion.div>
  );
}

/** In-page detail panel: slides in from the right, and back out on close. */
export function FamilySlidePanel({ children }: { children: ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, x: 36 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 36 }}
      transition={{ duration: 0.28, ease: EASE }}
    >
      {children}
    </motion.div>
  );
}
