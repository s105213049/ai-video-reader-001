import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, UploadCloud } from "lucide-react";

import { AppHeader } from "@/components/app-header";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Dashboard — Video Speed Reader",
  description: "Your Video Speed Reader dashboard.",
  robots: { index: false, follow: false },
};

export default async function AppPage() {
  // Server-side auth guard: no signed-in user → /auth.
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/auth");

  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader current="/app" />

      <main className="relative flex-1">
        <div className="pointer-events-none absolute inset-0 bg-hero opacity-60" />
        <div className="relative mx-auto max-w-3xl px-5 py-16 animate-in fade-in slide-in-from-bottom-2 duration-500">
          <h1 className="break-words text-3xl font-semibold tracking-tight sm:text-4xl">
            Hi {user.email}
          </h1>
          <div className="mt-8 rounded-2xl border border-dashed border-border bg-card/70 p-8 text-center shadow-card">
            <div className="mx-auto grid size-12 place-items-center rounded-xl bg-accent text-primary-glow">
              <UploadCloud className="size-6" />
            </div>
            <p className="mx-auto mt-5 max-w-md text-muted-foreground">
              Submit a video link and get a clean transcript back in a few minutes.
            </p>
            <Link
              href="/upload"
              className={cn(buttonVariants({ variant: "hero", size: "lg" }), "mt-6")}
            >
              Go to Upload <ArrowRight />
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
