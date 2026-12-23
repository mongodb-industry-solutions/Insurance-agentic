import { useCallback, useEffect, useRef, useState } from "react";

const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// Keeps the old value mounted, blurs it out, then swaps and blurs the new one in.
export function useBlurSwap(value, ms = 260) {
  const [shown, setShown] = useState(value);
  const [phase, setPhase] = useState("in");
  useEffect(() => {
    if (value === shown) return;
    if (reducedMotion()) { setShown(value); return; }
    setPhase("out");
    const t = setTimeout(() => { setShown(value); setPhase("in"); }, ms);
    return () => clearTimeout(t);
  }, [value, shown, ms]);
  return [shown, phase];
}

// Guided timeline: index, play/pause, autoplay hold per step.
export function useDataLayerTimeline(count, hold = 4000) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const timer = useRef(null);

  useEffect(() => {
    if (!playing) return;
    if (index >= count - 1) { setPlaying(false); return; }
    timer.current = setTimeout(() => setIndex((i) => i + 1), hold);
    return () => clearTimeout(timer.current);
  }, [playing, index, count, hold]);

  const jump = useCallback((i) => { setPlaying(false); setIndex(Math.max(0, Math.min(count - 1, i))); }, [count]);
  const next = useCallback(() => jump(index + 1), [jump, index]);
  const prev = useCallback(() => jump(index - 1), [jump, index]);
  const replay = useCallback(() => { setIndex(0); setPlaying(true); }, []);
  const togglePlay = useCallback(() => {
    if (index >= count - 1) { replay(); return; }
    setPlaying((p) => !p);
  }, [index, count, replay]);

  return { index, playing, jump, next, prev, replay, togglePlay };
}
