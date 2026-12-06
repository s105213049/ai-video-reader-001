import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CheckCircle2 } from "lucide-react";

import { AppHeader } from "@/components/app-header";
import { CreditsRefresher } from "@/components/credits-refresher";
import { buttonVariants } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Payment received — Video Speed Reader",
  robots: { index: false, follow: false },
};

/**
 * UX-only landing page after Stripe Checkout. It never grants credits — the webhook
 * does. It just re-renders a few times so the new balance shows up once the webhook lands.
 */
export default async function CreditsSuccessPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/auth");

  const { data: profile } = await supabase
    .from("profiles")
    .select("credits_balance")
    .eq("id", user.id)
    .maybeSingle();

  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader current="/credits" />
      <CreditsRefresher />

      <main className="relative flex flex-1 items-center justify-center px-5 py-16">
        <div className="pointer-events-none absolute inset-0 bg-hero opacity-60" />
        <div className="relative w-full max-w-md rounded-2xl border border-border bg-card/90 p-8 text-center shadow-card backdrop-blur animate-in fade-in slide-in-from-bottom-2 duration-500">
          <CheckCircle2 className="mx-auto size-12 text-success" aria-hidden="true" />
          <h1 className="mt-4 text-2xl font-semibold tracking-tight">Payment received</h1>
          <p className="mt-2 text-muted-foreground">付款成功！點數通常幾秒內入帳。</p>
          <p className="mt-6 text-sm text-muted-foreground">Current balance</p>
          <p className="text-4xl font-semibold tracking-tight">
            {Number(profile?.credits_balance ?? 0)}{" "}
            <span className="text-lg font-medium text-muted-foreground">credits</span>
          </p>
          <div className="mt-8 flex flex-col gap-2 sm:flex-row sm:justify-center">
            <Link href="/upload" className={cn(buttonVariants({ variant: "hero" }))}>
              Transcribe a video
            </Link>
            <Link href="/credits" className={cn(buttonVariants({ variant: "glass" }))}>
              View history
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
