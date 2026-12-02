import { redirect } from "next/navigation";

/** Response status and its actions are part of the incident detail. */
export default function Page() {
  redirect("/incidents");
}
