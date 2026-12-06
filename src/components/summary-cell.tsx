"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FileText, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/**
 * Summary column of the jobs table: "Summarize" generates the AI summary once
 * (POST), "View" re-opens the cached one (GET) — no new OpenAI call.
 */
export function SummaryCell({ jobId, hasSummary }: { jobId: string; hasSummary: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);

  async function load() {
    if (loading) return;
    if (summary) {
      setOpen(true);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(`/api/jobs/${jobId}/summary`, { method: hasSummary ? "GET" : "POST" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || typeof body.summary !== "string") {
        throw new Error(body.error ?? `Request failed (${res.status})`);
      }
      setSummary(body.summary);
      setOpen(true);
      if (!hasSummary) router.refresh(); // flip this row's button to "View"
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't load the summary");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={load}
        disabled={loading}
        className="inline-flex items-center gap-1 whitespace-nowrap font-medium text-primary-glow hover:underline disabled:opacity-60"
      >
        {loading ? (
          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
        ) : hasSummary ? (
          <FileText className="size-3.5" aria-hidden="true" />
        ) : (
          <Sparkles className="size-3.5" aria-hidden="true" />
        )}
        {loading && !hasSummary ? "Summarizing…" : hasSummary ? "View" : "Summarize"}
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Summary</DialogTitle>
            <DialogDescription>
              Cached after first generation — open again any time at no cost.
            </DialogDescription>
          </DialogHeader>
          <div className="whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">
            {summary}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
