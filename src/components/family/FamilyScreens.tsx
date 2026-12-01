import { useCallback, useRef, type ReactNode } from "react";
import {
  useLocation,
  useNavigate,
  useNavigationType,
  useOutlet,
} from "react-router";
import { AnimatePresence, motion, useReducedMotion, type Variants } from "framer-motion";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import type { FamilySection } from "@/components/family/types";

/**
 * Family Health screens are real routes:
 *
 *   /family-health                          dashboard            (level 0)
 *   /family-health/members                  members list         (level 1)
 *   /family-health/health-records           family records       (level 1)
 *   /family-health/reports                  family reports       (level 1)
 *   /family-health/:memberId                member profile       (level 2)
 *   /family-health/:memberId/analytics      health analytics     (level 3)
 *   /family-health/:memberId/:section       member section       (level 3)
 *
 * `FamilyHealthLayout` keeps the header and footer mounted and animates the
 * whole screen that the router swaps in. Back navigation uses `navigate(-1)`
 * whenever the screen was opened from its parent (recorded in history state),
 * so history never gains a duplicate entry for the screen you just left. A
 * directly opened URL falls back to a `replace` to its parent, which keeps
 * Back safe without creating a loop.
 */
const EASE = [0.22, 1, 0.36, 1] as const;

export const familyPaths = {
  dashboard: "/family-health",
  members: "/family-health/members",
  healthRecords: "/family-health/health-records",
  reports: "/family-health/reports",
  member: (memberId: string) => `/family-health/${memberId}`,
  analytics: (memberId: string) => `/family-health/${memberId}/analytics`,
  section: (memberId: string, section: FamilySection) =>
    `/family-health/${memberId}/${section}`,
};

const STATIC_FAMILY_SCREENS = new Set(["members", "health-records", "reports"]);

function familyDepth(pathname: string) {
  const rest = pathname.replace(/^\/family-health\/?/, "").split("/").filter(Boolean);
  if (rest.length === 0) return 0;
  if (rest.length > 1) return 3;
  return STATIC_FAMILY_SCREENS.has(rest[0]) ? 1 : 2;
}

type Direction = 1 | -1;

const screenVariants: Variants = {
  enter: (direction: Direction) => ({
    opacity: 0,
    x: direction > 0 ? "16%" : "-16%",
  }),
  center: {
    opacity: 1,
    x: 0,
    transition: { duration: 0.36, ease: EASE },
  },
  exit: (direction: Direction) => ({
    opacity: 0,
    x: direction > 0 ? "-9%" : "9%",
    transition: { duration: 0.16, ease: "easeIn" },
  }),
};

const fadeVariants: Variants = {
  enter: { opacity: 0 },
  center: { opacity: 1, transition: { duration: 0.25, ease: EASE } },
  exit: { opacity: 0, transition: { duration: 0.12, ease: "easeIn" } },
};

/**
 * Direction is derived from the router's navigation type plus the screen
 * depth, so both the header Back button and the browser/device Back gesture
 * play the same reverse slide. The result is memoised per history entry so
 * StrictMode's double render never flips an animation mid-flight.
 */
function useScreenDirection(pathname: string) {
  const location = useLocation();
  const navigationType = useNavigationType();
  const depth = familyDepth(pathname);
  const memory = useRef<{ key: string; depth: number; direction: Direction }>({
    key: location.key,
    depth,
    direction: 1,
  });

  if (memory.current.key !== location.key) {
    const previousDepth = memory.current.depth;
    const backwards = navigationType === "POP" && depth <= previousDepth;
    memory.current = {
      key: location.key,
      depth,
      direction: backwards ? -1 : 1,
    };
  }

  return memory.current.direction;
}

/** Navigate inside Family Health and record where the screen was opened from. */
export function useFamilyNavigate() {
  const navigate = useNavigate();
  const { pathname } = useLocation();

  return useCallback(
    (to: string) => {
      if (to === pathname) return;
      navigate(to, { state: { familyFrom: pathname } });
    },
    [navigate, pathname],
  );
}

/**
 * Back control behaviour:
 * - Opened from the parent screen → pop the history entry (`navigate(-1)`) so
 *   the parent is shown again and no duplicate entry is created.
 * - Opened directly from a URL → replace with the parent, which is a safe
 *   fallback that can never reopen the screen in a loop.
 */
export function useFamilyBack(fallback: string) {
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { familyFrom?: string } | null)?.familyFrom;

  return useCallback(() => {
    if (from) {
      navigate(-1);
      return;
    }
    navigate(fallback, { replace: true });
  }, [fallback, from, navigate]);
}

export function FamilyHealthLayout() {
  const { pathname } = useLocation();
  const outlet = useOutlet();
  const direction = useScreenDirection(pathname);
  const reducedMotion = useReducedMotion();

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Navbar />
      <main className="flex-1 overflow-x-clip">
        <AnimatePresence initial={false} mode="wait" custom={direction}>
          <motion.div
            key={pathname}
            custom={direction}
            variants={reducedMotion ? fadeVariants : screenVariants}
            initial="enter"
            animate="center"
            exit="exit"
            className="w-full will-change-transform"
          >
            {outlet}
          </motion.div>
        </AnimatePresence>
      </main>
      <Footer />
    </div>
  );
}

/** In-page detail panel used by the admin console. */
export function FamilySlidePanel({ children }: { children: ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, x: 32 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 32 }}
      transition={{ duration: 0.28, ease: EASE }}
    >
      {children}
    </motion.div>
  );
}
