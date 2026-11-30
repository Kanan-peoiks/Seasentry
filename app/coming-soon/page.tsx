import type { Metadata } from "next";
import { Clock } from "lucide-react";
import AuthLayout from "@/components/auth/AuthLayout";

export const metadata: Metadata = { title: "Coming soon · SeaSentry" };

export default function ComingSoonPage() {
  return (
    <AuthLayout
      title="Coming soon"
      icon={<Clock size={20} aria-hidden="true" />}
      lede="The SeaSentry dashboard isn't available yet. We're putting the finishing touches on it and it will be ready soon."
    >
      <p className="auth-lede">Thanks for your patience — check back shortly.</p>
    </AuthLayout>
  );
}
