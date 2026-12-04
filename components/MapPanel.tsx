"use client";

import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import type L from "leaflet";
import { AlertTriangle, LoaderCircle, RotateCcw } from "lucide-react";
import { CASPIAN_OVERVIEW, formatAreaM2, type RiskZone, type Vessel } from "@/lib/mock-data";
import type { Incident } from "@/lib/types";
import type { SpillSourceResult } from "@/lib/spill-physics";
import { useLanguage } from "@/lib/useLanguage";
import type { Translations } from "@/lib/i18n";
import { approximateExtent, compass, loadCoastline, pointInRing, toLatLngs } from "@/lib/geo";
import { CLOSED_FILL, RISK_COLOR } from "@/lib/map-colors";
import { PIPELINES, PLATFORMS, SECTOR_LINES, WIND_GRID } from "@/lib/caspian-context";

export type MapLayerId = "radar" | "slicks" | "history" | "platforms" | "vessels" | "ais" | "pipelines" | "wind" | "sectors" | "drift" | "zones";
/** A live AIS position (GET /api/vessels/live). */
export type AisVessel = { mmsi: string; name?: string | null; lat: number; lng: number; speedKnots?: number | null; heading?: number | null };
export type MapLayers = Record<MapLayerId, boolean>;
// Vessel positions are a demo register, so they start hidden; the radar layer is real Sentinel-1 data.
export const DEFAULT_MAP_LAYERS: MapLayers = { radar: true, slicks: true, history: false, platforms: true, vessels: false, ais: false, pipelines: false, wind: false, sectors: false, drift: false, zones: false };

/** State of the Sentinel-1 radar overlay, reported to the parent for the layer menu and KPIs.
 * `acquired` is the latest Absheron pass (or the chosen pass); `mosaicFrom`/`mosaicTo` span the whole-sea mosaic. */
export type RadarState =
  | { state: "loading" }
  | { state: "ok"; acquired?: string; mosaicFrom?: string; mosaicTo?: string; pass?: string }
  | { state: "error"; message: string };

/** Which radar to show: the mosaic of the last `days`, or one pass from /api/satellite/passes. */
export type SarWindow = { days: 7 | 30; pass: string | null };

/** The operational area (Absheron, the central basin and the Turkmen shelf), used for the
 * opening view and "reset view". The whole sea is tall and narrow, so fitting all of it on a
 * wide screen left the incidents as a dot between mostly land. */
const CASPIAN_BOUNDS: [[number, number], [number, number]] = [[38.4, 47.6], [43.4, 53.6]];
/** Below this zoom, context markers (platforms) are drawn small. */
const FAR_ZOOM = 8.5;
/** Below this zoom, nearby incidents merge into one cluster marker. */
const CLUSTER_BELOW_ZOOM = 8;
/** From this zoom a measured outline is drawn large enough to stand on its own. */
const POLYGON_ONLY_ZOOM = 12;
const CLUSTER_RADIUS_PX = 46;

export type Basemap = "map" | "ocean" | "satellite" | "modis";

/** Most recent complete MODIS day: yesterday in UTC (today is still being acquired). */
export function modisDate(now = Date.now()) {
  return new Date(now - 86_400_000).toISOString().slice(0, 10);
}

type TileSpec = { url: string; options: L.TileLayerOptions & { time?: string } };

