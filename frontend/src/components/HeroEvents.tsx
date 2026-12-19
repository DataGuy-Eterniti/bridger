import { useState } from "react";
import { useParallax, useVisibleInterval } from "../motion";

// Floating glass event cards (M6g, original): three small translucent cards beside the hero (desktop >= 1280 px only)
// that cycle through an ILLUSTRATIVE investigation, one card updating every 2.5 s. They are decorative (aria-hidden)
// and each carries an "ILLUSTRATION" label so nobody mistakes them for live data; the live numbers are in "Live results".
// Static under prefers-reduced-motion; ticks are skipped while the tab is hidden.

export const HERO_EVENTS = [
  "FRSC · payment PENDING",
  "KW-IRS · CONFIRMED ₦13,500",
  "Exact match · ref, amount, application",
  "Policy ALLOW · sync FRSC",
  "Re-verified · RESOLVED ✓",
];

const SLOTS = [
  { className: "left-7 top-10", float: "7s", delay: "-1s" },
  { className: "right-7 top-[20.5rem]", float: "6s", delay: "-3s" },
  { className: "left-7 top-[27.5rem]", float: "8s", delay: "-5s" },
];

export default function HeroEvents() {
  const parallax = useParallax<HTMLDivElement>(8);
  const [tick, setTick] = useState(SLOTS.length - 1);
  const [shown, setShown] = useState<number[]>(SLOTS.map((_, i) => i));
  useVisibleInterval(() => {
    const t = tick + 1;
    setTick(t);
    setShown((prev) => prev.map((step, slot) => (slot === t % SLOTS.length ? t % HERO_EVENTS.length : step)));
  }, 2500);

  return (
    <div aria-hidden data-hero-events className="pointer-events-none absolute inset-0 z-[5] hidden xl:block">
      <div ref={parallax} className="absolute inset-0">
        {SLOTS.map((slot, i) => (
          <div key={i} className={`absolute ${slot.className}`}>
            <div className="glass-float" style={{ animationDuration: slot.float, animationDelay: slot.delay }}>
              <div data-glass-card className="glass-card w-[196px] px-3.5 py-3 text-left">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] tracking-[0.08em] text-steel">ILLUSTRATION</span>
                  <span className="font-mono text-[10px] text-steel">{String(shown[i] + 1).padStart(2, "0")}/{String(HERO_EVENTS.length).padStart(2, "0")}</span>
                </div>
                <p key={shown[i]} className="glass-step mt-1.5 text-[13px] font-medium leading-snug text-text">
                  {HERO_EVENTS[shown[i]]}
                </p>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
