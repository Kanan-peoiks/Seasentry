"use client";

import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import type L from "leaflet";
import { STATUS_COLOR, type DetectionStatus, type SpillDetection } from "@/lib/detections/mockSpills";

/** The whole Caspian Sea. */
const CASPIAN_BOUNDS: [[number, number], [number, number]] = [[36.5, 46.6], [47.2, 54.9]];
/** Below this zoom, nearby detections merge into one cluster marker. */
const CLUSTER_BELOW_ZOOM = 8;
/** From this zoom the outlines are big enough to stand without a centre dot. */
const OUTLINE_ONLY_ZOOM = 11;
const CLUSTER_RADIUS_PX = 44;
/** Keeps the opening view clear of the badge (top) and the legend (bottom). */
const FIT: L.FitBoundsOptions = { paddingTopLeft: [12, 44], paddingBottomRight: [12, 72] };
/** Worst first: a cluster takes the colour of its most urgent member. */
const STATUS_RANK: DetectionStatus[] = ["new", "verified", "responding", "closed", "rejected"];

export type DetectionsMapHandle = { flyTo: (d: SpillDetection) => void; resetView: () => void };

type Labels = { cluster: (n: number) => string; status: Record<DetectionStatus, string>; confidence: string; region: string; tilesDown: string };

type Props = {
  detections: SpillDetection[];
  selectedId: string | null;
  hoveredId: string | null;
  onSelect: (d: SpillDetection) => void;
  labels: Labels;
  label: string;
  ref?: Ref<DetectionsMapHandle>;
};

/** 0.55 → faint, 0.98 → solid. */
const opacityFor = (confidence: number) => 0.25 + 0.75 * Math.min(1, Math.max(0, (confidence - 0.55) / 0.43));

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch] as string);
}

