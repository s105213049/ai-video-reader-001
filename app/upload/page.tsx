import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { formatDistanceToNow } from "date-fns";
import { Download } from "lucide-react";

import { AppHeader } from "@/components/app-header";
import { SummaryCell } from "@/components/summary-cell";
import { UploadForm } from "@/components/upload-form";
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
  title: "Upload — Video Speed Reader",
  description: "Submit a video and download its transcript.",
  robots: { index: false, follow: false },
};

/** Status badge colors use theme tokens: gray (muted) → blue (primary) → green (accent). */
const statusStyles: Record<string, string> = {
  pending: "bg-muted text-muted-foreground",
  downloading: "bg-muted text-muted-foreground",
  transcribe: "bg-primary/15 text-primary",
  done: "bg-accent text-accent-foreground",
  insufficient_credits: "bg-destructive/10 text-destructive",
};

const statusLabels: Record<string, string> = {
  insufficient_credits: "insufficient credits",
};

function truncate(text: string, max = 50) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export default async function UploadPage() {
  // Server-side auth guard: no signed-in user → /auth.
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/auth");

  // RLS already limits rows to this user; the explicit filter keeps intent obvious.
  const { data: jobs, error } = await supabase
    .from("jobs")
    .select("id, created_at, video_source_url, status, current_session_id")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(20);

  // Which finished jobs already have a cached AI summary ("View" vs "Summarize").
  const sessionIds = (jobs ?? []).flatMap((j) => (j.current_session_id ? [j.current_session_id] : []));
  const { data: summarized } = sessionIds.length
    ? await supabase
        .from("job_sessions")
        .select("id")
        .in("id", sessionIds)
        .not("summary_content", "is", null)
    : { data: [] };
  const summarizedIds = new Set((summarized ?? []).map((s) => s.id));

  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader current="/upload" />

      <main className="relative flex-1">
        <div className="pointer-events-none absolute inset-0 bg-hero opacity-60" />
        <div className="relative mx-auto max-w-4xl space-y-8 px-5 py-12 animate-in fade-in slide-in-from-bottom-2 duration-500">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Transcriptions</h1>
            <p className="mt-2 text-muted-foreground">
              送出影片網址，完成後在這裡下載逐字稿。
            </p>
          </div>

          {/* (a) The signed-in user's jobs */}
          <section className="rounded-2xl border border-border bg-card/90 p-2 shadow-card backdrop-blur">
            {error ? (
              <p className="px-4 py-8 text-center text-sm text-destructive">
                Couldn't load your jobs: {error.message}
              </p>
            ) : !jobs || jobs.length === 0 ? (
              <p className="px-4 py-10 text-center text-muted-foreground">
                No transcriptions yet. Submit your first video below.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Created</TableHead>
                    <TableHead>URL</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Transcript</TableHead>
                    <TableHead>Summary</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {jobs.map((job) => (
                    <TableRow key={job.id}>
                      <TableCell className="whitespace-nowrap text-muted-foreground">
                        {formatDistanceToNow(new Date(job.created_at), { addSuffix: true })}
                      </TableCell>
                      <TableCell className="max-w-[22rem]">
                        <span className="block truncate font-mono text-xs" title={job.video_source_url}>
                          {truncate(job.video_source_url)}
                        </span>
                      </TableCell>
                      <TableCell>
                        <span
                          className={cn(
                            "inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold",
                            statusStyles[job.status] ?? statusStyles["pending"],
                          )}
                        >
                          {statusLabels[job.status] ?? job.status}
                        </span>
                        {job.status === "insufficient_credits" && (
                          <a href="/credits" className="ml-2 text-xs font-medium text-primary-glow hover:underline">
                            Buy credits
                          </a>
                        )}
                      </TableCell>
                      <TableCell>
                        {job.status === "done" ? (
                          <a
                            href={`/api/jobs/${job.id}/transcript`}
                            download={`transcript-${job.id.slice(0, 8)}.txt`}
                            className="inline-flex items-center gap-1 font-medium text-primary-glow hover:underline"
                          >
                            <Download className="size-3.5" aria-hidden="true" />
                            .txt
                          </a>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell>
                        {job.status === "done" ? (
                          <SummaryCell
                            jobId={job.id}
                            hasSummary={!!job.current_session_id && summarizedIds.has(job.current_session_id)}
                          />
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </section>

          {/* (b) Submission form */}
          <section className="rounded-2xl border border-border bg-card/90 p-6 shadow-card backdrop-blur sm:p-7">
            <h2 className="text-xl font-semibold tracking-tight">New transcription</h2>
            <p className="mt-1 text-sm text-muted-foreground">新增一個轉錄工作。</p>
            <UploadForm />
          </section>
        </div>
      </main>
    </div>
  );
}
