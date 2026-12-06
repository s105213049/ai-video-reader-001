import { NextResponse } from "next/server";

import { summarizeTranscript } from "@/lib/openai";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// OpenAI can take a while on long transcripts.
export const maxDuration = 60;

type Params = { params: Promise<{ id: string }> };

/** Loads the caller's finished job + its session, or returns an error response. */
async function loadSession(id: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { error: NextResponse.json({ error: "unauthorized" }, { status: 401 }) } as const;
  }

  // Secret key bypasses RLS — the user_id filter is what enforces ownership.
  const admin = createAdminClient();
  const { data: job } = await admin
    .from("jobs")
    .select("id, status, language, current_session_id")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!job) {
    return { error: NextResponse.json({ error: "not found" }, { status: 404 }) } as const;
  }
  if (job.status !== "done" || !job.current_session_id) {
    return { error: NextResponse.json({ error: "not ready" }, { status: 409 }) } as const;
  }

  const { data: session } = await admin
    .from("job_sessions")
    .select("id, subtitle_txt_content, summary_content, summary_created_at")
    .eq("id", job.current_session_id)
    .single();
  if (!session) {
    return { error: NextResponse.json({ error: "session missing" }, { status: 500 }) } as const;
  }
  return { admin, job, session } as const;
}

/** GET /api/jobs/[id]/summary — the cached summary (404 if not generated yet). */
export async function GET(_req: Request, { params }: Params) {
  const loaded = await loadSession((await params).id);
  if ("error" in loaded) return loaded.error;
  const { session } = loaded;
  if (!session.summary_content) {
    return NextResponse.json({ error: "no summary yet" }, { status: 404 });
  }
  return NextResponse.json({ summary: session.summary_content, cached: true });
}

/** POST /api/jobs/[id]/summary — generate once with OpenAI, then always serve the cache. */
export async function POST(_req: Request, { params }: Params) {
  const loaded = await loadSession((await params).id);
  if ("error" in loaded) return loaded.error;
  const { admin, job, session } = loaded;

  if (session.summary_content) {
    return NextResponse.json({ summary: session.summary_content, cached: true });
  }
  if (!session.subtitle_txt_content?.trim()) {
    return NextResponse.json({ error: "transcript missing" }, { status: 409 });
  }

  let summary: string;
  try {
    summary = await summarizeTranscript(session.subtitle_txt_content, job.language);
  } catch (err) {
    console.error("summary: OpenAI call failed", err);
    return NextResponse.json({ error: "Couldn't generate a summary — try again." }, { status: 502 });
  }

  // Only fill an empty slot, so two simultaneous clicks can't overwrite each other.
  const { error } = await admin
    .from("job_sessions")
    .update({ summary_content: summary, summary_created_at: new Date().toISOString() })
    .eq("id", session.id)
    .is("summary_content", null);
  if (error) {
    console.error("summary: save failed", error);
  }

  return NextResponse.json({ summary, cached: false });
}
