import { createBrowserClient } from "@supabase/ssr";

import type { Database } from "./types";

/**
 * Browser-side Supabase client (for Client Components). The session lives in cookies,
 * so Server Components, route handlers and middleware.ts see the same signed-in user.
 * createBrowserClient memoizes in the browser, so calling this repeatedly is cheap.
 * Usage: `const supabase = createClient();` inside an effect or event handler.
 */
export function createClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY. " +
        "Set them in .env locally and in your Vercel project settings.",
    );
  }
  return createBrowserClient<Database>(url, key);
}
