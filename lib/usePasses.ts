"use client";

import { useEffect, useState } from "react";

type State = { state: "loading" } | { state: "ok"; passes: string[] } | { state: "error" };

// One request per window per page load, shared by the top bar and the map's layer list.
const cache = new Map<number, Promise<string[]>>();

function load(days: number) {
  let pending = cache.get(days);
  if (!pending) {
    pending = fetch(`/api/satellite/passes?days=${days}`)
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const data = await res.json();
        return Array.isArray(data?.passes) ? [...(data.passes as string[])].sort() : [];
      })
      .catch((error) => { cache.delete(days); throw error; });
    cache.set(days, pending);
  }
  return pending;
}

/** Sentinel-1 passes over the Caspian in the last `days`, oldest first. */
export function usePasses(days: 7 | 30, enabled = true): State {
  const [state, setState] = useState<{ days: number; value: State } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    load(days).then(
      (passes) => { if (!cancelled) setState({ days, value: { state: "ok", passes } }); },
      () => { if (!cancelled) setState({ days, value: { state: "error" } }); },
    );
    return () => { cancelled = true; };
  }, [days, enabled]);
  return state?.days === days ? state.value : { state: "loading" };
}

export function formatPassUtc(iso: string, lang: "en" | "az") {
  const d = new Date(iso);
  const day = d.toLocaleDateString(lang === "az" ? "az-AZ" : "en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  return `${day} ${d.toISOString().slice(11, 16)} UTC`;
}
