import { NextResponse } from "next/server";

import { getStripe } from "@/lib/stripe";
import { createClient } from "@/lib/supabase/server";

/** POST /api/credits/checkout — create a Stripe Checkout Session for one credit tier. */
export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const productId = typeof body.product_id === "string" ? body.product_id : "";
  if (!productId) {
    return NextResponse.json({ error: "product_id required" }, { status: 400 });
  }

  // RLS lets signed-in users read active products only.
  const { data: product } = await supabase
    .from("credit_products")
    .select("id, name, credits, stripe_price_id")
    .eq("id", productId)
    .eq("active", true)
    .maybeSingle();
  if (!product?.stripe_price_id) {
    return NextResponse.json({ error: "unknown or inactive product" }, { status: 400 });
  }

  // Build return URLs from the request origin so preview, production and (in M3)
  // the custom domain all work without code changes.
  const origin =
    req.headers.get("origin") ?? process.env.NEXT_PUBLIC_SITE_URL ?? new URL(req.url).origin;

  const session = await getStripe().checkout.sessions.create({
    mode: "payment",
    payment_method_types: ["card"],
    line_items: [{ price: product.stripe_price_id, quantity: 1 }],
    success_url: `${origin}/credits/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/credits?canceled=1`,
    customer_email: user.email ?? undefined,
    client_reference_id: user.id,
    metadata: {
      user_id: user.id,
      product_id: product.id,
      credits: String(product.credits),
    },
  });

  if (!session.url) {
    return NextResponse.json({ error: "Stripe did not return a checkout URL" }, { status: 502 });
  }
  return NextResponse.json({ url: session.url });
}
