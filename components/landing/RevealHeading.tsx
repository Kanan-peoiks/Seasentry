"use client";

import styles from "./landing.module.css";
import { useReveal } from "./useReveal";

/**
 * Section heading that rises in word by word from behind its own baseline as it
 * scrolls into view. The heading is fully readable before (or without) the
 * animation, and under reduced motion it simply stays put.
 * Screen readers get the sentence once; the per-word spans are visual only.
 */
export default function RevealHeading({ text, className }: { text: string; className?: string }) {
  const ref = useReveal<HTMLHeadingElement>();
  const words = text.split(/\s+/).filter(Boolean);
  return (
    <h2 ref={ref} className={`${styles.reveal}${className ? ` ${className}` : ""}`}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {words.map((word, i) => (
          <span key={`${word}-${i}`}>
            <span className={styles.revealMask}><span className={styles.revealWord} style={{ "--wi": i } as React.CSSProperties}>{word}</span></span>
            {i < words.length - 1 ? " " : null}
          </span>
        ))}
      </span>
    </h2>
  );
}
