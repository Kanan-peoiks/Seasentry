import { redirect } from "next/navigation";

/** Account settings now live at /settings (also in the top-bar user menu). */
export default function Page() {
  redirect("/settings");
}