function basemapSpec(basemap: Basemap): { base: TileSpec; labels?: TileSpec } {
  if (basemap === "satellite") {
    return { base: { url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", options: { maxZoom: 19, maxNativeZoom: 18, attribution: "Imagery &copy; Esri, Maxar, Earthstar Geographics" } } };
  }
  if (basemap === "modis") {
    const time = modisDate();
    return {
      base: {
        url: "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/MODIS_Terra_CorrectedReflectance_TrueColor/default/{time}/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg",
        // 250 m pixels: past zoom 12 the upscaled level-9 tiles are only blur, so stop there (Leaflet clamps the view).
        options: { time, maxZoom: 12, maxNativeZoom: 9, attribution: `NASA EOSDIS GIBS · Terra MODIS ${time}` },
      },
    };
  }
  if (basemap === "ocean") {
    const esri = "https://server.arcgisonline.com/ArcGIS/rest/services/Ocean";
    return {
      base: { url: `${esri}/World_Ocean_Base/MapServer/tile/{z}/{y}/{x}`, options: { maxZoom: 19, maxNativeZoom: 13, attribution: "Base map &copy; Esri, GEBCO, NOAA, Garmin, HERE" } },
      labels: { url: `${esri}/World_Ocean_Reference/MapServer/tile/{z}/{y}/{x}`, options: { maxZoom: 19, maxNativeZoom: 13 } },
    };
  }
  // Dark ocean map (Esri Dark Gray Canvas, no key needed): radar and alerts carry the colour.
  // Its labels sit in their own pane above the radar.
  const canvas = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas";
  return {
    base: { url: `${canvas}/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}`, options: { maxZoom: 19, maxNativeZoom: 16, attribution: "Base map &copy; Esri, HERE, Garmin, &copy; OpenStreetMap contributors" } },
    labels: { url: `${canvas}/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}`, options: { maxZoom: 19, maxNativeZoom: 16 } },
  };
}

export type MapHandle = {
  zoomIn: () => void;
  zoomOut: () => void;
  resetView: () => void;
  /** Fits the view to every open (not resolved/rejected) incident. */
  fitActive: () => void;
  /** Flies to the incident's outline (or position). */
  focusIncident: (incident: Incident) => void;
  flyTo: (lat: number, lng: number, zoom?: number) => void;
};

type Props = {
  incidents: Incident[];
  vessels: Vessel[];
  riskZones: RiskZone[];
  layers: MapLayers;
  basemap?: Basemap;
  /** 0–1 opacity of the Sentinel-1 overlay. */
  sarOpacity?: number;
  sarWindow?: SarWindow;
  selectedId?: string | null;
  /** Incident highlighted from the list (hover). */
  hoveredId?: string | null;
  aisVessels?: AisVessel[];
  liveIncidentId?: string | null;
  /** Upwind source estimates keyed by incident id (drift layer only). */
  sourceEstimates?: Record<string, SpillSourceResult | null>;
  onIncidentSelect?: (incident: Incident) => void;
  /** While true, the next map click reports coordinates via onMapClick. */
  placementMode?: boolean;
  placementHint?: string;
  onMapClick?: (lat: number, lng: number) => void;
  onPlacementCancel?: () => void;
  onRadarState?: (state: RadarState) => void;
  /** Extra padding (px) on [top, right, bottom, left] kept clear of overlays when fitting the view. */
  viewPadding?: [number, number, number, number];
  label: string;
  ref?: Ref<MapHandle>;
};

const isClosed = (incident: Incident) => incident.status === "resolved" || incident.status === "rejected";

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch] as string);
}

/** Fill carries risk; the ring carries status (and pulses while the incident is new). */
function incidentIcon(Leaflet: typeof L, incident: Incident, selected: boolean, live: boolean) {
  const closed = isClosed(incident);
  const size = selected ? 22 : closed ? 12 : 16;
  const fill = closed ? CLOSED_FILL : RISK_COLOR[incident.risk];
  const cls = ["map-marker", `map-marker--${incident.status}`, selected ? "map-marker--selected" : "", live ? "map-marker--live" : ""].join(" ");
  const html = `<span class="${cls}" style="--marker-color:${fill};--ring-color:${fill};width:${size}px;height:${size}px"><span class="map-marker-dot"></span></span>`;
  const box = size + 16;
  return { icon: Leaflet.divIcon({ html, className: "map-marker-wrap", iconSize: [box, box], iconAnchor: [box / 2, box / 2] }), half: box / 2 };
}

