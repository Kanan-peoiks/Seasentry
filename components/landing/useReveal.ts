"use client";

import { useEffect, useRef } from "react";

/**
 * Scroll-in entrance for landing blocks, driven by `data-reveal` on the element:
 *   (absent) → rendered as-is: server HTML, no JS, reduced motion, or already on screen
 *   "armed"  → hidden, waiting below the fold
 *   "shown"  → animating / settled in
 * Only elements that start below the viewport are armed, so nothing that is already
 * visible ever disappears, and the page stays readable if the script never runs.
 * Written straight to the DOM: scrolling never re-renders React.
 */
export function useReveal<T extends HTMLElement>(rootMargin = "0px 0px -12% 0px") {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (el.getBoundingClientRect().top < window.innerHeight) return;
    el.dataset.reveal = "armed";
    const io = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      el.dataset.reveal = "shown";
      io.disconnect();
    }, { rootMargin });
    io.observe(el);
    return () => io.disconnect();
  }, [rootMargin]);
  return ref;
}

/**
 * Pointer-driven 3D tilt with a soft glare, in the spirit of Vanilla-Tilt but without the
 * dependency. Writes --rx / --ry (degrees) and --gx / --gy (glare position) on the element.
 * Mouse and pen only, never with reduced motion, and paused while a control inside
 * the card is being dragged (the comparison slider).
 */
export function useTilt<T extends HTMLElement>(max = 5) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fine = window.matchMedia("(hover: hover) and (pointer: fine)");
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let raf = 0;
    let dragging = false;
    let x = 0.5;
    let y = 0.5;

    const paint = () => {
      raf = 0;
      el.style.setProperty("--rx", `${((0.5 - y) * max).toFixed(2)}deg`);
      el.style.setProperty("--ry", `${((x - 0.5) * max).toFixed(2)}deg`);
      el.style.setProperty("--gx", `${(x * 100).toFixed(1)}%`);
      el.style.setProperty("--gy", `${(y * 100).toFixed(1)}%`);
    };
    const reset = () => {
      cancelAnimationFrame(raf);
      raf = 0;
      el.dataset.tilt = "off";
      el.style.setProperty("--rx", "0deg");
      el.style.setProperty("--ry", "0deg");
    };
    const move = (event: PointerEvent) => {
      if (event.pointerType === "touch" || !fine.matches || reduced.matches || dragging) return;
      const rect = el.getBoundingClientRect();
      x = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
      y = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
      el.dataset.tilt = "on";
      if (!raf) raf = requestAnimationFrame(paint);
    };
    const down = (event: PointerEvent) => {
      if ((event.target as HTMLElement).closest("input, button, a")) { dragging = true; reset(); }
    };
    const up = () => { dragging = false; };

    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", reset);
    el.addEventListener("pointerdown", down);
    window.addEventListener("pointerup", up);
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", reset);
      el.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", up);
    };
  }, [max]);
  return ref;
}
