import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { UploadCloud } from "lucide-react";

import { Logo } from "@/components/logo";
import { SignOutButton } from "@/components/sign-out-button";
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
      <header className="border-b border-border/60 bg-background/70 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
          <Logo />
          <SignOutButton />
        </div>
      </header>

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
              Your dashboard is coming soon. Upload functionality will be added in the next
              milestone.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