export default function DetectionsMap({ detections, selectedId, hoveredId, onSelect, labels, label, ref }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const leafletRef = useRef<typeof L | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const groupRef = useRef<L.LayerGroup | null>(null);
  const selectRef = useRef(onSelect);
  const [ready, setReady] = useState(false);
  const [zoom, setZoom] = useState(5);
  const [tileError, setTileError] = useState(false);

  useEffect(() => { selectRef.current = onSelect; });

  useEffect(() => {
    let disposed = false;
    let observer: ResizeObserver | null = null;
    let map: L.Map | null = null;
    import("leaflet").then(({ default: Leaflet }) => {
      if (disposed || !containerRef.current) return;
      leafletRef.current = Leaflet;
      map = Leaflet.map(containerRef.current, { zoomSnap: 0.25, zoomControl: false, keyboard: true, attributionControl: true });
      map.attributionControl.setPrefix(false);
      Leaflet.control.zoom({ position: "bottomright" }).addTo(map);
      const labelsPane = map.createPane("labels");
      labelsPane.style.zIndex = "350";
      labelsPane.style.pointerEvents = "none";
      // Dark ocean map (Esri Dark Gray Canvas, same as the dashboard's default): the detections carry the colour.
      const canvas = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas";
      let errors = 0;
      Leaflet.tileLayer(`${canvas}/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 16, attribution: "Base map &copy; Esri, HERE, Garmin, &copy; OpenStreetMap contributors" })
        .on("tileerror", () => { errors += 1; if (errors >= 4) setTileError(true); })
        .on("load", () => { errors = 0; setTileError(false); })
        .addTo(map);
      Leaflet.tileLayer(`${canvas}/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 16, pane: "labels" }).addTo(map);
      map.fitBounds(CASPIAN_BOUNDS, FIT);
      groupRef.current = Leaflet.layerGroup().addTo(map);
      mapRef.current = map;
      setZoom(map.getZoom());
      map.on("zoomend", () => setZoom(map?.getZoom() ?? 0));
      observer = new ResizeObserver(() => map?.invalidateSize({ pan: false }));
      observer.observe(containerRef.current);
      setReady(true);
    });
    return () => {
      disposed = true;
      observer?.disconnect();
      map?.off();
      map?.remove();
      mapRef.current = null;
      groupRef.current = null;
    };
  }, []);

  useImperativeHandle(ref, () => ({
    flyTo: (d) => {
      const map = mapRef.current;
      const Leaflet = leafletRef.current;
      if (!map || !Leaflet) return;
      const bounds = Leaflet.latLngBounds(d.polygon);
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      map.flyToBounds(bounds.pad(0.6), { maxZoom: 13, duration: reduce ? 0 : 1.1, animate: !reduce });
    },
    resetView: () => mapRef.current?.fitBounds(CASPIAN_BOUNDS, FIT),
  }), []);

  // Redraw every vector when the data, zoom, selection or hover changes. 45 shapes: cheap.
  useEffect(() => {
    const map = mapRef.current;
    const Leaflet = leafletRef.current;
    const group = groupRef.current;
    if (!ready || !map || !Leaflet || !group) return;
    group.clearLayers();

    const tooltip = (d: SpillDetection) =>
      `<strong>${escapeHtml(d.id)}</strong> ${escapeHtml(d.region)}<br/>${escapeHtml(labels.status[d.status])} · ${d.areaKm2.toFixed(d.areaKm2 < 1 ? 2 : 1)} km² · ${escapeHtml(labels.confidence)} ${Math.round(d.confidence * 100)}%`;
    const name = (d: SpillDetection) => `${d.id}, ${d.region}, ${labels.status[d.status]}, ${labels.confidence} ${Math.round(d.confidence * 100)}%`;

    const marker = (d: SpillDetection) => {
      const selected = d.id === selectedId;
      const hovered = d.id === hoveredId;
      const size = selected ? 18 : 12;
      const html = `<span class="det-dot det-dot--${d.status}${selected ? " det-dot--selected" : ""}${hovered ? " det-dot--hover" : ""}" style="--dot-color:${STATUS_COLOR[d.status]};--dot-alpha:${opacityFor(d.confidence)};width:${size}px;height:${size}px"></span>`;
      const box = size + 12;
      const m = Leaflet.marker([d.lat, d.lon], {
        icon: Leaflet.divIcon({ html, className: "map-marker-wrap", iconSize: [box, box], iconAnchor: [box / 2, box / 2] }),
        keyboard: true, title: name(d), alt: name(d), zIndexOffset: selected ? 1000 : hovered ? 900 : 0,
      });
      m.bindTooltip(tooltip(d), { direction: "right", className: "ops-tooltip", opacity: 1, offset: [10, 0] });
      m.on("click", () => selectRef.current(d));
      m.on("keypress", (e: L.LeafletKeyboardEvent) => { if (e.originalEvent.key === "Enter") selectRef.current(d); });
      return m;
    };

    if (zoom < CLUSTER_BELOW_ZOOM) {
      // Greedy screen-space clustering; the selected detection always stands alone.
      const clusters: { point: L.Point; members: SpillDetection[] }[] = [];
      for (const d of detections) {
        const point = map.latLngToLayerPoint([d.lat, d.lon]);
        const near = d.id === selectedId ? undefined : clusters.find((c) => c.point.distanceTo(point) < CLUSTER_RADIUS_PX && !c.members.some((m) => m.id === selectedId));
        if (near) near.members.push(d);
        else clusters.push({ point, members: [d] });
      }
      for (const { members } of clusters) {
        if (members.length === 1) { marker(members[0]).addTo(group); continue; }
        const top = STATUS_RANK.find((s) => members.some((m) => m.status === s)) ?? "new";
        const lat = members.reduce((s, m) => s + m.lat, 0) / members.length;
        const lon = members.reduce((s, m) => s + m.lon, 0) / members.length;
        const size = Math.min(44, 26 + members.length * 2);
        const text = labels.cluster(members.length);
        const c = Leaflet.marker([lat, lon], {
          icon: Leaflet.divIcon({ html: `<span class="map-cluster" style="--marker-color:${STATUS_COLOR[top]};width:${size}px;height:${size}px">${members.length}</span>`, className: "map-marker-wrap", iconSize: [size, size], iconAnchor: [size / 2, size / 2] }),
          keyboard: true, title: text, alt: text, zIndexOffset: 800,
        });
        const expand = () => map.flyToBounds(Leaflet.latLngBounds(members.flatMap((m) => m.polygon)).pad(0.3), { maxZoom: Math.max(CLUSTER_BELOW_ZOOM, zoom + 2) });
        c.bindTooltip(escapeHtml(`${text} — ${Array.from(new Set(members.map((m) => m.region))).join(", ")}`), { direction: "right", className: "ops-tooltip", opacity: 1, offset: [size / 2, 0] });
        c.on("click", expand);
        c.on("keypress", (e: L.LeafletKeyboardEvent) => { if (e.originalEvent.key === "Enter") expand(); });
        c.addTo(group);
      }
      return;
    }

    for (const d of detections) {
      const selected = d.id === selectedId;
      const hovered = d.id === hoveredId;
      const alpha = opacityFor(d.confidence);
      const poly = Leaflet.polygon(d.polygon, {
        color: selected ? "#FFFFFF" : STATUS_COLOR[d.status],
        weight: selected ? 2.5 : hovered ? 2 : 1.25,
        opacity: Math.max(0.6, alpha),
        dashArray: d.status === "rejected" ? "4 4" : undefined,
        fillColor: STATUS_COLOR[d.status],
        fillOpacity: (d.status === "rejected" ? 0.15 : 0.6) * alpha,
        className: "det-outline",
      });
      poly.bindTooltip(tooltip(d), { sticky: true, className: "ops-tooltip", opacity: 1 });
      poly.on("click", () => selectRef.current(d));
      poly.addTo(group);
      if (zoom < OUTLINE_ONLY_ZOOM || selected) marker(d).addTo(group);
    }
  }, [ready, zoom, detections, selectedId, hoveredId, labels]);

  return (
    <div className="map-panel det-map" role="region" aria-label={label}>
      <div ref={containerRef} style={{ position: "absolute", inset: 0 }} />
      {tileError && <p className="map-banner det-map-banner" role="status">{labels.tilesDown}</p>}
    </div>
  );
}
