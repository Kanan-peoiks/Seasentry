"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./landing.module.css";

/**
 * Sea-breeze headline reveal: as the heading scrolls into view, a short ink bar
 * sweeps across each word in turn and the word goes from gray to ink.
 * At rest the gray still meets 3:1 for large text, so the heading is readable
 * before (or without) the animation; reduced motion shows the final state.
 */
export default function RevealHeading({ text, className }: { text: string; className?: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { setShown(true); io.disconnect(); }
    }, { threshold: 0.6, rootMargin: "0px 0px -12% 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const words = text.split(/\s+/).filter(Boolean);
  return (
    <h2 ref={ref} className={`${styles.reveal}${className ? ` ${className}` : ""}`} data-shown={shown}>
      {words.map((word, i) => (
        <span key={`${word}-${i}`}>
          <span className={styles.revealWord} style={{ "--wi": i } as React.CSSProperties}>{word}</span>
          {i < words.length - 1 ? " " : null}
        </span>
      ))}
    </h2>
  );
}
