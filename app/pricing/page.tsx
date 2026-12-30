import type { Metadata } from "next";
import PricingView from "@/components/PricingView";
import { claimOffer } from "@/lib/claim-offer";

export const runtime = "nodejs";
// Rendered per request: the price and whether payment is switched on are read
// from the running server, never baked in at build time.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Pricing: what a Moshpit ending costs",
  description:
    "An account, a coming-soon page with a waitlist for your domain, and checking a name are free. Claiming a Moshpit ending is a one-time payment.",
  alternates: { canonical: "/pricing" },
};

export default function PricingPage() {
  return <PricingView offer={claimOffer()} />;
}
