import { redirect } from "next/navigation";

/** Vessels are a map layer now: the demo register and live AIS are toggled in the map's layer list. */
export default function Page() {
  redirect("/dashboard?layers=vessels,ais");
}
