import { NextResponse } from "next/server";
import { authHeaders, backendUrl } from "@/lib/server/backend";

/** Sentinel-1 passes over the Caspian in the last ?days=7|14|30 (default 30), newest first. */
export async function GET(request: Request) {
  const raw = new URL(request.url).searchParams.get("days");
  const days = raw === "7" || raw === "14" ? raw : "30";
  let backend: string;
  try {
    backend = backendUrl();
  } catch {
    return NextResponse.json({ error: "Backend not configured." }, { status: 500 });
  }
  const headers = await authHeaders();
  if (!headers.Authorization) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }
  let res: Response;
  try {
    res = await fetch(`${backend}/satellite/passes?days=${days}`, { headers, cache: "no-store", signal: AbortSignal.timeout(60_000) });
  } catch {
    return NextResponse.json({ error: "Could not reach the backend." }, { status: 502 });
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) return NextResponse.json({ error: data?.detail || "Pass list unavailable." }, { status: res.status });
  return NextResponse.json(data, { headers: { "Cache-Control": "private, max-age=900" } });
}
