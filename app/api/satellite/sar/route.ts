import { NextResponse } from "next/server";
import { authHeaders, backendUrl } from "@/lib/server/backend";

/** Sentinel-1 radar image (PNG, Web Mercator grid) via the backend: ?area=absheron (latest pass, default)
 * or ?area=caspian (whole-sea mosaic over &days=7|14|30, or one &pass=<ISO time> from /api/satellite/passes). */
export async function GET(request: Request) {
  const search = new URL(request.url).searchParams;
  const area = search.get("area") === "caspian" ? "caspian" : "absheron";
  const query = new URLSearchParams({ area });
  const days = search.get("days");
  if (days === "7" || days === "14" || days === "30") query.set("days", days);
  const pass = search.get("pass");
  if (pass && !Number.isNaN(Date.parse(pass))) query.set("pass", pass);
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
    res = await fetch(`${backend}/satellite/sar-overview?${query}`, { headers, cache: "no-store", signal: AbortSignal.timeout(100_000) });
  } catch {
    return NextResponse.json({ error: "Could not reach the backend." }, { status: 502 });
  }
  if (!res.ok) {
    const detail = await res.json().catch(() => null);
    return NextResponse.json({ error: detail?.detail || "Radar image unavailable." }, { status: res.status });
  }
  return new NextResponse(await res.arrayBuffer(), {
    headers: {
      "Content-Type": "image/png",
      "X-Acquired": res.headers.get("X-Acquired") ?? "",
      "X-Acquired-From": res.headers.get("X-Acquired-From") ?? "",
      "X-Bbox": res.headers.get("X-Bbox") ?? "",
      "X-Crs": res.headers.get("X-Crs") ?? "",
      "Cache-Control": "private, max-age=3600",
    },
  });
}
