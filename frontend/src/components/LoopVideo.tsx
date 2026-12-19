import { useEffect, useRef, useState, type ReactNode } from "react";
import { prefersReducedMotion } from "../motion";

// Optional video slot (M6g) for a later asset: frontend/public/media/bridger-loop.webm (+ bridger-loop.mp4 fallback,
// poster bridger-loop-poster.jpg). Until a real video file is served, `fallback` (the orbit) is shown instead.
// The probe asks for one byte (Range: bytes=0-0) and only accepts a video/* response, because the SPA fallback answers
// unknown paths with index.html. The video is muted, loops, plays inline, preloads nothing, is decorative
// (aria-hidden) and only plays while on screen; it never autoplays under prefers-reduced-motion or in a hidden tab.

const SOURCES = [
  { src: "/media/bridger-loop.webm", type: "video/webm" },
  { src: "/media/bridger-loop.mp4", type: "video/mp4" },
];
const POSTER = "/media/bridger-loop-poster.jpg";

async function isVideo(src: string): Promise<boolean> {
  try {
    const r = await fetch(src, { headers: { Range: "bytes=0-0" }, cache: "no-store" });
    return (r.ok || r.status === 206) && /^video\//.test(r.headers.get("content-type") ?? "");
  } catch {
    return false;
  }
}

export default function LoopVideo({ fallback }: { fallback: ReactNode }) {
  const [available, setAvailable] = useState<typeof SOURCES | null>(null);
  const video = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    let live = true;
    void Promise.all(SOURCES.map((s) => isVideo(s.src))).then((ok) => {
      const found = SOURCES.filter((_, i) => ok[i]);
      if (live && found.length) setAvailable(found);
    });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    const el = video.current;
    if (!available || !el || prefersReducedMotion() || typeof IntersectionObserver !== "function") return;
    let onScreen = false;
    const sync = () => {
      if (onScreen && !document.hidden) void el.play().catch(() => undefined);
      else el.pause();
    };
    const io = new IntersectionObserver((entries) => { onScreen = entries.some((e) => e.isIntersecting); sync(); }, { threshold: 0.25 });
    io.observe(el);
    document.addEventListener("visibilitychange", sync);
    return () => { io.disconnect(); document.removeEventListener("visibilitychange", sync); el.pause(); };
  }, [available]);

  if (!available) return <>{fallback}</>;
  return (
    <figure data-loop-video className="w-full max-w-[560px]">
      <div className="card aspect-video overflow-hidden rounded-lg border border-line">
        <video ref={video} className="h-full w-full object-cover" muted loop playsInline preload="none" poster={POSTER} aria-hidden>
          {available.map((s) => <source key={s.src} src={s.src} type={s.type} />)}
        </video>
      </div>
      <figcaption className="mt-2 text-center font-mono text-[11px] uppercase tracking-[0.08em] text-steel">Illustrative animation</figcaption>
    </figure>
  );
}
