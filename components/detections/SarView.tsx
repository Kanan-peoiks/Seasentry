"use client";

import { useEffect, useId, useRef, useState } from "react";
import { FlaskConical } from "lucide-react";
import type { SpillDetection } from "@/lib/detections/mockSpills";
import { renderMask, renderSar, scaleBar, type SarScene } from "@/lib/detections/sar";
import type { DetectionStrings } from "@/lib/detections/strings";

/** Synthetic SAR chip with a toggleable segmentation mask, a scale bar and the demo badge. */
export default function SarView({ detection, s }: { detection: SpillDetection; s: DetectionStrings }) {
  const imageRef = useRef<HTMLCanvasElement>(null);
  const maskRef = useRef<HTMLCanvasElement>(null);
  const [scene, setScene] = useState<SarScene | null>(null);
  const [showMask, setShowMask] = useState(true);
  const toggleId = useId();

  useEffect(() => {
    const image = imageRef.current;
    const mask = maskRef.current;
    if (!image || !mask) return;
    // Rendering takes ~100 ms: yield a frame so the panel paints first.
    const frame = requestAnimationFrame(() => {
      const result = renderSar(image, detection);
      renderMask(mask, result.mask, detection.kind === "lookalike" ? [167, 139, 250] : [34, 211, 238]);
      setScene(result);
    });
    return () => cancelAnimationFrame(frame);
  }, [detection]);

  const bar = scene ? scaleBar(scene.kmPerPx, 512) : null;

  return (
    <figure className="sar-view">
      <div className="sar-frame" aria-busy={!scene}>
        <canvas ref={imageRef} className="sar-canvas" role="img" aria-label={s.sarAlt(detection.id)} />
        <canvas ref={maskRef} className="sar-canvas sar-mask" aria-hidden="true" hidden={!showMask} />
        <span className="demo-badge demo-badge--overlay"><FlaskConical size={12} aria-hidden="true" />{s.demoBadge}</span>
        {bar && (
          <div className="sar-scale" aria-hidden="true">
            <span className="sar-scale-bar" style={{ width: `${bar.fraction * 100}%` }} />
            <span>{bar.km < 1 ? `${bar.km * 1000} m` : `${bar.km} km`}</span>
          </div>
        )}
        <span className="sar-north" aria-hidden="true">N ↑</span>
      </div>
      <figcaption className="sar-caption">
        <span>{s.sarCaption}</span>
        <label className="sar-toggle" htmlFor={toggleId}>
          <input id={toggleId} type="checkbox" role="switch" checked={showMask} onChange={(e) => setShowMask(e.target.checked)} />
          {s.showMask}
        </label>
      </figcaption>
    </figure>
  );
}
