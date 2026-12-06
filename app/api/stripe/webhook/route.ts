import { NextResponse } from "next/server";
import type Stripe from "stripe";

import { getStripe } from "@/lib/stripe";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * POST /api/stripe/webhook — Stripe calls this after a Checkout payment.
 * Excluded from middleware.ts (no cookies, body must stay byte-for-byte intact).
 * Credits are granted ONLY here; /credits/success is UX only.
 */
export async function POST(req: Request) {
  // Raw body — the signature is computed over the exact bytes, so never .json() first.
  const body = await req.text();
  const signature = req.headers.get("stripe-signature");
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!signature || !secret) {
    return new NextResponse("missing signature or webhook secret", { status: 400 });
  }

  let event: Stripe.Event;
  try {
    event = getStripe().webhooks.constructEvent(body, signature, secret);
  } catch (err) {
    console.error("stripe webhook: signature verification failed", err);
    return new NextResponse("invalid signature", { status: 400 });
  }

  if (event.type !== "checkout.session.completed") {
    return NextResponse.json({ received: true, ignored: event.type });
  }

  const session = event.data.object;
  if (session.payment_status !== "paid") {
    return NextResponse.json({ received: true, unpaid: true });
  }

  const userId = session.metadata?.user_id;
  const credits = Number(session.metadata?.credits);
  const paymentIntentId =
    typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
  if (!userId || !Number.isFinite(credits) || credits <= 0 || !paymentIntentId) {
    console.error("stripe webhook: missing metadata", { userId, credits, paymentIntentId });
    return new NextResponse("missing metadata", { status: 400 });
  }

  // Ledger row + balance update in one DB transaction; a repeated payment_intent
  // returns false (idempotent), so Stripe retries never double-credit.
  const { data: credited, error } = await createAdminClient().rpc("grant_purchase_credits", {
    p_user_id: userId,
    p_credits: credits,
    p_payment_intent_id: paymentIntentId,
    p_description: `Purchased ${credits} credits`,
  });
  if (error) {
    console.error("stripe webhook: grant_purchase_credits failed", error);
    return new NextResponse("db error", { status: 500 }); // non-2xx → Stripe retries
  }

  console.log("stripe webhook:", credited ? `credited ${credits}` : "duplicate", paymentIntentId);
  return NextResponse.json({ received: true, credited: credited ? credits : 0, duplicate: !credited });
}