function clusterIcon(Leaflet: typeof L, members: Incident[]) {
  const top = members.some((m) => m.risk === "HIGH") ? "HIGH" : members.some((m) => m.risk === "MEDIUM") ? "MEDIUM" : "LOW";
  const size = Math.min(44, 28 + members.length * 2);
  return Leaflet.divIcon({
    html: `<span class="map-cluster" style="--marker-color:${RISK_COLOR[top]};width:${size}px;height:${size}px">${members.length}</span>`,
    className: "map-marker-wrap",
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

function incidentLabel(incident: Incident, t: Translations) {
  return `${incident.displayId} · ${incident.title || incident.location} · ${t.risk[incident.risk]} · ${t.status[incident.status]}`;
}

function incidentTooltip(incident: Incident, t: Translations) {
  const extent = incident.geometry ? t.ops.measuredOutline : t.ops.approxExtent;
  return `<strong>${escapeHtml(incident.displayId)}</strong> ${escapeHtml(incident.title || incident.location)}<br/>${escapeHtml(t.risk[incident.risk])} · ${escapeHtml(t.status[incident.status])} · ${escapeHtml(formatAreaM2(incident.areaM2))}<br/><span class="map-tooltip-note">${escapeHtml(extent)}</span>`;
}

const TOOLTIP: L.TooltipOptions = { direction: "right", className: "ops-tooltip", opacity: 1 };

export default function MapPanel({ incidents, vessels, riskZones, layers, basemap = "map", sarOpacity = 0.85, sarWindow = { days: 30, pass: null }, selectedId, hoveredId = null, aisVessels = [], liveIncidentId, sourceEstimates, onIncidentSelect, placementMode = false, placementHint, onMapClick, onPlacementCancel, onRadarState, viewPadding = [16, 16, 16, 16], label, ref }: Props) {
  const { t, lang } = useLanguage();
  const containerRef = useRef<HTMLDivElement>(null);
  const leafletRef = useRef<typeof L | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tilesRef = useRef<L.TileLayer | null>(null);
  const groupsRef = useRef<Record<MapLayerId | "markers", L.LayerGroup> | null>(null);
  const radarRef = useRef<{ key: string; overlays: L.ImageOverlay[]; cache: Map<string, { url: string; bounds: L.LatLngBoundsExpression; from: string; to: string }> }>({ key: "", overlays: [], cache: new Map() });
  const callbacks = useRef({ onIncidentSelect, onMapClick, onPlacementCancel });
  const markerIndex = useRef(new Map<string, L.Marker>());
  const polygonIndex = useRef(new Map<string, L.Polygon>());
  const incidentsRef = useRef(incidents);
  const paddingRef = useRef(viewPadding);
  const [ready, setReady] = useState(false);
  const [zoom, setZoom] = useState<number>(CASPIAN_OVERVIEW.zoom);
  const [tileState, setTileState] = useState<"loading" | "ok" | "error">("loading");

  useEffect(() => {
    callbacks.current = { onIncidentSelect, onMapClick, onPlacementCancel };
    incidentsRef.current = incidents;
    paddingRef.current = viewPadding;
  });

  const fitOptions = (maxZoom?: number): L.FitBoundsOptions => {
    const [top, right, bottom, left] = paddingRef.current;
    return { paddingTopLeft: [left, top], paddingBottomRight: [right, bottom], maxZoom };
  };

  // Create the map once; tear down every listener, observer and layer on unmount.
  useEffect(() => {
    let disposed = false;
    let observer: ResizeObserver | null = null;
    let map: L.Map | null = null;

    import("leaflet").then(({ default: Leaflet }) => {
      if (disposed || !containerRef.current) return;
      leafletRef.current = Leaflet;
      map = Leaflet.map(containerRef.current, {
        center: [CASPIAN_OVERVIEW.lat, CASPIAN_OVERVIEW.lng],
        zoom: CASPIAN_OVERVIEW.zoom,
        zoomSnap: 0.25,
        zoomControl: false,
        zoomAnimation: true,
        attributionControl: true,
        keyboard: true,
      });
      map.attributionControl.setPrefix(false);
      Leaflet.control.zoom({ position: "bottomright" }).addTo(map);
      // Radar under the place labels, labels under the vectors.
      map.createPane("sar").style.zIndex = "250";
      const labels = map.createPane("labels");
      labels.style.zIndex = "350";
      labels.style.pointerEvents = "none";
      map.createPane("context").style.zIndex = "390";
      map.createPane("slicks").style.zIndex = "410";
      map.fitBounds(CASPIAN_BOUNDS, fitOptions());
      mapRef.current = map;
      const container = containerRef.current;
      const onZoom = () => {
        const z = map?.getZoom() ?? 0;
        container.dataset.zoomBand = z < FAR_ZOOM ? "far" : "near";
        setZoom(z);
      };
      onZoom();
      map.on("zoomend", onZoom);

      groupsRef.current = {
        radar: Leaflet.layerGroup(),
        zones: Leaflet.layerGroup(),
        slicks: Leaflet.layerGroup(),
        history: Leaflet.layerGroup(),
        platforms: Leaflet.layerGroup(),
        vessels: Leaflet.layerGroup(),
        ais: Leaflet.layerGroup(),
        pipelines: Leaflet.layerGroup(),
        wind: Leaflet.layerGroup(),
        sectors: Leaflet.layerGroup(),
        drift: Leaflet.layerGroup(),
        markers: Leaflet.layerGroup().addTo(map),
      };

      observer = new ResizeObserver(() => map?.invalidateSize({ pan: false }));
      observer.observe(containerRef.current);
      setReady(true);
    });

    const radar = radarRef.current;
    return () => {
      disposed = true;
      observer?.disconnect();
      map?.off();
      map?.remove();
      radar.cache.forEach((entry) => URL.revokeObjectURL(entry.url));
      radar.cache.clear();
      mapRef.current = null;
      groupsRef.current = null;
      tilesRef.current = null;
    };
     
  }, []);

  // Basemap tiles (and their label layer), swapped in place.
  useEffect(() => {
    const map = mapRef.current;
    const Leaflet = leafletRef.current;
    if (!ready || !map || !Leaflet) return;
    const spec = basemapSpec(basemap);
    let errors = 0;
    const tiles = Leaflet.tileLayer(spec.base.url, spec.base.options);
    tiles.on("tileerror", () => { errors += 1; if (errors >= 4) setTileState("error"); });
    tiles.on("load", () => { errors = 0; setTileState("ok"); });
    tiles.addTo(map);
    tiles.bringToBack();
    tilesRef.current = tiles;
    const labels = spec.labels ? Leaflet.tileLayer(spec.labels.url, { ...spec.labels.options, pane: "labels" }).addTo(map) : null;
    map.getContainer().dataset.basemap = basemap;
    return () => {
      // On unmount the map is torn down first (map.remove() drops every layer); only swap on a live map.
      // Remove before off(): Leaflet clears the layer's attribution from a one-off "remove" listener.
      if (mapRef.current === map) {
        map.removeLayer(tiles);
        if (labels) map.removeLayer(labels);
      }
      tiles.off();
      if (tilesRef.current === tiles) tilesRef.current = null;
    };
  }, [ready, basemap]);

  // Sentinel-1 radar. The backend renders it on the Web Mercator grid, so an imageOverlay over
  // its lon/lat bounds is exactly georeferenced; the alpha channel is the pass footprint.
  const radarCallback = useRef(onRadarState);
  useEffect(() => { radarCallback.current = onRadarState; });
  const opacityRef = useRef(sarOpacity);
  useEffect(() => {
    opacityRef.current = sarOpacity;
    radarRef.current.overlays.forEach((overlay) => overlay.setOpacity(sarOpacity));
  }, [sarOpacity]);
  useEffect(() => {
    const Leaflet = leafletRef.current;
    const group = groupsRef.current?.radar;
    const radar = radarRef.current;
    const key = `${sarWindow.days}|${sarWindow.pass ?? ""}`;
    if (!ready || !Leaflet || !group || !layers.radar || radar.key === key) return;
    radar.key = key;
    let cancelled = false;
    radarCallback.current?.({ state: "loading" });
    const utc = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 16).replace("T", " "); };
    const load = async (query: string) => {
      const cached = radar.cache.get(query);
      if (cached) return cached;
      const res = await fetch(`/api/satellite/sar?${query}`);
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || `HTTP ${res.status}`);
      const [west, south, east, north] = (res.headers.get("X-Bbox") || "").split(",").map(Number);
      if (![west, south, east, north].every(Number.isFinite)) throw new Error("Missing image bounds");
      const entry = { url: URL.createObjectURL(await res.blob()), bounds: [[south, west], [north, east]] as L.LatLngBoundsExpression, from: res.headers.get("X-Acquired-From") || "", to: res.headers.get("X-Acquired") || "" };
      radar.cache.set(query, entry);
      return entry;
    };
    const sea = sarWindow.pass ? `area=caspian&pass=${encodeURIComponent(sarWindow.pass)}` : `area=caspian&days=${sarWindow.days}`;
    const jobs = [load(sea), sarWindow.pass ? Promise.reject(new Error("single pass")) : load("area=absheron")];
    Promise.allSettled(jobs).then(([whole, detail]) => {
      if (cancelled || radar.key !== key) return;
      group.clearLayers();
      radar.overlays = [];
      const add = (entry: { url: string; bounds: L.LatLngBoundsExpression }, attribution: string) => {
        const overlay = Leaflet.imageOverlay(entry.url, entry.bounds, { opacity: opacityRef.current, interactive: false, pane: "sar", className: "sar-overlay", attribution });
        overlay.addTo(group);
        radar.overlays.push(overlay);
      };
      if (whole.status === "fulfilled") {
        const v = whole.value;
        add(v, sarWindow.pass ? `Copernicus Sentinel-1 ${utc(v.to)} UTC` : `Copernicus Sentinel-1 ${utc(v.from).slice(5, 10)}–${utc(v.to).slice(5, 10)}`);
      }
      if (detail.status === "fulfilled") add(detail.value, `Absheron ${utc(detail.value.to).slice(5)} UTC`);
      if (whole.status === "rejected" && detail.status === "rejected") {
        radar.key = "";
        radarCallback.current?.({ state: "error", message: String(whole.reason?.message ?? whole.reason) });
        return;
      }
      radarCallback.current?.({
        state: "ok",
        acquired: detail.status === "fulfilled" ? detail.value.to : whole.status === "fulfilled" ? whole.value.to : undefined,
        mosaicFrom: !sarWindow.pass && whole.status === "fulfilled" ? whole.value.from : undefined,
        mosaicTo: !sarWindow.pass && whole.status === "fulfilled" ? whole.value.to : undefined,
        pass: sarWindow.pass ?? undefined,
      });
    });
    return () => { cancelled = true; if (radar.key === key) radar.key = ""; };
  }, [ready, layers.radar, sarWindow.days, sarWindow.pass]);

  // Layer visibility (markers and selection are always on; slicks/history filter inside).
  useEffect(() => {
    const map = mapRef.current;
    const groups = groupsRef.current;
    if (!ready || !map || !groups) return;
    (Object.keys(layers) as MapLayerId[]).forEach((id) => {
      if (layers[id] && !map.hasLayer(groups[id])) groups[id].addTo(map);
      if (!layers[id] && map.hasLayer(groups[id])) map.removeLayer(groups[id]);
    });
  }, [ready, layers]);

  // Static context: platforms, indicative pipelines and sector lines.
  useEffect(() => {
    const Leaflet = leafletRef.current;
    const groups = groupsRef.current;
    if (!ready || !Leaflet || !groups) return;
    groups.platforms.clearLayers();
    groups.pipelines.clearLayers();
    groups.sectors.clearLayers();
    PLATFORMS.forEach((p) => {
      Leaflet.marker([p.lat, p.lng], {
        icon: Leaflet.divIcon({ html: `<span class="map-platform map-platform--${p.kind}"></span>`, className: "map-marker-wrap", iconSize: [14, 14], iconAnchor: [7, 7] }),
        keyboard: false,
        zIndexOffset: 100,
      })
        .bindTooltip(`<strong>${escapeHtml(p.name)}</strong><br/><span class="map-tooltip-note">${escapeHtml(t.ops.approxPosition)}</span>`, { ...TOOLTIP, offset: [10, 0] })
        .addTo(groups.platforms);
    });
    PIPELINES.forEach((line) => {
      Leaflet.polyline(line.path, { pane: "context", color: "#F472B6", weight: 2, opacity: 0.8, dashArray: "8 6" })
        .bindTooltip(`${escapeHtml(line.name)}<br/><span class="map-tooltip-note">${escapeHtml(t.ops.indicativeRoute)}</span>`, { ...TOOLTIP, sticky: true, offset: [12, 0] })
        .addTo(groups.pipelines);
    });
    SECTOR_LINES.forEach((line) => {
      Leaflet.polyline(line.path, { pane: "context", color: "#CBD5E1", weight: 1.5, opacity: 0.75, dashArray: "2 6" })
        .bindTooltip(`${escapeHtml(line.name)}<br/><span class="map-tooltip-note">${escapeHtml(t.ops.indicativeSector)}</span>`, { ...TOOLTIP, sticky: true, offset: [12, 0] })
        .addTo(groups.sectors);
    });
  }, [ready, t]);

  // Wind arrows from Open-Meteo's current hour, fetched when the layer is first shown.
  const windLoaded = useRef(false);
  useEffect(() => {
    const Leaflet = leafletRef.current;
    const group = groupsRef.current?.wind;
    if (!ready || !Leaflet || !group || !layers.wind || windLoaded.current) return;
    windLoaded.current = true;
    (async () => {
      const ring = await loadCoastline();
      const points = WIND_GRID.filter(([lat, lng]) => pointInRing(lat, lng, ring));
      const url = new URL("https://api.open-meteo.com/v1/forecast");
      url.searchParams.set("latitude", points.map((p) => p[0]).join(","));
      url.searchParams.set("longitude", points.map((p) => p[1]).join(","));
      url.searchParams.set("current", "wind_speed_10m,wind_direction_10m");
      url.searchParams.set("wind_speed_unit", "kn");
      const res = await fetch(url);
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      const rows: { current?: { time?: string; wind_speed_10m?: number; wind_direction_10m?: number } }[] = Array.isArray(data) ? data : [data];
      group.clearLayers();
      rows.forEach((row, i) => {
        const speed = row.current?.wind_speed_10m;
        const from = row.current?.wind_direction_10m;
        if (typeof speed !== "number" || typeof from !== "number") return;
        const size = Math.round(16 + Math.min(speed, 30) * 0.6);
        const tone = speed >= 20 ? "strong" : speed >= 10 ? "fresh" : "light";
        Leaflet.marker(points[i], {
          icon: Leaflet.divIcon({ html: `<span class="map-wind map-wind--${tone}" style="transform:rotate(${(from + 180) % 360}deg);height:${size}px"></span>`, className: "map-marker-wrap", iconSize: [size, size], iconAnchor: [size / 2, size / 2] }),
          keyboard: false,
          interactive: true,
        })
          .bindTooltip(`${escapeHtml(t.ops.windTooltip(Math.round(speed), compass(from)))}<br/><span class="map-tooltip-note">Open-Meteo · ${escapeHtml((row.current?.time ?? "").replace("T", " "))} UTC</span>`, { ...TOOLTIP, offset: [size / 2 + 4, 0] })
          .addTo(group);
      });
    })().catch(() => { windLoaded.current = false; });
  }, [ready, layers.wind, t]);

  // Risk zones (static demo context).
  useEffect(() => {
    const Leaflet = leafletRef.current;
    const group = groupsRef.current?.zones;
    if (!ready || !Leaflet || !group) return;
    group.clearLayers();
    riskZones.forEach((zone) => {
      const color = zone.level === "high" ? "#F59E0B" : "#FACC15";
      Leaflet.circle([zone.lat, zone.lng], { pane: "context", radius: zone.radiusM, color, fillColor: color, fillOpacity: zone.level === "high" ? 0.1 : 0.06, weight: 1, opacity: 0.6, interactive: true })
        .bindTooltip(`${escapeHtml(zone.name)} · ${escapeHtml(t.mapPanel.demoLabel)}`, { ...TOOLTIP, sticky: true, offset: [12, 0] })
        .addTo(group);
    });
  }, [ready, riskZones, t]);

  // Vessels (demo register) with a short projected heading vector.
  useEffect(() => {
    const Leaflet = leafletRef.current;
    const group = groupsRef.current?.vessels;
    if (!ready || !Leaflet || !group) return;
    group.clearLayers();
    vessels.forEach((v) => {
      const meters = Math.max(v.speedKnots, 0.5) * 1852 * 0.5;
      const rad = (v.heading * Math.PI) / 180;
      const ahead: [number, number] = [v.lat + (meters * Math.cos(rad)) / 110_574, v.lng + (meters * Math.sin(rad)) / (111_320 * Math.cos((v.lat * Math.PI) / 180))];
      Leaflet.polyline([[v.lat, v.lng], ahead], { pane: "context", color: "#5EEAD4", weight: 1.5, opacity: 0.7, dashArray: "3 4", interactive: false }).addTo(group);
      Leaflet.marker([v.lat, v.lng], { icon: Leaflet.divIcon({ html: `<span class="map-vessel" style="transform:rotate(${v.heading}deg)"></span>`, className: "map-marker-wrap", iconSize: [16, 16], iconAnchor: [8, 8] }), keyboard: false, zIndexOffset: 200 })
        .bindTooltip(`<strong>${escapeHtml(v.name)}</strong><br/>${escapeHtml(v.type)} · ${v.speedKnots} kn<br/><span class="map-tooltip-note">${escapeHtml(t.mapPanel.demoLabel)} · ${escapeHtml(t.ops.headingVector)}</span>`, { ...TOOLTIP, offset: [12, 0] })
        .addTo(group);
    });
  }, [ready, vessels, t]);

  // Live AIS positions (fetched by the page when the layer is switched on).
  useEffect(() => {
    const Leaflet = leafletRef.current;
    const group = groupsRef.current?.ais;
    if (!ready || !Leaflet || !group) return;
    group.clearLayers();
    aisVessels.forEach((v) => {
      Leaflet.marker([v.lat, v.lng], { icon: Leaflet.divIcon({ html: `<span class="map-vessel map-vessel--ais" style="transform:rotate(${v.heading ?? 0}deg)"></span>`, className: "map-marker-wrap", iconSize: [14, 14], iconAnchor: [7, 7] }), keyboard: false, zIndexOffset: 150 })
        .bindTooltip(`<strong>${escapeHtml(v.name || v.mmsi)}</strong><br/>MMSI ${escapeHtml(v.mmsi)}${v.speedKnots == null ? "" : ` · ${v.speedKnots.toFixed(1)} kn`}<br/><span class="map-tooltip-note">AIS</span>`, { ...TOOLTIP, offset: [10, 0] })
        .addTo(group);
    });
  }, [ready, aisVessels]);

  // Slick outlines: measured polygons from the detector, else a dashed circle of the reported area.
  useEffect(() => {
    const Leaflet = leafletRef.current;
    const groups = groupsRef.current;
    if (!ready || !Leaflet || !groups) return;
    groups.slicks.clearLayers();
    groups.history.clearLayers();
    polygonIndex.current.clear();
    incidents.forEach((incident) => {
      const closed = isClosed(incident);
      const selected = incident.id === selectedId;
      const color = closed ? CLOSED_FILL : RISK_COLOR[incident.risk];
      const ring = incident.geometry ? toLatLngs(incident.geometry.coordinates[0]) : approximateExtent(incident);
      const polygon = Leaflet.polygon(ring, {
        pane: "slicks",
        color: selected ? "#FFFFFF" : color,
        weight: selected ? 3 : 1.5,
        opacity: 0.95,
        fillColor: color,
        fillOpacity: incident.geometry ? 0.45 : 0.2,
        dashArray: incident.geometry ? undefined : "4 4",
      });
      polygon.bindTooltip(incidentTooltip(incident, t), { ...TOOLTIP, sticky: true, offset: [16, 0] });
      polygon.on("click", () => {
        const current = incidentsRef.current.find((i) => i.id === incident.id);
        if (current) callbacks.current.onIncidentSelect?.(current);
      });
      polygon.addTo(closed ? groups.history : groups.slicks);
      polygonIndex.current.set(incident.id, polygon);
    });
  }, [ready, incidents, selectedId, t]);

  // Centroid markers: clustered at low zoom, individual in between, and only for
  // incidents without a measured outline once that outline is big enough to see.
  useEffect(() => {
    const Leaflet = leafletRef.current;
    const map = mapRef.current;
    const group = groupsRef.current?.markers;
    if (!ready || !Leaflet || !map || !group) return;
    group.clearLayers();
    markerIndex.current.clear();
    const visible = incidents.filter((i) => (isClosed(i) ? layers.history : layers.slicks));
    const select = (id: string) => {
      const current = incidentsRef.current.find((i) => i.id === id);
      if (current) callbacks.current.onIncidentSelect?.(current);
    };
    const addMarker = (incident: Incident) => {
      const selected = incident.id === selectedId;
      const { icon, half } = incidentIcon(Leaflet, incident, selected, incident.id === liveIncidentId);
      const marker = Leaflet.marker([incident.lat, incident.lng], {
        icon,
        keyboard: true,
        title: incidentLabel(incident, t),
        alt: incidentLabel(incident, t),
        riseOnHover: true,
        zIndexOffset: selected ? 1000 : isClosed(incident) ? 300 : 600,
      });
      // Offset to the side so the tooltip never sits on top of the marker.
      marker.bindTooltip(incidentTooltip(incident, t), { ...TOOLTIP, offset: [half - 2, 0] });
      marker.on("click", () => select(incident.id));
      marker.on("keypress", (e: L.LeafletKeyboardEvent) => {
        if (e.originalEvent.key === "Enter" || e.originalEvent.key === " ") {
          e.originalEvent.preventDefault();
          select(incident.id);
        }
      });
      marker.addTo(group);
      markerIndex.current.set(incident.id, marker);
    };

    if (zoom < CLUSTER_BELOW_ZOOM) {
      // Greedy screen-space clustering; the selected incident always stands alone.
      const clusters: { point: L.Point; members: Incident[] }[] = [];
      visible.forEach((incident) => {
        const point = map.project([incident.lat, incident.lng], zoom);
        const near = incident.id === selectedId ? undefined : clusters.find((c) => c.point.distanceTo(point) < CLUSTER_RADIUS_PX && !c.members.some((m) => m.id === selectedId));
        if (near) near.members.push(incident);
        else clusters.push({ point, members: [incident] });
      });
      clusters.forEach(({ members }) => {
        if (members.length === 1) return addMarker(members[0]);
        const bounds = Leaflet.latLngBounds(members.map((m) => [m.lat, m.lng] as [number, number]));
        const center = bounds.getCenter();
        const names = members.map((m) => m.displayId).join(", ");
        const cluster = Leaflet.marker(center, { icon: clusterIcon(Leaflet, members), keyboard: true, title: t.ops.clusterLabel(members.length, names), alt: t.ops.clusterLabel(members.length, names), zIndexOffset: 800 });
        const expand = () => map.flyToBounds(bounds.pad(0.5), { ...fitOptions(CLUSTER_BELOW_ZOOM + 2), animate: !window.matchMedia("(prefers-reduced-motion: reduce)").matches, duration: 0.6 });
        cluster.bindTooltip(escapeHtml(t.ops.clusterLabel(members.length, names)), { ...TOOLTIP, offset: [22, 0] });
        cluster.on("click", expand);
        cluster.on("keypress", (e: L.LeafletKeyboardEvent) => { if (e.originalEvent.key === "Enter") expand(); });
        cluster.addTo(group);
      });
      return;
    }
    visible.forEach((incident) => {
      if (zoom >= POLYGON_ONLY_ZOOM && incident.geometry && incident.id !== selectedId) return;
      addMarker(incident);
    });
     
  }, [ready, incidents, selectedId, liveIncidentId, layers.slicks, layers.history, zoom, lang, t]);

  // Data check: any incident placed on land is logged (the backend drops detections on land;
  // older or manually reported records are flagged here so they can be corrected).
  const warnedRef = useRef(new Set<string>());

  // List hover: restyle the existing marker and outline in place (no rebuild).
  useEffect(() => {
    if (!ready || !hoveredId) return;
    const marker = markerIndex.current.get(hoveredId);
    const polygon = polygonIndex.current.get(hoveredId);
    const el = marker?.getElement();
    el?.classList.add("map-marker-wrap--hover");
    marker?.setZIndexOffset(2000);
    const previous = polygon ? { weight: polygon.options.weight, color: polygon.options.color } : null;
    polygon?.setStyle({ weight: 3, color: "#FFFFFF" });
    polygon?.bringToFront();
    return () => {
      el?.classList.remove("map-marker-wrap--hover");
      marker?.setZIndexOffset(0);
      if (polygon && previous) polygon.setStyle(previous);
    };
  }, [ready, hoveredId, incidents, selectedId, zoom]);
  useEffect(() => {
    let cancelled = false;
    loadCoastline().then((ring) => {
      if (cancelled) return;
      incidents.forEach((i) => {
        if (warnedRef.current.has(i.id) || pointInRing(i.lat, i.lng, ring)) return;
        warnedRef.current.add(i.id);
        console.warn(`[SeaSentry] ${i.displayId} "${i.title}" is on land at ${i.lat}, ${i.lng} (Natural Earth coastline). Check its coordinates.`);
      });
    }).catch(() => { /* Land check is advisory. */ });
    return () => { cancelled = true; };
  }, [incidents]);

  // Calculated drift and probable source (opt-in layer, dashed).
  useEffect(() => {
    const Leaflet = leafletRef.current;
    const group = groupsRef.current?.drift;
    if (!ready || !Leaflet || !group) return;
    group.clearLayers();
    Object.entries(sourceEstimates ?? {}).forEach(([id, estimate]) => {
      const incident = incidents.find((i) => i.id === id);
      if (!incident || !estimate?.available) return;
      Leaflet.polyline([[estimate.lat, estimate.lng], [incident.lat, incident.lng]], { pane: "context", color: "#C084FC", weight: 2, dashArray: "6 6", opacity: 0.9 })
        .bindTooltip(escapeHtml(t.mapPanel.driftTooltip(estimate.distanceKm, estimate.hoursElapsed)), { ...TOOLTIP, sticky: true, offset: [12, 0] })
        .addTo(group);
      Leaflet.marker([estimate.lat, estimate.lng], {
        icon: Leaflet.divIcon({ html: '<span class="map-source"></span>', className: "map-marker-wrap", iconSize: [18, 18], iconAnchor: [9, 9] }),
        keyboard: false,
        zIndexOffset: 700,
      })
        .bindTooltip(`<strong>${escapeHtml(t.mapPanel.probableSource)}</strong><br/>${escapeHtml(t.mapPanel.calculatedNote(estimate.confidencePct))}`, { ...TOOLTIP, offset: [12, 0] })
        .addTo(group);
    });
  }, [ready, incidents, sourceEstimates, t]);

  // Placement mode: crosshair, click to pick, Escape to cancel.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !placementMode) return;
    const container = map.getContainer();
    container.classList.add("map-placing");
    const handleClick = (e: L.LeafletMouseEvent) => callbacks.current.onMapClick?.(e.latlng.lat, e.latlng.lng);
    const handleKey = (e: KeyboardEvent) => { if (e.key === "Escape") callbacks.current.onPlacementCancel?.(); };
    map.on("click", handleClick);
    window.addEventListener("keydown", handleKey);
    return () => {
      map.off("click", handleClick);
      window.removeEventListener("keydown", handleKey);
      container.classList.remove("map-placing");
    };
  }, [ready, placementMode]);

  // Opening view: once the first incidents arrive, frame the open ones with some sea around
  // them (never closer than zoom 9), so each reads as its own marker instead of a cluster
  // on top of Baku. The user's own panning is left alone after that.
  const openedRef = useRef(false);
  useEffect(() => {
    const map = mapRef.current;
    const Leaflet = leafletRef.current;
    if (!ready || !map || !Leaflet || openedRef.current || !incidents.length) return;
    openedRef.current = true;
    if (selectedId) return;
    const open = incidents.filter((i) => !isClosed(i));
    if (!open.length) return;
    const bounds = Leaflet.latLngBounds(open.map((i) => [i.lat, i.lng] as [number, number]));
    const frame = () => map.fitBounds(bounds.pad(0.8), { ...fitOptions(9), animate: false });
    // Leaflet ignores a new view while a zoom animation is still running (it is, right after
    // the opening fit), so wait for that one to finish first.
    if ((map as unknown as { _animatingZoom?: boolean })._animatingZoom) map.once("zoomend", frame);
    else frame();
  }, [ready, incidents, selectedId]);

  useImperativeHandle(ref, () => {
    const animate = () => !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    return {
      zoomIn: () => mapRef.current?.zoomIn(),
      zoomOut: () => mapRef.current?.zoomOut(),
      resetView: () => mapRef.current?.fitBounds(CASPIAN_BOUNDS, fitOptions()),
      fitActive: () => {
        const Leaflet = leafletRef.current;
        const open = incidentsRef.current.filter((i) => !isClosed(i));
        if (!Leaflet || !mapRef.current || !open.length) return;
        mapRef.current.fitBounds(Leaflet.latLngBounds(open.map((i) => [i.lat, i.lng] as [number, number])), fitOptions(10));
      },
      focusIncident: (incident) => {
        const map = mapRef.current;
        const Leaflet = leafletRef.current;
        if (!map || !Leaflet) return;
        const bounds = incident.geometry ? Leaflet.latLngBounds(toLatLngs(incident.geometry.coordinates[0])) : null;
        if (bounds) map.flyToBounds(bounds.pad(1.5), { ...fitOptions(13), animate: animate(), duration: 0.8 });
        else map.flyTo([incident.lat, incident.lng], Math.max(map.getZoom(), 11), { animate: animate(), duration: 0.8 });
      },
      flyTo: (lat, lng, zoomTo) => mapRef.current?.flyTo([lat, lng], zoomTo ?? Math.max(mapRef.current.getZoom(), 9), { animate: animate(), duration: 0.8 }),
    };
     
  }, []);

  return (
    <div className="map-panel">
      <div ref={containerRef} className="map-canvas" role="region" aria-label={label} />
      {!ready && (
        <div className="map-overlay" role="status">
          <LoaderCircle size={20} className="spinner" aria-hidden="true" />
          <span>{t.mapPanel.loading}</span>
        </div>
      )}
      {ready && tileState === "error" && (
        <div className="map-banner map-banner--error" role="alert">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>{t.mapPanel.tileError}</span>
          <button type="button" onClick={() => { setTileState("loading"); tilesRef.current?.redraw(); }}>
            <RotateCcw size={14} aria-hidden="true" />{t.session.retry}
          </button>
        </div>
      )}
      {placementMode && placementHint && (
        <div className="map-banner map-banner--hint" role="status">{placementHint}</div>
      )}
    </div>
  );
}
