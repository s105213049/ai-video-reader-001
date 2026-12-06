import Stripe from "stripe";

let client: Stripe | null = null;

/**
 * Server-only Stripe client (sandbox `sk_test_*` key from Vercel env).
 * Created lazily so a missing key fails the request that needs it, not the build.
 */
export function getStripe(): Stripe {
  if (client) return client;
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) {
    throw new Error("STRIPE_SECRET_KEY is required (server-only env var in Vercel).");
  }
  // Pin the API version so an SDK upgrade can't silently change response shapes.
  client = new Stripe(key, { apiVersion: "2026-03-25.dahlia" });
  return client;
}
