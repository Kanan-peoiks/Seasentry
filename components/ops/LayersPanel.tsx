"use client";

import { useEffect, useRef, useState } from "react";
import { Layers } from "lucide-react";
import type { Basemap, MapLayerId, MapLayers, SarWindow } from "@/components/MapPanel";
import { useLanguage } from "@/lib/useLanguage";
import { formatPassUtc, usePasses } from "@/lib/usePasses";

type Props = {
  layers: MapLayers;
  onChange: (next: MapLayers) => void;
  basemap: Basemap;
  onBasemapChange: (next: Basemap) => void;
  sarOpacity: number;
  onSarOpacityChange: (value: number) => void;
  sarWindow: SarWindow;
  onSarWindowChange: (next: SarWindow) => void;
  aisNote?: string;
};

export default function LayersPanel({ layers, onChange, basemap, onBasemapChange, sarOpacity, onSarOpacityChange, sarWindow, onSarWindowChange, aisNote }: Props) {
  const { t, lang } = useLanguage();
  const m = t.map;
  const o = t.ops;
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const passes = usePasses(30, open);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  const items: [MapLayerId, string][] = [
    ["slicks", o.layerSlicks],
    ["history", o.layerHistory],
    ["platforms", o.layerPlatforms],
    ["vessels", o.layerVessels],
    ["ais", m.liveAis],
    ["pipelines", o.layerPipelines],
    ["wind", o.layerWind],
    ["sectors", o.layerSectors],
    ["drift", o.layerDrift],
    ["zones", o.layerZones],
  ];
  const sarValue = sarWindow.pass ?? `mosaic-${sarWindow.days}`;
  const recent = passes.state === "ok" ? [...passes.passes].reverse() : [];

  return (
    <div className="map-layers" ref={wrapRef}>
      <button type="button" className="map-btn map-btn--icon" aria-expanded={open} aria-controls="map-layer-menu" onClick={() => setOpen((v) => !v)} title={m.layers}>
        <Layers size={16} aria-hidden="true" /><span className="sr-only">{t.mapPanel.layers}</span>
      </button>
      {open && (
        <div id="map-layer-menu" className="map-layers-panel">
          <label className="layers-field">
            <span>{m.basemap}</span>
            <select name="basemap" value={basemap} onChange={(e) => onBasemapChange(e.target.value as Basemap)}>
              <option value="map">{o.basemapDark}</option>
              <option value="ocean">{o.basemapOcean}</option>
              <option value="satellite">{t.mapPanel.basemapSatellite}</option>
              <option value="modis">{t.mapPanel.basemapModis}</option>
            </select>
          </label>
          <hr />
          <label className="layers-check">
            <input type="checkbox" checked={layers.radar} onChange={(e) => onChange({ ...layers, radar: e.target.checked })} />
            <span>{m.sar}</span>
          </label>
          <label className="layers-field layers-field--indent">
            <span>{m.sarSource}</span>
            <select name="sar-source" value={sarValue} disabled={!layers.radar} onChange={(e) => {
              const v = e.target.value;
              onSarWindowChange(v.startsWith("mosaic-") ? { days: Number(v.slice(7)) as 7 | 30, pass: null } : { ...sarWindow, pass: v });
            }}>
              <option value="mosaic-7">{m.mosaic(7)}</option>
              <option value="mosaic-30">{m.mosaic(30)}</option>
              {sarWindow.pass && !recent.includes(sarWindow.pass) && <option value={sarWindow.pass}>{formatPassUtc(sarWindow.pass, lang)}</option>}
              {recent.map((p) => <option key={p} value={p}>{formatPassUtc(p, lang)}</option>)}
            </select>
          </label>
          <label className="layers-field layers-field--indent">
            <span>{m.opacity} <output className="num">{Math.round(sarOpacity * 100)}%</output></span>
            <input type="range" min={0} max={100} step={5} value={Math.round(sarOpacity * 100)} disabled={!layers.radar} onChange={(e) => onSarOpacityChange(Number(e.target.value) / 100)} />
          </label>
          <hr />
          {items.map(([id, label]) => (
            <label key={id} className="layers-check">
              <input type="checkbox" checked={layers[id]} onChange={(e) => onChange({ ...layers, [id]: e.target.checked })} />
              <span>{label}{id === "ais" && layers.ais && aisNote && <small className="muted"> · {aisNote}</small>}</span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
