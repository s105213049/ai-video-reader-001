import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { format } from "date-fns";
import { Coins } from "lucide-react";

import { AppHeader } from "@/components/app-header";
import { BuyCreditsButton } from "@/components/buy-credits-button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Credits — Video Speed Reader",
  description: "Your credit balance, credit packs and history.",
  robots: { index: false, follow: false },
};

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

/** Ledger colors: purchase green, signup bonus yellow, deduction gray. */
const typeStyles: Record<string, string> = {
  purchase: "text-success",
  signup_bonus: "text-warning",
  admin_grant: "text-warning",
  deduction: "text-muted-foreground",
};

const typeLabels: Record<string, string> = {
  purchase: "Purchase",
  signup_bonus: "Signup bonus",
  admin_grant: "Grant",
  deduction: "Usage",
};

export default async function CreditsPage({
  searchParams,
}: {
  searchParams: Promise<{ canceled?: string }>;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/auth");

  const { canceled } = await searchParams;

  const [{ data: profile }, { data: products }, { data: transactions }] = await Promise.all([
    supabase.from("profiles").select("credits_balance").eq("id", user.id).maybeSingle(),
    supabase
      .from("credit_products")
      .select("id, name, credits, price_usd")
      .eq("active", true)
      .order("price_usd"),
    supabase
      .from("credit_transactions")
      .select("id, amount, type, description, created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(50),
  ]);

  const balance = Number(profile?.credits_balance ?? 0);
  const tiers = (products ?? []).map((p) => ({
    ...p,
    usdPerCredit: Number(p.price_usd) / Number(p.credits),
  }));
  // Baseline = the smallest pack; bonus = how much cheaper each credit is vs. baseline.
  const baseline = [...tiers].sort((a, b) => Number(a.credits) - Number(b.credits))[0];
  const bestRatio = Math.min(...tiers.map((t) => t.usdPerCredit));

  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader current="/credits" />

      <main className="relative flex-1">
        <div className="pointer-events-none absolute inset-0 bg-hero opacity-60" />
        <div className="relative mx-auto max-w-4xl space-y-8 px-5 py-12 animate-in fade-in slide-in-from-bottom-2 duration-500">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Credits</h1>
            <p className="mt-2 text-muted-foreground">購買點數，每分鐘影片使用 1 點。</p>
          </div>

          {canceled && (
            <p className="rounded-md bg-muted px-4 py-3 text-sm text-muted-foreground">
              Checkout canceled — you weren't charged.
            </p>
          )}

          {/* Balance */}
          <section className="flex items-center gap-5 rounded-2xl border border-border bg-card/90 p-6 shadow-card backdrop-blur">
            <div className="grid size-12 place-items-center rounded-xl bg-accent text-primary-glow">
              <Coins className="size-6" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Current balance</p>
              <p className="text-4xl font-semibold tracking-tight">
                {balance} <span className="text-lg font-medium text-muted-foreground">credits</span>
              </p>
              <p className="mt-1 text-xs text-muted-foreground">1 credit = 1 minute of video</p>
            </div>
          </section>

          {/* Tiers */}
          <section className="grid gap-4 sm:grid-cols-3">
            {tiers.map((tier) => {
              const bonusPct = baseline
                ? Math.round((1 - tier.usdPerCredit / baseline.usdPerCredit) * 100)
                : 0;
              const featured = tiers.length > 1 && tier.usdPerCredit === bestRatio && bonusPct > 0;
              return (
                <article
                  key={tier.id}
                  className={cn(
                    "flex flex-col rounded-2xl border bg-card/90 p-6 shadow-card backdrop-blur",
                    featured ? "border-primary/50" : "border-border",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="text-lg font-semibold">{tier.name}</h2>
                    {bonusPct > 0 && (
                      <span className="rounded-full bg-success/15 px-2 py-0.5 text-xs font-semibold text-success">
                        +{Math.round((baseline.usdPerCredit / tier.usdPerCredit - 1) * 100)}% credits
                      </span>
                    )}
                  </div>
                  <p className="mt-4 text-3xl font-semibold tracking-tight">
                    {usd.format(Number(tier.price_usd))}
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {usd.format(tier.usdPerCredit)} / credit
                  </p>
                  <div className="mt-6 flex-1" />
                  <BuyCreditsButton productId={tier.id} featured={featured} />
                </article>
              );
            })}
          </section>

          {/* History */}
          <section className="rounded-2xl border border-border bg-card/90 p-2 shadow-card backdrop-blur">
            <h2 className="px-4 pt-4 text-lg font-semibold">History</h2>
            {!transactions || transactions.length === 0 ? (
              <p className="px-4 py-8 text-center text-muted-foreground">No transactions yet.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Description</TableHead>
                    <TableHead className="text-right">Credits</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {transactions.map((tx) => {
                    const amount = Number(tx.amount);
                    return (
                      <TableRow key={tx.id}>
                        <TableCell className="whitespace-nowrap text-muted-foreground">
                          {format(new Date(tx.created_at), "yyyy-MM-dd HH:mm")}
                        </TableCell>
                        <TableCell className={cn("font-medium", typeStyles[tx.type])}>
                          {typeLabels[tx.type] ?? tx.type}
                        </TableCell>
                        <TableCell className="text-muted-foreground">{tx.description}</TableCell>
                        <TableCell
                          className={cn("text-right font-mono font-semibold", typeStyles[tx.type])}
                        >
                          {amount > 0 ? `+${amount}` : amount}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
