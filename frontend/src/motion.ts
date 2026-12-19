// Landing-page motion helpers (M6g). Everything here is decorative and degrades to a static page:
// - prefers-reduced-motion: no reveal, no count-up (final value), no parallax, no cycling, no autoplay;
// - no IntersectionObserver (old browsers, jsdom tests): content is shown as-is, numbers show their final value;
// - touch / coarse pointers: no parallax;
// - hidden tab: <html data-motion-paused> pauses every CSS animation, JS timers skip their ticks.
// Only transform and opacity are animated.

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

const hasWindow = typeof window !== "undefined";

export function prefersReducedMotion(): boolean {
  return hasWindow && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(prefersReducedMotion);
  useEffect(() => {
    if (!hasWindow || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const on = () => setReduced(mq.matches);
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, []);
  return reduced;
}

const canObserve = () => hasWindow && typeof window.IntersectionObserver === "function";

/** Mirror document.hidden onto <html data-motion-paused> so CSS animations pause while the tab is hidden. */
export function useMotionPauseWhenHidden() {
  useEffect(() => {
    if (typeof document === "undefined") return;
    const sync = () => document.documentElement.toggleAttribute("data-motion-paused", document.hidden);
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, []);
}

/** Fade/rise a block in once, the first time it enters the viewport. Blocks already on screen are left alone. */
export function useReveal<T extends HTMLElement>(enabled: boolean): RefObject<T | null> {
  const ref = useRef<T | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!enabled || !el || !canObserve() || prefersReducedMotion()) return;
    if (el.getBoundingClientRect().top < window.innerHeight * 0.92) return; // already visible: no flash
    el.dataset.reveal = "pending";
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        el.dataset.reveal = "in";
        io.disconnect();
      }
    }, { rootMargin: "0px 0px -8% 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [enabled]);
  return ref;
}

/** True once the element has been on screen (true immediately when observation is not possible). */
export function useSeenOnce<T extends HTMLElement>(): [(el: T | null) => void, boolean] {
  const [el, setEl] = useState<T | null>(null); // callback ref: the target may mount later (after data loads)
  const [seen, setSeen] = useState(() => !canObserve());
  useEffect(() => {
    if (seen || !el) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { setSeen(true); io.disconnect(); }
    }, { threshold: 0.3 });
    io.observe(el);
    return () => io.disconnect();
  }, [el, seen]);
  return [setEl, seen];
}

/** Count from 0 to `value` once, when first seen (ease-out, ~1.2 s). Later changes (polling) show directly. */
export function useCountUp(value: number, start: boolean): number {
  const [animate] = useState(() => canObserve() && !prefersReducedMotion());
  const [shown, setShown] = useState(animate ? 0 : value);
  const finished = useRef(!animate);
  useEffect(() => {
    if (finished.current) { setShown(value); return; }
    if (!start) return; // stays at 0 until first seen
    let raf = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / 1200);
      setShown(Math.round(value * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(step);
      else finished.current = true;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf); // a new value mid-count restarts the count towards it
  }, [value, start]);
  return shown;
}

/** Pointer parallax: shifts the element by up to `max` px towards the pointer. Fine pointers only, no reduced motion. */
export function useParallax<T extends HTMLElement>(max = 8): RefObject<T | null> {
  const ref = useRef<T | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !hasWindow || typeof window.matchMedia !== "function") return;
    if (prefersReducedMotion() || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    let raf = 0;
    let target = { x: 0, y: 0 };
    const apply = () => {
      raf = 0;
      el.style.transform = `translate3d(${target.x.toFixed(2)}px, ${target.y.toFixed(2)}px, 0)`;
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" && e.pointerType !== "pen") return;
      const nx = (e.clientX / window.innerWidth) * 2 - 1;
      const ny = (e.clientY / window.innerHeight) * 2 - 1;
      target = { x: nx * max, y: ny * max };
      if (!raf) raf = requestAnimationFrame(apply);
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => { window.removeEventListener("pointermove", onMove); cancelAnimationFrame(raf); el.style.transform = ""; };
  }, [max]);
  return ref;
}

/** setInterval that skips ticks while the tab is hidden and does not run under reduced motion. */
export function useVisibleInterval(fn: () => void, ms: number, enabled = true) {
  const saved = useRef(fn);
  useEffect(() => { saved.current = fn; }, [fn]);
  useEffect(() => {
    if (!enabled || prefersReducedMotion()) return;
    const id = window.setInterval(() => { if (!document.hidden) saved.current(); }, ms);
    return () => window.clearInterval(id);
  }, [ms, enabled]);
}
