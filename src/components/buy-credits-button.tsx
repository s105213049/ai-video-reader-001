"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

/** Starts a Stripe Checkout Session for one tier and redirects to checkout.stripe.com. */
export function BuyCreditsButton({ productId, featured }: { productId: string; featured?: boolean }) {
  const [loading, setLoading] = useState(false);

  async function buy() {
    if (loading) return; // no double-click → no second checkout session
    setLoading(true);
    try {
      const res = await fetch("/api/credits/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ product_id: productId }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.url) {
        throw new Error(body.error ?? `Checkout failed (${res.status})`);
      }
      window.location.href = body.url;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Checkout failed");
      setLoading(false);
    }
  }

  return (
    <Button
      type="button"
      variant={featured ? "hero" : "glass"}
      className="w-full"
      disabled={loading}
      onClick={buy}
    >
      {loading && <Loader2 className="animate-spin" />}
      Buy
    </Button>
  );
}
