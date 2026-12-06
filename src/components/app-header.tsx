import Link from "next/link";
import { Coins } from "lucide-react";

import { Logo } from "@/components/logo";
import { SignOutButton } from "@/components/sign-out-button";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

const nav = [
  { href: "/app", label: "Dashboard" },
  { href: "/upload", label: "Upload" },
  { href: "/credits", label: "Credits" },
] as const;

/** Header for signed-in pages: logo, app navigation, credit balance and sign-out. */
export async function AppHeader({ current }: { current: (typeof nav)[number]["href"] }) {
  // Re-read on every server render, so the badge is fresh after each navigation.
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data: profile } = user
    ? await supabase.from("profiles").select("credits_balance").eq("id", user.id).maybeSingle()
    : { data: null };
  const balance = profile ? Number(profile.credits_balance) : null;

  return (
    <header className="border-b border-border/60 bg-background/70 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5">
        <div className="flex items-center gap-6">
          <Logo />
          <nav className="flex items-center gap-1 text-sm">
            {nav.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                aria-current={item.href === current ? "page" : undefined}
                className={cn(
                  "rounded-md px-3 py-1.5 font-medium text-muted-foreground transition-colors hover:bg-surface/70 hover:text-foreground",
                  item.href === current && "bg-surface/80 text-foreground",
                )}
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </div>
        <div className="flex items-center gap-2">
          {balance !== null && (
            <Link
              href="/credits"
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface/70 px-3 py-1 text-xs font-medium text-foreground transition-colors hover:bg-surface-raised"
              title="1 credit = 1 minute of video"
            >
              <Coins className="size-3.5 text-primary-glow" aria-hidden="true" />
              Credits: {balance}
              <span className="text-primary-glow">· Buy more</span>
            </Link>
          )}
          <SignOutButton />
        </div>
      </div>
    </header>
  );
}
