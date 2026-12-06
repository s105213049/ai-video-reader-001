import { createClient } from "@supabase/supabase-js";

import type { Database } from "./types";

/**
 * Supabase client with the SECRET key — bypasses RLS. Server-only: use it in route
 * handlers AFTER authenticating the caller, and always re-apply the per-user filter
 * (e.g. `.eq("user_id", user.id)`) on reads. Never import this from a Client Component.
 */
export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secretKey) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY (server-only env var in Vercel).",
    );
  }
  return createClient<Database>(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
