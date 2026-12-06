-- AI summary of a finished transcript (generated on demand, cached per session).
alter table public.job_sessions
  add column if not exists summary_content text,
  add column if not exists summary_created_at timestamptz;
