import { redirect } from "next/navigation";

/** Radar analysis is the map's Sentinel-1 layer; per-incident detector results are in the incident detail. */
export default function Page() {
  redirect("/dashboard?layers=radar");
}
