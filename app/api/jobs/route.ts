import { NextResponse } from "next/server";

import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const LANGUAGES = new Set(["zh", "en", "ja"]);

/** POST /api/jobs — enqueue a transcription job for the signed-in user. */
export async function POST(req: Request) {
  // 1. Authenticate the caller via the cookie session.
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  // 2. Validate input. The EC2 worker treats anything that is not http(s) as a local
  //    file path, so only http(s) URLs may reach the jobs table.
  const body = await req.json().catch(() => ({}));
  const rawUrl = typeof body.video_source_url === "string" ? body.video_source_url.trim() : "";
  if (!rawUrl) {
    return NextResponse.json({ error: "video_source_url required" }, { status: 400 });
  }
  let videoUrl: URL;
  try {
    videoUrl = new URL(rawUrl);
  } catch {
    return NextResponse.json({ error: "video_source_url must be a valid URL" }, { status: 400 });
  }
  if (videoUrl.protocol !== "http:" && videoUrl.protocol !== "https:") {
    return NextResponse.json({ error: "video_source_url must be http(s)" }, { status: 400 });
  }
  const language = typeof body.language === "string" && LANGUAGES.has(body.language) ? body.language : "zh";
  const topic =
    typeof body.topic === "string" && body.topic.trim() ? body.topic.trim().slice(0, 200) : null;

  // 3. Fast credit floor (M2). The precise per-minute check runs on the worker once
  //    the video's duration is known; here we only block an empty balance.
  const { data: profile } = await supabase
    .from("profiles")
    .select("credits_balance")
    .eq("id", user.id)
    .maybeSingle();
  if (!profile || Number(profile.credits_balance) < 1) {
    return NextResponse.json(
      { error: "insufficient credits — please buy more at /credits", code: "insufficient_credits" },
      { status: 402 },
    );
  }

  // 4. Insert job + session with the Secret key. The user is already authenticated above;
  //    the Secret key bypasses RLS so both rows go in without policy ping-pong.
  const admin = createAdminClient();

  const { data: job, error: jobErr } = await admin
    .from("jobs")
    .insert({
      user_id: user.id,
      video_source_url: videoUrl.toString(),
      topic,
      language,
      status: "pending",
    })
    .select()
    .single();
  if (jobErr || !job) {
    return NextResponse.json({ error: jobErr?.message ?? "insert failed" }, { status: 500 });
  }

  const { data: session, error: sessErr } = await admin
    .from("job_sessions")
    .insert({ job_id: job.id, session_number: 1 })
    .select()
    .single();
  if (sessErr || !session) {
    // Don't leave a pending job without a session — the worker can't process it.
    await admin.from("jobs").delete().eq("id", job.id);
    return NextResponse.json({ error: sessErr?.message ?? "session insert failed" }, { status: 500 });
  }

  const { error: linkErr } = await admin
    .from("jobs")
    .update({ current_session_id: session.id })
    .eq("id", job.id);
  if (linkErr) {
    await admin.from("jobs").delete().eq("id", job.id);
    return NextResponse.json({ error: linkErr.message }, { status: 500 });
  }

  return NextResponse.json({ job_id: job.id });
}
