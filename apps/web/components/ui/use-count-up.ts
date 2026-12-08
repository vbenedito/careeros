"use client";

import { useLayoutEffect, useRef, useState } from "react";
import {
  COUNT_UP_MS,
  type CountSpec,
  countUpValue,
  formatCount,
  shouldCountUp,
} from "@/lib/ui/count-up";

/**
 * RDS-04: the text to show for a stat. It is `finalText` except while a count-up runs after the
 * number changed; `animating` is true only then. No count-up on first render or under reduced motion.
 */
export function useCountUp(count: CountSpec | undefined, finalText: string) {
  const [frame, setFrame] = useState<string | null>(null);
  const shown = useRef<CountSpec | null>(count ?? null);
  const current = useRef<number | null>(count ? count.target : null);
  const kind = count?.kind;
  const target = count?.target;

  // A layout effect runs before paint, so the new final value is never shown for one frame.
  useLayoutEffect(() => {
    const next = kind !== undefined && target !== undefined ? { kind, target } : null;
    const previous = shown.current;
    shown.current = next;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const from = current.current;
    if (!next || from === null || !shouldCountUp(previous, next, reduced)) {
      current.current = next ? next.target : null;
      setFrame(null);
      return;
    }
    const start = performance.now();
    setFrame(formatCount(next, from));
    let raf = 0;
    const tick = (now: number) => {
      const value = countUpValue(from, next.target, now - start);
      current.current = value;
      if (now - start >= COUNT_UP_MS) {
        setFrame(null);
        return;
      }
      setFrame(formatCount(next, value));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [kind, target]);

  return { text: frame ?? finalText, animating: frame !== null };
}
